import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const wasmBinary = fs.readFileSync('./sharpvox.wasm');
const { default: SharpVoxModule } = await import(pathToFileURL('./sharpvox.mjs').href);
const Module = await SharpVoxModule({ wasmBinary, locateFile: () => '' });
const tts = Module._sv_create();
const SR = 22050;

export function speak(text) {
  const str = Module.stringToNewUTF8(text);
  const length = Module._sv_speak(tts, str, SR);
  Module._free(str);
  if (length <= 0) return new Float32Array(0);
  const samples = Module._sv_samples(tts) >> 1;
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = Module.HEAP16[samples + i] / 32768;
  return out;
}

// 自相关法估计基频，返回 [{t, f0, voiced}]
export function estimateF0(buf, { frameMs = 40, hopMs = 10, fmin = 70, fmax = 450 } = {}) {
  const frame = Math.round(SR * frameMs / 1000);
  const hop = Math.round(SR * hopMs / 1000);
  const minLag = Math.floor(SR / fmax);
  const maxLag = Math.ceil(SR / fmin);
  const res = [];
  for (let start = 0; start + frame <= buf.length; start += hop) {
    // 能量门控
    let e = 0;
    for (let i = 0; i < frame; i++) e += buf[start + i] * buf[start + i];
    const rms = Math.sqrt(e / frame);
    if (rms < 0.008) { res.push({ t: start / SR, f0: 0, voiced: false, rms }); continue; }
    // 去均值
    let mean = 0;
    for (let i = 0; i < frame; i++) mean += buf[start + i];
    mean /= frame;
    // 归一化自相关（NSDF 简化版）
    let bestLag = -1, best = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let num = 0, d1 = 0, d2 = 0;
      for (let i = 0; i < frame - lag; i++) {
        const a = buf[start + i] - mean;
        const b = buf[start + i + lag] - mean;
        num += a * b; d1 += a * a; d2 += b * b;
      }
      const corr = num / (Math.sqrt(d1 * d2) + 1e-9);
      if (corr > best) { best = corr; bestLag = lag; }
    }
    const voiced = best > 0.55;
    res.push({ t: start / SR, f0: voiced ? SR / bestLag : 0, voiced, rms, corr: best });
  }
  return res;
}

export function f0Summary(buf, opts) {
  const f0 = estimateF0(buf, opts);
  const v = f0.filter(x => x.voiced).map(x => x.f0);
  if (!v.length) return { n: 0, f0 };
  v.sort((a, b) => a - b);
  return {
    n: v.length,
    median: v[Math.floor(v.length / 2)],
    min: v[0], max: v[v.length - 1],
    f0,
  };
}

export { Module, tts, SR };

// 若直接运行则做音高实验
if (process.argv[1] && process.argv[1].endsWith('lab.mjs')) {
  const cases = [
    '[HH<200,C4>AH<400,C4>]',
    '[HH<200,C4>AH<400,C5>]',
    '[HH<200,262>AH<400,262>]',
    '[HH<200,150>AH<400,300>]',
    '[HH<200,C3>AH<400,C4>]',
    '[HH<100,C4>AH<150,C4><150,C5>]',
    'b120 HH AH',
    'b120 HH AH+40',
    'b120 HH AH-40',
  ];
  const note = /^[A-G]#?-?\d$/;
  for (const c of cases) {
    const buf = speak(c);
    const s = f0Summary(buf);
    // 打印 F0 轨迹（每 3 帧取一个点）
    const traj = s.f0.filter((_, i) => i % 3 === 0).map(x => x.voiced ? Math.round(x.f0) : '_').join(' ');
    console.log(`${JSON.stringify(c)} dur=${(buf.length/SR).toFixed(2)}s n=${s.n} median=${s.median?Math.round(s.median):'-'} min=${s.min?Math.round(s.min):'-'} max=${s.max?Math.round(s.max):'-'}`);
    console.log(`  F0: ${traj}`);
  }
}
