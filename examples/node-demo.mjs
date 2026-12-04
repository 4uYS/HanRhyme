/**
 * Node.js 示例：中文文字 → WAV 文件
 * 运行：node examples/node-demo.mjs
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ChineseTTS, textToNotation, pcmToWav } from '../src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, '..', 'output');
fs.mkdirSync(outDir, { recursive: true });

// 自动定位 wasm（src/sharpvox.wasm）
const wasmBinary = fs.readFileSync(path.join(__dirname, '..', 'src', 'sharpvox.wasm'));
const tts = await ChineseTTS.create({ wasmBinary });

const phrases = ['你好，世界！', '中国', '你好吗？', '谢谢', '妈妈', '学习拼音', '今天天气不错'];
const opts = { baseF0: 180, syllableMs: 320 };

console.log('基线音高 baseF0 =', opts.baseF0, 'Hz, 单音节时长 =', opts.syllableMs, 'ms\n');
for (const text of phrases) {
  const notation = textToNotation(text, opts);
  const pcm = tts.speak(text, opts);
  const wav = pcmToWav(pcm);
  const name = text.replace(/[^\w\u4e00-\u9fa5]/g, '_').slice(0, 12);
  const file = path.join(outDir, `${name}.wav`);
  fs.writeFileSync(file, Buffer.from(wav));
  console.log(`${text.padEnd(12)} → ${(pcm.length / 22050).toFixed(2)}s  ${file}`);
  console.log(`  记谱: ${notation}`);
}

tts.destroy();
console.log('\n完成。用播放器打开 output/*.wav 即可试听。');
