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
  // 用户设置的音色/语速/音调/音量命令，作为前缀作用于后续每次朗读
  let g_voiceCmd = "";
  let g_rateCmd = "";
  let g_pitchCmd = "";
  let g_volumeCmd = "";
  function prefixCmd() {
    return [g_voiceCmd, g_rateCmd, g_pitchCmd, g_volumeCmd].filter(Boolean).join(" ");
  }
  const VOICE_MENU = [
    ["默认", ""], ["Beth 女声", "beth"], ["Chris 中性", "chris"],
    ["Deborah 清晰", "deborah"], ["Jack 男声", "jack"], ["Jess 女声", "jess"],
    ["John 男声", "john"], ["Matt 低沉", "matt"], ["Pirate 海盗", "pirate"],
    ["Tommy 童声", "tommy"], ["Whisper 耳语", "whisper"],
  ];

  class HanRhyme {
    getInfo() {
      return {
        id: "hanrhymeChineseTTS",
        name: "HanRhyme 汉韵",
        blockIconURI: "${ICON}",
        color1: "#2bb686",
        color2: "#1e9e73",
        color3: "#17795a",
        menus: {
          voices: {
            acceptReporters: true,
            items: VOICE_MENU,
          },
        },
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
            opcode: "setVoice",
            blockType: Scratch.BlockType.COMMAND,
            text: "设置音色为 [VOICE]",
            arguments: {
              VOICE: { type: Scratch.ArgumentType.STRING, menu: "voices", defaultValue: "" },
            },
          },
          {
            opcode: "setRate",
            blockType: Scratch.BlockType.COMMAND,
            text: "设置语速为 [RATE] (40慢-600快)",
            arguments: {
              RATE: { type: Scratch.ArgumentType.NUMBER, defaultValue: 180 },
            },
          },
          {
            opcode: "setPitch",
            blockType: Scratch.BlockType.COMMAND,
            text: "设置音调为 [PITCH] Hz (40-500)",
            arguments: {
              PITCH: { type: Scratch.ArgumentType.NUMBER, defaultValue: 180 },
            },
          },
          {
            opcode: "setVolume",
            blockType: Scratch.BlockType.COMMAND,
            text: "设置音量为 [VOL] (0-100)",
            arguments: {
              VOL: { type: Scratch.ArgumentType.NUMBER, defaultValue: 60 },
            },
          },
          {
            opcode: "resetVoice",
            blockType: Scratch.BlockType.COMMAND,
            text: "重置音色与音效",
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
      // 前置用户设置的音色/语速/音调/音量命令
      let phonetic = textToPhonetic(Scratch.Cast.toString(text));
      const pre = prefixCmd();
      if (pre) phonetic = pre + " " + phonetic;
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

    setVoice(args) {
      const v = Scratch.Cast.toString(args.VOICE).trim();
      g_voiceCmd = v ? \`[:voice \${v}]\` : "";
    }

    setRate(args) {
      const n = Math.max(40, Math.min(600, Math.round(Scratch.Cast.toNumber(args.RATE))));
      g_rateCmd = \`[:rate \${n}]\`;
    }

    setPitch(args) {
      const n = Math.max(40, Math.min(500, Math.round(Scratch.Cast.toNumber(args.PITCH))));
      g_pitchCmd = \`[:pitch \${n}]\`;
    }

    setVolume(args) {
      const n = Math.max(0, Math.min(100, Math.round(Scratch.Cast.toNumber(args.VOL))));
      g_volumeCmd = \`[:volume \${n}]\`;
    }

    resetVoice() {
      g_voiceCmd = ""; g_rateCmd = ""; g_pitchCmd = ""; g_volumeCmd = "";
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
