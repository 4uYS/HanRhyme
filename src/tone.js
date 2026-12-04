/**
 * 汉语声调 → SharpVox 的 <时长ms,目标基频Hz> 分段 F0 轮廓
 *
 * 原理（经实验验证）：
 *  - 尖括号内第二个参数是「目标基频 Hz」，正值表示 IIR 稳定音高，
 *    引擎会让音高从上一音素平滑滑向该目标；
 *  - 音高会被后续音素继承，直到下一个 <...> 改变；
 *  - 重复同一个元音音素分段不会产生喉塞，RMS 包络连续，
 *    因此可用来实现三声的「降-升」折线。
 */

// 可延长（承载声调）的元音音素
export const VOWELS = new Set([
  'IY', 'IH', 'EH', 'AE', 'IX', 'AX', 'ER', 'AH', 'AA', 'AO', 'UH', 'UW',
  'EY', 'AY', 'OY', 'AW', 'OW', 'YU', 'IR', 'XR', 'AR', 'OR', 'UR',
  'AYX', 'EYX', 'OYX', 'AWX', 'OWX', 'YUX',
  'JP_A', 'JP_I', 'JP_U', 'JP_E', 'JP_O',
]);

// 声调轮廓：相对基线 F0 的比例
// start = 音节起始（声母段）目标；points = 各元音段目标
export const TONE_PROFILES = {
  1: { name: '阴平', start: 1.15, points: [1.15] },              // 高平 55
  2: { name: '阳平', start: 0.92, points: [1.28] },              // 中升 35
  3: { name: '上声', start: 0.95, points: [0.72, 1.10] },        // 降升 214
  4: { name: '去声', start: 1.30, points: [0.68] },              // 高降 51
  0: { name: '轻声', start: 0.95, points: [0.95], short: true }, // 短促
};

export const DEFAULT_TONE_OPTIONS = {
  baseF0: 180,       // 基线基频 Hz（可调，女声可用 220）
  syllableMs: 190,   // 单音节时长 ms（默认偏快；300 为慢速朗读）
  onsetMs: 30,       // 声母/起始段时长（缩短以压缩字间辅音闭塞）
  shortMs: 20,       // 半元音/鼻尾等短音素时长
  lightRatio: 0.6,   // 轻声时长比例
  pitchSmooth: true, // 抗颤：消除声母→元音的音高折点，压缩极端落差
};

const hz = (ratio, base) => Math.round(Math.max(60, Math.min(500, ratio * base)));

/**
 * 把一个音节的音素序列编译为歌唱模式片段，例如
 *   HH<55,207>AW<245,207>
 *
 * @param {object} p 由 pinyinToPhonemes 返回的对象
 * @param {object} opts 声调选项
 * @returns {string} 不含方括号的片段
 */
export function syllableToNotation(p, opts = {}) {
  const o = { ...DEFAULT_TONE_OPTIONS, ...opts };
  const profile = TONE_PROFILES[p.tone] || TONE_PROFILES[0];
  const totalMs = Math.round(o.syllableMs * (profile.short ? o.lightRatio : 1));
  const phonemes = p.phonemes;

  if (!phonemes.length) return '';

  const hasInitial = !!p.initialPhon;
  const vowelPhonemes = phonemes.filter(x => VOWELS.has(x));
  // 短音素不含已单独处理的声母
  const shortPhonemes = phonemes.filter((x, i) => !VOWELS.has(x) && !(hasInitial && i === 0));

  if (!vowelPhonemes.length) {
    // 极少数纯辅音音节，直接等分
    const ms = Math.max(o.shortMs, Math.round(totalMs / phonemes.length));
    return phonemes.map(x => `${x}<${ms},${hz(profile.start, o.baseF0)}>`).join('');
  }

  // 时长预算：声母 + 短音素先扣除，剩余给元音
  const shortBudget = shortPhonemes.length * o.shortMs;
  const vowelBudget = Math.max(o.shortMs * vowelPhonemes.length, totalMs - shortBudget);

  // 元音段划分：三声需要「降」「升」两段
  let vowelSegs;
  if (p.tone === 3 && vowelPhonemes.length === 1) {
    const v = vowelPhonemes[0];
    const down = Math.round(vowelBudget * 0.42);
    vowelSegs = [
      { phon: v, ms: down, f0: profile.points[0] },
      { phon: v, ms: vowelBudget - down, f0: profile.points[1] },
    ];
  } else if (p.tone === 3) {
    const split = Math.max(1, Math.round(vowelPhonemes.length * 0.4));
    vowelSegs = [
      { phonemes: vowelPhonemes.slice(0, split), f0: profile.points[0] },
      { phonemes: vowelPhonemes.slice(split), f0: profile.points[1] },
    ];
    const per = vowelBudget / vowelPhonemes.length;
    vowelSegs[0].ms = Math.round(per * vowelSegs[0].phonemes.length);
    vowelSegs[1].ms = vowelBudget - vowelSegs[0].ms;
  } else {
    // 其余声调：所有元音共用一个目标点，平分时长
    const per = Math.round(vowelBudget / vowelPhonemes.length);
    vowelSegs = vowelPhonemes.map(v => ({ phon: v, ms: per, f0: profile.points[0] }));
    const used = vowelSegs.reduce((s, x) => s + x.ms, 0);
    vowelSegs[vowelSegs.length - 1].ms += vowelBudget - used;
  }

  // 抗颤：声母段改用元音第一个目标音高，消除声母→元音的 F0 竖直折点
  // （清辅音本身无音高，用它承接元音音高听感更自然，也不会产生音高突变）
  const onsetF0 = o.pitchSmooth ? profile.points[0] : profile.start;

  // 按顺序输出音素；短音素 F0：元音前用 onsetF0，元音后用最后一个点
  const lastF0 = profile.points[profile.points.length - 1];
  let vi = 0;
  let shortSeenVowel = false;
  const pieces = [];

  if (hasInitial) {
    pieces.push(`${p.initialPhon}<${o.onsetMs},${hz(onsetF0, o.baseF0)}>`);
  }

  for (let i = hasInitial ? 1 : 0; i < phonemes.length; i++) {
    const ph = phonemes[i];
    if (VOWELS.has(ph)) {
      const seg = vowelSegs[vi++];
      if (seg.phonemes) {
        const per = Math.round(seg.ms / seg.phonemes.length);
        seg.phonemes.forEach((x, j) => {
          const ms = j === seg.phonemes.length - 1
            ? seg.ms - per * (seg.phonemes.length - 1) : per;
          pieces.push(`${x}<${ms},${hz(seg.f0, o.baseF0)}>`);
        });
      } else {
        pieces.push(`${seg.phon}<${seg.ms},${hz(seg.f0, o.baseF0)}>`);
      }
      shortSeenVowel = true;
    } else {
      pieces.push(`${ph}<${o.shortMs},${hz(shortSeenVowel ? lastF0 : onsetF0, o.baseF0)}>`);
    }
  }

  // 三声单元音被拆成两段时，第二段（升）没有对应音素，需要额外输出
  while (vi < vowelSegs.length) {
    const seg = vowelSegs[vi++];
    if (seg.phonemes) {
      const per = Math.round(seg.ms / seg.phonemes.length);
      seg.phonemes.forEach((x, j) => {
        const ms = j === seg.phonemes.length - 1
          ? seg.ms - per * (seg.phonemes.length - 1) : per;
        pieces.push(`${x}<${ms},${hz(seg.f0, o.baseF0)}>`);
      });
    } else {
      pieces.push(`${seg.phon}<${seg.ms},${hz(seg.f0, o.baseF0)}>`);
    }
  }

  // 零声母：把第一个元音片段拆出短起始段以设定 F0 起点
  if (!hasInitial && vowelSegs.length) {
    const first = pieces.findIndex(x => /<(\d+),/.test(x));
    if (first >= 0) {
      const m = pieces[first].match(/^([A-Z]+)<(\d+),(\d+)>$/);
      if (m && Number(m[2]) > o.onsetMs + 10) {
        pieces[first] = `${m[1]}<${o.onsetMs},${hz(onsetF0, o.baseF0)}>` +
          `${m[1]}<${Number(m[2]) - o.onsetMs},${m[3]}>`;
      }
    }
  }

  return pieces.join('');
}
