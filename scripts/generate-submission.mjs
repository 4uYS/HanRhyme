/**
 * 自动生成「推流」材料：
 *  - submission/awesome.md   —— 可提交到 awesome 列表的 PR 文案
 *  - submission/turbowarp.md —— TurboWarp 官方扩展列表收录说明
 * 由 .github/workflows/pages.yml 在每次 push 时自动运行并提交。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const REPO = 'https://github.com/4uYS/HanRhyme';
const PAGES = 'https://4uys.github.io/HanRhyme/';
const EXT = PAGES + 'HanRhyme.js';
const DEMO = PAGES;
const API = 'https://a81f882e1195e4a6d.app.workbuddy.host/?sharecode=O3OQBVGOF3';
const now = new Date().toISOString();

const awesome = `# HanRhyme 汉韵

- **名称**: HanRhyme 汉韵
- **仓库**: ${REPO}
- **演示**: ${DEMO}
- **协议**: MIT
- **语言**: JavaScript (ESM)
- **描述**: 中文语音合成。拼音经 413 音节英文谐音表交给 DECtalk 英语自然连读，顺滑不颤；提供 ES Module、TurboWarp 扩展单文件、HTTP API 三种形态。完全离线、无需 API Key。
- **关键词**: tts, chinese, text-to-speech, dectalk, sharpvox, turbowarp, scratch, offline, pinyin
- **特性**:
  - 顺滑不颤（频谱时变率约 1.55，接近英语原声）
  - 默认纯谐音连读，可选音素+声调轮廓
  - 浏览器端 WASM 合成 + Node HTTP API 双形态
  - 一键加载的 TurboWarp 单文件扩展

<!-- 由 scripts/generate-submission.mjs 于 ${now} 自动生成 (v${pkg.version}) -->
`;

const turbowarp = `# 收录申请：HanRhyme 汉韵（中文 TTS 扩展）

- **Extension ID**: \`hanrhymeChineseTTS\`
- **扩展 URL**: \`${EXT}\`
- **名称**: HanRhyme 汉韵 - Chinese TTS
- **作者**: 4uYS
- **许可**: MIT
- **版本**: ${pkg.version}

## 简介

在 TurboWarp 中直接朗读中文的扩展。把拼音按 413 音节英文谐音表转成英文近似拼写，
交给 DECtalk/SharpVox 当英语朗读，因此自然连读、无音素边界的"颤"感。
单文件扩展内嵌了 pinyin-pro、谐音表与 WASM 引擎，完全离线运行。

## 积木

| 积木 | 功能 |
|---|---|
| \`朗读中文 [文字]\` | 朗读（不等待） |
| \`朗读中文 [文字] 并等待\` | 朗读并等待播放完成 |
| \`把 [文字] 转成英文谐音\` | 返回谐音串（调试） |
| \`停止所有朗读\` | 停止播放 |

## 说明

- 以 **非沙盒（unsandboxed）** 模式运行（需内嵌 WASM 与动态 import）。
- 音频通过 \`Scratch.vm.runtime.audioEngine.audioContext\` 播放，接入 Scratch 声音系统。
- 演示项目：${DEMO}
- 源码：${REPO}

<!-- 由 scripts/generate-submission.mjs 于 ${now} 自动生成 -->
`;

fs.mkdirSync(path.join(root, 'submission'), { recursive: true });
fs.writeFileSync(path.join(root, 'submission', 'awesome.md'), awesome);
fs.writeFileSync(path.join(root, 'submission', 'turbowarp.md'), turbowarp);
console.log('已生成 submission/awesome.md 与 submission/turbowarp.md');
