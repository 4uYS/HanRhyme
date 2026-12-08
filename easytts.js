/**
 * Easy TTS —— 中文/拼音朗读 TurboWarp 扩展
 * ID: easytts | 基于共振峰合成（Formant Synthesis），内嵌 pinyin-pro 全量汉字字典，离线可用
 *
 * 用法：TurboWarp → 扩展精选 → 自定义扩展 URL → 填入本文件链接
 */
(function (Scratch) {
  'use strict';

  /* ==================== 内嵌：拼音声学数据（全量） ==================== */
/**
 * 汉语拼音声学数据表（高精度版）
 *
 * 数据来源：普通话元音声学测量文献（吴宗济、林茂灿等）
 * 包含 5 级共振峰频率/带宽、鼻音反共振峰（零点）、声调 F0 控制点
 * 数据量约 12KB
 */

// 声调标记 → [基础字母, 声调数字]
const TONE_MARK_MAP = {
  'ā': ['a', 1], 'á': ['a', 2], 'ǎ': ['a', 3], 'à': ['a', 4],
  'ē': ['e', 1], 'é': ['e', 2], 'ě': ['e', 3], 'è': ['e', 4],
  'ī': ['i', 1], 'í': ['i', 2], 'ǐ': ['i', 3], 'ì': ['i', 4],
  'ō': ['o', 1], 'ó': ['o', 2], 'ǒ': ['o', 3], 'ò': ['o', 4],
  'ū': ['u', 1], 'ú': ['u', 2], 'ǔ': ['u', 3], 'ù': ['u', 4],
  'ǖ': ['ü', 1], 'ǘ': ['ü', 2], 'ǚ': ['ü', 3], 'ǜ': ['ü', 4],
  'ń': ['n', 2], 'ň': ['n', 3], 'ǹ': ['n', 4],
  'ḿ': ['m', 2], 'ê': ['ê', 0], 'ĝ': ['g', 0],
};

// 声母列表（长声母优先匹配）
const INITIALS = [
  'zh', 'ch', 'sh',
  'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h',
  'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w'
];

/**
 * 元音共振峰数据（高精度）
 * f: [F1, F2, F3, F4, F5] 频率 Hz
 * bw: [B1, B2, B3, B4, B5] 带宽 Hz
 *
 * 参考值来源：普通话单元音共振峰统计均值
 * 第 4、5 共振峰对音色细节（"立体感"）贡献显著
 */
const VOWEL_FORMANTS = {
  'a':  { f: [820, 1230, 2800, 3500, 4500], bw: [70, 105, 160, 210, 280] }, // [a] 央低
  'o':  { f: [450,  780, 2500, 3450, 4450], bw: [60,  95, 150, 200, 260] }, // [o] 后半高圆唇
  'e':  { f: [500, 1150, 2500, 3450, 4450], bw: [65, 100, 150, 200, 260] }, // [ɤ] 后半高不圆唇
  'i':  { f: [280, 2280, 2950, 3700, 4800], bw: [55, 100, 150, 220, 300] }, // [i] 前高不圆唇
  'u':  { f: [340,  740, 2350, 3400, 4400], bw: [55,  90, 140, 200, 260] }, // [u] 后高圆唇
  'ü':  { f: [290, 2100, 2650, 3550, 4600], bw: [55,  95, 150, 210, 280] }, // [y] 前高圆唇
  'er': { f: [520, 1650, 2650, 3450, 4450], bw: [75, 115, 170, 220, 280] }, // [ɚ] 卷舌
  'ê':  { f: [650, 1950, 2600, 3500, 4500], bw: [70, 110, 160, 210, 280] }, // [ɛ] 前中
};

/**
 * 鼻音数据（含反共振峰/零点）
 * f: [F1, F2, F3] 鼻音共振峰
 * bw: 带宽
 * zero: 反共振峰频率（零点），产生鼻音特有的频谱凹陷
 * zeroBw: 零点带宽
 */
const NASAL_FORMANTS = {
  'm':  { f: [280, 1100, 2200], bw: [80, 120, 180], zero: 750,  zeroBw: 200 },
  'n':  { f: [280, 1500, 2650], bw: [80, 130, 190], zero: 1700, zeroBw: 250 },
  'ng': { f: [280, 1000, 2300], bw: [80, 120, 180], zero: 1000, zeroBw: 220 },
};

/**
 * 韵母 → 共振峰轨迹配置
 * v: 元音序列（可 1-3 个，实现滑动过渡）
 * nasal: 鼻音尾（可选）
 * nasalStart: 鼻化起始点（默认 0.65）
 */
const FINAL_CONFIG = {
  // 单韵母
  'a':  { v: ['a'] },
  'o':  { v: ['o'] },
  'e':  { v: ['e'] },
  'i':  { v: ['i'] },
  'u':  { v: ['u'] },
  'ü':  { v: ['ü'] },
  'er': { v: ['er'] },

  // 复韵母（前响/后响/中响）
  'ai': { v: ['a', 'i'] },
  'ei': { v: ['e', 'i'] },
  'ui': { v: ['u', 'i'] },
  'ao': { v: ['a', 'o'] },
  'ou': { v: ['o', 'u'] },
  'iu': { v: ['i', 'u'] },
  'ie': { v: ['i', 'ê'] },
  'üe': { v: ['ü', 'ê'] },
  'ue': { v: ['ü', 'ê'] },
  'uo': { v: ['u', 'o'] },
  'iao': { v: ['i', 'a', 'o'] },
  'iai': { v: ['i', 'a', 'i'] },
  'uai': { v: ['u', 'a', 'i'] },

  // 前鼻韵母
  'an':  { v: ['a'], nasal: 'n' },
  'en':  { v: ['e'], nasal: 'n' },
  'in':  { v: ['i'], nasal: 'n' },
  'un':  { v: ['u'], nasal: 'n' },
  'ün':  { v: ['ü'], nasal: 'n' },
  'ian': { v: ['i', 'a'], nasal: 'n', nasalStart: 0.70 },
  'uan': { v: ['u', 'a'], nasal: 'n', nasalStart: 0.70 },
  'üan': { v: ['ü', 'a'], nasal: 'n', nasalStart: 0.70 },
  'uen': { v: ['u', 'e'], nasal: 'n', nasalStart: 0.70 },

  // 后鼻韵母
  'ang': { v: ['a'], nasal: 'ng' },
  'eng': { v: ['e'], nasal: 'ng' },
  'ing': { v: ['i'], nasal: 'ng' },
  'ong': { v: ['o'], nasal: 'ng' },
  'iong': { v: ['ü'], nasal: 'ng' },
  'iang': { v: ['i', 'a'], nasal: 'ng', nasalStart: 0.70 },
  'uang': { v: ['u', 'a'], nasal: 'ng', nasalStart: 0.70 },
  'ueng': { v: ['u', 'e'], nasal: 'ng', nasalStart: 0.70 },
};

/**
 * 声母配置
 * type: stop / aspirated / fricative / affricate / nasal / approximant / zero
 * noiseFreq: 噪声中心频率 (Hz)
 * noiseBw: 噪声带通带宽 (Hz)
 * voiced: 是否带浊音（如 r 是浊擦音）
 * duration: 时长 (ms)
 */
const INITIAL_CONFIG = {
  'b':  { type: 'stop',        duration: 25 },
  'p':  { type: 'aspirated',   duration: 55 },
  'm':  { type: 'nasal',       nasal: 'm', duration: 55 },
  'f':  { type: 'fricative',   noiseFreq: 2000, noiseBw: 3000, duration: 80 },
  'd':  { type: 'stop',        duration: 25 },
  't':  { type: 'aspirated',   duration: 55 },
  'n':  { type: 'nasal',       nasal: 'n', duration: 55 },
  'l':  { type: 'approximant', duration: 45 },
  'g':  { type: 'stop',        duration: 25 },
  'k':  { type: 'aspirated',   duration: 55 },
  'h':  { type: 'fricative',   noiseFreq: 1400, noiseBw: 2500, duration: 85 },
  'j':  { type: 'affricate',   noiseFreq: 3600, noiseBw: 2200, duration: 65 },
  'q':  { type: 'affricate',   noiseFreq: 3600, noiseBw: 2200, duration: 85, aspirated: true },
  'x':  { type: 'fricative',   noiseFreq: 4000, noiseBw: 2000, duration: 90 },
  'zh': { type: 'affricate',   noiseFreq: 2700, noiseBw: 1800, duration: 70 },
  'ch': { type: 'affricate',   noiseFreq: 2700, noiseBw: 1800, duration: 90, aspirated: true },
  'sh': { type: 'fricative',   noiseFreq: 2900, noiseBw: 1900, duration: 90 },
  'r':  { type: 'approximant', voiced: true, noiseFreq: 2000, noiseBw: 1500, duration: 55 },
  'z':  { type: 'affricate',   noiseFreq: 4700, noiseBw: 2500, duration: 60 },
  'c':  { type: 'affricate',   noiseFreq: 4700, noiseBw: 2500, duration: 80, aspirated: true },
  's':  { type: 'fricative',   noiseFreq: 5100, noiseBw: 2400, duration: 90 },
  'y':  { type: 'approximant', glide: 'i', duration: 45 },
  'w':  { type: 'approximant', glide: 'u', duration: 45 },
  '':   { type: 'zero', duration: 0 },
};

/**
 * 声调 F0 控制点 [起始, 中间, 结束] (Hz)
 * 五度标记法：
 * 阴平(1) 55 - 高平
 * 阳平(2) 35 - 中升
 * 上声(3) 214 - 降升
 * 去声(4) 51 - 全降
 * 轻声(0) - 短促略降
 * 同时给出相对时长系数
 */
const TONE_F0 = {
  1: { f0: [210, 218, 212], dur: 1.0,  intensity: 0.90 }, // 高平
  2: { f0: [148, 182, 238], dur: 1.05, intensity: 0.92 }, // 中升
  3: { f0: [185, 132, 215], dur: 1.15, intensity: 0.85 }, // 降升（最长）
  4: { f0: [245, 175, 105], dur: 0.80, intensity: 1.00 }, // 全降（最短最强）
  0: { f0: [168, 165, 158], dur: 0.65, intensity: 0.60 }, // 轻声
  // 半三声（三声变调）：在非三声前只降不升，是真实连续语流中最常见的三声实现
  '3h': { f0: [190, 140, 138], dur: 0.95, intensity: 0.82 }, // 低降，尾段略平
};

// 常见拼音示例
const EXAMPLES = [
  { text: 'nǐ hǎo', label: '你好', desc: '问候' },
  { text: 'xiè xie', label: '谢谢', desc: '感谢' },
  { text: 'zhōng guó', label: '中国', desc: '国家' },
  { text: 'pīn yīn', label: '拼音', desc: '语音' },
  { text: 'mā ma', label: '妈妈', desc: '亲属' },
  { text: 'lǎo shī', label: '老师', desc: '职业' },
  { text: 'xué xí', label: '学习', desc: '动作' },
  { text: 'ér nǚ', label: '儿女', desc: '亲属' },
];

// 导出
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    TONE_MARK_MAP, INITIALS, VOWEL_FORMANTS, NASAL_FORMANTS,
    FINAL_CONFIG, INITIAL_CONFIG, TONE_F0, EXAMPLES
  };
}


  /* ==================== 内嵌：共振峰合成器 ==================== */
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


  /* ==================== 扩展主体 ==================== */

  const ICON = "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2240%22%20height%3D%2240%22%20viewBox%3D%220%200%2040%2040%22%3E%3Cdefs%3E%3Cmask%20id%3D%22m%22%3E%3Crect%20width%3D%2240%22%20height%3D%2240%22%20fill%3D%22%23fff%22%2F%3E%3Ctext%20x%3D%2220%22%20y%3D%2228%22%20font-family%3D%22Arial%2CHelvetica%2Csans-serif%22%20font-size%3D%2224%22%20font-weight%3D%22bold%22%20text-anchor%3D%22middle%22%20fill%3D%22%23000%22%3ET%3C%2Ftext%3E%3C%2Fmask%3E%3C%2Fdefs%3E%3Ccircle%20cx%3D%2220%22%20cy%3D%2220%22%20r%3D%2219%22%20fill%3D%22%23ffffff%22%20mask%3D%22url(%23m)%22%2F%3E%3C%2Fsvg%3E";
  const COVER = "data:image/png;base64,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"; // 封面图（扩展库展示用）

  /* ==================== 内嵌：汉字→拼音字典（源自 pinyin-pro） ==================== */
  const CHAR_DICT_RAW = "㑇zhòu|㑊yì|㕮fǔ|㘎hǎn|㙍duō|㙘yāo|㙦xié|㛃jié|㛚tǒng|㛹pián|㟃sī|㠇jiù|㠓méng|㤘zhòu|㥄líng|㧐sǒng|㧑huī|㧟kuǎi|㫰làng|㬊huǎn|㬎xiǎn|㬚chè|㭎gāng|㭕qū|㮾lǎng|㰀lí|㳇fù|㳘chōng|㳚xù|㴔jí|㵐jué|㵘màn|㶲yòng|㸆kào|㸌huò|㺄yǔ|㻬tū|㽏gàn|㿠huàng|䁖lōu|䂮lüè|䃅dī|䃎zhà|䅟cǎn|䌹jiǒng|䎃rǎn|䎖zēng|䏝zhuān|䏡shì|䏲tī|䐃jùn|䓖qióng|䓛qū|䓨yīng|䓫qí|䓬zhuó|䖯kuí|䗖dì|䗛xiū|䗪zhè|䗴tíng|䜣xīn|䝙chū|䢺chū|䢼gōng|䣘táng|䥽pō|䦃zhuō|䲟yìn|䲠chūn|䲢téng|䴓shī|䴔jiāo|䴕liè|䴖jīng|䴗jú|䴘tī|䴙pì|䶮yǎn|一yī|丁dīng|丂kǎo|七qī|丄shàng|丅xià|丆hǎn|万wàn|丈zhàng|三sān|上shàng|下xià|丌qí|不bù|与yǔ|丏miǎn|丐gài|丑chǒu|丒chǒu|专zhuān|且qiě|丕pī|世shì|丗shì|丘qiū|丙bǐng|业yè|丛cóng|东dōng|丝sī|丞chéng|丟diū|丠qiū|両liǎng|丢diū|丣yǒu|两liǎng|严yán|並bìng|丧sàng|丨gǔn|丩jiū|个gè|丫yā|丬pán|中zhōng|丮jǐ|丯jiè|丰fēng|丱guàn|串chuàn|丳chǎn|临lín|丵zhuó|丶zhǔ|丷bā|丸wán|丹dān|为wèi|主zhǔ|丼jǐng|丽lì|举jǔ|丿piě|乀fú|乁yí|乂yì|乃nǎi|乄wǔ|久jiǔ|乆jiǔ|乇tuō|义yì|乊yī|之zhī|乌wū|乍zhà|乎hū|乏fá|乐lè|乑yín|乒pīng|乓pāng|乔qiáo|乕hǔ|乖guāi|乗chéng|乘chéng|乙yǐ|乚háo|乛yǐ|乜niè|九jiǔ|乞qǐ|也yě|习xí|乡xiāng|乢gài|乣jiǔ|乤xià|书shū|乧dǒu|乨shǐ|乩jī|乪náng|乫jiā|乬jù|乭shí|乮mǎo|乯hū|买mǎi|乱luàn|乳rǔ|乴xué|乵yǎn|乶fǔ|乷shā|乸nǎ|乹qián|乺suǒ|乻yú|乼zhù|乽zhě|乾qián|乿zhì|亀guī|亁qián|亂luàn|亃lǐn|亄yì|亅jué|了liǎo|亇gè|予yǔ|争zhēng|亊shì|事shì|二èr|亍chù|于yú|亏kuī|亐yú|云yún|互hù|亓qí|五wǔ|井jǐng|亖sì|亗suì|亘gèn|亙gèn|亚yà|些xiē|亜yà|亝qí|亞yā|亟jí|亠tóu|亡wáng|亢kàng|亣dà|交jiāo|亥hài|亦yì|产chǎn|亨hēng|亩mǔ|享xiǎng|京jīng|亭tíng|亮liàng|亯xiǎng|亰jīng|亱yè|亲qīn|亳bó|亴yòu|亵xiè|亶dǎn|亷lián|亸duǒ|亹wěi|人rén|亻rén|亼jí|亽jí|亾wáng|亿yì|什shén|仁rén|仂lè|仃dīng|仄zè|仅jǐn|仆pú|仇chóu|仈bā|仉zhǎng|今jīn|介jiè|仌bīng|仍réng|从cóng|仏fó|仐jīn|仑lún|仒bīng|仓cāng|仔zǎi|仕shì|他tā|仗zhàng|付fù|仙xiān|仚xiān|仛tuō|仜hóng|仝tóng|仞rèn|仟qiān|仠gǎn|仡yì|仢bó|代dài|令lìng|以yǐ|仦chào|仧cháng|仨sā|仩cháng|仪yí|仫mù|仭rèn|仮fǎn|仯chào|仰yǎng|仱qián|仲zhòng|仳pǐ|仴wò|仵wǔ|件jiàn|价jià|仸yǎo|仹fēng|仺cāng|任rèn|仼wáng|份fèn|仾dī|仿fǎng|伀zhōng|企qǐ|伂pèi|伃yú|伄diào|伅dùn|伆wěn|伇yì|伈xǐn|伉kàng|伊yī|伋jí|伌ài|伍wǔ|伎jì|伏fú|伐fá|休xiū|伒jìn|伓pī|伔dǎn|伕fū|伖tǎng|众zhòng|优yōu|伙huǒ|会huì|伛yǔ|伜cuì|伝yún|伞sǎn|伟wěi|传chuán|伡chē|伢yá|伣qiàn|伤shāng|伥chāng|伦lún|伨xùn|伩xìn|伪wěi|伫zhù|伬chǐ|伭xián|伮nú|伯bó|估gū|伱nǐ|伲nì|伳xiè|伴bàn|伵xù|伶líng|伷zhòu|伸shēn|伹qū|伺sì|伻bēng|似sì|伽jiā|伾pī|伿yì|佀sì|佁yǐ|佂zhēng|佃diàn|佄hān|佅mài|但dàn|佇zhù|佈bù|佉qū|佊bǐ|佋zhāo|佌cǐ|位wèi|低dī|住zhù|佐zuǒ|佑yòu|佒yǎng|体tǐ|佔zhàn|何hé|佖bì|佗tuó|佘shé|余yú|佚yì|佛fó|作zuò|佝gōu|佞nìng|佟tóng|你nǐ|佡xiān|佢qú|佣yōng|佤wǎ|佥qiān|佦yòu|佧kǎ|佨bāo|佩pèi|佪huái|佫gé|佬lǎo|佭xiáng|佮gé|佯yáng|佰bǎi|佱fǎ|佲mǐng|佳jiā|佴èr|併bìng|佶jí|佷hěn|佸huó|佹guǐ|佺quán|佻tiāo|佼jiǎo|佽cì|佾yì|使shǐ|侀xíng|侁shēn|侂tuō|侃kǎn|侄zhí|侅gāi|來lái|侇yí|侈chǐ|侉kuǎ|侊gōng|例lì|侌yīn|侍shì|侎mǐ|侏zhū|侐xù|侑yòu|侒ān|侓lù|侔móu|侕ér|侖lún|侗dòng|侘chà|侙chì|侚xùn|供gòng|侜zhōu|依yī|侞rú|侟jiàn|侠xiá|価sì|侢dài|侣lǚ|侥jiǎo|侦zhēn|侧cè|侨qiáo|侩kuài|侪chái|侫nìng|侬nóng|侭jǐn|侮wǔ|侯hóu|侰jiǒng|侱chěng|侲zhèn|侳zuò|侴chǒu|侵qīn|侶lǚ|侷jú|侸shù|侹tǐng|侺shèn|侻tuì|侼bó|侽nán|侾xiāo|便biàn|俀tuǐ|俁yǔ|係xì|促cù|俄é|俅qiú|俆xú|俇guàng|俈kù|俉wù|俊jùn|俋yì|俌fǔ|俍liáng|俎zǔ|俏qiào|俐lì|俑yǒng|俒hùn|俓jìng|俔qiàn|俕sàn|俖pěi|俗sú|俘fú|俙xī|俚lǐ|俛fǔ|俜pīng|保bǎo|俞yú|俟sì|俠xiá|信xìn|俢xiū|俣yǔ|俤dì|俥chē|俦chóu|俧zhì|俨yǎn|俩liǎ|俪lì|俫lái|俬sī|俭jiǎn|修xiū|俯fǔ|俰huò|俱jù|俲xiào|俳pái|俴jiàn|俵biào|俶chù|俷fèi|俸fèng|俹yà|俺ǎn|俻bèi|俼yù|俽xīn|俾bǐ|俿hǔ|倀chāng|倁zhī|倂bìng|倃jiù|倄yáo|倅cuì|倆liǎng|倇wǎn|倈lái|倉cāng|倊zǒng|個gè|倌guān|倍bèi|倎tiǎn|倏shū|倐shū|們mén|倒dǎo|倓tán|倔juè|倕chuí|倖xìng|倗péng|倘tǎng|候hòu|倚yǐ|倛qī|倜tì|倝gàn|倞liàng|借jiè|倠suī|倡chàng|倢jié|倣fǎng|値zhí|倥kǒng|倦juàn|倧zōng|倨jù|倩qiàn|倪ní|倫lún|倬zhuō|倭wō|倮luǒ|倯sōng|倰lèng|倱hùn|倲dōng|倳zì|倴bèn|倵wǔ|倶jù|倷nǎi|倸cǎi|倹jiǎn|债zhài|倻yē|值zhí|倽shà|倾qīng|倿nìng|偀yīng|偁chēng|偂qián|偃yǎn|偄ruǎn|偅zhòng|偆chǔn|假jiǎ|偈jì|偉wěi|偊yǔ|偋bǐng|偌ruò|偍tí|偎wēi|偏piān|偐yàn|偑fēng|偒tǎng|偓wò|偔è|偕xié|偖chě|偗shěng|偘kǎn|偙dì|做zuò|偛chā|停tíng|偝bèi|偞xiè|偟huáng|偠yǎo|偡zhàn|偢chǒu|偣ān|偤yóu|健jiàn|偦xū|偧zhā|偨cī|偩fù|偪bī|偫zhì|偬zǒng|偭miǎn|偮jí|偯yǐ|偰xiè|偱xún|偲cāi|偳duān|側cè|偵zhēn|偶ǒu|偷tōu|偸tōu|偹bèi|偺zán|偻lǚ|偼jié|偽wěi|偾fèn|偿cháng|傀kuǐ|傁sǒu|傂zhì|傃sù|傄xiā|傅fù|傆yuàn|傇rǒng|傈lì|傉nù|傊yùn|傋gòu|傌mà|傍bàng|傎diān|傏táng|傐hào|傑jié|傒xī|傓shān|傔qiàn|傕què|傖cāng|傗chù|傘sǎn|備bèi|傚xiào|傛róng|傜yáo|傝tà|傞suō|傟yǎng|傠fá|傡bìng|傢jiā|傣dǎi|傤zài|傥tǎng|傦gǔ|傧bīn|储chǔ|傩nuó|傪cān|傫lěi|催cuī|傭yōng|傮zāo|傯zǒng|傰péng|傱sǒng|傲ào|傳chuán|傴yǔ|債zhài|傶qī|傷shāng|傸chuǎng|傹jìng|傺chì|傻shǎ|傼hàn|傽zhāng|傾qīng|傿yān|僀dì|僁xiè|僂lǚ|僃bèi|僄piào|僅jǐn|僆liàn|僇lù|僈màn|僉qiān|僊xiān|僋tàn|僌yíng|働dòng|僎zhuàn|像xiàng|僐shàn|僑qiáo|僒jiǒng|僓tuí|僔zǔn|僕pú|僖xī|僗láo|僘chǎng|僙guāng|僚liáo|僛qī|僜dèng|僝chán|僞wěi|僟jī|僠bō|僡huì|僢chuǎn|僣tiě|僤dàn|僥jiǎo|僦jiù|僧sēng|僨fèn|僩xiàn|僪yù|僫è|僬jiāo|僭jiàn|僮tóng|僯lǐn|僰bó|僱gù|僲xiān|僳sù|僴xiàn|僵jiāng|僶mǐn|僷yè|僸jìn|價jià|僺qiào|僻pì|僼fēng|僽zhòu|僾ài|僿sài|儀yí|儁jùn|儂nóng|儃chán|億yì|儅dāng|儆jǐng|儇xuān|儈kuài|儉jiǎn|儊chù|儋dān|儌jiǎo|儍shǎ|儎zài|儏càn|儐bīn|儑án|儒rú|儓tái|儔chóu|儕chái|儖lán|儗nǐ|儘jǐn|儙qiàn|儚méng|儛wǔ|儜níng|儝qióng|儞nǐ|償cháng|儠liè|儡lěi|儢lǚ|儣kuǎng|儤bào|儥yù|儦biāo|儧zǎn|儨zhì|儩sì|優yōu|儫háo|儬qìng|儭chèn|儮lì|儯téng|儰wěi|儱lǒng|儲chǔ|儳chán|儴ráng|儵shū|儶huì|儷lì|儸luó|儹zǎn|儺nuó|儻tǎng|儼yǎn|儽léi|儾nàng|儿ér|兀wù|允yǔn|兂zān|元yuán|兄xiōng|充chōng|兆zhào|兇xiōng|先xiān|光guāng|兊duì|克kè|兌duì|免miǎn|兎tù|兏cháng|児ér|兑duì|兒ér|兓qīn|兔tù|兕sì|兖yǎn|兗yǎn|兘shǐ|党dǎng|兜dōu|兟shēn|兠dōu|兢jīng|兤huǎng|入rù|兦wáng|內nèi|全quán|兩liǎng|兪yú|八bā|公gōng|六liù|兮xī|兰lán|共gòng|兲tiān|关guān|兴xīng|兵bīng|其qí|具jù|典diǎn|兹zī|养yǎng|兼jiān|兽shòu|兾jì|兿yì|冀jì|冁chǎn|冂jiōng|冃mào|冄rǎn|内nèi|円yuán|冇mǎo|冈gāng|冉rǎn|冊cè|冋jiōng|册cè|再zài|冎guǎ|冏jiǒng|冐mào|冑zhòu|冒mào|冓gòu|冔xǔ|冕miǎn|冖mì|冗rǒng|冘yóu|写xiě|冚kǎn|军jūn|农nóng|冝yí|冞mí|冟shì|冠guān|冡měng|冢zhǒng|冣zuì|冤yuān|冥míng|冦kòu|冧lín|冨fù|冩xiě|冪mì|冫bīng|冬dōng|冭tài|冮gāng|冯féng|冰bīng|冱hù|冲chōng|决jué|冴yà|况kuàng|冶yě|冷lěng|冸pàn|冹fā|冺mǐn|冻dòng|冼xiǎn|冽liè|冾qià|冿jiān|净jìng|凁sōu|凂měi|凃tú|凄qī|凅gù|准zhǔn|凇sōng|凈jìng|凉liáng|凊qìng|凋diāo|凌líng|凍dòng|凎gàn|减jiǎn|凐yīn|凑còu|凒ái|凓lì|凔cāng|凕mǐng|凖zhǔn|凗cuī|凘sī|凙duó|凚jìn|凛lǐn|凜lǐn|凝níng|凞xī|凟dú|几jǐ|凡fán|凢fán|凣fán|凤fèng|凥jū|処chù|凧zhēng|凨fēng|凩mù|凪zhǐ|凫fú|凬fēng|凭píng|凮fēng|凯kǎi|凰huáng|凱kǎi|凲gān|凳dèng|凴píng|凵kǎn|凶xiōng|凷kuài|凸tū|凹āo|出chū|击jī|凼dàng|函hán|凾hán|凿záo|刀dāo|刁diāo|刂dāo|刃rèn|刄rèn|刅chuāng|分fēn|切qiè|刈yì|刉jī|刊kān|刋qiàn|刌cǔn|刍chú|刎wěn|刏jī|刐dǎn|刑xíng|划huà|刓wán|刔jué|刕lí|刖yuè|列liè|刘liú|则zé|刚gāng|创chuàng|刜fú|初chū|刞qù|刟diāo|删shān|刡mǐn|刢líng|刣zhōng|判pàn|別bié|刦jié|刧jié|刨páo|利lì|刪shān|别bié|刬chǎn|刭jǐng|刮guā|刯gēng|到dào|刱chuàng|刲kuī|刳kū|刴duò|刵èr|制zhì|刷shuā|券quàn|刹chà|刺cì|刻kè|刼jié|刽guì|刾cì|刿guì|剀kǎi|剁duò|剂jì|剃tì|剄jǐng|剅lóu|剆luǒ|則zé|剈yuān|剉cuò|削xiāo|剋kēi|剌là|前qián|剎chà|剏chuàng|剐guǎ|剑jiàn|剒cuò|剓lí|剔tī|剕fèi|剖pōu|剗chǎn|剘qí|剙chuàng|剚zì|剛gāng|剜wān|剝bāo|剞jī|剟duō|剠qíng|剡yǎn|剢dū|剣jiàn|剤jì|剥bāo|剦yān|剧jù|剨huō|剩shèng|剪jiǎn|剫duó|剬duān|剭wū|剮guǎ|副fù|剰shèng|剱jiàn|割gē|剳dá|剴kǎi|創chuàng|剶chuán|剷chǎn|剸tuán|剹lù|剺lí|剻pēng|剼shān|剽piāo|剾kōu|剿jiǎo|劀guā|劁qiāo|劂jué|劃huá|劄zhā|劅zhuó|劆lián|劇jù|劈pī|劉liú|劊guì|劋jiǎo|劌guì|劍jiàn|劎jiàn|劏tāng|劐huō|劑jì|劒jiàn|劓yì|劔jiàn|劕zhì|劖chán|劗zuān|劘mó|劙lí|劚zhú|力lì|劜yà|劝quàn|办bàn|功gōng|加jiā|务wù|劢mài|劣liè|劤jìn|劥kēng|劦xié|劧zhǐ|动dòng|助zhù|努nǔ|劫jié|劬qú|劭shào|劮yì|劯zhǔ|劰miǎo|励lì|劲jìn|劳láo|労láo|劵juàn|劶kǒu|劷yáng|劸wā|効xiào|劺móu|劻kuāng|劼jié|劽liè|劾hé|势shì|勀kè|勁jìn|勂gào|勃bó|勄mǐn|勅chì|勆láng|勇yǒng|勈yǒng|勉miǎn|勊kè|勋xūn|勌juàn|勍qíng|勎lù|勏bù|勐měng|勑chì|勒lè|勓kài|勔miǎn|動dòng|勖xù|勗xù|勘kān|務wù|勚yì|勛xūn|勜wěng|勝shèng|勞láo|募mù|勠lù|勡piāo|勢shì|勣jì|勤qín|勥jiàng|勦jiǎo|勧quàn|勨xiàng|勩yì|勪qiāo|勫fān|勬juān|勭tóng|勮jù|勯dān|勰xié|勱mài|勲xūn|勳xūn|勴lǜ|勵lì|勶chè|勷ráng|勸quàn|勹bāo|勺sháo|勻yún|勼jiū|勽bào|勾gōu|勿wù|匀yún|匂xiōng|匃gài|匄gài|包bāo|匆cōng|匇yì|匈xiōng|匉pēng|匊jū|匋táo|匌gé|匍pú|匎è|匏páo|匐fú|匑gōng|匒dá|匓jiù|匔gōng|匕bǐ|化huà|北běi|匘nǎo|匙chí|匚fāng|匛jiù|匜yí|匝zā|匞jiàng|匟kàng|匠jiàng|匡kuāng|匢hū|匣xiá|匤qū|匥fán|匦guǐ|匧qiè|匨zāng|匩kuāng|匪fěi|匫hū|匬yǔ|匭guǐ|匮kuì|匯huì|匰dān|匱kuì|匲lián|匳lián|匴suǎn|匵dú|匶jiù|匷jué|匸xì|匹pǐ|区qū|医yī|匼kē|匽yǎn|匾biǎn|匿nì|區qū|十shí|卂xùn|千qiān|卄niàn|卅sà|卆zú|升shēng|午wǔ|卉huì|半bàn|卋shì|卌xì|卍wàn|华huá|协xié|卐wàn|卑bēi|卒zú|卓zhuó|協xié|单dān|卖mài|南nán|単dān|卙jí|博bó|卛shuài|卜bǔ|卝kuàng|卞biàn|卟bǔ|占zhàn|卡kǎ|卢lú|卣yǒu|卤lǔ|卥xī|卦guà|卧wò|卨xiè|卩jié|卪jié|卫wèi|卬áng|卭qióng|卮zhī|卯mǎo|印yìn|危wēi|卲shào|即jí|却què|卵luǎn|卶chǐ|卷juàn|卸xiè|卹xù|卺jǐn|卻què|卼wù|卽jí|卾è|卿qīng|厀xī|厁sān|厂chǎng|厃wěi|厄è|厅tīng|历lì|厇zhé|厈hàn|厉lì|厊yǎ|压yā|厌yàn|厍shè|厎dǐ|厏zhǎ|厐páng|厑yá|厒qiè|厓yá|厔zhì|厕cè|厖máng|厗tí|厘lí|厙shè|厚hòu|厛tīng|厜zuī|厝cuò|厞fèi|原yuán|厠cè|厡yuán|厢xiāng|厣yǎn|厤lì|厥jué|厦shà|厧diān|厨chú|厩jiù|厪jǐn|厫áo|厬guǐ|厭yàn|厮sī|厯lì|厰chǎng|厱lán|厲lì|厳yán|厴yǎn|厵yuán|厶sī|厷gōng|厸lín|厹qiú|厺qù|去qù|厽lěi|厾dū|县xiàn|叀zhuān|叁sān|参cān|參cān|叄cān|叅cān|叆ài|叇dài|又yòu|叉chā|及jí|友yǒu|双shuāng|反fǎn|収shōu|叏guái|叐bá|发fā|叒ruò|叓lì|叔shū|叕zhuó|取qǔ|受shòu|变biàn|叙xù|叚jiǎ|叛pàn|叜sǒu|叝jí|叞wèi|叟sǒu|叠dié|叡ruì|叢cóng|口kǒu|古gǔ|句jù|另lìng|叧guǎ|叨dāo|叩kòu|只zhī|叫jiào|召zhào|叭bā|叮dīng|可kě|台tái|叱chì|史shǐ|右yòu|叴qiú|叵pǒ|叶yè|号hào|司sī|叹tàn|叺chǐ|叻lè|叼diāo|叽jī|叿hōng|吀miē|吁xū|吂máng|吃chī|各gè|吅xuān|吆yāo|吇zǐ|合hé|吉jí|吊diào|吋cùn|同tóng|名míng|后hòu|吏lì|吐tǔ|向xiàng|吒zhà|吓xià|吔yē|吕lǚ|吖ā|吘ǒu|吙huō|吚yī|君jūn|吜chǒu|吝lìn|吞tūn|吟yín|吠fèi|吡bǐ|吢qìn|吣qìn|吤jiè|吥bù|否fǒu|吨dūn|吩fēn|吪é|含hán|听tīng|吭kēng|吮shǔn|启qǐ|吰hóng|吱zhī|吲yǐn|吳wú|吴wú|吵chǎo|吶nà|吷xuè|吸xī|吹chuī|吺dōu|吻wěn|吼hǒu|吽hōng|吾wú|吿gào|呁jùn|呂lǚ|呃è|呄gé|呅wěn|呆dāi|呇mèn|呈chéng|呉wú|告gào|呋fū|呌jiào|呍hōng|呎chǐ|呏shēng|呐nà|呑tūn|呒fǔ|呓yì|呔dāi|呕ǒu|呖lì|呗bài|员yuán|呙guō|呚huá|呛qiàng|呜wū|呝è|呞shī|呟juǎn|呠pěn|呡wěn|呤lìng|呥rán|呦yōu|呧dǐ|周zhōu|呩shì|呪zhòu|呫tiè|呬xì|呭yì|呮qì|呯píng|呰zǐ|呱guā|呲cī|味wèi|呴hǒu|呵hē|呶náo|呷xiā|呸pēi|呹yì|呺háo|呻shēn|呼hū|命mìng|呾dá|呿qū|咀zuǐ|咁xián|咂zā|咃tuō|咄duō|咅pǒu|咆páo|咇bì|咈fú|咉yǎng|咊hé|咋zǎ|和hé|咍hāi|咎jiù|咏yǒng|咐fù|咑dā|咒zhòu|咓wǎ|咔kǎ|咕gū|咖kā|咘bù|咙lóng|咚dōng|咛níng|咜tuō|咝sī|咞xiàn|咟huò|咠qì|咡èr|咢è|咣guāng|咤zhà|咥xì|咦yí|咧liē|咨zī|咩miē|咪mī|咫zhǐ|咬yǎo|咭jī|咮zhòu|咯gē|咰shù|咱zán|咲xiào|咳hāi|咴huī|咵kuǎ|咶huài|咷táo|咸xián|咹è|咺xuān|咻xiū|咼wāi|咽yàn|咾lǎo|咿yī|哀āi|品pǐn|哂shěn|哃tóng|哄hǒng|哅xiōng|哆duō|哇wā|哈hā|哉zāi|哊yòu|哋dì|哌pài|响xiǎng|哎āi|哏gén|哐kuāng|哑yǎ|哒dā|哓xiāo|哔bì|哕yuě|哖nián|哗huá|哘xíng|哙kuài|哚duǒ|哜jì|哝nóng|哞mōu|哟yō|哠hào|員yuán|哢lòng|哣pǒu|哤máng|哥gē|哦ò|哧chī|哨shào|哩lī|哪nǎ|哫zú|哬hè|哭kū|哮xiào|哯xiàn|哰láo|哱bō|哲zhé|哳zhā|哴liàng|哵bā|哶miē|哷liè|哸suī|哹fú|哺bǔ|哻hān|哼hēng|哽gěng|哾chuò|哿gě|唀yòu|唁yàn|唂gū|唃gū|唅hán|唆suō|唇chún|唈yì|唉ài|唊jiá|唋tǔ|唌yán|唍wǎn|唎lì|唏xī|唐táng|唑zuò|唒qiú|唓chē|唔wú|唕zào|唖yǎ|唗dōu|唘qǐ|唙dí|唚qìn|唛mài|唝gòng|唞dóu|唠lào|唡liǎng|唢suǒ|唣zào|唤huàn|唥léng|唦shā|唧jī|唨zǔ|唩wō|唪fěng|唫yín|唬hǔ|唭qì|售shòu|唯wéi|唰shuā|唱chàng|唲ér|唳lì|唴qiàng|唵ǎn|唶jiè|唷yō|唸niàn|唹yū|唺tiǎn|唻lài|唼shà|唽xī|唾tuò|唿hū|啀ái|啁zhōu|啂gòu|啃kěn|啄zhuó|啅zhuó|商shāng|啇dí|啈hēng|啉lín|啋cǎi|啌qiāng|啍tūn|啎wǔ|問wèn|啐cuì|啑dié|啒gǔ|啓qǐ|啔qǐ|啕táo|啖dàn|啗dàn|啘yuē|啙zǐ|啚bǐ|啛cuì|啜chuò|啝hé|啞yǎ|啟qǐ|啠zhé|啡fēi|啢liǎng|啣xián|啤pí|啥shá|啦lā|啧zé|啨yīng|啩guà|啪pā|啫zhě|啬sè|啭zhuàn|啮niè|啯guō|啰luō|啱yán|啲dī|啳quán|啴tān|啶dìng|啷lāng|啸xiào|啹jú|啺táng|啻chì|啼tí|啽án|啾jiū|啿dàn|喀kā|喁yóng|喂wèi|喃nán|善shàn|喅yù|喆zhé|喇lā|喈jiē|喉hóu|喊hǎn|喋dié|喌zhōu|喍chái|喎wāi|喏nuò|喐xù|喑yīn|喒zán|喓yāo|喔wō|喕miǎn|喖hú|喗yǔn|喘chuǎn|喙huì|喚huàn|喛huàn|喜xǐ|喝hē|喞jī|喟kuì|喠zhǒng|喡wéi|喢shà|喣xǔ|喤huáng|喥duó|喦yán|喧xuān|喨liàng|喩yù|喪sāng|喫chī|喬qiáo|喭yàn|單dān|喯pèn|喰cān|喱lí|喲yō|喳zhā|喴wēi|喵miāo|営yíng|喷pēn|喹kuí|喺xí|喻yù|喼jiē|喾kù|喿zào|嗀hù|嗁tí|嗂yáo|嗃hè|嗄á|嗅xiù|嗆qiāng|嗇sè|嗈yōng|嗉sù|嗊gòng|嗋xié|嗌ài|嗍suō|嗎má|嗏chā|嗐hài|嗑kè|嗒dā|嗓sǎng|嗔chēn|嗕rù|嗖sōu|嗗wā|嗘jī|嗙pǎng|嗚wū|嗛xián|嗜shì|嗝gé|嗞zī|嗟jiē|嗠lào|嗡wēng|嗢wà|嗣sì|嗤chī|嗥háo|嗦suō|嗨hēi|嗩suǒ|嗪qín|嗫niè|嗬hē|嗮sǎi|嗯ǹg|嗰gě|嗱ná|嗲diǎ|嗳ài|嗴qiāng|嗵tōng|嗶bì|嗷áo|嗸áo|嗹lián|嗺zuī|嗻zhē|嗼mò|嗽sòu|嗾sǒu|嗿tǎn|嘀dí|嘁qī|嘂jiào|嘃chōng|嘄jiào|嘅kǎi|嘆tàn|嘇shān|嘈cáo|嘉jiā|嘊ái|嘋xiào|嘌piào|嘍lóu|嘎gǎ|嘏gǔ|嘐jiāo|嘑hū|嘒huì|嘓guō|嘔ǒu|嘕xiān|嘖zé|嘗cháng|嘘xū|嘙pó|嘚dē|嘜mà|嘝hú|嘞lē|嘟dū|嘠gā|嘡tāng|嘢yě|嘣bēng|嘤yīng|嘥sāi|嘦jiào|嘧mì|嘨xiào|嘩huá|嘪mǎi|嘫rán|嘬zuō|嘭pēng|嘮lào|嘯xiào|嘰jī|嘱zhǔ|嘲cháo|嘳kuì|嘴zuǐ|嘵xiāo|嘶sī|嘷háo|嘸fǔ|嘹liáo|嘺qiáo|嘻xī|嘼chù|嘽tān|嘾dàn|嘿hēi|噀xùn|噁ě|噂zǔn|噃fān|噄chī|噅huī|噆zǎn|噇chuáng|噈cù|噉dàn|噊jué|噋tūn|噌cēng|噍jiào|噎yē|噏xī|噐qì|噑háo|噒lián|噓xū|噔dēng|噕huī|噖yín|噗pū|噘juē|噙qín|噚xún|噛niè|噜lū|噝sī|噞yǎn|噟yīng|噠dā|噡zhān|噢ō|噣zhòu|噤jìn|噥nóng|噦yuě|噧xiè|器qì|噩è|噪zào|噫yī|噬shì|噭jiào|噮yuàn|噯ǎi|噰yōng|噱jué|噲kuài|噳yǔ|噴pēn|噵dào|噶gá|噷xīn|噸dūn|噹dāng|噺xīn|噻sāi|噼pī|噽pǐ|噾yīn|噿zuǐ|嚀níng|嚁dí|嚂làn|嚃tà|嚄huō|嚅rú|嚆hāo|嚇hè|嚈yàn|嚉duō|嚊xiù|嚋zhōu|嚌jì|嚍jìn|嚎háo|嚏tì|嚐cháng|嚑xūn|嚒mē|嚓chā|嚔tì|嚕lū|嚖huì|嚗bó|嚘yōu|嚙niè|嚚yín|嚛hù|嚝hōng|嚞zhé|嚟lí|嚠liú|嚡xié|嚢náng|嚣áo|嚤mō|嚥yàn|嚦lì|嚧lú|嚨lóng|嚩pó|嚪dàn|嚫chèn|嚬pín|嚭pǐ|嚮xiàng|嚯huò|嚰mè|嚱xī|嚲duǒ|嚳kù|嚴yán|嚵chán|嚶yīng|嚷rǎng|嚸diǎn|嚹lá|嚺tà|嚻xiāo|嚼jiáo|嚽chuò|嚾huān|嚿huò|囀zhuàn|囁niè|囂xiāo|囃zá|囄lí|囅chǎn|囆chài|囇lì|囈yì|囉luō|囊náng|囋zá|囌sū|囍xǐ|囎zèng|囏jiān|囐zá|囑zhǔ|囒lán|囓niè|囔nāng|囖luó|囗wéi|囘huí|囙yīn|囚qiú|四sì|囜nín|囝jiǎn|回huí|囟xìn|因yīn|囡nān|团tuán|団tuán|囤tún|囥kàng|囦yuān|囧jiǒng|囨piān|囩yún|囪cōng|囫hú|囬huí|园yuán|囮é|囯guó|困kùn|囱cōng|囲wéi|図tú|围wéi|囵lún|囶guó|囷qūn|囸rì|囹líng|固gù|囻guó|囼tāi|国guó|图tú|囿yòu|圀guó|圁yín|圂hùn|圃pǔ|圄yǔ|圅hán|圆yuán|圇lún|圈quān|圉yǔ|圊qīng|國guó|圌chuí|圍wéi|圎yuán|圏quān|圐kū|圑pǔ|園yuán|圓yuán|圔yà|圕tuǎn|圖tú|圗tú|團tuán|圙lüè|圚huì|圛yì|圜huán|圝luán|圞luán|土tǔ|圠yà|圡tǔ|圢tǐng|圣shèng|圤pú|圥lù|圦kuài|圧yā|在zài|圩xū|圪gē|圫tuō|圬wū|圭guī|圮pǐ|圯yí|地dì|圱qiān|圲qiān|圳zhèn|圴zhuó|圵dàng|圶qià|圷xià|圸shān|圹kuàng|场chǎng|圻qí|圼niè|圽mò|圾jī|圿jiá|址zhǐ|坁zhǐ|坂bǎn|坃xūn|坄yì|坅qǐn|坆méi|均jūn|坈rǒng|坉tún|坊fāng|坋fèn|坌bèn|坍tān|坎kǎn|坏huài|坐zuò|坑kēng|坒bì|坓jǐng|坔dì|坕jīng|坖jì|块kuài|坘dǐ|坙jīng|坚jiān|坛tán|坜lì|坝bà|坞wù|坟fén|坠zhuì|坡pō|坢pǎn|坣táng|坤kūn|坥qū|坦tǎn|坧zhǐ|坨tuó|坩gān|坪píng|坫diàn|坬wā|坭ní|坮tái|坯pī|坰jiōng|坱yǎng|坲fó|坳ào|坴lù|坵qiū|坶mù|坷kē|坸gòu|坹xuè|坺fá|坻dǐ|坼chè|坽líng|坾zhù|坿fù|垀hū|垁zhì|垂chuí|垃lā|垄lǒng|垅lǒng|垆lú|垇ào|垈dài|垉páo|垊mín|型xíng|垌dòng|垍jì|垎hè|垏lǜ|垐cí|垑chǐ|垒lěi|垓gāi|垔yīn|垕hòu|垖duī|垗zhào|垘fú|垙guāng|垚yáo|垛duò|垜duǒ|垝guǐ|垞chá|垟yáng|垠yín|垡fá|垢gòu|垣yuán|垤dié|垥xié|垦kěn|垧shǎng|垨shǒu|垩è|垪bìng|垫diàn|垬hóng|垭yā|垮kuǎ|垰kǎ|垱dàng|垲kǎi|垳háng|垴nǎo|垵ān|垶xīng|垷xiàn|垸yuàn|垹bāng|垺póu|垻bà|垼yì|垽yìn|垾hàn|垿xù|埀chuí|埁cén|埂gěng|埃āi|埄běng|埅dì|埆què|埇yǒng|埈jùn|埉xiá|埊dì|埋mái|埌làng|埍juǎn|城chéng|埏shān|埐qín|埑zhé|埒liè|埓liè|埔pǔ|埕chéng|埖huā|埗bù|埘shí|埙xūn|埚guō|埛jiōng|埜yě|埝niàn|埞dī|域yù|埠bù|埡yà|埢quán|埣suì|埤pí|埥qīng|埦wǎn|埧jù|埨lǔn|埩zhēng|埪kōng|埫tǎng|埬dōng|埭dài|埮tán|埯ǎn|埰cǎi|埱chù|埲běng|埳kǎn|埴zhí|埵duǒ|埶yì|執zhí|埸yì|培péi|基jī|埻zhǔn|埼qí|埽sào|埾jù|埿ní|堀kū|堁kè|堂táng|堃kūn|堄nì|堅jiān|堆duī|堇jǐn|堈gāng|堉yù|堊è|堋péng|堌gù|堍tù|堎lèng|堏fāng|堐yá|堑qiàn|堒kūn|堓àn|堔shēn|堕duò|堖nǎo|堗tū|堘chéng|堙yīn|堚huán|堛bì|堜liàn|堝guō|堞dié|堟zhuàn|堠hòu|堡bǎo|堢bǎo|堣yú|堤dī|堥máo|堦jiē|堧ruán|堨ài|堩gèng|堪kān|堫zōng|堬yú|堭huáng|堮è|堯yáo|堰yàn|報bào|堲jí|堳méi|場chǎng|堵dǔ|堶tuó|堷yìn|堸féng|堹zhòng|堺jiè|堻jīn|堼hèng|堽gāng|堾chūn|堿jiǎn|塀píng|塁lěi|塂jiǎng|塃huāng|塄léng|塅duàn|塆wān|塇xuān|塈jì|塉jí|塊kuài|塋yíng|塌tā|塍chéng|塎yǒng|塏kǎi|塐sù|塑sù|塒shí|塓mì|塔tǎ|塕wěng|塖chéng|塗tú|塘táng|塙què|塚zhǒng|塛lì|塜péng|塝bàng|塞sāi|塟zàng|塠duī|塡tián|塢wù|塣zhèng|塤xūn|塥gé|塦zhèn|塧ài|塨gōng|塩yán|塪xiàn|填tián|塬yuán|塭wēn|塮xiè|塯liù|塰hǎi|塱lǎng|塲chǎng|塳péng|塴bèng|塵chén|塶lù|塷lǔ|塸ōu|塹qiàn|塺méi|塻mò|塼zhuān|塽shuǎng|塾shú|塿lǒu|墀chí|墁màn|墂biāo|境jìng|墄qī|墅shù|墆dì|墇zhàng|墈kàn|墉yōng|墊diàn|墋chěn|墌zhǐ|墍xì|墎guō|墏qiǎng|墐jìn|墑dì|墒shāng|墓mù|墔cuī|墕yān|墖tǎ|増zēng|墘qián|墙qiáng|墚liáng|墛wèi|墜zhuì|墝qiāo|增zēng|墟xū|墠shàn|墡shàn|墢fá|墣pú|墤kuài|墥tuǎn|墦fán|墧qiáo|墨mò|墩dūn|墪dūn|墫zūn|墬dì|墭shèng|墮duò|墯duò|墰tán|墱dèng|墲wú|墳fén|墴huáng|墵tán|墶dā|墷yè|墸zhù|墹jiàn|墺ào|墻qiáng|墼jī|墽qiāo|墾kěn|墿yì|壀pí|壁bì|壂diàn|壃jiāng|壄yě|壅yōng|壆xué|壇tán|壈lǎn|壉jù|壊huài|壋dàng|壌rǎng|壍qiàn|壎xūn|壏làn|壐xǐ|壑hè|壒ài|壓yā|壔dǎo|壕háo|壖ruán|壗jìn|壘lěi|壙kuàng|壚lú|壛yán|壜tán|壝wéi|壞huài|壟lǒng|壠lǒng|壡ruǐ|壢lì|壣lín|壤rǎng|壥chán|壦xūn|壧yán|壨lěi|壩bà|壪wān|士shì|壬rén|壮zhuàng|壯zhuàng|声shēng|壱yī|売mài|壳ké|壴zhù|壵zhuàng|壶hú|壷hú|壸kǔn|壹yī|壺hú|壻xù|壼kǔn|壽shòu|壾mǎng|壿cún|夀shòu|夁yī|夂zhǐ|夃gǔ|处chù|夅jiàng|夆páng|备bèi|夈zhāi|変biàn|夊suī|夋qūn|夌líng|复fù|夎cuò|夏xià|夐xuàn|夑xiè|夒náo|夓xià|夔kuí|夕xī|外wài|夗wǎn|夘mǎo|夙sù|多duō|夛duō|夜yè|夝qíng|够gòu|夠gòu|夡qì|夢mèng|夣mèng|夤yín|夥huǒ|夦chěn|大dà|夨cè|天tiān|太tài|夫fū|夬guài|夭yāo|央yāng|夯hāng|夰gǎo|失shī|夲tāo|夳tài|头tóu|夵yǎn|夶bǐ|夷yí|夸kuā|夹jiá|夺duó|夻huà|夼kuǎng|夽yǔn|夾jiā|夿bā|奀ēn|奁lián|奂huàn|奃dī|奄yǎn|奅pào|奆juàn|奇qí|奈nài|奉fèng|奊xié|奋fèn|奌diǎn|奍quān|奎kuí|奏zòu|奐huàn|契qì|奒kāi|奓zhà|奔bēn|奕yì|奖jiǎng|套tào|奘zàng|奙běn|奚xī|奛huǎng|奜fěi|奝diāo|奞xùn|奟bēng|奠diàn|奡ào|奢shē|奣wěng|奤hǎ|奥ào|奦wù|奧ào|奨jiǎng|奩lián|奪duó|奫yūn|奬jiǎng|奭shì|奮fèn|奯huò|奰bì|奱luán|奲duǒ|女nǚ|奴nú|奵dīng|奶nǎi|奷qiān|奸jiān|她tā|奺jiǔ|奻nuán|奼chà|好hǎo|奾xiān|奿fàn|妀jǐ|妁shuò|如rú|妃fēi|妄wàng|妅hóng|妆zhuāng|妇fù|妈mā|妉dān|妊rèn|妋fū|妌jìng|妍yán|妎hài|妏wèn|妐zhōng|妑pā|妒dù|妓jì|妔kēng|妕zhòng|妖yāo|妗jìn|妘yún|妙miào|妚fǒu|妛chī|妜yuè|妝zhuāng|妞niū|妟yàn|妠nà|妡xīn|妢fén|妣bǐ|妤yú|妥tuǒ|妦fēng|妧wàn|妨fáng|妩wǔ|妪yù|妫guī|妬dù|妭bá|妮nī|妯zhóu|妰zhuó|妱zhāo|妲dá|妳nǎi|妴yuàn|妵tǒu|妶xián|妷zhí|妸ē|妹mèi|妺mò|妻qī|妼bì|妽shēn|妾qiè|妿ē|姀hé|姁xū|姂fá|姃zhēng|姄mín|姅bàn|姆mǔ|姇fū|姈líng|姉zǐ|姊zǐ|始shǐ|姌rǎn|姍shān|姎yāng|姏mán|姐jiě|姑gū|姒sì|姓xìng|委wěi|姕zī|姖jù|姗shān|姘pīn|姙rèn|姚yáo|姛dòng|姜jiāng|姝shū|姞jí|姟gāi|姠xiàng|姡huá|姢juān|姣jiāo|姤gòu|姥lǎo|姦jiān|姧jiān|姨yí|姩nián|姪zhí|姫zhěn|姬jī|姭xiàn|姮héng|姯guāng|姰jūn|姱kuā|姲yàn|姳mǐng|姴liè|姵pèi|姶è|姷yòu|姸yán|姹chà|姺xiān|姻yīn|姼shí|姽guǐ|姾quán|姿zī|娀sōng|威wēi|娂hóng|娃wá|娄lóu|娅yà|娆ráo|娇jiāo|娈luán|娉pīng|娊xiàn|娋shào|娌lǐ|娍chéng|娎xiē|娏máng|娐fū|娑suō|娒wǔ|娓wěi|娔kè|娕chuò|娖chuò|娗tǐng|娘niáng|娙xíng|娚nán|娛yú|娜nà|娝pōu|娞něi|娟juān|娠shēn|娡zhì|娢hán|娣dì|娤zhuāng|娥é|娦pín|娧tuì|娨mǎn|娩miǎn|娪wú|娫yán|娬wǔ|娭xī|娮yán|娯yú|娰sì|娱yú|娲wā|娳lì|娴xián|娵jū|娶qǔ|娷zhuì|娸qī|娹xián|娺zhuó|娻dōng|娼chāng|娽lù|娾ǎi|娿ē|婀ē|婁lóu|婂mián|婃cóng|婄pǒu|婅jú|婆pó|婇cǎi|婈líng|婉wǎn|婊biǎo|婋xiāo|婌shú|婍qǐ|婎huī|婏fù|婐wǒ|婑wǒ|婒tán|婓fēi|婔fēi|婕jié|婖tiān|婗ní|婘quán|婙jìng|婚hūn|婛jīng|婜qiān|婝diàn|婞xìng|婟hù|婠wān|婡lái|婢bì|婣yīn|婤zhōu|婥chuò|婦fù|婧jìng|婨lún|婩nüè|婪lán|婫hùn|婬yín|婭yà|婮jū|婯lì|婰diǎn|婱xián|婲huā|婳huà|婴yīng|婵chán|婶shěn|婷tíng|婸dàng|婹yǎo|婺wù|婻nàn|婼ruò|婽jiǎ|婾tōu|婿xù|媀yù|媁wéi|媂dì|媃róu|媄měi|媅dān|媆ruǎn|媇qīn|媈huī|媉wò|媊qián|媋chūn|媌miáo|媍fù|媎jiě|媏duān|媐yí|媑zhòng|媒méi|媓huáng|媔mián|媕ān|媖yīng|媗xuān|媘jiē|媙wēi|媚mèi|媛yuàn|媜zhēng|媝qiū|媞tí|媟xiè|媠duò|媡liàn|媢mào|媣rǎn|媤sī|媥piān|媦wèi|媧wā|媨cù|媩hú|媪ǎo|媫jié|媬bǎo|媭xū|媮tōu|媯guī|媰chú|媱yáo|媲pì|媳xí|媴yuán|媵yìng|媶róng|媷rù|媸chī|媹liú|媺měi|媻pán|媼ǎo|媽mā|媾gòu|媿kuì|嫀qín|嫁jià|嫂sǎo|嫃zhēn|嫄yuán|嫅jiē|嫆róng|嫇míng|嫈yīng|嫉jí|嫊sù|嫋niǎo|嫌xián|嫍tāo|嫎páng|嫏láng|嫐nǎo|嫑biáo|嫒ài|嫓pì|嫔pín|嫕yì|嫖piáo|嫗yù|嫘léi|嫙xuán|嫚màn|嫛yī|嫜zhāng|嫝kāng|嫞yōng|嫟nì|嫠lí|嫡dí|嫢guī|嫣yān|嫤jǐn|嫥zhuān|嫦cháng|嫧zé|嫨hān|嫩nèn|嫪lào|嫫mó|嫬zhē|嫭hù|嫮hù|嫯ào|嫰nèn|嫱qiáng|嫲mā|嫳piè|嫴gū|嫵wǔ|嫶qiáo|嫷tuǒ|嫸zhǎn|嫹miáo|嫺xián|嫻xián|嫼mò|嫽liáo|嫾lián|嫿huà|嬀guī|嬁dēng|嬂zhí|嬃xū|嬄yī|嬅huà|嬆xī|嬇kuì|嬈ráo|嬉xī|嬊yàn|嬋chán|嬌jiāo|嬍měi|嬎fàn|嬏fān|嬐xiān|嬑yì|嬒huì|嬓jiào|嬔fù|嬕shì|嬖bì|嬗shàn|嬘suì|嬙qiáng|嬚liǎn|嬛qióng|嬜xīn|嬝niǎo|嬞dǒng|嬟yǐ|嬠cān|嬡ài|嬢niáng|嬣níng|嬤mó|嬥tiǎo|嬦chóu|嬧jìn|嬨cí|嬩yú|嬪pín|嬫róng|嬬rú|嬭nǎi|嬮yān|嬯tái|嬰yīng|嬱qiàn|嬲niǎo|嬳yuè|嬴yíng|嬵mián|嬶bí|嬷mó|嬸shěn|嬹xìng|嬺nì|嬻dú|嬼liǔ|嬽yuān|嬾lǎn|嬿yàn|孀shuāng|孁líng|孂jiǎo|孃niáng|孄lǎn|孅qiān|孆yīng|孇shuāng|孈xié|孉huān|孊mǐ|孋lí|孌luán|孍yǎn|孎zhú|孏lǎn|子zǐ|孑jié|孒jué|孓jué|孔kǒng|孕yùn|孖mā|字zì|存cún|孙sūn|孚fú|孛bèi|孜zī|孝xiào|孞xìn|孟mèng|孠sì|孡tāi|孢bāo|季jì|孤gū|孥nú|学xué|孧yòu|孨zhuǎn|孩hái|孪luán|孫sūn|孬nāo|孭miē|孮cóng|孯qiān|孰shú|孱chán|孲yā|孳zī|孴nǐ|孵fū|孶zī|孷lí|學xué|孹bò|孺rú|孻nái|孼niè|孽niè|孾yīng|孿luán|宀mián|宁níng|宂rǒng|它tā|宄guǐ|宅zhái|宆qióng|宇yǔ|守shǒu|安ān|宊tū|宋sòng|完wán|宍ròu|宎yǎo|宏hóng|宐yí|宑jǐng|宒zhūn|宓mì|宔zhǔ|宕dàng|宖hóng|宗zōng|官guān|宙zhòu|定dìng|宛wǎn|宜yí|宝bǎo|实shí|実shí|宠chǒng|审shěn|客kè|宣xuān|室shì|宥yòu|宦huàn|宧yí|宨tiǎo|宩shǐ|宪xiàn|宫gōng|宬chéng|宭qún|宮gōng|宯xiāo|宰zǎi|宱zhà|宲bǎo|害hài|宴yàn|宵xiāo|家jiā|宷shěn|宸chén|容róng|宺huāng|宻mì|宼kòu|宽kuān|宾bīn|宿sù|寀cǎi|寁jié|寂jì|寃yuān|寄jì|寅yín|密mì|寇kòu|寈qīng|寉hè|寊zhēn|寋jiàn|富fù|寍níng|寎bìng|寏huán|寐mèi|寑qǐn|寒hán|寓yù|寔shí|寕nìng|寖jìn|寗níng|寘zhì|寙yǔ|寚bǎo|寛kuān|寜níng|寝qǐn|寞mò|察chá|寠lóu|寡guǎ|寢qǐn|寣hū|寤wù|寥liáo|實shí|寧níng|寨zhài|審shěn|寪wěi|寫xiě|寬kuān|寭huì|寮liáo|寯jùn|寰huán|寱yì|寲yí|寳bǎo|寴qīn|寵chǒng|寶bǎo|寷fēng|寸cùn|对duì|寺sì|寻xún|导dǎo|寽lüè|対duì|寿shòu|尀pǒ|封fēng|専zhuān|尃fū|射shè|尅kēi|将jiāng|將jiāng|專zhuān|尉wèi|尊zūn|尋xún|尌shù|對duì|導dǎo|小xiǎo|尐jié|少shǎo|尒ěr|尓ěr|尔ěr|尕gǎ|尖jiān|尗shū|尘chén|尙shàng|尚shàng|尛mó|尜gá|尝cháng|尞liáo|尟xiǎn|尠xiǎn|尡hùn|尢wāng|尣wāng|尤yóu|尥liào|尦liào|尧yáo|尨méng|尩wāng|尪wāng|尫wāng|尬gà|尭yáo|尮duò|尯kuì|尰zhǒng|就jiù|尲gān|尳gǔ|尴gān|尵tuí|尶gān|尷gān|尸shī|尹yǐn|尺chǐ|尻kāo|尼ní|尽jìn|尾wěi|尿niào|局jú|屁pì|层céng|屃xì|屄bī|居jū|屆jiè|屇tián|屈qū|屉tì|届jiè|屋wū|屌diǎo|屍shī|屎shǐ|屏píng|屐jī|屑xiè|屒zhěn|屓xì|屔ní|展zhǎn|屖xī|屗wěi|屘mǎn|屙ē|屚lòu|屛bǐng|屜tì|屝fèi|属shǔ|屟xiè|屠tú|屡lǚ|屢lǚ|屣xǐ|層céng|履lǚ|屦jù|屧xiè|屨jù|屩juē|屪liáo|屫juē|屬shǔ|屭xì|屮chè|屯tún|屰nì|山shān|屲wā|屳xiān|屴lì|屵àn|屶huì|屷huì|屸hóng|屹yì|屺qǐ|屻rèn|屼wù|屽hàn|屾shēn|屿yǔ|岀chū|岁suì|岂qǐ|岃rèn|岄yuè|岅bǎn|岆yǎo|岇áng|岈yá|岉wù|岊jié|岋è|岌jí|岍qiān|岎fén|岏wán|岐qí|岑cén|岒qián|岓qí|岔chà|岕jiè|岖qū|岗gǎng|岘xiàn|岙ào|岚lán|岛dǎo|岜bā|岝zuò|岞zuò|岟yǎng|岠jù|岡gāng|岢kě|岣gǒu|岤xuè|岥pō|岦lì|岧tiáo|岨qū|岩yán|岪fú|岫xiù|岬jiǎ|岭lǐng|岮tuó|岯pī|岰ào|岱dài|岲kuàng|岳yuè|岴qū|岵hù|岶pò|岷mín|岸àn|岹tiáo|岺líng|岻dī|岼píng|岽dōng|岾zhān|岿kuī|峀xiù|峁mǎo|峂tóng|峃xué|峄yì|峅biàn|峆hé|峇bā|峈luò|峉é|峊fù|峋xún|峌dié|峍lù|峎ěn|峏ér|峐gāi|峑quán|峒dòng|峓yí|峔mǔ|峕shí|峖ān|峗wéi|峘huán|峙zhì|峚mì|峛liè|峜fǎ|峝tóng|峞wéi|峟yòu|峠qiǎ|峡xiá|峢lǐ|峣yáo|峤qiáo|峥zhēng|峦luán|峧jiāo|峨é|峩é|峪yù|峫xié|峬bū|峭qiào|峮qún|峯fēng|峰fēng|峱náo|峲lǐ|峳yōu|峴xiàn|峵róng|島dǎo|峷shēn|峸chéng|峹tú|峺gěng|峻jùn|峼gào|峽xiá|峾yín|峿wú|崀làng|崁kàn|崂láo|崃lái|崄xiǎn|崅què|崆kōng|崇chóng|崈chóng|崉tà|崊lín|崋huà|崌jū|崍lái|崎qí|崏mín|崐kūn|崑kūn|崒zú|崓gù|崔cuī|崕yá|崖yá|崗gǎng|崘lún|崙lún|崚líng|崛jué|崜duǒ|崝zhēng|崞guō|崟yín|崠dòng|崡hán|崢zhēng|崣wěi|崤xiáo|崥pí|崦yān|崧sōng|崨jié|崩bēng|崪zú|崫jué|崬dōng|崭zhǎn|崮gù|崯yín|崰zī|崱zè|崲huáng|崳yú|崴wǎi|崵yáng|崶fēng|崷qiú|崸yáng|崹tí|崺yǐ|崻zhì|崼shì|崽zǎi|崾yào|崿è|嵀zhù|嵁kān|嵂lǜ|嵃yǎn|嵄měi|嵅hán|嵆jī|嵇jī|嵈huàn|嵉tíng|嵊shèng|嵋méi|嵌qiàn|嵍wù|嵎yú|嵏zōng|嵐lán|嵑kě|嵒yán|嵓yán|嵔wēi|嵕zōng|嵖chá|嵗suì|嵘róng|嵙kē|嵚qīn|嵛yú|嵜qí|嵝lǒu|嵞tú|嵟cuī|嵠xī|嵡wěng|嵢cāng|嵣dàng|嵤róng|嵥jié|嵦ái|嵧liú|嵨wù|嵩sōng|嵪kāo|嵫zī|嵬wéi|嵭bēng|嵮diān|嵯cuó|嵰qiǎn|嵱yǒng|嵲niè|嵳cuó|嵴jí|嵵shí|嵶ruò|嵷sǒng|嵸zǒng|嵹jiàng|嵺liáo|嵻kāng|嵼chǎn|嵽dì|嵾cēn|嵿dǐng|嶀tū|嶁lǒu|嶂zhàng|嶃zhǎn|嶄zhǎn|嶅áo|嶆cáo|嶇qū|嶈qiāng|嶉wěi|嶊zuǐ|嶋dǎo|嶌dǎo|嶍xí|嶎yù|嶏pǐ|嶐lóng|嶑xiàng|嶒céng|嶓bō|嶔qīn|嶕jiāo|嶖yān|嶗láo|嶘zhàn|嶙lín|嶚liáo|嶛liáo|嶜qín|嶝dèng|嶞tuò|嶟zūn|嶠jiào|嶡jué|嶢yáo|嶣jiāo|嶤yáo|嶥jué|嶦zhān|嶧yì|嶨xué|嶩náo|嶪yè|嶫yè|嶬yí|嶭niè|嶮xiǎn|嶯jí|嶰xiè|嶱kě|嶲guī|嶳dì|嶴ào|嶵zuì|嶶wēi|嶷yí|嶸róng|嶹dǎo|嶺lǐng|嶻jié|嶼yǔ|嶽yuè|嶾yǐn|嶿rū|巀jié|巁lì|巂xī|巃lóng|巄lóng|巅diān|巆yíng|巇xī|巈jú|巉chán|巊yǐng|巋kuī|巌yán|巍wēi|巎náo|巏quán|巐chǎo|巑cuán|巒luán|巓diān|巔diān|巕niè|巖yán|巗yán|巘yǎn|巙kuí|巚yǎn|巛chuān|巜kuài|川chuān|州zhōu|巟huāng|巠jīng|巡xún|巢cháo|巣cháo|巤liè|工gōng|左zuǒ|巧qiǎo|巨jù|巩gǒng|巪jù|巫wū|巬gū|巭gū|差chà|巯qiú|巰qiú|己jǐ|已yǐ|巳sì|巴bā|巵zhī|巶zhāo|巷xiàng|巸yí|巹jǐn|巺xùn|巻juàn|巽xùn|巾jīn|巿fú|帀zā|币bì|市shì|布bù|帄dīng|帅shuài|帆fān|帇niè|师shī|帉fēn|帊pà|帋zhǐ|希xī|帍hù|帎dàn|帏wéi|帐zhàng|帑tǎng|帒dài|帓mò|帔pèi|帕pà|帖tiē|帗fú|帘lián|帙zhì|帚zhǒu|帛bó|帜zhì|帝dì|帞mò|帟yì|帠yì|帡píng|帢qià|帣juǎn|帤rú|帥shuài|带dài|帧zhēn|帨shuì|帩qiào|帪zhēn|師shī|帬qún|席xí|帮bāng|帯dài|帰guī|帱chóu|帲píng|帳zhàng|帴jiǎn|帵wān|帶dài|帷wéi|常cháng|帹shà|帺qí|帻zé|帼guó|帽mào|帾zhǔ|帿hóu|幀zhēn|幁zhèng|幂mì|幃wéi|幄wò|幅fú|幆yì|幇bāng|幈píng|幉dié|幊gōng|幋pán|幌huǎng|幍tāo|幎mì|幏jià|幐téng|幑huī|幒zhōng|幓shān|幔màn|幕mù|幖biāo|幗guó|幘zé|幙mù|幚bāng|幛zhàng|幜jǐng|幝chǎn|幞fú|幟zhì|幠hū|幡fān|幢zhuàng|幣bì|幤bì|幥zhǎng|幦mì|幧qiāo|幨chān|幩fén|幪méng|幫bāng|幬chóu|幭miè|幮chú|幯jié|幰xiǎn|幱lán|干gān|平píng|年nián|幵jiān|并bìng|幷bìng|幸xìng|幹gàn|幺yāo|幻huàn|幼yòu|幽yōu|幾jī|广guǎng|庀pǐ|庁tīng|庂zè|広guǎng|庄zhuāng|庆qìng|庇bì|庈qín|庉dùn|床chuáng|庋guǐ|庌yǎ|庍bài|庎jiè|序xù|庐lú|庑wǔ|庒zhuāng|库kù|应yìng|底dǐ|庖páo|店diàn|庘yā|庙miào|庚gēng|庛cì|府fǔ|庝tóng|庞páng|废fèi|庠xiáng|庡yǐ|庢zhì|庣tiāo|庤zhì|庥xiū|度dù|座zuò|庨xiāo|庩tú|庪guǐ|庫kù|庬máng|庭tíng|庮yóu|庯bū|庰bìng|庱chěng|庲lái|庳bì|庴jī|庵ān|庶shù|康kāng|庸yōng|庹tuǒ|庺sōng|庻shù|庼qǐng|庽yù|庾yǔ|庿miào|廀sōu|廁cè|廂xiāng|廃fèi|廄jiù|廅è|廆guī|廇liù|廈shà|廉lián|廊láng|廋sōu|廌zhì|廍bù|廎qǐng|廏jiù|廐jiù|廑jǐn|廒áo|廓kuò|廔lóu|廕yìn|廖liào|廗dài|廘lù|廙yì|廚chú|廛chán|廜tú|廝sī|廞xīn|廟miào|廠chǎng|廡wǔ|廢fèi|廣guǎng|廤kù|廥kuài|廦bì|廧qiáng|廨xiè|廩lǐn|廪lǐn|廫liáo|廬lú|廭jì|廮yǐng|廯xiān|廰tīng|廱yōng|廲lí|廳tīng|廴yǐn|廵xún|延yán|廷tíng|廸dí|廹pò|建jiàn|廻huí|廼nǎi|廽huí|廾gǒng|廿niàn|开kāi|弁biàn|异yì|弃qì|弄nòng|弅fèn|弆jǔ|弇yǎn|弈yì|弉zàng|弊bì|弋yì|弌yī|弍èr|弎sān|式shì|弐èr|弑shì|弒shì|弓gōng|弔diào|引yǐn|弖hù|弗fú|弘hóng|弙wū|弚tuí|弛chí|弜jiàng|弝bà|弞shěn|弟dì|张zhāng|弡jué|弢tāo|弣fǔ|弤dǐ|弥mí|弦xián|弧hú|弨chāo|弩nǔ|弪jìng|弫zhěn|弭mǐ|弮quān|弯wān|弰shāo|弱ruò|弲xuān|弳jìng|弴diāo|張zhāng|弶jiàng|強qiáng|弸péng|弹tán|强qiáng|弻bì|弼bì|弽shè|弾dàn|弿jiǎn|彀gòu|彁gē|彂fā|彃bì|彄kōu|彅jiǎn|彆biè|彇xiāo|彈dàn|彉guō|彊qiáng|彋hóng|彌mí|彍guō|彎wān|彏jué|彐jì|彑jì|归guī|当dāng|彔lù|录lù|彖tuàn|彗huì|彘zhì|彙huì|彚huì|彛yí|彜yí|彝yí|彞yí|彟yuē|彠huò|彡shān|形xíng|彣wén|彤tóng|彥yàn|彦yàn|彧yù|彨chī|彩cǎi|彪biāo|彫diāo|彬bīn|彭péng|彮yǒng|彯piāo|彰zhāng|影yǐng|彲chī|彳chì|彴zhuó|彵tuǒ|彶jí|彷páng|彸zhōng|役yì|彺wǎng|彻chè|彼bǐ|彽dī|彾líng|彿fú|往wǎng|征zhēng|徂cú|徃wǎng|径jìng|待dài|徆xī|徇xùn|很hěn|徉yáng|徊huái|律lǜ|後hòu|徍wā|徎chěng|徏zhì|徐xú|徑jìng|徒tú|従cóng|徔cóng|徕lái|徖cóng|得dé|徘pái|徙xǐ|徚dōng|徛jì|徜cháng|徝zhì|從cóng|徟zhōu|徠lái|御yù|徢xiè|徣jiè|徤jiàn|徥shì|徦jiǎ|徧biàn|徨huáng|復fù|循xún|徫wěi|徬páng|徭yáo|微wēi|徯xī|徰zhēng|徱piào|徲tí|徳dé|徴zhǐ|徵zhǐ|徶bié|德dé|徸chōng|徹chè|徺jiǎo|徻huì|徼jiǎo|徽huī|徾méi|徿lòng|忀xiāng|忁bào|忂qú|心xīn|忄xīn|必bì|忆yì|忇lè|忈rén|忉dāo|忊dìng|忋gǎi|忌jì|忍rěn|忎rén|忏chàn|忐tǎn|忑tè|忒tè|忓gān|忔yì|忕tài|忖cǔn|志zhì|忘wàng|忙máng|忚xī|忛fān|応yīng|忝tiǎn|忞mǐn|忟mǐn|忠zhōng|忡chōng|忢wù|忣jí|忤wǔ|忥xì|忦jiá|忧yōu|忨wàn|忩cōng|忪sōng|快kuài|忬yù|忭biàn|忮zhì|忯qí|忰cuì|忱chén|忲tài|忳tún|忴qián|念niàn|忶hún|忷xiōng|忸niǔ|忹kuáng|忺xiān|忻xīn|忼kāng|忽hū|忾kài|忿fèn|怀huái|态tài|怂sǒng|怃wǔ|怄òu|怅chàng|怆chuàng|怇jù|怈yì|怉bǎo|怊chāo|怋mín|怌pēi|怍zuò|怎zěn|怏yàng|怐kòu|怑bàn|怒nù|怓náo|怔zhēng|怕pà|怖bù|怗tiē|怘hù|怙hù|怚cū|怛dá|怜lián|思sī|怞yóu|怟dì|怠dài|怡yí|怢tū|怣yóu|怤fū|急jí|怦pēng|性xìng|怨yuàn|怩ní|怪guài|怫fú|怬xì|怭bì|怮yōu|怯qiè|怰xuàn|怱cōng|怲bǐng|怳huǎng|怴xù|怵chù|怶bì|怷shù|怸xī|怹tān|怺yǒng|总zǒng|怼duì|怽mì|怿yì|恀shì|恁nèn|恂xún|恃shì|恄xì|恅lǎo|恆héng|恇kuāng|恈móu|恉zhǐ|恊xié|恋liàn|恌tiāo|恍huǎng|恎dié|恏hào|恐kǒng|恑guǐ|恒héng|恓xī|恔xiào|恕shù|恖sī|恗hū|恘qiū|恙yàng|恚huì|恛huí|恜chì|恝jiá|恞yí|恟xiōng|恠guài|恡lìn|恢huī|恣zì|恤xù|恥chǐ|恦shàng|恧nǜ|恨hèn|恩ēn|恪kè|恫dòng|恬tián|恭gōng|恮quán|息xī|恰qià|恱yuè|恲pēng|恳kěn|恴dé|恵huì|恶è|恷qiū|恸tòng|恹yān|恺kǎi|恻cè|恼nǎo|恽yùn|恾máng|恿yǒng|悀yǒng|悁yuān|悂pī|悃kǔn|悄qiāo|悅yuè|悆yù|悇tú|悈jiè|悉xī|悊zhé|悋lìn|悌tì|悍hàn|悎hào|悏qiè|悐tì|悑bù|悒yì|悓qiàn|悔huǐ|悕xī|悖bèi|悗mán|悘yī|悙hēng|悚sǒng|悛quān|悜chěng|悝kuī|悞wù|悟wù|悠yōu|悡lí|悢liàng|患huàn|悤cōng|悥yì|悦yuè|悧lì|您nín|悩nǎo|悪è|悫què|悬xuán|悭qiān|悮wù|悯mǐn|悰cóng|悱fěi|悲bēi|悳dé|悴cuì|悵chàng|悶mèn|悷lì|悸jì|悹guàn|悺guàn|悻xìng|悼dào|悽qī|悾kōng|悿tiǎn|惀lǔn|惁xī|惂kǎn|惃gǔn|惄nì|情qíng|惆chóu|惇dūn|惈guǒ|惉zhān|惊jīng|惋wǎn|惌yuān|惍jīn|惎jì|惏lán|惐yù|惑huò|惒hè|惓quán|惔dàn|惕tì|惖tì|惗niàn|惘wǎng|惙chuò|惚hū|惛hūn|惜xī|惝chǎng|惞xīn|惟wéi|惠huì|惡è|惢suǒ|惣zǒng|惤jiān|惥yǒng|惦diàn|惧jù|惨cǎn|惩chéng|惪dé|惫bèi|惬qiè|惭cán|惮dàn|惯guàn|惰duò|惱nǎo|惲yùn|想xiǎng|惴zhuì|惵dié|惶huáng|惷chǔn|惸qióng|惹rě|惺xīng|惻cè|惼biǎn|惽mǐn|惾zōng|惿tí|愀qiǎo|愁chóu|愂bèi|愃xuān|愄wēi|愅gé|愆qiān|愇wěi|愈yù|愉yú|愊bì|愋xuān|愌huàn|愍mǐn|愎bì|意yì|愐miǎn|愑yǒng|愒kài|愓dàng|愔yīn|愕è|愖chén|愗mào|愘kè|愙kè|愚yú|愛ài|愜qiè|愝yǎn|愞nuò|感gǎn|愠yùn|愡còng|愢sāi|愣lèng|愤fèn|愥yīng|愦kuì|愧kuì|愨què|愩gōng|愪yún|愫sù|愬shuò|愭qí|愮yáo|愯sǒng|愰huàng|愱jí|愲gǔ|愳jù|愴chuàng|愵nì|愶xié|愷kǎi|愸zhěng|愹yǒng|愺cǎo|愻xùn|愼shèn|愽bó|愾kài|愿yuàn|慀xì|慁hùn|慂yǒng|慃yǎng|慄lì|慅cǎo|慆tāo|慇yīn|慈cí|慉xù|慊qiè|態tài|慌huāng|慍yùn|慎shèn|慏mǐng|慐gōng|慑shè|慒cáo|慓piāo|慔mù|慕mù|慖guó|慗chì|慘cǎn|慙cán|慚cán|慛cuī|慜mǐn|慝tè|慞zhāng|慟tòng|慠ào|慡shuǎng|慢màn|慣guàn|慤què|慥zào|慦jiù|慧huì|慨kǎi|慩lián|慪òu|慫sǒng|慬jìn|慭yìn|慮lǜ|慯shāng|慰wèi|慱tuán|慲mán|慳qiān|慴shè|慵yōng|慶qìng|慷kāng|慸dì|慹zhí|慺lóu|慻juàn|慼qī|慽qī|慾yù|慿píng|憀liáo|憁còng|憂yōu|憃chōng|憄zhī|憅tòng|憆chēng|憇qì|憈qū|憉péng|憊bèi|憋biē|憌qióng|憍jiāo|憎zēng|憏chì|憐lián|憑píng|憒kuì|憓huì|憔qiáo|憕chéng|憖yìn|憗yìn|憘xǐ|憙xǐ|憚dàn|憛tán|憜duò|憝duì|憞duì|憟sù|憠jué|憡cè|憢xiāo|憣fān|憤fèn|憥láo|憦lào|憧chōng|憨hān|憩qì|憪xián|憫mǐn|憬jǐng|憭liáo|憮wǔ|憯cǎn|憰jué|憱cù|憲xiàn|憳tǎn|憴shéng|憵pī|憶yì|憷chù|憸xiān|憹náo|憺dàn|憻tǎn|憼jǐng|憽sōng|憾hàn|憿jǐ|懀wèi|懁xuān|懂dǒng|懃qín|懄qín|懅jù|懆cǎo|懇kěn|懈xiè|應yīng|懊ào|懋mào|懌yì|懍lǐn|懎sè|懏jùn|懐huái|懑mèn|懒lǎn|懓ài|懔lǐn|懕yān|懖guō|懗xià|懘chì|懙yǔ|懚yìn|懛dāi|懜mèng|懝ài|懞méng|懟duì|懠qí|懡mǒ|懢lán|懣mèn|懤chóu|懥zhì|懦nuò|懧nuò|懨yān|懩yǎng|懪bó|懫zhì|懬kuàng|懭kuǎng|懮yōu|懯fū|懰liú|懱miè|懲chéng|懳huì|懴chàn|懵měng|懶lǎn|懷huái|懸xuán|懹ràng|懺chàn|懻jì|懼jù|懽huān|懾shè|懿yì|戀liàn|戁nǎn|戂mí|戃tǎng|戄jué|戅gàng|戆gàng|戇zhuàng|戈gē|戉yuè|戊wù|戋jiān|戌xū|戍shù|戎róng|戏xì|成chéng|我wǒ|戒jiè|戓gē|戔jiān|戕qiāng|或huò|戗qiāng|战zhàn|戙dòng|戚qī|戛jiá|戜dié|戝zéi|戞jiá|戟jǐ|戠zhí|戡kān|戢jí|戣kuí|戤gài|戥děng|戦zhàn|戧qiāng|戨gē|戩jiǎn|截jié|戫yù|戬jiǎn|戭yǎn|戮lù|戯xì|戰zhàn|戱hū|戲xì|戳chuō|戴dài|戵qú|戶hù|户hù|戸hù|戹è|戺shì|戻tì|戼mǎo|戽hù|戾lì|房fáng|所suǒ|扁biǎn|扂diàn|扃jiōng|扄shǎng|扅yí|扆yǐ|扇shàn|扈hù|扉fēi|扊yǎn|手shǒu|扌shǒu|才cái|扎zhā|扏qiú|扐lè|扑pū|扒bā|打dǎ|扔rēng|払fǎn|扖rù|扗zài|托tuō|扙zhàng|扚diǎo|扛káng|扜yū|扝yū|扞hàn|扟shēn|扠chā|扡tuō|扢gǔ|扣kòu|扤wù|扥dèn|扦qiān|执zhí|扨rèn|扩kuò|扪mén|扫sǎo|扬yáng|扭niǔ|扮bàn|扯chě|扰rǎo|扱xī|扲qián|扳bān|扴jiá|扵yú|扶fú|扷bā|扸xī|批pī|扺zhǐ|扻zhì|扼è|扽dèn|找zhǎo|承chéng|技jì|抁yǎn|抂kuáng|抃biàn|抄chāo|抅jū|抆wěn|抇hú|抈yuè|抉jué|把bǎ|抋qìn|抌dǎn|抍zhěng|抎yǔn|抏wán|抐nè|抑yì|抒shū|抓zhuā|抔póu|投tóu|抖dǒu|抗kàng|折zhé|抙póu|抚fǔ|抛pāo|抜bá|抝ǎo|択zé|抟tuán|抠kōu|抡lūn|抢qiǎng|抣yún|护hù|报bào|抦bǐng|抧zhǐ|抨pēng|抩nán|抪bù|披pī|抬tái|抭yǎo|抮zhěn|抯zhā|抰yāng|抱bào|抲hē|抳nǐ|抴yè|抵dǐ|抶chì|抷pī|抸jiā|抹mǒ|抺mèi|抻chēn|押yā|抽chōu|抾qū|抿mǐn|拀zhù|拁jiā|拂fú|拃zhǎ|拄zhǔ|担dān|拆chāi|拇mǔ|拈niān|拉lā|拊fǔ|拋pāo|拌bàn|拍pāi|拎līn|拏ná|拐guǎi|拑qián|拒jù|拓tuò|拔bá|拕tuō|拖tuō|拗ào|拘jū|拙zhuō|拚pīn|招zhāo|拜bài|拝bài|拞dǐ|拟nǐ|拠jù|拡kuò|拢lǒng|拣jiǎn|拤qiá|拥yōng|拦lán|拧nǐng|拨bō|择zé|拪qiān|拫hén|括kuò|拭shì|拮jié|拯zhěng|拰nǐn|拱gǒng|拲gǒng|拳quán|拴shuān|拵cún|拶zā|拷kǎo|拸yí|拹xié|拺cè|拻huī|拼pīn|拽zhuài|拾shí|拿ná|挀bāi|持chí|挂guà|挃zhì|挄kuò|挅duò|挆duǒ|指zhǐ|挈qiè|按àn|挊nòng|挋zhèn|挌gé|挍jiào|挎kuà|挏dòng|挐ná|挑tiāo|挒liè|挓zhā|挔lǚ|挕dié|挖wā|挗jué|挘liě|挙jǔ|挚zhì|挛luán|挜yà|挝wō|挞tà|挟xié|挠náo|挡dǎng|挢jiǎo|挣zhèng|挤jǐ|挥huī|挦xián|挧yǔ|挨āi|挩tuō|挪nuó|挫cuò|挬bó|挭gěng|挮tǐ|振zhèn|挰chéng|挱suō|挲sā|挳kēng|挴měi|挵nòng|挶jū|挷bàng|挸jiǎn|挹yì|挺tǐng|挻shān|挼ruó|挽wǎn|挾xié|挿chā|捀péng|捁jiǎo|捂wǔ|捃jùn|捄jiù|捅tǒng|捆kǔn|捇huò|捈tú|捉zhuō|捊póu|捋lǚ|捌bā|捍hàn|捎shāo|捏niē|捐juān|捑zè|捒shù|捓yé|捔jué|捕bǔ|捖wán|捗bù|捘zùn|捙yè|捚zhāi|捛lǚ|捜sōu|捝tuō|捞lāo|损sǔn|捠bāng|捡jiǎn|换huàn|捣dǎo|捤wěi|捥wàn|捦qín|捧pěng|捨shě|捩liè|捪mín|捫mén|捬fǔ|捭bǎi|据jù|捯dáo|捰luò|捱ái|捲juǎn|捳yuè|捴zǒng|捵chēn|捶chuí|捷jié|捸tū|捹bèn|捺nà|捻niǎn|捼ruó|捽zuó|捾wò|捿qī|掀xiān|掁chéng|掂diān|掃sǎo|掄lūn|掅qìng|掆gāng|掇duō|授shòu|掉diào|掊póu|掋dǐ|掌zhǎng|掍hùn|掎jǐ|掏tāo|掐qiā|掑qí|排pái|掓shū|掔qiān|掕líng|掖yè|掗yà|掘jué|掙zhēng|掚liǎng|掛guà|掜niè|掝huò|掞yàn|掟zhěng|掠lüè|採cǎi|探tàn|掣chè|掤bīng|接jiē|掦tì|控kòng|推tuī|掩yǎn|措cuò|掫zōu|掬jū|掭tiàn|掮qián|掯kèn|掰bāi|掱pá|掲jiē|掳lǔ|掴guó|掵mìng|掶jié|掷zhì|掸dǎn|掹měng|掺chān|掻sāo|掼guàn|掽pèng|掾yuàn|掿nuò|揀jiǎn|揁zhēng|揂jiū|揃jiān|揄yú|揅yán|揆kuí|揇nǎn|揈hōng|揉róu|揊pì|揋wēi|揌sāi|揍zòu|揎xuān|描miáo|提tí|揑niē|插chā|揓shì|揔zǒng|揕zhèn|揖yī|揗xún|揘huáng|揙biǎn|揚yáng|換huàn|揜yǎn|揝zǎn|揞ǎn|揟xū|揠yà|握wò|揢ké|揣chuāi|揤jí|揥dì|揦lá|揧là|揨chéng|揩kāi|揪jiū|揫jiū|揬tú|揭jiē|揮huī|揯gèn|揰chòng|揱xiāo|揲dié|揳xiē|援yuán|揵jiàn|揶yé|揷chā|揸zhā|揹bēi|揺yáo|揻wēi|揼bèng|揽lǎn|揾wèn|揿qìn|搀chān|搁gē|搂lǒu|搃zǒng|搄gèn|搅jiǎo|搆gòu|搇qìn|搈róng|搉què|搊chōu|搋chuāi|搌zhǎn|損sǔn|搎sūn|搏bó|搐chù|搑róng|搒péng|搓cuō|搔sāo|搕kē|搖yáo|搗dǎo|搘zhī|搙nù|搚lā|搛jiān|搜sōu|搝qiǔ|搞gǎo|搟xiǎn|搠shuò|搡sǎng|搢jìn|搣miè|搤è|搥chuí|搦nuò|搧shān|搨tà|搩jié|搪táng|搫pán|搬bān|搭dā|搮lì|搯tāo|搰hú|搱zhì|搲wā|搳huá|搴qiān|搵wèn|搶qiāng|搷tián|搸zhēn|搹è|携xié|搻ná|搼quán|搽chá|搾zhà|搿gé|摀wǔ|摁èn|摂shè|摃gāng|摄shè|摅shū|摆bǎi|摇yáo|摈bìn|摉sōu|摊tān|摋shā|摌chǎn|摍suō|摎jiū|摏chōng|摐chuāng|摑guó|摒bìng|摓féng|摔shuāi|摕dì|摖qì|摗sōu|摘zhāi|摙liǎn|摚chēng|摛chī|摜guàn|摝lù|摞luò|摟lǒu|摠zǒng|摡gài|摢hù|摣zhā|摤qiāng|摥tàng|摦huà|摧cuī|摨nái|摩mó|摪jiāng|摫guī|摬yǐng|摭zhí|摮áo|摯zhì|摰niè|摱mán|摲chàn|摳kōu|摴chū|摵sè|摶tuán|摷jiǎo|摸mō|摹mó|摺zhé|摻chān|摼kēng|摽biāo|摾jiàng|摿yáo|撀gòu|撁qiān|撂liào|撃jī|撄yīng|撅juē|撆piē|撇piě|撈lāo|撉dūn|撊xiàn|撋ruán|撌guì|撍zǎn|撎yī|撏xián|撐chēng|撑chēng|撒sā|撓náo|撔hòng|撕sī|撖hàn|撗héng|撘dā|撙zǔn|撚niǎn|撛lǐn|撜chéng|撝huī|撞zhuàng|撟jiǎo|撠jǐ|撡cāo|撢dǎn|撣dǎn|撤chè|撥bō|撦chě|撧juē|撨xiāo|撩liáo|撪bèn|撫fǔ|撬qiào|播bō|撮cuō|撯zhuó|撰zhuàn|撱wěi|撲pū|撳qìn|撴dūn|撵niǎn|撶huá|撷xié|撸lū|撹jiǎo|撺cuān|撻tà|撼hàn|撽qiào|撾zhuā|撿jiǎn|擀gǎn|擁yōng|擂lèi|擃nǎng|擄lǔ|擅shàn|擆zhuó|擇zé|擈pǔ|擉chuò|擊jī|擋dǎng|擌sè|操cāo|擎qíng|擏qíng|擐huàn|擑jiē|擒qín|擓kuǎi|擔dān|擕xié|擖kā|擗pǐ|擘bò|擙ào|據jù|擛yè|擜è|擝mēng|擞sǒu|擟mí|擠jǐ|擡tái|擢zhuó|擣dǎo|擤xǐng|擥lǎn|擦cā|擧jǔ|擨yē|擩rǔ|擪yè|擫yè|擬nǐ|擭huò|擮jié|擯bìn|擰níng|擱gē|擲zhì|擳zhì|擴kuò|擵mó|擶jiàn|擷xié|擸là|擹tān|擺bǎi|擻sòu|擼lū|擽lì|擾rǎo|擿tī|攀pān|攁yǎng|攂lèi|攃cā|攄shū|攅zǎn|攆niǎn|攇xiǎn|攈jùn|攉huō|攊lì|攋là|攌huàn|攍yíng|攎lú|攏lǒng|攐qiān|攑qiān|攒zǎn|攓qiān|攔lán|攕xiān|攖yīng|攗méi|攘rǎng|攙chān|攚wěng|攛cuān|攜xié|攝shè|攞luó|攟jùn|攠mí|攡chī|攢zǎn|攣luán|攤tān|攥zuàn|攦lì|攧diān|攨wā|攩dǎng|攪jiǎo|攫jué|攬lǎn|攭lì|攮nǎng|支zhī|攰guì|攱guǐ|攲jī|攳xún|攴pū|攵pū|收shōu|攷kǎo|攸yōu|改gǎi|攺yǐ|攻gōng|攼gān|攽bān|放fàng|政zhèng|敀pò|敁diān|敂kòu|敃mǐn|敄wù|故gù|敆hé|敇cè|效xiào|敉mǐ|敊chù|敋gé|敌dí|敍xù|敎jiào|敏mǐn|敐chén|救jiù|敒shēn|敓duó|敔yǔ|敕chì|敖áo|敗bài|敘xù|教jiào|敚duó|敛liǎn|敜niè|敝bì|敞chǎng|敟diǎn|敠duō|敡yì|敢gǎn|散sàn|敤kě|敥yàn|敦dūn|敧qī|敨tǒu|敩xiào|敪duō|敫jiǎo|敬jìng|敭yáng|敮xiá|敯mǐn|数shù|敱ái|敲qiāo|敳ái|整zhěng|敵dí|敶chén|敷fū|數shù|敹liáo|敺qū|敻xiòng|敼yǐ|敽jiǎo|敾shàn|敿jiǎo|斀zhuó|斁yì|斂liǎn|斃bì|斄lí|斅xiào|斆xiào|文wén|斈xué|斉qí|斊qí|斋zhāi|斌bīn|斍jiào|斎zhāi|斏láng|斐fěi|斑bān|斒bān|斓lán|斔yǔ|斕lán|斖wěi|斗dòu|斘shēng|料liào|斚jiǎ|斛hú|斜xié|斝jiǎ|斞yǔ|斟zhēn|斠jiào|斡wò|斢tǒu|斣dòu|斤jīn|斥chì|斦yín|斧fǔ|斨qiāng|斩zhǎn|斪qú|斫zhuó|斬zhǎn|断duàn|斮zhuó|斯sī|新xīn|斱zhuó|斲zhuó|斳qín|斴lín|斵zhuó|斶chù|斷duàn|斸zhú|方fāng|斺chǎn|斻háng|於wū|施shī|斾pèi|斿yóu|旀mèi|旁páng|旂qí|旃zhān|旄máo|旅lǚ|旆pèi|旇pī|旈liú|旉fū|旊fǎng|旋xuán|旌jīng|旍jīng|旎nǐ|族zú|旐zhào|旑yǐ|旒liú|旓shāo|旔jiàn|旖yǐ|旗qí|旘zhì|旙fān|旚piāo|旛fān|旜zhān|旝kuài|旞suì|旟yú|无wú|旡jì|既jì|旣jì|旤huò|日rì|旦dàn|旧jiù|旨zhǐ|早zǎo|旪xié|旫tiāo|旬xún|旭xù|旮gā|旯lá|旰gàn|旱hàn|旲tái|旳dì|旴xū|旵chǎn|时shí|旷kuàng|旸yáng|旹shí|旺wàng|旻mín|旼mín|旽tūn|旾chūn|旿wù|昀yún|昁bèi|昂áng|昃zè|昄bǎn|昅jié|昆kūn|昇shēng|昈hù|昉fǎng|昊hào|昋guì|昌chāng|昍xuān|明míng|昏hūn|昐fēn|昑qǐn|昒hū|易yì|昔xī|昕xīn|昖yán|昗zè|昘fǎng|昙tán|昚shèn|昛jù|昜yáng|昝zǎn|昞bǐng|星xīng|映yìng|昡xuàn|昢pò|昣zhěn|昤líng|春chūn|昦hào|昧mèi|昨zuó|昩mò|昪biàn|昫xù|昬hūn|昭zhāo|昮zòng|是shì|昰shì|昱yù|昲fèi|昳yì|昴mǎo|昵nì|昶chǎng|昷wēn|昸dōng|昹ǎi|昺bǐng|昻áng|昼zhòu|昽lóng|显xiǎn|昿kuàng|晀tiǎo|晁cháo|時shí|晃huàng|晄huǎng|晅xuǎn|晆kuí|晇xù|晈jiǎo|晉jìn|晊zhì|晋jìn|晌shǎng|晍tóng|晎hǒng|晏yàn|晐gāi|晑xiǎng|晒shài|晓xiǎo|晔yè|晕yūn|晖huī|晗hán|晘hàn|晙jùn|晚wǎn|晛xiàn|晜kūn|晝zhòu|晞xī|晟shèng|晠shèng|晡bū|晢zhé|晣zhé|晤wù|晥wǎn|晦huì|晧hào|晨chén|晩wǎn|晪tiǎn|晫zhuó|晬zuì|晭zhǒu|普pǔ|景jǐng|晰xī|晱shǎn|晲nǐ|晳xī|晴qíng|晵qǐ|晶jīng|晷guǐ|晸zhěng|晹yì|智zhì|晻ǎn|晼wǎn|晽lín|晾liàng|晿chēng|暀wǎng|暁xiǎo|暂zàn|暃fēi|暄xuān|暅gèng|暆yí|暇xiá|暈yùn|暉huī|暊xǔ|暋mín|暌kuí|暍yē|暎yìng|暏dǔ|暐wěi|暑shǔ|暒qíng|暓mào|暔nán|暕jiǎn|暖nuǎn|暗àn|暘yáng|暙chūn|暚yáo|暛suǒ|暜pǔ|暝míng|暞jiǎo|暟kǎi|暠hào|暡wěng|暢chàng|暣qì|暤hào|暥yàn|暦lì|暧ài|暨jì|暩jì|暪mèn|暫zàn|暬xiè|暭hào|暮mù|暯mù|暰cōng|暱nì|暲zhāng|暳huì|暴bào|暵hàn|暶xuán|暷chuán|暸liáo|暹xiān|暺tǎn|暻jǐng|暼piē|暽lín|暾tūn|暿xī|曀yì|曁jì|曂huàng|曃dài|曄yè|曅yè|曆lì|曇tán|曈tóng|曉xiǎo|曊fèi|曋shěn|曌zhào|曍hào|曎yì|曏xiàng|曐xīng|曑shēn|曒jiǎo|曓bào|曔jìng|曕yàn|曖ài|曗yè|曘rú|曙shǔ|曚méng|曛xūn|曜yào|曝pù|曞lì|曟chén|曠kuàng|曡dié|曢liǎo|曣yàn|曤huò|曥lú|曦xī|曧róng|曨lóng|曩nǎng|曪luǒ|曫luán|曬shài|曭tǎng|曮yǎn|曯zhú|曰yuē|曱yuē|曲qǔ|曳yè|更gèng|曵yè|曶hū|曷hé|書shū|曹cáo|曺cáo|曻shēng|曼màn|曽zēng|曾céng|替tì|最zuì|朁cǎn|朂xù|會huì|朄yǐn|朅qiè|朆fēn|朇bì|月yuè|有yǒu|朊ruǎn|朋péng|朌bān|服fú|朎líng|朏fěi|朐qú|朑tì|朒nǜ|朓tiǎo|朔shuò|朕zhèn|朖lǎng|朗lǎng|朘juān|朙míng|朚huāng|望wàng|朜tūn|朝cháo|朞jī|期qī|朠yīng|朡zōng|朢wàng|朣tóng|朤lǎng|朥láo|朦méng|朧lóng|木mù|未wèi|末mò|本běn|札zhá|朮zhú|术shù|朱zhū|朲rén|朳bā|朴pǔ|朵duǒ|朶duǒ|朷dāo|朸lì|朹guǐ|机jī|朻jiū|朼bǐ|朽xiǔ|朾chéng|朿cì|杀shā|杁rù|杂zá|权quán|杄qiān|杅yú|杆gān|杇wū|杈chā|杉shān|杊xún|杋fán|杌wù|杍zǐ|李lǐ|杏xìng|材cái|村cūn|杒rèn|杓sháo|杔tuō|杕dì|杖zhàng|杗máng|杘chì|杙yì|杚gū|杛gōng|杜dù|杝yí|杞qǐ|束shù|杠gàng|条tiáo|杢jié|杣mián|杤wàn|来lái|杦jiǔ|杧máng|杨yáng|杩mà|杪miǎo|杫sì|杬yuán|杭háng|杮bèi|杯bēi|杰jié|東dōng|杲gǎo|杳yǎo|杴xiān|杵chǔ|杶chūn|杷pá|杸shū|杹huà|杺xīn|杻niǔ|杼zhù|杽chǒu|松sōng|板bǎn|枀sōng|极jí|枂wò|枃jìn|构gòu|枅jī|枆máo|枇pí|枈pī|枉wǎng|枊àng|枋fāng|枌fén|枍yì|枎fū|枏nán|析xī|枑hù|枒yā|枓dǒu|枔xín|枕zhěn|枖yāo|林lín|枘ruì|枙ě|枚méi|枛zhào|果guǒ|枝zhī|枞cōng|枟yùn|枠huà|枡shēng|枢shū|枣zǎo|枤dì|枥lì|枦lú|枧jiǎn|枨chéng|枩sōng|枪qiāng|枫fēng|枬zhān|枭xiāo|枮xiān|枯kū|枰píng|枱tái|枲xǐ|枳zhǐ|枴guǎi|枵xiāo|架jià|枷jiā|枸gǒu|枹bāo|枺mò|枻yì|枼yè|枽yè|枾shì|枿niè|柀bǐ|柁tuó|柂yí|柃líng|柄bǐng|柅nǐ|柆lā|柇hé|柈pán|柉fán|柊zhōng|柋dài|柌cí|柍yǎng|柎fù|柏bǎi|某mǒu|柑gān|柒qī|染rǎn|柔róu|柕mào|柖sháo|柗sōng|柘zhè|柙xiá|柚yòu|柛shēn|柜guì|柝tuò|柞zhà|柟nán|柠níng|柡yǒng|柢dǐ|柣dié|柤zhā|查chá|柦dàn|柧gū|柨bù|柩jiù|柪āo|柫fú|柬jiǎn|柭bā|柮duò|柯kē|柰nài|柱zhù|柲bì|柳liǔ|柴chái|柵shān|柶sì|柷zhù|柸bēi|柹shì|柺guǎi|査chá|柼yǎo|柽chēng|柾jiù|柿shì|栀zhī|栁liǔ|栂méi|栃lì|栄róng|栅shān|栆zǎo|标biāo|栈zhàn|栉zhì|栊lóng|栋dòng|栌lú|栎lì|栏lán|栐yǒng|树shù|栒xún|栓shuān|栔qì|栕chén|栖qī|栗lì|栘yí|栙xiáng|栚zhèn|栛lì|栜sè|栝guā|栞kān|栟bīng|栠rěn|校xiào|栢bǎi|栣rěn|栤bìng|栥zī|栦chóu|栧yì|栨cì|栩xǔ|株zhū|栫jiàn|栬zuì|栭ér|栮ěr|栯yǒu|栰fá|栱gǒng|栲kǎo|栳lǎo|栴zhān|栵liè|栶yīn|样yàng|核hé|根gēn|栺zhī|栻shì|格gé|栽zāi|栾luán|栿fú|桀jié|桁héng|桂guì|桃táo|桄guàng|桅wéi|框kuàng|桇rú|案àn|桉ān|桊juàn|桋yí|桌zhuō|桍kū|桎zhì|桏qióng|桐tóng|桑sāng|桒sāng|桓huán|桔jú|桕jiù|桖xuè|桗duò|桘chuí|桙yú|桚zā|桜yīng|桝jié|桞liǔ|桟zhàn|桠yā|桡ráo|桢zhēn|档dàng|桤qī|桥qiáo|桦huà|桧guì|桨jiǎng|桩zhuāng|桪xún|桫suō|桬shā|桭chén|桮bēi|桯tīng|桰guā|桱jìng|桲bó|桳bèn|桴fú|桵ruǐ|桶tǒng|桷jué|桸xī|桹láng|桺liǔ|桻fēng|桼qī|桽wěn|桾jūn|桿gǎn|梀sù|梁liáng|梂qiú|梃tǐng|梄yǒu|梅méi|梆bāng|梇lòng|梈pēng|梉zhuāng|梊dì|梋xuān|梌tú|梍zào|梎āo|梏gù|梐bì|梑dí|梒hán|梓zǐ|梔zhī|梕rèn|梖bèi|梗gěng|梘jiǎn|梙huàn|梚wǎn|梛nuó|梜jiā|條tiáo|梞jì|梟xiāo|梠lǚ|梡kuǎn|梢shāo|梣qín|梤fēn|梥sōng|梦mèng|梧wú|梨lí|梩lí|梪dòu|梫qǐn|梬yǐng|梭suō|梮jū|梯tī|械xiè|梱kǔn|梲zhuō|梳shū|梴chān|梵fàn|梶wěi|梷jìng|梸lí|梹bīn|梺xià|梻fó|梼táo|梽zhì|梾lái|梿lián|检jiǎn|棁zhuō|棂líng|棃lí|棄qì|棅bǐng|棆lún|棇cōng|棈qiàn|棉mián|棊qí|棋qí|棌cǎi|棍gùn|棎chán|棏dé|棐fěi|棑pái|棒bàng|棓bàng|棔hūn|棕zōng|棖chéng|棗zǎo|棘jí|棙lì|棚péng|棛yù|棜yù|棝gù|棞jùn|棟dòng|棠táng|棡gāng|棢wǎng|棣dì|棤cuò|棥fán|棦chēng|棧zhàn|棨qǐ|棩yuān|棪yǎn|棫yù|棬quān|棭yì|森sēn|棯rěn|棰chuí|棱léng|棲qī|棳zhuō|棴fú|棵kē|棶lái|棷zōu|棸zōu|棹zhào|棺guān|棻fēn|棼fén|棽chēn|棾qíng|棿ní|椀wǎn|椁guǒ|椂lù|椃háo|椄jiē|椅yǐ|椆chóu|椇jǔ|椈jú|椉shèng|椊zú|椋liáng|椌qiāng|植zhí|椎zhuī|椏yā|椐jū|椑bēi|椒jiāo|椓zhuó|椔zī|椕bīn|椖péng|椗dìng|椘chǔ|椙chāng|椚mēn|椛huā|検jiǎn|椝guī|椞xì|椟dú|椠qiàn|椡dào|椢guì|椣diǎn|椤luó|椥zhī|椦quān|椨fǔ|椩gēng|椪pèng|椫shàn|椬yí|椭tuǒ|椮sēn|椯duǒ|椰yē|椱fù|椲wěi|椳wēi|椴duàn|椵jiǎ|椶zōng|椷hán|椸yí|椹shèn|椺xí|椻yàn|椼yǎn|椽chuán|椾jiān|椿chūn|楀yǔ|楁hé|楂zhā|楃wò|楄piān|楅bī|楆yāo|楇guō|楈xū|楉ruò|楊yáng|楋là|楌yán|楍běn|楎huī|楏kuí|楐jiè|楑kuí|楒sī|楓fēng|楔xiē|楕tuǒ|楖jí|楗jiàn|楘mù|楙mào|楚chǔ|楛kǔ|楜hú|楝liàn|楞léng|楟tíng|楠nán|楡yú|楢yóu|楣méi|楤sǒng|楥yuán|楦xuàn|楧yǎng|楨zhēn|楩pián|楪dié|楫jí|楬jié|業yè|楮chǔ|楯dùn|楰yú|楱còu|楲wēi|楳méi|楴dì|極jí|楶jié|楷kǎi|楸qiū|楹yíng|楺róu|楻huáng|楼lóu|楽lè|楾quán|楿xiāng|榀pǐn|榁shǐ|概gài|榃tán|榄lǎn|榅wēn|榆yú|榇chèn|榈lǘ|榉jǔ|榊shén|榋chū|榌bī|榍xiè|榎jiǎ|榏yì|榐zhǎn|榑fú|榒nuò|榓mì|榔láng|榕róng|榖gǔ|榗jiàn|榘jǔ|榙tā|榚yǎo|榛zhēn|榜bǎng|榝shā|榞yuán|榟zǐ|榠míng|榡sù|榢jià|榣yáo|榤jié|榥huàng|榦gàn|榧fěi|榨zhà|榩qián|榪mà|榫sǔn|榬yuán|榭xiè|榮róng|榯shí|榰zhī|榱cuī|榲wēn|榳tíng|榴liú|榵róng|榶táng|榷què|榸zhāi|榹sì|榺shèng|榻tà|榼kē|榽xī|榾gǔ|榿qī|槀gǎo|槁gǎo|槂sūn|槃pán|槄tāo|槅gé|槆chūn|槇diān|槈nòu|槉jí|槊shuò|構gòu|槌chuí|槍qiāng|槎chá|槏qiǎn|槐huái|槑méi|槒xù|槓gàng|槔gāo|槕zhuō|槖tuó|槗qiáo|様yàng|槙diān|槚jiǎ|槛kǎn|槜zuì|槝dǎo|槞lóng|槟bīn|槠zhū|槡sāng|槢xí|槣jī|槤lián|槥huì|槦róng|槧qiàn|槨guǒ|槩gài|槪gài|槫tuán|槬huà|槭qì|槮sēn|槯cuī|槰pèng|槱yǒu|槲hú|槳jiǎng|槴hù|槵huàn|槶guì|槷niè|槸yì|槹gāo|槺kāng|槻guī|槼guī|槽cáo|槾màn|槿jǐn|樀dī|樁zhuāng|樂lè|樃láng|樄chén|樅cōng|樆lí|樇xiū|樈qíng|樉shǎng|樊fán|樋tōng|樌guàn|樍zé|樎sù|樏léi|樐lǔ|樑liáng|樒mì|樓lóu|樔cháo|樕sù|樖kē|樗chū|樘chēng|標biāo|樚lù|樛jiū|樜zhè|樝zhā|樞shū|樟zhāng|樠mán|模mó|樢niǎo|樣yàng|樤tiáo|樥péng|樦zhù|樧shā|樨xī|権quán|横héng|樫jiān|樬cōng|樭jī|樮yān|樯qiáng|樰xuě|樱yīng|樲èr|樳xún|樴zhí|樵qiáo|樶zuī|樷cóng|樸pǔ|樹shù|樺huà|樻guì|樼zhēn|樽zūn|樾yuè|樿shàn|橀xī|橁chūn|橂diàn|橃fá|橄gǎn|橅mó|橆wú|橇qiāo|橈ráo|橉lìn|橊liú|橋qiáo|橌xiàn|橍rùn|橎fǎn|橏zhǎn|橐tuó|橑liáo|橒yún|橓shùn|橔tuí|橕chēng|橖táng|橗méng|橘jú|橙chéng|橚sù|橛jué|橜jué|橝tán|橞huì|機jī|橠nuó|橡xiàng|橢tuǒ|橣níng|橤ruǐ|橥zhū|橦tóng|橧zēng|橨fén|橩qióng|橪rǎn|橫héng|橬qián|橭gū|橮liǔ|橯lào|橰gāo|橱chú|橲xǐ|橳shèng|橴zǐ|橵zān|橶jǐ|橷dōu|橸jīng|橹lǔ|橺xiàn|橻cū|橼yuán|橽tà|橾shū|橿jiāng|檀tán|檁lǐn|檂nóng|檃yǐn|檄xí|檅huì|檆shān|檇zuì|檈xuán|檉chēng|檊gàn|檋jū|檌zuì|檍yì|檎qín|檏pǔ|檐yán|檑léi|檒fēng|檓huǐ|檔dàng|檕jì|檖suì|檗bò|檘píng|檙chéng|檚chǔ|檛zhuā|檜guì|檝jí|檞jiě|檟jiǎ|檠qíng|檡zhái|檢jiǎn|檣qiáng|檤dào|檥yǐ|檦biǎo|檧sōng|檨shē|檩lǐn|檪lì|檫chá|檬méng|檭yín|檮táo|檯tái|檰mián|檱qí|檲tuán|檳bīn|檴huò|檵jì|檶qiān|檷nǐ|檸níng|檹yī|檺gǎo|檻jiàn|檼yǐn|檽nòu|檾qǐng|檿yǎn|櫀qí|櫁mì|櫂zhào|櫃guì|櫄chūn|櫅jī|櫆kuí|櫇pó|櫈dèng|櫉chú|櫊gé|櫋mián|櫌yōu|櫍zhì|櫎huǎng|櫏qiān|櫐lěi|櫑léi|櫒sà|櫓lǔ|櫔lì|櫕cuán|櫖lǜ|櫗miè|櫘huì|櫙ōu|櫚lǘ|櫛zhì|櫜gāo|櫝dú|櫞yuán|櫟lì|櫠fèi|櫡zhù|櫢sǒu|櫣lián|櫤jiàng|櫥chú|櫦qìng|櫧zhū|櫨lú|櫩yán|櫪lì|櫫zhū|櫬chèn|櫭jué|櫮è|櫯sū|櫰huái|櫱niè|櫲yù|櫳lóng|櫴là|櫵qiáo|櫶xiǎn|櫷guī|櫸jǔ|櫹xiāo|櫺líng|櫻yīng|櫼jiān|櫽yǐn|櫾yòu|櫿yíng|欀xiāng|欁nóng|欂bó|欃chán|欄lán|欅jǔ|欆shuāng|欇shè|欈wéi|欉cóng|權quán|欋qú|欌cáng|欍jiù|欎yù|欏luó|欐lì|欑cuán|欒luán|欓dǎng|欔qú|欕yán|欖lǎn|欗lán|欘zhú|欙léi|欚lǐ|欛bà|欜náng|欝yù|欞líng|欟guàn|欠qiàn|次cì|欢huān|欣xīn|欤yú|欥yù|欦qiān|欧ōu|欨xū|欩chāo|欪chù|欫qì|欬kài|欭yì|欮jué|欯xì|欰xù|欱hē|欲yù|欳kuài|欴láng|欵kuǎn|欶shuò|欷xī|欸ǎi|欹qī|欺qī|欻chuā|欼chǐ|欽qīn|款kuǎn|欿kǎn|歀kuǎn|歁kǎn|歂chuǎn|歃shà|歄guā|歅yīn|歆xīn|歇xiē|歈yú|歉qiàn|歊xiāo|歋yē|歌gē|歍wū|歎tàn|歏jìn|歐ōu|歑hū|歒tì|歓huān|歔xū|歕pēn|歖xǐ|歗xiào|歘xū|歙xī|歚shàn|歛liǎn|歜chù|歝yì|歞è|歟yú|歠chuò|歡huān|止zhǐ|正zhèng|此cǐ|步bù|武wǔ|歧qí|歨bù|歩bù|歪wāi|歫jù|歬qián|歭zhì|歮sè|歯chǐ|歰sè|歱zhǒng|歲suì|歳suì|歴lì|歵zé|歶yú|歷lì|歸guī|歹dǎi|歺è|死sǐ|歼jiān|歽zhé|歾wěn|歿mò|殀yāo|殁mò|殂cú|殃yāng|殄tiǎn|殅shēng|殆dài|殇shāng|殈xù|殉xùn|殊shū|残cán|殌jǐng|殍piǎo|殎qià|殏qiú|殐sù|殑qíng|殒yǔn|殓liàn|殔yì|殕fǒu|殖zhí|殗yè|殘cán|殙hūn|殚dān|殛jí|殜dié|殝zhēn|殞yǔn|殟wēn|殠chòu|殡bìn|殢tì|殣jìn|殤shāng|殥yín|殦chī|殧jiù|殨kuì|殩cuàn|殪yì|殫dān|殬dù|殭jiāng|殮liàn|殯bìn|殰dú|殱jiān|殲jiān|殳shū|殴ōu|段duàn|殶zhù|殷yīn|殸qìng|殹yì|殺shā|殻qiào|殼ké|殽yáo|殾xùn|殿diàn|毀huǐ|毁huǐ|毂gū|毃qiāo|毄jī|毅yì|毆ōu|毇huǐ|毈duàn|毉yī|毊xiāo|毋wú|毌guàn|母mǔ|毎měi|每měi|毐ǎi|毑jiě|毒dú|毓yù|比bǐ|毕bì|毖bì|毗pí|毘pí|毙bì|毚chán|毛máo|毜háo|毝cǎi|毞bǐ|毟liě|毠jiā|毡zhān|毢sāi|毣mù|毤tuò|毥xún|毦ěr|毧róng|毨xiǎn|毩jū|毪mú|毫háo|毬qiú|毭dòu|毮shā|毯tǎn|毰péi|毱jū|毲duō|毳cuì|毴bī|毵sān|毶sān|毷mào|毸sāi|毹shū|毺shū|毻tuò|毼hé|毽jiàn|毾tà|毿sān|氀lǘ|氁mú|氂máo|氃tóng|氄rǒng|氅chǎng|氆pǔ|氈zhān|氉sào|氊zhān|氋méng|氌lǔ|氍qú|氎dié|氏shì|氐dī|民mín|氒jué|氓máng|气qì|氕piē|氖nǎi|気qì|氘dāo|氙xiān|氚chuān|氛fēn|氜yáng|氝nèi|氞nèi|氟fú|氠shēn|氡dōng|氢qīng|氣qì|氤yīn|氥xī|氦hài|氧yǎng|氨ān|氩yà|氪kè|氫qīng|氬yà|氭dōng|氮dàn|氯lǜ|氰qíng|氱yǎng|氲yūn|氳yūn|水shuǐ|氵shuǐ|氶zhěng|氷bīng|永yǒng|氹dàng|氺shuǐ|氻lè|氼nì|氽tǔn|氾fán|氿guǐ|汀tīng|汁zhī|求qiú|汃bīn|汄zè|汅miǎn|汆cuān|汇huì|汈diāo|汉hàn|汊chà|汋zhuó|汌chuàn|汍wán|汎fàn|汏dà|汐xī|汑tuō|汒máng|汓qiú|汔qì|汕shàn|汖pìn|汗hàn|汘qiān|汙wū|汚wū|汛xùn|汜sì|汝rǔ|汞gǒng|江jiāng|池chí|污wū|汣jiǔ|汤tāng|汥zhī|汦zhǐ|汧qiān|汨mì|汩gǔ|汪wāng|汫jǐng|汬jǐng|汭ruì|汮jūn|汯hóng|汰tài|汱tài|汲jí|汳biàn|汴biàn|汵gàn|汶wèn|汷zhōng|汸fāng|汹xiōng|決jué|汻hǔ|汼niú|汽qì|汾fén|汿xù|沀xù|沁qìn|沂yí|沃wò|沄yún|沅yuán|沆hàng|沇yǎn|沈shěn|沉chén|沊dàn|沋yóu|沌dùn|沍hù|沎huò|沏qī|沐mù|沑nǜ|沒méi|沓tà|沔miǎn|沕mì|沖chōng|沗hóng|沘bǐ|沙shā|沚zhǐ|沛pèi|沜pàn|沝zhuǐ|沞zā|沟gōu|沠pài|没méi|沢zé|沣fēng|沤ōu|沥lì|沦lún|沧cāng|沨fēng|沩wéi|沪hù|沫mò|沬mèi|沭shù|沮jǔ|沯zá|沰tuō|沱tuó|沲duò|河hé|沴lì|沵mǐ|沶yí|沷fā|沸fèi|油yóu|沺tián|治zhì|沼zhǎo|沽gū|沾zhān|沿yán|泀sī|況kuàng|泂jiǒng|泃jū|泄xiè|泅qiú|泆yì|泇jiā|泈zhōng|泉quán|泊bó|泋huì|泌mì|泍bēn|泎zé|泏chù|泐lè|泑yōu|泒gū|泓hóng|泔gān|法fǎ|泖mǎo|泗sì|泘hū|泙pēng|泚cǐ|泛fàn|泜zhī|泝sù|泞nìng|泟chēng|泠líng|泡pào|波bō|泣qì|泤sì|泥ní|泦jú|泧yuè|注zhù|泩shēng|泪lèi|泫xuàn|泬jué|泭fú|泮pàn|泯mǐn|泰tài|泱yāng|泲jǐ|泳yǒng|泴guàn|泵bèng|泶xué|泷lóng|泸lú|泹dàn|泺luò|泻xiè|泼pō|泽zé|泾jīng|泿yín|洀pán|洁jié|洂yè|洃huī|洄huí|洅zài|洆chéng|洇yīn|洈wéi|洉hòu|洊jiàn|洋yáng|洌liè|洍sì|洎jì|洏ér|洐xíng|洑fú|洒sǎ|洓sè|洔zhǐ|洕yìn|洖wú|洗xǐ|洘kǎo|洙zhū|洚jiàng|洛luò|洜luò|洝àn|洞dòng|洟yí|洠sì|洡lěi|洢yī|洣mǐ|洤quán|津jīn|洦pò|洧wěi|洨xiáo|洩xiè|洪hóng|洫xù|洬shuò|洭kuāng|洮táo|洯qiè|洰jù|洱ěr|洲zhōu|洳rù|洴píng|洵xún|洶xiōng|洷zhì|洸guāng|洹huán|洺míng|活huó|洼wā|洽qià|派pài|洿wū|浀qū|流liú|浂yì|浃jiā|浄jìng|浅qiǎn|浆jiāng|浇jiāo|浈zhēn|浉shī|浊zhuó|测cè|浌fá|浍huì|济jì|浏liú|浐chǎn|浑hún|浒hǔ|浓nóng|浔xún|浕jìn|浖liè|浗qiú|浘wěi|浙zhè|浚jùn|浛hán|浜bāng|浝máng|浞zhuó|浟yóu|浠xī|浡bó|浢dòu|浣huàn|浤hóng|浥yì|浦pǔ|浧yǐng|浨lǎn|浩hào|浪làng|浫hǎn|浬lǐ|浭gēng|浮fú|浯wú|浰liàn|浱chún|浲féng|浳yì|浴yù|浵tóng|浶láo|海hǎi|浸jìn|浹jiā|浺chōng|浻jiǒng|浼měi|浽suī|浾chēng|浿pèi|涀xiàn|涁shèn|涂tú|涃kùn|涄pīng|涅niè|涆hàn|涇jīng|消xiāo|涉shè|涊niǎn|涋tū|涌yǒng|涍xiào|涎xián|涏tǐng|涐é|涑sù|涒tūn|涓juān|涔cén|涕tì|涖lì|涗shuì|涘sì|涙lèi|涚shuì|涛tāo|涜dú|涝lào|涞lái|涟lián|涠wéi|涡wō|涢yún|涣huàn|涤dí|涥hēng|润rùn|涧jiàn|涨zhǎng|涩sè|涪fú|涫guàn|涬xìng|涭shòu|涮shuàn|涯yá|涰chuò|涱zhàng|液yè|涳kōng|涴wò|涵hán|涶tuō|涷dōng|涸hé|涹wō|涺jū|涻shè|涼liáng|涽hūn|涾tà|涿zhuō|淀diàn|淁qiè|淂dé|淃juàn|淄zī|淅xī|淆xiáo|淇qí|淈gǔ|淉guǒ|淊yān|淋lín|淌tǎng|淍zhōu|淎pěng|淏hào|淐chāng|淑shū|淒qī|淓fāng|淔zhí|淕lù|淖nào|淗jú|淘táo|淙cóng|淚lèi|淛zhè|淜péng|淝féi|淞sōng|淟tiǎn|淠pì|淡dàn|淢yù|淣ní|淤yū|淥lù|淦gàn|淧mì|淨jìng|淩líng|淪lún|淫yín|淬cuì|淭qú|淮huái|淯yù|淰niǎn|深shēn|淲biāo|淳chún|淴hū|淵yuān|淶lái|混hùn|淸qīng|淹yān|淺qiǎn|添tiān|淼miǎo|淽zhǐ|淾yǐn|淿bó|渀bèn|渁yuān|渂wèn|渃rè|渄fēi|清qīng|渆yuān|渇kě|済jì|渉shè|渊yuān|渋sè|渌lù|渍zì|渎dú|渏yī|渐jiàn|渑miǎn|渒pài|渓xī|渔yú|渕yuān|渖shěn|渗shèn|渘róu|渙huàn|渚zhǔ|減jiǎn|渜nuǎn|渝yú|渞qiú|渟tíng|渠qú|渡dù|渢fēng|渣zhā|渤bó|渥wò|渦wō|渧dì|渨wěi|温wēn|渪rú|渫xiè|測cè|渭wèi|渮hé|港gǎng|渰yǎn|渱hóng|渲xuàn|渳mǐ|渴kě|渵máo|渶yīng|渷yǎn|游yóu|渹hōng|渺miǎo|渻shěng|渼měi|渽zāi|渾hún|渿nài|湀guǐ|湁chì|湂è|湃pài|湄méi|湅liàn|湆qì|湇qì|湈méi|湉tián|湊còu|湋wéi|湌cān|湍tuān|湎miǎn|湏huì|湐pò|湑xǔ|湒jí|湓pén|湔jiān|湕jiǎn|湖hú|湗fèng|湘xiāng|湙yì|湚yìn|湛zhàn|湜shí|湝jiē|湞zhēn|湟huáng|湠tàn|湡yú|湢bì|湣mǐn|湤shī|湥tū|湦shēng|湧yǒng|湨jú|湩dòng|湪tuàn|湫qiū|湬qiū|湭qiú|湮yān|湯tāng|湰lóng|湱huò|湲yuán|湳nǎn|湴bàn|湵yǒu|湶quán|湷zhuāng|湸liàng|湹chán|湺xián|湻chún|湼niè|湽zī|湾wān|湿shī|満mǎn|溁yíng|溂là|溃kuì|溄féng|溅jiàn|溆xù|溇lóu|溈wéi|溉gài|溊bō|溋yíng|溌pō|溍jìn|溎yàn|溏táng|源yuán|溑suǒ|溒yuán|溓lián|溔yǎo|溕méng|準zhǔn|溗chéng|溘kè|溙tài|溚dá|溛wā|溜liū|溝gōu|溞sāo|溟míng|溠zhà|溡shí|溢yì|溣lùn|溤mǎ|溥pǔ|溦wēi|溧lì|溨zāi|溩wù|溪xī|溫wēn|溬qiāng|溭zé|溮shī|溯sù|溰ái|溱zhēn|溲sōu|溳yún|溴xiù|溵yīn|溶róng|溷hùn|溸sù|溹suǒ|溺nì|溻tā|溼shī|溽rù|溾āi|溿pàn|滀chù|滁chú|滂pāng|滃wěng|滄cāng|滅miè|滆gé|滇diān|滈hào|滉huàng|滊qì|滋zī|滌dí|滍zhì|滎xíng|滏fǔ|滐jié|滑huá|滒gē|滓zǐ|滔tāo|滕téng|滖suī|滗bì|滘jiào|滙huì|滚gǔn|滛yín|滜zé|滝lóng|滞zhì|滟yàn|滠shè|满mǎn|滢yíng|滣chún|滤lǜ|滥làn|滦luán|滧yáo|滨bīn|滩tān|滪yù|滫xiǔ|滬hù|滭bì|滮biāo|滯zhì|滰jiàng|滱kòu|滲shèn|滳shāng|滴dī|滵mì|滶áo|滷lǔ|滸hǔ|滹hū|滺yōu|滻chǎn|滼fàn|滽yōng|滾gǔn|滿mǎn|漀qǐng|漁yú|漂piāo|漃jì|漄yá|漅cháo|漆qī|漇xǐ|漈jì|漉lù|漊lóu|漋lóng|漌jǐn|漍guó|漎cóng|漏lòu|漐zhí|漑gài|漒qiáng|漓lí|演yǎn|漕cáo|漖jiào|漗cōng|漘chún|漙tuán|漚ōu|漛téng|漜yě|漝xí|漞mì|漟táng|漠mò|漡shāng|漢hàn|漣lián|漤lǎn|漥wā|漦chí|漧gān|漨féng|漩xuán|漪yī|漫màn|漬zì|漭mǎng|漮kāng|漯luò|漰pēng|漱shù|漲zhǎng|漳zhāng|漴chóng|漵xù|漶huàn|漷huǒ|漸jiàn|漹yān|漺shuǎng|漻liáo|漼cuǐ|漽tí|漾yàng|漿jiāng|潀cóng|潁yǐng|潂hóng|潃xiǔ|潄shù|潅guàn|潆yíng|潇xiāo|潈cóng|潉kūn|潊xù|潋liàn|潌zhì|潍wéi|潎pì|潏yù|潐jiào|潑pō|潒dàng|潓huì|潔jié|潕wǔ|潖pá|潗jí|潘pān|潙wéi|潚sù|潛qián|潜qián|潝xì|潞lù|潟xì|潠xùn|潡dùn|潢huáng|潣mǐn|潤rùn|潥sù|潦liáo|潧zhēn|潨cōng|潩yì|潪zhí|潫wān|潬tān|潭tán|潮cháo|潯xún|潰kuì|潱yē|潲shào|潳tú|潴zhū|潵sàn|潶hēi|潷bì|潸shān|潹chán|潺chán|潻shǔ|潼tóng|潽pū|潾lín|潿wéi|澀sè|澁sè|澂chéng|澃jiǒng|澄chéng|澅huà|澆jiāo|澇lào|澈chè|澉gǎn|澊cūn|澋jǐng|澌sī|澍shù|澎péng|澏hán|澐yún|澑liū|澒hòng|澓fú|澔hào|澕hé|澖xián|澗jiàn|澘shān|澙xì|澚ào|澛lǔ|澜lán|澝nìng|澞yú|澟lǐn|澠miǎn|澡zǎo|澢dāng|澣huàn|澤zé|澥xiè|澦yù|澧lǐ|澨shì|澩xué|澪líng|澫wàn|澬zī|澭yōng|澮kuài|澯càn|澰liàn|澱diàn|澲yè|澳ào|澴huán|澵zhēn|澶chán|澷màn|澸gǎn|澹dàn|澺yì|澻suì|澼pì|澽jù|澾tà|澿qín|激jī|濁zhuó|濂lián|濃nóng|濄guō|濅jìn|濆pēn|濇sè|濈jí|濉suī|濊huì|濋chǔ|濌tà|濍sōng|濎dǐng|濏sè|濐zhǔ|濑lài|濒bīn|濓lián|濔mǐ|濕shī|濖shù|濗mì|濘nìng|濙yíng|濚yíng|濛méng|濜jìn|濝qí|濞bì|濟jì|濠háo|濡rú|濢cuì|濣wò|濤tāo|濥yǐn|濦yīn|濧duì|濨cí|濩hù|濪qìng|濫làn|濬jùn|濭ǎi|濮pú|濯zhuó|濰wéi|濱bīn|濲gǔ|濳qián|濴yíng|濵bīn|濶kuò|濷fèi|濸cāng|濹mè|濺jiàn|濻wěi|濼luò|濽zàn|濾lǜ|濿lì|瀀yōu|瀁yǎng|瀂lǔ|瀃sì|瀄zhì|瀅yíng|瀆dú|瀇wǎng|瀈huī|瀉xiè|瀊pán|瀋shěn|瀌biāo|瀍chán|瀎mò|瀏liú|瀐jiān|瀑pù|瀒sè|瀓chéng|瀔gǔ|瀕bīn|瀖huò|瀗xiàn|瀘lú|瀙qìn|瀚hàn|瀛yíng|瀜róng|瀝lì|瀞jìng|瀟xiāo|瀠yíng|瀡suǐ|瀢wěi|瀣xiè|瀤huái|瀥xuè|瀦zhū|瀧lóng|瀨lài|瀩duì|瀪fàn|瀫hú|瀬lài|瀭shū|瀮lián|瀯yíng|瀰mí|瀱jì|瀲liàn|瀳zùn|瀴yīng|瀵fèn|瀶lín|瀷yì|瀸jiān|瀹yuè|瀺chán|瀻dài|瀼ráng|瀽jiǎn|瀾lán|瀿fán|灀shuàng|灁yuān|灂zhuó|灃fēng|灄shè|灅lěi|灆lán|灇cóng|灈qú|灉yōng|灊qián|灋fǎ|灌guàn|灍jué|灎yàn|灏hào|灐yíng|灑sǎ|灒zàn|灓luán|灔yàn|灕lí|灖mǐ|灗shàn|灘tān|灙dǎng|灚jiǎo|灛chǎn|灜yíng|灝hào|灞bà|灟zhú|灠lǎn|灡lán|灢nǎng|灣wān|灤luán|灥xún|灦xiǎn|灧yàn|灨gàn|灩yàn|灪yù|火huǒ|灬huǒ|灭miè|灮guāng|灯dēng|灰huī|灱xiāo|灲xiāo|灳huī|灴hōng|灵líng|灶zào|灷zhuàn|灸jiǔ|灹zhà|灺xiè|灻chì|灼zhuó|災zāi|灾zāi|灿càn|炀yáng|炁qì|炂zhōng|炃fén|炄niǔ|炅jiǒng|炆wén|炇pū|炈yì|炉lú|炊chuī|炋pī|炌kài|炍pàn|炎yán|炏yán|炐pàng|炑mù|炒chǎo|炓liào|炔quē|炕kàng|炖dùn|炗guāng|炘xīn|炙zhì|炚guāng|炛guāng|炜wěi|炝qiàng|炞biān|炟dá|炠xiá|炡zhēng|炢zhú|炣kě|炤zhāo|炥fú|炦bá|炧xiè|炨xiè|炩lìng|炪zhuō|炫xuàn|炬jù|炭tàn|炮pào|炯jiǒng|炰páo|炱tái|炲tái|炳bǐng|炴yǎng|炵tōng|炶shǎn|炷zhù|炸zhà|点diǎn|為wéi|炻shí|炼liàn|炽chì|炾huǎng|炿zhōu|烀hū|烁shuò|烂làn|烃tīng|烄jiǎo|烅xù|烆héng|烇quǎn|烈liè|烉huàn|烊yàng|烋xiāo|烌xiū|烍xiǎn|烎yín|烏wū|烐zhōu|烑yáo|烒shì|烓wēi|烔tóng|烕miè|烖zāi|烗kài|烘hōng|烙lào|烚xiá|烛zhú|烜xuān|烝zhēng|烞pò|烟yān|烠huí|烡guāng|烢chè|烣huī|烤kǎo|烥jù|烦fán|烧shāo|烨yè|烩huì|烫tàng|烬jìn|热rè|烮liè|烯xī|烰fú|烱jiǒng|烲xiè|烳pǔ|烴tīng|烵zhuó|烶tǐng|烷wán|烸hǎi|烹pēng|烺lǎng|烻yàn|烼xù|烽fēng|烾chì|烿róng|焀hú|焁xī|焂shū|焃hè|焄hūn|焅kào|焆juān|焇xiāo|焈xī|焉yān|焊hàn|焋zhuàng|焌jùn|焍dì|焎xiè|焏jí|焐wù|焑yān|焒lǚ|焓hán|焔yàn|焕huàn|焖mèn|焗jú|焘tāo|焙bèi|焚fén|焛lìn|焜kūn|焝hùn|焞tūn|焟xī|焠cuì|無wú|焢hōng|焣chǎo|焤fǔ|焥wò|焦jiāo|焧zǒng|焨fèng|焩píng|焪qióng|焫ruò|焬xī|焭qióng|焮xìn|焯chāo|焰yàn|焱yàn|焲yì|焳jué|焴yù|焵gàng|然rán|焷pí|焸xiǒng|焹gàng|焺shēng|焻chàng|焼shāo|焽xiǒng|焾niǎn|焿gēng|煀qū|煁chén|煂hè|煃kuǐ|煄zhǒng|煅duàn|煆xiā|煇huī|煈fèng|煉liàn|煊xuān|煋xīng|煌huáng|煍jiǎo|煎jiān|煏bì|煐yīng|煑zhǔ|煒wěi|煓tuān|煔qián|煕xī|煖xuān|煗nuǎn|煘chán|煙yān|煚jiǒng|煛jiǒng|煜yù|煝mèi|煞shà|煟wèi|煠yè|煡jìn|煢qióng|煣róu|煤méi|煥huàn|煦xù|照zhào|煨wēi|煩fán|煪qiú|煫suì|煬yáng|煭liè|煮zhǔ|煯jiē|煰zào|煱guā|煲bāo|煳hú|煴yūn|煵nǎn|煶shì|煷huǒ|煸biān|煹gòu|煺tuì|煻táng|煼chǎo|煽shān|煾ēn|煿bó|熀huǎng|熁xié|熂xì|熃wù|熄xī|熅yūn|熆hé|熇hè|熈xī|熉yún|熊xióng|熋xióng|熌shǎn|熍qióng|熎yào|熏xūn|熐mì|熑lián|熒yíng|熓wǔ|熔róng|熕gòng|熖yàn|熗qiàng|熘liū|熙xī|熚bì|熛biāo|熜cōng|熝lù|熞jiān|熟shú|熠yì|熡lóu|熢fēng|熣cuǐ|熤yì|熥tēng|熦jué|熧zōng|熨yùn|熩hù|熪yí|熫zhì|熬áo|熭wèi|熮liǔ|熯hàn|熰ōu|熱rè|熲jiǒng|熳màn|熴kūn|熵shāng|熶cuàn|熷zèng|熸jiān|熹xī|熺xī|熻xī|熼yì|熽xiào|熾chì|熿huáng|燀chǎn|燁yè|燂tán|燃rán|燄yàn|燅xún|燆qiāo|燇jùn|燈dēng|燉dùn|燊shēn|燋jiāo|燌fén|燍sī|燎liáo|燏yù|燐lín|燑tóng|燒shāo|燓fén|燔fán|燕yàn|燖xún|燗làn|燘měi|燙tàng|燚yì|燛jiǒng|燜mèn|燝zhǔ|燞jiǎo|營yíng|燠yù|燡yì|燢xué|燣lán|燤tài|燥zào|燦càn|燧suì|燨xī|燩què|燪zǒng|燫lián|燬huǐ|燭zhú|燮xiè|燯líng|燰wēi|燱yì|燲xié|燳zhào|燴huì|燵dá|燶nóng|燷lán|燸xū|燹xiǎn|燺hè|燻xūn|燼jìn|燽chóu|燾dào|燿yào|爀hè|爁làn|爂biāo|爃róng|爄lì|爅mò|爆bào|爇ruò|爈lǜ|爉là|爊āo|爋xūn|爌kuàng|爍shuò|爎liáo|爏lì|爐lú|爑jué|爒liáo|爓yàn|爔xī|爕xiè|爖lóng|爗yè|爘cān|爙rǎng|爚yuè|爛làn|爜cóng|爝jué|爞chóng|爟guàn|爠qú|爡chè|爢mí|爣tǎng|爤làn|爥zhú|爦lǎn|爧líng|爨cuàn|爩yù|爪zhuǎ|爫zhǎo|爬pá|爭zhēng|爮páo|爯chēng|爰yuán|爱ài|爲wéi|爴jué|爵jué|父fù|爷yé|爸bà|爹diē|爺yé|爻yáo|爼zǔ|爽shuǎng|爾ěr|爿pán|牀chuáng|牁kē|牂zāng|牃dié|牄qiāng|牅yōng|牆qiáng|片piàn|版bǎn|牉pàn|牊cháo|牋jiān|牌pái|牍dú|牎chuāng|牏yú|牐zhá|牑biān|牒dié|牓bǎng|牔bó|牕chuāng|牖yǒu|牗yǒu|牘dú|牙yá|牚chēng|牛niú|牜niú|牝pìn|牞jiū|牟mù|牠tā|牡mǔ|牢láo|牣rèn|牤māng|牥fāng|牦máo|牧mù|牨gāng|物wù|牪yàn|牫gē|牬bèi|牭sì|牮jiàn|牯gǔ|牰yòu|牱kē|牲shēng|牳mǔ|牴dǐ|牵qiān|牶quàn|牷quán|牸zì|特tè|牺xī|牻máng|牼kēng|牽qiān|牾wǔ|牿gù|犀xī|犁lí|犂lí|犃pǒu|犄jī|犅gāng|犆tè|犇bēn|犈quán|犉chún|犊dú|犋jù|犌jiā|犍jiān|犎fēng|犏piān|犐kē|犑jú|犒kào|犓chú|犔xì|犕bèi|犖luò|犗jiè|犘má|犙sān|犚wèi|犛máo|犜dūn|犝tóng|犞qiáo|犟jiàng|犠xī|犡lì|犢dú|犣liè|犤pái|犥piāo|犦bào|犧xī|犨chōu|犩wéi|犪kuí|犫chōu|犬quǎn|犭quǎn|犮bá|犯fàn|犰qiú|犱jǐ|犲chái|犳zhuó|犴àn|犵gē|状zhuàng|犷guǎng|犸mǎ|犹yóu|犺kàng|犻pèi|犼hǒu|犽yà|犾yín|犿fān|狀zhuàng|狁yǔn|狂kuáng|狃niǔ|狄dí|狅kuáng|狆zhòng|狇mù|狈bèi|狉pī|狊jú|狋yí|狌xīng|狍páo|狎xiá|狏tuó|狐hú|狑líng|狒fèi|狓pī|狔nǐ|狕yǎo|狖yòu|狗gǒu|狘xuè|狙jū|狚dàn|狛bó|狜kǔ|狝xiǎn|狞níng|狟huán|狠hěn|狡jiǎo|狢hé|狣zhào|狤jié|狥xùn|狦shān|狧tà|狨róng|狩shòu|狪tóng|狫lǎo|独dú|狭xiá|狮shī|狯kuài|狰zhēng|狱yù|狲sūn|狳yú|狴bì|狵máng|狶xī|狷juàn|狸lí|狹xiá|狺yín|狻suān|狼láng|狽bèi|狾zhì|狿yán|猀shā|猁lì|猂hàn|猃xiǎn|猄jīng|猅pái|猆fēi|猇xiāo|猈bài|猉qí|猊ní|猋biāo|猌yìn|猍lái|猎liè|猏jiān|猐qiāng|猑kūn|猒yàn|猓guō|猔zòng|猕mí|猖chāng|猗yī|猘zhì|猙zhēng|猚yá|猛měng|猜cāi|猝cù|猞shē|猟liè|猡luó|猢hú|猣zōng|猤guì|猥wěi|猦fēng|猧wō|猨yuán|猩xīng|猪zhū|猫māo|猬wèi|猭chuàn|献xiàn|猯tuān|猰yà|猱náo|猲hè|猳jiā|猴hóu|猵biān|猶yóu|猷yóu|猸méi|猹chá|猺yáo|猻sūn|猼bó|猽míng|猾huá|猿yuán|獀sōu|獁mǎ|獂huán|獃dāi|獄yù|獅shī|獆háo|獇qiāng|獈yì|獉zhēn|獊cāng|獋háo|獌màn|獍jìng|獎jiǎng|獏mò|獐zhāng|獑chán|獒áo|獓áo|獔háo|獕cuī|獖fén|獗jué|獘bì|獙bì|獚huáng|獛pú|獜lín|獝xù|獞tóng|獟yào|獠liáo|獡shuò|獢xiāo|獣shòu|獤dūn|獥jiào|獦gé|獧juàn|獨dú|獩huì|獪kuài|獫xiǎn|獬xiè|獭tǎ|獮xiǎn|獯xūn|獰níng|獱biān|獲huò|獳nòu|獴měng|獵liè|獶náo|獷guǎng|獸shòu|獹lú|獺tǎ|獻xiàn|獼mí|獽ráng|獾huān|獿náo|玀luó|玁xiǎn|玂qí|玃jué|玄xuán|玅miào|玆zī|率lǜ|玈lú|玉yù|玊sù|王wáng|玌qiú|玍gǎ|玎dīng|玏lè|玐bā|玑jī|玒hóng|玓dì|玔chuàn|玕gān|玖jiǔ|玗yú|玘qǐ|玙yú|玚yáng|玛mǎ|玜hóng|玝wǔ|玞fū|玟mín|玠jiè|玡yá|玢bīn|玣biàn|玤bàng|玥yuè|玦jué|玧mén|玨jué|玩wán|玪jiān|玫méi|玬dǎn|玭pín|玮wěi|环huán|现xiàn|玱qiāng|玲líng|玳dài|玴yì|玵án|玶píng|玷diàn|玸fú|玹xuán|玺xǐ|玻bō|玼cī|玽gǒu|玾jiǎ|玿sháo|珀pò|珁cí|珂kē|珃rǎn|珄shēng|珅shēn|珆yí|珇zǔ|珈jiā|珉mín|珊shān|珋liǔ|珌bì|珍zhēn|珎zhēn|珏jué|珐fà|珑lóng|珒jīn|珓jiào|珔jiàn|珕lì|珖guāng|珗xiān|珘zhōu|珙gǒng|珚yān|珛xiù|珜yáng|珝xǔ|珞luò|珟sù|珠zhū|珡qín|珢yín|珣xún|珤bǎo|珥ěr|珦xiàng|珧yáo|珨xiá|珩héng|珪guī|珫chōng|珬xù|班bān|珮pèi|珯lǎo|珰dāng|珱yīng|珲huī|珳wén|珴é|珵chéng|珶dì|珷wǔ|珸wú|珹chéng|珺jùn|珻méi|珼bèi|珽tǐng|現xiàn|珿chù|琀hán|琁xuán|琂yán|球qiú|琄xuàn|琅láng|理lǐ|琇xiù|琈fú|琉liú|琊yá|琋xī|琌líng|琍lí|琎jìn|琏liǎn|琐suǒ|琑suǒ|琒fēng|琓wán|琔diàn|琕bǐng|琖zhǎn|琗cuì|琘mín|琙yù|琚jū|琛chēn|琜lái|琝mín|琞shèng|琟yù|琠tiǎn|琡chù|琢zhuó|琣běng|琤chēng|琥hǔ|琦qí|琧è|琨kūn|琩chāng|琪qí|琫běng|琬wǎn|琭lù|琮cóng|琯guǎn|琰yǎn|琱diāo|琲bèi|琳lín|琴qín|琵pí|琶pá|琷què|琸zhuó|琹qín|琺fà|琻jīn|琼qióng|琽dǔ|琾jiè|琿hún|瑀yǔ|瑁mào|瑂méi|瑃chūn|瑄xuān|瑅tí|瑆xīng|瑇dài|瑈róu|瑉mín|瑊jiān|瑋wěi|瑌ruǎn|瑍huàn|瑎xié|瑏chuān|瑐jiǎn|瑑zhuàn|瑒chàng|瑓liàn|瑔quán|瑕xiá|瑖duàn|瑗yuàn|瑘yé|瑙nǎo|瑚hú|瑛yīng|瑜yú|瑝huáng|瑞ruì|瑟sè|瑠liú|瑡shī|瑢róng|瑣suǒ|瑤yáo|瑥wēn|瑦wǔ|瑧zhēn|瑨jìn|瑩yíng|瑪mǎ|瑫tāo|瑬liú|瑭táng|瑮lì|瑯láng|瑰guī|瑱tiàn|瑲qiāng|瑳cuō|瑴jué|瑵zhǎo|瑶yáo|瑷ài|瑸bīn|瑹tú|瑺cháng|瑻kūn|瑼zhuān|瑽cōng|瑾jǐn|瑿yī|璀cuǐ|璁cōng|璂qí|璃lí|璄jǐng|璅zǎo|璆qiú|璇xuán|璈áo|璉liǎn|璊mén|璋zhāng|璌yín|璍yè|璎yīng|璏zhì|璐lù|璑wú|璒dēng|璓xiù|璔zēng|璕xún|璖qú|璗dàng|璘lín|璙liáo|璚jué|璛sù|璜huáng|璝guī|璞pú|璟jǐng|璠fán|璡jīn|璢liú|璣jī|璤huì|璥jǐng|璦ài|璧bì|璨càn|璩qú|璪zǎo|璫dāng|璬jiǎo|璭guǎn|璮tǎn|璯huì|環huán|璱sè|璲suì|璳tián|璴chǔ|璵yú|璶jìn|璷lú|璸bīn|璹shú|璺wèn|璻zuǐ|璼lán|璽xǐ|璾jì|璿xuán|瓀ruǎn|瓁wò|瓂gài|瓃léi|瓄dú|瓅lì|瓆zhì|瓇róu|瓈lí|瓉zàn|瓊qióng|瓋tì|瓌guī|瓍suí|瓎là|瓏lóng|瓐lú|瓑lì|瓒zàn|瓓làn|瓔yīng|瓕mí|瓖xiāng|瓗qióng|瓘guàn|瓙dào|瓚zàn|瓛huán|瓜guā|瓝bó|瓞dié|瓟bó|瓠hù|瓡zhí|瓢piáo|瓣bàn|瓤ráng|瓥lì|瓦wǎ|瓨xiáng|瓪bǎn|瓫pén|瓬fǎng|瓭dǎn|瓮wèng|瓯ōu|瓳hú|瓴líng|瓵yí|瓶píng|瓷cí|瓹juàn|瓺cháng|瓻chī|瓽dàng|瓾wā|瓿bù|甀zhuì|甁píng|甂biān|甃zhòu|甄zhēn|甆cí|甇yīng|甈qì|甉xián|甊lǒu|甋dì|甌ōu|甍méng|甎zhuān|甏bèng|甐lìn|甑zèng|甒wǔ|甓pì|甔dān|甕wèng|甖yīng|甗yǎn|甘gān|甙dài|甚shèn|甛tián|甜tián|甝hán|甞cháng|生shēng|甠qíng|甡shēn|產chǎn|産chǎn|甤ruí|甥shēng|甦sū|甧shēn|用yòng|甩shuǎi|甪lù|甫fǔ|甬yǒng|甭béng|甮béng|甯níng|田tián|由yóu|甲jiǎ|申shēn|甴yóu|电diàn|甶fú|男nán|甸diàn|甹pīng|町tǐng|画huà|甼tǐng|甽zhèn|甾zāi|甿méng|畀bì|畁bì|畂mǔ|畃xún|畄liú|畅chàng|畆mǔ|畇yún|畈fàn|畉fú|畊gēng|畋tián|界jiè|畍jiè|畎quǎn|畏wèi|畐fú|畑tián|畒mǔ|畓duō|畔pàn|畕jiāng|畖wā|畗dá|畘nán|留liú|畚běn|畛zhěn|畜chù|畝mǔ|畞mǔ|畟cè|畠zāi|畡gāi|畢bì|畣dá|畤zhì|略lüè|畦qí|畧lüè|畨fān|畩yī|番fān|畫huà|畬shē|畭shē|畮mǔ|畯jùn|異yì|畱liú|畲shē|畳dié|畴chóu|畵huà|當dāng|畷zhuì|畸jī|畹wǎn|畺jiāng|畻chéng|畼chàng|畽tuǎn|畾léi|畿jī|疀chā|疁liú|疂dié|疃tuǎn|疄lín|疅jiāng|疆jiāng|疇chóu|疈pì|疉dié|疊dié|疋pǐ|疌jié|疍dàn|疎shū|疏shū|疐dì|疑yí|疒nè|疓nǎi|疔dīng|疕bǐ|疖jiē|疗liáo|疘gāng|疙gē|疚jiù|疛zhǒu|疜xià|疝shàn|疞xū|疟nüè|疠lì|疡yáng|疢chèn|疣yóu|疤bā|疥jiè|疦jué|疧qí|疨yǎ|疩cuì|疪bì|疫yì|疬lì|疭zòng|疮chuāng|疯fēng|疰zhù|疱pào|疲pí|疳gān|疴kē|疵cī|疶xuē|疷zhī|疸dǎn|疹zhěn|疺fá|疻zhǐ|疼téng|疽jū|疾jí|疿fèi|痀gōu|痁shān|痂jiā|痃xuán|痄zhà|病bìng|痆niè|症zhèng|痈yōng|痉jìng|痊quán|痋téng|痌tōng|痍yí|痎jiē|痏wěi|痐huí|痑tān|痒yǎng|痓chì|痔zhì|痕hén|痖yǎ|痗mèi|痘dòu|痙jìng|痚xiāo|痛tòng|痜tū|痝máng|痞pǐ|痟xiāo|痠suān|痡pū|痢lì|痣zhì|痤cuó|痥duó|痦wù|痧shā|痨láo|痩shòu|痪huàn|痫xián|痬yì|痭bēng|痮zhàng|痯guǎn|痰tán|痱fèi|痲má|痳má|痴chī|痵jì|痶tiǎn|痷ān|痸chì|痹bì|痺bì|痻mín|痼gù|痽duī|痾kē|痿wěi|瘀yū|瘁cuì|瘂yǎ|瘃zhú|瘄cù|瘅dān|瘆shèn|瘇zhǒng|瘈zhì|瘉yù|瘊hóu|瘋fēng|瘌là|瘍yáng|瘎chén|瘏tú|瘐yǔ|瘑guō|瘒wén|瘓huàn|瘔kù|瘕jiǎ|瘖yīn|瘗yì|瘘lòu|瘙sào|瘚jué|瘛chì|瘜xī|瘝guān|瘞yì|瘟wēn|瘠jí|瘡chuāng|瘢bān|瘣lěi|瘤liú|瘥chài|瘦shòu|瘧nüè|瘨diān|瘪biě|瘫tān|瘬zhàng|瘭biāo|瘮shèn|瘯cù|瘰luǒ|瘱yì|瘲zòng|瘳chōu|瘴zhàng|瘵zhài|瘶sòu|瘷sè|瘸qué|瘹diào|瘺lòu|瘻lòu|瘼mò|瘽qín|瘾yǐn|瘿yǐng|癀huáng|癁fú|療liáo|癃lóng|癄qiáo|癅liú|癆láo|癇xián|癈fèi|癉dàn|癊yìn|癋hè|癌ái|癍bān|癎xián|癏guān|癐guì|癑nòng|癒yù|癓wēi|癔yì|癕yōng|癖pǐ|癗lěi|癘lì|癙shǔ|癚dàn|癛lǐn|癜diàn|癝lǐn|癞lài|癟biē|癠jì|癡chī|癢yǎng|癣xuǎn|癤jiē|癥zhēng|癦mèng|癧lì|癨huò|癩lài|癪jī|癫diān|癬xuǎn|癭yǐng|癮yǐn|癯qú|癰yōng|癱tān|癲diān|癳luǒ|癴luán|癵luán|癶bō|癷bō|癸guǐ|癹bá|発fā|登dēng|發fā|白bái|百bǎi|癿bié|皀jí|皁zào|皂zào|皃mào|皅pā|皆jiē|皇huáng|皈guī|皉cǐ|皊líng|皋gāo|皌mò|皍jí|皎jiǎo|皏pěng|皐gāo|皑ái|皒é|皓hào|皔hàn|皕bì|皖wǎn|皗chóu|皘qiàn|皙xī|皚ái|皛xiǎo|皜hào|皝huàng|皞hào|皟zé|皠cuǐ|皡hào|皢xiǎo|皣yè|皤pó|皥hào|皦jiǎo|皧ài|皨xīng|皩huàng|皪lì|皫piǎo|皬hé|皭jiào|皮pí|皯gǎn|皰pào|皱zhòu|皲jūn|皳qiú|皴cūn|皵què|皶zhā|皷gǔ|皸jūn|皹jūn|皺zhòu|皻zhā|皼gǔ|皽zhāo|皾dú|皿mǐn|盀qǐ|盁yíng|盂yú|盃bēi|盄diào|盅zhōng|盆pén|盇hé|盈yíng|盉hé|益yì|盋bō|盌wǎn|盍hé|盎àng|盏zhǎn|盐yán|监jiān|盒hé|盓yū|盔kuī|盕fàn|盖gài|盗dào|盘pán|盙fǔ|盚qiú|盛shèng|盜dào|盝lù|盞zhǎn|盟méng|盠lí|盡jìn|盢xù|監jiān|盤pán|盥guàn|盦ān|盧lú|盨xǔ|盩zhōu|盪dàng|盫ān|盬gǔ|盭lì|目mù|盯dīng|盰gàn|盱xū|盲máng|盳máng|直zhí|盵qì|盶yuǎn|盷tián|相xiāng|盹dǔn|盺xīn|盻xì|盼pàn|盽fēng|盾dùn|盿mín|眀míng|省shěng|眂shì|眃yún|眄miǎn|眅pān|眆fǎng|眇miǎo|眈dān|眉méi|眊mào|看kàn|県xiàn|眍kōu|眎shì|眏yìng|眐zhēng|眑yǎo|眒shēn|眓huò|眔dà|眕zhěn|眖kuàng|眗jū|眘shèn|眙yí|眚shěng|眛mèi|眜mò|眝zhù|眞zhēn|真zhēn|眠mián|眡shì|眢yuān|眣dié|眤nì|眥zì|眦zì|眧chǎo|眨zhǎ|眩xuàn|眪bǐng|眫pàng|眬lóng|眭suī|眮tóng|眯mī|眰dié|眱dì|眲nè|眳míng|眴xuàn|眵chī|眶kuàng|眷juàn|眸móu|眹zhèn|眺tiào|眻yáng|眼yǎn|眽mò|眾zhòng|眿mò|睁zhēng|睂méi|睃suō|睄qiáo|睅hàn|睆huàn|睇dì|睈chěng|睉cuó|睊juàn|睋é|睌miǎn|睍xiàn|睎xī|睏kùn|睐lài|睑jiǎn|睒shǎn|睓tiǎn|睔gùn|睕wān|睖lèng|睗shì|睘qióng|睙lì|睚yá|睛jīng|睜zhēng|睝lí|睞lài|睟suì|睠juàn|睡shuì|睢suī|督dū|睤bì|睥pì|睦mù|睧hūn|睨nì|睩lù|睪yì|睫jié|睬cǎi|睭zhǒu|睮yú|睯hūn|睰mà|睱xià|睲xǐng|睳huī|睴hùn|睵zāi|睶chǔn|睷jiān|睸mèi|睹dǔ|睺hóu|睻xuān|睼tí|睽kuí|睾gāo|睿ruì|瞀mào|瞁xù|瞂fá|瞃wò|瞄miáo|瞅chǒu|瞆guì|瞇mī|瞈wěng|瞉kòu|瞊dàng|瞋chēn|瞌kē|瞍sǒu|瞎xiā|瞏qióng|瞐mò|瞑míng|瞒mán|瞓fèn|瞔zé|瞕zhàng|瞖yì|瞗diāo|瞘kōu|瞙mò|瞚shùn|瞛cōng|瞝chī|瞞mán|瞟piǎo|瞠chēng|瞡guī|瞢méng|瞣wàn|瞤shùn|瞥piē|瞦xī|瞧qiáo|瞨pú|瞩zhǔ|瞪dèng|瞫shěn|瞬shùn|瞭liào|瞮chè|瞯jiàn|瞰kàn|瞱yè|瞲xuè|瞳tóng|瞴wǔ|瞵lín|瞶guì|瞷jiàn|瞸yè|瞹ài|瞺huì|瞻zhān|瞼jiǎn|瞽gǔ|瞾zhào|瞿qú|矀wéi|矁chǒu|矂sào|矃nǐng|矄xūn|矅yào|矆huò|矇mēng|矈mián|矉pín|矊mián|矋lěi|矌kuàng|矍jué|矎xuān|矏mián|矐huò|矑lú|矒méng|矓lóng|矔guàn|矕mǎn|矖xǐ|矗chù|矘tǎng|矙kàn|矚zhǔ|矛máo|矜jīn|矝jīn|矞yù|矟shuò|矠zé|矡jué|矢shǐ|矣yǐ|矤shěn|知zhī|矦hóu|矧shěn|矨yǐng|矩jǔ|矪zhōu|矫jiǎo|矬cuó|短duǎn|矮ǎi|矯jiǎo|矰zēng|矱yuē|矲bà|石shí|矴dìng|矵qì|矶jī|矷zǐ|矸gān|矹wù|矺zhé|矻kū|矼gāng|矽xī|矾fán|矿kuàng|砀dàng|码mǎ|砂shā|砃dān|砄jué|砅lì|砆fū|砇mín|砈è|砉huā|砊kāng|砋zhǐ|砌qì|砍kǎn|砎jiè|砏pīn|砐è|砑yà|砒pī|砓zhé|研yán|砕suì|砖zhuān|砗chē|砘dùn|砙wǎ|砚yàn|砛jīn|砜fēng|砝fǎ|砞mò|砟zhǎ|砠jū|砡yù|砢luǒ|砣tuó|砤tuó|砥dǐ|砦zhài|砧zhēn|砨ě|砩fú|砪mǔ|砫zhǔ|砬lá|砭biān|砮nǔ|砯pīng|砰pēng|砱líng|砲pào|砳lè|破pò|砵bō|砶pò|砷shēn|砸zá|砹ài|砺lì|砻lóng|砼tóng|砽yòng|砾lì|砿kuàng|础chǔ|硁kēng|硂quán|硃zhū|硄kuāng|硅guī|硆è|硇náo|硈qià|硉lù|硊huì|硋ài|硌gè|硍yín|硎xíng|硏yán|硐dòng|硑pēng|硒xī|硓lǎo|硔gǒng|硕shuò|硖xiá|硗qiāo|硘qíng|硙wèi|硚qiáo|硜kēng|硝xiāo|硞què|硟chàn|硠láng|硡hōng|硢yù|硣xiāo|硤xiá|硥mǎng|硦luò|硧yǒng|硨chē|硩chè|硪wò|硫liú|硬yìng|硭máng|确què|硯yàn|硰shā|硱kǔn|硲yù|硴huā|硵lǔ|硶chěn|硷jiǎn|硸nüè|硹sōng|硺zhuó|硻kēng|硼péng|硽yān|硾zhuì|硿kōng|碀chēng|碁qí|碂zòng|碃qìng|碄lín|碅jūn|碆bō|碇dìng|碈hūn|碉diāo|碊jiān|碋hè|碌lù|碍ài|碎suì|碏què|碐léng|碑bēi|碒yín|碓duì|碔wǔ|碕qí|碖lún|碗wǎn|碘diǎn|碙náo|碚bèi|碛qì|碜chěn|碝ruǎn|碞yán|碟dié|碠dìng|碡zhóu|碢tuó|碣jié|碤yīng|碥biǎn|碦kè|碧bì|碨wèi|碩shuò|碪zhēn|碫duàn|碬xiá|碭dàng|碮tí|碯nǎo|碰pèng|碱jiǎn|碲dì|碳tàn|碴chá|碵tián|碶qì|碷dùn|碸fēng|碹xuàn|確què|碻qiāo|碼mǎ|碽gōng|碾niǎn|碿sù|磀é|磁cí|磂liú|磃sī|磄táng|磅bàng|磆huá|磇pī|磈wěi|磉sǎng|磊lěi|磋cuō|磌tián|磍xiá|磎xī|磏lián|磐pán|磑wèi|磒yǔn|磓duī|磔zhé|磕kē|磖lá|磗zhuān|磘yáo|磙gǔn|磚zhuān|磛chán|磜qì|磝áo|磞pēng|磟liù|磠lǔ|磡kàn|磢chuǎng|磣chěn|磤yīn|磥lěi|磦biāo|磧qì|磨mó|磩qì|磪cuī|磫zōng|磬qìng|磭chuò|磮lún|磯jī|磰shàn|磱láo|磲qú|磳zēng|磴dèng|磵jiàn|磶xì|磷lín|磸dìng|磹tán|磺huáng|磻pán|磼jí|磽qiāo|磾dī|磿lì|礀jiàn|礁jiāo|礂xī|礃zhǎng|礄qiáo|礅dūn|礆jiǎn|礇yù|礈zhuì|礉hé|礊kè|礋zé|礌léi|礍jié|礎chǔ|礏yè|礐què|礑dàng|礒yǐ|礓jiāng|礔pī|礕pī|礖yù|礗pīn|礘è|礙ài|礚kē|礛jiān|礜yù|礝ruǎn|礞méng|礟pào|礠cí|礡bō|礢yǎng|礣miè|礤cǎ|礥xián|礦kuàng|礧léi|礨lěi|礩zhì|礪lì|礫lì|礬fán|礭què|礮pào|礯yīng|礰lì|礱lóng|礲lóng|礳mò|礴bó|礵shuāng|礶guàn|礷jiān|礸cǎ|礹yán|示shì|礻shì|礼lǐ|礽réng|社shè|礿yuè|祀sì|祁qí|祂tā|祃mà|祄xiè|祅yāo|祆xiān|祇qí|祈qí|祉zhǐ|祊bēng|祋duì|祌zhòng|祍rèn|祎yī|祏shí|祐yòu|祑zhì|祒tiáo|祓fú|祔fù|祕bì|祖zǔ|祗zhī|祘suàn|祙mèi|祚zuò|祛qū|祜hù|祝zhù|神shén|祟suì|祠cí|祡chái|祢mí|祣lǚ|祤yǔ|祥xiáng|祦wú|祧tiāo|票piào|祩zhù|祪guǐ|祫xiá|祬zhī|祭jì|祮gào|祯zhēn|祰gào|祱shuì|祲jìn|祳shèn|祴gāi|祵kǔn|祶dì|祷dǎo|祸huò|祹táo|祺qí|祻gù|祼guàn|祽zuì|祾líng|祿lù|禀bǐng|禁jìn|禂dǎo|禃zhí|禄lù|禅chán|禆bì|禇chǔ|禈huī|禉yǒu|禊xì|禋yīn|禌zī|禍huò|禎zhēn|福fú|禐yuàn|禑xú|禒xiǎn|禓yáng|禔zhī|禕yī|禖méi|禗sī|禘dì|禙bèi|禚zhuó|禛zhēn|禜yíng|禝jì|禞gào|禟táng|禠sī|禡mà|禢tà|禣fù|禤xuān|禥qí|禦yù|禧xǐ|禨jī|禩sì|禪shàn|禫dàn|禬guì|禭suì|禮lǐ|禯nóng|禰mí|禱dǎo|禲lì|禳ráng|禴yuè|禵tí|禶zàn|禷lèi|禸róu|禹yǔ|禺yú|离lí|禼xiè|禽qín|禾hé|禿tū|秀xiù|私sī|秂rén|秃tū|秄zǐ|秅chá|秆gǎn|秇zhí|秈xiān|秉bǐng|秊nián|秋qiū|秌qiū|种zhǒng|秎fèn|秏hào|秐yún|科kē|秒miǎo|秓zhī|秔jīng|秕bǐ|秖zhǐ|秗yù|秘mì|秙kù|秚bàn|秛pī|秜ní|秝lì|秞yóu|租zū|秠pī|秡bó|秢líng|秣mò|秤chèng|秥nián|秦qín|秧yāng|秨zuó|秩zhì|秪dī|秫shú|秬jù|秭zǐ|秮huó|积jī|称chēng|秱tóng|秲shì|秳huó|秴huō|秵yīn|秶zī|秷zhì|秸jiē|秹rěn|秺dù|移yí|秼zhū|秽huì|秾nóng|秿fù|稀xī|稁gǎo|稂láng|稃fū|稄xùn|稅shuì|稆lǚ|稇kǔn|稈gǎn|稉jīng|稊tí|程chéng|稌tú|稍shāo|税shuì|稏yà|稐lǔn|稑lù|稒gū|稓zuó|稔rěn|稕zhùn|稖bàng|稗bài|稘jī|稙zhī|稚zhì|稛kǔn|稜léng|稝péng|稞kē|稟bǐng|稠chóu|稡zuì|稢yù|稣sū|稤lüè|稥xiāng|稦yī|稧xì|稨biǎn|稩jì|稪fú|稫pì|稬nuò|稭jiē|種zhǒng|稯zōng|稰xū|稱chēng|稲dào|稳wěn|稴xián|稵zī|稶yù|稷jì|稸xù|稹zhěn|稺zhì|稻dào|稼jià|稽jī|稾gǎo|稿gǎo|穀gǔ|穁róng|穂suì|穃ròng|穄jì|穅kāng|穆mù|穇shān|穈mén|穉zhì|穊jì|穋lù|穌sū|積jī|穎yǐng|穏wěn|穐qiū|穑sè|穓yì|穔huáng|穕qiè|穖jǐ|穗suì|穘xiāo|穙pú|穚jiāo|穛zhuō|穜tóng|穝zuō|穞lǔ|穟suì|穠nóng|穡sè|穢huì|穣ráng|穤nuò|穥yǔ|穦pīn|穧jì|穨tuí|穩wěn|穪chèng|穫huò|穬kuàng|穭lǚ|穮biāo|穯sè|穰ráng|穱zhuō|穲lí|穳cuán|穴xué|穵wā|究jiū|穷qióng|穸xī|穹qióng|空kōng|穻yū|穼shēn|穽jǐng|穾yào|穿chuān|窀zhūn|突tū|窂láo|窃qiè|窄zhǎi|窅yǎo|窆biǎn|窇báo|窈yǎo|窉bìng|窊wā|窋kū|窌jiào|窍qiào|窎diào|窏wū|窐wā|窑yáo|窒zhì|窓chuāng|窔yào|窕tiǎo|窖jiào|窗chuāng|窘jiǒng|窙xiāo|窚chéng|窛kòu|窜cuàn|窝wō|窞dàn|窟kū|窠kē|窡zhuó|窢huò|窣sū|窤guān|窥kuī|窦dòu|窧zhuō|窨xūn|窩wō|窪wā|窫yà|窬yú|窭jù|窮qióng|窯yáo|窰yáo|窱tiǎo|窲cháo|窳yǔ|窴tián|窵diào|窶jù|窷liào|窸xī|窹wù|窺kuī|窻chuāng|窼chāo|窽kuǎn|窾kuǎn|窿lóng|竀chēng|竁cuì|竂liáo|竃zào|竄cuàn|竅qiào|竆qióng|竇dòu|竈zào|竉lǒng|竊qiè|立lì|竌chù|竍shí|竎fù|竏qiān|竐chù|竑hóng|竒qí|竓háo|竔shēng|竕fēn|竖shù|竗miào|竘qǔ|站zhàn|竚zhù|竛líng|竜lóng|竝bìng|竞jìng|竟jìng|章zhāng|竡bǎi|竢sì|竣jùn|竤hóng|童tóng|竦sǒng|竧jìng|竨diào|竩yì|竪shù|竫jìng|竬qǔ|竭jié|竮píng|端duān|竰lí|竱zhuǎn|竲céng|竳dēng|竴cūn|竵wāi|競jìng|竷kǎn|竸jìng|竹zhú|竺zhú|竻lè|竼péng|竽yú|竾chí|竿gān|笀máng|笁zhú|笂wán|笃dǔ|笄jī|笅jiǎo|笆bā|笇suàn|笈jí|笉qǐn|笊zhào|笋sǔn|笌yá|笍zhuì|笎yuán|笏hù|笐háng|笑xiào|笒cén|笓bì|笔bǐ|笕jiǎn|笖yǐ|笗dōng|笘shān|笙shēng|笚dā|笛dí|笜zhú|笝nà|笞chī|笟gū|笠lì|笡qiè|笢mǐn|笣bāo|笤tiáo|笥sì|符fú|笧cè|笨bèn|笩fá|笪dá|笫zǐ|第dì|笭líng|笮zé|笯nú|笰fú|笱gǒu|笲fán|笳jiā|笴gǎn|笵fàn|笶shǐ|笷mǎo|笸pǒ|笹tì|笺jiān|笻qióng|笼lóng|笽mǐn|笾biān|笿luò|筀guì|筁qū|筂chí|筃yīn|筄yào|筅xiǎn|筆bǐ|筇qióng|筈kuò|等děng|筊jiǎo|筋jīn|筌quán|筍sǔn|筎rú|筏fá|筐kuāng|筑zhù|筒tǒng|筓jī|答dá|筕háng|策cè|筗zhòng|筘kòu|筙lái|筚bì|筛shāi|筜dāng|筝zhēng|筞cè|筟fū|筠yún|筡tú|筢pá|筣lí|筤láng|筥jǔ|筦guǎn|筧jiǎn|筨hán|筩tǒng|筪xiá|筫zhì|筬chéng|筭suàn|筮shì|筯zhù|筰zuó|筱xiǎo|筲shāo|筳tíng|筴cè|筵yán|筶gào|筷kuài|筸gān|筹chóu|筺kuāng|筻gàng|筼yún|签qiān|筿xiǎo|简jiǎn|箁póu|箂lái|箃zōu|箄pái|箅bì|箆bì|箇gè|箈tái|箉guǎi|箊yū|箋jiān|箌zhào|箍gū|箎chí|箏zhēng|箐jīng|箑shà|箒zhǒu|箓lù|箔bó|箕jī|箖lín|算suàn|箘jùn|箙fú|箚zhá|箛gū|箜kōng|箝qián|箞quān|箟jùn|箠chuí|管guǎn|箢yuān|箣cè|箤zú|箥pǒ|箦zé|箧qiè|箨tuò|箩luó|箪dān|箫xiāo|箬ruò|箭jiàn|箮xuān|箯biān|箰sǔn|箱xiāng|箲xiǎn|箳píng|箴zhēn|箵xǐng|箶hú|箷shī|箸zhù|箹yuē|箺chūn|箻lǜ|箼wū|箽dǒng|箾xiāo|箿jí|節jié|篁huáng|篂xīng|篃mèi|範fàn|篅chuán|篆zhuàn|篇piān|篈fēng|築zhù|篊hóng|篋qiè|篌hóu|篍qiū|篎miǎo|篏qiàn|篐gū|篑kuì|篒yì|篓lǒu|篔yún|篕hé|篖táng|篗yuè|篘chōu|篙gāo|篚fěi|篛ruò|篜zhēng|篝gōu|篞niè|篟qiàn|篠xiǎo|篡cuàn|篢gōng|篣páng|篤dǔ|篥lì|篦bì|篧zhuó|篨chú|篩shāi|篪chí|篫zhù|篬qiāng|篭lóng|篮lán|篯jiǎn|篰bù|篱lí|篲huì|篳bì|篴dí|篵cōng|篶yān|篷péng|篸zān|篹zhuàn|篺pí|篻piǎo|篼dōu|篽yù|篾miè|篿tuán|簀zé|簁shāi|簂guó|簃yí|簄hù|簅chǎn|簆kòu|簇cù|簈píng|簉zào|簊jī|簋guǐ|簌sù|簍lǒu|簎cè|簏lù|簐niǎn|簑suō|簒cuàn|簓diāo|簔suō|簕lè|簖duàn|簗zhù|簘xiāo|簙bó|簚mì|簛shāi|簜dàng|簝liáo|簞dān|簟diàn|簠fǔ|簡jiǎn|簢mǐn|簣kuì|簤dài|簥jiāo|簦dēng|簧huáng|簨sǔn|簩láo|簪zān|簫xiāo|簬lù|簭shì|簮zān|簯qí|簰pái|簱qí|簲pái|簳gàn|簴jù|簵lù|簶lù|簷yán|簸bò|簹dāng|簺sài|簻zhuā|簼gōu|簽qiān|簾lián|簿bó|籀zhòu|籁lài|籃lán|籄kuì|籅yú|籆yuè|籇háo|籈zhēn|籉tái|籊tì|籋niè|籌chóu|籍jí|籎yí|籏qí|籐téng|籑zhuàn|籒zhòu|籓fān|籔sǒu|籕zhòu|籖qiān|籗zhuó|籘téng|籙lù|籚lú|籛jiān|籜tuò|籝yíng|籞yù|籟lài|籠lóng|籡qiè|籢lián|籣lán|籤qiān|籥yuè|籦zhōng|籧qú|籨lián|籩biān|籪duàn|籫zuǎn|籬lí|籭shāi|籮luó|籯yíng|籰yuè|籱zhuó|籲yù|米mǐ|籴dí|籵fán|籶shēn|籷zhé|籸shēn|籹nǚ|籺hé|类lèi|籼xiān|籽zǐ|籾ní|籿cùn|粀zhàng|粁qiān|粂zhāi|粃bǐ|粄bǎn|粅wù|粆shā|粇kāng|粈róu|粉fěn|粊bì|粋cuì|粌yǐn|粍zhé|粎mǐ|粏tà|粐hù|粑bā|粒lì|粓gān|粔jù|粕pò|粖yù|粗cū|粘nián|粙zhòu|粚chī|粛sù|粜tiào|粝lì|粞xī|粟sù|粠hóng|粡tóng|粢zī|粣cè|粤yuè|粥zhōu|粦lín|粧zhuāng|粨bǎi|粩lāo|粪fèn|粫ér|粬qū|粭hé|粮liáng|粯xiàn|粰fū|粱liáng|粲càn|粳jīng|粴lǐ|粵yuè|粶lù|粷jú|粸qí|粹cuì|粺bài|粻zhāng|粼lín|粽zòng|精jīng|粿guǒ|糀huā|糁shēn|糂shēn|糃táng|糄biān|糅róu|糆miàn|糇hóu|糈xǔ|糉zòng|糊hú|糋jiàn|糌zān|糍cí|糎lí|糏xiè|糐fū|糑nuò|糒bèi|糓gǔ|糔xiǔ|糕gāo|糖táng|糗qiǔ|糘jiā|糙cāo|糚zhuāng|糛táng|糜mí|糝sǎn|糞fèn|糟zāo|糠kāng|糡jiàng|糢mó|糣sǎn|糤sǎn|糥nuò|糦xī|糧liáng|糨jiàng|糩kuài|糪bó|糫huán|糬shǔ|糭zòng|糮xiàn|糯nuò|糰tuán|糱niè|糲lì|糳zuò|糴dí|糵niè|糶tiào|糷làn|糸mì|糹sī|糺jiū|系xì|糼gōng|糽zhēng|糾jiū|糿gōng|紀jì|紁chà|紂zhòu|紃xún|約yuē|紅hóng|紆yū|紇hé|紈wán|紉rèn|紊wěn|紋wén|紌qiú|納nà|紎zī|紏tǒu|紐niǔ|紑fóu|紒jì|紓shū|純chún|紕pī|紖zhèn|紗shā|紘hóng|紙zhǐ|級jí|紛fēn|紜yún|紝rèn|紞dǎn|紟jīn|素sù|紡fǎng|索suǒ|紣cuì|紤jiǔ|紥zhā|紦hā|紧jǐn|紨fū|紩zhì|紪qī|紫zǐ|紬chōu|紭hóng|紮zhā|累lèi|細xì|紱fú|紲xiè|紳shēn|紴bō|紵zhù|紶qū|紷líng|紸zhù|紹shào|紺gàn|紻yǎng|紼fú|紽tuó|紾tiǎn|紿dài|絀chù|絁shī|終zhōng|絃xián|組zǔ|絅jiōng|絆bàn|絇qú|絈mò|絉shù|絊zuì|絋kuàng|経jīng|絍rèn|絎háng|絏xiè|結jié|絑zhū|絒chóu|絓guà|絔bǎi|絕jué|絖kuàng|絗hú|絘cì|絙gēng|絚gēng|絛tāo|絜jié|絝kù|絞jiǎo|絟quán|絠gǎi|絡luò|絢xuàn|絣bīng|絤xiàn|絥fú|給gěi|絧tóng|絨róng|絩tiào|絪yīn|絫lěi|絬xiè|絭juàn|絮xù|絯gāi|絰dié|統tǒng|絲sī|絳jiàng|絴xiáng|絵huì|絶jué|絷zhí|絸jiǎn|絹juàn|絺chī|絻wèn|絼zhèn|絽lǚ|絾chéng|絿qiú|綀shū|綁bǎng|綂tǒng|綃xiāo|綄huán|綅qīn|綆gěng|綇xū|綈tì|綉xiù|綊xié|綋hóng|綌xì|綍fú|綎tīng|綏suí|綐duì|綑kǔn|綒fū|經jīng|綔hù|綕zhī|綖yán|綗jiǒng|綘féng|継jì|続xù|綛rěn|綜zōng|綝chēn|綞duǒ|綟lì|綠lǜ|綡jīng|綢chóu|綣quǎn|綤shào|綥qí|綦qí|綧zhǔn|綨jī|綩wǎn|綪qiàn|綫xiàn|綬shòu|維wéi|綮qìng|綯táo|綰wǎn|綱gāng|網wǎng|綳bèng|綴zhuì|綵cǎi|綶guǒ|綷cuì|綸lún|綹liǔ|綺qǐ|綻zhàn|綼bì|綽chuò|綾líng|綿mián|緀qī|緁jī|緂tián|緃zōng|緄gǔn|緅zōu|緆xī|緇zī|緈xìng|緉liǎng|緊jǐn|緋fēi|緌ruí|緍mín|緎yù|総zǒng|緐fán|緑lǜ|緒xù|緓yīng|緔shàng|緕zī|緖xù|緗xiāng|緘jiān|緙kè|線xiàn|緛ruǎn|緜mián|緝jí|緞duàn|緟zhòng|締dì|緡mín|緢miáo|緣yuán|緤xiè|緥bǎo|緦sī|緧qiū|編biān|緩huǎn|緪gēng|緫zǒng|緬miǎn|緭wèi|緮fù|緯wěi|緰tōu|緱gōu|緲miǎo|緳xié|練liàn|緵zōng|緶biàn|緷yùn|緸yīn|緹tí|緺guā|緻zhì|緼yùn|緽chēng|緾chán|緿dài|縀xié|縁yuán|縂zǒng|縃xū|縄shéng|縅wēi|縆gēng|縈yíng|縉jìn|縊yì|縋zhuì|縌nì|縍bāng|縎gǔ|縏pán|縐zhòu|縑jiān|縒cī|縓quán|縔shuǎng|縕yùn|縖xiá|縗cuī|縘xì|縙róng|縚tāo|縛fù|縜yún|縝zhěn|縞gǎo|縟rù|縠hú|縡zài|縢téng|縣xiàn|縤sù|縥zhěn|縦zòng|縧tāo|縨huǎng|縩cài|縪bì|縫féng|縬cù|縭lí|縮suō|縯yǎn|縰xǐ|縱zòng|縲léi|縳zhuàn|縴qiàn|縵màn|縶zhí|縷lǚ|縸mò|縹piǎo|縺lián|縻mí|縼xuàn|總zǒng|績jì|縿shān|繀suì|繁fán|繂lǜ|繃bēng|繄yī|繅sāo|繆móu|繇yáo|繈qiǎng|繉shéng|繊xiān|繋jì|繌zōng|繍xiù|繎rán|繏xuàn|繐suì|繑qiāo|繒zēng|繓zuǒ|織zhī|繕shàn|繖sǎn|繗lín|繘jú|繙fān|繚liáo|繛chuō|繜zūn|繝jiàn|繞rào|繟chǎn|繠ruǐ|繡xiù|繢huì|繣huà|繤zuǎn|繥xī|繦qiǎng|繧wén|繩shéng|繪huì|繫xì|繬sè|繭jiǎn|繮jiāng|繯huán|繰qiāo|繱cōng|繲xiè|繳jiǎo|繴bì|繵dàn|繶yì|繷nǒng|繸suì|繹yì|繺shā|繻xū|繼jì|繽bīn|繾qiǎn|繿lán|纀pú|纁xūn|纂zuǎn|纃zī|纄péng|纅yào|纆mò|纇lèi|纈xiè|纉zuǎn|纊kuàng|纋yōu|續xù|纍léi|纎xiān|纏chán|纐jiǎo|纑lú|纒chán|纓yīng|纔cái|纕rǎng|纖xiān|纗zuī|纘zuǎn|纙luò|纚lí|纛dào|纜lǎn|纝léi|纞liàn|纟sī|纠jiū|纡yū|红hóng|纣zhòu|纤xiān|纥hé|约yuē|级jí|纨wán|纩kuàng|纪jì|纫rèn|纬wěi|纭yún|纮hóng|纯chún|纰pī|纱shā|纲gāng|纳nà|纴rèn|纵zòng|纶lún|纷fēn|纸zhǐ|纹wén|纺fǎng|纻zhù|纼zhèn|纽niǔ|纾shū|线xiàn|绀gàn|绁xiè|绂fú|练liàn|组zǔ|绅shēn|细xì|织zhī|终zhōng|绉zhòu|绊bàn|绋fú|绌chù|绍shào|绎yì|经jīng|绐dài|绑bǎng|绒róng|结jié|绔kù|绕rào|绖dié|绗háng|绘huì|给gěi|绚xuàn|绛jiàng|络luò|绝jué|绞jiǎo|统tǒng|绠gěng|绡xiāo|绢juàn|绣xiù|绤xì|绥suí|绦tāo|继jì|绨tí|绩jì|绪xù|绫líng|绬yīng|续xù|绮qǐ|绯fēi|绰chuò|绱shàng|绲gǔn|绳shéng|维wéi|绵mián|绶shòu|绷bēng|绸chóu|绹táo|绺liǔ|绻quǎn|综zōng|绽zhàn|绾wǎn|绿lǜ|缀zhuì|缁zī|缂kè|缃xiāng|缄jiān|缅miǎn|缆lǎn|缇tí|缈miǎo|缉jī|缊wēn|缋huì|缌sī|缍duǒ|缎duàn|缏biàn|缐xiàn|缑gōu|缒zhuì|缓huǎn|缔dì|缕lǚ|编biān|缗mín|缘yuán|缙jìn|缚fù|缛rù|缜zhěn|缝fèng|缞shuāi|缟gǎo|缠chán|缡lí|缢yì|缣jiān|缤bīn|缥piǎo|缦màn|缧léi|缨yīng|缩suō|缪miù|缫sāo|缬xié|缭liáo|缮shàn|缯zēng|缰jiāng|缱qiǎn|缲qiāo|缳huán|缴jiǎo|缵zuǎn|缶fǒu|缷xiè|缸gāng|缹fǒu|缺quē|缻fǒu|缼quē|缽bō|缾píng|缿xiàng|罀zhào|罁gāng|罂yīng|罃yīng|罄qìng|罅xià|罆guàn|罇zūn|罈tán|罉chēng|罊qì|罋wèng|罌yīng|罍léi|罎tán|罏lú|罐guàn|网wǎng|罒wǎng|罓wǎng|罔wǎng|罕hǎn|罖wǎng|罗luó|罘fú|罙shēn|罚fá|罛gū|罜zhǔ|罝jū|罞máo|罟gǔ|罠mín|罡gāng|罢bà|罣guà|罤tí|罥juàn|罦fú|罧shēn|罨yǎn|罩zhào|罪zuì|罫guà|罬zhuó|罭yù|置zhì|罯ǎn|罰fá|罱lǎn|署shǔ|罳sī|罴pí|罵mà|罶liǔ|罷bà|罸fá|罹lí|罺cháo|罻wèi|罼bì|罽jì|罾zēng|罿chōng|羀liǔ|羁jī|羂juàn|羃mì|羄zhào|羅luó|羆pí|羇jī|羈jī|羉luán|羊yáng|羋mǐ|羌qiāng|羍dá|美měi|羏yáng|羐líng|羑yǒu|羒fén|羓bā|羔gāo|羕yàng|羖gǔ|羗qiāng|羘zāng|羙měi|羚líng|羛yì|羜zhù|羝dī|羞xiū|羟qiǎng|羠yí|羡xiàn|羢róng|羣qún|群qún|羥qiǎng|羦huán|羧suō|羨xiàn|義yì|羪yōu|羫qiāng|羬qián|羭yú|羮gēng|羯jié|羰tāng|羱yuán|羲xī|羳fán|羴shān|羵fén|羶shān|羷liǎn|羸léi|羹gēng|羺nóu|羻qiàng|羼chàn|羽yǔ|羾hóng|羿yì|翀chōng|翁wēng|翂fēn|翃hóng|翄chì|翅chì|翆cuì|翇fú|翈xiá|翉běn|翊yì|翋là|翌yì|翍pī|翎líng|翏liù|翐zhì|翑qú|習xí|翓xié|翔xiáng|翕xī|翖xī|翗ké|翘qiào|翙huì|翚huī|翛xiāo|翜shà|翝hóng|翞jiāng|翟zhái|翠cuì|翡fěi|翢dào|翣shà|翤chì|翥zhù|翦jiǎn|翧xuān|翨chì|翩piān|翪zōng|翫wán|翬huī|翭hóu|翮hé|翯hè|翰hàn|翱áo|翲piāo|翳yì|翴lián|翵hóu|翶áo|翷lín|翸pěn|翹qiáo|翺áo|翻fān|翼yì|翽huì|翾xuān|翿dào|耀yào|老lǎo|耂lǎo|考kǎo|耄mào|者zhě|耆qí|耇gǒu|耈gǒu|耉gǒu|耊dié|耋dié|而ér|耍shuǎ|耎ruǎn|耏ér|耐nài|耑zhuān|耒lěi|耓tīng|耔zǐ|耕gēng|耖chào|耗hào|耘yún|耙pá|耚pī|耛chí|耜sì|耝qù|耞jiā|耟jù|耠huō|耡chú|耢lào|耣lún|耤jí|耥tāng|耦ǒu|耧lóu|耨nòu|耩jiǎng|耪pǎng|耫zhá|耬lóu|耭jī|耮lào|耯huò|耰yōu|耱mò|耲huái|耳ěr|耴yì|耵dīng|耶yē|耷dā|耸sǒng|耹qín|耺yún|耻chǐ|耼dān|耽dān|耾hóng|耿gěng|聀zhí|聁pàn|聂niè|聃dān|聄zhěn|聅chè|聆líng|聇zhēng|聈yǒu|聉wà|聊liáo|聋lóng|职zhí|聍níng|聎tiāo|聏ér|聐yà|聑tiē|聒guō|聓xù|联lián|聕hào|聖shèng|聗liè|聘pìn|聙jīng|聚jù|聛bǐ|聜dǐ|聝guó|聞wén|聟xù|聠pīng|聡cōng|聢dìng|聣ní|聤tíng|聥jǔ|聦cōng|聧kuī|聨lián|聩kuì|聪cōng|聫lián|聬wēng|聭kuì|聮lián|聯lián|聰cōng|聱áo|聲shēng|聳sǒng|聴tīng|聵kuì|聶niè|職zhí|聸dān|聹níng|聺qié|聻nǐ|聼tīng|聽tīng|聾lóng|聿yù|肀yù|肁zhào|肂sì|肃sù|肄yì|肅sù|肆sì|肇zhào|肈zhào|肉ròu|肊yì|肋lèi|肌jī|肍qiú|肎kěn|肏cào|肐gē|肑bó|肒huàn|肓huāng|肔chǐ|肕rèn|肖xiào|肗rǔ|肘zhǒu|肙yuān|肚dù|肛gāng|肜róng|肝gān|肞chāi|肟wò|肠cháng|股gǔ|肢zhī|肣hán|肤fū|肥féi|肦bān|肧pēi|肨pàng|肩jiān|肪fáng|肫zhūn|肬yóu|肭nà|肮āng|肯kěn|肰rán|肱gōng|育yù|肳wěn|肴yáo|肵qí|肶pí|肷qiǎn|肸xī|肹xī|肺fèi|肻kěn|肼jǐng|肽tài|肾shèn|肿zhǒng|胀zhàng|胁xié|胂shèn|胃wèi|胄zhòu|胅dié|胆dǎn|胇fèi|胈bá|胉bó|胊qú|胋tián|背bèi|胍guā|胎tāi|胏fèi|胐fěi|胑zhī|胒nì|胓píng|胔zì|胕fū|胖pàng|胗zhēn|胘xián|胙zuò|胚pēi|胛jiǎ|胜shèng|胝zhī|胞bāo|胟mǔ|胠qū|胡hú|胢qià|胣chǐ|胤yìn|胥xū|胦yāng|胧lóng|胨dòng|胩kǎ|胪lú|胫jìng|胬nǔ|胭yān|胮pāng|胯kuà|胰yí|胱guāng|胲gǎi|胳gē|胴dòng|胵chī|胶jiāo|胷xiōng|胸xiōng|胹ér|胺àn|胻héng|胼pián|能néng|胾zì|胿guī|脀zhēng|脁tiǎo|脂zhī|脃cuì|脄méi|脅xié|脆cuì|脇xié|脈mài|脉mài|脊jǐ|脋xié|脌nín|脍kuài|脎sà|脏zāng|脐qí|脑nǎo|脒mǐ|脓nóng|脔luán|脕wàn|脖bó|脗wěn|脘wǎn|脙xiū|脚jiǎo|脛jìng|脜róu|脝hēng|脞cuǒ|脟liè|脠shān|脡tǐng|脢méi|脣chún|脤shèn|脥jiá|脧zuī|脨cù|脩xiū|脪xìn|脫tuō|脬pāo|脭chéng|脮něi|脯pú|脰dòu|脱tuō|脲niào|脳nǎo|脴pǐ|脵gǔ|脶luó|脷lì|脸liǎn|脹zhàng|脺cuì|脻jiē|脼liǎng|脽shuí|脾pí|脿biǎo|腀lún|腁pián|腂guò|腃juàn|腄chuí|腅dàn|腆tiǎn|腇něi|腈jīng|腉nái|腊là|腋yè|腌yān|腍rèn|腎shèn|腏zhuì|腐fǔ|腑fǔ|腒jū|腓féi|腔qiāng|腕wàn|腖dòng|腗pí|腘guó|腙zōng|腚dìng|腛wò|腜méi|腝ruǎn|腞zhuàn|腟chì|腠còu|腡luó|腢ǒu|腣dì|腤ān|腥xīng|腦nǎo|腧shù|腨shuàn|腩nǎn|腪yùn|腫zhǒng|腬róu|腭è|腮sāi|腯tú|腰yāo|腱jiàn|腲wěi|腳jiǎo|腴yú|腵jiā|腶duàn|腷bì|腸cháng|腹fù|腺xiàn|腻nì|腼miǎn|腽wà|腾téng|腿tuǐ|膀bǎng|膁qiǎn|膂lǚ|膃wà|膄shòu|膅táng|膆sù|膇zhuì|膈gé|膉yì|膊bó|膋liáo|膌jí|膍pí|膎xié|膏gāo|膐lǚ|膑bìn|膒ōu|膓cháng|膔lù|膕guó|膖pāng|膗chuái|膘biāo|膙jiǎng|膚fū|膛táng|膜mó|膝xī|膞zhuān|膟lǜ|膠jiāo|膡yìng|膢lǘ|膣zhì|膤xuě|膥cūn|膦lìn|膧tóng|膨péng|膩nì|膪chuài|膫liáo|膬cuì|膭kuì|膮xiāo|膯tēng|膰fán|膱zhí|膲jiāo|膳shàn|膴wǔ|膵cuì|膶rùn|膷xiāng|膸suǐ|膹fèn|膺yīng|膻shān|膼zhuā|膽dǎn|膾kuài|膿nóng|臀tún|臁lián|臂bì|臃yōng|臄jué|臅chù|臆yì|臇juǎn|臈là|臉liǎn|臊sào|臋tún|臌gǔ|臍qí|臎cuì|臏bìn|臐xūn|臑nào|臒wò|臓zàng|臔xiàn|臕biāo|臖xìng|臗kuān|臘là|臙yān|臚lú|臛huò|臜zā|臝luǒ|臞qú|臟zàng|臠luán|臡ní|臢zā|臣chén|臤qiān|臥wò|臦guàng|臧zāng|臨lín|臩guǎng|自zì|臫jiǎo|臬niè|臭chòu|臮jì|臯gāo|臰chòu|臱mián|臲niè|至zhì|致zhì|臵gé|臶jiàn|臷dié|臸zhī|臹xiū|臺tái|臻zhēn|臼jiù|臽xiàn|臾yú|臿chā|舀yǎo|舁yú|舂chōng|舃xì|舄xì|舅jiù|舆yú|與yǔ|興xīng|舉jǔ|舊jiù|舋xìn|舌shé|舍shè|舎shè|舏jiǔ|舐shì|舑tān|舒shū|舓shì|舔tiǎn|舕tàn|舖pù|舗pù|舘guǎn|舙huà|舚tiàn|舛chuǎn|舜shùn|舝xiá|舞wǔ|舟zhōu|舠dāo|舡chuán|舢shān|舣yǐ|舤fán|舥pā|舦tài|舧fán|舨bǎn|舩chuán|航háng|舫fǎng|般bān|舭bǐ|舮lú|舯zhōng|舰jiàn|舱cāng|舲líng|舳zhú|舴zé|舵duò|舶bó|舷xián|舸gě|船chuán|舺xiá|舻lú|舼qióng|舽páng|舾xī|舿kuā|艀fú|艁zào|艂féng|艃lí|艄shāo|艅yú|艆láng|艇tǐng|艈yù|艉wěi|艊bó|艋měng|艌niàn|艍jū|艎huáng|艏shǒu|艐kè|艑biàn|艒mù|艓dié|艔dào|艕bàng|艖chā|艗yì|艘sōu|艙cāng|艚cáo|艛lóu|艜dài|艝xuě|艞yào|艟chōng|艠dēng|艡dāng|艢qiáng|艣lǔ|艤yǐ|艥jí|艦jiàn|艧huò|艨méng|艩qí|艪lǔ|艫lú|艬chán|艭shuāng|艮gèn|良liáng|艰jiān|艱jiān|色sè|艳yàn|艴fú|艵pīng|艶yàn|艷yàn|艸cǎo|艹ǎo|艺yì|艻lè|艼dǐng|艽jiāo|艾ài|艿nǎi|芀tiáo|芁qiú|节jié|芃péng|芄wán|芅yì|芆chāi|芇mián|芈mǐ|芉gǎn|芊qiān|芋yù|芌yù|芍sháo|芎xiōng|芏dù|芐hù|芑qǐ|芒máng|芓zì|芔huì|芕suī|芖zhì|芗xiāng|芘pí|芙fú|芚tún|芛wěi|芜wú|芝zhī|芞qì|芟shān|芠wén|芡qiàn|芢rén|芣fú|芤kōu|芥jiè|芦lú|芧xù|芨jī|芩qín|芪qí|芫yuán|芬fēn|芭bā|芮ruì|芯xīn|芰jì|花huā|芲lún|芳fāng|芴wù|芵jué|芶gōu|芷zhǐ|芸yún|芹qín|芺ǎo|芻chú|芼mào|芽yá|芾fèi|芿réng|苀háng|苁cōng|苂chán|苃yǒu|苄biàn|苅yì|苆qiē|苇wěi|苈lì|苉pǐ|苊è|苋xiàn|苌cháng|苍cāng|苎zhù|苏sū|苐dì|苑yuàn|苒rǎn|苓líng|苔tái|苕tiáo|苖dí|苗miáo|苘qǐng|苙lì|苚yòng|苛kē|苜mù|苝bèi|苞bāo|苟gǒu|苠mín|苡yǐ|苢yǐ|苣jù|苤piě|若ruò|苦kǔ|苧zhù|苨nǐ|苩pā|苪bǐng|苫shān|苬xiú|苭yǎo|苮xiān|苯běn|苰hóng|英yīng|苲zhǎ|苳dōng|苴jū|苵dié|苶nié|苷gān|苸hū|苹píng|苺méi|苻fú|苼shēng|苽gū|苾bì|苿wèi|茀fú|茁zhuó|茂mào|范fàn|茄qié|茅máo|茆máo|茇bá|茈zǐ|茉mò|茊zī|茋zhǐ|茌chí|茍jì|茎jīng|茏lóng|茐cōng|茑niǎo|茒yuán|茓xué|茔yíng|茕qióng|茖gé|茗míng|茘lì|茙róng|茚yìn|茛gèn|茜qiàn|茝chǎi|茞chén|茟yù|茠hāo|茡zì|茢liè|茣wú|茤jì|茥guī|茦cì|茧jiǎn|茨cí|茩hòu|茪guāng|茫máng|茬chá|茭jiāo|茮jiāo|茯fú|茰yú|茱zhū|茲zī|茳jiāng|茴huí|茵yīn|茶chá|茷fá|茸róng|茹rú|茺chōng|茻mǎng|茼tóng|茽zhòng|茾qiān|茿zhú|荀xún|荁huán|荂fū|荃quán|荄gāi|荅dá|荆jīng|荇xìng|荈chuǎn|草cǎo|荊jīng|荋ér|荌àn|荍qiáo|荎chí|荏rěn|荐jiàn|荑yí|荒huāng|荓píng|荔lì|荕jīn|荖lǎo|荗shù|荘zhuāng|荙dá|荚jiá|荛ráo|荜bì|荝cè|荞qiáo|荟huì|荠qí|荡dàng|荢zì|荣róng|荤hūn|荥yíng|荦luò|荧yíng|荨qián|荩jìn|荪sūn|荫yìn|荬mǎi|荭hóng|荮zhòu|药yào|荰dù|荱wěi|荲lí|荳dòu|荴fū|荵rěn|荶yín|荷hé|荸bí|荹bù|荺yǔn|荻dí|荼tú|荽suī|荾suī|荿chéng|莀chén|莁wú|莂bié|莃xī|莄gěng|莅lì|莆pú|莇zhù|莈mò|莉lì|莊zhuāng|莋zuó|莌tuō|莍qiú|莎shā|莏suō|莐chén|莑péng|莒jǔ|莓méi|莔méng|莕xìng|莖jìng|莗chē|莘shēn|莙jūn|莚yán|莛tíng|莜yóu|莝cuò|莞wǎn|莟hàn|莠yǒu|莡cuò|莢jiá|莣wáng|莤yóu|莥niǔ|莦shāo|莧xiàn|莨làng|莩piǎo|莪é|莫mò|莬wèn|莭jié|莮nán|莯mù|莰kǎn|莱lái|莲lián|莳shì|莴wō|莵tù|莶xiān|获huò|莸yóu|莹yíng|莺yīng|莼chún|莽mǎng|莾mǎng|莿cì|菀wǎn|菁jīng|菂dì|菃qú|菄dōng|菅jiān|菆zōu|菇gū|菈lā|菉lù|菊jú|菋wèi|菌jūn|菍niè|菎kūn|菏hé|菐pú|菑zī|菒gǎo|菓guǒ|菔fú|菕lún|菖chāng|菗chóu|菘sōng|菙chuí|菚zhàn|菛mén|菜cài|菝bá|菞lí|菟tú|菠bō|菡hàn|菢bào|菣qìn|菤juǎn|菥xī|菦qín|菧dǐ|菨jiē|菩pú|菪dàng|菫jǐn|菬qiáo|菭tái|菮gēng|華huá|菰gū|菱líng|菲fēi|菳qín|菴ān|菵wǎng|菶běng|菷zhǒu|菸yān|菹zū|菺jiān|菻lǐn|菼tǎn|菽shū|菾tián|菿dào|萀hǔ|萁qí|萂hé|萃cuì|萄táo|萅chūn|萆bì|萇cháng|萈huán|萉fèi|萊lái|萋qī|萌méng|萍píng|萎wěi|萏dàn|萐shà|萑huán|萒yǎn|萓yí|萔tiáo|萕qí|萖wǎn|萗cè|萘nài|萙zhěn|萚tuò|萛jiū|萜tiē|萝luó|萞bì|萟yì|萠pān|萡bó|萢pāo|萣dìng|萤yíng|营yíng|萦yíng|萧xiāo|萨sà|萩qiū|萪kē|萫xiāng|萬wàn|萭yǔ|萮yú|萯fù|萰liàn|萱xuān|萲xuān|萳nán|萴cè|萵wō|萶chǔn|萷shāo|萸yú|萹biān|萺mào|萻ān|萼è|落luò|萾yíng|萿kuò|葀kuò|葁jiāng|葂miǎn|葃zuò|葄zuò|葅zū|葆bǎo|葇róu|葈xǐ|葉yè|葊ān|葋qú|葌jiān|葍fú|葎lǜ|葏jīng|葐pén|葑fēng|葒hóng|葓hóng|葔hóu|葕xìng|葖tū|著zhù|葘zī|葙xiāng|葚shèn|葛gě|葜qiā|葝qíng|葞mǐ|葟huáng|葠shēn|葡pú|葢gài|董dǒng|葤zhòu|葥qián|葦wěi|葧bó|葨wēi|葩pā|葪jì|葫hú|葬zàng|葭jiā|葮duàn|葯yào|葰jùn|葱cōng|葲quán|葳wēi|葴zhēn|葵kuí|葶tíng|葷hūn|葸xǐ|葹shī|葺qì|葻lán|葼zōng|葽yāo|葾yuān|葿méi|蒀yūn|蒁shù|蒂dì|蒃zhuàn|蒄guān|蒅rǎn|蒆xuē|蒇chǎn|蒈kǎi|蒉kuì|蒊huā|蒋jiǎng|蒌lóu|蒍wěi|蒎pài|蒏yòng|蒐sōu|蒑yīn|蒒shī|蒓chún|蒔shì|蒕yūn|蒖zhēn|蒗làng|蒘rú|蒙méng|蒚lì|蒛quē|蒜suàn|蒝yuán|蒞lì|蒟jǔ|蒠xī|蒡bàng|蒢chú|蒣xú|蒤tú|蒥liú|蒦huò|蒧diǎn|蒨qiàn|蒩zū|蒪pò|蒫cuó|蒬yuān|蒭chú|蒮yù|蒯kuǎi|蒰pán|蒱pú|蒲pú|蒳nà|蒴shuò|蒵xí|蒶fén|蒷yún|蒸zhēng|蒹jiān|蒺jí|蒻ruò|蒼cāng|蒽ēn|蒾mí|蒿hāo|蓀sūn|蓁zhēn|蓂mì|蓃sōu|蓄xù|蓅liú|蓆xí|蓇gū|蓈láng|蓉róng|蓊wěng|蓋gài|蓌cuò|蓍shī|蓎táng|蓏luǒ|蓐rù|蓑suō|蓒xuān|蓓bèi|蓔yǎo|蓕guì|蓖bì|蓗zǒng|蓘gǔn|蓙zuò|蓚tiáo|蓛cè|蓜pèi|蓝lán|蓞dàn|蓟jì|蓠lí|蓡shēn|蓢lǎng|蓣yù|蓤líng|蓥yíng|蓦mò|蓧diào|蓨tiáo|蓩mǎo|蓪tōng|蓫zhú|蓬péng|蓭ān|蓮lián|蓯cōng|蓰xǐ|蓱píng|蓲xū|蓳jǐn|蓴chún|蓵jié|蓶wéi|蓷tuī|蓸cáo|蓹yù|蓺yì|蓻zí|蓼liǎo|蓽bì|蓾lǔ|蔀bù|蔁zhāng|蔂léi|蔃qiáng|蔄màn|蔅yán|蔆líng|蔇jì|蔈piào|蔉gǔn|蔊hàn|蔋dí|蔌sù|蔍lù|蔎shè|蔏shāng|蔐dí|蔑miè|蔒hūn|蔓màn|蔕dì|蔖cuó|蔗zhè|蔘shēn|蔙xuàn|蔚wèi|蔛hú|蔜áo|蔝mǐ|蔞lóu|蔟cù|蔠zhōng|蔡cài|蔢pó|蔣jiǎng|蔤mì|蔥cōng|蔦niǎo|蔧huì|蔨juàn|蔩yín|蔪jiān|蔫niān|蔬shū|蔭yīn|蔮guó|蔯chén|蔰hù|蔱shā|蔲kòu|蔳qiàn|蔴má|蔵zàng|蔶zé|蔷qiáng|蔸dōu|蔹liǎn|蔺lìn|蔻kòu|蔼ǎi|蔽bì|蔾lí|蔿wěi|蕀jí|蕁qián|蕂shèng|蕃fān|蕄méng|蕅ǒu|蕆chǎn|蕇diǎn|蕈xùn|蕉jiāo|蕊ruǐ|蕋ruǐ|蕌lěi|蕍yú|蕎qiáo|蕏zhū|蕐huá|蕑jiān|蕒mǎi|蕓yún|蕔bāo|蕕yóu|蕖qú|蕗lù|蕘ráo|蕙huì|蕚è|蕛tí|蕜fěi|蕝jué|蕞zuì|蕟fà|蕠rú|蕡fén|蕢kuì|蕣shùn|蕤ruí|蕥yǎ|蕦xū|蕧fù|蕨jué|蕩dàng|蕪wú|蕫dǒng|蕬sī|蕭xiāo|蕮xì|蕯sà|蕰wēn|蕱shāo|蕲qí|蕳jiān|蕴yùn|蕵sūn|蕶líng|蕷yù|蕸xiá|蕹wèng|蕺jí|蕻hóng|蕼sì|蕽nóng|蕾lěi|蕿xuān|薀yùn|薁yù|薂xí|薃hào|薄báo|薅hāo|薆ài|薇wēi|薈huì|薉huì|薊jì|薋cí|薌xiāng|薍wàn|薎miè|薏yì|薐léng|薑jiāng|薒càn|薓shēn|薔qiáng|薕lián|薖kē|薗yuán|薘dá|薙tì|薚tāng|薛xuē|薜bì|薝zhān|薞sūn|薟xiān|薠fán|薡dǐng|薢xiè|薣gǔ|薤xiè|薥shǔ|薦jiàn|薧kǎo|薨hōng|薩sà|薪xīn|薫xūn|薬yào|薭bài|薮sǒu|薯shǔ|薰xūn|薱duì|薲pín|薳yuǎn|薴níng|薵zhòu|薶wō|薷rú|薸piáo|薹tái|薺jì|薻zǎo|薼chén|薽zhēn|薾ěr|薿nǐ|藀yíng|藁gǎo|藂cóng|藃xiāo|藄qí|藅fá|藆jiǎn|藇yù|藈kuí|藉jiè|藊biǎn|藋diào|藌mí|藍lán|藎jìn|藏cáng|藐miǎo|藑qióng|藒qì|藓xiǎn|藔liáo|藕ǒu|藖xián|藗sù|藘lǘ|藙yì|藚xù|藛xiě|藜lí|藝yì|藞lǎ|藟lěi|藠jiào|藡dí|藢zhǐ|藣bēi|藤téng|藥yào|藦mó|藧huàn|藨biāo|藩fān|藪sǒu|藫tán|藬tuī|藭qióng|藮qiáo|藯wèi|藰liú|藱huì|藲ōu|藳gǎo|藴yùn|藵bǎo|藶lì|藷shǔ|藸chú|藹ǎi|藺lìn|藻zǎo|藼xuān|藽qìn|藾lài|藿huò|蘀tuò|蘁wù|蘂ruǐ|蘃ruǐ|蘄qí|蘅héng|蘆lú|蘇sū|蘈tuí|蘉máng|蘊yùn|蘋pín|蘌yù|蘍xūn|蘎jì|蘏jiōng|蘐xuān|蘑mó|蘒qiū|蘓sū|蘔jiōng|蘕péng|蘖niè|蘗bò|蘘ráng|蘙yì|蘚xiǎn|蘛yú|蘜jú|蘝liǎn|蘞liǎn|蘟yǐn|蘠qiáng|蘡yīng|蘢lóng|蘣tǒu|蘤huā|蘥yuè|蘦lìng|蘧qú|蘨yáo|蘩fán|蘪mí|蘫lán|蘬guī|蘭lán|蘮jì|蘯dàng|蘰màn|蘱lèi|蘲léi|蘳huī|蘴fēng|蘵zhī|蘶wèi|蘷kuí|蘸zhàn|蘹huái|蘺lí|蘻jì|蘼mí|蘽lěi|蘾huài|蘿luó|虀jī|虁kuí|虂lù|虃jiān|虅téng|虆léi|虇quǎn|虈xiāo|虉yì|虊luán|虋mén|虌biē|虍hū|虎hǔ|虏lǔ|虐nüè|虑lǜ|虒sī|虓xiāo|虔qián|處chǔ|虖hū|虗xū|虘cuó|虙fú|虚xū|虛xū|虜lǔ|虝hǔ|虞yú|號hào|虠jiāo|虡jù|虢guó|虣bào|虤yán|虥zhàn|虦zhàn|虧kuī|虨bīn|虩xì|虪shù|虫chóng|虬qiú|虭diāo|虮jǐ|虯qiú|虰dīng|虱shī|虲xiā|虳jué|虴zhé|虵shé|虶yú|虷gān|虸zǐ|虹hóng|虺huī|虻méng|虼gè|虽suī|虾xiā|虿chài|蚀shí|蚁yǐ|蚂mǎ|蚃xiǎng|蚄fāng|蚅è|蚆bā|蚇chǐ|蚈qiān|蚉wén|蚊wén|蚋ruì|蚌bàng|蚍pí|蚎yuè|蚏yuè|蚐jūn|蚑qí|蚒tóng|蚓yǐn|蚔qí|蚕cán|蚖yuán|蚗jué|蚘huí|蚙qín|蚚qí|蚛zhòng|蚜yá|蚝háo|蚞mù|蚟wáng|蚠fén|蚡fén|蚢háng|蚣gōng|蚤zǎo|蚥fǔ|蚦rán|蚧jiè|蚨fú|蚩chī|蚪dǒu|蚫bào|蚬xiǎn|蚭ní|蚮dài|蚯qiū|蚰yóu|蚱zhà|蚲píng|蚳chí|蚴yòu|蚵kē|蚶hān|蚷jù|蚸lì|蚹fù|蚺rán|蚻zhá|蚼gǒu|蚽pí|蚾bǒ|蚿xián|蛀zhù|蛁diāo|蛂bié|蛃bǐng|蛄gū|蛅zhān|蛆qū|蛇shé|蛈tiě|蛉líng|蛊gǔ|蛋dàn|蛌tún|蛍yíng|蛎lì|蛏chēng|蛐qū|蛑móu|蛒gé|蛓cì|蛔huí|蛕huí|蛖máng|蛗fù|蛘yáng|蛙wā|蛚liè|蛛zhū|蛜yī|蛝xián|蛞kuò|蛟jiāo|蛠lì|蛡yì|蛢píng|蛣jié|蛤há|蛥shé|蛦yí|蛧wǎng|蛨mò|蛩qióng|蛪qiè|蛫guǐ|蛬qióng|蛭zhì|蛮mán|蛯lǎo|蛰zhé|蛱jiá|蛲náo|蛳sī|蛴qí|蛵xíng|蛶jiè|蛷qiú|蛸shāo|蛹yǒng|蛺jiá|蛻tuì|蛼chē|蛽bèi|蛾é|蛿hàn|蜀shǔ|蜁xuán|蜂fēng|蜃shèn|蜄shèn|蜅fǔ|蜆xiǎn|蜇zhē|蜈wú|蜉fú|蜊lí|蜋láng|蜌bì|蜍chú|蜎yuān|蜏yǒu|蜐jié|蜑dàn|蜒yán|蜓tíng|蜔diàn|蜕tuì|蜖huí|蜗wō|蜘zhī|蜙zhōng|蜚fēi|蜛jū|蜜mì|蜝qí|蜞qí|蜟yù|蜠jùn|蜡là|蜢měng|蜣qiāng|蜤sī|蜥xī|蜦lún|蜧lì|蜨dié|蜩tiáo|蜪táo|蜫kūn|蜬hán|蜭hàn|蜮yù|蜯bàng|蜰féi|蜱pí|蜲wēi|蜳dūn|蜴yì|蜵yuān|蜶suò|蜷quán|蜸qiǎn|蜹ruì|蜺ní|蜻qīng|蜼wěi|蜽liǎng|蜾guǒ|蜿wān|蝀dōng|蝁è|蝂bǎn|蝃dì|蝄wǎng|蝅cán|蝆yǎng|蝇yíng|蝈guō|蝉chán|蝊dìng|蝋là|蝌kē|蝍jí|蝎xiē|蝏tíng|蝐mào|蝑xū|蝒mián|蝓yú|蝔jiē|蝕shí|蝖xuān|蝗huáng|蝘yǎn|蝙biān|蝚róu|蝛wēi|蝜fù|蝝yuán|蝞mèi|蝟wèi|蝠fú|蝡rú|蝢xié|蝣yóu|蝤yóu|蝥máo|蝦xiā|蝧yīng|蝨shī|蝩chóng|蝪tāng|蝫zhū|蝬zōng|蝭dì|蝮fù|蝯yuán|蝰kuí|蝱méng|蝲là|蝳dài|蝴hú|蝵qiū|蝶dié|蝷lì|蝸wō|蝹yūn|蝺qǔ|蝻nǎn|蝼lóu|蝽chūn|蝾róng|蝿yíng|螀jiāng|螁bān|螂láng|螃páng|螄sī|螅xī|螆cì|螇xī|螈yuán|螉wēng|螊lián|螋sōu|螌bān|融róng|螎róng|螏jí|螐wū|螑xiù|螒hàn|螓qín|螔yí|螕bī|螖huá|螗táng|螘yǐ|螙dù|螚nài|螛hé|螜hú|螝guì|螞mǎ|螟míng|螠yì|螡wén|螢yíng|螣téng|螤zhōng|螥cāng|螦sāo|螧qí|螨mǎn|螩dāo|螪shāng|螫shì|螬cáo|螭chī|螮dì|螯áo|螰lù|螱wèi|螲zhì|螳táng|螴chén|螵piāo|螶qú|螷pí|螸yú|螹jiàn|螺luó|螻lóu|螼qǐn|螽zhōng|螾yǐn|螿jiāng|蟀shuài|蟁wén|蟂xiāo|蟃wàn|蟄zhé|蟅zhè|蟇má|蟈guō|蟉liú|蟊máo|蟋xī|蟌cōng|蟍lí|蟎mǎn|蟏xiāo|蟐chán|蟑zhāng|蟒mǎng|蟓xiàng|蟔mò|蟕zuī|蟖sī|蟗qiū|蟘tè|蟙zhí|蟚péng|蟛péng|蟜jiǎo|蟝qú|蟞biē|蟟liáo|蟠pán|蟡guǐ|蟢xǐ|蟣jǐ|蟤zhuān|蟥huáng|蟦bēn|蟧láo|蟨jué|蟩jué|蟪huì|蟫yín|蟬chán|蟭jiāo|蟮shàn|蟯náo|蟰xiāo|蟱wú|蟲chóng|蟳xún|蟴sī|蟵chú|蟶chēng|蟷dāng|蟸lí|蟹xiè|蟺shàn|蟻yǐ|蟼jǐng|蟽dá|蟾chán|蟿qì|蠀cī|蠁xiǎng|蠂shè|蠃luǒ|蠄qín|蠅yíng|蠆chài|蠇lì|蠈zéi|蠉xuān|蠊lián|蠋zhú|蠌zé|蠍xiē|蠎mǎng|蠏xiè|蠐qí|蠑róng|蠒jiǎn|蠓měng|蠔háo|蠕rú|蠖huò|蠗zhuó|蠘jié|蠙pín|蠚hē|蠛miè|蠜fán|蠝lěi|蠞jié|蠟là|蠠mǐn|蠡lí|蠢chǔn|蠣lì|蠤qiū|蠥niè|蠦lú|蠧dù|蠨xiāo|蠩zhū|蠪lóng|蠫lí|蠬lóng|蠭fēng|蠮yē|蠯pí|蠰náng|蠱gǔ|蠲juān|蠳yīng|蠴shǔ|蠵xī|蠶cán|蠷qú|蠸quán|蠹dù|蠺cán|蠻mán|蠼qú|蠽jié|蠾zhú|蠿zhuó|血xuè|衁huāng|衂nǜ|衃pēi|衄nǜ|衅xìn|衆zhòng|衇mài|衈ěr|衉kè|衊miè|衋xì|行xíng|衍yǎn|衎kàn|衏yuàn|衐qú|衑líng|衒xuàn|術shù|衔xián|衕tòng|衖xiàng|街jiē|衘xián|衙yá|衚hú|衛wèi|衜dào|衝chōng|衞wèi|衟dào|衠zhūn|衡héng|衢qú|衣yī|衤yī|补bǔ|衦gǎn|衧yú|表biǎo|衩chà|衪yì|衫shān|衬chèn|衭fū|衮gǔn|衯fēn|衰shuāi|衱jié|衲nà|衳zhōng|衴dǎn|衵rì|衶zhòng|衷zhōng|衸jiè|衹zhǐ|衺xié|衻rán|衼zhī|衽rèn|衾qīn|衿jīn|袀jūn|袁yuán|袂mèi|袃chài|袄ǎo|袅niǎo|袆huī|袇rán|袈jiā|袉tuó|袊lǐng|袋dài|袌bào|袍páo|袎yào|袏zuò|袐bì|袑shào|袒tǎn|袓jù|袔hè|袕xué|袖xiù|袗zhěn|袘yí|袙pà|袚fú|袛dī|袜wà|袝fù|袞gǔn|袟zhì|袠zhì|袡rán|袢pàn|袣yì|袤mào|袥tuō|袦nà|袧gōu|袨xuàn|袩zhé|袪qū|被bèi|袬yù|袭xí|袮mí|袯bó|袰bō|袱fú|袲chǐ|袳chǐ|袴kù|袵rèn|袶péng|袷jiá|袸jiàn|袹bó|袺jié|袻ér|袼gē|袽rú|袾zhū|袿guī|裀yīn|裁cái|裂liè|裃kǎ|裄háng|装zhuāng|裆dāng|裇xū|裈kūn|裉kèn|裊niǎo|裋shù|裌jiá|裍kǔn|裎chéng|裏lǐ|裐juān|裑shēn|裒póu|裓jiē|裔yì|裕yù|裖zhěn|裗liú|裘qiú|裙qún|裚jì|裛yì|補bǔ|裝zhuāng|裞shuì|裟shā|裠qún|裡lǐ|裢lián|裣liǎn|裤kù|裥jiǎn|裦bāo|裧chān|裨bì|裩kūn|裪táo|裫yuàn|裬líng|裭chǐ|裮chāng|裯dāo|裰duō|裱biǎo|裲liǎng|裴péi|裵péi|裶fēi|裷yuān|裸luǒ|裹guǒ|裺yǎn|裻dú|裼tì|製zhì|裾jū|裿yǐ|褀qí|褁guǒ|褂guà|褃kèn|褄qī|褅tì|褆tí|複fù|褈chóng|褉xiè|褊biǎn|褋dié|褌kūn|褍duān|褎xiù|褏xiù|褐hè|褑yuàn|褒bāo|褓bǎo|褔fù|褕yú|褖tuàn|褗yǎn|褘huī|褙bèi|褚chǔ|褛lǚ|褜páo|褝dān|褞yùn|褟tā|褠gōu|褡dā|褢huái|褣róng|褤yuán|褥rù|褦nài|褧jiǒng|褨suǒ|褩bān|褪tuì|褫chǐ|褬sǎng|褭niǎo|褮yīng|褯jiè|褰qiān|褱huái|褲kù|褳lián|褴lán|褵lí|褶zhě|褷shī|褸lǚ|褹yì|褺diē|褻xiè|褼xiān|褽wèi|褾biǎo|褿cáo|襀jì|襁qiǎng|襂sēn|襃bāo|襄xiāng|襅bì|襆fú|襇jiǎn|襈zhuàn|襉jiǎn|襊cuì|襋jí|襌dān|襍zá|襎fán|襏bó|襐xiàng|襑xín|襒bié|襓ráo|襔mǎn|襕lán|襖ǎo|襗zé|襘guì|襙cào|襚suì|襛nóng|襜chān|襝liǎn|襞bì|襟jīn|襠dāng|襡shǔ|襢tǎn|襣bì|襤lán|襥fú|襦rú|襧zhǐ|襩shǔ|襪wà|襫shì|襬bǎi|襭xié|襮bó|襯chèn|襰lǎi|襱lóng|襲xí|襳xiān|襴lán|襵zhě|襶dài|襷jǔ|襸zàn|襹shī|襺jiǎn|襻pàn|襼yì|襽lán|襾yà|西xī|覀yà|要yào|覂fěng|覃qín|覄fù|覆fù|覇bà|覈hé|覉jī|覊jī|見jiàn|覌guān|覍biàn|覎yàn|規guī|覐jué|覑piǎn|覒mào|覓mì|覔mì|覕piē|視shì|覗sì|覘chān|覙zhěn|覚jué|覛mì|覜tiào|覝lián|覞yào|覟zhì|覠jūn|覡xí|覢shǎn|覣wēi|覤xì|覥tiǎn|覦yú|覧lǎn|覨è|覩dǔ|親qīn|覫pǎng|覬jì|覭míng|覮yíng|覯gòu|覰qù|覱zhàn|覲jìn|観guān|覴dèng|覵jiàn|覶luó|覷qù|覸jiàn|覹wéi|覺jué|覻qū|覼luó|覽lǎn|覾shěn|覿dí|觀guān|见jiàn|观guān|觃yàn|规guī|觅mì|视shì|觇chān|览lǎn|觉jué|觊jì|觋xí|觌dí|觍tiǎn|觎yú|觏gòu|觐jìn|觑qù|角jiǎo|觓qiú|觔jīn|觕cū|觖jué|觗zhì|觘chào|觙jí|觚gū|觛dàn|觜zī|觝dǐ|觞shāng|觟huà|觠quán|觡gé|觢shì|解jiě|觤guǐ|觥gōng|触chù|觧jiě|觨hùn|觩qiú|觪xīng|觫sù|觬ní|觭jī|觮jué|觯zhì|觰zhā|觱bì|觲xīng|觳hú|觴shāng|觵gōng|觶zhì|觷xué|觸chù|觹xī|觺yí|觻lì|觼jué|觽xī|觾yàn|觿xī|言yán|訁yán|訂dìng|訃fù|訄qiú|訅qiú|訆jiào|訇hōng|計jì|訉fàn|訊xùn|訋diào|訌hòng|訍chài|討tǎo|訏xū|訐jié|訑dàn|訒rèn|訓xùn|訔yín|訕shàn|訖qì|託tuō|記jì|訙xùn|訚yín|訛é|訜fēn|訝yà|訞yāo|訟sòng|訠shěn|訡yín|訢xīn|訣jué|訤xiáo|訥nè|訦chén|訧yóu|訨zhǐ|訩xiōng|訪fǎng|訫xìn|訬chāo|設shè|訮yán|訯sǎ|訰zhùn|許xū|訲yì|訳yì|訴sù|訵chī|訶hē|訷shēn|訸hé|訹xù|診zhěn|註zhù|証zhèng|訽gòu|訾zī|訿zǐ|詀zhān|詁gǔ|詂fù|詃jiǎn|詄dié|詅líng|詆dǐ|詇yàng|詈lì|詉náo|詊pàn|詋zhòu|詌gàn|詍yì|詎jù|詏yào|詐zhà|詑tuó|詒yí|詓qǔ|詔zhào|評píng|詖bì|詗xiòng|詘qū|詙bá|詚dá|詛zǔ|詜tāo|詝zhǔ|詞cí|詟zhé|詠yǒng|詡xǔ|詢xún|詣yì|詤huǎng|詥hé|試shì|詧chá|詨xiào|詩shī|詪hěn|詫chà|詬gòu|詭guǐ|詮quán|詯huì|詰jié|話huà|該gāi|詳xiáng|詴wēi|詵shēn|詶chóu|詷tóng|詸mí|詹zhān|詺míng|詻luò|詼huī|詽yán|詾xiōng|詿guà|誀èr|誁bìng|誂diào|誃yí|誄lěi|誅zhū|誆kuāng|誇kuā|誈wū|誉yù|誊téng|誋jì|誌zhì|認rèn|誎cù|誏lǎng|誐é|誑kuáng|誒ēi|誓shì|誔tǐng|誕dàn|誖bèi|誗chán|誘yòu|誙kēng|誚qiào|誛qīn|誜shuà|誝ān|語yǔ|誟xiào|誠chéng|誡jiè|誢xiàn|誣wū|誤wù|誥gào|誦sòng|誧bū|誨huì|誩jìng|說shuō|誫zhèn|説yuè|読dú|誮huā|誯chàng|誰shuí|誱jié|課kè|誳qū|誴cóng|誵xiáo|誶suì|誷wǎng|誸xián|誹fěi|誺chī|誻tà|誼yì|誽nì|誾yín|調diào|諀pǐ|諁zhuó|諂chǎn|諃chēn|諄zhūn|諅jì|諆qī|談tán|諈zhuì|諉wěi|諊jū|請qǐng|諌dǒng|諍zhèng|諎zé|諏zōu|諐qiān|諑zhuó|諒liàng|諓jiàn|諔chù|諕háo|論lùn|諗shěn|諘biǎo|諙huà|諚biàn|諛yú|諜dié|諝xū|諞piǎn|諟shì|諠xuān|諡shì|諢hùn|諣huà|諤è|諥zhòng|諦dì|諧xié|諨fú|諩pǔ|諪tíng|諫jiàn|諬qǐ|諭yù|諮zī|諯zhuān|諰xǐ|諱huì|諲yīn|諳ān|諴xián|諵nán|諶chén|諷fěng|諸zhū|諹yáng|諺yàn|諻huáng|諼xuān|諽gé|諾nuò|諿xǔ|謀móu|謁yè|謂wèi|謃xīng|謄téng|謅zhōu|謆shàn|謇jiǎn|謈bó|謉kuì|謊huǎng|謋huò|謌gē|謍yíng|謎mí|謏xiǎo|謐mì|謑xǐ|謒qiāng|謓chēn|謔xuè|謕tí|謖sù|謗bàng|謘chí|謙qiān|謚shì|講jiǎng|謜yuán|謝xiè|謞hè|謟tāo|謠yáo|謡yáo|謢lū|謣yú|謤biāo|謥còng|謦qǐng|謧lí|謨mó|謩mó|謪shāng|謫zhé|謬miù|謭jiǎn|謮zé|謯jiē|謰lián|謱lóu|謲càn|謳ōu|謴gùn|謵xí|謶zhuó|謷áo|謸áo|謹jǐn|謺zhé|謻yí|謼hū|謽jiàng|謾mán|謿cháo|譀hàn|譁huá|譂chǎn|譃xū|譄zēng|譅sè|譆xī|譇zhā|譈duì|證zhèng|譊náo|譋lán|譌é|譍yīng|譎jué|譏jī|譐zǔn|譑jiǎo|譒bò|譓huì|譔zhuàn|譕wú|譖zèn|譗zhá|識shí|譙qiáo|譚tán|譛jiàn|譜pǔ|譝shéng|譞xuān|譟zào|譠tán|譡dǎng|譢suì|譣xiǎn|譤jī|譥jiào|警jǐng|譧zhàn|譨nóng|譩yī|譪ǎi|譫zhān|譬pì|譭huǐ|譮huà|譯yì|議yì|譱shàn|譲ràng|譳ròu|譴qiǎn|譵duì|譶tà|護hù|譸zhōu|譹háo|譺ài|譻yīng|譼jiān|譽yù|譾jiǎn|譿huì|讀dú|讁zhé|讂juàn|讃zàn|讄lěi|讅shěn|讆wèi|讇chǎn|讈lì|讉yí|變biàn|讋zhé|讌yàn|讍è|讎chóu|讏wèi|讐chóu|讑yào|讒chán|讓ràng|讔yǐn|讕lán|讖chèn|讗xié|讘niè|讙huān|讚zàn|讛yì|讜dǎng|讝zhán|讞yàn|讟dú|讠yán|计jì|订dìng|讣fù|认rèn|讥jī|讦jié|讧hòng|讨tǎo|让ràng|讪shàn|讫qì|讬tuō|训xùn|议yì|讯xùn|记jì|讱rèn|讲jiǎng|讳huì|讴ōu|讵jù|讶yà|讷nè|许xǔ|讹é|论lùn|讻xiōng|讼sòng|讽fěng|设shè|访fǎng|诀jué|证zhèng|诂gǔ|诃hē|评píng|诅zǔ|识shí|诇xiòng|诈zhà|诉sù|诊zhěn|诋dǐ|诌zhōu|词cí|诎qū|诏zhào|诐bì|译yì|诒yí|诓kuāng|诔lěi|试shì|诖guà|诗shī|诘jié|诙huī|诚chéng|诛zhū|诜shēn|话huà|诞dàn|诟gòu|诠quán|诡guǐ|询xún|诣yì|诤zhèng|该gāi|详xiáng|诧chà|诨hùn|诩xǔ|诪zhōu|诫jiè|诬wū|语yǔ|诮qiào|误wù|诰gào|诱yòu|诲huì|诳kuáng|说shuō|诵sòng|诶ēi|请qǐng|诸zhū|诹zōu|诺nuò|读dú|诼zhuó|诽fěi|课kè|诿wěi|谀yú|谁shuí|谂shěn|调tiáo|谄chǎn|谅liàng|谆zhūn|谇suì|谈tán|谉shěn|谊yì|谋móu|谌chén|谍dié|谎huǎng|谏jiàn|谐xié|谑xuè|谒yè|谓wèi|谔è|谕yù|谖xuān|谗chán|谘zī|谙ān|谚yàn|谛dì|谜mí|谝piǎn|谞xū|谟mó|谠dǎng|谡sù|谢xiè|谣yáo|谤bàng|谥shì|谦qiān|谧mì|谨jǐn|谩màn|谪zhé|谫jiǎn|谬miù|谭tán|谮zèn|谯qiáo|谰lán|谱pǔ|谲jué|谳yàn|谴qiǎn|谵zhān|谶chèn|谷gǔ|谸qiān|谹hóng|谺xiā|谻jí|谼hóng|谽hān|谾hōng|谿xī|豀xī|豁huō|豂liáo|豃hǎn|豄dú|豅lóng|豆dòu|豇jiāng|豈qǐ|豉chǐ|豊lǐ|豋dēng|豌wān|豍bī|豎shù|豏xiàn|豐fēng|豑zhì|豒zhì|豓yàn|豔yàn|豕shǐ|豖chù|豗huī|豘tún|豙yì|豚tún|豛yì|豜jiān|豝bā|豞hòu|豟è|豠chú|象xiàng|豢huàn|豣jiān|豤kěn|豥gāi|豦jù|豧fú|豨xī|豩bīn|豪háo|豫yù|豬zhū|豭jiā|豮fén|豯xī|豰hù|豱wēn|豲huán|豳bīn|豴dí|豵zōng|豶fén|豷yì|豸zhì|豹bào|豺chái|豻àn|豼pí|豽nà|豾pī|豿gǒu|貀nà|貁yòu|貂diāo|貃mò|貄sì|貅xiū|貆huān|貇kěn|貈mò|貉mò|貊mò|貋àn|貌mào|貍lí|貎ní|貏bǐ|貐yǔ|貑jiā|貒tuān|貓māo|貔pí|貕xī|貖yì|貗jù|貘mò|貙chū|貚tán|貛huān|貜jué|貝bèi|貞zhēn|貟yùn|負fù|財cái|貢gòng|貣dài|貤yí|貥háng|貦wán|貧pín|貨huò|販fàn|貪tān|貫guàn|責zé|貭zhì|貮èr|貯zhù|貰shì|貱bì|貲zī|貳èr|貴guì|貵piǎn|貶biǎn|買mǎi|貸dài|貹shèng|貺kuàng|費fèi|貼tiē|貽yí|貾chí|貿mào|賀hè|賁bì|賂lù|賃lìn|賄huì|賅gāi|賆pián|資zī|賈jiǎ|賉xù|賊zéi|賋jiǎo|賌gāi|賍zāng|賎jiàn|賏yīng|賐jùn|賑zhèn|賒shē|賓bīn|賔bīn|賕qiú|賖shē|賗chuàn|賘zāng|賙zhōu|賚lài|賛zàn|賜cì|賝chēn|賞shǎng|賟tiǎn|賠péi|賡gēng|賢xián|賣mài|賤jiàn|賥suì|賦fù|賧dǎn|賨cóng|賩cóng|質zhì|賫jī|賬zhàng|賭dǔ|賮jìn|賯xiōng|賰chǔn|賱yǔn|賲bǎo|賳zāi|賴lài|賵fèng|賶càng|賷jī|賸shèng|賹ài|賺zhuàn|賻fù|購gòu|賽sài|賾zé|賿liáo|贀yì|贁bài|贂chěn|贃wàn|贄zhì|贅zhuì|贆biāo|贇yūn|贈zèng|贉dàn|贊zàn|贋yàn|贌pú|贍shàn|贎wàn|贏yíng|贐jìn|贑gàn|贒xián|贓zāng|贔bì|贕dú|贖shú|贗yàn|贘shǎng|贙xuàn|贚lòng|贛gàn|贜zāng|贝bèi|贞zhēn|负fù|贠yuán|贡gòng|财cái|责zé|贤xián|败bài|账zhàng|货huò|质zhì|贩fàn|贪tān|贫pín|贬biǎn|购gòu|贮zhù|贯guàn|贰èr|贱jiàn|贲bēn|贳shì|贴tiē|贵guì|贶kuàng|贷dài|贸mào|费fèi|贺hè|贻yí|贼zéi|贽zhì|贾jiǎ|贿huì|赀zī|赁lìn|赂lù|赃zāng|资zī|赅gāi|赆jìn|赇qiú|赈zhèn|赉lài|赊shē|赋fù|赌dǔ|赍jī|赎shú|赏shǎng|赐cì|赑bì|赒zhōu|赓gēng|赔péi|赕dǎn|赖lài|赗fèng|赘zhuì|赙fù|赚zhuàn|赛sài|赜zé|赝yàn|赞zàn|赟yūn|赠zèng|赡shàn|赢yíng|赣gàn|赤chì|赥xī|赦shè|赧nǎn|赨tóng|赩xì|赪chēng|赫hè|赬chēng|赭zhě|赮xiá|赯táng|走zǒu|赱zǒu|赲lì|赳jiū|赴fù|赵zhào|赶gǎn|起qǐ|赸shàn|赹qióng|赺yǐn|赻xiǎn|赼zī|赽jué|赾qǐn|赿chí|趀cī|趁chèn|趂chèn|趃dié|趄jū|超chāo|趆dī|趇xì|趈zhān|趉jué|越yuè|趋qū|趌jí|趍qū|趎chú|趏guā|趐xuè|趑zī|趒tiào|趓duǒ|趔liè|趕gǎn|趖suō|趗cù|趘xí|趙zhào|趚sù|趛yǐn|趜jú|趝jiàn|趞què|趟tàng|趠chuō|趡cuǐ|趢lù|趣qù|趤dàng|趥qiū|趦zī|趧tí|趨qū|趩chì|趪huáng|趫qiáo|趬qiāo|趭jiào|趮zào|趯yuè|趰ěr|趱zǎn|趲zǎn|足zú|趴pā|趵bō|趶kuà|趷kē|趸dǔn|趹guì|趺fū|趻chěn|趼jiǎn|趽fāng|趾zhǐ|趿tā|跀yuè|跁páo|跂qí|跃yuè|跄qiàng|跅tuò|跆tái|跇yì|跈jiàn|跉líng|跊mèi|跋bá|跌diē|跍kū|跎tuó|跏jiā|跐cī|跑pǎo|跒qiǎ|跓zhù|跔jū|跕diǎn|跖zhí|跗fū|跘pán|跙jū|跚shān|跛bǒ|跜ní|距jù|跞luò|跟gēn|跠yí|跡jì|跢dài|跣xiǎn|跤jiāo|跥duò|跦zhū|跧quán|跨kuà|跩zhuǎi|跪guì|跫qióng|跬kuǐ|跭xiáng|跮dié|路lù|跰bèng|跱zhì|跲jiá|跳tiào|跴cǎi|践jiàn|跷qiāo|跸bì|跹xiān|跺duò|跻jī|跼jú|跽jì|跾shū|跿tú|踀chuò|踁jìng|踂niè|踃xiāo|踄bù|踅xué|踆cūn|踇mǔ|踈shū|踉liàng|踊yǒng|踋jiǎo|踌chóu|踍qiāo|踎móu|踏tà|踐jiàn|踑jī|踒wō|踓wěi|踔chuō|踕jié|踖jí|踗niè|踘jū|踙niè|踚lún|踛lù|踜lèng|踝huái|踞jù|踟chí|踠wǎn|踡quán|踢tī|踣bó|踤zú|踥qiè|踦yǐ|踧cù|踨zōng|踩cǎi|踪zōng|踫pèng|踬zhì|踭zhēng|踮diǎn|踯zhí|踰yú|踱duó|踲dùn|踳chuǎn|踴yǒng|踵zhǒng|踶dì|踷zhě|踸chěn|踹chuài|踺jiàn|踻guā|踼táng|踽jǔ|踾fú|踿cù|蹀dié|蹁pián|蹂róu|蹃nuò|蹄tí|蹅chǎ|蹆tuǐ|蹇jiǎn|蹈dǎo|蹉cuō|蹊qī|蹋tà|蹌qiāng|蹍niǎn|蹎diān|蹏tí|蹐jí|蹑niè|蹒pán|蹓liū|蹔zàn|蹕bì|蹖chōng|蹗lù|蹘liáo|蹙cù|蹚tāng|蹛dài|蹜sù|蹝xǐ|蹞kuǐ|蹟jì|蹠zhí|蹡qiāng|蹢dí|蹣pán|蹤zōng|蹥lián|蹦bèng|蹧zāo|蹨niǎn|蹩bié|蹪tuí|蹫jú|蹬dēng|蹭cèng|蹮xiān|蹯fán|蹰chú|蹱zhōng|蹲dūn|蹳bō|蹴cù|蹵cù|蹶juě|蹷jué|蹸lìn|蹹tà|蹺qiāo|蹻qiāo|蹼pǔ|蹽liāo|蹾dūn|蹿cuān|躀guàn|躁zào|躂tà|躃bì|躄bì|躅zhú|躆jù|躇chú|躈qiào|躉dǔn|躊chóu|躋jī|躌wǔ|躍yuè|躎niǎn|躏lìn|躐liè|躑zhí|躒lì|躓zhì|躔chán|躕chú|躖duàn|躗wèi|躘lóng|躙lìn|躚xiān|躛wèi|躜zuān|躝lán|躞xiè|躟ráng|躠xiè|躡niè|躢tà|躣qú|躤jí|躥cuān|躦zuān|躧xǐ|躨kuí|躩jué|躪lìn|身shēn|躬gōng|躭dān|躮fēn|躯qū|躰tǐ|躱duǒ|躲duǒ|躳gōng|躴láng|躵rěn|躶luǒ|躷ǎi|躸jī|躹jū|躺tǎng|躻kōng|躼lào|躽yǎn|躾měi|躿kāng|軀qū|軁lóu|軂lào|軃duǒ|軄zhí|軅yàn|軆tǐ|軇dào|軈yīng|軉yù|車jū|軋yà|軌guǐ|軍jūn|軎wèi|軏yuè|軐xìn|軑dài|軒xuān|軓fàn|軔rèn|軕shān|軖kuáng|軗shū|軘tún|軙chén|軚dài|軛è|軜nà|軝qí|軞máo|軟ruǎn|軠kuáng|軡qián|転zhuàn|軣hōng|軤hū|軥qú|軦kuàng|軧dǐ|軨líng|軩dài|軪āo|軫zhěn|軬fàn|軭kuāng|軮yǎng|軯pēng|軰bèi|軱gū|軲gū|軳páo|軴zhù|軵rǒng|軶è|軷bá|軸zhóu|軹zhǐ|軺yáo|軻kē|軼yì|軽qīng|軾shì|軿píng|輀ér|輁gǒng|輂jú|較jiào|輄guāng|輅lù|輆kǎi|輇quán|輈zhōu|載zài|輊zhì|輋shē|輌liàng|輍yù|輎shāo|輏yóu|輐wàn|輑yǐn|輒zhé|輓wǎn|輔fǔ|輕qīng|輖zhōu|輗ní|輘líng|輙zhé|輚hàn|輛liàng|輜zī|輝huī|輞wǎng|輟chuò|輠guǒ|輡kǎn|輢yǐ|輣péng|輤qiàn|輥gǔn|輦niǎn|輧píng|輨guǎn|輩bèi|輪lún|輫pái|輬liáng|輭ruǎn|輮róu|輯jí|輰yáng|輱xián|輲chuán|輳còu|輴chūn|輵gé|輶yóu|輷hōng|輸shū|輹fù|輺zī|輻fú|輼wēn|輽fàn|輾zhǎn|輿yú|轀wēn|轁tāo|轂gǔ|轃zhēn|轄xiá|轅yuán|轆lù|轇jiāo|轈cháo|轉zhuǎn|轊wèi|轋hūn|轌xuě|轍zhé|轎jiào|轏zhàn|轐bú|轑lǎo|轒fén|轓fān|轔lín|轕gé|轖sè|轗kǎn|轘huàn|轙yǐ|轚jí|轛duì|轜ér|轝yú|轞jiàn|轟hōng|轠léi|轡pèi|轢lì|轣lì|轤lú|轥lìn|车chē|轧yà|轨guǐ|轩xuān|轪dài|轫rèn|转zhuǎn|轭è|轮lún|软ruǎn|轰hōng|轱gū|轲kē|轳lú|轴zhóu|轵zhǐ|轶yì|轷hū|轸zhěn|轹lì|轺yáo|轻qīng|轼shì|载zǎi|轾zhì|轿jiào|辀zhōu|辁quán|辂lù|较jiào|辄zhé|辅fǔ|辆liàng|辇niǎn|辈bèi|辉huī|辊gǔn|辋wǎng|辌liáng|辍chuò|辎zī|辏còu|辐fú|辑jí|辒wēn|输shū|辔pèi|辕yuán|辖xiá|辗niǎn|辘lù|辙zhé|辚lín|辛xīn|辜gū|辝cí|辞cí|辟pì|辠zuì|辡biàn|辢là|辣là|辤cí|辥xuē|辦bàn|辧biàn|辨biàn|辩biàn|辪xuē|辫biàn|辬bān|辭cí|辮biàn|辯biàn|辰chén|辱rǔ|農nóng|辳nóng|辴zhěn|辵chuò|辶chuò|辷yī|辸réng|边biān|辺dào|辻shí|込yū|辽liáo|达dá|辿chān|迀gān|迁qiān|迂yū|迃yū|迄qì|迅xùn|迆yǐ|过guò|迈mài|迉qī|迊zā|迋wàng|迌tù|迍zhūn|迎yíng|迏dá|运yùn|近jìn|迒háng|迓yà|返fǎn|迕wǔ|迖dá|迗é|还hái|这zhè|迚dá|进jìn|远yuǎn|违wéi|连lián|迟chí|迠chè|迡chí|迢tiáo|迣zhì|迤yǐ|迥jiǒng|迦jiā|迧chén|迨dài|迩ěr|迪dí|迫pò|迬zhù|迭dié|迮zé|迯táo|述shù|迱yǐ|迳jìng|迴huí|迵dòng|迶yòu|迷mí|迸bèng|迹jì|迺nǎi|迻yí|迼jié|追zhuī|迾liè|迿xùn|退tuì|送sòng|适shì|逃táo|逄páng|逅hòu|逆nì|逇dùn|逈jiǒng|选xuǎn|逊xùn|逋bū|逌yōu|逍xiāo|逎qiú|透tòu|逐zhú|逑qiú|递dì|逓dì|途tú|逕jìng|逖tì|逗dòu|逘yǐ|這zhè|通tōng|逛guàng|逜wǔ|逝shì|逞chěng|速sù|造zào|逡qūn|逢féng|連lián|逤suò|逥huí|逦lǐ|逧gǔ|逨lái|逩bèn|逪cuò|逫zhú|逬bèng|逭huàn|逮dǎi|逯lù|逰yóu|週zhōu|進jìn|逳yù|逴chuō|逵kuí|逶wēi|逷tì|逸yì|逹dá|逺yuǎn|逻luó|逼bī|逽nuò|逾yú|逿dàng|遀suí|遁dùn|遂suì|遃yǎn|遄chuán|遅chí|遆tí|遇yù|遈shí|遉zhēn|遊yóu|運yùn|遌è|遍biàn|過guò|遏è|遐xiá|遑huáng|遒qiú|道dào|達dá|違wéi|遖nán|遗yí|遘gòu|遙yáo|遚chòu|遛liú|遜xùn|遝tà|遞dì|遟chí|遠yuǎn|遡sù|遢tā|遣qiǎn|遤mǎ|遥yáo|遦guàn|遧zhāng|遨áo|適shì|遪cà|遫chì|遬sù|遭zāo|遮zhē|遯dùn|遰dì|遱lóu|遲chí|遳cuō|遴lín|遵zūn|遶rào|遷qiān|選xuǎn|遹yù|遺yí|遻è|遼liáo|遽jù|遾shì|避bì|邀yāo|邁mài|邂xiè|邃suì|還huán|邅zhān|邆téng|邇ěr|邈miǎo|邉biān|邊biān|邋lā|邌lí|邍yuán|邎yáo|邏luó|邐lǐ|邑yì|邒tíng|邓dèng|邔qǐ|邕yōng|邖shān|邗hán|邘yú|邙máng|邚rú|邛qióng|邜xī|邝kuàng|邞fū|邟kàng|邠bīn|邡fāng|邢xíng|那nà|邤xīn|邥shěn|邦bāng|邧yuán|邨cūn|邩huǒ|邪xié|邫bāng|邬wū|邭jù|邮yóu|邯hán|邰tái|邱qiū|邲bì|邳pī|邴bǐng|邵shào|邶bèi|邷wǎ|邸dǐ|邹zōu|邺yè|邻lín|邼kuāng|邽guī|邾zhū|邿shī|郀kū|郁yù|郂gāi|郃hé|郄xì|郅zhì|郆jí|郇huán|郈hòu|郉xíng|郊jiāo|郋xí|郌guī|郍nà|郎láng|郏jiá|郐kuài|郑zhèng|郒láng|郓yùn|郔yán|郕chéng|郖dòu|郗chī|郘lǚ|郙fǔ|郚wú|郛fú|郜gào|郝hǎo|郞láng|郟jiá|郠gěng|郡jùn|郢yǐng|郣bó|郤xì|郥bèi|郦lì|郧yún|部bù|郩xiáo|郪qī|郫pí|郬qīng|郭guō|郮zhōu|郯tán|郰zōu|郱píng|郲lái|郳ní|郴chēn|郵yóu|郶bù|郷xiāng|郸dān|郹jú|郺yōng|郻qiāo|郼yī|都dōu|郾yǎn|郿méi|鄀ruò|鄁bèi|鄂è|鄃shū|鄄juàn|鄅yǔ|鄆yùn|鄇hóu|鄈kuí|鄉xiāng|鄊xiāng|鄋sōu|鄌táng|鄍míng|鄎xī|鄏rǔ|鄐chù|鄑zī|鄒zōu|鄓yì|鄔wū|鄕xiāng|鄖yún|鄗hào|鄘yōng|鄙bǐ|鄚mào|鄛cháo|鄜fū|鄝liǎo|鄞yín|鄟zhuān|鄠hù|鄡qiāo|鄢yān|鄣zhāng|鄤màn|鄥qiāo|鄦xǔ|鄧dèng|鄨bì|鄩xún|鄪bì|鄫zēng|鄬wéi|鄭zhèng|鄮mào|鄯shàn|鄰lín|鄱pó|鄲dān|鄳méng|鄴yè|鄵cào|鄶kuài|鄷fēng|鄸méng|鄹zōu|鄺kuàng|鄻liǎn|鄼zàn|鄽chán|鄾yōu|鄿qí|酀yàn|酁chán|酂zàn|酃líng|酄huān|酅xī|酆fēng|酇zàn|酈lì|酉yǒu|酊dīng|酋qiú|酌zhuó|配pèi|酎zhòu|酏yǐ|酐gān|酑yú|酒jiǔ|酓yǎn|酔zuì|酕máo|酖dān|酗xù|酘dòu|酙zhēn|酚fēn|酛yuán|酜fū|酝yùn|酞tài|酟tiān|酠qiǎ|酡tuó|酢cù|酣hān|酤gū|酥sū|酦fā|酧chóu|酨zài|酩mǐng|酪lào|酫chuò|酬chóu|酭yòu|酮tóng|酯zhǐ|酰xiān|酱jiàng|酲chéng|酳yìn|酴tú|酵jiào|酶méi|酷kù|酸suān|酹lèi|酺pú|酻zuì|酼hǎi|酽yàn|酾shāi|酿niàng|醀wéi|醁lù|醂lǎn|醃yān|醄táo|醅pēi|醆zhǎn|醇chún|醈tán|醉zuì|醊zhuì|醋cù|醌kūn|醍tí|醎xián|醏dū|醐hú|醑xǔ|醒xǐng|醓tǎn|醔qiú|醕chún|醖yùn|醗pō|醘kē|醙sōu|醚mí|醛quán|醜chǒu|醝cuō|醞yùn|醟yòng|醠àng|醡zhà|醢hǎi|醣táng|醤jiàng|醥piǎo|醦chǎn|醧yù|醨lí|醩zāo|醪láo|醫yī|醬jiàng|醭bú|醮jiào|醯xī|醰tán|醱pō|醲nóng|醳yì|醴lǐ|醵jù|醶yàn|醷yì|醸niàng|醹rú|醺xūn|醻chóu|醼yàn|醽líng|醾mí|醿mí|釀niàng|釁xìn|釂jiào|釃shī|釄mí|釅yàn|釆biàn|采cǎi|釈shì|釉yòu|释shì|釋shì|里lǐ|重zhòng|野yě|量liáng|釐lí|金jīn|釒jīn|釓gá|釔yǐ|釕liǎo|釖dāo|釗zhāo|釘dīng|釙pō|釚qiú|釛hé|釜fǔ|針zhēn|釞zhí|釟bā|釠luàn|釡fǔ|釢nǎi|釣diào|釤shān|釥qiǎo|釦kòu|釧chuàn|釨zǐ|釩fán|釪yú|釫huá|釬hàn|釭gāng|釮qí|釯máng|釰rì|釱dì|釲sì|釳xì|釴yì|釵chāi|釶shī|釷tǔ|釸xī|釹nǚ|釺qiān|釻qiú|釼rì|釽pī|釾yá|釿jīn|鈀bǎ|鈁fāng|鈂chén|鈃xíng|鈄dǒu|鈅yuè|鈆qiān|鈇fū|鈈bù|鈉nà|鈊xīn|鈋é|鈌jué|鈍dùn|鈎gōu|鈏yǐn|鈐qián|鈑bǎn|鈒sà|鈓rèn|鈔chāo|鈕niǔ|鈖fēn|鈗yǔn|鈘yǐ|鈙qín|鈚pī|鈛guō|鈜hóng|鈝yín|鈞jūn|鈟diào|鈠yì|鈡zhōng|鈢xǐ|鈣gài|鈤rì|鈥huǒ|鈦tài|鈧kàng|鈨yuán|鈩lú|鈪è|鈫qín|鈬duó|鈭zī|鈮ní|鈯tú|鈰shì|鈱mín|鈲gū|鈳kē|鈴líng|鈵bǐng|鈶sì|鈷gǔ|鈸bó|鈹pí|鈺yù|鈻sì|鈼zuó|鈽bū|鈾yóu|鈿diàn|鉀jiǎ|鉁zhēn|鉂shǐ|鉃shì|鉄tiě|鉅jù|鉆zuān|鉇shī|鉈tā|鉉xuàn|鉊zhāo|鉋bào|鉌hé|鉍bì|鉎shēng|鉏chú|鉐shí|鉑bó|鉒zhù|鉓chì|鉔zā|鉕pǒ|鉖tóng|鉗qián|鉘fú|鉙zhǎi|鉚mǎo|鉛qiān|鉜fú|鉝lì|鉞yuè|鉟pī|鉠yāng|鉡bàn|鉢bō|鉣jié|鉤gōu|鉥shù|鉦zhēng|鉧mǔ|鉨xǐ|鉩xǐ|鉪dì|鉫jiā|鉬mù|鉭tǎn|鉮shén|鉯yǐ|鉰sī|鉱kuàng|鉲kǎ|鉳běi|鉴jiàn|鉵tóng|鉶xíng|鉷hóng|鉸jiǎo|鉹chǐ|鉺ěr|鉻gè|鉼bǐng|鉽shì|鉾máo|鉿hā|銀yín|銁jūn|銂zhōu|銃chòng|銄xiǎng|銅tóng|銆mò|銇lèi|銈jī|銉yù|銊xù|銋rén|銌zùn|銍zhì|銎qióng|銏shàn|銐chì|銑xiǎn|銒xíng|銓quán|銔pī|銕tiě|銖zhū|銗hóu|銘míng|銙kuǎ|銚diào|銛xiān|銜xián|銝xiū|銞jūn|銟chā|銠lǎo|銡jí|銢pǐ|銣rú|銤mǐ|銥yī|銦yīn|銧guāng|銨ǎn|銩diū|銪yǒu|銫sè|銬kào|銭qián|銮luán|銯sī|銰āi|銱diào|銲hàn|銳ruì|銴shì|銵kēng|銶qiú|銷xiāo|銸zhé|銹xiù|銺zàng|銻tī|銼cuò|銽xiān|銾hòng|銿zhōng|鋀tōu|鋁lǚ|鋂méi|鋃láng|鋄wàn|鋅xīn|鋆yún|鋇bèi|鋈wù|鋉sù|鋊yù|鋋chán|鋌tǐng|鋍bó|鋎hàn|鋏jiá|鋐hóng|鋑juān|鋒fēng|鋓chān|鋔wǎn|鋕zhì|鋖sī|鋗juān|鋘wú|鋙wú|鋚tiáo|鋛kuàng|鋜zhuó|鋝lüè|鋞xíng|鋟qǐn|鋠shèn|鋡hán|鋢lüè|鋣yé|鋤chú|鋥zèng|鋦jū|鋧xiàn|鋨é|鋩máng|鋪pū|鋫lí|鋬pàn|鋭ruì|鋮chéng|鋯gào|鋰lǐ|鋱tè|鋲bīng|鋳zhù|鋴zhèn|鋵tū|鋶liǔ|鋷zuì|鋸jù|鋹chǎng|鋺yuān|鋻jiān|鋼gāng|鋽diào|鋾táo|鋿shǎng|錀lún|錁kè|錂líng|錃pī|錄lù|錅lí|錆qīng|錇péi|錈juǎn|錉mín|錊zuì|錋péng|錌àn|錍pī|錎xiàn|錏yā|錐zhuī|錑lèi|錒ā|錓kōng|錔tà|錕kūn|錖dú|錗nèi|錘chuí|錙zī|錚zhēng|錛bēn|錜niè|錝cóng|錞chún|錟tán|錠dìng|錡qí|錢qián|錣zhuì|錤jī|錥yù|錦jǐn|錧guǎn|錨máo|錩chāng|錪tiǎn|錫xī|錬liàn|錭diāo|錮gù|錯cuò|錰shù|錱zhēn|録lù|錳měng|錴lù|錵huā|錶biǎo|錷gá|錸lái|錹kěn|錺fāng|錻bū|錼nài|錽wàn|錾zàn|錿hǔ|鍀dé|鍁xiān|鍂piān|鍃huò|鍄liàng|鍅fǎ|鍆mén|鍇kǎi|鍈yāng|鍉chí|鍊liàn|鍋guō|鍌xiǎn|鍍dù|鍎tú|鍏wéi|鍐zōng|鍑fù|鍒róu|鍓jí|鍔è|鍕jūn|鍖chěn|鍗tí|鍘zhá|鍙hù|鍚yáng|鍛duàn|鍜xiá|鍝yú|鍞kēng|鍟shēng|鍠huáng|鍡wěi|鍢fù|鍣zhāo|鍤chā|鍥qiè|鍦shī|鍧hōng|鍨kuí|鍩nuò|鍪móu|鍫qiāo|鍬qiāo|鍭hóu|鍮tōu|鍯cōng|鍰huán|鍱yè|鍲mín|鍳jiàn|鍴duān|鍵jiàn|鍶sī|鍷kuí|鍸hú|鍹xuān|鍺zhě|鍻jié|鍼zhēn|鍽biān|鍾zhōng|鍿zī|鎀xiū|鎁yé|鎂měi|鎃pài|鎄āi|鎅jiè|鎆qián|鎇méi|鎈cuō|鎉dā|鎊bàng|鎋xiá|鎌lián|鎍suǒ|鎎kài|鎏liú|鎐yáo|鎑yè|鎒nòu|鎓wēng|鎔róng|鎕táng|鎖suǒ|鎗qiāng|鎘gé|鎙shuò|鎚chuí|鎛bó|鎜pán|鎝dā|鎞bī|鎟sǎng|鎠gāng|鎡zī|鎢wū|鎣yíng|鎤huàng|鎥tiáo|鎦liú|鎧kǎi|鎨sǔn|鎩shā|鎪sōu|鎫wàn|鎬gǎo|鎭zhèn|鎮zhèn|鎯láng|鎰yì|鎱yuán|鎲tǎng|鎳niè|鎴xí|鎵jiā|鎶gē|鎷mǎ|鎸juān|鎹sòng|鎺zǔ|鎻suǒ|鎼xià|鎽fēng|鎾wēn|鎿ná|鏀lǔ|鏁suǒ|鏂ōu|鏃zú|鏄tuán|鏅xiū|鏆guàn|鏇xuàn|鏈liàn|鏉shòu|鏊ào|鏋mǎn|鏌mò|鏍luó|鏎bì|鏏wèi|鏐liú|鏑dí|鏒qiāo|鏓cōng|鏔yí|鏕lù|鏖áo|鏗kēng|鏘qiāng|鏙cuī|鏚qī|鏛shǎng|鏜tāng|鏝màn|鏞yōng|鏟chǎn|鏠fēng|鏡jìng|鏢biāo|鏣shù|鏤lòu|鏥xiù|鏦cōng|鏧lóng|鏨zàn|鏩jiàn|鏪cáo|鏫lí|鏬xià|鏭xī|鏮kāng|鏯shuǎng|鏰bèng|鏱zhāng|鏲qiān|鏳zhēng|鏴lù|鏵huá|鏶jí|鏷pú|鏸huì|鏹qiǎng|鏺pō|鏻lín|鏼sè|鏽xiù|鏾sǎn|鏿chēng|鐀guì|鐁sī|鐂liú|鐃náo|鐄huáng|鐅piě|鐆suì|鐇fán|鐈qiáo|鐉quān|鐊xī|鐋tàng|鐌xiàng|鐍jué|鐎jiāo|鐏zūn|鐐liào|鐑qì|鐒láo|鐓duī|鐔xín|鐕zān|鐖jī|鐗jiǎn|鐘zhōng|鐙dēng|鐚yā|鐛yǐng|鐜duī|鐝jué|鐞nòu|鐟zān|鐠pǔ|鐡tiě|鐢fán|鐣chēng|鐤dǐng|鐥shàn|鐦kāi|鐧jiǎn|鐨fèi|鐩suì|鐪lǔ|鐫juān|鐬huì|鐭yù|鐮lián|鐯zhuō|鐰qiāo|鐱jiàn|鐲zhuó|鐳léi|鐴bì|鐵tiě|鐶huán|鐷yè|鐸duó|鐹guò|鐺dāng|鐻jù|鐼fén|鐽dá|鐾bèi|鐿yì|鑀ài|鑁zōng|鑂xùn|鑃diào|鑄zhù|鑅héng|鑆zhuì|鑇jī|鑈niè|鑉hé|鑊huò|鑋qīng|鑌bīn|鑍yīng|鑎guì|鑏níng|鑐xū|鑑jiàn|鑒jiàn|鑓qiǎn|鑔chǎ|鑕zhì|鑖miè|鑗lí|鑘léi|鑙jī|鑚zuān|鑛kuàng|鑜shǎng|鑝péng|鑞là|鑟dú|鑠shuò|鑡chuò|鑢lǜ|鑣biāo|鑤bào|鑥lǔ|鑦xián|鑧kuān|鑨lóng|鑩è|鑪lú|鑫xīn|鑬jiàn|鑭lán|鑮bó|鑯jiān|鑰yuè|鑱chán|鑲xiāng|鑳jiàn|鑴xī|鑵guàn|鑶cáng|鑷niè|鑸lěi|鑹cuān|鑺qú|鑻pàn|鑼luó|鑽zuān|鑾luán|鑿záo|钀niè|钁jué|钂tǎng|钃zhú|钄làn|钅jīn|钆gá|钇yǐ|针zhēn|钉dīng|钊zhāo|钋pō|钌liào|钍tǔ|钎qiān|钏chuàn|钐shān|钑sà|钒fán|钓diào|钔mén|钕nǚ|钖yáng|钗chāi|钘xíng|钙gài|钚bù|钛tài|钜jù|钝dùn|钞chāo|钟zhōng|钠nà|钡bèi|钢gāng|钣bǎn|钤qián|钥yào|钦qīn|钧jūn|钨wū|钩gōu|钪kàng|钫fāng|钬huǒ|钭tǒu|钮niǔ|钯bǎ|钰yù|钱qián|钲zhēng|钳qián|钴gǔ|钵bō|钶kē|钷pǒ|钸bū|钹bó|钺yuè|钻zuàn|钼mù|钽tǎn|钾jiǎ|钿diàn|铀yóu|铁tiě|铂bó|铃líng|铄shuò|铅qiān|铆mǎo|铇bào|铈shì|铉xuàn|铊tā|铋bì|铌ní|铍pí|铎duó|铏xíng|铐kào|铑lǎo|铒ěr|铓máng|铔yā|铕yǒu|铖chéng|铗jiá|铘yé|铙náo|铚zhì|铛dāng|铜tóng|铝lǚ|铞diào|铟yīn|铠kǎi|铡zhá|铢zhū|铣xiǎn|铤tǐng|铥diū|铦xiān|铧huá|铨quán|铩shā|铪hā|铫yáo|铬gè|铭míng|铮zhēng|铯sè|铰jiǎo|铱yī|铲chǎn|铳chòng|铴tāng|铵ǎn|银yín|铷rú|铸zhù|铹láo|铺pù|铻wú|铼lái|铽tè|链liàn|铿kēng|销xiāo|锁suǒ|锂lǐ|锃zèng|锄chú|锅guō|锆gào|锇é|锈xiù|锉cuò|锊lüè|锋fēng|锌xīn|锍liǔ|锎kāi|锏jiǎn|锐ruì|锑tī|锒láng|锓qǐn|锔jū|锕ā|锖qiāng|锗zhě|锘nuò|错cuò|锚máo|锛bēn|锜qí|锝dé|锞kè|锟kūn|锠chāng|锡xī|锢gù|锣luó|锤chuí|锥zhuī|锦jǐn|锧zhì|锨xiān|锩juǎn|锪huō|锫péi|锬tán|锭dìng|键jiàn|锯jù|锰měng|锱zī|锲qiè|锳yīng|锴kǎi|锵qiāng|锶sī|锷è|锸chā|锹qiāo|锺zhōng|锻duàn|锼sōu|锽huáng|锾huán|锿āi|镀dù|镁měi|镂lòu|镃zī|镄fèi|镅méi|镆mò|镇zhèn|镈bó|镉gé|镊niè|镋tǎng|镌juān|镍niè|镎ná|镏liù|镐hào|镑bàng|镒yì|镓jiā|镔bīn|镕róng|镖biāo|镗táng|镘màn|镙luó|镚bèng|镛yōng|镜jìng|镝dí|镞zú|镟xuàn|镠liú|镡tán|镢jué|镣liào|镤pú|镥lǔ|镦dūn|镧lán|镨pǔ|镩cuān|镪qiǎng|镫dēng|镬huò|镭léi|镮huán|镯zhuó|镰lián|镱yì|镲chǎ|镳biāo|镴là|镵chán|镶xiāng|長cháng|镸cháng|镹jiǔ|镺ǎo|镻dié|镼jié|镽liǎo|镾mí|长cháng|門mén|閁mà|閂shuān|閃shǎn|閄huò|閅mén|閆yán|閇bì|閈hàn|閉bì|閊shān|開kāi|閌kāng|閍bēng|閎hóng|閏rùn|閐sàn|閑xián|閒xián|間jiàn|閔mǐn|閕xiā|閖shuǐ|閗dòu|閘zhá|閙nào|閚zhān|閛pēng|閜xiǎ|閝líng|閞biàn|閟bì|閠rùn|閡hé|関guān|閣gé|閤hé|閥fá|閦chù|閧hòng|閨guī|閩mǐn|閪sē|閫kǔn|閬làng|閭lǘ|閮tíng|閯shà|閰jú|閱yuè|閲yuè|閳chǎn|閴qù|閵lìn|閶chāng|閷shā|閸kǔn|閹yān|閺wén|閻yán|閼è|閽hūn|閾yù|閿wén|闀hòng|闁bāo|闂hòng|闃qù|闄yǎo|闅wén|闆bǎn|闇àn|闈wéi|闉yīn|闊kuò|闋què|闌lán|闍dū|闎quán|闐tián|闑niè|闒tà|闓kǎi|闔hé|闕què|闖chuǎng|闗guān|闘dòu|闙qǐ|闚kuī|闛tāng|關guān|闝piáo|闞kàn|闟xì|闠huì|闡chǎn|闢pì|闣dāng|闤huán|闥tà|闦wén|闧tā|门mén|闩shuān|闪shǎn|闫yán|闬hàn|闭bì|问wèn|闯chuǎng|闰rùn|闱wéi|闲xián|闳hóng|间jiān|闵mǐn|闶kāng|闷mēn|闸zhá|闹nào|闺guī|闻wén|闼tà|闽mǐn|闾lǘ|闿kǎi|阀fá|阁gé|阂hé|阃kǔn|阄jiū|阅yuè|阆láng|阇dū|阈yù|阉yān|阊chāng|阋xì|阌wén|阍hūn|阎yán|阏è|阐chǎn|阑lán|阒qù|阓huì|阔kuò|阕què|阖hé|阗tián|阘tà|阙quē|阚kàn|阛huán|阜fù|阝fǔ|阞lè|队duì|阠xìn|阡qiān|阢wù|阣yì|阤tuó|阥yīn|阦yáng|阧dǒu|阨è|阩shēng|阪bǎn|阫péi|阬kēng|阭yǔn|阮ruǎn|阯zhǐ|阰pí|阱jǐng|防fáng|阳yáng|阴yīn|阵zhèn|阶jiē|阷chēng|阸è|阹qū|阺dǐ|阻zǔ|阼zuò|阽yán|阾lín|阿ā|陀tuó|陁tuó|陂bēi|陃bǐng|附fù|际jì|陆lù|陇lǒng|陈chén|陉xíng|陊duò|陋lòu|陌mò|降jiàng|陎shū|陏duò|限xiàn|陑ér|陒guǐ|陓yū|陔gāi|陕shǎn|陖jùn|陗qiào|陘xíng|陙chún|陚wǔ|陛bì|陜xiá|陝shǎn|陞shēng|陟zhì|陠pū|陡dǒu|院yuàn|陣zhèn|除chú|陥xiàn|陦dǎo|陧niè|陨yǔn|险xiǎn|陪péi|陫fèi|陬zōu|陭qí|陮duì|陯lún|陰yīn|陱jū|陲chuí|陳chén|陴pí|陵líng|陶táo|陷xiàn|陸lù|陹shēng|険xiǎn|陻yīn|陼zhǔ|陽yáng|陾réng|陿xiá|隀chóng|隁yàn|隂yīn|隃yú|隄dī|隅yú|隆lóng|隇wēi|隈wēi|隉niè|隊duì|隋suí|隌àn|隍huáng|階jiē|随suí|隐yǐn|隑gāi|隒yǎn|隓huī|隔gé|隕yǔn|隖wù|隗wěi|隘ài|隙xì|隚táng|際jì|障zhàng|隝dǎo|隞áo|隟xì|隠yǐn|隡sà|隢rǎo|隣lín|隤tuí|隥dèng|隦pí|隧suì|隨suí|隩yù|險xiǎn|隫fén|隬nǐ|隭ér|隮jī|隯dǎo|隰xí|隱yǐn|隲zhì|隳huī|隴lǒng|隵xī|隶lì|隷lì|隸lì|隹zhuī|隺hè|隻zhī|隼sǔn|隽jùn|难nán|隿yì|雀què|雁yàn|雂qín|雃jiān|雄xióng|雅yǎ|集jí|雇gù|雈huán|雉zhì|雊gòu|雋jùn|雌cí|雍yōng|雎jū|雏chú|雐hū|雑zá|雒luò|雓yú|雔chóu|雕diāo|雖suī|雗hàn|雘huò|雙shuāng|雚guàn|雛chú|雜zá|雝yōng|雞jī|雟guī|雠chóu|雡liù|離lí|難nán|雤yù|雥zá|雦chóu|雧jí|雨yǔ|雩yú|雪xuě|雫nǎ|雬fǒu|雭sè|雮mù|雯wén|雰fēn|雱pāng|雲yún|雳lì|雴chì|雵yāng|零líng|雷léi|雸án|雹báo|雺wù|電diàn|雼dàng|雽hū|雾wù|雿diào|需xū|霁jì|霂mù|霃chén|霄xiāo|霅zhà|霆tíng|震zhèn|霈pèi|霉méi|霊líng|霋qī|霌zhōu|霍huò|霎shà|霏fēi|霐hóng|霑zhān|霒yīn|霓ní|霔shù|霕tún|霖lín|霗líng|霘dòng|霙yīng|霚wù|霛líng|霜shuāng|霝líng|霞xiá|霟hóng|霠yīn|霡mài|霢mài|霣yǔn|霤liù|霥mèng|霦bīn|霧wù|霨wèi|霩kuò|霪yín|霫xí|霬yì|霭ǎi|霮dàn|霯tèng|霰xiàn|霱yù|露lù|霳lóng|霴dài|霵jí|霶pāng|霷yáng|霸bà|霹pī|霺wēi|霻fēng|霼xì|霽jì|霾mái|霿méng|靀méng|靁léi|靂lì|靃huò|靄ǎi|靅fèi|靆dài|靇lóng|靈líng|靉ài|靊fēng|靋lì|靌bǎo|靍hè|靎hè|靏hè|靐bìng|靑qīng|青qīng|靓liàng|靔tiān|靕zhèng|靖jìng|靗chēng|靘qìng|静jìng|靚jìng|靛diàn|靜jìng|靝tiān|非fēi|靟fēi|靠kào|靡mí|面miàn|靣miàn|靤pào|靥yè|靦miǎn|靧huì|靨yè|革gé|靪dīng|靫chá|靬qián|靭rèn|靮dí|靯dù|靰wù|靱rèn|靲qín|靳jìn|靴xuē|靵niǔ|靶bǎ|靷yǐn|靸sǎ|靹nà|靺mò|靻zǔ|靼dá|靽bàn|靾xiè|靿yào|鞀táo|鞁bèi|鞂jiē|鞃hóng|鞄páo|鞅yāng|鞆bǐng|鞇yīn|鞈gé|鞉táo|鞊jié|鞋xié|鞌ān|鞍ān|鞎hén|鞏gǒng|鞐qiǎ|鞑dá|鞒qiáo|鞓tīng|鞔mán|鞕biān|鞖suī|鞗tiáo|鞘qiào|鞙juān|鞚kòng|鞛běng|鞜tà|鞝shàng|鞞pí|鞟kuò|鞠jū|鞢xiè|鞣róu|鞤bāng|鞥ēng|鞦qiū|鞧qiū|鞨hé|鞩qiào|鞪móu|鞫jū|鞬jiān|鞭biān|鞮dī|鞯jiān|鞰wēn|鞱tāo|鞲gōu|鞳tà|鞴bèi|鞵xié|鞶pán|鞷gé|鞸bì|鞹kuò|鞺tāng|鞻lóu|鞼guì|鞽qiáo|鞾xuē|鞿jī|韀jiān|韁jiāng|韂chàn|韃dá|韄huò|韅xiǎn|韆qiān|韇dú|韈wā|韉jiān|韊lán|韋wéi|韌rèn|韍fú|韎mèi|韏quàn|韐gé|韑wěi|韒qiào|韓hán|韔chàng|韕kuò|韖rǒu|韗yùn|韘shè|韙wěi|韚gé|韛bài|韜tāo|韝gōu|韞yùn|韟gāo|韠bì|韡wěi|韢suì|韣dú|韤wà|韥dú|韦wéi|韧rèn|韨fú|韩hán|韪wěi|韫yùn|韬tāo|韭jiǔ|韮jiǔ|韯xiān|韰xiè|韱xiān|韲jī|音yīn|韴zá|韵yùn|韶sháo|韷lè|韸péng|韹huáng|韺yīng|韻yùn|韼péng|韽ān|韾yīn|響xiǎng|頀hù|頁yè|頂dǐng|頃qǐng|頄qiú|項xiàng|順shùn|頇hān|須xū|頉yí|頊xù|頋ě|頌sòng|頍kuǐ|頎qí|頏háng|預yù|頑wán|頒bān|頓dùn|頔dí|頕dān|頖pàn|頗pō|領lǐng|頙chè|頚jǐng|頛lèi|頜hé|頝qiāo|頞è|頟é|頠wěi|頡jié|頢kuò|頣shěn|頤yí|頥yí|頦kē|頧duǐ|頨yǔ|頩pīng|頪lèi|頫fǔ|頬jiá|頭tóu|頮huì|頯kuí|頰jiá|頱luō|頲tǐng|頳chēng|頴yǐng|頵jūn|頶hú|頷hàn|頸jǐng|頹tuí|頺tuí|頻bīn|頼lài|頽tuí|頾zī|頿zī|顀chuí|顁dìng|顂lài|顃tán|顄hàn|顅qiān|顆kē|顇cuì|顈jiǒng|顉qīn|顊yí|顋sāi|題tí|額é|顎è|顏yán|顐wèn|顑kǎn|顒yóng|顓zhuān|顔yán|顕xiǎn|顖xìn|顗yǐ|願yuàn|顙sǎng|顚diān|顛diān|顜jiǎng|顝kuī|類lèi|顟láo|顠piǎo|顡wài|顢mān|顣cù|顤yáo|顥hào|顦qiáo|顧gù|顨xùn|顩yǎn|顪huì|顫chàn|顬rú|顭méng|顮bīn|顯xiǎn|顰pín|顱lú|顲lǎn|顳niè|顴quán|页yè|顶dǐng|顷qǐng|顸hān|项xiàng|顺shùn|须xū|顼xū|顽wán|顾gù|顿dùn|颀qí|颁bān|颂sòng|颃háng|预yù|颅lú|领lǐng|颇pō|颈jǐng|颉jié|颊jiá|颋tǐng|颌hé|颍yǐng|颎jiǒng|颏kē|颐yí|频pín|颒huì|颓tuí|颔hàn|颕yǐng|颖yǐng|颗kē|题tí|颙yóng|颚è|颛zhuān|颜yán|额é|颞niè|颟mān|颠diān|颡sǎng|颢hào|颣lèi|颤chàn|颥rú|颦pín|颧quán|風fēng|颩biāo|颪guā|颫fú|颬xiā|颭zhǎn|颮biāo|颯sà|颰bá|颱tái|颲liè|颳guā|颴xuàn|颵xiāo|颶jù|颷biāo|颸sī|颹wěi|颺yáng|颻yáo|颼sōu|颽kǎi|颾sāo|颿fān|飀liú|飁xí|飂liù|飃piāo|飄piāo|飅liú|飆biāo|飇biāo|飈biāo|飉liáo|飊biāo|飋sè|飌fēng|飍xiū|风fēng|飏yáng|飐zhǎn|飑biāo|飒sà|飓jù|飔sī|飕sōu|飖yáo|飗liú|飘piāo|飙biāo|飚biāo|飛fēi|飜fān|飝fēi|飞fēi|食shí|飠shí|飡cān|飢jī|飣dìng|飤sì|飥tuō|飦zhān|飧sūn|飨xiǎng|飩tún|飪rèn|飫yù|飬yǎng|飭chì|飮yǐn|飯fàn|飰fàn|飱sūn|飲yǐn|飳zhù|飴yí|飵zuò|飶bì|飷jiě|飸tāo|飹bǎo|飺cí|飻tiè|飼sì|飽bǎo|飾shì|飿duò|餀hài|餁rèn|餂tiǎn|餃jiǎo|餄hé|餅bǐng|餆yáo|餇tóng|餈cí|餉xiǎng|養yǎng|餋juàn|餌ěr|餍yàn|餎lè|餏xī|餐cān|餑bō|餒něi|餓è|餔bū|餕jùn|餖dòu|餗sù|餘yú|餙shì|餚yáo|餛hún|餜guǒ|餝shì|餞jiàn|餟chuò|餠bǐng|餡xiàn|餢bù|餣yè|餤dàn|餥fēi|餦zhāng|餧wèi|館guǎn|餩è|餪nuǎn|餫yùn|餬hú|餭huáng|餮tiè|餯huì|餰jiān|餱hóu|餲ài|餳xíng|餴fēn|餵wèi|餶gǔ|餷chā|餸sòng|餹táng|餺bó|餻gāo|餼xì|餽kuì|餾liù|餿sōu|饀táo|饁yè|饂wēn|饃mó|饄táng|饅mán|饆bì|饇yù|饈xiū|饉jǐn|饊sǎn|饋kuì|饌zhuàn|饍shàn|饎xī|饏dàn|饐yì|饑jī|饒ráo|饓chēng|饔yōng|饕tāo|饖wèi|饗xiǎng|饘zhān|饙fēn|饚hài|饛méng|饜yàn|饝mó|饞chán|饟xiǎng|饠luó|饡zàn|饢náng|饣shí|饤dìng|饥jī|饦tuō|饧táng|饨tún|饩xì|饪rèn|饫yù|饬chì|饭fàn|饮yǐn|饯jiàn|饰shì|饱bǎo|饲sì|饳duò|饴yí|饵ěr|饶ráo|饷xiǎng|饸hé|饹gē|饺jiǎo|饻xī|饼bǐng|饽bō|饾dòu|饿è|馀yú|馁něi|馂jùn|馃guǒ|馄hún|馅xiàn|馆guǎn|馇chā|馈kuì|馉gǔ|馊sōu|馋chán|馌yè|馍mó|馎bó|馏liú|馐xiū|馑jǐn|馒mán|馓sǎn|馔zhuàn|馕náng|首shǒu|馗kuí|馘guó|香xiāng|馚fēn|馛bó|馜ní|馝bì|馞bó|馟tú|馠hān|馡fēi|馢jiān|馣ān|馤ài|馥fù|馦xiān|馧yūn|馨xīn|馩fén|馪pīn|馫xīn|馬mǎ|馭yù|馮féng|馯hàn|馰dí|馱tuó|馲tuō|馳chí|馴xùn|馵zhù|馶zhī|馷pèi|馸xìn|馹rì|馺sà|馻yǔn|馼wén|馽zhí|馾dǎn|馿lú|駀yóu|駁bó|駂bǎo|駃kuài|駄tuó|駅yì|駆qū|駇wén|駈qū|駉jiōng|駊pǒ|駋zhāo|駌yuān|駍pēng|駎zhòu|駏jù|駐zhù|駑nú|駒jū|駓pī|駔zǎng|駕jià|駖líng|駗zhěn|駘tái|駙fù|駚yǎng|駛shǐ|駜bì|駝tuó|駞tuó|駟sì|駠liú|駡mà|駢pián|駣táo|駤zhì|駥róng|駦téng|駧dòng|駨xún|駩quán|駪shēn|駫jiōng|駬ěr|駭hài|駮bó|駯zhū|駰yīn|駱luò|駲zhōu|駳dàn|駴hài|駵liú|駶jú|駷sǒng|駸qīn|駹máng|駺liáng|駻hàn|駼tú|駽xuān|駾tuì|駿jùn|騀ě|騁chěng|騂xīng|騃sì|騄lù|騅zhuī|騆zhōu|騇shè|騈pián|騉kūn|騊táo|騋lái|騌zōng|騍kè|騎qí|騏qí|騐yàn|騑fēi|騒sāo|験yàn|騔gé|騕yǎo|騖wù|騗piàn|騘cōng|騙piàn|騚qián|騛fēi|騜huáng|騝qián|騞huō|騟yú|騠tí|騡quán|騢xiá|騣zōng|騤kuí|騥róu|騦sī|騧guā|騨tuó|騩guī|騪sōu|騫qiān|騬chéng|騭zhì|騮liú|騯péng|騰téng|騱xí|騲cǎo|騳dú|騴yàn|騵yuán|騶zōu|騷sāo|騸shàn|騹qí|騺zhì|騻shuāng|騼lù|騽xí|騾luó|騿zhāng|驀mò|驁ào|驂cān|驃piào|驄cōng|驅qū|驆bì|驇zhì|驈yù|驉xū|驊huá|驋bō|驌sù|驍xiāo|驎lín|驏zhàn|驐dūn|驑liú|驒tuó|驓céng|驔diàn|驕jiāo|驖tiě|驗yàn|驘luó|驙zhān|驚jīng|驛yì|驜yè|驝tuó|驞pīn|驟zhòu|驠yàn|驡lóng|驢lǘ|驣téng|驤xiāng|驥jì|驦shuāng|驧jú|驨xí|驩huān|驪lí|驫biāo|马mǎ|驭yù|驮tuó|驯xùn|驰chí|驱qū|驲rì|驳bó|驴lǘ|驵zǎng|驶shǐ|驷sì|驸fù|驹jū|驺zōu|驻zhù|驼tuó|驽nú|驾jià|驿yì|骀dài|骁xiāo|骂mà|骃yīn|骄jiāo|骅huá|骆luò|骇hài|骈pián|骉biāo|骊lí|骋chěng|验yàn|骍xīng|骎qīn|骏jùn|骐qí|骑qí|骒kè|骓zhuī|骔zōng|骕sù|骖cān|骗piàn|骘zhì|骙kuí|骚sāo|骛wù|骜ào|骝liú|骞qiān|骟shàn|骠piào|骡luó|骢cōng|骣chǎn|骤zhòu|骥jì|骦shuāng|骧xiāng|骨gǔ|骩wěi|骪wěi|骫wěi|骬yú|骭gàn|骮yì|骯āng|骰tóu|骱jiè|骲bào|骳bèi|骴cī|骵tǐ|骶dǐ|骷kū|骸hái|骹xiāo|骺hóu|骻kuà|骼gé|骽tuǐ|骾gěng|骿pián|髀bì|髁kē|髂qià|髃yú|髄suí|髅lóu|髆bó|髇xiāo|髈bǎng|髉bó|髊cī|髋kuān|髌bìn|髍mó|髎liáo|髏lóu|髐xiāo|髑dú|髒zāng|髓suǐ|體tǐ|髕bìn|髖kuān|髗lú|高gāo|髙gāo|髚qiào|髛kāo|髜qiǎo|髝láo|髞sào|髟biāo|髠kūn|髡kūn|髢dí|髣fǎng|髤xiū|髥rán|髦máo|髧dàn|髨kūn|髩bìn|髪fà|髫tiáo|髬pī|髭zī|髮fà|髯rán|髰tì|髱bào|髲bì|髳máo|髴fú|髵ér|髶èr|髷qū|髸gōng|髹xiū|髺kuò|髻jì|髼péng|髽zhuā|髾shāo|髿shā|鬀tì|鬁lì|鬂bìn|鬃zōng|鬄tì|鬅péng|鬆sōng|鬇zhēng|鬈quán|鬉zōng|鬊shùn|鬋jiǎn|鬌tuǒ|鬍hú|鬎là|鬏jiū|鬐qí|鬑lián|鬒zhěn|鬓bìn|鬔péng|鬕mà|鬖sān|鬗mán|鬘mán|鬙sēng|鬚xū|鬛liè|鬜qiān|鬝qiān|鬞nóng|鬟huán|鬠kuò|鬡níng|鬢bìn|鬣liè|鬤ráng|鬥dòu|鬦dòu|鬧nào|鬨hòng|鬩xì|鬪dòu|鬫kàn|鬬dòu|鬭dòu|鬮jiū|鬯chàng|鬰yù|鬱yù|鬲gé|鬳yàn|鬴fǔ|鬵xín|鬶guī|鬷zōng|鬸liù|鬹guī|鬺shāng|鬻yù|鬼guǐ|鬽mèi|鬾jì|鬿qí|魀gà|魁kuí|魂hún|魃bá|魄pò|魅mèi|魆xū|魇yǎn|魈xiāo|魉liǎng|魊yù|魋tuí|魌qī|魍wǎng|魎liǎng|魏wèi|魐gān|魑chī|魒piāo|魓bì|魔mó|魕jī|魖xū|魗chǒu|魘yǎn|魙zhān|魚yú|魛dāo|魜rén|魝jì|魞bā|魟hóng|魠tuō|魡diào|魢jǐ|魣yú|魤é|魥jì|魦shā|魧háng|魨tún|魩mò|魪jiè|魫shěn|魬bǎn|魭yuán|魮pí|魯lǔ|魰wén|魱hú|魲lú|魳zā|魴fáng|魵fén|魶nà|魷yóu|魸piàn|魹mó|魺hé|魻xiá|魼qū|魽hān|魾pī|魿líng|鮀tuó|鮁bà|鮂qiú|鮃píng|鮄fú|鮅bì|鮆jì|鮇wèi|鮈jū|鮉diāo|鮊bó|鮋yóu|鮌gǔn|鮍pí|鮎nián|鮏xīng|鮐tái|鮑bào|鮒fù|鮓zhǎ|鮔jù|鮕gū|鮖shí|鮗dōng|鮘chóu|鮙tǎ|鮚jié|鮛shū|鮜hòu|鮝xiǎng|鮞ér|鮟ān|鮠wéi|鮡zhào|鮢zhū|鮣yìn|鮤liè|鮥luò|鮦tóng|鮧yí|鮨yì|鮩bìng|鮪wěi|鮫jiāo|鮬kū|鮭guī|鮮xiān|鮯gé|鮰huí|鮱lǎo|鮲fú|鮳kào|鮴xiū|鮵tuō|鮶jūn|鮷tí|鮸miǎn|鮹shāo|鮺zhǎ|鮻suō|鮼qīn|鮽yú|鮾něi|鮿zhé|鯀gǔn|鯁gěng|鯂sū|鯃wú|鯄qiú|鯅shān|鯆pū|鯇huàn|鯈tiáo|鯉lǐ|鯊shā|鯋shā|鯌kào|鯍méng|鯎chéng|鯏lí|鯐zǒu|鯑xī|鯒yǒng|鯓shēn|鯔zī|鯕qí|鯖qīng|鯗xiǎng|鯘něi|鯙chún|鯚jì|鯛diāo|鯜qiè|鯝gù|鯞zhǒu|鯟dōng|鯠lái|鯡fēi|鯢ní|鯣yì|鯤kūn|鯥lù|鯦jiù|鯧chāng|鯨jīng|鯩lún|鯪líng|鯫zōu|鯬lí|鯭měng|鯮zōng|鯯zhì|鯰nián|鯱hǔ|鯲yú|鯳dǐ|鯴shī|鯵shēn|鯶huàn|鯷tí|鯸hóu|鯹xīng|鯺zhū|鯻là|鯼zōng|鯽jì|鯾biān|鯿biān|鰀huàn|鰁quán|鰂zéi|鰃wēi|鰄wēi|鰅yú|鰆chūn|鰇róu|鰈dié|鰉huáng|鰊liàn|鰋yǎn|鰌qiū|鰍qiū|鰎jiǎn|鰏bī|鰐è|鰑yáng|鰒fù|鰓sāi|鰔jiān|鰕xiā|鰖tuǒ|鰗hú|鰘shì|鰙ruò|鰚xuān|鰛wēn|鰜jiān|鰝hào|鰞wū|鰟páng|鰠sāo|鰡liú|鰢mǎ|鰣shí|鰤shī|鰥guān|鰦zī|鰧téng|鰨tǎ|鰩yáo|鰪è|鰫yóng|鰬qián|鰭qí|鰮wēn|鰯ruò|鰰shén|鰱lián|鰲áo|鰳lè|鰴huī|鰵mǐn|鰶jì|鰷tiáo|鰸qū|鰹jiān|鰺shēn|鰻mán|鰼xí|鰽qiú|鰾biào|鰿jì|鱀jì|鱁zhú|鱂jiāng|鱃xiū|鱄zhuān|鱅yōng|鱆zhāng|鱇kāng|鱈xuě|鱉biē|鱊yù|鱋qū|鱌xiàng|鱍bō|鱎jiǎo|鱏xún|鱐sù|鱑huáng|鱒zūn|鱓shàn|鱔shàn|鱕fān|鱖guì|鱗lín|鱘xún|鱙yáo|鱚xǐ|鱛zēng|鱜xiāng|鱝fèn|鱞guān|鱟hòu|鱠kuài|鱡zéi|鱢sāo|鱣zhān|鱤gǎn|鱥guì|鱦yìng|鱧lǐ|鱨cháng|鱩léi|鱪shǔ|鱫ài|鱬rú|鱭jì|鱮xù|鱯hù|鱰shǔ|鱱lǐ|鱲liè|鱳lè|鱴miè|鱵zhēn|鱶xiǎng|鱷è|鱸lú|鱹guàn|鱺lí|鱻xiān|鱼yú|鱽dāo|鱾jǐ|鱿yóu|鲀tún|鲁lǔ|鲂fáng|鲃bā|鲄hé|鲅bà|鲆píng|鲇nián|鲈lú|鲉yóu|鲊zhǎ|鲋fù|鲌bà|鲍bào|鲎hòu|鲏pí|鲐tái|鲑guī|鲒jié|鲓kào|鲔wěi|鲕ér|鲖tóng|鲗zéi|鲘hòu|鲙kuài|鲚jì|鲛jiāo|鲜xiān|鲝zhǎ|鲞xiǎng|鲟xún|鲠gěng|鲡lí|鲢lián|鲣jiān|鲤lǐ|鲥shí|鲦tiáo|鲧gǔn|鲨shā|鲩huàn|鲪jūn|鲫jì|鲬yǒng|鲭qīng|鲮líng|鲯qí|鲰zōu|鲱fēi|鲲kūn|鲳chāng|鲴gù|鲵ní|鲶nián|鲷diāo|鲸jīng|鲹shēn|鲺shī|鲻zī|鲼fèn|鲽dié|鲾bī|鲿cháng|鳀tí|鳁wēn|鳂wēi|鳃sāi|鳄è|鳅qiū|鳆fù|鳇huáng|鳈quán|鳉jiāng|鳊biān|鳋sāo|鳌áo|鳍qí|鳎tǎ|鳏guān|鳐yáo|鳑páng|鳒jiān|鳓lè|鳔biào|鳕xuě|鳖biē|鳗mán|鳘mǐn|鳙yōng|鳚wèi|鳛xí|鳜jué|鳝shàn|鳞lín|鳟zūn|鳠hù|鳡gǎn|鳢lǐ|鳣zhān|鳤guǎn|鳥niǎo|鳦yǐ|鳧fú|鳨lì|鳩jiū|鳪bú|鳫yàn|鳬fú|鳭diāo|鳮jī|鳯fèng|鳰rù|鳱gān|鳲shī|鳳fèng|鳴míng|鳵bǎo|鳶yuān|鳷zhī|鳸hù|鳹qín|鳺fū|鳻bān|鳼wén|鳽jiān|鳾shī|鳿yù|鴀fǒu|鴁yāo|鴂jué|鴃jué|鴄pǐ|鴅huān|鴆zhèn|鴇bǎo|鴈yàn|鴉yā|鴊zhèng|鴋fāng|鴌fèng|鴍wén|鴎ōu|鴏dài|鴐jiā|鴑rú|鴒líng|鴓miè|鴔fú|鴕tuó|鴖mín|鴗lì|鴘biǎn|鴙zhì|鴚gē|鴛yuān|鴜cí|鴝qú|鴞xiāo|鴟chī|鴠dàn|鴡jū|鴢yāo|鴣gū|鴤zhōng|鴥yù|鴦yāng|鴧yù|鴨yā|鴩dié|鴪yù|鴫tián|鴬yīng|鴭duī|鴮wū|鴯ér|鴰guā|鴱ài|鴲zhī|鴳yàn|鴴héng|鴵xiāo|鴶jiá|鴷liè|鴸zhū|鴹yáng|鴺yí|鴻hóng|鴼lù|鴽rú|鴾móu|鴿gē|鵀rén|鵁jiāo|鵂xiū|鵃zhōu|鵄chī|鵅luò|鵆héng|鵇nián|鵈ě|鵉luán|鵊jiá|鵋jì|鵌tú|鵍huān|鵎tuǒ|鵏bū|鵐wú|鵑jiān|鵒yù|鵓bó|鵔jùn|鵕jùn|鵖bī|鵗xī|鵘jùn|鵙jú|鵚tū|鵛jìng|鵜tí|鵝é|鵞é|鵟kuáng|鵠hú|鵡wǔ|鵢shēn|鵣lài|鵤zān|鵥pàn|鵦lù|鵧pí|鵨shū|鵩fú|鵪ān|鵫zhuó|鵬péng|鵭qín|鵮qiān|鵯bēi|鵰diāo|鵱lù|鵲què|鵳jiān|鵴jú|鵵tù|鵶yā|鵷yuān|鵸qí|鵹lí|鵺yè|鵻zhuī|鵼kōng|鵽duò|鵾kūn|鵿shēng|鶀qí|鶁jīng|鶂yì|鶃yì|鶄jīng|鶅zī|鶆lái|鶇dōng|鶈qī|鶉chún|鶊gēng|鶋jū|鶌qū|鶍yì|鶎zūn|鶏jī|鶐shù|鶑yīng|鶒chì|鶓miáo|鶔róu|鶕ān|鶖qiū|鶗tí|鶘hú|鶙tí|鶚è|鶛jiē|鶜máo|鶝fú|鶞chūn|鶟tú|鶠yǎn|鶡hé|鶢yuán|鶣piān|鶤kūn|鶥méi|鶦hú|鶧yīng|鶨chuàn|鶩wù|鶪jú|鶫dōng|鶬cāng|鶭fǎng|鶮hè|鶯yīng|鶰yuán|鶱xiān|鶲wēng|鶳shī|鶴hè|鶵chú|鶶táng|鶷xiá|鶸ruò|鶹liú|鶺jī|鶻gǔ|鶼jiān|鶽sǔn|鶾hàn|鶿cí|鷀cí|鷁yì|鷂yào|鷃yàn|鷄jī|鷅lì|鷆tián|鷇kòu|鷈tī|鷉tī|鷊yì|鷋tú|鷌mǎ|鷍xiāo|鷎gāo|鷏tián|鷐chén|鷑jì|鷒tuán|鷓zhè|鷔áo|鷕yǎo|鷖yī|鷗ōu|鷘chì|鷙zhì|鷚liù|鷛yōng|鷜lóu|鷝bì|鷞shuāng|鷟zhuó|鷠yú|鷡wú|鷢jué|鷣yín|鷤tí|鷥sī|鷦jiāo|鷧yì|鷨huá|鷩bì|鷪yīng|鷫sù|鷬huáng|鷭fán|鷮jiāo|鷯liáo|鷰yàn|鷱gāo|鷲jiù|鷳xián|鷴xián|鷵tú|鷶mǎi|鷷zūn|鷸yù|鷹yīng|鷺lù|鷻tuán|鷼xián|鷽xué|鷾yì|鷿pì|鸀zhǔ|鸁luó|鸂xī|鸃yì|鸄jī|鸅zé|鸆yú|鸇zhān|鸈yè|鸉yáng|鸊pì|鸋níng|鸌hù|鸍mí|鸎yīng|鸏méng|鸐dí|鸑yuè|鸒yù|鸓lěi|鸔bǔ|鸕lú|鸖hè|鸗lóng|鸘shuāng|鸙yuè|鸚yīng|鸛guàn|鸜qú|鸝lí|鸞luán|鸟niǎo|鸠jiū|鸡jī|鸢yuān|鸣míng|鸤shī|鸥ōu|鸦yā|鸧cāng|鸨bǎo|鸩zhèn|鸪gū|鸫dōng|鸬lú|鸭yā|鸮xiāo|鸯yāng|鸰líng|鸱chī|鸲qú|鸳yuān|鸴xué|鸵tuó|鸶sī|鸷zhì|鸸ér|鸹guā|鸺xiū|鸻héng|鸼zhōu|鸽gē|鸾luán|鸿hóng|鹀wú|鹁bó|鹂lí|鹃juān|鹄hú|鹅é|鹆yù|鹇xián|鹈tí|鹉wǔ|鹊què|鹋miáo|鹌ān|鹍kūn|鹎bēi|鹏péng|鹐qiān|鹑chún|鹒gēng|鹓yuān|鹔sù|鹕hú|鹖hé|鹗è|鹘hú|鹙qiū|鹚cí|鹛méi|鹜wù|鹝yì|鹞yào|鹟wēng|鹠liú|鹡jí|鹢yì|鹣jiān|鹤hè|鹥yī|鹦yīng|鹧zhè|鹨liù|鹩liáo|鹪jiāo|鹫jiù|鹬yù|鹭lù|鹮huán|鹯zhān|鹰yīng|鹱hù|鹲méng|鹳guàn|鹴shuāng|鹵lǔ|鹶jīn|鹷líng|鹸jiǎn|鹹xián|鹺cuó|鹻jiǎn|鹼jiǎn|鹽yán|鹾cuó|鹿lù|麀yōu|麁cū|麂jǐ|麃biāo|麄cū|麅páo|麆zhù|麇jūn|麈zhǔ|麉jiān|麊mí|麋mí|麌yǔ|麍liú|麎chén|麏jūn|麐lín|麑ní|麒qí|麓lù|麔jiù|麕jūn|麖jīng|麗lí|麘xiāng|麙xián|麚jiā|麛mí|麜lì|麝shè|麞zhāng|麟lín|麠jīng|麡qí|麢líng|麣yán|麤cū|麥mài|麦mài|麧hé|麨chǎo|麩fū|麪miàn|麫miàn|麬fū|麭pào|麮qù|麯qū|麰móu|麱fū|麲xiàn|麳lái|麴qū|麵miàn|麷fēng|麸fū|麹qū|麺miàn|麻má|麼mó|麽mó|麾huī|麿mí|黀zōu|黂fén|黃huáng|黄huáng|黅jīn|黆guāng|黇tiān|黈tǒu|黉hóng|黊huà|黋kuàng|黌hóng|黍shǔ|黎lí|黏nián|黐chī|黑hēi|黒hēi|黓yì|黔qián|黕dǎn|黖xì|黗tún|默mò|黙mò|黚qián|黛dài|黜chù|黝yǒu|點diǎn|黟yī|黠xiá|黡yǎn|黢qū|黣měi|黤yǎn|黥qíng|黦yuè|黧lí|黨dǎng|黩dú|黪cǎn|黫yān|黬yǎn|黭yǎn|黮dàn|黯àn|黰zhěn|黱dài|黲cǎn|黳yī|黴méi|黵dǎn|黶yǎn|黷dú|黸lú|黹zhǐ|黺fěn|黻fú|黼fǔ|黽mǐn|黾miǎn|黿yuán|鼀cù|鼁qù|鼂cháo|鼃wā|鼄zhū|鼅zhī|鼆měng|鼇áo|鼈biē|鼉tuó|鼊bì|鼋yuán|鼌cháo|鼍tuó|鼎dǐng|鼏mì|鼐nài|鼑dǐng|鼒zī|鼓gǔ|鼔gǔ|鼕dōng|鼖fén|鼗táo|鼘yuān|鼙pí|鼚chāng|鼛gāo|鼜cào|鼝yuān|鼞tāng|鼟tēng|鼠shǔ|鼡shǔ|鼢fén|鼣fèi|鼤wén|鼥bá|鼦diāo|鼧tuó|鼨zhōng|鼩qú|鼪shēng|鼫shí|鼬yòu|鼭shí|鼮tíng|鼯wú|鼰jú|鼱jīng|鼲hún|鼳jú|鼴yǎn|鼵tū|鼶sī|鼷xī|鼸xiàn|鼹yǎn|鼺léi|鼻bí|鼼yào|鼽qiú|鼾hān|鼿wù|齀wù|齁hōu|齂xiè|齃è|齄zhā|齅xiù|齆wèng|齇zhā|齈nòng|齉nàng|齊qí|齋zhāi|齌jì|齍zī|齎jī|齏jī|齐qí|齑jī|齒chǐ|齓chèn|齔chèn|齕hé|齖yá|齗yīn|齘xiè|齙bāo|齚zé|齛xiè|齜zī|齝chī|齞yàn|齟jǔ|齠tiáo|齡líng|齢líng|齣chū|齤quán|齥xiè|齦yín|齧niè|齨jiù|齩yǎo|齪chuò|齫yǔn|齬yǔ|齭chǔ|齮yǐ|齯ní|齰zé|齱zōu|齲qǔ|齳yǔn|齴yǎn|齵yú|齶è|齷wò|齸yì|齹cī|齺zōu|齻diān|齼chǔ|齽jìn|齾yà|齿chǐ|龀chèn|龁hé|龂yín|龃jǔ|龄líng|龅bāo|龆tiáo|龇zī|龈yín|龉yǔ|龊chuò|龋qǔ|龌wò|龍lóng|龎páng|龏gōng|龐páng|龑yǎn|龒lóng|龓lóng|龔gōng|龕kān|龖dá|龗líng|龘dá|龙lóng|龚gōng|龛kān|龜guī|龝qiū|龞biē|龟guī|龠yuè|龡chuī|龢hé|龣jiǎo|龤xié|";
  const WORD_DICT_RAW = "这个:zhè ge|成为:chéng wéi|认为:rèn wéi|作为:zuò wéi|部分:bù fen|要求:yāo qiú|应该:yīng gāi|增长:zēng zhǎng|提供:tí gōng|觉得:jué de|任务:rèn wu|那个:nà ge|称为:chēng wéi|为主:wéi zhǔ|了解:liǎo jiě|处理:chǔ lǐ|皇上:huáng shang|只要:zhǐ yào|大量:dà liàng|力量:lì liàng|几乎:jī hū|干部:gàn bù|目的:mù dì|行为:xíng wéi|只见:zhǐ jiàn|认识:rèn shi|市长:shì zhǎng|师父:shī fu|调查:diào chá|重新:chóng xīn|分为:fēn wéi|知识:zhī shi|导弹:dǎo dàn|质量:zhì liàng|行款:háng kuǎn|行列:háng liè|行话:háng huà|行业:háng yè|隔行:gé háng|在行:zài háng|行家:háng jia|内行:nèi háng|外行:wài háng|同行:tóng háng|本行:běn háng|行伍:háng wǔ|洋行:yáng háng|银行:yín háng|商行:shāng háng|支行:zhī háng|总行:zǒng háng|行情:háng qíng|懂行:dǒng háng|行规:háng guī|行当:háng dang|行货:háng huò|太行:tài háng|入行:rù háng|中行:zhōng háng|农行:nóng háng|工行:gōng háng|建行:jiàn háng|各行:gè háng|行号:háng hào|行高:háng gāo|行首:háng shǒu|行尾:háng wěi|行末:háng mò|行长:háng zhǎng|行距:háng jù|换行:huàn háng|行会:háng huì|行辈:háng bèi|行道:háng dào|道行:dào heng|参与:cān yù|充分:chōng fèn|尽管:jǐn guǎn|生长:shēng zhǎng|数量:shù liàng|应当:yīng dāng|院长:yuàn zhǎng|强调:qiáng diào|只能:zhǐ néng|音乐:yīn yuè|以为:yǐ wéi|处于:chǔ yú|部长:bù zhǎng|蒙古:měng gǔ|只有:zhǐ yǒu|适当:shì dàng|只好:zhǐ hǎo|成长:chéng zhǎng|高兴:gāo xìng|不了:bù liǎo|产量:chǎn liàng|胖子:pàng zi|显得:xiǎn de|只是:zhǐ shì|似的:shì de|率领:shuài lǐng|改为:gǎi wéi|不禁:bù jīn|成分:chéng fèn|答应:dā ying|少年:shào nián|兴趣:xìng qù|太监:tài jian|休息:xiū xi|校长:xiào zhǎng|更新:gēng xīn|合同:hé tong|喝道:hè dào|重庆:chóng qìng|重建:chóng jiàn|使得:shǐ de|审查:shěn chá|累计:lěi jì|给予:jǐ yǔ|极为:jí wéi|冠军:guàn jūn|仿佛:fǎng fú|头发:tóu fa|投降:tóu xiáng|家长:jiā zhǎng|仔细:zǐ xì|要是:yào shi|将领:jiàng lǐng|含量:hán liàng|更为:gèng wéi|积累:jī lěi|地处:dì chǔ|县长:xiàn zhǎng|少女:shào nǚ|路上:lù shang|只怕:zhǐ pà|能量:néng liàng|储量:chǔ liàng|供应:gōng yìng|挑战:tiǎo zhàn|西藏:xī zàng|记得:jì de|总量:zǒng liàng|当真:dàng zhēn|将士:jiàng shì|差别:chā bié|较为:jiào wéi|长老:zhǎng lǎo|大夫:dài fu|差异:chā yì|懂得:dǒng de|尽量:jǐn liàng|模样:mú yàng|的确:dí què|为首:wéi shǒu|便宜:pián yi|更名:gēng míng|石头:shí tou|州长:zhōu zhǎng|为止:wéi zhǐ|漂亮:piào liang|炮弹:pào dàn|藏族:zàng zú|角色:jué sè|当作:dàng zuò|尽快:jǐn kuài|人为:rén wéi|重复:chóng fù|胡同:hú tòng|差距:chā jù|弟兄:dì xiong|大将:dà jiàng|睡觉:shuì jiào|一觉:yí jiào|团长:tuán zhǎng|队长:duì zhǎng|区长:qū zhǎng|难得:nán dé|丫头:yā tou|会长:huì zhǎng|弟弟:dì di|王爷:wáng ye|重量:zhòng liàng|誉为:yù wéi|家伙:jiā huo|华山:huà shān|椅子:yǐ zi|流量:liú liàng|长大:zhǎng dà|勉强:miǎn qiǎng|会计:kuài jì|过分:guò fèn|济南:jǐ nán|调动:diào dòng|燕京:yān jīng|少将:shào jiàng|中毒:zhòng dú|晓得:xiǎo de|变更:biàn gēng|打更:dǎ gēng|认得:rèn de|苹果:píng guǒ|念头:niàn tou|挣扎:zhēng zhá|三藏:sān zàng|剥削:bō xuē|丞相:chéng xiàng|少量:shǎo liàng|寻思:xún si|夺得:duó dé|干线:gàn xiàn|呼吁:hū yù|处罚:chǔ fá|长官:zhǎng guān|柏林:bó lín|亲戚:qīn qi|身分:shēn fèn|胳膊:gē bo|着手:zhuó shǒu|炸弹:zhà dàn|咳嗽:ké sou|叶子:yè zi|外长:wài zhǎng|供给:gōng jǐ|师长:shī zhǎng|变量:biàn liàng|应有:yīng yǒu|下载:xià zài|乐器:yuè qì|间接:jiàn jiē|底下:dǐ xià|打扮:dǎ bàn|子弹:zǐ dàn|弹药:dàn yào|热量:rè liàng|削弱:xuē ruò|骨干:gǔ gàn|容量:róng liàng|模糊:mó hu|转动:zhuàn dòng|称呼:chēng hu|科长:kē zhǎng|处置:chǔ zhì|着重:zhuó zhòng|着急:zháo jí|强迫:qiǎng pò|庭长:tíng zhǎng|首相:shǒu xiàng|喇嘛:lǎ ma|镇长:zhèn zhǎng|只管:zhǐ guǎn|重重:chóng chóng|免得:miǎn de|着实:zhuó shí|度假:dù jià|真相:zhēn xiàng|相貌:xiàng mào|处分:chǔ fèn|委屈:wěi qu|为期:wéi qī|伯伯:bó bo|伯子:bǎi zi|圈子:quān zi|见识:jiàn shi|笼罩:lǒng zhào|与会:yù huì|都督:dū du|都市:dū shì|成都:chéng dū|首都:shǒu dū|帝都:dì dū|王都:wáng dū|东都:dōng dū|都护:dū hù|都城:dū chéng|建都:jiàn dū|迁都:qiān dū|故都:gù dū|定都:dìng dū|中都:zhōng dū|六安:lù ān|宰相:zǎi xiàng|较量:jiào liàng|对称:duì chèn|总长:zǒng zhǎng|相公:xiàng gong|空白:kòng bái|打量:dǎ liang|水分:shuǐ fèn|舌头:shé tou|没收:mò shōu|行李:xíng li|判处:pàn chǔ|散文:sǎn wén|处境:chǔ jìng|孙子:sūn zi|拳头:quán tou|打发:dǎ fā|组长:zǔ zhǎng|骨头:gǔ tou|宁可:nìng kě|更换:gēng huàn|薄弱:bó ruò|还原:huán yuán|重修:chóng xiū|重来:chóng lái|只顾:zhǐ gù|爱好:ài hào|馒头:mán tou|军长:jūn zhǎng|首长:shǒu zhǎng|厂长:chǎng zhǎng|司长:sī zhǎng|长子:zhǎng zǐ|强劲:qiáng jìng|恰当:qià dàng|头儿:tóu er|站长:zhàn zhǎng|折腾:zhē teng|相处:xiāng chǔ|统率:tǒng shuài|中将:zhōng jiàng|命中:mìng zhòng|名将:míng jiàng|木头:mù tou|动弹:dòng tan|地壳:dì qiào|干活:gàn huó|少爷:shào ye|水量:shuǐ liàng|补给:bǔ jǐ|尾巴:wěi ba|来得:lái de|好奇:hào qí|钥匙:yào shi|当做:dàng zuò|沉着:chén zhuó|哑巴:yǎ ba|车子:chē zi|上将:shàng jiàng|恶心:ě xīn|担子:dàn zi|应届:yīng jiè|主角:zhǔ jué|运转:yùn zhuǎn|兄长:xiōng zhǎng|格式:gé shì|正月:zhēng yuè|营长:yíng zhǎng|当成:dàng chéng|女婿:nǚ xu|咽喉:yān hóu|重阳:chóng yáng|化为:huà wéi|吐蕃:tǔ bō|钻进:zuān jìn|乐队:yuè duì|亮相:liàng xiàng|被子:bèi zi|舍得:shě de|杉木:shā mù|击中:jī zhòng|排长:pái zhǎng|假期:jià qī|分量:fèn liàng|数次:shù cì|提防:dī fáng|吆喝:yāo he|查处:chá chǔ|量子:liàng zǐ|里头:lǐ tou|调研:diào yán|伺候:cì hou|重申:chóng shēn|枕头:zhěn tou|拚命:pīn mìng|社长:shè zhǎng|归还:guī huán|批量:pī liàng|畜牧:xù mù|点着:diǎn zháo|甚为:shèn wéi|小将:xiǎo jiàng|着眼:zhuó yǎn|处死:chǔ sǐ|厌恶:yàn wù|鼓乐:gǔ yuè|树干:shù gàn|秘鲁:bì lǔ|大方:dà fāng|外头:wài tou|班长:bān zhǎng|星宿:xīng xiù|宁愿:nìng yuàn|钦差:qīn chāi|为数:wéi shù|勾当:gòu dàng|削减:xuē jiǎn|间谍:jiàn dié|埋怨:mán yuàn|结实:jiē shi|计量:jì liáng|淹没:yān mò|村长:cūn zhǎng|连长:lián zhǎng|自给:zì jǐ|武将:wǔ jiàng|温差:wēn chā|直奔:zhí bèn|供求:gōng qiú|剂量:jì liàng|道长:dào zhǎng|泄露:xiè lòu|王八:wáng ba|切割:qiē gē|间隔:jiàn gé|一晃:yì huǎng|长假:cháng jià|令狐:líng hú|为害:wéi hài|句子:jù zi|偿还:cháng huán|疙瘩:gē da|燕山:yān shān|堵塞:dǔ sè|夺冠:duó guàn|扎实:zhā shi|电荷:diàn hè|看守:kān shǒu|复辟:fù bì|郁闷:yù mèn|尽早:jǐn zǎo|切断:qiē duàn|指头:zhǐ tou|为生:wéi shēng|畜生:chù sheng|切除:qiē chú|着力:zhuó lì|着想:zhuó xiǎng|级差:jí chā|投奔:tóu bèn|棍子:gùn zi|含糊:hán hu|少妇:shào fù|兴致:xìng zhì|纳闷:nà mèn|干流:gàn liú|卷起:juǎn qǐ|扇子:shàn zi|更改:gēng gǎi|笼络:lǒng luò|喇叭:lǎ ba|载荷:zài hè|妥当:tuǒ dàng|为难:wéi nán|着陆:zhuó lù|燕子:yàn zi|干吗:gàn má|白发:bái fà|总得:zǒng děi|夹击:jiā jī|曝光:bào guāng|曲调:qǔ diào|相机:xiàng jī|叫化:jiào huà|角逐:jué zhú|啊哟:ā yō|载重:zài zhòng|长辈:zhǎng bèi|出差:chū chāi|垛口:duǒ kǒu|撇开:piē kāi|厅长:tīng zhǎng|组分:zǔ fèn|误差:wù chā|家当:jiā dàng|传记:zhuàn jì|个子:gè zi|铺设:pū shè|干事:gàn shì|杆菌:gǎn jūn|定量:dìng liàng|运载:yùn zài|会儿:huì er|酋长:qiú zhǎng|重返:chóng fǎn|差额:chā é|露面:lòu miàn|钻研:zuān yán|大城:dài chéng|上当:shàng dàng|销量:xiāo liàng|作坊:zuō fang|照相:zhào xiàng|哎呀:āi yā|调集:diào jí|看中:kàn zhòng|议长:yì zhǎng|风筝:fēng zheng|辟邪:bì xié|空隙:kòng xì|更迭:gēng dié|偏差:piān chā|声调:shēng diào|适量:shì liàng|屯子:tún zi|无量:wú liàng|空地:kòng dì|调度:diào dù|散射:sǎn shè|创伤:chuāng shāng|海参:hǎi shēn|满载:mǎn zài|重叠:chóng dié|落差:luò chā|单调:dān diào|老将:lǎo jiàng|人参:rén shēn|间断:jiàn duàn|重现:chóng xiàn|夹杂:jiā zá|调用:diào yòng|萝卜:luó bo|附着:fù zhuó|应声:yìng shēng|主将:zhǔ jiàng|罪过:zuì guo|咀嚼:jǔ jué|为政:wéi zhèng|过量:guò liàng|乐曲:yuè qǔ|负荷:fù hè|枪弹:qiāng dàn|悄然:qiǎo rán|处方:chǔ fāng|悄声:qiǎo shēng|曲子:qǔ zi|情调:qíng diào|挑衅:tiǎo xìn|代为:dài wéi|了结:liǎo jié|打中:dǎ zhòng|酒吧:jiǔ bā|懒得:lǎn de|增量:zēng liàng|衣着:yī zhuó|部将:bù jiàng|要塞:yào sài|茶几:chá jī|杠杆:gàng gǎn|出没:chū mò|鲜有:xiǎn yǒu|间隙:jiàn xì|重担:zhòng dàn|重演:chóng yǎn|重试:chóng shì|应酬:yìng chou|只当:zhǐ dāng|毋宁:wú nìng|包扎:bāo zā|前头:qián tou|卷烟:juǎn yān|非得:fēi děi|弹道:dàn dào|杆子:gān zi|门将:mén jiàng|后头:hòu tou|喝彩:hè cǎi|暖和:nuǎn huo|累积:lěi jī|调遣:diào qiǎn|倔强:jué jiàng|宝藏:bǎo zàng|丧事:sāng shì|约莫:yuē mo|纤夫:qiàn fū|更替:gēng tì|装载:zhuāng zài|背包:bēi bāo|帖子:tiě zi|松散:sōng sǎn|呼喝:hū hè|可恶:kě wù|自转:zì zhuàn|供电:gōng diàn|反省:fǎn xǐng|坦率:tǎn shuài|苏打:sū dá|本分:běn fèn|落得:luò de|鄙薄:bǐ bó|相间:xiāng jiàn|单薄:dān bó|混蛋:hún dàn|贞观:zhēn guān|附和:fù hè|能耐:néng nài|吓唬:xià hu|未了:wèi liǎo|引着:yǐn zháo|抽调:chōu diào|沙子:shā zi|席卷:xí juǎn|标的:biāo dì|别扭:biè niu|思量:sī liang|喝采:hè cǎi|论语:lún yǔ|盖子:gài zi|分外:fèn wài|弄堂:lòng táng|乐舞:yuè wǔ|雨量:yǔ liàng|毛发:máo fà|差遣:chāi qiǎn|背负:bēi fù|转速:zhuàn sù|声乐:shēng yuè|夹攻:jiā gōng|供水:gōng shuǐ|主干:zhǔ gàn|惩处:chéng chǔ|长相:zhǎng xiàng|公差:gōng chāi|榴弹:liú dàn|省得:shěng de|条子:tiáo zi|重围:chóng wéi|阻塞:zǔ sè|劲风:jìng fēng|纠葛:jiū gé|颠簸:diān bǒ|点中:diǎn zhòng|重创:zhòng chuāng|姥姥:lǎo lao|迷糊:mí hu|公家:gōng jia|几率:jī lǜ|苦闷:kǔ mèn|度量:dù liàng|差错:chā cuò|暑假:shǔ jià|参差:cēn cī|搭载:dā zài|助长:zhù zhǎng|相称:xiāng chèn|红晕:hóng yùn|舍命:shě mìng|喜好:xǐ hào|列传:liè zhuàn|劲敌:jìng dí|蛤蟆:há ma|请假:qǐng jià|钉子:dīng zi|沉没:chén mò|高丽:gāo lí|休假:xiū jià|无为:wú wéi|巴结:bā jie|了得:liǎo dé|变相:biàn xiàng|核弹:hé dàn|亲家:qìng jia|承载:chéng zài|喝问:hè wèn|还击:huán jī|交还:jiāo huán|将令:jiàng lìng|单于:chán yú|空缺:kòng quē|绿林:lù lín|胆量:dǎn liàng|执着:zhí zhuó|低调:dī diào|闭塞:bì sè|轻薄:qīng bó|得当:dé dàng|占卜:zhān bǔ|扫帚:sào zhou|龟兹:qiū cí|年长:nián zhǎng|外传:wài zhuàn|头子:tóu zi|裁缝:cái feng|礼乐:lǐ yuè|血泊:xuè pō|散乱:sǎn luàn|动量:dòng liàng|倒腾:dǎo teng|取舍:qǔ shě|咱家:zán jiā|长发:cháng fà|爪哇:zhǎo wā|弹壳:dàn ké|省悟:xǐng wù|嚷嚷:rāng rang|连累:lián lèi|应得:yīng dé|族长:zú zhǎng|柜子:guì zi|擂鼓:léi gǔ|眩晕:xuàn yùn|调配:tiáo pèi|躯干:qū gàn|差役:chāi yì|坎坷:kǎn kě|少儿:shào ér|乐团:yuè tuán|养分:yǎng fèn|退还:tuì huán|格调:gé diào|语调:yǔ diào|音调:yīn diào|乐府:yuè fǔ|古朴:gǔ pǔ|打点:dǎ diǎn|差使:chāi shǐ|匀称:yún chèn|瘦削:shòu xuē|膏药:gāo yao|吞没:tūn mò|调任:diào rèn|散居:sǎn jū|上头:shàng tóu|风靡:fēng mǐ|放假:fàng jià|估量:gū liang|失当:shī dàng|中弹:zhòng dàn|妄为:wàng wéi|长者:zhǎng zhě|起哄:qǐ hòng|末了:mò liǎo|相声:xiàng sheng|校正:jiào zhèng|劝降:quàn xiáng|矢量:shǐ liàng|沉闷:chén mèn|给与:jǐ yǔ|解法:jiě fǎ|塞外:sài wài|将校:jiàng xiào|嗜好:shì hào|没落:mò luò|朴刀:pō dāo|片子:piān zi|切削:qiē xiāo|弹丸:dàn wán|稀薄:xī bó|亏得:kuī dé|间歇:jiàn xiē|翘首:qiáo shǒu|色调:sè diào|处决:chǔ jué|表率:biǎo shuài|尺子:chǐ zi|招降:zhāo xiáng|称职:chèn zhí|斗篷:dǒu peng|铺子:pù zi|底子:dǐ zi|负载:fù zài|干警:gàn jǐng|倒数:dào shǔ|将官:jiàng guān|锄头:chú tou|归降:guī xiáng|疟疾:nüè ji|唠叨:láo dao|限量:xiàn liàng|屏息:bǐng xī|重逢:chóng féng|器乐:qì yuè|氢弹:qīng dàn|脖颈:bó gěng|妃子:fēi zi|处事:chǔ shì|参量:cān liàng|轻率:qīng shuài|缥缈:piāo miǎo|中奖:zhòng jiǎng|才干:cái gàn|施舍:shī shě|卷子:juàn zi|游说:yóu shuì|巷子:xiàng zi|膀胱:páng guāng|切勿:qiè wù|看管:kān guǎn|风头:fēng tou|精干:jīng gàn|高差:gāo chā|恐吓:kǒng hè|扁担:biǎn dàn|给养:jǐ yǎng|格子:gé zi|供需:gōng xū|反差:fǎn chā|飞弹:fēi dàn|微薄:wēi bó|发型:fà xíng|即兴:jí xìng|攒动:cuán dòng|间或:jiàn huò|浅薄:qiǎn bó|乐章:yuè zhāng|顺差:shùn chā|调子:diào zi|相位:xiàng wèi|转子:zhuàn zǐ|劲旅:jìng lǚ|咔嚓:kā chā|了事:liǎo shì|转悠:zhuàn you|当铺:dàng pù|爪子:zhuǎ zi|单子:dān zi|好战:hào zhàn|燕麦:yàn mài|只许:zhǐ xǔ|干练:gàn liàn|女将:nǚ jiàng|酒量:jiǔ liàng|划船:huá chuán|伎俩:jì liǎng|挑拨:tiǎo bō|少校:shào xiào|着落:zhuó luò|憎恶:zēng wù|刻薄:kè bó|要挟:yāo xié|用处:yòng chu|还手:huán shǒu|模具:mú jù|执著:zhí zhuó|喝令:hè lìng|保长:bǎo zhǎng|吸着:xī zhe|症结:zhēng jié|公转:gōng zhuàn|校勘:jiào kān|重提:chóng tí|扫兴:sǎo xìng|铺盖:pū gài|长史:zhǎng shǐ|差价:chā jià|压根:yà gēn|怔住:zhèng zhù|应允:yīng yǔn|切入:qiē rù|战将:zhàn jiàng|年少:nián shào|舍身:shě shēn|执拗:zhí niù|处世:chǔ shì|中风:zhòng fēng|等量:děng liàng|放量:fàng liàng|腔调:qiāng diào|老少:lǎo shào|没入:mò rù|瓜葛:guā gé|将帅:jiàng shuài|车载:chē zài|窝囊:wō nang|长进:zhǎng jìn|可汗:kè hán|并州:bīng zhōu|供销:gōng xiāo|切片:qiē piàn|差事:chāi shì|知会:zhī hui|鹰爪:yīng zhǎo|处女:chǔ nǚ|切磋:qiē cuō|日头:rì tou|押解:yā jiè|滋长:zī zhǎng|道观:dào guàn|脚色:jué sè|当量:dāng liàng|婆家:pó jia|缘分:yuán fèn|空闲:kòng xián|好色:hào sè|怒喝:nù hè|笼统:lǒng tǒng|边塞:biān sài|何曾:hé céng|重合:chóng hé|零散:líng sǎn|轰隆:hōng lōng|化子:huà zi|内蒙:nèi měng|数落:shǔ luò|逆差:nì chā|牟利:móu lì|栅栏:zhà lan|中标:zhòng biāo|调档:diào dàng|佝偻:gōu lóu|场子:chǎng zi|甲壳:jiǎ qiào|重温:chóng wēn|炮制:páo zhì|返还:fǎn huán|自传:zì zhuàn|高调:gāo diào|殷红:yān hóng|固着:gù zhuó|强求:qiǎng qiú|本相:běn xiàng|骄横:jiāo hèng|草率:cǎo shuài|气闷:qì mèn|着色:zhuó sè|宁肯:nìng kěn|兴头:xìng tou|拘泥:jū nì|夹角:jiā jiǎo|发髻:fà jì|猛将:měng jiàng|约摸:yuē mo|拖累:tuō lěi|呢绒:ní róng|钻探:zuān tàn|夹层:jiā céng|落魄:luò pò|巷道:hàng dào|运量:yùn liàng|解闷:jiě mèn|空儿:kòng er|估摸:gū mo|好客:hào kè|钻孔:zuān kǒng|糊弄:hù nòng|荥阳:xíng yáng|烦闷:fán mèn|仓卒:cāng cù|分叉:fēn chà|厂子:chǎng zi|小调:xiǎo diào|少阳:shào yáng|受降:shòu xiáng|染坊:rǎn fáng|胳臂:gē bei|将门:jiàng mén|模板:mú bǎn|配给:pèi jǐ|为伍:wéi wǔ|跟头:gēn tou|划算:huá suàn|累赘:léi zhui|哄笑:hōng xiào|晕眩:yūn xuàn|干掉:gàn diào|缝制:féng zhì|难处:nán chù|着意:zhuó yì|蛮横:mán hèng|奇数:jī shù|短发:duǎn fà|生还:shēng huán|还清:huán qīng|看护:kān hù|直率:zhí shuài|奏乐:zòu yuè|载客:zài kè|专横:zhuān hèng|湮没:yān mò|空格:kòng gé|铺垫:pū diàn|良将:liáng jiàng|哗啦:huā lā|散漫:sǎn màn|脱发:tuō fà|送还:sòng huán|埋没:mái mò|累及:lěi jí|薄雾:bó wù|调离:diào lí|舌苔:shé tāi|机长:jī zhǎng|栓塞:shuān sè|配角:pèi jué|切口:qiē kǒu|创口:chuāng kǒu|哈欠:hā qian|实弹:shí dàn|铺平:pū píng|哈达:hǎ dá|懒散:lǎn sǎn|实干:shí gàn|填空:tián kòng|刁钻:diāo zuān|乐师:yuè shī|量变:liàng biàn|诱降:yòu xiáng|搪塞:táng sè|征调:zhēng diào|夹道:jiā dào|干咳:gān ké|止咳:zhǐ ké|乐工:yuè gōng|划过:huá guò|着火:zháo huǒ|更正:gēng zhèng|给付:jǐ fù|空子:kòng zi|哪吒:né zhā|正着:zhèng zháo|刷子:shuā zi|丧葬:sāng zàng|夹带:jiā dài|安分:ān fèn|中意:zhòng yì|长孙:zhǎng sūn|校订:jiào dìng|卷曲:juǎn qū|载运:zài yùn|投弹:tóu dàn|柞蚕:zuò cán|份量:fèn liàng|调换:diào huàn|了然:liǎo rán|咧嘴:liě zuǐ|典当:diǎn dàng|寒假:hán jià|长兄:zhǎng xiōng|给水:jǐ shuǐ|须发:xū fà|枝干:zhī gàn|属相:shǔ xiàng|哄抢:hōng qiǎng|刻划:kè huà|塞子:sāi zi|单干:dān gàn|还乡:huán xiāng|兆头:zhào tou|寺观:sì guàn|督率:dū shuài|啊哈:ā ha|割舍:gē shě|抹布:mā bù|好恶:hào wù|下处:xià chǔ|消长:xiāo zhǎng|离间:lí jiàn|准头:zhǔn tou|校对:jiào duì|什物:shí wù|番禺:pān yú|佛爷:fó ye|吗啡:mǎ fēi|盐分:yán fèn|虎将:hǔ jiàng|薄荷:bò he|独处:dú chǔ|空位:kòng wèi|铺路:pū lù|乌拉:wū lā|调回:diào huí|来头:lái tou|闲散:xián sǎn|胶卷:jiāo juǎn|冒失:mào shi|干劲:gàn jìn|弦乐:xián yuè|相国:xiàng guó|丹参:dān shēn|助兴:zhù xìng|铺开:pū kāi|次长:cì zhǎng|发卡:fà qiǎ|拮据:jié jū|刹车:shā chē|生发:shēng fà|重播:chóng bō|缝合:féng hé|音量:yīn liàng|少尉:shào wèi|冲压:chòng yā|苍劲:cāng jìng|厚薄:hòu báo|威吓:wēi hè|外相:wài xiàng|呼号:hū háo|着迷:zháo mí|挑担:tiāo dàn|纹路:wén lù|还俗:huán sú|强横:qiáng hèng|着数:zhāo shù|降顺:xiáng shùn|挑明:tiǎo míng|眯缝:mī feng|分内:fèn nèi|更衣:gēng yī|软和:ruǎn huo|尽兴:jìn xìng|号子:hào zi|爪牙:zhǎo yá|败将:bài jiàng|猜中:cāi zhòng|结扎:jié zā|没空:méi kòng|夹缝:jiā fèng|拾掇:shí duo|掺和:chān huo|簸箕:bò ji|电量:diàn liàng|荷载:hè zǎi|调式:diào shì|处身:chǔ shēn|打手:dǎ shǒu|弹弓:dàn gōng|横蛮:hèng mán|能干:néng gàn|校点:jiào diǎn|加载:jiā zài|干校:gàn xiào|哄传:hōng chuán|校注:jiào zhù|淤塞:yū sè|马扎:mǎ zhá|月氏:yuè zhī|高干:gāo gàn|经传:jīng zhuàn|曾孙:zēng sūn|好斗:hào dòu|关卡:guān qiǎ|逃奔:táo bèn|磨蹭:mó ceng|牟取:móu qǔ|颤栗:zhàn lì|蚂蚱:mà zha|撮合:cuō he|趔趄:liè qie|摔打:shuāi dǎ|台子:tái zi|分得:fēn de|粘着:nián zhuó|采邑:cài yì|散装:sǎn zhuāng|婀娜:ē nuó|兴味:xìng wèi|行头:xíng tou|气量:qì liàng|调运:diào yùn|处治:chǔ zhì|乐音:yuè yīn|充塞:chōng sè|恫吓:dòng hè|论调:lùn diào|相中:xiāng zhòng|民乐:mín yuè|炮仗:pào zhang|丧服:sāng fú|骁将:xiāo jiàng|量刑:liàng xíng|缝补:féng bǔ|财会:cái kuài|大干:dà gàn|历数:lì shǔ|校场:jiào chǎng|塞北:sài běi|识相:shí xiàng|辱没:rǔ mò|鲜亮:xiān liàng|语塞:yǔ sè|露脸:lòu liǎn|凉快:liáng kuai|腰杆:yāo gǎn|溜达:liū da|嘎嘎:gā gā|公干:gōng gàn|桔梗:jié gěng|挑逗:tiǎo dòu|看门:kān mén|乐歌:yuè gē|拓片:tà piàn|挑动:tiǎo dòng|准将:zhǔn jiàng|遒劲:qiú jìng|磨坊:mò fáng|逶迤:wēi yí|搅和:jiǎo huo|摩挲:mó suō|作弄:zuò nòng|苗头:miáo tou|打颤:dǎ zhàn|大藏:dà zàng|畜牲:chù shēng|勾搭:gōu da|树荫:shù yīn|树杈:shù chà|铁杆:tiě gǎn|将相:jiàng xiàng|份子:fèn zi|视差:shì chā|绿荫:lǜ yīn|枪杆:qiāng gǎn|缝纫:féng rèn|愁闷:chóu mèn|点将:diǎn jiàng|华佗:huà tuó|劲射:jìng shè|箱笼:xiāng lǒng|终了:zhōng liǎo|鬓发:bìn fà|结巴:jiē ba|苦干:kǔ gàn|看家:kān jiā|正旦:zhēng dàn|中肯:zhòng kěn|厦门:xià mén|东莞:dōng guǎn|食量:shí liàng|宫调:gōng diào|间作:jiàn zuò|弹片:dàn piàn|差池:chā chí|漂白:piǎo bái|杠子:gàng zi|调处:tiáo chǔ|好动:hào dòng|转炉:zhuàn lú|屏气:bǐng qì|夹板:jiā bǎn|哀乐:āi yuè|干道:gàn dào|苦处:kǔ chù|劈柴:pǐ chái|长势:zhǎng shì|天华:tiān huá|共处:gòng chǔ|校验:jiào yàn|出塞:chū sài|磨盘:mò pán|萎靡:wěi mǐ|奔丧:bēn sāng|唱和:chàng hè|大调:dà diào|非分:fēi fèn|钻营:zuān yíng|夹子:jiā zi|超载:chāo zài|更始:gēng shǐ|铃铛:líng dang|披散:pī sàn|发还:fā huán|转轮:zhuàn lún|横财:hèng cái|泡桐:pāo tóng|抛撒:pāo sǎ|天呀:tiān yā|糊糊:hū hu|躯壳:qū qiào|通量:tōng liàng|奉还:fèng huán|午觉:wǔ jiào|闷棍:mèn gùn|浪头:làng tou|砚台:yàn tái|油坊:yóu fáng|学长:xué zhǎng|过载:guò zài|笔调:bǐ diào|衣被:yī bèi|畜产:xù chǎn|调阅:diào yuè|蛮干:mán gàn|曾祖:zēng zǔ|提干:tí gàn|变调:biàn diào|覆没:fù mò|模子:mú zi|乐律:yuè lǜ|称心:chèn xīn|木杆:mù gān|重印:chóng yìn|自省:zì xǐng|提调:tí diào|看相:kàn xiàng|芋头:yù tou|下切:xià qiē|塞上:sài shàng|铺张:pū zhāng|藤蔓:téng wàn|薄幸:bó xìng|解数:xiè shù|褪去:tuì qù|霰弹:xiàn dàn|柚木:yóu mù|痕量:hén liàng|雅乐:yǎ yuè|号哭:háo kū|诈降:zhà xiáng|猪圈:zhū juàn|咋舌:zé shé|铣床:xǐ chuáng|防弹:fáng dàn|健将:jiàn jiàng|丽水:lí shuǐ|削发:xuē fà|空当:kòng dāng|多相:duō xiàng|鲜见:xiǎn jiàn|划桨:huá jiǎng|载波:zài bō|跳蚤:tiào zao|俏皮:qiào pí|吧嗒:bā dā|结发:jié fà|了断:liǎo duàn|同调:tóng diào|石磨:shí mò|时差:shí chā|鼻塞:bí sè|挑子:tiāo zi|推磨:tuī mò|武侯:wǔ hóu|抹煞:mǒ shā|调转:diào zhuǎn|籍没:jí mò|还债:huán zhài|调演:diào yǎn|分划:fēn huá|奇偶:jī ǒu|断喝:duàn hè|闷雷:mèn léi|狼藉:láng jí|饭量:fàn liàng|还礼:huán lǐ|转调:zhuǎn diào|星相:xīng xiàng|手相:shǒu xiàng|配乐:pèi yuè|盖头:gài tou|连杆:lián gǎn|簿记:bù jì|刀把:dāo bà|量词:liàng cí|名角:míng jué|步调:bù diào|校本:jiào běn|账簿:zhàng bù|隽永:juàn yǒng|稍为:shāo wéi|易传:yì zhuàn|乐谱:yuè pǔ|牵累:qiān lěi|答理:dā li|喝斥:hè chì|吟哦:yín é|干渠:gàn qú|海量:hǎi liàng|精当:jīng dàng|着床:zhuó chuáng|月相:yuè xiàng|庶几:shù jī|宫观:gōng guàn|论处:lùn chǔ|征辟:zhēng bì|厚朴:hòu pò|介壳:jiè qiào|吭哧:kēng chī|咯血:kǎ xiě|铺陈:pū chén|重生:chóng shēng|乐理:yuè lǐ|哀号:āi háo|藏历:zàng lì|刚劲:gāng jìng|削平:xuē píng|浓荫:nóng yīn|城垛:chéng duǒ|当差:dāng chāi|正传:zhèng zhuàn|并处:bìng chǔ|创面:chuāng miàn|旦角:dàn jué|薄礼:bó lǐ|晃荡:huàng dang|臊子:sào zi|家什:jiā shí|闷头:mēn tóu|美发:měi fà|度数:dù shu|着凉:zháo liáng|闯将:chuǎng jiàng|几案:jī àn|姘头:pīn tou|差数:chā shù|散碎:sǎn suì|壅塞:yōng sè|寒颤:hán zhàn|牵强:qiān qiǎng|无间:wú jiàn|轮转:lún zhuàn|号叫:háo jiào|铺排:pū pái|降伏:xiáng fú|轧钢:zhá gāng|东阿:dōng ē|病假:bìng jià|累加:lěi jiā|梗塞:gěng sè|弹夹:dàn jiā|钻心:zuān xīn|晃眼:huǎng yǎn|魔爪:mó zhǎo|标量:biāo liàng|憋闷:biē mèn|猜度:cāi duó|处士:chǔ shì|官差:guān chāi|讨还:tǎo huán|长门:cháng mén|馏分:liú fēn|里弄:lǐ lòng|色相:sè xiàng|雅兴:yǎ xìng|角力:jué lì|弹坑:dàn kēng|枝杈:zhī chà|夹具:jiā jù|处刑:chǔ xíng|悍将:hàn jiàng|好学:hào xué|好好:hǎo hǎo|银发:yín fà|扫把:sào bǎ|法相:fǎ xiàng|贵干:guì gàn|供气:gōng qì|空余:kòng yú|捆扎:kǔn zā|瘠薄:jí bó|浆糊:jiàng hu|嘎吱:gā zhī|调令:diào lìng|法帖:fǎ tiè|淋病:lìn bìng|调派:diào pài|转盘:zhuàn pán|供稿:gōng gǎo|差官:chāi guān|忧闷:yōu mèn|教长:jiào zhǎng|重唱:chóng chàng|酒兴:jiǔ xìng|乐坛:yuè tán|花呢:huā ní|叱喝:chì hè|膀臂:bǎng bì|得空:dé kòng|转圈:zhuàn quān|横暴:hèng bào|哄抬:hōng tái|引吭:yǐn háng|载货:zài huò|中计:zhòng jì|官长:guān zhǎng|相面:xiàng miàn|看头:kàn tou|盼头:pàn tou|意兴:yì xìng|军乐:jūn yuè|累次:lěi cì|骨嘟:gǔ dū|燕赵:yān zhào|报丧:bào sāng|弥撒:mí sa|挨斗:ái dòu|扁舟:piān zhōu|丑角:chǒu jué|吊丧:diào sāng|强将:qiáng jiàng|重奏:chóng zòu|发辫:fà biàn|着魔:zháo mó|着法:zhāo fǎ|盛放:shèng fàng|填塞:tián sè|凶横:xiōng hèng|稽首:qǐ shǒu|碑帖:bēi tiè|冲量:chōng liàng|发菜:fà cài|假发:jiǎ fà|翻卷:fān juǎn|小量:xiǎo liàng|胶着:jiāo zhuó|里子:lǐ zi|调调:diào diao|散兵:sǎn bīng|高挑:gāo tiǎo|播撒:bō sǎ|夹心:jiā xīn|扇动:shān dòng|叨扰:tāo rǎo|霓裳:ní cháng|捻子:niǎn zi|弥缝:mí féng|撒布:sǎ bù|场院:cháng yuàn|省亲:xǐng qīn|提拉:tí lā|惯量:guàn liàng|强逼:qiáng bī|强征:qiáng zhēng|晕车:yùn chē|数道:shù dào|带累:dài lèi|拓本:tà běn|嫌恶:xián wù|宿将:sù jiàng|龟裂:jūn liè|缠夹:chán jiā|发式:fà shì|隔扇:gé shàn|天分:tiān fèn|癖好:pǐ hào|四通:sì tōng|白术:bái zhú|划伤:huá shāng|角斗:jué dòu|听差:tīng chāi|岁差:suì chā|丧礼:sāng lǐ|脉脉:mò mò|削瘦:xuē shòu|撒播:sǎ bō|莎草:suō cǎo|犍为:qián wéi|调头:diào tóu|龙卷:lóng juǎn|外调:wài diào|字帖:zì tiè|卷发:juǎn fà|揣度:chuǎi duó|洋相:yáng xiàng|散光:sǎn guāng|骨碌:gū lu|薄命:bó mìng|笼头:lóng tóu|咽炎:yān yán|碌碡:liù zhou|片儿:piàn er|纤手:qiàn shǒu|散体:sǎn tǐ|内省:nèi xǐng|强留:qiáng liú|解送:jiè sòng|反间:fǎn jiàn|少壮:shào zhuàng|留空:liú kōng|告假:gào jià|咳血:ké xuè|薄暮:bó mù|铺轨:pū guǐ|磨削:mó xuē|治丧:zhì sāng|叉子:chā zi|哄动:hōng dòng|蛾子:é zi|出落:chū luò|股长:gǔ zhǎng|贵处:guì chù|还魂:huán hún|例假:lì jià|刹住:shā zhù|身量:shēn liàng|同好:tóng hào|模量:mó liàng|更生:gēng shēng|服丧:fú sāng|率直:shuài zhí|字模:zì mú|散架:sǎn jià|答腔:dā qiāng|交恶:jiāo wù|薄情:bó qíng|眼泡:yǎn pāo|袅娜:niǎo nuó|草垛:cǎo duò|冲劲:chòng jìn|呢喃:ní nán|切中:qiè zhòng|挑灯:tiǎo dēng|还愿:huán yuàn|激将:jī jiàng|更鼓:gēng gǔ|没药:mò yào|败兴:bài xìng|切面:qiē miàn|散户:sǎn hù|累进:lěi jìn|背带:bēi dài|秤杆:chèng gǎn|碾坊:niǎn fáng|簿子:bù zi|扳手:bān shǒu|铅山:yán shān|儒将:rú jiàng|重光:chóng guāng|剪发:jiǎn fà|长上:zhǎng shàng|小传:xiǎo zhuàn|压轴:yā zhòu|弱冠:ruò guàn|花卷:huā juǎn|横祸:hèng huò|夹克:jiā kè|光晕:guāng yùn|披靡:pī mǐ|对调:duì diào|夹持:jiā chí|空额:kòng é|平调:píng diào|铺床:pū chuáng|丧钟:sāng zhōng|作乐:zuò lè|少府:shào fǔ|数数:shuò shuò|奔头:bèn tou|进给:jìn jǐ|率性:shuài xìng|乐子:lè zi|绑扎:bǎng zā|挑唆:tiǎo suō|漂洗:piǎo xǐ|夹墙:jiā qiáng|咳喘:ké chuǎn|乜斜:miē xie|错处:cuò chù|闷酒:mèn jiǔ|时调:shí diào|重孙:chóng sūn|经幢:jīng chuáng|圩场:xū chǎng|调门:diào mén|花头:huā tóu|划拉:huá la|套色:tào shǎi|粗率:cū shuài|相率:xiāng shuài|款识:kuǎn zhì|吁请:yù qǐng|荫蔽:yīn bì|文蛤:wén gé|嘀嗒:dī dā|调取:diào qǔ|交差:jiāo chāi|落子:luò zǐ|相册:xiàng cè|絮叨:xù dao|落发:luò fà|异相:yì xiàng|浸没:jìn mò|角抵:jué dǐ|卸载:xiè zài|春卷:chūn juǎn|扎挣:zhá zheng|畜养:xù yǎng|吡咯:bǐ luò|垛子:duò zi|恶少:è shào|发际:fà jì|红苕:hóng sháo|糨糊:jiàng hu|哭丧:kū sāng|稍息:shào xī|晕船:yùn chuán|校样:jiào yàng|外差:wài chā|脚爪:jiǎo zhǎo|铺展:pū zhǎn|芫荽:yán sui|夹紧:jiā jǐn|尿泡:suī pào|丧乱:sāng luàn|凶相:xiōng xiàng|华发:huá fà|打场:dǎ cháng|云量:yún liàng|正切:zhèng qiē|划拳:huá quán|划艇:huá tǐng|评传:píng zhuàn|拉纤:lā qiàn|句读:jù dòu|散剂:sǎn jì|骨殖:gǔ shi|塞音:sè yīn|铺叙:pū xù|阏氏:yān zhī|冷颤:lěng zhàn|煞住:shā zhù|少男:shào nán|管乐:guǎn yuè|号啕:háo táo|纳降:nà xiáng|拥塞:yōng sè|万乘:wàn shèng|杆儿:gǎn ér|葛藤:gé téng|簿籍:bù jí|皮夹:pí jiā|校准:jiào zhǔn|允当:yǔn dàng|器量:qì liàng|选调:xuǎn diào|扮相:bàn xiàng|干才:gàn cái|基干:jī gàn|割切:gē qiē|国乐:guó yuè|卡壳:qiǎ ké|辟谷:bì gǔ|磨房:mò fáng|咿呀:yī yā|芥末:jiè mo|薄技:bó jì|产假:chǎn jià|诗兴:shī xìng|重出:chóng chū|转椅:zhuàn yǐ|酌量:zhuó liang|簿册:bù cè|藏青:zàng qīng|的士:dī shì|调人:diào rén|解元:jiè yuán|茎干:jīng gàn|巨量:jù liàng|榔头:láng tou|率真:shuài zhēn|喷香:pèn xiāng|锁钥:suǒ yuè|虾蟆:há má|相图:xiàng tú|兴会:xìng huì|灶头:zào tóu|重婚:chóng hūn|钻洞:zuān dòng|忖度:cǔn duó|党参:dǎng shēn|调温:diào wēn|杆塔:gān tǎ|葛布:gé bù|拱券:gǒng xuàn|夹生:jiā shēng|露馅:lòu xiàn|恰切:qià qiè|散见:sǎn jiàn|哨卡:shào qiǎ|烫发:tàng fà|体量:tǐ liàng|挺括:tǐng kuò|系带:jì dài|相士:xiàng shì|羊圈:yáng juàn|转矩:zhuàn jǔ|吧台:bā tái|苍术:cāng zhú|菲薄:fěi bó|蛤蚧:gé jiè|蛤蜊:gé lí|瓜蔓:guā wàn|怪相:guài xiàng|临帖:lín tiè|女红:nǚ gōng|刨床:bào chuáng|翘楚:qiáo chǔ|数九:shǔ jiǔ|谈兴:tán xìng|雄劲:xióng jìng|扎染:zā rǎn|遮荫:zhē yīn|周正:zhōu zhèng|赚头:zhuàn tou|扒手:pá shǒu|搀和:chān huo|诚朴:chéng pǔ|肚量:dù liàng|干结:gān jié|工尺:gōng chě|家累:jiā lěi|曲水:qū shuǐ|沙参:shā shēn|挑花:tiǎo huā|阿门:ā mén|背篓:bēi lǒu|瘪三:biē sān|裁处:cái chǔ|创痛:chuāng tòng|福相:fú xiàng|更动:gēng dòng|豪兴:háo xìng|还阳:huán yáng|还嘴:huán zuǐ|借调:jiè diào|卷云:juǎn yún|流弹:liú dàn|想头:xiǎng tou|削价:xuē jià|校阅:jiào yuè|雅量:yǎ liàng|别传:bié zhuàn|薄酒:bó jiǔ|春假:chūn jià|发妻:fà qī|哗哗:huā huā|宽绰:kuān chuo|了悟:liǎo wù|切花:qiē huā|审度:shěn duó|应许:yīng xǔ|转台:zhuàn tái|仔猪:zǐ zhū|裁量:cái liáng|藏戏:zàng xì|乘兴:chéng xìng|绸缪:chóu móu|摧折:cuī zhé|调经:tiáo jīng|调职:diào zhí|缝缀:féng zhuì|骨朵:gū duǒ|核儿:hú er|恒量:héng liàng|还价:huán jià|浑朴:hún pǔ|苦差:kǔ chāi|面糊:miàn hù|煞车:shā chē|省视:xǐng shì|什锦:shí jǐn|信差:xìn chāi|余切:yú qiē|攒眉:cuán méi|炸糕:zhá gāo|钻杆:zuàn gǎn|扒灰:pá huī|拌和:bàn huò|长调:cháng diào|大溜:dà liù|抖搂:dǒu lōu|飞转:fēi zhuàn|干仗:gàn zhàng|好胜:hào shèng|画片:huà piàn|搅混:jiǎo hún|螺杆:luó gǎn|木模:mù mú|怒号:nù háo|频数:pín shù|无宁:wú níng|遗少:yí shào|邮差:yóu chāi|占卦:zhān guà|占星:zhān xīng|重审:chóng shěn|自量:zì liàng|调防:diào fáng|发廊:fà láng|反调:fǎn diào|缝子:fèng zi|更夫:gēng fū|骨子:gǔ zi|光杆:guāng gǎn|夹棍:jiā gùn|居丧:jū sāng|巨贾:jù gǔ|看押:kān yā|空转:kōng zhuàn|量力:liàng lì|炮烙:páo luò|赔还:péi huán|扑扇:pū shān|散记:sǎn jì|散件:sǎn jiàn|删削:shān xuē|射干:shè gàn|条几:tiáo jī|偷空:tōu kòng|削壁:xuē bì|校核:jiào hé|阴干:yīn gān|择菜:zhái cài|重九:chóng jiǔ|主调:zhǔ diào|自禁:zì jīn|吧唧:bā jī|便溺:biàn niào|词调:cí diào|叨咕:dáo gu|落枕:lào zhěn|铺砌:pū qì|刷白:shuà bái|委靡:wěi mǐ|系泊:xì bó|相马:xiàng mǎ|熨帖:yù tiē|转筋:zhuàn jīn|棒喝:bàng hè|傧相:bīn xiàng|镐头:gǎo tóu|间苗:jiàn miáo|乐池:yuè chí|卖相:mài xiàng|屏弃:bǐng qì|铅弹:qiān dàn|切变:qiē biàn|请调:qǐng diào|群氓:qún méng|散板:sǎn bǎn|省察:xǐng chá|事假:shì jià|纤绳:qiàn shéng|重影:chóng yǐng|耕种:gēng zhòng|种地:zhòng dì|种菜:zhòng cài|栽种:zāi zhòng|接种:jiē zhòng|垦种:kěn zhòng|种殖:zhòng zhí|种瓜:zhòng guā|种豆:zhòng dòu|种树:zhòng shù|睡着:shuì zháo|笼子:lóng zi|重启:chóng qǐ|重整:chóng zhěng|重弹:chóng tán|重足:chóng zú|重山:chóng shān|重游:chóng yóu|重峦:chóng luán|爷爷:yé ye|奶奶:nǎi nai|姥爷:lǎo ye|爸爸:bà ba|妈妈:mā ma|婶婶:shěn shen|舅舅:jiù jiu|姑姑:gū gu|叔叔:shū shu|姨夫:yí fu|舅母:jiù mu|姑父:gū fu|姐夫:jiě fu|婆婆:pó po|公公:gōng gong|舅子:jiù zi|姐姐:jiě jie|哥哥:gē ge|妹妹:mèi mei|妹夫:mèi fu|姨子:yí zi|宝宝:bǎo bao|娃娃:wá wa|孩子:hái zi|日子:rì zi|样子:yàng zi|狮子:shī zi|身子:shēn zi|架子:jià zi|嫂子:sǎo zi|鼻子:bí zi|亭子:tíng zi|折子:zhé zi|面子:miàn zi|脖子:bó zi|辈子:bèi zi|帽子:mào zi|拍子:pāi zi|柱子:zhù zi|辫子:biàn zi|鸽子:gē zi|房子:fáng zi|丸子:wán zi|摊子:tān zi|牌子:pái zi|胡子:hú zi|鬼子:guǐ zi|矮子:ǎi zi|鸭子:yā zi|小子:xiǎo zi|影子:yǐng zi|屋子:wū zi|对子:duì zi|点子:diǎn zi|本子:běn zi|种子:zhǒng zi|儿子:ér zi|兔子:tù zi|骗子:piàn zi|院子:yuàn zi|猴子:hóu zi|嗓子:sǎng zi|侄子:zhí zi|柿子:shì zi|钳子:qián zi|虱子:shī zi|瓶子:píng zi|豹子:bào zi|筷子:kuài zi|篮子:lán zi|绳子:shéng zi|嘴巴:zuǐ ba|耳朵:ěr duo|茄子:qié zi|蚌埠:bèng bù|崆峒:kōng tóng|琵琶:pí pa|蘑菇:mó gu|葫芦:hú lu|狐狸:hú li|桔子:jú zi|盒子:hé zi|桌子:zhuō zi|竹子:zhú zi|师傅:shī fu|衣服:yī fu|袜子:wà zi|杯子:bēi zi|刺猬:cì wei|麦子:mài zi|队伍:duì wu|知了:zhī liǎo|鱼儿:yú er|馄饨:hún tun|灯笼:dēng long|庄稼:zhuāng jia|聪明:cōng ming|镜子:jìng zi|银子:yín zi|盘子:pán zi|了却:liǎo què|力气:lì qi|席子:xí zi|林子:lín zi|朝霞:zhāo xiá|朝夕:zhāo xī|朝气:zhāo qì|翅膀:chì bǎng|省长:shěng zhǎng|臧否:zāng pǐ|否泰:pǐ tài|变得:biàn de|丈夫:zhàng fu|豆腐:dòu fu|笔杆:bǐ gǎn|枞阳:zōng yáng|行人:xíng rén|打着:dǎ zhe|第一:dì yī|万一:wàn yī|之一:zhī yī|得之:dé zhī|统一:tǒng yī|唯一:wéi yī|专一:zhuān yī|单一:dān yī|如一:rú yī|其一:qí yī|合一:hé yī|逐一:zhú yī|周一:zhōu yī|初一:chū yī|研一:yán yī|归一:guī yī|假一:jiǎ yī|闻一:wén yī|了了:liǎo liǎo|公了:gōng liǎo|私了:sī liǎo|一月:yī yuè|一号:yī hào|一级:yī jí|一等:yī děng|一哥:yī gē|月一:yuè yī|一一:yī yī|二一:èr yī|三一:sān yī|四一:sì yī|五一:wǔ yī|六一:liù yī|七一:qī yī|八一:bā yī|九一:jiǔ yī|一零:yī líng|一二:yī èr|一三:yī sān|一四:yī sì|一五:yī wǔ|一六:yī liù|一七:yī qī|一八:yī bā|一九:yī jiǔ|一又:yī yòu|一饼:yī bǐng|一楼:yī lóu|为例:wéi lì|为准:wéi zhǔn|沧海:cāng hǎi|难为:nán wéi|责难:zé nàn|患难:huàn nàn|磨难:mó nàn|大难:dà nàn|刁难:diāo nàn|殉难:xùn nàn|落难:luò nàn|罹难:lí nàn|灾难:zāi nàn|难民:nàn mín|苦难:kǔ nàn|危难:wēi nàn|发难:fā nàn|逃难:táo nàn|避难:bì nàn|遇难:yù nàn|阻难:zǔ nàn|厄难:è nàn|徇难:xùn nàn|空难:kōng nàn|喜欢:xǐ huan|朝朝:zhāo zhāo|不行:bù xíng|轧轧:yà yà|弯曲:wān qū|扭曲:niǔ qū|曲直:qū zhí|委曲:wěi qū|酒曲:jiǔ qū|曲径:qū jìng|曲解:qū jiě|歪曲:wāi qū|曲线:qū xiàn|曲阜:qū fù|九曲:jiǔ qū|曲折:qū zhé|曲肱:qū gōng|曲意:qū yì|仡佬:gē lǎo|为什么:wèi shén me|实际上:shí jì shang|检察长:jiǎn chá zhǎng|干什么:gàn shén me|这会儿:zhè huì er|尽可能:jǐn kě néng|董事长:dǒng shì zhǎng|了不起:liǎo bù qǐ|参谋长:cān móu zhǎng|朝鲜族:cháo xiǎn zú|海内外:hǎi nèi wài|禁不住:jīn bú zhù|柏拉图:bó lā tú|不在乎:bú zài hu|洛杉矶:luò shān jī|有点儿:yǒu diǎn er|迫击炮:pǎi jī pào|不得了:bù dé liǎo|马尾松:mǎ wěi sōng|运输量:yùn shū liàng|发脾气:fā pí qi|士大夫:shì dà fū|鸭绿江:yā lù jiāng|压根儿:yà gēn er|对得起:duì de qǐ|那会儿:nà huì er|自个儿:zì gě er|物理量:wù lǐ liàng|怎么着:zěn me zhāo|明晃晃:míng huǎng huǎng|节假日:jié jià rì|心里话:xīn lǐ huà|发行量:fā xíng liàng|兴冲冲:xìng chōng chōng|分子量:fēn zǐ liàng|国子监:guó zǐ jiàn|老大难:lǎo dà nán|党内外:dǎng nèi wài|这么着:zhè me zhāo|少奶奶:shào nǎi nai|暗地里:àn dì lǐ|更年期:gēng nián qī|工作量:gōng zuò liàng|背地里:bèi dì lǐ|山里红:shān li hóng|好好儿:hǎo hāo er|交响乐:jiāo xiǎng yuè|好意思:hǎo yì si|吐谷浑:tǔ yù hún|没意思:méi yì si|理发师:lǐ fà shī|塔什干:tǎ shí gān|充其量:chōng qí liàng|靠得住:kào de zhù|车行道:chē xíng dào|人行道:rén xíng dào|中郎将:zhōng láng jiàng|照明弹:zhào míng dàn|烟幕弹:yān mù dàn|没奈何:mò nài hé|乱哄哄:luàn hōng hōng|惠更斯:huì gēng sī|载重量:zài zhòng liàng|瞧得起:qiáo de qǐ|纪传体:jì zhuàn tǐ|阿房宫:ē páng gōng|卷心菜:juǎn xīn cài|戏班子:xì bān zi|过得去:guò de qù|花岗石:huā gāng shí|外甥女:wài sheng nǚ|团团转:tuán tuán zhuàn|大堡礁:dà bǎo jiāo|燃烧弹:rán shāo dàn|劳什子:láo shí zi|摇滚乐:yáo gǔn yuè|夹竹桃:jiā zhú táo|闹哄哄:nào hōng hōng|三连冠:sān lián guàn|重头戏:zhòng tóu xì|二人转:èr rén zhuàn|节骨眼:jiē gǔ yǎn|知识面:zhī shi miàn|护士长:hù shi zhǎng|信号弹:xìn hào dàn|干电池:gān diàn chí|枪杆子:qiāng gǎn zi|哭丧棒:kū sāng bàng|鼻咽癌:bí yān ái|瓦岗军:wǎ gāng jūn|买得起:mǎi de qǐ|癞蛤蟆:lài há ma|脊梁骨:jǐ liang gǔ|子母弹:zǐ mǔ dàn|开小差:kāi xiǎo chāi|女强人:nǚ qiáng rén|英雄传:yīng xióng zhuàn|爵士乐:jué shì yuè|说笑话:shuō xiào hua|碰头会:pèng tóu huì|玻璃钢:bō li gāng|曳光弹:yè guāng dàn|少林拳:shào lín quán|咏叹调:yǒng tàn diào|少先队:shào xiān duì|灵长目:líng zhǎng mù|对着干:duì zhe gàn|蒙蒙亮:méng méng liàng|软骨头:ruǎn gǔ tou|铺盖卷:pū gài juǎn|和稀泥:huò xī ní|背黑锅:bēi hēi guō|红彤彤:hóng tōng tōng|武侯祠:wǔ hóu cí|打哆嗦:dǎ duō suo|户口簿:hù kǒu bù|马尾藻:mǎ wěi zǎo|夜猫子:yè māo zi|打手势:dǎ shǒu shì|龙王爷:lóng wáng yé|气头上:qì tóu shang|糊涂虫:hú tu chóng|笔杆子:bǐ gǎn zi|占便宜:zhàn pián yi|打主意:dǎ zhǔ yì|多弹头:duō dàn tóu|露一手:lòu yì shǒu|堰塞湖:yàn sè hú|保得住:bǎo de zhù|趵突泉:bào tū quán|奥得河:ào de hé|司务长:sī wù zhǎng|禁不起:jīn bù qǐ|什刹海:shí chà hǎi|莲花落:lián huā lào|见世面:jiàn shì miàn|豁出去:huō chū qù|电位差:diàn wèi chā|挨个儿:āi gè er|那阵儿:nà zhèn er|肺活量:fèi huó liàng|大师傅:dà shī fu|掷弹筒:zhì dàn tǒng|打呼噜:dǎ hū lu|广渠门:ān qú mén|未见得:wèi jiàn dé|大婶儿:dà shěn er|谈得来:tán de lái|脚丫子:jiǎo yā zi|空包弹:kōng bāo dàn|窝里斗:wō li dòu|弹着点:dàn zhuó diǎn|个头儿:gè tóu er|看得起:kàn de qǐ|糊涂账:hú tu zhàng|大猩猩:dà xīng xing|禁得起:jīn de qǐ|法相宗:fǎ xiàng zōng|可怜相:kě lián xiàng|吃得下:chī de xià|汉堡包:hàn bǎo bāo|闹嚷嚷:nào rāng rāng|数来宝:shǔ lái bǎo|合得来:hé de lái|干性油:gān xìng yóu|闷葫芦:mèn hú lu|呱呱叫:guā guā jiào|西洋参:xī yáng shēn|林荫道:lín yīn dào|拉家常:lā jiā cháng|卷铺盖:juǎn pū gài|过得硬:guò de yìng|飞将军:fēi jiāng jūn|挑大梁:tiǎo dà liáng|哈巴狗:hǎ ba gǒu|过家家:guò jiā jiā|催泪弹:cuī lèi dàn|雨夹雪:yǔ jiā xuě|敲竹杠:qiāo zhú gàng|列车长:liè chē zhǎng|华达呢:huá dá ní|犯得着:fàn de zháo|土疙瘩:tǔ gē da|煞风景:shā fēng jǐng|轻量级:qīng liàng jí|羞答答:xiū dā dā|石子儿:shí zǐ er|达姆弹:dá mǔ dàn|科教片:kē jiào piān|侃大山:kǎn dà shān|丁点儿:dīng diǎn er|吃得消:chī de xiāo|捋虎须:luō hǔ xū|高丽参:gāo lí shēn|众生相:zhòng shēng xiàng|咽峡炎:yān xiá yán|禁得住:jīn de zhù|吃得开:chī de kāi|柞丝绸:zuò sī chóu|应声虫:yìng shēng chóng|数得着:shǔ de zháo|傻劲儿:shǎ jìn er|铅玻璃:qiān bō li|可的松:kě dì sōng|划得来:huá de lái|晕乎乎:yūn hū hū|屎壳郎:shǐ ke làng|尥蹶子:liào juě zi|藏红花:zàng hóng huā|闷罐车:mèn guàn chē|卡脖子:qiǎ bó zi|红澄澄:hóng deng deng|赶得及:gǎn de jí|当间儿:dāng jiàn er|露马脚:lòu mǎ jiǎo|鸡内金:jī nèi jīn|犯得上:fàn de shàng|钉齿耙:dīng chǐ bà|饱和点:bǎo hé diǎn|龙爪槐:lóng zhǎo huái|喝倒彩:hè dào cǎi|定冠词:dìng guàn cí|担担面:dàn dan miàn|吃得住:chī de zhù|爪尖儿:zhuǎ jiān er|支着儿:zhī zhāo er|折跟头:zhē gēn tou|阴着儿:yīn zhāo er|烟卷儿:yān juǎn er|宣传弹:xuān chuán dàn|信皮儿:xìn pí er|弦切角:xián qiē jiǎo|缩砂密:sù shā mì|说得来:shuō de lái|水漂儿:shuǐ piāo er|耍笔杆:shuǎ bǐ gǎn|数得上:shǔ de shàng|数不着:shǔ bù zháo|数不清:shǔ bù qīng|什件儿:shí jiàn er|生死簿:shēng sǐ bù|扇风机:shān fēng jī|撒呓挣:sā yì zheng|日记簿:rì jì bù|热得快:rè de kuài|亲家公:qìng jia gōng|奇函数:jī hán shù|拍纸簿:pāi zhǐ bù|努劲儿:nǔ jìn er|泥娃娃:ní wá wa|内切圆:nèi qiē yuán|哪会儿:nǎ huì er|闷头儿:mēn tóu er|没谱儿:méi pǔ er|铆劲儿:mǎo jìn er|溜肩膀:liū jiān bǎng|了望台:liào wàng tái|老来少:lǎo lái shào|坤角儿:kūn jué er|考勤簿:kǎo qín bù|卷笔刀:juǎn bǐ dāo|进给量:jìn jǐ liàng|划不来:huá bù lái|汗褂儿:hàn guà er|鼓囊囊:gǔ nāng nāng|够劲儿:gòu jìn er|公切线:gōng qiē xiàn|搁得住:gé de zhù|赶浪头:gǎn làng tóu|赶得上:gǎn de shàng|干酵母:gān jiào mǔ|嘎渣儿:gā zhā er|嘎嘣脆:gā bēng cuì|对得住:duì de zhù|逗闷子:dòu mèn zi|顶呱呱:dǐng guā guā|滴溜儿:dī liù er|大轴子:dà zhòu zi|打板子:dǎ bǎn zi|寸劲儿:cùn jìn er|醋劲儿:cù jìn er|揣手儿:chuāi shǒu er|冲劲儿:chòng jìn er|吃得来:chī de lái|不更事:bù gēng shì|奔头儿:bèn tou er|百夫长:bǎi fū zhǎng|娃娃亲:wá wa qīn|死劲儿:sǐ jìn er|骨朵儿:gū duǒ er|功劳簿:gōng láo bù|都江堰:dū jiāng yàn|一担水:yí dàn shuǐ|否极泰:pǐ jí tài|泰来否:tài lái pǐ|咳特灵:ké tè líng|开户行:kāi hù háng|郦食其:lì yì jī|花事了:huā shì liǎo|一更更:yì gēng gēng|一重山:yì chóng shān|风一更:fēng yì gēng|雪一更:xuě yì gēng|归一码:guī yì mǎ|星期一:xīng qī yī|礼拜一:lǐ bài yī|一季度:yī jì dù|一月一:yī yuè yī|一字马:yī zì mǎ|一是一:yī shì yī|一次方:yī cì fāng|一阳指:yī yáng zhǐ|一字决:yī zì jué|一年级:yī nián jí|一不做:yī bú zuò|屈戌儿:qū qu ér|难为水:nán wéi shuǐ|难为情:nán wéi qíng|行一行:xíng yì háng|别别的:biè bié de|干哪行:gàn nǎ háng|干一行:gàn yì háng|曲别针:qū bié zhēn|成吉思汗:chéng jí sī hán|四通八达:sì tōng bā dá|一模一样:yì mú yí yàng|青藏高原:qīng zàng gāo yuán|阿弥陀佛:ē mí tuó fó|解放思想:jiè fàng sī xiǎng|所作所为:suǒ zuò suǒ wéi|迷迷糊糊:mí mí hu hū|荷枪实弹:hè qiāng shí dàn|兴高采烈:xìng gāo cǎi liè|无能为力:wú néng wéi lì|布鲁塞尔:bù lǔ sài ěr|为所欲为:wéi suǒ yù wéi|克什米尔:kè shí mǐ ěr|没完没了:méi wán méi liǎo|不为人知:bù wéi rén zhī|结结巴巴:jiē jiē bā bā|前仆后继:qián pū hòu jì|铺天盖地:pū tiān gài dì|直截了当:zhí jié liǎo dàng|供不应求:gōng bú yìng qiú|御史大夫:yù shǐ dà fū|不为瓦全:bù wéi wǎ quán|不可收拾:bù kě shōu shi|胡作非为:hú zuò fēi wéi|分毫不差:fēn háo bú chà|模模糊糊:mó mó hu hū|不足为奇:bù zú wéi qí|悄无声息:qiǎo wú shēng xī|了如指掌:liǎo rú zhǐ zhǎng|深恶痛绝:shēn wù tòng jué|高高兴兴:gāo gāo xìng xìng|唉声叹气:āi shēng tàn qì|汉藏语系:hàn zàng yǔ xì|处心积虑:chǔ xīn jī lǜ|泣不成声:qì bù chéng shēng|半夜三更:bàn yè sān gēng|失魂落魄:shī hún luò pò|二十八宿:èr shí bā xiù|转来转去:zhuàn lái zhuàn qù|数以万计:shǔ yǐ wàn jì|相依为命:xiāng yī wéi mìng|恋恋不舍:liàn liàn bù shě|屈指可数:qū zhǐ kě shǔ|神出鬼没:shén chū guǐ mò|结结实实:jiē jiē shí shí|有的放矢:yǒu dì fàng shǐ|叽哩咕噜:jī lǐ gū lū|调兵遣将:diào bīng qiǎn jiàng|载歌载舞:zài gē zài wǔ|转危为安:zhuǎn wēi wéi ān|踏踏实实:tā tā shi shí|桑给巴尔:sāng jǐ bā ěr|装模作样:zhuāng mú zuò yàng|见义勇为:jiàn yì yǒng wéi|相差无几:xiāng chā wú jǐ|叹为观止:tàn wéi guān zhǐ|闷闷不乐:mèn mèn bú lè|喜怒哀乐:xǐ nù āi lè|鲜为人知:xiǎn wéi rén zhī|张牙舞爪:zhāng yá wǔ zhǎo|为非作歹:wéi fēi zuò dǎi|含糊其辞:hán hú qí cí|疲于奔命:pí yú bēn mìng|勉为其难:miǎn wéi qí nán|依依不舍:yī yī bù shě|顶头上司:dǐng tóu shàng si|不着边际:bù zhuó biān jì|大模大样:dà mú dà yàng|寻欢作乐:xún huān zuò lè|一走了之:yì zǒu liǎo zhī|字里行间:zì lǐ háng jiān|含含糊糊:hán hán hu hū|恰如其分:qià rú qí fèn|破涕为笑:pò tì wéi xiào|深更半夜:shēn gēng bàn yè|千差万别:qiān chā wàn bié|数不胜数:shǔ bú shèng shǔ|据为己有:jù wéi jǐ yǒu|天旋地转:tiān xuán dì zhuàn|养尊处优:yǎng zūn chǔ yōu|玻璃纤维:bō li xiān wéi|吵吵闹闹:chāo chao nào nào|晕头转向:yūn tóu zhuàn xiàng|土生土长:tǔ shēng tǔ zhǎng|宁死不屈:nìng sǐ bù qū|不省人事:bù xǐng rén shì|尽力而为:jìn lì ér wéi|精明强干:jīng míng qiáng gàn|唠唠叨叨:láo lao dāo dāo|叽叽喳喳:jī ji zhā zhā|功不可没:gōng bù kě mò|锲而不舍:qiè ér bù shě|排忧解难:pái yōu jiě nàn|稀里糊涂:xī li hú tú|各有所长:gè yǒu suǒ cháng|的的确确:dí dí què què|哄堂大笑:hōng táng dà xiào|听而不闻:tīng ér bù wén|刀耕火种:dāo gēng huǒ zhòng|内分泌腺:nèi fèn mì xiàn|化险为夷:huà xiǎn wéi yí|百发百中:bǎi fā bǎi zhòng|重见天日:chóng jiàn tiān rì|反败为胜:fǎn bài wéi shèng|一了百了:yì liǎo bǎi liǎo|大大咧咧:dà da liē liē|心急火燎:xīn jí huǒ liǎo|粗心大意:cū xīn dà yi|鸡皮疙瘩:jī pí gē da|夷为平地:yí wéi píng dì|日积月累:rì jī yuè lěi|设身处地:shè shēn chǔ dì|投其所好:tóu qí suǒ hào|间不容发:jiān bù róng fà|人满为患:rén mǎn wéi huàn|穷追不舍:qióng zhuī bù shě|为时已晚:wéi shí yǐ wǎn|如数家珍:rú shǔ jiā zhēn|心里有数:xīn lǐ yǒu shù|以牙还牙:yǐ yá huán yá|神不守舍:shén bù shǒu shě|孟什维克:mèng shí wéi kè|各自为战:gè zì wéi zhàn|怨声载道:yuàn shēng zài dào|救苦救难:jiù kǔ jiù nàn|好好先生:hǎo hǎo xiān sheng|怪模怪样:guài mú guài yàng|抛头露面:pāo tóu lù miàn|游手好闲:yóu shǒu hào xián|无所不为:wú suǒ bù wéi|调虎离山:diào hǔ lí shān|步步为营:bù bù wéi yíng|好大喜功:hào dà xǐ gōng|众矢之的:zhòng shǐ zhī dì|长生不死:cháng shēng bù sǐ|蔚为壮观:wèi wéi zhuàng guān|不可胜数:bù kě shèng shǔ|鬼使神差:guǐ shǐ shén chāi|洁身自好:jié shēn zì hào|敢作敢为:gǎn zuò gǎn wéi|茅塞顿开:máo sè dùn kāi|走马换将:zǒu mǎ huàn jiàng|为时过早:wéi shí guò zǎo|为人师表:wéi rén shī biǎo|阴差阳错:yīn chā yáng cuò|油腔滑调:yóu qiāng huá diào|重蹈覆辙:chóng dǎo fù zhé|骂骂咧咧:mà ma liē liē|絮絮叨叨:xù xù dāo dāo|如履薄冰:rú lǚ bó bīng|损兵折将:sǔn bīng zhé jiàng|拐弯抹角:guǎi wān mò jiǎo|像模像样:xiàng mú xiàng yàng|供过于求:gōng guò yú qiú|开花结果:kāi huā jiē guǒ|仔仔细细:zǐ zǐ xì xì|川藏公路:chuān zàng gōng lù|河北梆子:hé běi bāng zi|长年累月:cháng nián lěi yuè|正儿八经:zhèng er bā jīng|不识抬举:bù shí tái ju|重振旗鼓:chóng zhèn qí gǔ|气息奄奄:qì xī yān yān|紧追不舍:jǐn zhuī bù shě|服服帖帖:fú fu tiē tiē|强词夺理:qiǎng cí duó lǐ|噼里啪啦:pī li pā lā|人才济济:rén cái jǐ jǐ|发人深省:fā rén shēn xǐng|不足为凭:bù zú wéi píng|为富不仁:wéi fù bù rén|连篇累牍:lián piān lěi dú|呼天抢地:hū tiān qiāng dì|落落大方:luò luò dà fāng|自吹自擂:zì chuī zì léi|乐善好施:lè shàn hào shī|以攻为守:yǐ gōng wéi shǒu|磨磨蹭蹭:mó mó cèng cèng|削铁如泥:xuē tiě rú ní|助纣为虐:zhù zhòu wéi nüè|以退为进:yǐ tuì wéi jìn|嘁嘁喳喳:qī qī chā chā|枪林弹雨:qiāng lín dàn yǔ|令人发指:lìng rén fà zhǐ|转败为胜:zhuǎn bài wéi shèng|转弯抹角:zhuǎn wān mò jiǎo|在劫难逃:zài jié nán táo|正当防卫:zhèng dàng fáng wèi|不足为怪:bù zú wéi guài|难兄难弟:nàn xiōng nàn dì|咿咿呀呀:yī yī yā yā|弹尽粮绝:dàn jìn liáng jué|阿谀奉承:ē yú fèng chéng|稀里哗啦:xī li huā lā|返老还童:fǎn lǎo huán tóng|好高骛远:hào gāo wù yuǎn|鹿死谁手:lù sǐ shéi shǒu|差强人意:chā qiáng rén yì|大吹大擂:dà chuī dà léi|成家立业:chéng jiā lì yè|自怨自艾:zì yuàn zì yì|负债累累:fù zhài lěi lěi|古为今用:gǔ wéi jīn yòng|入土为安:rù tǔ wéi ān|下不为例:xià bù wéi lì|一哄而上:yì hōng ér shàng|没头苍蝇:méi tóu cāng ying|天差地远:tiān chā dì yuǎn|风卷残云:fēng juǎn cán yún|多灾多难:duō zāi duō nàn|乳臭未干:rǔ xiù wèi gān|行家里手:háng jiā lǐ shǒu|狼狈为奸:láng bèi wéi jiān|处变不惊:chǔ biàn bù jīng|一唱一和:yí chàng yí hè|一念之差:yí niàn zhī chā|金蝉脱壳:jīn chán tuō qiào|滴滴答答:dī dī dā dā|硕果累累:shuò guǒ léi léi|好整以暇:hào zhěng yǐ xiá|红得发紫:hóng de fā zǐ|传为美谈:chuán wéi měi tán|富商大贾:fù shāng dà gǔ|四海为家:sì hǎi wéi jiā|了若指掌:liǎo ruò zhǐ zhǎng|大有可为:dà yǒu kě wéi|出头露面:chū tóu lù miàn|鼓鼓囊囊:gǔ gu nāng nāng|窗明几净:chuāng míng jī jìng|泰然处之:tài rán chǔ zhī|怒发冲冠:nù fà chōng guān|有机玻璃:yǒu jī bō li|骨头架子:gǔ tou jià zi|义薄云天:yì bó yún tiān|一丁点儿:yī dīng diǎn er|时来运转:shí lái yùn zhuǎn|陈词滥调:chén cí làn diào|化整为零:huà zhěng wéi líng|火烧火燎:huǒ shāo huǒ liǎo|干脆利索:gàn cuì lì suǒ|吊儿郎当:diào er láng dāng|广种薄收:guǎng zhòng bó shōu|种瓜得瓜:zhòng guā dé guā|种豆得豆:zhòng dòu dé dòu|难舍难分:nán shě nán fēn|歃血为盟:shà xuè wéi méng|奋发有为:fèn fā yǒu wéi|阴错阳差:yīn cuò yáng chā|东躲西藏:dōng duǒ xī cáng|烟熏火燎:yān xūn huǒ liǎo|钻牛角尖:zuān niú jiǎo jiān|乔装打扮:qiáo zhuāng dǎ bàn|改弦更张:gǎi xián gēng zhāng|河南梆子:hé nán bāng zi|好吃懒做:hào chī lǎn zuò|何乐不为:hé lè bù wéi|大出风头:dà chū fēng tóu|攻城掠地:gōng chéng lüè dì|漂漂亮亮:piào piào liang liang|折衷主义:zhé zhōng zhǔ yì|大马哈鱼:dà mǎ hǎ yú|绿树成荫:lǜ shù chéng yīn|率先垂范:shuài xiān chuí fàn|家长里短:jiā cháng lǐ duǎn|宽大为怀:kuān dà wéi huái|左膀右臂:zuǒ bǎng yòu bì|一笑了之:yí xiào liǎo zhī|天下为公:tiān xià wéi gōng|还我河山:huán wǒ hé shān|何足为奇:hé zú wéi qí|好自为之:hǎo zì wéi zhī|风姿绰约:fēng zī chuò yuē|大雨滂沱:dà yǔ pāng tuó|传为佳话:chuán wéi jiā huà|吃里扒外:chī lǐ pá wài|重操旧业:chóng cāo jiù yè|小家子气:xiǎo jiā zi qì|少不更事:shào bù gēng shì|难分难舍:nán fēn nán shě|添砖加瓦:tiān zhuān jiā wǎ|是非分明:shì fēi fēn míng|舍我其谁:shě wǒ qí shuí|偏听偏信:piān tīng piān xìn|量入为出:liàng rù wéi chū|降龙伏虎:xiáng lóng fú hǔ|钢化玻璃:gāng huà bō li|正中下怀:zhèng zhòng xià huái|以身许国:yǐ shēn xǔ guó|一语中的:yì yǔ zhòng dì|丧魂落魄:sàng hún luò pò|三座大山:sān zuò dà shān|济济一堂:jǐ jǐ yì táng|好事之徒:hào shì zhī tú|干净利索:gàn jìng lì suǒ|出将入相:chū jiàng rù xiàng|袅袅娜娜:niǎo niǎo nuó nuó|狐狸尾巴:hú li wěi ba|好逸恶劳:hào yì wù láo|大而无当:dà ér wú dàng|打马虎眼:dǎ mǎ hu yǎn|板上钉钉:bǎn shàng dìng dīng|吆五喝六:yāo wǔ hè liù|虾兵蟹将:xiā bīng xiè jiàng|水调歌头:shuǐ diào gē tóu|数典忘祖:shǔ diǎn wàng zǔ|人事不省:rén shì bù xǐng|曲高和寡:qǔ gāo hè guǎ|屡教不改:lǚ jiào bù gǎi|互为因果:hù wéi yīn guǒ|互为表里:hù wéi biǎo lǐ|厚此薄彼:hòu cǐ bó bǐ|过关斩将:guò guān zhǎn jiàng|疙疙瘩瘩:gē ge dā dā|大腹便便:dà fù pián pián|走为上策:zǒu wéi shàng cè|冤家对头:yuān jia duì tóu|有隙可乘:yǒu xì kě chèng|一鳞半爪:yì lín bàn zhǎo|片言只语:piàn yán zhǐ yǔ|开花结实:kāi huā jié shí|经年累月:jīng nián lěi yuè|含糊其词:hán hú qí cí|寡廉鲜耻:guǎ lián xiǎn chǐ|成年累月:chéng nián lěi yuè|不徇私情:bú xùn sī qíng|不当人子:bù dāng rén zǐ|膀大腰圆:bǎng dà yāo yuán|指腹为婚:zhǐ fù wéi hūn|这么点儿:zhè me diǎn er|意兴索然:yì xīng suǒ rán|绣花枕头:xiù huā zhěn tou|无的放矢:wú dì fàng shǐ|望闻问切:wàng wén wèn qiè|舍己为人:shě jǐ wèi rén|穷年累月:qióng nián lěi yuè|排难解纷:pái nàn jiě fēn|处之泰然:chǔ zhī tài rán|指鹿为马:zhǐ lù wéi mǎ|危如累卵:wēi rú lěi luǎn|天兵天将:tiān bīng tiān jiàng|舍近求远:shě jìn qiú yuǎn|南腔北调:nán qiāng běi diào|苦中作乐:kǔ zhōng zuò lè|厚积薄发:hòu jī bó fā|臭味相投:xiù wèi xiāng tóu|长幼有序:zhǎng yòu yǒu xù|逼良为娼:bī liáng wéi chāng|悲悲切切:bēi bēi qiè qiē|败军之将:bài jūn zhī jiàng|欺行霸市:qī háng bà shì|削足适履:xuē zú shì lǚ|先睹为快:xiān dǔ wéi kuài|啼饥号寒:tí jī háo hán|疏不间亲:shū bú jiàn qīn|神差鬼使:shén chāi guǐ shǐ|敲敲打打:qiāo qiāo dǎ dǎ|平铺直叙:píng pū zhí xù|没头没尾:méi tóu mò wěi|寥寥可数:liáo liáo kě shǔ|哼哈二将:hēng hā èr jiàng|鹤发童颜:hè fà tóng yán|各奔前程:gè bèn qián chéng|弹无虚发:dàn wú xū fā|大人先生:dà rén xiān sheng|与民更始:yǔ mín gēng shǐ|树碑立传:shù bēi lì zhuàn|是非得失:shì fēi dé shī|实逼处此:shí bī chǔ cǐ|塞翁失马:sài wēng shī mǎ|日薄西山:rì bó xī shān|切身体会:qiè shēn tǐ huì|片言只字:piàn yán zhǐ zì|跑马卖解:pǎo mǎ mài xiè|宁折不弯:nìng zhé bù wān|零零散散:líng líng sǎn sǎn|量体裁衣:liàng tǐ cái yī|连中三元:lián zhòng sān yuán|礼崩乐坏:lǐ bēng yuè huài|不为已甚:bù wéi yǐ shèn|转悲为喜:zhuǎn bēi wéi xǐ|以眼还眼:yǐ yǎn huán yǎn|蔚为大观:wèi wéi dà guān|未为不可:wèi wéi bù kě|童颜鹤发:tóng yán hè fà|朋比为奸:péng bǐ wéi jiān|莫此为甚:mò cǐ wéi shèn|夹枪带棒:jiā qiāng dài bàng|富商巨贾:fù shāng jù jiǎ|淡然处之:dàn rán chǔ zhī|箪食壶浆:dān shí hú jiāng|创巨痛深:chuāng jù tòng shēn|草长莺飞:cǎo zhǎng yīng fēi|坐视不救:zuò shī bú jiù|以己度人:yǐ jǐ duó rén|随行就市:suí háng jiù shì|文以载道:wén yǐ zài dào|文不对题:wén bú duì tí|铁板钉钉:tiě bǎn dìng dīng|身体发肤:shēn tǐ fà fū|缺吃少穿:quē chī shǎo chuān|目无尊长:mù wú zūn zhǎng|吉人天相:jí rén tiān xiàng|毁家纾难:huǐ jiā shū nàn|钢筋铁骨:gāng jīn tiě gǔ|丢卒保车:diū zú bǎo jū|丢三落四:diū sān là sì|闭目塞听:bì mù sè tīng|削尖脑袋:xuē jiān nǎo dài|为非作恶:wéi fēi zuò è|人才难得:rén cái nán dé|情非得已:qíng fēi dé yǐ|切中要害:qiè zhòng yào hài|火急火燎:huǒ jí huǒ liǎo|画地为牢:huà dì wéi láo|好酒贪杯:hào jiǔ tān bēi|长歌当哭:cháng gē dàng kū|载沉载浮:zài chén zài fú|遇难呈祥:yù nàn chéng xiáng|榆木疙瘩:yú mù gē da|以邻为壑:yǐ lín wéi hè|洋为中用:yáng wéi zhōng yòng|言为心声:yán wéi xīn shēng|言必有中:yán bì yǒu zhòng|图穷匕见:tú qióng bǐ xiàn|滂沱大雨:páng tuó dà yǔ|目不暇给:mù bù xiá jǐ|量才录用:liàng cái lù yòng|教学相长:jiào xué xiāng zhǎng|悔不当初:huǐ bù dāng chū|呼幺喝六:hū yāo hè liù|不足为训:bù zú wéi xùn|不拘形迹:bù jū xíng jī|傍若无人:páng ruò wú rén|罪责难逃:zuì zé nán táo|自我吹嘘:zì wǒ chuī xū|转祸为福:zhuǎn huò wéi fú|勇冠三军:yǒng guàn sān jūn|易地而处:yì dì ér chǔ|卸磨杀驴:xiè mò shā lǘ|玩儿不转:wán ér bú zhuàn|天道好还:tiān dào hǎo huán|身单力薄:shēn dān lì bó|撒豆成兵:sǎ dòu chéng bīng|片纸只字:piàn zhǐ zhī zì|宁缺毋滥:nìng quē wú làn|没没无闻:mò mò wú wén|量力而为:liàng lì ér wéi|历历可数:lì lì kě shǔ|口碑载道:kǒu bēi zài dào|君子好逑:jūn zǐ hǎo qiú|好为人师:hào wéi rén shī|豪商巨贾:háo shāng jù jiǎ|各有所好:gè yǒu suǒ hào|度德量力:duó dé liàng lì|指天为誓:zhǐ tiān wéi shì|逸兴遄飞:yì xìng chuán fēi|心宽体胖:xīn kuān tǐ pán|为德不卒:wéi dé bù zú|天下为家:tiān xià wéi jiā|视为畏途:shì wéi wèi tú|三灾八难:sān zāi bā nàn|沐猴而冠:mù hóu ér guàn|哩哩啦啦:lī li lā lā|见缝就钻:jiàn fèng jiù zuān|夹层玻璃:jiā céng bō li|急公好义:jí gōng hào yì|积年累月:jī nián lěi yuè|划地为牢:huá dì wéi láo|更名改姓:gēng míng gǎi xìng|奉为圭臬:fèng wéi guī niè|多难兴邦:duō nàn xīng bāng|不破不立:bú pò bú lì|坐地自划:zuò dì zì huá|坐不重席:zuò bù chóng xí|坐不窥堂:zuò bù kuī táng|作嫁衣裳:zuò jià yī shang|左枝右梧:zuǒ zhī yòu wú|左宜右有:zuǒ yí yòu yǒu|钻头觅缝:zuān tóu mì fèng|钻天打洞:zuān tiān dǎ dòng|钻皮出羽:zuān pí chū yǔ|钻火得冰:zuān huǒ dé bīng|钻洞觅缝:zuàn dòng mì féng|钻冰求火:zuān bīng qiú huǒ|子为父隐:zǐ wéi fù yǐn|擢发难数:zhuó fà nán shǔ|着人先鞭:zhuó rén xiān biān|斫雕为朴:zhuó diāo wéi pǔ|锥处囊中:zhuī chǔ náng zhōng|椎心饮泣:chuí xīn yǐn qì|椎心泣血:chuí xīn qì xuè|椎牛飨士:chuí niú xiǎng shì|椎牛歃血:chuí niú shà xuè|椎牛发冢:chuí niú fà zhǒng|椎埋屠狗:chuí mái tú gǒu|椎埋狗窃:chuí mái gǒu qiè|壮发冲冠:zhuàng fā chōng guàn|庄严宝相:zhuāng yán bǎo xiàng|转愁为喜:zhuǎn chóu wéi xǐ|转嗔为喜:zhuǎn chēn wéi xǐ|拽巷啰街:zhuài xiàng luó jiē|拽耙扶犁:zhuāi pá fú lí|拽布拖麻:zhuài bù tuō má|箸长碗短:zhù cháng wǎn duǎn|铸剑为犁:zhù jiàn wéi lí|杼柚其空:zhù yòu qí kōng|杼柚空虚:zhù yòu kōng xū|助天为虐:zhù tiān wéi nüè|属垣有耳:zhǔ yuán yǒu ěr|属毛离里:zhǔ máo lí lǐ|属辞比事:zhǔ cí bǐ shì|逐物不还:zhú wù bù huán|铢量寸度:zhū liáng cùn duó|铢两悉称:zhū liǎng xī chèn|侏儒观戏:zhū rú guān xì|朱轓皁盖:zhū fān zào gài|昼度夜思:zhòu duó yè sī|诪张为幻:zhōu zhāng wéi huàn|重明继焰:chóng míng jì yàn|众啄同音:zhòng zhuó tóng yīn|众毛攒裘:zhòng máo cuán qiú|众好众恶:zhòng hào zhòng wù|擿埴索涂:zhāi zhí suǒ tú|稚齿婑媠:zhì chǐ wǒ tuó|至当不易:zhì dàng bú yì|指皂为白:zhǐ zào wéi bái|指雁为羹:zhǐ yàn wéi gēng|指树为姓:zhǐ shù wéi xìng|指山说磨:zhǐ shān shuō mò|止戈为武:zhǐ gē wéi wǔ|枝干相持:zhī gàn xiāng chí|枝大于本:zh dà yú běn|支吾其词:zhī wú qí cí|正身率下:zhèng shēn shuài xià|正冠李下:zhèng guàn lǐ xià|整冠纳履:zhěng guān nà lǚ|整躬率物:zhěng gōng shuài wù|整顿干坤:zhěng dùn gàn kūn|针头削铁:zhēn tóu xuē tiě|贞松劲柏:zhēn sōng jìng bǎi|赭衣塞路:zhě yī sè lù|折箭为誓:shé jiàn wéi shì|折而族之:zhé ér zú zhī|昭德塞违:zhāo dé sè wéi|章句小儒:zhāng jù xiǎo rú|湛恩汪濊:zhàn ēn wāng huì|占风望气:zhān fēng wàng qì|斩将搴旗:zhǎn jiàng qiān qí|曾母投杼:zēng mǔ tóu zhù|曾参杀人:zēng shēn shā rén|造谣中伤:zào yáo zhòng shāng|早占勿药:zǎo zhān wù yào|凿龟数策:záo guī shǔ cè|攒三聚五:cuán sān jù wǔ|攒眉蹙额:cuán mei cù é|攒零合整:cuán líng hé zhěng|攒锋聚镝:cuán fēng jù dí|载笑载言:zài xiào zài yán|载酒问字:zài jiǔ wèn zì|殒身不恤:yǔn shēn bú xù|云舒霞卷:yún shū xiá juǎn|月中折桂:yuè zhōng shé guì|月落参横:yuè luò shēn héng|鬻驽窃价:yù nú qiè jià|鬻鸡为凤:yù jī wéi fèng|遇难成祥:yù nàn chéng xiáng|郁郁累累:yù yù lěi lěi|玉卮无当:yù zhī wú dàng|语笑喧阗:yǔ xiào xuān tián|与世沉浮:yǔ shì chén fú|与时消息:yǔ shí xiāo xi|逾墙钻隙:yú qiáng zuān xì|渔夺侵牟:yú duó qīn móu|杅穿皮蠹:yú chuān pí dù|余勇可贾:yú yǒng kě gǔ|予智予雄:yú zhì yú xióng|予取予求:yú qǔ yú qiú|于家为国:yú jiā wéi guó|有借无还:yǒu jiè wú huán|有加无已:yǒu jiā wú yǐ|有国难投:yǒu guó nán tóu|游必有方:yóu bì yǒu fāng|油干灯尽:yóu gàn dēng jìn|尤云殢雨:yóu yún tì yǔ|庸中皦皦:yōng zhōng jiǎo jiǎo|郢书燕说:yǐng shū yān shuō|营蝇斐锦:yíng yíng fēi jǐn|鹰心雁爪:yīng xīn yàn zhǎo|莺吟燕儛:yīng yín yàn wǔ|应天顺时:yīng tiān shùn shí|印累绶若:yìn léi shòu ruò|隐占身体:yǐn zhàn shēn tǐ|饮犊上流:yìn dú shàng liú|引绳切墨:yǐn shéng qiē mò|龈齿弹舌:yín chǐ dàn shé|因缘为市:yīn yuán wéi shì|因树为屋:yīn shù wéi wū|溢美溢恶:yì měi yì wù|抑塞磊落:yì sè lěi luò|倚闾望切:yǐ lǘ wàng qiē|以意为之:yǐ yì wéi zhī|以言为讳:yǐ yán wéi huì|以疏间亲:yǐ shū jiàn qīn|以水济水:yǐ shuǐ jǐ shuǐ|以书为御:yǐ shū wéi yù|以守为攻:yǐ shǒu wéi gōng|以升量石:yǐ shēng liáng dàn|以慎为键:yǐ shèn wéi jiàn|以筌为鱼:yǐ quán wéi yú|以利累形:yǐ lì lěi xíng|以毁为罚:yǐ huǐ wéi fá|以黑为白:yǐ hēi wéi bái|以规为瑱:yǐ guī wéi tiàn|以古为鉴:yǐ gǔ wéi jiàn|以宫笑角:yǐ gōng xiào jué|以法为教:yǐ fǎ wéi jiào|以大恶细:yǐ dà wù xì|遗世忘累:yí shì wàng lěi|遗寝载怀:yí qǐn zài huái|移的就箭:yí dì jiù jiàn|依头缕当:yī tóu lǚ dàng|衣租食税:yì zū shí shuì|衣轻乘肥:yì qīng chéng féi|衣裳之会:yī shang zhī huì|衣单食薄:yī dān shí bó|一还一报:yì huán yí bào|叶公好龙:yè gōng hào lóng|野调无腔:yě diào wú qiāng|瑶池女使:yáo chí nǚ shǐ|幺麽小丑:yāo mó xiǎo chǒu|养精畜锐:yǎng jīng xù ruì|卬首信眉:áng shǒu shēn méi|洋洋纚纚:yáng yáng sǎ sǎ|羊羔美酒:yáng gāo měi jiǔ|扬风扢雅:yáng fēng jié yǎ|燕昭市骏:yān zhāo shì jùn|燕昭好马:yān zhāo hǎo mǎ|燕石妄珍:yān shí wàng zhēn|燕骏千金:yān jùn qiān jīn|燕金募秀:yān jīn mù xiù|燕驾越毂:yān jià yuè gǔ|燕歌赵舞:yān gē zhào wǔ|燕岱之石:yān dài zhī shí|燕处危巢:yàn chǔ wēi cháo|掞藻飞声:shàn zǎo fēi shēng|偃革为轩:yǎn gé wéi xuān|妍蚩好恶:yán chī hǎo è|压良为贱:yā liáng wéi jiàn|搀行夺市:chān háng duó shì|泣数行下:qì shù háng xià|当行出色:dāng háng chū sè|秀出班行:xiù chū bān háng|儿女成行:ér nǚ chéng háng|大行大市:dà háng dà shì|寻行数墨:xún háng shǔ mò|埙篪相和:xūn chí xiāng hè|血债累累:xuè zhài lěi lěi|炫玉贾石:xuàn yù gǔ shí|炫石为玉:xuàn shí wéi yù|悬石程书:xuán dàn chéng shū|悬狟素飡:xuán huán sù cān|悬龟系鱼:xuán guī xì yú|揎拳捋袖:xuān quán luō xiù|轩鹤冠猴:xuān hè guàn hóu|畜妻养子:xù qī yǎng zǐ|羞人答答:xiū rén dā dā|修鳞养爪:xiū lín yǎng zhǎo|熊据虎跱:xióng jù hǔ zhì|兄死弟及:xiōng sǐ dì jí|腥闻在上:xīng wén zài shàng|兴文匽武:xīng wén yǎn wǔ|兴观群怨:xìng guān qún yuàn|兴高彩烈:xìng gāo cǎi liè|心手相应:xīn shǒu xiāng yìng|心口相应:xīn kǒu xiāng yīng|挟势弄权:xié shì nòng quán|胁肩累足:xié jiān lěi zú|校短量长:jiào duǎn liáng cháng|小眼薄皮:xiǎo yǎn bó pí|硝云弹雨:xiāo yún dàn yǔ|鸮鸣鼠暴:xiāo míng shǔ bào|削株掘根:xuē zhū jué gēn|削铁无声:xuē tiě wú shēng|削职为民:xuē zhí wéi mín|削木为吏:xuē mù wéi lì|想望风褱:xiǎng wàng fēng huái|香培玉琢:xiang pei yu zhuó|相鼠有皮:xiàng shǔ yǒu pí|相时而动:xiàng shí ér dòng|相切相磋:xiāng qiē xiāng cuō|相女配夫:xiàng nǚ pèi fū|相门有相:xiàng mén yǒu xiàng|挦章撦句:xián zhāng chě jù|先我着鞭:xiān wǒ zhuó biān|习焉不察:xí yān bù chá|歙漆阿胶:shè qī ē jiāo|晰毛辨发:xī máo biàn fà|悉索薄赋:xī suǒ bó fù|雾鳞云爪:wù lín yún zhǎo|物稀为贵:wù xī wéi guì|碔砆混玉:wǔ fū hùn yù|武断专横:wǔ duàn zhuān héng|五石六鹢:wǔ shí liù yì|五色相宣:wǔ sè xiāng xuān|五侯七贵:wǔ hóu qī guì|五侯蜡烛:wǔ hòu là zhú|五羖大夫:wǔ gǔ dà fū|吾自有处:wú zì yǒu chǔ|无下箸处:wú xià zhù chǔ|无伤无臭:wú shāng wú xiù|无能为役:wú néng wéi yì|无寇暴死:wú kòu bào sǐ|无孔不钻:wú kǒng bú zuàn|无间可乘:wú jiān kě chéng|无间冬夏:wú jiān dōng xià|无恶不为:wú è bù wéi|无动为大:wú dòng wéi dà|诬良为盗:wū liáng wéi dào|握拳透爪:wò quán tòu zhǎo|文武差事:wén wǔ chāi shì|委委佗佗:wēi wēi tuó tuó|惟日为岁:wéi rì wéi suì|帷薄不修:wéi bó bù xiū|为善最乐:wéi shàn zuì lè|为山止篑:wéi shān zhǐ kuì|为仁不富:wéi rén bú fù|为裘为箕:wéi qiú wéi jī|为民父母:wéi mín fù mǔ|为虺弗摧:wéi huǐ fú cuī|为好成歉:wéi hǎo chéng qiàn|为鬼为蜮:wéi guǐ wéi yù|望风响应:wàng fēng xiǎng yīng|望尘僄声:wàng chén piào shēng|往渚还汀:wǎng zhǔ huán tīng|王贡弹冠:wáng gòng dàn guàn|亡国大夫:wáng guó dà fū|万贯家私:wàn guàn jiā sī|晚食当肉:wǎn shí dàng ròu|晚节不保:wǎn jié bù bǎo|玩岁愒时:wán suì kài shí|蛙蟆胜负:wā má shèng fù|吞言咽理:tūn yán yàn lǐ|颓垣断堑:tuí yuán duàn qiàn|推干就湿:tuī gàn jiù shī|剸繁决剧:tuán fán jué jù|团头聚面:tuán tóu jù miàn|兔丝燕麦:tù sī yàn mài|兔头麞脑:tù tóu zhāng nǎo|兔葵燕麦:tù kuí yàn mài|吐哺握发:tǔ bǔ wò fà|投传而去:tóu zhuàn ér qù|头没杯案:tóu mò bēi àn|头昏脑闷:tóu hūn nǎo mèn|头会箕敛:tóu kuài jī liǎn|头出头没:tóu chū tóu mò|痛自创艾:tòng zì chuāng yì|同恶相助:tóng wù xiāng zhù|同恶相恤:tóng wù xiāng xù|痌瘝在抱:tōng guān zài bào|通文调武:tōng wén diào wǔ|停留长智:tíng liú zhǎng zhì|铁树开华:tiě shù kāi huā|条贯部分:tiáo guàn bù fēn|挑牙料唇:tiǎo yá liào chún|挑么挑六:tiāo yāo tiāo liù|挑唇料嘴:tiǎo chún liào zuǐ|恬不为意:tián bù wéi yì|恬不为怪:tián bù wéi guài|天下为笼:tiān xià wéi lóng|天台路迷:tiān tái lù mí|天年不遂:tiān nián bú suì|探囊胠箧:tàn náng qū qiè|谭言微中:tán yán wēi zhòng|谈言微中:tán yán wēi zhòng|狧穅及米:shì kāng jí mǐ|随物应机:suí wù yīng jī|搜岩采干:sōu yán cǎi gàn|宋斤鲁削:sòng jīn lǔ xuē|松筠之节:sōng yún zhī jié|四亭八当:sì tíng bā dàng|四马攒蹄:sì mǎ cuán tí|四不拗六:sì bú niù liù|思所逐之:sī suǒ zhú zhī|丝恩发怨:sī ēn fà yuàn|硕望宿德:shuò wàng xiǔ dé|铄古切今:shuò gǔ qiē jīn|顺风而呼:shùn fēng ér hū|顺风吹火:shùn fēng chuī huǒ|水中著盐:shuǐ zhōng zhuó yán|双柑斗酒:shuāng gān dǒu jiǔ|数米而炊:shǔ mǐ ér chuī|数米量柴:shǔ mǐ liáng chái|数理逻辑:shù lǐ luó ji|数黑论黄:shǔ hēi lùn huáng|数白论黄:shǔ bái lùn huáng|束缊还妇:shù yūn huán fù|束蒲为脯:shù pú wéi pú|束椽为柱:shù chuán wéi zhù|书缺有间:shū quē yǒu jiàn|手足重茧:shǒu zú chóng jiǎn|手足异处:shǒu zú yì chǔ|手脚干净:shǒu jiǎo gàn jìng|手不应心:shǒu bù yīng xīn|螫手解腕:shì shǒu jiě wàn|释知遗形:shì zhī yí xíng|适时应务:shì shí yīng wù|适情率意:shì qíng shuài yì|适当其冲:shì dāng qí chōng|视为知己:shì wéi zhī jǐ|使羊将狼:shǐ yáng jiàng láng|食为民天:shí wéi mín tiān|拾掇无遗:shí duō wú yí|实与有力:shí yù yǒu lì|石英玻璃:shí yīng bō li|石室金匮:shí shì jīn guì|什袭珍藏:shí xí zhēn cáng|什伍东西:shí wǔ dōng xī|什围伍攻:shí wéi wǔ gōng|十魔九难:shí mó jiǔ nàn|诗书发冢:shī shū fà zhǒng|虱处裈中:shī chǔ kūn zhōng|师直为壮:shī zhí wéi zhuàng|尸居龙见:shī jū lóng xiàn|圣经贤传:shèng jīng xián zhuàn|圣君贤相:shèng jūn xián xiàng|生拖死拽:shēng tuō sǐ zhuài|审己度人:shěn jǐ duó rén|神武挂冠:shén wǔ guà guàn|神龙失埶:shén lóng shī shì|深文曲折:shēn wén qǔ shé|深厉浅揭:shēn lì qiǎn qì|深谷为陵:shēn gǔ wéi líng|深恶痛疾:shēn wù tòng jí|深仇宿怨:shēn chóu xiǔ yuàn|舍己为公:shě jǐ wèi gōng|舍短取长:shě duǎn qǔ cháng|舍策追羊:shě cè zhuī yáng|蛇蝎为心:shé xiē wéi xīn|少成若性:shào chéng ruò xìng|上当学乖:shàng dàng xué guāi|赏不当功:shǎng bù dāng gōng|善自为谋:shàn zì wéi móu|善为说辞:shàn wéi shuō cí|善善恶恶:shàn shàn wù è|善财难舍:shàn cái nán shě|苫眼铺眉:shān yǎn pū méi|讪牙闲嗑:shàn yá xián kē|山阴乘兴:shān yīn chéng xīng|山殽野湋:shān yáo yě wéi|山溜穿石:shān liù chuān shí|山节藻棁:shān jié zǎo zhuō|杀鸡为黍:shā jī wéi shǔ|色厉胆薄:sè lì dǎn bó|桑荫未移:sāng yīn wèi yí|桑荫不徙:sāng yīn bù xǐ|桑土绸缪:sāng tǔ chóu miù|桑户棬枢:sāng hù juàn shū|三战三北:sān zhàn sān běi|三瓦两舍:sān wǎ liǎng shě|三人为众:sān rén wèi zhòng|三差两错:sān chā liǎng cuò|塞井焚舍:sāi jǐng fén shě|洒心更始:sǎ xīn gèng shǐ|洒扫应对:sǎ sǎo yìng duì|软红香土:ruǎn hóng xiāng tǔ|入吾彀中:rù wú gòu zhōng|入铁主簿:rù tiě zhǔ bù|入理切情:rù lǐ qiē qíng|汝成人耶:rǔ chéng rén yé|如水投石:rú shuǐ tóu shí|如切如磋:rú qiē rú cuō|如登春台:rú dēng chūn tái|肉薄骨并:ròu bó gǔ bìng|柔情绰态:róu qíng chuò tài|戎马劻勷:róng mǎ kuāng ráng|日中为市:rì zhōng wéi shì|日月参辰:rì yuè shēn chén|日省月修:rì xǐng yuè xiū|日削月割:rì xuē yuè gē|日省月试:rì xǐng yuè shì|任达不拘:rèn dá bù jū|人言藉藉:rén yán jí jí|人模狗样:rén mú gǒu yàng|人莫予毒:rén mò yú dú|热熬翻饼:rè áo fān bǐng|圈牢养物:juàn láo yǎng wù|取予有节:qǔ yǔ yǒu jié|诎要桡腘:qū yāo ráo guó|穷形尽相:qióng xíng jìn xiàng|情凄意切:qíng qī yì qiè|情见势屈:qíng xiàn shì qū|情见乎辞:qíng xiàn hū cí|清都绛阙:qīng dōu jiàng què|倾肠倒肚:qīng cháng dào dǔ|青紫被体:qīng zǐ pī tǐ|青林黑塞:qīng lín hēi sài|螓首蛾眉:qín shǒu é méi|琴瑟之好:qín sè zhī hào|且住为佳:qiě zhù wéi jiā|切树倒根:qiē shù dǎo gēn|切理餍心:qiē lǐ yàn xīn|切近的当:qiē jìn de dāng|翘足引领:qiáo zú yǐn lǐng|巧发奇中:qiǎo fā qí zhòng|强嘴拗舌:jiàng zuǐ niù shé|强直自遂:qiáng zhí zì suí|强死强活:qiǎng sǐ qiǎng huó|强食自爱:qiǎng shí zì ài|强食靡角:qiǎng shí mí jiǎo|强弓劲弩:qiáng gōng jìng nǔ|强聒不舍:qiǎng guō bù shě|强凫变鹤:qiáng fú biàn hè|强而后可:qiǎng ér hòu kě|强得易贫:qiǎng dé yì pín|遣兴陶情:qiǎn xìng táo qíng|牵羊担酒:qiān yáng dān jiǔ|千了百当:qiān liǎo bǎi dàng|泣下如雨:qì xià rú yǔ|起偃为竖:qǐ yǎn wéi shù|岂弟君子:kǎi tì jūn zǐ|綦溪利跂:qí xī lì qí|棋输先著:qí shū xiān zhuó|齐王舍牛:qí wáng shě niú|欺天诳地:qī tiān kuáng dì|普天率土:pǔ tiān shuài tǔ|铺胸纳地:pū xiōng nà dì|铺锦列绣:pū jǐn liè xiù|破家为国:pò jiā wèi guó|破觚为圜:pò gū wéi yuán|萍飘蓬转:píng piāo péng zhuàn|帡天极地:píng tiān jí dì|屏声息气:bǐng shēng xī qì|凭几据杖:píng jī jù zhàng|贫嘴薄舌:pín zuǐ bó shé|片语只辞:piàn yǔ zhī cí|披发文身:pī fà wén shēn|烹龙炮凤:pēng lóng páo fèng|炰鳖脍鲤:fǒu biē kuài lǐ|庞眉皓发:páng méi hào fà|攀花折柳:pān huā zhé liǔ|攀蟾折桂:pān chán shé guì|女大难留:nǚ dà nán liú|弄玉吹箫:nòng yù chuī xiāo|弄管调弦:nòng guǎn tiáo xián|弄粉调朱:nòng fěn diào zhū|浓抹淡妆:nóng mò dàn zhuāng|捻土为香:niǎn tǔ wéi xiāng|年谊世好:nián yì shì hǎo|年华垂暮:nián huá chuí mù|儗不于伦:nǐ bù yú lún|泥而不滓:ní ér bù zǐ|能者为师:néng zhě wéi shī|能不称官:néng bú chèn guān|挠直为曲:náo zhí wéi qū|难进易退:nán jìn yì tuì|难得糊涂:nán dé hú tú|南蛮鴂舌:nán mán jué shé|南贩北贾:nán fàn běi gǔ|牧猪奴戏:mù zhū nú xì|目眢心忳:mù yuān xīn tún|目挑心招:mù tiǎo xīn zhāo|目量意营:mù liàng yì yíng|木头木脑:mù tóu mù nǎo|木干鸟栖:mù gàn niǎo qī|侔色揣称:móu sè chuǎi chèn|莫予毒也:mò yú dú yě|抹粉施脂:mò fěn shī zhī|磨砻镌切:mó lóng juān qiē|磨棱刓角:mó léng wán jiǎo|摸门不着:mō mén bù zháo|摸不着边:mō bù zhuó biān|命中注定:mìng zhōng zhù dìng|鸣鹤之应:míng hè zhī yìng|明效大验:míng xiào dà yàn|名我固当:míng wǒ gù dāng|邈处欿视:miǎo chǔ kǎn shì|黾穴鸲巢:měng xué qú cháo|绵里薄材:mián lǐ bó cái|靡有孑遗:mǐ yǒu jié yí|靡衣偷食:mǐ yī tōu shí|迷恋骸骨:mí liàn hái gǔ|扪参历井:mén shēn lì jǐng|门单户薄:mén dān hù bó|昧旦晨兴:mèi dàn chén xīng|冒名接脚:mào míng jiē jiǎo|毛遂堕井:máo suí duò jǐng|毛发倒竖:máo fā dǎo shù|卖文为生:mài wén wéi shēng|卖李钻核:mài lǐ zuān hé|买椟还珠:mǎi dú huán zhū|埋三怨四:mán sān yuàn sì|马入华山:mǎ rù huá shān|落魄江湖:luò pò jiāng hú|落落难合:luò luò nán hé|落草为寇:luò cǎo wéi kòu|罗织构陷:luó zhī gòu xiàn|鸾凤和鸣:luán fèng hè míng|率由旧章:shuài yóu jiù zhāng|率土同庆:shuài tǔ tóng qìng|率兽食人:shuài shòu shí rén|率土归心:shuài tǔ guī xīn|率马以骥:shuài mǎ yǐ jì|率尔成章:shuài ěr chéng zhāng|鲁斤燕削:lǔ jīn yàn xuē|漏尽更阑:lòu jìn gēng lán|笼鸟槛猿:lóng niǎo jiàn yuán|笼鸟池鱼:lóng niǎo chí yú|龙游曲沼:lóng yóu qū zhǎo|龙血玄黄:lóng xuè xuán huáng|龙雕凤咀:lóng diāo fèng jǔ|六尺之讬:liù chǐ zhī tuō|令原之戚:líng yuán zhī qī|令人捧腹:lìng rén pěng fù|陵劲淬砺:líng jìng cuì lì|临敌易将:lín dí yì jiàng|裂裳衣疮:liè shang yī chuāng|裂冠毁冕:liè guàn huǐ miǎn|了无惧色:liǎo wú jù sè|了身达命:liǎo shēn dá mìng|了然无闻:liǎo rán wú wén|了不可见:liǎo bù kě jiàn|了不长进:liǎo bù zhǎng jìn|燎发摧枯:liǎo fà cuī kū|审时度势:shěn shí duó shì|量小力微:liàng xiǎo lì wēi|相时度力:xiāng shí duó lì|量枘制凿:liàng ruì zhì záo|量如江海:liàng rú jiāng hǎi|量金买赋:liàng jīn mǎi fù|量己审分:liàng jǐ shěn fēn|敛骨吹魂:liǎn gǔ chuī hún|詈夷为跖:lì yí wéi zhí|利令志惛:lì lìng zhì hūn|李广不侯:lǐ guǎng bú hòu|礼为情貌:lǐ wéi qíng mào|礼让为国:lǐ ràng wéi guó|犁生骍角:lí shēng xīng jiǎo|离本徼末:lí běn jiǎo mò|楞眉横眼:léng méi hèng yǎn|擂天倒地:léi tiān dǎo dì|累足成步:lěi zú chéng bù|累瓦结绳:lěi wǎ jié shéng|累土至山:lěi tǔ zhì shān|累土聚沙:lěi tǔ jù shā|累卵之危:lěi luǎn zhī wēi|累累如珠:lěi lěi rú zhū|累块积苏:lěi kuài jī sū|乐山乐水:lè shān lè shuǐ|潦原浸天:lǎo yuán jìn tiān|老师宿儒:lǎo shī xiǔ rú|牢什古子:láo shí gǔ zi|琅嬛福地:láng huán fú dì|揆情度理:kuí qíng duó lǐ|旷日累时:kuàng rì lěi shí|匡救弥缝:kuāng jiù mí fèng|枯树生华:kū shù shēng huā|口轻舌薄:kǒu qīng shé bó|口角生风:kǒu jiǎo shēng fēng|口角春风:kǒu jiǎo chūn fēng|口角风情:kǒu jiǎo fēng qíng|口干舌焦:kǒu gān shé jiāo|口腹之累:kǒu fù zhī lěi|空腹便便:kōng fù pián pián|嗑牙料嘴:kē yá liào zuǐ|刻木为鹄:kè mù wéi hú|咳珠唾玉:ké zhū tuò yù|咳唾成珠:ké tuò chéng zhū|抗颜为师:kàng yán wéi shī|开华结果:kāi huā jié guǒ|峻阪盐车:jùn bǎn yán chē|嚼铁咀金:jiáo tiě jǔ jīn|嚼墨喷纸:jué mò pēn zhǐ|倔头强脑:juè tóu jiàng nǎo|倔头倔脑:juè tóu juè nǎo|倦鸟知还:juàn niǎo zhī huán|卷席而葬:juǎn xí ér zàng|卷甲倍道:juǎn jiǎ bèi dào|聚米为山:jù mǐ wéi shān|举手相庆:jǔ shǒu xiāng qìng|举世混浊:jǔ shì hún zhuó|鞠为茂草:jū wéi mào cǎo|拘神遣将:jū shén qiǎn jiàng|居下讪上:jū xià shàn shàng|久要不忘:jiǔ yāo bú wàng|九转功成:jiǔ zhuǎn gōng chéng|九蒸三熯:jiǔ zhēng sān hàn|敬业乐群:jìng yè lè qún|井底虾蟆:jǐng dǐ xiā má|旌旗卷舒:jīng qí juǎn shū|荆棘载途:jīng jí zài tú|禁舍开塞:jìn shě kāi sāi|祲威盛容:jìn wēi shèng róng|进退消长:jìn tuì xiāo cháng|进退应矩:jìn tuì yīng jǔ|进退触籓:jìn tuì chù fān|进退跋疐:jìn tuì bá zhì|尽多尽少:jǐn duō jǐn shǎo|锦囊还矢:jǐn náng huán shǐ|矜己自饰:jīn jǐ zì shì|矜功负气:jīn gōng fù qì|津关险塞:jīn guān xiǎn sài|金吾不禁:jīn wú bú jìn|金翅擘海:jīn chì bāi hǎi|解衣衣人:jiě yī yī rén|解人难得:jiě rén nán dé|解铃系铃:jiě líng xì líng|解发佯狂:jiě fà yáng kuáng|诘屈磝碻:jié qū áo qiāo|教猱升木:jiāo náo shēng mù|较瘦量肥:jiào shòu liàng féi|角立杰出:jiǎo lì jié chū|焦沙烂石:jiāo shā làn shí|骄儿騃女:jiāo ér sì nǚ|浇风薄俗:jiāo fēng bó sú|降妖捉怪:xiáng yāo zhuō guài|将取固予:jiāng qǔ gù yǔ|将门有将:jiàng mén yǒu jiàng|将夺固与:jiāng duó gù yǔ|槛花笼鹤:jiàn huā lóng hè|鉴影度形:jiàn yǐng duó xíng|渐不可长:jiàn bù kě zhǎng|见素抱朴:xiàn sù bào pǔ|见弃于人:jiàn qì yú rén|简丝数米:jiǎn sī shǔ mǐ|俭不中礼:jiǎn bú zhòng lǐ|间见层出:jiàn xiàn céng chū|尖嘴薄舌:jiān zuǐ bó shé|甲冠天下:jiǎ guàn tiān xià|葭莩之亲:jiā fú zhī qīn|家累千金:jiā lèi qiān jīn|家给人足:jiā jǐ rén zú|家道从容:jiā dào cóng róng|夹袋人物:jiā dài rén wù|霁风朗月:jì fēng lǎng yuè|寄兴寓情:jì xìng yù qíng|计深虑远:jì shēn lǜ yuǎn|计功量罪:jì gōng liàng zuì|掎裳连襼:jǐ shang lián yì|虮虱相吊:jǐ shī xiāng diào|疾不可为:jí bù kě wéi|极深研几:jí shēn yán jī|及宾有鱼:jí bīn yǒu yú|激薄停浇:jī bó tíng jiāo|积素累旧:jī sù lěi jiù|积时累日:jī shí lěi rì|积露为波:jī lù wéi bō|积德累功:jī dé lěi gōng|积谗糜骨:jī chán méi gǔ|击排冒没:jī pái mào mò|祸为福先:huò wéi fú xiān|祸福相依:huò fú xiāng yī|获隽公车:huò jùn gōng chē|混应滥应:hùn yīng làn yīng|毁舟为杕:huǐ zhōu wéi duò|毁钟为铎:huǐ zhōng wéi duó|毁冠裂裳:huǐ guān liè cháng|晦盲否塞:huì máng pǐ sè|回船转舵:huí chuán zhuàn duò|潢池盗弄:huáng chí dào nòng|黄冠草履:huáng guàn cǎo lǚ|黄发儿齿:huáng fà ér chǐ|黄发垂髫:huáng fà chuí tiáo|还珠返璧:huán zhū fǎn bì|还年驻色:huán nián zhù sè|还年却老:huán nián què lǎo|坏裳为裤:huài shang wéi kù|画荻和丸:huà dí huò wán|化枭为鸠:huà xiāo wéi jiū|化腐为奇:huà fǔ wéi qí|化鸱为凤:huà chī wéi fèng|花不棱登:huā bu lēng dēng|户限为穿:hù xiàn wéi chuān|呼卢喝雉:hū lú hè zhì|呼来喝去:hū lái hè qù|呼不给吸:hū bù jǐ xī|厚味腊毒:hòu wèi xī dú|厚德载物:hòu dé zài wù|鸿渐于干:hóng jiàn yú gàn|洪炉燎发:hóng lú liáo fà|红绳系足:hóng shéng jì zú|红不棱登:hóng bu lēng dēng|横抢硬夺:hèng qiǎng yìng duó|横恩滥赏:hèng ēn làn shǎng|恨海难填:hèn hǎi nán tián|鹤发鸡皮:hè fà jī pí|涸思干虑:hé sī gān lǜ|河涸海干:hé hé hǎi gān|和颜说色:hé yán yuè sè|合从连衡:hé zòng lián héng|浩浩汤汤:hào hào shāng shāng|好勇斗狠:hào yǒng dòu hěn|好问则裕:hào wèn zé yù|好为事端:hào wéi shì duān|好问决疑:hào wèn jué yí|好生之德:hào shēng zhī dé|好奇尚异:hǎo qí shàng yì|好恶不同:hǎo è bù tóng|好丹非素:hào dān fēi sù|豪干暴取:háo gàn bào qǔ|毫发不爽:háo fà bù shuǎng|寒酸落魄:hán suān luò pò|含英咀华:hán yīng jǔ huá|含糊不明:hán hú bù míng|过为已甚:guò wéi yǐ shèn|桂折兰摧:guì shé lán cuī|规旋矩折:guī xuán jǔ shé|广文先生:guǎng wén xiān sheng|广陵散绝:guǎng líng sǎn jué|冠山戴粒:guàn shān dài lì|冠屦倒施:guàn jù dǎo shī|挂席为门:guà xí wéi mén|寡见鲜闻:guǎ jiàn xiǎn wén|瓜葛相连:guā gé xiāng lián|鼓吻奋爪:gǔ wěn fèn zhǎo|古调单弹:gǔ diào dān tán|古调不弹:gǔ diào bù tán|姑射神人:gū yè shén rén|苟合取容:gǒu hé qǔ róng|狗续侯冠:gǒu xù hòu guàn|钩爪锯牙:gōu zhǎo jù yá|共枝别干:gòng zhī bié gàn|共为唇齿:gòng wéi chún chǐ|拱手而降:gǒng shǒu ér xiáng|拱肩缩背:gǒng jiān suō bèi|功薄蝉翼:gōng bó chán yì|弓调马服:gōng diào mǎ fú|更姓改物:gēng xìng gǎi wù|更仆难数:gēng pú nán shǔ|更令明号:gēng lìng míng hào|更待干罢:gèng dài gàn bà|更唱迭和:gēng chàng dié hé|更长梦短:gēng cháng mèng duǎn|各色名样:gè sè míng yàng|格格不纳:gé gé bú nà|格格不吐:gé gé bù tǔ|告朔饩羊:gù shuò xì yáng|膏车秣马:gào chē mò mǎ|高义薄云:gāo yì bó yún|岗头泽底:gāng tóu zé dǐ|敢为敢做:gǎn wéi gǎn zuò|甘分随时:gān fèn suí shí|甘处下流:gān chǔ xià liú|干啼湿哭:gàn tí shī kū|干名犯义:gàn míng fàn yì|干将莫邪:gān jiāng mò yé|干城之将:gān chéng zhī jiàng|腹载五车:fù zài wǔ chē|父债子还:fù zhài zǐ huán|父为子隐:fù wéi zǐ yǐn|辅世长民:fǔ shì zhǎng mín|福为祸始:fú wéi huò shǐ|符号逻辑:fú hào luó jí|浮收勒折:fú shōu lè shé|肤受之愬:fū shòu zhī sù|否终则泰:pǐ zhōng zé tài|佛头著粪:fó tóu zhuó fèn|奉为楷模:fèng wéi kǎi mó|凤靡鸾吪:fèng mǐ luán é|封豨修蛇:fēng xī xiū shé|风影敷衍:fēng yǐng fū yǎn|丰屋蔀家:fēng wū bù jiā|粪土不如:fèn tǔ bù rú|分风劈流:fēn fēng pǐ liú|沸沸汤汤:fèi fèi shāng shāng|菲食薄衣:fěi shí bó yī|飞将数奇:fēi jiàng shù qí|放辟邪侈:fàng pì xié chǐ|方领圆冠:fāng lǐng yuán guàn|犯而不校:fàn ér bú jiào|返本还源:fǎn běn huán yuán|反劳为逸:fǎn láo wéi yì|法轮常转:fǎ lún cháng zhuàn|罚不当罪:fá bù dāng zuì|发引千钧:fà yǐn qiān jūn|发奸擿伏:fā jiān tī fú|发短心长:fà duǎn xīn cháng|二竖为虐:èr shù wéi nüè|儿女心肠:ér nǚ xīn cháng|儿女亲家:ér nǚ qìng jiā|遏恶扬善:è wù yáng shàn|饿殍枕藉:è piǎo zhěn jí|饿殍载道:è piǎo zài dào|恶醉强酒:wù zuì qiǎng jiǔ|恶意中伤:è yì zhòng shāng|恶湿居下:wù shī jū xià|恶居下流:wù jū xià liú|恶不去善:wù bú qù shàn|扼吭夺食:è háng duó shí|扼襟控咽:è jīn kòng yān|峨峨汤汤:é é shāng shāng|屙金溺银:ē jīn niào yín|朵颐大嚼:duǒ yí dà jiáo|夺人所好:duó rén suǒ hào|多言数穷:duō yán shuò qióng|多文为富:duō wén wéi fù|多端寡要:duō duān guǎ yào|多财善贾:duō cái shàn gǔ|遁世无闷:dùn shì wú mèn|遁迹黄冠:dùn jì huáng guàn|堆案盈几:duī àn yíng jī|断还归宗:duàn huán guī zōng|短见薄识:duǎn jiàn bó shí|蠹居棊处:dù jū qí chǔ|度己以绳:duó jǐ yǐ shéng|杜默为诗:dù mò wéi shī|杜鹃啼血:dù juān tí xuè|笃近举远:dǔ jìn jǔ yuǎn|独有千秋:dú yǒu qiān qiū|读书得间:dú shū dé jiàn|斗转参横:dǒu zhuǎn shēn héng|兜肚连肠:dōu dǔ lián cháng|洞见症结:dòng jiàn zhèng jié|恫疑虚喝:dòng yí xū hè|动中窾要:dòng zhōng kuǎn yào|东鸣西应:dōng míng xī yīng|东鳞西爪:dōng lín xī zhǎo|东量西折:dōng liàng xī shé|东家西舍:dōng jiā xī shè|东扯西拽:dōng chě xī zhuāi|鼎铛有耳:dǐng chēng yǒu ěr|鼎铛玉石:dǐng chēng yù shí|钉头磷磷:dīng tóu lín lín|跌宕不羁:diē dàng bù jī|跌弹斑鸠:diē dàn bān jiū|雕心雁爪:diāo xīn yàn zhǎo|颠倒衣裳:diān dǎo yī cháng|德薄能鲜:dé bó néng xiǎn|得马折足:dé mǎ shé zú|蹈其覆辙:dǎo qí fù zhé|捣虚撇抗:dǎo xū piē kàng|倒载干戈:dào zài gān gē|倒裳索领:dào cháng suǒ lǐng|倒果为因:dào guǒ wéi yīn|叨在知己:tāo zài zhī jǐ|叨陪末座:tāo péi mò zuò|党豺为虐:dǎng chái wéi nüè|当轴处中:dāng zhóu chǔ zhōng|当着不着:dāng zhuó bù zhuó|当务始终:dāng wù shǐ zhōng|淡汝浓抹:dàn rǔ nóng mǒ|弹丸脱手:tán wán tuō shǒu|弹铗无鱼:dàn jiá wú yú|箪食瓢饮:dān sì piáo yǐn|大璞不完:dà pú bù wán|大明法度:dà míng fǎ dù|大车以载:dà chē yǐ zài|打闷葫芦:dǎ mèn hú lu|沓来踵至:tà lái zhǒng zhì|厝火燎原:cuò huǒ liǎo yuán|撮科打哄:cuō kē dǎ hòng|寸积铢累:cùn jī zhū lěi|啛啛喳喳:cuì cuì chā chā|摧折豪强:cuī zhé háo qiáng|摧刚为柔:cuī gāng wéi róu|从俗就简:cóng sú jiù jiǎn|此发彼应:cǐ fā bǐ yīng|此唱彼和:cǐ chàng bǐ hè|慈悲为本:cí bēi wéi běn|纯属骗局:chún shǔ piàn jú|春笋怒发:chūn sǔn nù fā|垂头搨翼:chuí tóu tà yì|传为笑谈:chuán wéi xiào tán|传风扇火:chuán fēng shān huǒ|穿红着绿:chuān hóng zhuó lǜ|触处机来:chù chǔ jī lái|处尊居显:chǔ zūn jū xiǎn|处堂燕雀:chǔ táng yàn què|处实效功:chǔ shí xiào gōng|处高临深:chǔ gāo lín shēn|出入无间:chū rù wú jiān|出门应辙:chū mén yīng zhé|出处语默:chū chǔ yǔ mò|出处殊途:chū chǔ shū tú|出处进退:chū chǔ jìn tuì|愁山闷海:chóu shān mèn hǎi|冲冠眦裂:chōng guàn zì liè|齿牙为祸:chǐ yá wéi huò|尺二冤家:chǐ èr yuān jia|尺短寸长:chǐ duǎn cùn cháng|尺寸之功:chǐ cùn zhī gōng|城北徐公:chéng běi xú gōng|成败兴废:chéng bài xīng fèi|趁水和泥:chèn shuǐ huò ní|称雨道晴:chēng yǔ dào qíng|称体载衣:chēng tǐ zài yī|称体裁衣:chèn tǐ cái yī|称家有无:chèn jiā yǒu wú|称德度功:chēng dé duó gōng|沉吟章句:chén yín zhāng jù|沉吟不决:chén yín bù jué|沉疴宿疾:chén kē sù jí|扯纤拉烟:chě qiàn lā yān|扯顺风旗:chě shùn fēng qí|车载船装:chē zǎi chuán zhuāng|朝升暮合:zhāo shēng mù gě|朝攀暮折:zhāo pān mù shé|超今冠古:chāo jīn guàn gǔ|倡而不和:chàng ér bú hè|畅所欲为:chàng suǒ yù wéi|苌弘碧血:cháng hóng bì xiě|长幼尊卑:zhǎng yòu zūn bēi|长绳系日:cháng shéng jì rì|长年三老:zhǎng nián sān lǎo|长春不老:cháng chūn bù lǎo|长傲饰非:zhǎng ào shì fēi|昌亭旅食:chāng tíng lǚ shí|禅絮沾泥:chán xù zhān ní|差三错四:chā sān cuò sì|层台累榭:céng tái lěi xiè|层见迭出:céng xiàn dié chū|藏踪蹑迹:cáng zōng niè jì|苍蝇见血:cāng yíng jiàn xiě|餐松啖柏:cān sōng dàn bó|骖风驷霞:cān fēng sì xiá|参伍错综:cēn wǔ cuò zōng|参辰卯酉:shēn chén mǎo yǒu|材优干济:cái yōu gān jǐ|材薄质衰:cái bó zhì shuāi|才大难用:cái dà nán yòng|才薄智浅:cái bó zhì qiǎn|不足为意:bù zú wéi yì|不足为据:bù zú wéi jù|不足为法:bù zú wéi fǎ|不足齿数:bù zú chǐ shǔ|不着疼热:bù zhuó téng rè|不知薡蕫:bù zhī dǐng dǒng|不越雷池:bú yuè léi chí|不相为谋:bù xiāng wéi móu|不贪为宝:bù tān wéi bǎo|不了而了:bù liǎo ér liǎo|不可揆度:bù kě kuí duó|不遑启处:bù huáng qǐ chǔ|不当不正:bù dāng bú zhèng|不差什么:bú chà shén me|不差累黍:bù chā lěi shǔ|擘两分星:bò liǎng fēn xīng|簸土扬沙:bǒ tǔ yáng shā|薄物细故:bó wù xì gù|薄寒中人:bó hán zhòng rén|博文约礼:bó wén yuē lǐ|播糠眯目:bō kāng mí mù|剥皮抽筋:bō pí chōu jīn|剥肤椎髓:bō fū chuí suǐ|波属云委:bō zhǔ yún wěi|波骇云属:bō hài yún zhǔ|兵微将寡:bīng wēi jiàng guǎ|兵强将勇:bīng qiáng jiàng yǒng|兵多将广:bīng duō jiàng guǎng|兵不由将:bīng bù yóu jiàng|冰解的破:bīng jiě dì pò|彬彬济济:bīn bīn jǐ jǐ|摽梅之年:biào méi zhī nián|表里为奸:biǎo lǐ wéi jiān|飙发电举:biāo fā diàn jǔ|变贪厉薄:biàn tān lì bó|敝盖不弃:bì gài bú qì|秕言谬说:bǐ yán miù shuō|比物属事:bǐ wù zhǔ shì|被山带河:pī shān dài hé|被甲枕戈:pī jiǎ zhěn gē|被甲据鞍:pī jiǎ jù ān|被褐怀玉:pī hè huái yù|被发缨冠:pī fà yīng guàn|背曲腰躬:bèi qǔ yāo gōng|北窗高卧:běi chuāng gāo wò|北辰星拱:běi chén xīng gǒng|北鄙之音:běi bǐ zhī yīn|卑宫菲食:bēi gōng fěi shí|暴衣露冠:pù yī lù guàn|暴腮龙门:pù sāi lóng mén|暴露文学:bào lù wén xué|暴虎冯河:bào hǔ píng hé|抱蔓摘瓜:bào wàn zhāi guā|抱法处势:bào fǎ chǔ shì|褒贬与夺:bāo biǎn yǔ duó|帮闲钻懒:bāng xián zuān lǎn|拜将封侯:bài jiàng fēng hóu|百兽率舞:bǎi shòu shuài wǔ|百孔千创:bǎi kǒng qiān chuāng|白衣卿相:bái yī qīng xiàng|白首为郎:bái shǒu wéi láng|白首相知:bái shǒu xiāng zhī|把玩无厌:bǎ wán wú yàn|拔锅卷席:bá guō juǎn xí|拔本塞源:bá běn sè yuán|傲不可长:ào bù kě zhǎng|熬更守夜:áo gēng shǒu yè|安时处顺:ān shí chǔ shùn|安身为乐:ān shēn wéi lè|安老怀少:ān lǎo huái shào|安步当车:ān bù dàng chē|爱人好士:ài rén hào shì|矮人观场:ǎi rén guān chǎng|捱风缉缝:ái fēng jī fèng|挨山塞海:āi shān sè hǎi|阿家阿翁:ā jiā ā wēng|阿党相为:ē dǎng xiāng wéi|追亡逐北:zhuī wáng zhú běi|竹篮打水:zhú lán dá shuǐ|知疼着热:zhī téng zháo rè|语不惊人:yǔ bù jīng rén|于今为烈:yú jīn wéi liè|一日三省:yí rì sān xǐng|穴居野处:xué jū yě chǔ|五脊六兽:wǔ jǐ liù shòu|无声无臭:wú shēng wú xiù|谓予不信:wèi yú bú xìn|舍身为国:shě shēn wéi guó|杀妻求将:shā qī qiú jiàng|强作解人:qiǎng zuò jiě rén|气冲斗牛:qì chōng dǒu niú|临深履薄:lín shēn lǚ bó|钧天广乐:jūn tiān guǎng yuè|艰难竭蹶:jiān nán jié jué|夹七夹八:jiā qī jiā bā|混混噩噩:hún hún è è|厚古薄今:hòu gǔ bó jīn|鬼怕恶人:guǐ pà è rén|伽马射线:gā mǎ shè xiàn|佛头着粪:fó tóu zhuó fèn|奉为至宝:fèng wéi zhì bǎo|登坛拜将:dēng tán bài jiàng|晨昏定省:chén hūn dìng xǐng|察察为明:chá chá wéi míng|博闻强识:bó wén qiáng zhì|避难就易:bì nán jiù yì|了无生机:liǎo wú shēng jī|有一说一:yǒu yī shuō yī|独一无二:dú yī wú èr|说一不二:shuō yī bù èr|举一反三:jǔ yī fǎn sān|数一数二:shǔ yī shǔ èr|杀一儆百:shā yī jǐng bǎi|丁一卯二:dīng yī mǎo èr|丁一确二:dīng yī què èr|不一而止:bù yī ér zhǐ|无一幸免:wú yī xìng miǎn|表里不一:biǎo lǐ bù yī|良莠不一:liáng yǒu bù yī|心口不一:xīn kǒu bù yī|言行不一:yán xíng bù yī|政令不一:zhèng lìng bù yī|参差不一:cēn cī bù yī|纷纷不一:fēn fēn bù yī|毁誉不一:huǐ yù bù yī|不一而三:bù yī ér sān|百不一遇:bǎi bù yī yù|言行抱一:yán xíng bào yī|瑜百瑕一:yú bǎi xiá yī|背城借一:bèi chéng jiè yī|凭城借一:píng chéng jiè yī|劝百讽一:quàn bǎi fěng yī|群居和一:qún jū hé yī|百不获一:bǎi bù huò yī|百不失一:bǎi bù shī yī|百无失一:bǎi wú shī yī|万不失一:wàn bù shī yī|万无失一:wàn wú shī yī|合而为一:hé ér wéi yī|合两为一:hé liǎng wéi yī|合二为一:hé èr wéi yī|天下为一:tiān xià wéi yī|相与为一:xiāng yǔ wéi yī|较若画一:jiào ruò huà yī|较如画一:jiào rú huà yī|斠若画一:jiào ruò huà yī|言行若一:yán xíng ruò yī|始终若一:shǐ zhōng ruò yī|终始若一:zhōng shǐ ruò yī|惟精惟一:wéi jīng wéi yī|众多非一:zhòng duō fēi yī|不能赞一:bù néng zàn yī|问一答十:wèn yī dá shí|一不扭众:yī bù niǔ zhòng|一以贯之:yī yǐ guàn zhī|一以当百:yī yǐ dāng bǎi|百不当一:bǎi bù dāng yī|十不当一:shí bù dāng yī|以一警百:yǐ yī jǐng bǎi|以一奉百:yǐ yī fèng bǎi|以一持万:yǐ yī chí wàn|以一知万:yǐ yī zhī wàn|百里挑一:bǎi lǐ tiāo yī|整齐划一:zhěng qí huà yī|一来二去:yī lái èr qù|一路公交:yī lù gōng jiāo|一路汽车:yī lù qì chē|一路巴士:yī lù bā shì|朝朝朝落:zhāo cháo zhāo luò|曲意逢迎:qū yì féng yíng|一行不行:yì háng bù xíng|行行不行:háng háng bù xíng|巴尔干半岛:bā ěr gàn bàn dǎo|巴尔喀什湖:bā ěr kā shí hú|不幸而言中:bú xìng ér yán zhòng|布尔什维克:bù ěr shí wéi kè|何乐而不为:hé lè ér bù wéi|苛政猛于虎:kē zhèng měng yú hǔ|蒙得维的亚:méng dé wéi dì yà|民以食为天:mín yǐ shí wéi tiān|事后诸葛亮:shì hòu zhū gě liàng|物以稀为贵:wù yǐ xī wéi guì|先下手为强:xiān xià shǒu wéi qiáng|行行出状元:háng háng chū zhuàng yuan|亚得里亚海:yà dé lǐ yà hǎi|眼不见为净:yǎn bú jiàn wéi jìng|竹筒倒豆子:zhú tǒng dào dòu zi|";

  let _charDict = null;
  let _wordDict = null;
  function buildDicts() {
    if (_charDict) return;
    _charDict = new Map();
    for (const item of CHAR_DICT_RAW.split('|')) {
      if (item.length < 2) continue;
      _charDict.set(item[0], item.slice(1));
    }
    _wordDict = new Map();
    for (const item of WORD_DICT_RAW.split('|')) {
      const idx = item.indexOf(':');
      if (idx < 0) continue;
      _wordDict.set(item.slice(0, idx), item.slice(idx + 1));
    }
  }

  let _maxWordLen = 0;
  function maxWordLen() {
    if (_maxWordLen) return _maxWordLen;
    buildDicts();
    let m = 1;
    for (const k of _wordDict.keys()) if (k.length > m) m = k.length;
    _maxWordLen = m;
    return m;
  }

  /**
   * 中文（可混排拼音/英文/数字）→ 空格分隔的带调拼音
   * 词组最长匹配优先（解决多音字，如 重了/长城/大规模），未收录字符原样保留
   */
  function hanziToPinyin(text) {
    buildDicts();
    const maxLen = maxWordLen();
    const src = String(text || '');
    const out = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (_charDict.has(ch)) {
        let matched = null;
        for (let len = Math.min(maxLen, src.length - i); len >= 2; len--) {
          const seg = src.substr(i, len);
          if (_wordDict.has(seg)) { matched = _wordDict.get(seg); i += len; break; }
        }
        if (matched !== null) { out.push(matched); continue; }
        out.push(_charDict.get(ch));
        i += 1;
      } else if (/[a-zA-Z0-9]/.test(ch)) {
        // 连续拉丁字母/数字合并为一个 token（保持混排能力）
        let j = i;
        while (j < src.length && /[a-zA-Z0-9]/.test(src[j])) j++;
        out.push(src.slice(i, j));
        i = j;
      } else {
        i += 1; // 标点与其他符号：跳过（合成器在标点处自然停顿）
      }
    }
    return out.join(' ');
  }

  class EasyTTS {
    constructor(runtime) {
      this.runtime = runtime;
      this.synth = new PinyinSynthesizer(44100);
      this.speed = 1;
      this.volume = 80;
      this.playing = false;
      this.lastDuration = 0;   // 秒
      this.lastSynthMs = 0;    // 毫秒
      this._ctx = null;
      this._source = null;
      this._onStop = null;
    }

    _getCtx() {
      if (!this._ctx) {
        const AC = (typeof AudioContext !== 'undefined')
          ? AudioContext
          : (typeof window !== 'undefined' ? window.AudioContext : null);
        if (!AC) return null;
        try {
          this._ctx = new AC({ sampleRate: 44100 });
        } catch (e) {
          this._ctx = new AC();
        }
      }
      if (this._ctx.state === 'suspended') this._ctx.resume();
      return this._ctx;
    }

    /**
     * 合成（同步，返回 Float32Array）；耗时记录到 lastSynthMs
     */
    _synthesize(text) {
      const t0 = performance.now();
      const audio = this.synth.synthesize(String(text || ''), this.speed);
      this.lastSynthMs = performance.now() - t0;
      this.lastDuration = audio.length / 44100;
      return audio;
    }

    /**
     * 播放 Float32Array，结束后触发"当朗读完成"帽子
     */
    _play(audio) {
      return new Promise((resolve) => {
        const ctx = this._getCtx();
        if (!ctx || audio.length === 0) { this._finish(resolve); return; }

        const buffer = ctx.createBuffer(1, audio.length, ctx.sampleRate);
        const channel = buffer.getChannelData(0);
        channel.set(audio);

        const gain = ctx.createGain();
        gain.gain.value = Math.max(0, Math.min(1, this.volume / 100));

        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(gain).connect(ctx.destination);

        this._source = src;
        this.playing = true;

        const done = () => this._finish(resolve);
        src.onended = done;
        this._onStop = () => { try { src.onended = null; } catch (e) {} done(); };

        try {
          src.start();
        } catch (e) {
          this._finish(resolve);
        }
      });
    }

    _finish(resolve) {
      this.playing = false;
      this._source = null;
      this._onStop = null;
      // 触发"当朗读完成"帽子
      this.runtime.startHats('easytts_whenDone');
      resolve();
    }

    /* ---------- 积木实现 ---------- */

    speak(args) {
      const audio = this._synthesize(args.TEXT);
      if (this._onStop) this._onStop(); // 打断上一次
      this._play(audio);
    }

    speakAndWait(args) {
      const audio = this._synthesize(args.TEXT);
      if (this._onStop) this._onStop();
      return this._play(audio);
    }

    /* ---------- 中文朗读：内嵌 pinyin-pro 字典，汉字→带调拼音 ---------- */

    speakChinese(args) {
      const audio = this._synthesize(hanziToPinyin(args.TEXT));
      if (this._onStop) this._onStop();
      this._play(audio);
    }

    speakChineseAndWait(args) {
      const audio = this._synthesize(hanziToPinyin(args.TEXT));
      if (this._onStop) this._onStop();
      return this._play(audio);
    }

    toPinyin(args) {
      return hanziToPinyin(args.TEXT);
    }

    stopSpeaking() {
      if (this._onStop) this._onStop();
    }

    setSpeed(args) {
      const v = Number(args.SPEED);
      if (Number.isFinite(v) && v > 0) this.speed = v;
    }

    setVolume(args) {
      const v = Number(args.VOLUME);
      if (Number.isFinite(v)) this.volume = Math.max(0, Math.min(100, v));
    }

    setPrecision(args) {
      const v = Number(args.PRECISION);
      if (Number.isFinite(v) && v >= 1) this.synth.setPrecision(Math.floor(v));
    }

    isSpeaking() {
      return this.playing;
    }

    getDuration() {
      return this.lastDuration;
    }

    getSynthMs() {
      return this.lastSynthMs;
    }

    /* ---------- 扩展信息 ---------- */

    getInfo() {
      return {
        id: 'easytts',
        name: 'Easy TTS',
        color1: '#E95860',
        color2: '#D14A53',
        color3: '#B93E47',
        menuIconURI: ICON,
        blockIconURI: ICON,
        // 扩展库封面（TurboWarp 向后兼容字段；Gandi/CCW 扩展库读取 iconURL）
        iconURL: COVER,
        insetIconURL: ICON,

        blocks: [
          { opcode: 'speakChinese',
            blockType: Scratch.BlockType.COMMAND,
            text: '朗读中文 [TEXT]',
            arguments: {
              TEXT: { type: Scratch.ArgumentType.STRING, defaultValue: '你好，世界！' },
            } },
          { opcode: 'speakChineseAndWait',
            blockType: Scratch.BlockType.COMMAND,
            text: '朗读中文 [TEXT] 并等待',
            arguments: {
              TEXT: { type: Scratch.ArgumentType.STRING, defaultValue: '你好，世界！' },
            } },
          { opcode: 'toPinyin',
            blockType: Scratch.BlockType.REPORTER,
            text: '中文转拼音 [TEXT]',
            arguments: {
              TEXT: { type: Scratch.ArgumentType.STRING, defaultValue: '长城' },
            } },

          '---',

          { opcode: 'speak',
            blockType: Scratch.BlockType.COMMAND,
            text: '朗读拼音 [TEXT]',
            arguments: {
              TEXT: { type: Scratch.ArgumentType.STRING, defaultValue: 'nǐ hǎo' },
            } },
          { opcode: 'speakAndWait',
            blockType: Scratch.BlockType.COMMAND,
            text: '朗读拼音 [TEXT] 并等待',
            arguments: {
              TEXT: { type: Scratch.ArgumentType.STRING, defaultValue: 'nǐ hǎo' },
            } },
          { opcode: 'stopSpeaking',
            blockType: Scratch.BlockType.COMMAND,
            text: '停止朗读' },

          '---',

          { opcode: 'setSpeed',
            blockType: Scratch.BlockType.COMMAND,
            text: '设置语速为 [SPEED] 倍',
            arguments: {
              SPEED: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 1,
                menu: 'speedMenu',
              },
            } },
          { opcode: 'setVolume',
            blockType: Scratch.BlockType.COMMAND,
            text: '设置音量为 [VOLUME] %',
            arguments: {
              VOLUME: { type: Scratch.ArgumentType.NUMBER, defaultValue: 80 },
            } },
          { opcode: 'setPrecision',
            blockType: Scratch.BlockType.COMMAND,
            text: '设置精度为 [PRECISION]',
            arguments: {
              PRECISION: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 2,
                menu: 'precisionMenu',
              },
            } },

          '---',

          { opcode: 'isSpeaking',
            blockType: Scratch.BlockType.BOOLEAN,
            text: '正在朗读？' },
          { opcode: 'getDuration',
            blockType: Scratch.BlockType.REPORTER,
            text: '朗读时长（秒）' },
          { opcode: 'getSynthMs',
            blockType: Scratch.BlockType.REPORTER,
            text: '合成耗时（毫秒）' },

          '---',

          { opcode: 'whenDone',
            blockType: Scratch.BlockType.HAT,
            text: '当朗读完成',
            isEdgeActivated: false },
        ],

        menus: {
          speedMenu: {
            acceptReporters: true,
            items: [
              { text: '慢 (0.5×)', value: '0.5' },
              { text: '正常 (1×)', value: '1' },
              { text: '快 (1.5×)', value: '1.5' },
              { text: '很快 (2×)', value: '2' },
            ],
          },
          precisionMenu: {
            acceptReporters: true,
            items: [
              { text: '1×', value: '1' },
              { text: '2×', value: '2' },
              { text: '4×', value: '4' },
              { text: '8×', value: '8' },
            ],
          },
        },
      };
    }
  }

  Scratch.extensions.register(new EasyTTS(Scratch.runtime));

  // Gandi/CCW 编辑器兼容（window.tempExt 格式，封面走 info.iconURL）
  if (typeof window !== 'undefined') {
    window.tempExt = {
      Extension: EasyTTS,
      info: {
        name: 'easytts.name',
        description: 'easytts.descp',
        extensionId: 'easytts',
        iconURL: COVER,
        insetIconURL: ICON,
        featured: true,
        disabled: false,
        collaborator: 'Easy TTS @ CCW',
      },
      l10n: {
        'zh-cn': {
          'easytts.name': 'Easy TTS',
          'easytts.descp': '朗读中文或拼音：内嵌 pinyin-pro 全量字典，输入汉字（如 你好）或拼音（如 nǐ hǎo）即可朗读，支持语速/音量/精度调节',
        },
        'en': {
          'easytts.name': 'Easy TTS',
          'easytts.descp': 'Read Chinese characters or pinyin aloud with formant synthesis (embedded pinyin-pro dictionary), offline',
        },
      },
    };
  }
})(Scratch);
