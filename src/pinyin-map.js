/**
 * 汉语拼音 → ARPABET 音素映射
 *
 * 音素符号来自 SharpVox（DECtalk）的 PhonemeDefs.h，属于美式 ARPABET，
 * 另含日语元音扩展（YU 等）。汉语的塞擦/擦音在 ARPABET 中没有完全对应，
 * 采用发音部位最接近的音素近似。
 */

// 声母 → ARPABET（单个音素）
export const INITIAL_MAP = {
  b: 'B', p: 'P', m: 'M', f: 'F',
  d: 'D', t: 'T', n: 'N', l: 'L',
  g: 'G', k: 'K', h: 'HH',
  j: 'JH', q: 'CH', x: 'SH',
  zh: 'JH', ch: 'CH', sh: 'SH', r: 'R',
  z: 'JH', c: 'CH', s: 'S',
  y: 'Y', w: 'W',
};

// 韵母 → ARPABET 音素序列
export const FINAL_MAP = {
  // 单韵母
  a: ['AA'], o: ['AO'], e: ['ER'], i: ['IY'], u: ['UW'],
  'ü': ['YU'], v: ['YU'],
  // 复韵母
  ai: ['AY'], ei: ['EY'], ao: ['AW'], ou: ['OW'], er: ['ER'],
  // 鼻韵母
  an: ['AA', 'N'], en: ['AH', 'N'], ang: ['AA', 'NG'], eng: ['AH', 'NG'],
  ong: ['UH', 'NG'], in: ['IY', 'N'], ing: ['IY', 'NG'],
  un: ['UW', 'N'], 'ün': ['YU', 'N'], vn: ['YU', 'N'],
  // 齐齿呼
  ia: ['Y', 'AA'], ie: ['Y', 'EH'], iao: ['Y', 'AW'], iu: ['Y', 'OW'],
  ian: ['Y', 'AA', 'N'], iang: ['Y', 'AA', 'NG'], iong: ['Y', 'UH', 'NG'],
  // 合口呼
  ua: ['W', 'AA'], uo: ['W', 'AO'], uai: ['W', 'AY'], ui: ['W', 'EY'],
  uan: ['W', 'AA', 'N'], uang: ['W', 'AA', 'NG'], ueng: ['W', 'AH', 'NG'],
  // 撮口呼
  'üe': ['Y', 'EH'], ve: ['Y', 'EH'],
  'üan': ['Y', 'AA', 'N'], van: ['Y', 'AA', 'N'],
};

/** 归一化 pinyin-pro 的 ü 写法（v / ü → ü） */
export function normalizeFinal(final) {
  return (final || '').replace(/v/g, 'ü');
}

/**
 * 解析带声调数字拼音（如 "ni3"、"lv4"、"zhong1"）
 * @returns {{initial:string, final:string, tone:number, raw:string}}
 */
export function parsePinyin(pinyinWithTone) {
  const raw = String(pinyinWithTone);
  const m = raw.match(/^([a-züv]+)([0-5]?)$/i);
  if (!m) return { initial: '', final: normalizeFinal(raw), tone: 0, raw };
  const body = m[1].toLowerCase();
  const tone = m[2] ? Number(m[2]) : 0; // 0/5 视为轻声

  // y / w 是零声母标记：yi/yu/wu 等直接用韵母的音素，不额外加半元音
  const isYi = /^y(i|u|ü|v)$/.test(body);
  const isWu = /^wu$/.test(body);
  let initial = '', final;

  if (isYi) {
    final = body.slice(1);
    if (final === 'u' || final === 'v' || final === 'ü') final = 'ü';
  } else if (isWu) {
    final = 'u';
  } else {
    // 用 pinyin-pro 的切分结果优先；这里给出纯字符串兜底（最长声母优先）
    const INITIALS = ['zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l',
      'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w'];
    initial = INITIALS.find(i => body.startsWith(i)) || '';
    final = body.slice(initial.length);
  }

  return { initial, final: normalizeFinal(final), tone: tone === 5 ? 0 : tone, raw };
}

/**
 * 拼音 → ARPABET 音素数组
 * @param {string} py 带声调数字拼音
 * @param {{initial:string, final:string, tone:number}|null} seg pinyin-pro 的切分结果（可选，更准确）
 */
export function pinyinToPhonemes(py, seg) {
  const parsed = parsePinyin(py);
  if (seg) {
    parsed.initial = seg.initial || '';
    parsed.final = normalizeFinal(seg.final || parsed.final);
  }

  // y/w 零声母特例
  if ((parsed.initial === 'y' && /^(i|u|ü)$/.test(parsed.final)) ||
      (parsed.initial === 'w' && parsed.final === 'u')) {
    parsed.initial = '';
  }

  const initialPhon = parsed.initial ? (INITIAL_MAP[parsed.initial] || null) : null;

  // 舌尖元音 -i：zhi/chi/shi/ri/zi/ci/si 后的 i 实际是 [ɨ]/[ɿ]，
  // 用 IY（前高元音）F2≈2240 偏高；实验证明 IX 的 F2≈1710 更接近普通话。
  const RETROFLEX_INITIALS = ['zh', 'ch', 'sh', 'r', 'z', 'c', 's'];
  const isApicalI = RETROFLEX_INITIALS.includes(parsed.initial) && parsed.final === 'i';
  const finalPhons = isApicalI
    ? ['IX']
    : (FINAL_MAP[parsed.final] || FINAL_MAP[normalizeFinal(parsed.final)] || ['AA']);

  const phonemes = [];
  if (initialPhon) phonemes.push(initialPhon);
  phonemes.push(...finalPhons);

  return { ...parsed, initialPhon, finalPhons, phonemes };
}
