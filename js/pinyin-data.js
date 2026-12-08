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
