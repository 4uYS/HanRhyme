/**
 * SharpVox 中文语音合成（普通 JS 模块，不依赖 Turbowarp / Scratch）
 *
 * 默认方案（用户试听后选定）——纯谐音英文连读：
 *   中文 → pinyin-pro 拼音 → 413 音节英文谐音表 → DECtalk 英语 TTS 自然连读
 *   顺滑不颤、自然连读；代价是不带汉语四声轮廓。
 *
 * 可选方案（engine:'phoneme'）——音素 + 声调曲线：
 *   拼音 → ARPABET 音素 → 用 <时长,目标基频Hz> 分段画出四声 F0 轮廓。
 *   有四声，但音素边界固有"颤"感。
 *
 * 用法：
 *   import { ChineseTTS, textToPhonetic, textToNotation, pcmToWav } from './index.js';
 *   const tts = await ChineseTTS.create();
 *   const pcm  = tts.speak('你好，世界！');                  // 纯谐音（默认）
 *   const pcm2 = tts.speak('你好', { engine: 'phoneme' });   // 旧音素+声调
 *   const wav  = pcmToWav(pcm);
 */

import { pinyin, getInitialAndFinal } from 'pinyin-pro';
import { pinyinToPhonemes } from './pinyin-map.js';
import { pinyinToPhonetic } from './phonetic-map.js';
import { syllableToNotation, DEFAULT_TONE_OPTIONS } from './tone.js';

export { pinyinToPhonemes, pinyinToPhonetic, syllableToNotation, DEFAULT_TONE_OPTIONS };

const SAMPLE_RATE = 22050;

/**
 * 中文文本 → 英文谐音串（默认发音方案）
 *
 * 每个汉字按 413 音节谐音表转成英文近似拼写，用空格连接后交给 DECtalk
 * 当英语朗读。引擎按英语自然处理连读与重音，不会产生音素边界的"颤"。
 * 标点/空格/非汉字字符被忽略——由 DECtalk 自身的英文韵律连读。
 *
 * 这与 A/B 试听页里的 B 方案（英文谐音_*.wav）完全一致。
 */
function chineseToPhonetic(text) {
  const items = pinyin(String(text), { toneType: 'num', type: 'array' });
  const out = [];
  for (const item of items) {
    const s = String(item);
    if (/^[a-züv]+[0-5]?$/i.test(s)) {
      const ph = pinyinToPhonetic(s);
      if (ph) out.push(ph);
    }
  }
  return out.join(' ');
}

export function textToPhonetic(text) {
  const raw = String(text);
  // DECtalk 内联命令（[:voice x] / [:pitch N] / [:rate N] / [:volume N]
  // / [:tone a,b] / [:klattsch on|off] / [:custom ...] 等）必须原样透传给引擎。
  // 按命令切段：命令段直接保留，普通段才做中文→谐音转换，避免命令被逐字拆散。
  const parts = raw.split(/(\[:[^\]]*\])/g).filter((s) => s !== '');
  const out = [];
  for (const part of parts) {
    if (/^\[:[^\]]*\]$/.test(part)) {
      out.push(part);           // 内联命令原样透传
    } else {
      const ph = chineseToPhonetic(part);
      if (ph) out.push(ph);
    }
  }
  return out.join(' ');
}

/**
 * 文本 → SharpVox 歌唱模式记谱字符串（旧「音素+声调」方案用）
 *
 * 关键：连续的汉字音节合并进同一个方括号 [...]。
 * 每个 [...] 结束时引擎会在 word 边界插入约 110~150ms 静音：
 *  - 逐字用独立方括号 → 字间出现 ~120~155ms 空白（过宽，本次要修的问题）；
 *  - 连续字合并为单个方括号 → 字间几乎连续；
 *  - 标点处断开方括号 → 恰好利用这段 word-end 静音作为自然的句读停顿。
 * 因此标点只负责「断句」，不再额外输出 ,/;/. token（那会叠加到 ~500ms）。
 */
export function textToNotation(text, options = {}) {
  const items = pinyin(String(text), { toneType: 'num', type: 'array' });
  const parts = [];
  let syllableBuf = [];

  const flush = () => {
    if (syllableBuf.length) {
      parts.push(`[${syllableBuf.join('')}]`);
      syllableBuf = [];
    }
  };

  for (const item of items) {
    if (/^[a-züv]+[0-5]?$/i.test(item)) {
      const bare = item.replace(/[0-5]/g, '');
      const seg = getInitialAndFinal(bare);
      const p = pinyinToPhonemes(item, seg);
      const note = syllableToNotation(p, options);
      if (note) syllableBuf.push(note);
    } else if (/[，,。．.!！?？；;：:]/.test(item)) {
      // 标点只断句：flush 后由方括号边界产生 word-end 静音作为停顿
      flush();
    }
    // 空格与其它字符忽略（英文/数字暂不朗读）
  }
  flush();

  return parts.join(' ');
}

/** Float32 PCM → 16-bit WAV ArrayBuffer */
export function pcmToWav(samples, sampleRate = SAMPLE_RATE) {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const str = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

  str(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);            // PCM
  view.setUint16(22, 1, true);            // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, dataBytes, true);

  let off = 44;
  for (const s of samples) {
    const v = Math.max(-1, Math.min(1, s));
    view.setInt16(off, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    off += 2;
  }
  return buffer;
}

export class ChineseTTS {
  constructor(Module, tts, options = {}) {
    this.module = Module;
    this.tts = tts;
    this.options = options;
    this.sampleRate = SAMPLE_RATE;
  }

  /** 异步创建实例（Node 需提供 wasmBinary，浏览器自动按同目录加载） */
  static async create(options = {}) {
    let { default: SharpVoxModule } = await import('./sharpvox.mjs');
    const moduleArgs = { locateFile: () => options.wasmUrl || 'sharpvox.wasm' };

    let wasmBinary = options.wasmBinary;
    if (!wasmBinary && typeof process !== 'undefined' && process.versions?.node) {
      // Node 环境：从磁盘读取 wasm
      const fs = await import('node:fs');
      const wasmPath = options.wasmPath || new URL('./sharpvox.wasm', import.meta.url);
      wasmBinary = fs.readFileSync(wasmPath);
    }
    if (wasmBinary) moduleArgs.wasmBinary = wasmBinary;

    const Module = await SharpVoxModule(moduleArgs);
    return new ChineseTTS(Module, Module._sv_create(), options);
  }

  /** 直接朗读记谱 / 谐音字符串（低级接口） */
  speakNotation(notation) {
    const M = this.module;
    const str = M.stringToNewUTF8(notation);
    const length = M._sv_speak(this.tts, str, this.sampleRate);
    M._free(str);
    if (length <= 0) return new Float32Array(0);
    const ptr = M._sv_samples(this.tts) >> 1;
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) out[i] = M.HEAP16[ptr + i] / 32768;
    return out;
  }

  /**
   * 裁剪尾部静音（旧「音素+声调」方案用）：SharpVox 会在记谱末尾强制追加 ~150ms 的 terminal SIL，
   * 从后往前找最后一个有能量的窗口，只保留 trimTailMs 毫秒的静音（默认 8ms）。
   */
  trimTail(buf, trimTailMs = 8, th = 0.006) {
    if (trimTailMs == null || trimTailMs < 0) return buf;
    const win = Math.max(1, Math.round(this.sampleRate * 0.005));
    let last = buf.length - 1;
    for (let i = buf.length - win; i >= 0; i -= win) {
      let e = 0;
      for (let j = i; j < i + win; j++) e += buf[j] * buf[j];
      if (Math.sqrt(e / win) > th) { last = i + win - 1; break; }
    }
    const end = Math.min(buf.length, last + Math.round(this.sampleRate * trimTailMs / 1000));
    return end < buf.length ? buf.slice(0, end) : buf;
  }

  /**
   * 朗读中文文本，返回 Float32 PCM。
   * 默认 engine='phonetic'：纯谐音英文连读（顺滑不颤，无四声）——与用户试听选定的方案一致。
   * engine='phoneme'：旧「音素 + <时长,音高> 声调曲线」方案（有四声，略有颤感）。
   */
  speak(text, options = {}) {
    const opts = { ...this.options, ...options };
    if ((opts.engine || 'phonetic') === 'phoneme') {
      const notation = textToNotation(text, opts);
      const pcm = this.speakNotation(notation);
      return this.trimTail(pcm, opts.trimTailMs !== undefined ? opts.trimTailMs : 8);
    }
    // 默认：纯谐音。忠实复刻 A/B 试听页 B 方案，不做尾部裁剪。
    return this.speakNotation(textToPhonetic(text));
  }

  /** 仅用旧「音素+声调」方案朗读（便于 A/B 对比） */
  speakPhoneme(text, options = {}) {
    return this.speak(text, { ...options, engine: 'phoneme' });
  }

  /** 朗读中文文本，返回 WAV ArrayBuffer */
  speakToWav(text, options = {}) {
    return pcmToWav(this.speak(text, options), this.sampleRate);
  }

  destroy() {
    this.module._sv_destroy(this.tts);
    this.tts = null;
  }
}

export default ChineseTTS;
