/**
 * HanRhyme 本地 API 层
 * ------------------------------------------------------------------
 * 全部数据在浏览器本地处理，无任何网络请求、无后端、无 API Key。
 * 通过 URL 片段标识符（hash）即可像 GET 请求一样调用：
 *
 *   #/api/health                           健康检查
 *   #/api/pinyin?text=你好世界              汉字 → 带调拼音
 *   #/api/speak?text=你好&speed=1&precision=2&volume=80
 *                                          文本 → 语音（自动播放）
 *   #/api/wav?text=你好&precision=2&download=1
 *                                          文本 → WAV（可触发下载）
 *   #/api/notation?text=你好                记谱信息（拼音 / 时长 / 共振峰）
 *
 * 也可在脚本中直接调用 window.HanRhymeAPI 的方法（全部返回 Promise）。
 */
(function (global) {
  'use strict';

  var VERSION = '2.0.0';
  var synth = new PinyinSynthesizer(44100);
  var audioCtx = null;
  var currentSource = null;

  /* ---------------- 工具 ---------------- */

  function decode(s) {
    try { return decodeURIComponent(String(s == null ? '' : s).replace(/\+/g, ' ')); }
    catch (e) { return String(s == null ? '' : s); }
  }

  function clamp(v, lo, hi, dflt) {
    var n = parseFloat(v);
    if (!isFinite(n)) return dflt;
    return Math.max(lo, Math.min(hi, n));
  }

  // 含汉字（CJK 基本区 / 扩展 A）→ 走字典；否则视作已转写拼音，原样交给合成器
  function hasHanzi(text) {
    return /[\u3400-\u9fff]/.test(String(text));
  }

  function toPinyinSmart(text) {
    var s = String(text == null ? '' : text);
    return hasHanzi(s) ? hanziToPinyin(s) : s;
  }

  function getCtx() {
    if (!audioCtx) {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC({ sampleRate: 44100 });
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  /* ---------------- WAV 编码 ---------------- */

  function encodeWav(samples, sampleRate) {
    var n = samples.length;
    var buf = new ArrayBuffer(44 + n * 2);
    var view = new DataView(buf);
    function str(o, s) { for (var i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); }
    str(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    str(36, 'data'); view.setUint32(40, n * 2, true);
    var off = 44;
    for (var j = 0; j < n; j++) {
      var x = Math.max(-1, Math.min(1, samples[j]));
      view.setInt16(off, x < 0 ? x * 0x8000 : x * 0x7fff, true);
      off += 2;
    }
    return buf;
  }

  function arrayBufferToBase64(buf) {
    var bytes = new Uint8Array(buf);
    var chunk = 0x8000, parts = [], i = 0;
    for (; i < bytes.length; i += chunk) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunk)));
    }
    return btoa(parts.join(''));
  }

  /* ---------------- 核心 API ---------------- */

  var API = {
    version: VERSION,
    engine: 'formant-synthesis',
    sampleRate: 44100,

    health: function () {
      return Promise.resolve({
        ok: true,
        version: VERSION,
        engine: 'formant-synthesis',
        sampleRate: 44100,
        precision: synth.precision,
        numFormants: synth.numFormants,
        hopSize: synth.hopSize,
        dict: { chars: hanziToPinyin && global.__HANZI_DICT__ ? global.__HANZI_DICT__.chars() : 0,
                words: global.__HANZI_DICT__ ? global.__HANZI_DICT__.words() : 0 },
        offline: true
      });
    },

    // 汉字 → 带调拼音（含汉字才转换；已是拼音则原样返回）
    pinyin: function (text) {
      return Promise.resolve({ text: String(text == null ? '' : text), pinyin: toPinyinSmart(text) });
    },

    // 文本 → Float32Array PCM
    synthesize: function (text, opts) {
      opts = opts || {};
      var precision = clamp(opts.precision, 1, 100000, synth.precision);
      var speed = clamp(opts.speed, 0.1, 10, 1);
      if (precision !== synth.precision) synth.setPrecision(Math.floor(precision));
      var pinyin = toPinyinSmart(text);
      var t0 = (global.performance && performance.now) ? performance.now() : Date.now();
      var pcm = synth.synthesize(pinyin, speed);
      var t1 = (global.performance && performance.now) ? performance.now() : Date.now();
      return Promise.resolve({
        text: String(text == null ? '' : text),
        pinyin: pinyin,
        sampleRate: synth.sr,
        samples: pcm.length,
        durationSec: pcm.length / synth.sr,
        synthMs: t1 - t0,
        pcm: pcm
      });
    },

    // 文本 → WAV（ArrayBuffer）
    wav: function (text, opts) {
      return API.synthesize(text, opts).then(function (r) {
        return {
          text: r.text, pinyin: r.pinyin, sampleRate: r.sampleRate,
          durationSec: r.durationSec, synthMs: r.synthMs,
          wav: encodeWav(r.pcm, r.sampleRate),
          base64: arrayBufferToBase64(encodeWav(r.pcm, r.sampleRate))
        };
      });
    },

    // 记谱信息（不产生音频，用于分析）
    notation: function (text, opts) {
      return API.synthesize(text, opts).then(function (r) {
        return {
          text: r.text, pinyin: r.pinyin,
          precision: synth.precision, numFormants: synth.numFormants,
          hopSize: synth.hopSize, sampleRate: r.sampleRate,
          samples: r.samples, durationSec: r.durationSec, synthMs: r.synthMs
        };
      });
    },

    // 文本 → 语音并播放
    speak: function (text, opts) {
      opts = opts || {};
      return API.synthesize(text, opts).then(function (r) {
        var vol = clamp(opts.volume, 0, 1, 0.8);
        var ctx = getCtx();
        if (!ctx) throw new Error('当前浏览器不支持 Web Audio');
        if (currentSource) { try { currentSource.stop(); } catch (e) {} currentSource = null; }
        var buffer = ctx.createBuffer(1, r.pcm.length, r.sampleRate);
        buffer.copyToChannel(r.pcm, 0);
        var src = ctx.createBufferSource();
        src.buffer = buffer;
        var gain = ctx.createGain();
        gain.gain.value = vol;
        src.connect(gain).connect(ctx.destination);
        currentSource = src;
        return new Promise(function (resolve, reject) {
          src.onended = function () { currentSource = null; resolve(r); };
          try { src.start(); } catch (e) { reject(e); }
        });
      });
    },

    stop: function () {
      if (currentSource) { try { currentSource.stop(); } catch (e) {} currentSource = null; }
      return Promise.resolve({ ok: true });
    },

    // 触发 WAV 下载
    download: function (text, opts) {
      return API.wav(text, opts).then(function (r) {
        var blob = new Blob([r.wav], { type: 'audio/wav' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'HanRhyme_' + Date.now() + '.wav';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
        return { ok: true, durationSec: r.durationSec };
      });
    }
  };

  /* ---------------- hash 路由（GET 风格） ---------------- */

  function parseHash(hash) {
    var h = String(hash || '').replace(/^#\/?/, '');
    if (!h) return null;
    var qIdx = h.indexOf('?');
    var path = qIdx >= 0 ? h.slice(0, qIdx) : h;
    var query = qIdx >= 0 ? h.slice(qIdx + 1) : '';
    var params = {};
    query.split('&').forEach(function (pair) {
      if (!pair) return;
      var eq = pair.indexOf('=');
      var k = eq >= 0 ? pair.slice(0, eq) : pair;
      var v = eq >= 0 ? pair.slice(eq + 1) : '';
      params[decode(k)] = decode(v);
    });
    var seg = path.split('/').filter(Boolean);
    return { path: seg.join('/'), segments: seg, params: params };
  }

  function dispatchResult(result) {
    var box = document.getElementById('apiResult');
    if (box) {
      try { box.textContent = JSON.stringify(result, null, 2); }
      catch (e) { box.textContent = String(result); }
    }
    // 通知父窗口 / 嵌入方（便于 iframe 调用）
    if (global.parent && global.parent !== global) {
      try { global.parent.postMessage({ source: 'HanRhyme', payload: result }, '*'); } catch (e) {}
    }
    try { global.dispatchEvent(new CustomEvent('hanrhyme:result', { detail: result })); } catch (e) {}
  }

  function handleHash() {
    var route = parseHash(global.location.hash);
    if (!route) return;
    var seg = route.segments;
    if (seg[0] !== 'api') return;
    var action = seg[1] || 'health';
    var p = route.params;
    var opts = { precision: p.precision, speed: p.speed, volume: p.volume != null ? clamp(p.volume, 0, 100, 80) / 100 : undefined };
    var text = p.text;
    var task;

    switch (action) {
      case 'health':
        task = API.health(); break;
      case 'pinyin':
        task = API.pinyin(text).then(function (r) { return { action: 'pinyin', text: r.text, pinyin: r.pinyin }; });
        break;
      case 'speak':
        task = API.speak(text, opts).then(function (r) {
          return { action: 'speak', text: r.text, pinyin: r.pinyin, durationSec: r.durationSec, synthMs: r.synthMs, playing: true };
        });
        break;
      case 'wav':
        task = API.wav(text, opts).then(function (r) {
          var out = { action: 'wav', text: r.text, pinyin: r.pinyin, durationSec: r.durationSec, synthMs: r.synthMs,
                      dataUrl: 'data:audio/wav;base64,' + r.base64 };
          if (p.download === '1') {
            var blob = new Blob([r.wav], { type: 'audio/wav' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a'); a.href = url;
            a.download = 'HanRhyme_' + Date.now() + '.wav';
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
            out.downloaded = true;
          }
          return out;
        });
        break;
      case 'notation':
        task = API.notation(text, opts).then(function (r) { return Object.assign({ action: 'notation' }, r, { pcm: undefined }); });
        break;
      default:
        task = Promise.resolve({ action: action, error: '未知接口', available: ['health', 'pinyin', 'speak', 'wav', 'notation'] });
    }

    Promise.resolve(task)
      .then(function (r) { dispatchResult(r); return r; })
      .catch(function (e) { dispatchResult({ action: action, error: String(e && e.message || e) }); });
  }

  API.parseHash = parseHash;
  API.handleHash = handleHash;
  API.encodeWav = encodeWav;
  global.HanRhymeAPI = API;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', handleHash);
  } else {
    setTimeout(handleHash, 0);
  }
  global.addEventListener('hashchange', handleHash);

})(typeof window !== 'undefined' ? window : globalThis);
