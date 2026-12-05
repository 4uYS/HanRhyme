/**
 * HanRhyme 懒加载器
 * ------------------------------------------------------------------
 * 阶段 1：纯红背景 + HR 图标 + 白色脉冲圆圈（加载 UI 布局与样式）
 * 阶段 2：进度条按真实字节进度加载并初始化语音引擎
 * 阶段 3：淡出启动屏，显示主界面
 */
(function () {
  'use strict';

  // 版本号：脚本改动时递增，强制浏览器拉取最新文件（配合 no-store 双保险）
  var VER = '20261205b';
  function vurl(p) { return p + (p.indexOf('?') >= 0 ? '&' : '?') + 'v=' + VER; }

  var boot = document.getElementById('boot');
  var bootSub = document.getElementById('bootSub');
  var progressWrap = document.getElementById('progress-wrap');
  var progressFill = document.getElementById('progressFill');
  var progressPct = document.getElementById('progressPct');
  var progressTask = document.getElementById('progressTask');
  var appRoot = document.getElementById('app-root');

  // 引擎脚本（严格按依赖顺序）
  var ENGINE = [
    { src: 'js/pinyin-data.js', label: 'pinyin-data · 声学数据', weight: 8 },
    { src: 'js/synthesizer.js', label: 'synthesizer · 共振峰合成器', weight: 27 },
    { src: 'js/hanzi-dict.js', label: 'hanzi-dict · 内嵌拼音字典', weight: 270 },
    { src: 'js/api.js', label: 'api · 本地接口层', weight: 11 },
    { src: 'js/app.js', label: 'app · 交互界面', weight: 10 },
  ];
  var TOTAL_WEIGHT = ENGINE.reduce(function (a, b) { return a + b.weight; }, 0);

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function setProgress(pct, task) {
    var p = Math.max(0, Math.min(100, pct));
    progressFill.style.width = p + '%';
    progressPct.textContent = Math.round(p) + '%';
    if (task) progressTask.textContent = task;
  }

  /** 流式 fetch 文本，按字节回传进度；随后以内联 script 执行以保证全局作用域 */
  function loadScript(item, basePct) {
    return fetch(vurl(item.src), { cache: 'no-store' }).then(function (resp) {
      if (!resp.ok) throw new Error(item.src + ' HTTP ' + resp.status);
      var total = parseInt(resp.headers.get('content-length'), 10) || item.weight * 1024;
      if (!resp.body || !resp.body.getReader) {
        return resp.text().then(function (text) { return execInline(text, item.src); });
      }
      var reader = resp.body.getReader();
      var chunks = [], received = 0;
      function pump() {
        return reader.read().then(function (res) {
          if (res.done) {
            var bytes = new Uint8Array(received), off = 0;
            for (var i = 0; i < chunks.length; i++) { bytes.set(chunks[i], off); off += chunks[i].length; }
            var text = new TextDecoder('utf-8').decode(bytes);
            return execInline(text, item.src);
          }
          chunks.push(res.value); received += res.value.length;
          var frac = Math.min(1, received / total);
          setProgress(basePct + frac * (item.weight / TOTAL_WEIGHT) * 100, item.label);
          return pump();
        });
      }
      return pump();
    });
  }

  function execInline(code, name) {
    var s = document.createElement('script');
    s.textContent = code + '\n//# sourceURL=' + name;
    document.head.appendChild(s);
    // 内联脚本同步执行完成
    return s;
  }

  function loadCss(href) {
    return new Promise(function (resolve, reject) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = vurl(href);
      link.onload = resolve;
      link.onerror = resolve; // 样式失败不阻断
      document.head.appendChild(link);
    });
  }

  function loadUi() {
    return fetch(vurl('ui.html'), { cache: 'no-store' })
      .then(function (r) { return r.text(); })
      .then(function (html) { appRoot.innerHTML = html; });
  }

  async function run() {
    var t0 = performance.now();

    /* ---------- 阶段 1：加载 UI 布局 + 样式（脉冲圆圈播放中） ---------- */
    try {
      await Promise.all([
        loadUi(),
        loadCss('css/style.css'),
        sleep(1400), // 保证白色脉冲至少完整播放一轮
      ]);
    } catch (e) {
      console.warn('[HanRhyme] UI 加载异常，继续尝试:', e);
    }

    /* ---------- 阶段 2：停止脉冲，进度条 + 引擎加载 ---------- */
    var rings = document.querySelectorAll('.pulse-ring');
    for (var r = 0; r < rings.length; r++) rings[r].classList.add('stop');
    bootSub.textContent = '正在装配语音引擎';
    progressWrap.classList.add('show');
    await sleep(260);
    setProgress(2, 'engine · starting');

    var doneWeight = 0;
    for (var i = 0; i < ENGINE.length; i++) {
      var item = ENGINE[i];
      // 每个脚本至少展示一段时间的进度，避免进度条瞬间跳变
      var minTime = item.weight >= 100 ? 700 : 340;
      var st = performance.now();
      try {
        await loadScript(item, (doneWeight / TOTAL_WEIGHT) * 100);
      } catch (e) {
        console.error('[HanRhyme] 引擎脚本加载失败:', item.src, e);
        setProgress((doneWeight / TOTAL_WEIGHT) * 100, 'ERROR · ' + item.src);
        throw e;
      }
      var elapsed = performance.now() - st;
      if (elapsed < minTime) await sleep(minTime - elapsed);
      doneWeight += item.weight;
      setProgress((doneWeight / TOTAL_WEIGHT) * 100, item.label + ' ✓');
    }

    // 走满到 100%
    setProgress(100, 'engine ready · 全部就绪');
    await sleep(420);

    /* ---------- 阶段 3：显示主界面 ---------- */
    // 触发 app 的初始化（app.js 在 DOMContentLoaded 之后才注入，需手动调用）
    if (typeof window.HanRhymeAppInit !== 'function') {
      // 兜底：若拿到的是旧版 app.js（没有暴露初始化入口），无缓存重新拉取一次
      console.warn('[HanRhyme] 检测到旧版 app.js，正在重新加载');
      try {
        var fresh = await fetch(vurl('js/app.js') + '&_fresh=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.text(); });
        execInline(fresh, 'js/app.js(fresh)');
      } catch (e) { console.error('[HanRhyme] 重新加载 app.js 失败', e); }
    }
    if (typeof window.HanRhymeAppInit === 'function') {
      try { window.HanRhymeAppInit(); } catch (e) { console.error('[HanRhyme] 初始化失败', e); }
    } else {
      console.error('[HanRhyme] 无法初始化交互层，请强制刷新（Ctrl+F5）清除缓存');
    }
    // 处理 hash API（api.js 注入时 DOM 可能已就绪，这里再触发一次确保生效）
    if (window.HanRhymeAPI && typeof window.HanRhymeAPI.handleHash === 'function') {
      setTimeout(function () { window.HanRhymeAPI.handleHash(); }, 0);
    }

    appRoot.classList.add('show');
    boot.classList.add('done');
    setTimeout(function () {
      if (boot.parentNode) boot.parentNode.removeChild(boot);
    }, 600);

    console.log('[HanRhyme] 加载完成，用时 ' + Math.round(performance.now() - t0) + 'ms');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
})();
