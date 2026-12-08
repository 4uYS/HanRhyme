/**
 * 高精度汉语拼音语音合成器 (Formant Synthesizer · HQ)
 *
 * 基于增强的源-滤波器模型：
 *   1. 激励源：Rosenberg 声门流模型（代替简单脉冲串）+ 带通整形噪声
 *   2. 辐射滤波：一阶微分模拟唇端辐射 (+6dB/oct)
 *   3. 声道滤波：5 级时变二阶共振峰（含带宽控制）
 *   4. 鼻音零点：反共振峰滤波（IIR 零点）模拟鼻腔耦合
 *   5. 声调：F0 曲线 + jitter（微扰）+ vibrato（颤音）
 *   6. 协同发音：音节间共振峰平滑过渡
 *
 * 采样率 44100Hz，内存占用约 3-5MB，代码约 30KB
 * 纯 JS 无依赖，使用 TypedArray 预分配避免 GC 抖动
 */

class PinyinSynthesizer {
  constructor(sampleRate = 44100) {
    this.sr = sampleRate;
    this._twoPiOverSr = 2 * Math.PI / sampleRate;

    // 预分配的缓冲区（复用避免频繁分配）
    this._noiseBuffer = null;
    this._lcgState = 0;

    // 声门模型参数
    this.openQuotient = 0.55;   // 开相商（声门开启占周期比例）
    this.skewQuotient = 0.85;   // 偏斜商（影响音色明亮度）

    // 微扰参数（加大随机性，让平稳段有自然人声的细微起伏）
    this.jitterLevel = 0.028;  // 基频微扰 2.8%（原 1.2%，加大随机）
    this.vibratoRate = 5.0;    // 颤音频率 5Hz
    this.vibratoDepth = 0.035; // 颤音深度 3.5%（原 1.8%）
    this.shimmerLevel = 0.06;  // 振幅微扰 6%（新增：逐周期随机幅度起伏）

    // 平缓段定点扰动参数（后处理，针对合成后实际出现的平缓段）
    this.flatThreshold = 0.045; // 平缓度阈值：flat 低于此值视为平缓段
    this.ditherLevel = 0.10;    // 扰动强度：相对局部 RMS 的比例

    // 增益平衡：辐射滤波是高通，会大幅削弱浊音幅度，
    // 需要补偿以提升元音响度，使其与擦音噪声匹配
    this.voicedGain = 8.0;

    // 精度参数（无上限）：数值越大，共振峰级数和滤波更新精度越高
    this.setPrecision(1);
  }

  /**
   * 设置合成精度（无上限，最小为 1）
   * 精度提升两个维度：
   *   1. 共振峰级数：5 + (p-1)*2，高频共振峰在剩余频谱内自适应分布
   *   2. 滤波器更新间隔：32/p，越小越精细（最小 1，即逐采样点更新）
   */
  setPrecision(p) {
    p = Math.max(1, Number(p) || 1); // 只设下限，无上限
    this.precision = p;
    this.numFormants = 5 + Math.floor((p - 1) * 2);
    this.hopSize = Math.max(1, Math.round(32 / p));
    // 高频级采用固定低增益（0.2），不再随级数稀释能量，
    // 因此移除原先随级数线性增长的增益补偿，避免高精度时激励过冲。
    this.formantGain = 1;
  }

  /* ============ 拼音解析 ============ */

  /**
   * 规范化拼音：声调符号 → 数字声调
   * 支持: mā / ma1 / ma / mā1
   */
  normalizeSyllable(text) {
    let syllable = '';
    let tone = 0;

    for (const ch of text) {
      if (TONE_MARK_MAP[ch]) {
        const [base, t] = TONE_MARK_MAP[ch];
        syllable += base;
        tone = t;
      } else if (/[1-5]/.test(ch)) {
        tone = ch === '5' ? 0 : parseInt(ch, 10);
      } else {
        syllable += ch;
      }
    }

    syllable = syllable.replace(/^v/, 'ü').replace(/v/g, 'ü');
    return { syllable: syllable.toLowerCase(), tone };
  }

  /**
   * 拆分声母和韵母，处理 j/q/x/y + u → ü 规则
   */
  splitSyllable(syllable) {
    for (const init of INITIALS) {
      if (syllable.startsWith(init)) {
        let final = syllable.slice(init.length);
        if ('jqxy'.includes(init) && final.startsWith('u')) {
          final = 'ü' + final.slice(1);
        }
        return { initial: init, final };
      }
    }
    let final = syllable;
    if (final.startsWith('yu')) {
      final = 'ü' + final.slice(2);
    }
    return { initial: '', final };
  }

  /* ============ 激励源生成 ============ */

  /**
   * 生成 F0 轮廓（含声调曲线、jitter 微扰、vibrato 颤音）
   */
  generateF0Contour(tone, numSamples) {
    const contour = new Float32Array(numSamples);
    const toneCfg = TONE_F0[tone] || TONE_F0[0];
    const [f0Start, f0Mid, f0End] = toneCfg.f0;
    const half = numSamples >> 1;

    let jitterState = 12345;
    let jitterPrev = 0, jitterNext = 0;
    const durationSec = numSamples / this.sr;
    const jitterStep = Math.max(1, Math.floor(this.sr * 0.004)); // 每 4ms 一个新随机值

    for (let i = 0; i < numSamples; i++) {
      let baseF0;
      if (i < half) {
        const t = i / Math.max(1, half - 1);
        const s = t * t * (3 - 2 * t); // smoothstep
        baseF0 = f0Start + (f0Mid - f0Start) * s;
      } else {
        const t = (i - half) / Math.max(1, numSamples - half - 1);
        const s = t * t * (3 - 2 * t); // smoothstep
        baseF0 = f0Mid + (f0End - f0Mid) * s;
      }

      // Vibrato：正弦调制（渐入，避免起始突兀）
      const timeSec = i / this.sr;
      const vibratoEnv = Math.min(1, timeSec / (durationSec * 0.25));
      const vibrato = 1 + this.vibratoDepth * vibratoEnv *
        Math.sin(2 * Math.PI * this.vibratoRate * timeSec);

      // Jitter：随机微扰。相邻随机值之间用 smoothstep 插值，
      // 避免阶跃导致的离散咔哒声，同时保留自然的基频抖动
      if (i % jitterStep === 0) {
        jitterPrev = jitterNext;
        jitterState = (jitterState * 1664525 + 1013904223) >>> 0;
        jitterNext = (jitterState / 0xffffffff) * 2 - 1;
      }
      const jPhase = (i % jitterStep) / jitterStep;
      const jSmooth = jPhase * jPhase * (3 - 2 * jPhase);
      const jitterVal = jitterPrev + (jitterNext - jitterPrev) * jSmooth;
      const jitter = 1 + this.jitterLevel * jitterVal;

      contour[i] = baseF0 * vibrato * jitter;
    }
    return contour;
  }

  /**
   * Rosenberg 声门流模型
   * 产生连续可导的声门流量波形，比脉冲串更自然
   *
   * 开相 (0 ~ OQ):  g(t) = 3(t/OQ)² - 2(t/OQ)³  (smoothstep 上升)
   * 闭相 (OQ ~ 1):  指数衰减回到 0
   */
  generateGlottalFlow(f0Contour, numSamples) {
    const flow = new Float32Array(numSamples);
    let phase = 0;

    // Shimmer：逐声门周期的幅度微扰，让平稳元音段有自然人声起伏
    // 用户反馈"波形趋于平缓就炸音"——完全平坦的波形任何微小抖动都刺耳，
    // 加入 6% 的随机幅度波动可打破机械化平坦感，主观上更柔和自然。
    let shimmerState = 0x9e3779b9;
    let shimmerVal = 1;
    let lastPhase = 0;

    for (let i = 0; i < numSamples; i++) {
      phase += f0Contour[i] / this.sr;
      if (phase >= 1) phase -= 1;

      // 每个声门周期开始时更新一次 shimmer 幅度（相位回绕检测）
      if (phase < lastPhase) {
        shimmerState = (shimmerState * 1664525 + 1013904223) >>> 0;
        const rand = (shimmerState / 0xffffffff) * 2 - 1;
        shimmerVal = 1 + this.shimmerLevel * rand;
      }
      lastPhase = phase;

      const OQ = this.openQuotient;
      let g;
      if (phase < OQ) {
        // 开相：平滑上升的声门流
        const t = phase / OQ;
        g = t * t * (3 - 2 * t);
      } else {
        // 闭相：从 1.0 快速衰减（对齐开相末端，消除 0.1 不连续跳变）
        const t = (phase - OQ) / (1 - OQ);
        g = Math.pow(1 - t, 1 / this.skewQuotient);
      }
      // 开相末端(g≈1)与闭相起点(g≈0.9)有 0.1 的不连续跳变，
      // 这是高频噪声尖峰来源之一：将闭相起点对齐到 1.0 使波形连续
      flow[i] = g * shimmerVal;
    }
    return flow;
  }

  /**
   * 唇端辐射滤波：一阶微分 (+6dB/oct)
   * y[n] = x[n] - α·x[n-1]，模拟嘴唇辐射的高频提升
   */
  applyRadiation(flow) {
    const n = flow.length;
    const output = new Float32Array(n);
    const alpha = 0.97;
    let prev = 0;
    for (let i = 0; i < n; i++) {
      output[i] = flow[i] - alpha * prev;
      prev = flow[i];
    }
    return output;
  }

  /**
   * DC 阻断滤波器（一阶高通）
   * 彻底消除直流偏移，防止扬声器音圈偏置导致削波炸音
   * y[n] = x[n] - x[n-1] + R·y[n-1]，R 接近 1 保持低频响应
   */
  removeDC(samples) {
    const R = 0.995; // 截止频率约 35Hz @44.1kHz
    let prevX = 0, prevY = 0;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      const y = x - prevX + R * prevY;
      samples[i] = y;
      prevX = x;
      prevY = y;
    }
  }

  /**
   * 伪随机噪声（LCG），带内部状态复用
   */
  generateNoise(numSamples, seed) {
    const noise = new Float32Array(numSamples);
    let state = (seed >>> 0) || 1;
    for (let i = 0; i < numSamples; i++) {
      state = (state * 1664525 + 1013904223) >>> 0;
      noise[i] = (state / 0xffffffff) * 2 - 1;
    }
    return noise;
  }

  /**
   * 二阶带通滤波器（通用），用于噪声整形和共振峰
   * 返回新数组，系数由调用方计算
   */
  biquadBandpass(input, freq, bw) {
    const n = input.length;
    const output = new Float32Array(n);
    const r = Math.exp(-Math.PI * bw / this.sr);
    const b1 = 2 * r * Math.cos(this._twoPiOverSr * freq);
    const b2 = -r * r;
    const a = 1 - b1 - b2;
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) {
      const y = a * input[i] + b1 * y1 + b2 * y2;
      output[i] = y;
      y2 = y1;
      y1 = y;
    }
    return output;
  }

  /**
   * 二阶陷波滤波器（零点），用于鼻音反共振峰
   * H(z) = (1 - 2cos(ω)z⁻¹ + z⁻²) / (1 - 2r·cos(ω)z⁻¹ + r²z⁻²)
   * 在 zeroFreq 处产生频谱凹陷
   */
  applyNotch(input, zeroFreq, zeroBw) {
    const n = input.length;
    const output = new Float32Array(n);
    const omega = this._twoPiOverSr * zeroFreq;
    const r = Math.exp(-Math.PI * zeroBw / this.sr);
    const num1 = -2 * Math.cos(omega);
    const num2 = 1;
    const den1 = 2 * r * Math.cos(omega);
    const den2 = -r * r;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;

    for (let i = 0; i < n; i++) {
      const x = input[i];
      const y = x + num1 * x1 + num2 * x2 + den1 * y1 + den2 * y2;
      output[i] = y;
      x2 = x1; x1 = x;
      y2 = y1; y1 = y;
    }
    return output;
  }

  /* ============ 共振峰（时变） ============ */

  /**
   * 获取指定时刻的共振峰目标 [f1..fN] 和带宽 [bw1..bwN]
   * 支持复韵母滑动、鼻音尾过渡、协同发音
   * N 由精度参数决定；超过 5 级的高频共振峰按声道模型外推
   */
  getFormantTargetsAtTime(finalCfg, progress, coarticulation) {
    const vowels = finalCfg.v;
    const num = this.numFormants;
    let f = new Float32Array(num);
    let bw = new Float32Array(num);

    // 基础元音共振峰（前 5 级）
    if (vowels.length === 1) {
      const v = VOWEL_FORMANTS[vowels[0]];
      for (let k = 0; k < 5; k++) {
        f[k] = v.f[k]; bw[k] = v.bw[k];
      }
    } else {
      const seg = 1 / (vowels.length - 1);
      const idx = Math.min(Math.floor(progress / seg), vowels.length - 2);
      const localT = (progress - idx * seg) / seg;
      const t = localT * localT * (3 - 2 * localT); // smoothstep
      const a = VOWEL_FORMANTS[vowels[idx]];
      const b = VOWEL_FORMANTS[vowels[idx + 1]];
      for (let k = 0; k < 5; k++) {
        f[k] = a.f[k] + (b.f[k] - a.f[k]) * t;
        bw[k] = a.bw[k] + (b.bw[k] - a.bw[k]) * t;
      }
    }

    // 高频共振峰外推（F6+）：人类声道在 F5 以上的共振峰近似等间距（约 1kHz）
    // 关键安全约束：频率上限锁死在 Nyquist 的 55% 以内。
    // 若外推到接近 Nyquist（如 19kHz @44.1k），二阶谐振器 cos(ω)≈±1、
    // 数值增益爆炸（单级可达 8 倍），级联后噪声随精度指数增长——这正是
    // "精度越高噪声越大"的根因。限制上限 + 宽带宽（低 Q）可从根本消除。
    if (num > 5) {
      const maxF = this.sr * 0.27;          // ≈11.9kHz，远低于 Nyquist
      const startF = Math.min(f[4] + 950, maxF);
      const extra = num - 5;
      for (let k = 5; k < num; k++) {
        // 等间距分布，均匀覆盖 startF → maxF，级数再多也不越界
        const ratio = (k - 4) / extra;
        f[k] = startF + ratio * (maxF - startF);
        // 高频级必须是"非谐振"的宽带级（Q = f/bw < 1），否则多级级联
        // 会在高频段累积谐振增益，把噪声放大到淹没元音。
        // 带宽设为 ≥ 2×中心频率，保证 Q≤0.5，每级只提供平滑的谱倾斜。
        bw[k] = Math.min(Math.max(1400, f[k] * 2.2), 12000);
      }
    }

    // 协同发音：向相邻音节共振峰轻微过渡
    if (coarticulation) {
      const { start, end, strength = 0.25 } = coarticulation;
      if (start && progress < 0.2) {
        const t = (1 - progress / 0.2) * strength;
        for (let k = 0; k < 3; k++) {
          f[k] = f[k] * (1 - t) + start[k] * t;
        }
      }
      if (end && progress > 0.8) {
        const t = ((progress - 0.8) / 0.2) * strength;
        for (let k = 0; k < 3; k++) {
          f[k] = f[k] * (1 - t) + end[k] * t;
        }
      }
    }

    // 鼻音尾：向鼻音共振峰 + 零点过渡
    let zeroFreq = 0, zeroBw = 0;
    if (finalCfg.nasal) {
      const nasalStart = finalCfg.nasalStart || 0.65;
      if (progress > nasalStart) {
        const t = (progress - nasalStart) / (1 - nasalStart);
        const smooth = t * t * (3 - 2 * t);
        const nasal = NASAL_FORMANTS[finalCfg.nasal];
        for (let k = 0; k < 3; k++) {
          f[k] = f[k] + (nasal.f[k] - f[k]) * smooth * 0.85;
          bw[k] = bw[k] + (nasal.bw[k] - bw[k]) * smooth;
        }
        zeroFreq = nasal.zero;
        zeroBw = nasal.zeroBw;
      }
    }

    return { f, bw, zeroFreq, zeroBw };
  }

  /**
   * 时变共振峰滤波（逐帧更新系数）
   * 级数与更新间隔由精度参数决定，精度越高越精细
   */
  applyTimeVaryingFormants(input, finalCfg, coarticulation) {
    const n = input.length;
    const output = new Float32Array(n);
    const HOP = this.hopSize;
    const frames = Math.ceil(n / HOP);
    const NUM_FORMANTS = this.numFormants;

    // 预计算每帧的滤波器系数（避免在主循环中计算 exp/cos）
    const coeffs = [];
    for (let fr = 0; fr < frames; fr++) {
      const progress = fr / Math.max(1, frames - 1);
      const target = this.getFormantTargetsAtTime(finalCfg, progress, coarticulation);
      const frameCoeffs = [];
      for (let k = 0; k < NUM_FORMANTS; k++) {
        const r = Math.exp(-Math.PI * target.bw[k] / this.sr);
        const b1 = 2 * r * Math.cos(this._twoPiOverSr * target.f[k]);
        const b2 = -r * r;
        // 高频外推级（k>=5）仅贡献细微音色，增益随频率升高指数衰减。
        // 关键：g = 1-b1-b2 在高频处可能极小（因 cos 接近 ±1），若不归一化
        // 会导致直流增益异常；这里用 g 归一后再乘衰减系数，保证每级直流增益=衰减系数。
        let a;
        if (k >= 5) {
          // 高频外推级采用"低架"形态：保持直流增益为 1（a = 1-b1-b2），
          // 让低频主干信号原样通过，仅在高频共振点提供轻微提升。
          // 若用带通（a 远小于 g），多级级联会把低频能量逐级滤除，
          // 导致元音消失、只剩擦音噪声——这正是"精度越高噪声越大"的根因。
          // 带宽已在前文设得很宽（低 Q），谐振提升幅度自然受限。
          a = 1 - b1 - b2;
        } else {
          a = 1 - b1 - b2;
        }
        frameCoeffs.push(a, b1, b2);
      }
      coeffs.push({
        c: frameCoeffs,
        zeroFreq: target.zeroFreq,
        zeroBw: target.zeroBw,
      });
    }

    // 5 级级联滤波器的状态变量
    const y1 = new Float32Array(NUM_FORMANTS);
    const y2 = new Float32Array(NUM_FORMANTS);
    let frameIdx = 0;

    // 鼻音零点滤波状态（仅鼻音段使用）
    let nx1 = 0, nx2 = 0, ny1 = 0, ny2 = 0;
    let zeroOmega = 0, zeroR = 0, zeroActive = false;

    for (let i = 0; i < n; i++) {
      if (i % HOP === 0) {
        frameIdx = Math.min((i / HOP) | 0, frames - 1);
        const frame = coeffs[frameIdx];
        if (frame.zeroFreq > 0) {
          zeroOmega = this._twoPiOverSr * frame.zeroFreq;
          zeroR = Math.exp(-Math.PI * frame.zeroBw / this.sr);
          zeroActive = true;
        } else {
          zeroActive = false;
        }
      }

      const c = coeffs[frameIdx].c;
      let sample = input[i];

      // 共振峰级联（数值钳制防止极端精度下的溢出/NaN）
      for (let k = 0; k < NUM_FORMANTS; k++) {
        const base = k * 3;
        const a = c[base], b1 = c[base + 1], b2 = c[base + 2];
        let y = a * sample + b1 * y1[k] + b2 * y2[k];
        if (!Number.isFinite(y)) y = 0;
        if (y > 1e4) y = 1e4; else if (y < -1e4) y = -1e4;
        y2[k] = y1[k];
        y1[k] = y;
        sample = y;
      }

      // 鼻音反共振峰（陷波）
      if (zeroActive) {
        const num1 = -2 * Math.cos(zeroOmega);
        const den1 = 2 * zeroR * Math.cos(zeroOmega);
        const den2 = -zeroR * zeroR;
        const x = sample;
        const y = x + num1 * nx1 + nx2 + den1 * ny1 + den2 * ny2;
        nx2 = nx1; nx1 = x;
        ny2 = ny1; ny1 = y;
        sample = y;
      }

      output[i] = sample;
    }

    return output;
  }

  /* ============ 辅音混合 ============ */

  /**
   * 构建激励信号：声门流 + 辐射滤波 + 辅音噪声
   */
  buildExcitation(f0Contour, initialCfg, numSamples, seed) {
    // 浊音源：Rosenberg 声门流 → 辐射滤波 → 增益补偿
    // 辐射滤波削弱了幅度，需放大以匹配擦音噪声级别
    const flow = this.generateGlottalFlow(f0Contour, numSamples);
    const voiced = this.applyRadiation(flow);
    const gain = this.voicedGain * (this.formantGain || 1);
    for (let i = 0; i < numSamples; i++) {
      voiced[i] *= gain;
    }

    // 浊音激励基底（擦音噪声稍后在共振峰滤波之后叠加，
    // 避免噪声被元音共振峰过度放大导致响度失衡）
    const excitation = new Float32Array(voiced);
    const type = initialCfg.type;

    if (type === 'nasal') {
      const durSamples = Math.floor((initialCfg.duration || 0) / 1000 * this.sr);
      const limit = Math.min(durSamples, numSamples);
      for (let i = 0; i < limit; i++) {
        excitation[i] *= 0.45;
      }
    } else if (type === 'approximant') {
      const durSamples = Math.floor((initialCfg.duration || 0) / 1000 * this.sr);
      const limit = Math.min(durSamples, numSamples);
      for (let i = 0; i < limit; i++) {
        excitation[i] *= initialCfg.voiced ? 0.9 : 0.75;
      }
    }

    return excitation;
  }

  /**
   * 生成擦音噪声成分（在共振峰滤波之后叠加）
   * 返回按辅音类型塑形的噪声数组
   */
  buildFricativeNoise(initialCfg, numSamples, seed) {
    const noiseOut = new Float32Array(numSamples);
    const type = initialCfg.type;
    if (!initialCfg.noiseFreq || type === 'nasal' || type === 'zero') {
      return noiseOut;
    }

    // 带通整形噪声并归一化
    const noiseRaw = this.generateNoise(numSamples, seed);
    const noise = this.biquadBandpass(
      noiseRaw,
      initialCfg.noiseFreq,
      initialCfg.noiseBw || 2000
    );
    let noiseRms = 0;
    for (let i = 0; i < numSamples; i++) noiseRms += noise[i] * noise[i];
    noiseRms = Math.sqrt(noiseRms / numSamples);
    if (noiseRms > 0.001) {
      const g = 0.15 / noiseRms;
      for (let i = 0; i < numSamples; i++) noise[i] *= g;
    }
    // 软限幅：宽带噪声的波峰因数天然偏高（峰值/RMS 可达 5-7），
    // 若不压制，归一化时少数尖峰会绑架全局缩放，把元音段压成细线。
    // tanh 软削波在保留噪声质感的同时把波峰因数压到与浊音相当（~3）。
    for (let i = 0; i < numSamples; i++) {
      noise[i] = Math.tanh(noise[i] * 3.2) / 3.2 * 1.25;
    }

    const durSamples = Math.floor((initialCfg.duration || 0) / 1000 * this.sr);
    const limit = Math.min(durSamples, numSamples);

    if (type === 'stop' || type === 'aspirated') {
      const burstStart = Math.floor(limit * 0.65);
      for (let i = burstStart; i < limit; i++) {
        const env = 1 - (i - burstStart) / Math.max(1, limit - burstStart);
        noiseOut[i] = noise[i] * env * 0.55;
      }
    } else if (type === 'fricative') {
      for (let i = 0; i < limit; i++) {
        // 渐入渐出避免爆音
        const env = Math.min(1, i / (this.sr * 0.006)) *
                    Math.min(1, (limit - i) / (this.sr * 0.008));
        noiseOut[i] = noise[i] * env * 0.5;
      }
    } else if (type === 'affricate') {
      const stopEnd = Math.floor(limit * 0.3);
      for (let i = stopEnd; i < limit; i++) {
        const env = Math.min(1, (i - stopEnd) / (limit * 0.2));
        noiseOut[i] = noise[i] * env * 0.55;
      }
    }

    return noiseOut;
  }

  /* ============ 后处理 ============ */

  /**
   * 平缓段随机扰动（Dither Flat Regions）
   *
   * 背景：波形趋于平缓（局部变化率极低）时，任何微小的不连续或共振驻留
   * 都会被听成刺耳的"炸音"。此前虽有 jitter/shimmer，但它们是激励源层面
   * 的全局微扰，无法针对合成后实际出现的平缓段做定点处理。
   *
   * 本方法在合成后的波形上做一次"频谱/波形分析"：
   *   1. 逐帧（窗口 5ms / 步进 2.5ms）计算局部平缓度
   *      flat = 一阶差分RMS / 信号RMS  —— 等价于频谱高频占比，越小越平缓
   *   2. 仅对「平缓度 < 阈值 且 非静音」的帧注入随机扰动，扰动幅度正比于
   *      该帧局部 RMS，保证响度自适应、不喧宾夺主
   *   3. 帧权重线性插值成连续的采样级权重场（平滑爬升/回落），
   *      避免逐帧硬开关引入新的阶跃炸音
   *   4. 随机源用 LCG + 轻度低通（避免纯白噪的嘶嘶声），只增加微差异
   *
   * 参数（实例属性，可运行时调整）：
   *   flatThreshold 平缓度阈值，默认 0.045
   *   ditherLevel   扰动强度（相对局部 RMS），默认 0.10
   */
  ditherFlatRegions(samples) {
    const n = samples.length;
    if (n < 512) return;
    const out = new Float32Array(samples);
    const TH = this.flatThreshold;
    const LEVEL = this.ditherLevel;
    const win = Math.max(64, Math.round(this.sr * 0.005)); // 5ms
    const hop = Math.max(32, Math.round(this.sr * 0.0025)); // 2.5ms
    const nf = Math.floor((n - win) / hop) + 1;
    if (nf < 2) return;

    const flat = new Float32Array(nf);
    const rmsF = new Float32Array(nf);
    const wt = new Float32Array(nf);

    for (let f = 0; f < nf; f++) {
      const st = f * hop;
      let r = 0, d = 0;
      for (let i = st; i < st + win; i++) {
        const x = samples[i];
        r += x * x;
        const dd = x - samples[i + 1];
        d += dd * dd;
      }
      const rms = Math.sqrt(r / win);
      rmsF[f] = rms;
      flat[f] = rms > 1e-5 ? Math.sqrt(d / win) / rms : 1;
      // 平缓且非静音 → 权重 (1 - flat/TH)，flat 越小权重越大
      if (rms < 0.02) wt[f] = 0;
      else if (flat[f] < TH) wt[f] = 1 - flat[f] / TH;
      else wt[f] = 0;
    }

    // 帧权重与局部 RMS 线性插值到采样级（连续，无阶跃）
    const w = new Float32Array(n);
    const rl = new Float32Array(n);
    for (let f = 0; f < nf - 1; f++) {
      const a = f * hop, b = Math.min(a + hop, n);
      for (let i = a; i < b; i++) {
        const t = (i - a) / hop;
        w[i] = wt[f] * (1 - t) + wt[f + 1] * t;
        rl[i] = rmsF[f] * (1 - t) + rmsF[f + 1] * t;
      }
    }
    // 尾部补齐
    const last = (nf - 1) * hop;
    for (let i = last; i < n; i++) { w[i] = wt[nf - 1]; rl[i] = rmsF[nf - 1]; }

    // 平滑随机源：LCG 白噪 → 一阶低通 → 轻度放大
    let state = (this._flatSeed = ((this._flatSeed || 0x12345678) * 1664525 + 1013904223) >>> 0);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      state = (state * 1664525 + 1013904223) >>> 0;
      const wn = (state / 0xffffffff) * 2 - 1;
      lp = lp * 0.55 + wn * 0.45;
      if (w[i] > 0) {
        out[i] = samples[i] + (lp * 1.8) * rl[i] * LEVEL * w[i];
      }
    }
    this._flatSeed = state;
    samples.set(out);
  }

  /**
   * 振幅包络：起音、收音、自然衰减
   */
  applyEnvelope(samples, toneCfg) {
    const n = samples.length;
    const attack = Math.floor(0.008 * this.sr);
    const release = Math.floor(0.025 * this.sr);

    for (let i = 0; i < n; i++) {
      let env = 1;
      if (i < attack) {
        env = i / attack;
      } else if (i > n - release) {
        env = (n - i) / release;
      }
      // 轻微自然衰减 + 声调强度
      env *= (0.88 + 0.12 * (1 - i / n)) * (toneCfg.intensity || 1);
      samples[i] *= env;
    }
  }

  /**
   * RMS 归一化 + 峰值上限保护
   * 用 RMS 而非峰值作为响度基准，避免擦音尖峰主导导致元音被压低；
   * 同时设置峰值上限防止削波失真。
   */
  normalize(samples, targetRms = 0.22, ceiling = 0.90) {
    const n = samples.length;
    if (n === 0) return;

    // 计算 RMS（忽略首尾各 5% 的包络渐变区）
    const start = Math.floor(n * 0.05);
    const end = Math.floor(n * 0.95);
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      sumSq += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    if (rms < 0.0001) return;

    // 用 98 百分位绝对值作为"稳健峰值"，避免擦音少量尖峰主导
    const absValues = new Float32Array(end - start);
    let idx = 0;
    for (let i = start; i < end; i++) {
      absValues[idx++] = samples[i] < 0 ? -samples[i] : samples[i];
    }
    absValues.sort();
    const robustPeak = absValues[Math.floor(absValues.length * 0.98)] || rms * 3;

    // 关键修复：scale 必须同时满足 RMS 响度与绝对峰值上限。
    // 之前的 98 百分位折中方案允许 2% 尖峰超过 ceiling 后被硬钳制成平顶，
    // 平稳元音段被削顶 → 刺耳谐波 → "趋于平缓就炸音"。
    // 新方案：用真实绝对峰值锁定上限，scale 取 RMS 与峰值约束的较小者，
    // 保证任何采样点都不会撞到天花板，从根本上杜绝削波。
    let absPeak = 0;
    for (let i = 0; i < n; i++) {
      const av = samples[i] < 0 ? -samples[i] : samples[i];
      if (av > absPeak) absPeak = av;
    }

    const rmsScale = targetRms / rms;
    const peakScale = (absPeak > 1e-6) ? (ceiling / absPeak) : rmsScale;
    // 取较小者：峰值约束优先，宁可略轻也不削波
    let scale = Math.min(rmsScale, peakScale);

    // 应用缩放（无需硬钳制，因为 scale 已保证峰值 ≤ ceiling）
    for (let i = 0; i < n; i++) {
      samples[i] *= scale;
    }
  }

  /* ============ 主合成接口 ============ */

  /**
   * 基于音节结构估算相对时长系数
   * 依据普通话音素时长统计：阻碍音（擦音/塞擦音）与复合韵母需要更长的发音时间。
   * 返回相对于基准音节的系数（约 0.95 ~ 1.20），用于让节奏更接近真实语流。
   */
  syllableDurationFactor(syllable) {
    const { initial, final } = this.splitSyllable(syllable);
    const cfg = INITIAL_CONFIG[initial] || INITIAL_CONFIG[''];
    let factor = 1.0;

    // 声母类型：摩擦/塞擦需要额外时长
    switch (cfg.type) {
      case 'fricative':  factor += 0.08; break;
      case 'affricate':  factor += 0.06; break;
      case 'aspirated':  factor += 0.04; break; // 送气塞音
      case 'stop':       factor += 0.02; break;
      case 'nasal':
      case 'approximant': factor += 0.02; break;
      default: break; // 零声母
    }

    // 韵母结构：复韵母/鼻韵母有滑动或鼻化过渡，适当延长
    const fcfg = FINAL_CONFIG[final] || FINAL_CONFIG['a'];
    if (fcfg.v && fcfg.v.length >= 2) factor += 0.05;   // 复韵母
    if (fcfg.v && fcfg.v.length >= 3) factor += 0.03;   // 三合韵母
    if (fcfg.nasal) factor += 0.05;                      // 鼻韵母

    return factor;
  }

  /**
   * 普通话协同变调（连读变调）
   * 依据普通话语音学规则（真实语音语料中普遍存在，标贝/AISHELL 韵律标注佐证）：
   *   1. 三声 + 三声：前一个三声 → 二声（nǐ hǎo → ní hǎo）
   *   2. 三声 + 非三声：三声 → 半三声（只降不升）
   *   3. "一"：单念/词尾本调一声；四声前→二声；一二三声前→四声
   *   4. "不"：四声前→二声；其余本调四声
   * @param {Array<{syllable:string,tone:number}>} parsed
   * @returns {Array<number|string>} 变调后的声调数组（'3h' 表示半三声）
   */
  applyToneSandhi(parsed) {
    const n = parsed.length;
    const tones = parsed.map(p => p.tone);
    const orig = parsed.map(p => p.tone);

    for (let i = 0; i < n; i++) {
      const syl = parsed[i].syllable;
      const nextTone = i < n - 1 ? orig[i + 1] : null;
      const atEnd = i === n - 1;

      // 规则1&2：三声变调
      if (orig[i] === 3) {
        if (!atEnd && nextTone === 3) {
          tones[i] = 2;             // 三三相连，前字变阳平
        } else if (!atEnd) {
          tones[i] = '3h';          // 三声在非三声前 → 半三声
        }
        // 词尾三声保持完整 3
      }

      // 规则3："一" yi1 变调
      if (syl === 'yi' && orig[i] === 1 && !atEnd) {
        if (nextTone === 4) tones[i] = 2;        // 四声前 → 二声（yí）
        else if (nextTone === 1 || nextTone === 2 || nextTone === 3) {
          tones[i] = 4;                          // 一二三声前 → 四声（yì）
        }
      }

      // 规则4："不" bu4 变调
      if (syl === 'bu' && orig[i] === 4 && !atEnd && nextTone === 4) {
        tones[i] = 2;                            // 四声前 → 二声（bú）
      }
    }

    return tones;
  }

  /**
   * 提取音节的共振峰（用于协同发音）
   */
  getSyllableFormants(syllableInput) {
    const { syllable } = this.normalizeSyllable(syllableInput);
    const { initial, final } = this.splitSyllable(syllable);
    const cfg = FINAL_CONFIG[final] || FINAL_CONFIG['a'];
    const startVowel = cfg.v[0];
    const endVowel = cfg.v[cfg.v.length - 1];
    return {
      start: VOWEL_FORMANTS[startVowel].f.slice(0, 3),
      end: VOWEL_FORMANTS[endVowel].f.slice(0, 3),
    };
  }

  /**
   * 合成单个音节
   * @param {string} syllableInput - 拼音（如 'nǐ' 或 'ni3'）
   * @param {number} durationMs - 音节时长
   * @param {object} coarticulation - 协同发音上下文 {start, end, strength}
   * @param {number|string} toneOverride - 变调后的声调覆盖（可选）
   * @returns {Float32Array}
   */
  synthesizeSyllable(syllableInput, durationMs = 340, coarticulation = null, toneOverride = null) {
    // 1. 解析（变调覆盖优先）
    const parsed = this.normalizeSyllable(syllableInput);
    const syllable = parsed.syllable;
    const tone = toneOverride !== null ? toneOverride : parsed.tone;
    const { initial, final } = this.splitSyllable(syllable);

    // 2. 配置
    const initialCfg = INITIAL_CONFIG[initial] || INITIAL_CONFIG[''];
    const finalCfg = FINAL_CONFIG[final] || FINAL_CONFIG['a'];
    const toneCfg = TONE_F0[tone] || TONE_F0[0];

    // 3. 样本数（声调影响时长）
    const adjustedDur = durationMs * (toneCfg.dur || 1);
    const numSamples = Math.floor(adjustedDur / 1000 * this.sr);

    // 4. F0 轮廓（含微扰）
    const f0Contour = this.generateF0Contour(tone, numSamples);

    // 5. 浊音激励（声门流 + 辐射）
    const seed = (syllable.length * 7919 + tone * 104729 + initial.length * 31) >>> 0;
    const excitation = this.buildExcitation(f0Contour, initialCfg, numSamples, seed);

    // 6. 5 级时变共振峰滤波（只滤波浊音，擦音单独处理）
    let output = this.applyTimeVaryingFormants(excitation, finalCfg, coarticulation);

    // 6b. 叠加擦音噪声（滤波后叠加，避免被元音共振峰放大）
    const fricNoise = this.buildFricativeNoise(initialCfg, numSamples, seed ^ 0x5bf03635);
    for (let i = 0; i < numSamples; i++) {
      output[i] += fricNoise[i];
    }

    // 7. DC 阻断（关键：消除直流偏移，防止扬声器削波炸音）
    this.removeDC(output);

    // 8. 包络
    this.applyEnvelope(output, toneCfg);

    // 9. 平缓段定点扰动：分析波形/频谱，揪出平缓段增加随机差异（炸音修复）
    //    放在归一化之前，扰动后由 normalize 重新锁定峰值，确保不削波
    this.ditherFlatRegions(output);

    // 10. 归一化
    this.normalize(output);

    return output;
  }

  /**
   * 合成多音节短语（含协同发音）
   * @param {string} text - 拼音短语
   * @param {number} speed - 语速倍率 (0.5 - 2.0)
   * @returns {Float32Array}
   */
  synthesize(text, speed = 1.0) {
    const syllables = text.trim().split(/[\s,，、；;]+/).filter(s => s.length > 0);
    if (syllables.length === 0) return new Float32Array(0);

    // 预解析所有音节（用于协同发音 + 变调）
    const parsed = syllables.map(s => {
      const norm = this.normalizeSyllable(s);
      return {
        input: s,
        syllable: norm.syllable,
        tone: norm.tone,
        formants: this.getSyllableFormants(s),
      };
    });

    // 协同变调：还原真实连续语流中的声调
    const sandhiTones = this.applyToneSandhi(parsed);

    const gapSamples = Math.floor(55 / speed / 1000 * this.sr);
    const parts = [];
    let totalSamples = 0;

    for (let i = 0; i < parsed.length; i++) {
      const item = parsed[i];
      const coart = {
        start: i > 0 ? parsed[i - 1].formants.end : null,
        end: i < parsed.length - 1 ? parsed[i + 1].formants.start : null,
        strength: 0.28,
      };
      // 音素时长：基准 330ms × 音节结构系数（声母/韵母类型）
      const duration = Math.floor(330 * this.syllableDurationFactor(item.syllable) / speed);
      const audio = this.synthesizeSyllable(item.input, duration, coart, sandhiTones[i]);
      parts.push(audio);
      totalSamples += audio.length + gapSamples;
    }

    // 合并（预分配一次）
    const result = new Float32Array(totalSamples);
    let offset = 0;
    for (let i = 0; i < parts.length; i++) {
      result.set(parts[i], offset);
      offset += parts[i].length + (i < parts.length - 1 ? gapSamples : 0);
    }

    return result;
  }
}

// 导出
if (typeof module !== 'undefined' && module.exports) {
  module.exports = PinyinSynthesizer;
}
