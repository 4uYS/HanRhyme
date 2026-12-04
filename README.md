# 汉韵 HanRhyme

[![GitHub Pages](https://img.shields.io/badge/demo-GitHub%20Pages-2bb686)](https://4uys.github.io/HanRhyme/)
[![TurboWarp Extension](https://img.shields.io/badge/TurboWarp-extension-5b8cff)](https://turbowarp.org/editor?extension=https://4uys.github.io/HanRhyme/HanRhyme.js)
[![License: MIT](https://img.shields.io/badge/license-MIT-gray)](LICENSE)

> 中文语音合成：拼音经 413 音节英文谐音表，交给 DECtalk 英语自然连读——顺滑不颤。

汉韵把 Turbowarp 的 [SharpVox/DECtalk 扩展](https://extensions.turbowarp.org/NishiOwO/dectalk.js) 改造成**标准 ES Module**，并加上中文朗读能力。相比逐音素画声调轮廓的方案（音素边界固有"颤"感），谐音方案让 DECtalk 按英语自然连读，音色顺滑、无颤。完全离线，无需联网、无需 API Key。

「汉」指汉语、汉字，「韵」指音韵、韵律——用英文谐音桥接、让 DECtalk 自然连读出汉语的韵味（HanRhyme）。

## 在线体验

| 入口 | 地址 |
|---|---|
| GitHub Pages 演示（浏览器端 WASM） | https://4uys.github.io/HanRhyme/ |
| TurboWarp 一键加载 | https://turbowarp.org/editor?extension=https://4uys.github.io/HanRhyme/HanRhyme.js |
| HTTP API 服务 + UI | https://a81f882e1195e4a6d.app.workbuddy.host/?sharecode=O3OQBVGOF3 |

## 方案

默认（纯谐音，顺滑不颤）：

```
中文 → pinyin-pro 拼音 → 英文谐音表（src/phonetic-map.js）
     → 空格连接 → DECtalk 英语 TTS 自然连读 → WASM PCM → WAV
```

可选（音素 + 声调曲线，有四声但略有颤）：`speak(text, { engine: 'phoneme' })`。

## 仓库结构（两类 JS 分开）

```
HanRhyme/
├── index.html              # GitHub Pages 主页（纯前端试听）
├── api.html                # HTTP API 说明
├── turbowarp.html          # TurboWarp 扩展安装说明
├── HanRhyme.js             # 【扩展专用 JS】TurboWarp 单文件扩展（自动生成，含内嵌 WASM）
├── build-extension.mjs     # 扩展构建脚本
├── extension-entry.js      # 扩展打包入口
├── server.mjs              # Node HTTP API 服务（/api/speak 等）
├── src/                    # 【原生 JS 模块】
│   ├── index.js            # 主模块 ChineseTTS / textToPhonetic / textToNotation / pcmToWav
│   ├── phonetic-map.js     # 拼音 → 英文谐音表
│   ├── phonetic-map-seg.js # 带连字符谐音表（声调实验用）
│   ├── phonetic-tts.js     # 谐音+声调实验（plain/level/contour）
│   ├── pinyin-map.js       # 拼音 → ARPABET 音素
│   ├── tone.js             # 四声 <时长,音高> 轮廓
│   ├── sharpvox.mjs/.wasm  # SharpVox WASM 引擎
│   └── vendor/pinyin-pro/  # pinyin-pro ESM（浏览器离线用）
├── .github/workflows/
│   └── pages.yml           # push 时自动部署 GitHub Pages
└── scripts/
    └── generate-submission.mjs  # 自动生成收录/PR 材料
```

## 作为模块使用

```js
import { ChineseTTS, textToPhonetic, pcmToWav } from './src/index.js';

const tts = await ChineseTTS.create({ wasmUrl: './src/sharpvox.wasm' });
const pcm = tts.speak('你好世界');        // Float32Array @ 22050Hz
const wav = pcmToWav(pcm);               // ArrayBuffer
console.log(textToPhonetic('你好世界'));  // "nee how shir jyeh"
```

Node 端用 `ChineseTTS.create({ wasmBinary: fs.readFileSync('./src/sharpvox.wasm') })`。

## 音色与音效（DECtalk 内联命令）

默认纯谐音方案支持 DECtalk 内联命令，直接写进文本即可，全程生效：

```
[:voice pirate] 你好世界          # 切换音色
[:rate 220] 你好                  # 语速 40-600
[:pitch 200] 你好                 # 音调 40-500Hz
[:volume 80] 你好                 # 音量 0-100
[:tone 1000,500]                  # 纯哔声（频率Hz, 时长ms）
[:klattsch on] ... [:klattsch off] # 切换到音素演唱模式
```

10 种内置音色：`beth`（女声）、`chris`（中性）、`deborah`（清晰）、`jack`、`jess`、`john`、`matt`（低沉）、`pirate`（海盗）、`tommy`（童声）、`whisper`（耳语）。`textToPhonetic()` 会自动把这些命令按段切分、原样透传给引擎，不会把命令当中文拆成音素。

TurboWarp 扩展提供对应积木：`设置音色为`、`设置语速为`、`设置音调为`、`设置音量为`、`重置音色与音效`（共 9 个积木）。

## HTTP API

见 [api.html](api.html)。核心接口：`GET /api/speak`（text→WAV）、`GET /api/notation`（谐音串/记谱 JSON）、`GET /api/health`。默认 `engine=phonetic`，可选 `engine=phoneme`。

纯谐音模式额外支持 `voice`、`rate`、`pitch`、`volume` 参数，例如：

```
GET /api/speak?text=你好世界&voice=pirate&rate=220&pitch=200&volume=80
```

## 收录 / 推流

- TurboWarp 官方扩展列表收录材料见 [`submission/turbowarp.md`](submission/turbowarp.md)。
- Awesome 列表 PR 文案见 [`submission/awesome.md`](submission/awesome.md)。
- `.github/workflows/pages.yml` 在每次 push 时自动部署 Pages 并刷新收录材料。

## 许可

SharpVox 引擎 BSD-3-Clause；pinyin-pro MIT；本项目 MIT。
