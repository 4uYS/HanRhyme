// TurboWarp 扩展专用浏览器入口（纯浏览器，不含 node:fs 分支）
// 打包后作为 blob ESM 在 unsandboxed 扩展里 import。
import { pinyin } from 'pinyin-pro';
import { pinyinToPhonetic } from './src/phonetic-map.js';
import SharpVoxModule from './src/sharpvox.mjs';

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

// 中文 → 英文谐音串（与默认引擎 phonetic 完全一致）
// DECtalk 内联命令（[:voice X] / [:pitch N] / [:rate N] / [:volume N] /
// [:tone a,b] / [:klattsch on|off] / [:custom ...]）按段切分后原样透传，
// 这样扩展里也能切换音色、语速、音调。
export function textToPhonetic(text) {
  const raw = String(text);
  const parts = raw.split(/(\[:[^\]]*\])/g).filter((s) => s !== '');
  const out = [];
  for (const part of parts) {
    if (/^\[:[^\]]*\]$/.test(part)) {
      out.push(part);
    } else {
      const ph = chineseToPhonetic(part);
      if (ph) out.push(ph);
    }
  }
  return out.join(' ');
}

// 用 wasmBinary 创建引擎（locateFile 置空，避免 fetch wasm）
// 返回 { Module, tts }：Module 含 stringToNewUTF8/_sv_speak 等方法，tts 为引擎实例
export async function createEngine(wasmBinary) {
  const Module = await SharpVoxModule({ wasmBinary, locateFile: () => '' });
  return { Module, tts: Module._sv_create() };
}

