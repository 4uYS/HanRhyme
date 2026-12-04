/**
 * 构建 TurboWarp 单文件扩展：HanRhyme.js
 * 把浏览器入口 bundle（pinyin-pro + 谐音表 + sharpvox 胶水）和 WASM
 * 全部以 base64 内嵌进一个 unsandboxed 扩展文件。
 *
 * 运行：node build-extension.mjs
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const ROOT = new URL('./', import.meta.url).pathname;

// 1) 打包浏览器入口（自包含 ESM）
const entryBundle = '/tmp/ext_entry_bundle.mjs';
execFileSync('npx', [
  'esbuild', 'extension-entry.js',
  '--bundle', '--format=esm', '--platform=browser',
  '--alias:pinyin-pro=./src/vendor/pinyin-pro/index.mjs',
  `--outfile=${entryBundle}`, '--log-level=warning',
], { cwd: ROOT, stdio: 'inherit' });

const entryB64 = fs.readFileSync(entryBundle).toString('base64');
const wasmB64 = fs.readFileSync(ROOT + 'src/sharpvox.wasm').toString('base64');

// 小的 PNG 图标（内嵌 data URI）
const ICON = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">' +
  '<rect width="40" height="40" rx="9" fill="#2bb686"/>' +
  '<text x="20" y="27" font-size="22" text-anchor="middle" fill="#fff" font-family="sans-serif">汉</text>' +
  '</svg>'
);

const extension = `// Name: HanRhyme 汉韵 - Chinese TTS
// ID: hanrhymeChineseTTS
// Description: 中文语音合成：拼音经英文谐音表由 DECtalk 自然连读，顺滑不颤。离线可用。
// By: 4uYS
// License: MIT
// Context: HanRhyme 是项目名称，不要翻译。

(async function (Scratch) {
  "use strict";
  if (!Scratch.extensions.unsandboxed) {
    throw new Error("HanRhyme 需要以非沙盒 (unsandboxed) 模式运行");
  }

  // base64 → Uint8Array
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // 从 blob URL 动态 import 自包含入口模块
  const entryURL = URL.createObjectURL(new Blob([b64ToBytes("${entryB64}")], { type: "text/javascript" }));
  const entry = await import(entryURL);
  URL.revokeObjectURL(entryURL);

  // 创建 WASM 引擎（一次）
  const wasmBinary = b64ToBytes("${wasmB64}");
  const { Module, tts } = await entry.createEngine(wasmBinary);
  const textToPhonetic = entry.textToPhonetic;

  let g_sources = [];

  class HanRhyme {
    getInfo() {
      return {
        id: "hanrhymeChineseTTS",
        name: "HanRhyme 汉韵",
        blockIconURI: "${ICON}",
        color1: "#2bb686",
        color2: "#1e9e73",
        color3: "#17795a",
        blocks: [
          {
            opcode: "speak",
            blockType: Scratch.BlockType.COMMAND,
            text: "朗读中文 [WORDS]",
            arguments: {
              WORDS: {
                type: Scratch.ArgumentType.STRING,
                defaultValue: "你好，世界！",
              },
            },
          },
          {
            opcode: "speakAndWait",
            blockType: Scratch.BlockType.COMMAND,
            text: "朗读中文 [WORDS] 并等待",
            arguments: {
              WORDS: {
                type: Scratch.ArgumentType.STRING,
                defaultValue: "你好，世界！",
              },
            },
          },
          {
            opcode: "toPhonetic",
            blockType: Scratch.BlockType.REPORTER,
            text: "把 [WORDS] 转成英文谐音",
            arguments: {
              WORDS: {
                type: Scratch.ArgumentType.STRING,
                defaultValue: "你好世界",
              },
            },
          },
          {
            opcode: "stopAll",
            blockType: Scratch.BlockType.COMMAND,
            text: "停止所有朗读",
          },
        ],
      };
    }

    _synth(text) {
      // 中文 → 英文谐音串 → DECtalk 英语 TTS（顺滑不颤）
      const phonetic = textToPhonetic(Scratch.Cast.toString(text));
      const str = Module.stringToNewUTF8(phonetic);
      const length = Module._sv_speak(tts, str, 22050);
      Module._free(str);
      return { length };
    }

    _play(length) {
      const audioContext = Scratch.vm.runtime.audioEngine.audioContext;
      if (audioContext.state === "suspended") audioContext.resume();
      const audioBuffer = audioContext.createBuffer(1, length, 22050);
      const channelData = audioBuffer.getChannelData(0);
      const samples = Module._sv_samples(tts) >> 1;
      for (let i = 0; i < length; i++) channelData[i] = Module.HEAP16[samples + i] / 32768;
      const source = audioContext.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(audioContext.destination);
      g_sources.push(source);
      return source;
    }

    // 不等待：朗读后立即返回
    speak(args) {
      const { length } = this._synth(args.WORDS);
      if (length > 0) this._play(length);
    }

    // 等待播放完成
    speakAndWait(args) {
      return new Promise((resolve) => {
        const { length } = this._synth(args.WORDS);
        if (length <= 0) return resolve();
        const source = this._play(length);
        source.onended = () => {
          g_sources = g_sources.filter((x) => x !== source);
          resolve();
        };
      });
    }

    toPhonetic(args) {
      return textToPhonetic(Scratch.Cast.toString(args.WORDS));
    }

    stopAll() {
      for (const s of g_sources) { try { s.stop(); } catch (e) {} }
      g_sources = [];
    }
  }

  Scratch.extensions.register(new HanRhyme());
})(Scratch);
`;

const OUT = ROOT + 'HanRhyme.js';
fs.writeFileSync(OUT, extension);
console.log('已生成 ' + OUT + ' (' + extension.length + ' 字符)');
