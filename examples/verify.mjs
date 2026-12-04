import fs from 'node:fs';
import { ChineseTTS, textToNotation, pcmToWav } from './index.js';
import { estimateF0 } from './lab.mjs';

const tts = await ChineseTTS.create();

// 单音节四声验证（用同音字 "ma" 的四个声调）
const cases = [
  ['一声 mā', '妈', 1],
  ['二声 má', '麻', 2],
  ['三声 mǎ', '马', 3],
  ['四声 mà', '骂', 4],
];

console.log('=== 单音节四声 F0 验证 (baseF0=180) ===');
for (const [label, ch, expect] of cases) {
  const notation = textToNotation(ch, { baseF0: 180, syllableMs: 400 });
  const pcm = tts.speakNotation(notation);
  const f0 = estimateF0(pcm, { fmin: 80, fmax: 400, frameMs: 30, hopMs: 10 });
  const v = f0.filter(x => x.voiced).map(x => Math.round(x.f0));
  // 取稳态中段
  const mid = v.slice(Math.floor(v.length * 0.2), Math.floor(v.length * 0.85));
  const first = mid.slice(0, Math.ceil(mid.length / 2));
  const last = mid.slice(-Math.ceil(mid.length / 2));
  const avg = a => a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length) : 0;
  console.log(`${label}  notation=${notation}`);
  console.log(`   F0轨迹: ${v.join(' ')}`);
  console.log(`   前半均值=${avg(first)} 后半均值=${avg(last)} 差值=${avg(last) - avg(first)} (期望声调${expect})`);
}

// 生成词组 WAV
console.log('\n=== 生成词组音频 ===');
const phrases = ['你好', '中国', '你好世界', '谢谢', '妈妈', '天气不错'];
for (const ph of phrases) {
  const notation = textToNotation(ph, { baseF0: 180, syllableMs: 320 });
  const pcm = tts.speak(ph, { baseF0: 180, syllableMs: 320 });
  const wav = pcmToWav(pcm);
  const file = `out_${Buffer.from(ph).toString('hex')}.wav`;
  fs.writeFileSync(file, Buffer.from(wav));
  console.log(`${ph}: notation=${notation}  dur=${(pcm.length/22050).toFixed(2)}s -> ${file}`);
}
