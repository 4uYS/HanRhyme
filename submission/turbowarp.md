# 收录申请：HanRhyme 汉韵（中文 TTS 扩展）

- **Extension ID**: `hanrhymeChineseTTS`
- **扩展 URL**: `https://4uys.github.io/HanRhyme/HanRhyme.js`
- **名称**: HanRhyme 汉韵 - Chinese TTS
- **作者**: 4uYS
- **许可**: MIT
- **版本**: 1.0.0

## 简介

在 TurboWarp 中直接朗读中文的扩展。把拼音按 413 音节英文谐音表转成英文近似拼写，
交给 DECtalk/SharpVox 当英语朗读，因此自然连读、无音素边界的"颤"感。
单文件扩展内嵌了 pinyin-pro、谐音表与 WASM 引擎，完全离线运行。

## 积木

| 积木 | 功能 |
|---|---|
| `朗读中文 [文字]` | 朗读（不等待） |
| `朗读中文 [文字] 并等待` | 朗读并等待播放完成 |
| `把 [文字] 转成英文谐音` | 返回谐音串（调试） |
| `停止所有朗读` | 停止播放 |

## 说明

- 以 **非沙盒（unsandboxed）** 模式运行（需内嵌 WASM 与动态 import）。
- 音频通过 `Scratch.vm.runtime.audioEngine.audioContext` 播放，接入 Scratch 声音系统。
- 演示项目：https://4uys.github.io/HanRhyme/
- 源码：https://github.com/4uYS/HanRhyme

<!-- 由 scripts/generate-submission.mjs 于 2026-12-03T13:49:53.320Z 自动生成 -->
