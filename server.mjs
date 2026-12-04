/**
 * SharpVox 中文 TTS —— 单端口 HTTP 服务
 * 同时提供：
 *   - UI 操作界面  /            （浏览器试听）
 *   - 纯前端版界面 /demo.html
 *   - HTTP API     /api/speak   （文本 → WAV）
 *                  /api/notation（文本 → 音素/声调记谱 JSON）
 *                  /api/health  （健康检查）
 *
 * 仅用 Node 原生模块，监听 PORT 环境变量并绑定 0.0.0.0。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChineseTTS, textToNotation, textToPhonetic, pcmToWav } from './src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

// 启动时加载 WASM 引擎（复用同一实例）
const wasmBinary = fs.readFileSync(path.join(__dirname, 'src', 'sharpvox.wasm'));
const tts = await ChineseTTS.create({ wasmBinary });

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, def) => (v === null || v === undefined || v === '' || !isFinite(+v) ? def : +v);
const bool = (v, def) => (v === null || v === undefined || v === '' ? def
  : (v === false || v === 0 || v === '0' || v === 'false' || v === 'no' ? false : true));

// 把音色/语速/音调/音量参数转成 DECtalk 内联命令前缀（原样透传给引擎）
const VOICES = new Set(['', 'beth', 'chris', 'deborah', 'jack', 'jess', 'john', 'matt', 'pirate', 'tommy', 'whisper']);
function voicePrefix(params) {
  const cmds = [];
  const v = String(params.voice ?? '').toLowerCase().trim();
  if (VOICES.has(v) && v) cmds.push(`[:voice ${v}]`);
  if (params.rate !== undefined && params.rate !== '') cmds.push(`[:rate ${clamp(Math.round(num(params.rate, 180)), 40, 600)}]`);
  if (params.pitch !== undefined && params.pitch !== '') cmds.push(`[:pitch ${clamp(Math.round(num(params.pitch, 180)), 40, 500)}]`);
  if (params.volume !== undefined && params.volume !== '') cmds.push(`[:volume ${clamp(Math.round(num(params.volume, 60)), 0, 100)}]`);
  return cmds.length ? cmds.join(' ') + ' ' : '';
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.css': 'text/css; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function json(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

function sendFile(res, file) {
  const full = path.join(__dirname, file);
  if (!full.startsWith(__dirname)) return json(res, 403, { error: 'forbidden' });
  fs.readFile(full, (err, data) => {
    if (err) return json(res, 404, { error: 'not found' });
    const ext = path.extname(full);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': data.length,
      'Access-Control-Allow-Origin': '*',
    });
    res.end(data);
  });
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  if (!raw.trim()) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}

const server = http.createServer(async (req, res) => {
  // CORS 预检
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  let url;
  try { url = new URL(req.url, `http://${req.headers.host || 'localhost'}`); }
  catch { return json(res, 400, { error: 'bad url' }); }
  const pathname = decodeURIComponent(url.pathname);

  try {
    // ---- 健康检查 ----
    if (pathname === '/api/health') {
      return json(res, 200, { ok: true, engine: 'SharpVox', sampleRate: 22050, version: tts.module._sv_version?.() ?? null });
    }

    // ---- API: 文本 → 记谱 JSON ----
    // engine=phonetic（默认，纯谐音）或 engine=phoneme（旧音素+声调）
    if (pathname === '/api/notation') {
      const params = req.method === 'POST' ? await readBody(req) : Object.fromEntries(url.searchParams);
      const text = String(params.text ?? '');
      const engine = String(params.engine ?? 'phonetic') === 'phoneme' ? 'phoneme' : 'phonetic';
      const prefix = engine === 'phonetic' ? voicePrefix(params) : '';
      const textWithCmd = prefix + text;
      const opts = {
        baseF0: clamp(num(params.baseF0, 180), 60, 400),
        syllableMs: clamp(num(params.syllableMs, 190), 80, 1200),
        pitchSmooth: bool(params.pitchSmooth, true),
      };
      return json(res, 200, {
        text,
        engine,
        options: opts,
        prefix: prefix.trim(),
        phonetic: textToPhonetic(textWithCmd),
        notation: engine === 'phoneme' ? textToNotation(text, opts) : null,
      });
    }

    // ---- API: 文本 → WAV ----
    // engine=phonetic（默认，纯谐音）或 engine=phoneme（旧音素+声调）
    if (pathname === '/api/speak') {
      const params = req.method === 'POST' ? await readBody(req) : Object.fromEntries(url.searchParams);
      const text = String(params.text ?? '');
      const engine = String(params.engine ?? 'phonetic') === 'phoneme' ? 'phoneme' : 'phonetic';
      const prefix = engine === 'phonetic' ? voicePrefix(params) : '';
      const textWithCmd = prefix + text;
      const opts = {
        engine,
        baseF0: clamp(num(params.baseF0, 180), 60, 400),
        syllableMs: clamp(num(params.syllableMs, 190), 80, 1200),
        pitchSmooth: bool(params.pitchSmooth, true),
      };
      if (!text.trim()) return json(res, 400, { error: '缺少 text 参数' });
      const pcm = tts.speak(textWithCmd, opts);
      if (!pcm.length) return json(res, 400, { error: '文本中没有可朗读的汉字' });
      const wav = Buffer.from(pcmToWav(pcm));
      res.writeHead(200, {
        'Content-Type': 'audio/wav',
        'Content-Length': wav.length,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      return res.end(wav);
    }

    // ---- UI 与静态资源 ----
    if (pathname === '/' || pathname === '/index.html') return sendFile(res, 'web/index.html');
    if (pathname === '/demo.html') return sendFile(res, 'demo.html');
    if (pathname === '/compare') return sendFile(res, 'analysis/compare.html');
    if (pathname === '/phonetic') return sendFile(res, 'analysis/phonetic/compare.html');
    if (pathname.startsWith('/candidates/') || pathname.startsWith('/phonetic-audio/')) {
      const rel = pathname.startsWith('/phonetic-audio/')
        ? 'analysis/phonetic/' + pathname.slice('/phonetic-audio/'.length)
        : 'analysis/' + pathname.slice(1);
      if (/(\.\.|\/\/)/.test(rel)) return json(res, 403, { error: 'forbidden' });
      return sendFile(res, rel);
    }
    if (pathname === '/README' || pathname === '/README.md') return sendFile(res, 'README.md');
    if (pathname.startsWith('/src/')) {
      const rel = pathname.slice(1);
      if (/(\.\.|\/\/)/.test(rel)) return json(res, 403, { error: 'forbidden' });
      return sendFile(res, rel);
    }
    if (pathname.startsWith('/vendor/')) {
      const rel = 'src/' + pathname.slice(1);
      if (/(\.\.|\/\/)/.test(rel)) return json(res, 403, { error: 'forbidden' });
      return sendFile(res, rel);
    }
    return json(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: String(e?.message || e) });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`SharpVox Chinese TTS server listening on 0.0.0.0:${PORT}`);
});
