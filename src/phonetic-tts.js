// 谐音 + 声调（第三条路）
// 音色来源：413 音节英文谐音表 → DECtalk 英语 TTS 自然连读（不产生音素边界的"颤"）
// 声调来源：在 TTS 文本里用 [:pitch N] 逐音节叠加；升降调用"元音拆分 + 段内 pitch"。
// 实测：[:pitch N]（空格分隔）逐音节生效；拆元音 + 双 pitch 可做出二声升/三声降升/四声降。
// 刻意不使用 [PHONEME<时长,音高>] 歌唱模式——那是"颤"的根源。

import { PINYIN_PHONETIC_SEG } from './phonetic-map-seg.js';

// 四声的起始/中段/结束音高（相对 baseF0 倍率）
// 一声：高平；二声：低升；三声：中降升；四声：高降；轻声：中短
export const TONE_CONTOUR = {
  1: { start: 1.17, mid: 1.15, end: 1.02 },  // 阴平 55 → 高平（引擎自然微降已计入）
  2: { start: 0.80, mid: 0.95, end: 1.28 },  // 阳平 35 → 升
  3: { start: 1.00, mid: 0.67, end: 1.11 },  // 上声 214 → 降升
  4: { start: 1.40, mid: 0.90, end: 0.72 },  // 去声 51 → 高降
  0: { start: 0.95, mid: 0.95, end: 0.95 },  // 轻声
};

export const DEFAULT_PHONETIC_OPTIONS = {
  baseF0: 180,        // 调域中心 Hz
  mode: 'contour',    // 'contour' 轮廓式 | 'level' 平台式 | 'plain' 无声调
  useNativeWords: false, // true 时用真实英文单词表（音色更接近英语，中文音准略降）
};

let _pinyinFn = null;
export function setPinyinFn(fn) { _pinyinFn = fn; }

const hz = (ratio, base) => Math.round(base * ratio);

/**
 * 把带连字符的谐音词拆成 { onset, body, tail }。
 * 'sh-ir' → onset='sh' body='ir' tail='r'
 * 'mah'   → onset='m'  body='ah' tail='h'
 * 'ah'    → onset=''   body='ah' tail='h'
 */
function splitPhonetic(seg) {
  let onset = '', body = seg;
  if (seg.includes('-')) {
    const i = seg.indexOf('-');
    onset = seg.slice(0, i);
    body = seg.slice(i + 1);
  } else {
    const onsets = ['sh', 'ch', 'zh', 'dz', 'ts', 'j', 'q', 'x', 'b', 'p', 'm', 'f',
      'd', 't', 'n', 'l', 'g', 'k', 'h', 'r', 'z', 'c', 's', 'y', 'w'];
    for (const o of onsets) {
      if (seg.startsWith(o) && seg.length > o.length + 1) {
        onset = o; body = seg.slice(o.length); break;
      }
    }
  }
  // body 拆出最后一个辅音作为 tail（用于段内 pitch 落点）
  const m = body.match(/^(.*?)([bcdfghjklmnpqrstvwxyz]?)$/);
  const core = m ? m[1] : body;
  const tail = m ? m[2] : '';
  return { onset, body, core: core || body, tail };
}

/**
 * 中文文本 → 带声调的英文谐音 TTS 文本
 * @returns {{ text: string, syllables: Array<{pinyin,tone,phonetic,pitches,text}> }}
 */
export function textToTonedPhonetic(text, opts = {}) {
  if (!_pinyinFn) throw new Error('请先 setPinyinFn(pinyin)');
  const o = { ...DEFAULT_PHONETIC_OPTIONS, ...opts };
  const items = _pinyinFn(String(text), { toneType: 'num', type: 'array' });
  const out = [];
  const syllables = [];

  for (const item of items) {
    const s = String(item);
    const m = s.match(/^([a-züv]+)([0-5])?$/i);
    if (!m) {
      if (/[，,]/.test(s)) out.push(',');
      else if (/[。．.!！?？]/.test(s)) out.push('.');
      continue;
    }
    const bare = m[1].toLowerCase().replace(/v/g, 'ü');
    const tone = m[2] ? +m[2] : 0;
    const seg = PINYIN_PHONETIC_SEG[bare];
    if (!seg) continue;

    const c = TONE_CONTOUR[tone] || TONE_CONTOUR[0];
    const { onset, body, core, tail } = splitPhonetic(seg);
    const clean = seg.replace(/-/g, '');
    let piece;
    const pitches = [];

    if (o.mode === 'plain') {
      piece = clean;
    } else if (o.mode === 'level' || tone === 0) {
      // 平台式：一个调级（取 start 与 mid 均值，声调区分靠高低）
      const p = hz((c.start + c.mid) / 2, o.baseF0);
      piece = `[:pitch ${p}] ${clean}`;
      pitches.push(p);
    } else {
      // 轮廓式：声母 + 核心元音（起始 pitch）→ 尾音/重复元音（结束 pitch）
      const p0 = hz(c.start, o.baseF0);
      const p1 = hz(c.end, o.baseF0);
      pitches.push(p0, p1);
      if (tone === 1) {
        // 一声高平：一个高平台即可
        piece = `[:pitch ${p0}] ${clean}`;
      } else {
        // 二/三/四声：拆元音，前段起始音高 + 后段目标音高
        const head = (onset + core) || body.slice(0, 1);
        const last = tail || body.slice(-1);
        piece = `[:pitch ${p0}] ${head} [:pitch ${p1}] ${last}`;
      }
    }
    out.push(piece);
    syllables.push({ pinyin: s, tone, phonetic: seg, pitches, text: piece });
  }

  return { text: out.join(' ').trim(), syllables };
}
