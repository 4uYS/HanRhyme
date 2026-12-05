# 汉韵 HanRhyme

[![GitHub Pages](https://img.shields.io/badge/demo-GitHub%20Pages-2bb686)](https://4uys.github.io/HanRhyme/)
[![TurboWarp Extension](https://img.shields.io/badge/TurboWarp-extension-e95860)](https://turbowarp.org/editor?extension=https://4uys.github.io/HanRhyme/easytts.js)
[![License: MIT](https://img.shields.io/badge/license-MIT-gray)](LICENSE)

> 高精度共振峰中文/拼音语音合成 · 内嵌 pinyin-pro 全量字典 · 纯本地 JS · 支持片段标识符（hash）调用本地 API。

HanRhyme（汉韵）用**源-滤波器共振峰合成**在浏览器本地把汉字或拼音合成为语音，无需后端、无需联网、无需 API Key。输入汉字时由内嵌的 pinyin-pro 字典（20891 单字 + 4082 多音词组）转成带调拼音，再交给合成器；多音字按词组最长匹配消歧。

「汉」指汉语、汉字，「韵」指音韵、韵律——让汉字在本地自然成韵。

## 在线地址

| 入口 | 地址 |
|---|---|
| GitHub Pages 演示 | https://4uys.github.io/HanRhyme/ |
| 本地 API 文档 | https://4uys.github.io/HanRhyme/api.html |
| TurboWarp 一键加载（Easy TTS） | https://turbowarp.org/editor?extension=https://4uys.github.io/HanRhyme/easytts.js |

## 片段标识符 API（GET 风格，全部本地处理）

GitHub Pages 只能托管静态页面，因此用 URL hash 充当"请求行"，前端解析后本地执行：

```
https://4uys.github.io/HanRhyme/index.html#/api/<接口>?<参数>
```

| 接口 | 参数 | 说明 |
|---|---|---|
| `#/api/health` | — | 健康检查（引擎/字典/精度） |
| `#/api/pinyin` | `text` | **汉字转拼音** |
| `#/api/speak` | `text` `speed` `precision` `volume` | **文本转语音**并播放 |
| `#/api/wav` | `text` `precision` `speed` `download=1` | 生成 WAV（base64 / 下载） |
| `#/api/notation` | `text` `precision` | 记谱/分析信息 |

脚本内可直接 `await window.HanRhymeAPI.speak('你好', { precision: 4 })`；iframe 场景通过 `postMessage` 返回结果。详见 [api.html](api.html)。

## 仓库结构（原版 JS 与扩展版 JS）

```
HanRhyme/
├── index.html            # 主页：原版合成 UI + 中文输入 + hash API 结果面板
├── api.html              # 本地 API 文档
├── easytts.js            # 【扩展版 JS】TurboWarp / Gandi / CCW 单文件扩展（Easy TTS）
├── js/
│   ├── pinyin-data.js    # 声学数据：共振峰/带宽/鼻音零点/示例
│   ├── synthesizer.js    # 共振峰合成器核心
│   ├── hanzi-dict.js     # 内嵌 pinyin-pro 汉字→拼音字典（本地）
│   ├── api.js            # hash 路由 + window.HanRhymeAPI（本地接口）
│   └── app.js            # UI 交互逻辑
├── css/style.css         # 样式
├── .nojekyll             # 禁用 Jekyll，保证静态资源原样发布
└── .github/workflows/pages.yml  # push 自动部署 GitHub Pages
```

- **原版 JS**：`js/*` + `index.html`，网页端合成器与本地 API。
- **扩展版 JS**：`easytts.js`，TurboWarp 扩展，ID `easytts`，内嵌同一字典与合成器，离线可用。

## 模块用法

```js
// 浏览器：按顺序引入 pinyin-data.js → synthesizer.js → hanzi-dict.js → api.js
const r = await window.HanRhymeAPI.wav('你好世界', { precision: 4 });
const audio = new Audio(r.dataUrl); audio.play();
```

## 算法要点

源-滤波器模型：Rosenberg 声门流 → 多级共振峰（F1–F5，带宽独立）→ 鼻音反共振峰 → 唇端辐射 → DC 阻断 + tanh 软限幅。F0 叠加 jitter/vibrato，音节间共振峰平滑过渡；擦音用带通白噪声。精度参数 N 控制共振峰级数 `5+(N-1)×2` 与更新间隔 `32/N`，无上限。

## 部署

`.github/workflows/pages.yml` 在 push 到 `main` 时自动部署整个仓库根目录到 GitHub Pages（含 `.nojekyll`）。也可在仓库 Settings → Pages 选择 GitHub Actions。

## License

MIT


<!-- pages rebuild -->
