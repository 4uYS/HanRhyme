/**
 * 应用交互逻辑（HanRhyme v2）
 * 连接合成器、汉字拼音字典、本地 API 与 UI
 */
(function () {
'use strict';

// DOM 元素（在 init 内延迟获取，避免脚本重复执行时 DOM 尚未注入或变量重复声明）
let pinyinInput, playBtn, stopBtn, downloadBtn, speedSlider, volumeSlider;
let speedValue, volumeValue, precisionInput, precisionValue, precisionInfo;
let presetBtns, status, canvas, examplesContainer, modeLabel;

// 状态
let audioContext = null;
let currentSource = null;
let lastAudioData = null;
let lastPinyin = '';
let synth = null;
let _initDone = false;

function init() {
  if (_initDone || window.__HR_BOUND__) return;
  _initDone = true;
  window.__HR_BOUND__ = true;

  // 抓取 DOM 元素
  pinyinInput = document.getElementById('pinyinInput');
  playBtn = document.getElementById('playBtn');
  stopBtn = document.getElementById('stopBtn');
  downloadBtn = document.getElementById('downloadBtn');
  speedSlider = document.getElementById('speedSlider');
  volumeSlider = document.getElementById('volumeSlider');
  speedValue = document.getElementById('speedValue');
  volumeValue = document.getElementById('volumeValue');
  precisionInput = document.getElementById('precisionInput');
  precisionValue = document.getElementById('precisionValue');
  precisionInfo = document.getElementById('precisionInfo');
  presetBtns = document.querySelectorAll('.preset-btn');
  status = document.getElementById('status');
  canvas = document.getElementById('waveform');
  examplesContainer = document.getElementById('examples');
  modeLabel = document.getElementById('modeLabel');
  if (!pinyinInput || !playBtn || !canvas) {
    console.error('[HanRhyme] 关键 DOM 元素缺失，初始化中止');
    return;
  }

  synth = new PinyinSynthesizer(44100);
  setPrecision(2);

  // 示例按钮
  (EXAMPLES || []).forEach(ex => {
    const btn = document.createElement('button');
    btn.className = 'example-btn';
    btn.innerHTML = `<span class="example-label">${ex.label}</span><span class="example-pinyin">${ex.text}</span>`;
    btn.addEventListener('click', () => { pinyinInput.value = ex.text; play(); });
    examplesContainer.appendChild(btn);
  });

  playBtn.addEventListener('click', play);
  stopBtn.addEventListener('click', stop);
  downloadBtn.addEventListener('click', downloadWav);

  pinyinInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); play(); }
  });

  // 输入时提示识别到的拼音
  pinyinInput.addEventListener('input', updateMode);

  speedSlider.addEventListener('input', (e) => {
    speedValue.textContent = parseFloat(e.target.value).toFixed(1) + '×';
  });
  volumeSlider.addEventListener('input', (e) => {
    volumeValue.textContent = e.target.value + '%';
  });

  presetBtns.forEach(btn => {
    btn.addEventListener('click', () => setPrecision(parseInt(btn.dataset.precision, 10)));
  });

  precisionInput.addEventListener('input', (e) => {
    const val = parseInt(e.target.value, 10);
    if (val >= 1 && Number.isFinite(val)) setPrecision(val, false);
  });
  precisionInput.addEventListener('blur', () => {
    if (!parseInt(precisionInput.value, 10) || parseInt(precisionInput.value, 10) < 1) {
      precisionInput.value = Math.floor(synth.precision);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && document.activeElement !== pinyinInput) {
      e.preventDefault(); play();
    }
  });

  // 响应 hash API 的朗读（如 #/api/speak?text=...）
  window.addEventListener('hanrhyme:result', (e) => {
    const d = e.detail || {};
    if (d.action === 'speak' && d.pinyin) {
      pinyinInput.value = d.text;
      lastPinyin = d.pinyin;
      drawWaveform(null);
      syncHashAudio();
    }
  });

  drawWaveform(null);
  updateMode();
  setStatus('就绪');

  // hash 启动时若有 text，填入输入框
  const route = window.HanRhymeAPI ? window.HanRhymeAPI.parseHash(location.hash) : null;
  if (route && route.params && route.params.text) {
    pinyinInput.value = route.params.text;
  }
}

// hash #/api/speak 已由 api.js 播放，这里仅绘制波形
async function syncHashAudio() {
  if (!lastPinyin) return;
  try {
    const r = await window.HanRhymeAPI.synthesize(lastPinyin, { precision: synth.precision });
    drawWaveform(r.pcm);
    lastAudioData = r.pcm;
    downloadBtn.disabled = false;
  } catch (e) { /* 忽略 */ }
}

// 输入含汉字 → 显示转换后的拼音
function updateMode() {
  if (!modeLabel) return;
  const t = pinyinInput.value || '';
  if (/[\u3400-\u9fff]/.test(t)) {
    const py = (typeof hanziToPinyin === 'function') ? hanziToPinyin(t) : t;
    modeLabel.textContent = '识别为汉字 → ' + py;
    modeLabel.className = 'mode-label hanzi';
  } else {
    modeLabel.textContent = '识别为拼音（可直接朗读）';
    modeLabel.className = 'mode-label';
  }
}

function getAudioContext() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 44100 });
  }
  if (audioContext.state === 'suspended') audioContext.resume();
  return audioContext;
}

async function play() {
  const text = pinyinInput.value.trim();
  if (!text) { setStatus('请输入中文或拼音'); return; }

  // 汉字 → 拼音
  const pinyin = /[\u3400-\u9fff]/.test(text) && typeof hanziToPinyin === 'function'
    ? hanziToPinyin(text) : text;
  lastPinyin = pinyin;

  stop();
  const speed = parseFloat(speedSlider.value);
  const volume = parseInt(volumeSlider.value) / 100;

  setStatus('合成中...', true);
  playBtn.disabled = true;
  try {
    await new Promise(resolve => setTimeout(resolve, 10));
    const audioData = synth.synthesize(pinyin, speed);
    lastAudioData = audioData;
    drawWaveform(audioData);

    const ctx = getAudioContext();
    const buffer = ctx.createBuffer(1, audioData.length, synth.sr);
    buffer.copyToChannel(audioData, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gainNode = ctx.createGain();
    gainNode.gain.value = volume;
    source.connect(gainNode); gainNode.connect(ctx.destination);

    source.onended = () => {
      currentSource = null; stopBtn.disabled = true;
      setStatus(`播放完成 · ${audioData.length} 采样点`);
    };
    currentSource = source;
    stopBtn.disabled = false;
    downloadBtn.disabled = false;
    source.start();
    setStatus(`播放中 · ${pinyin}`, true);
    playBtn.disabled = false;
  } catch (err) {
    console.error('合成失败:', err);
    setStatus('合成失败: ' + err.message);
    playBtn.disabled = false;
  }
}

function stop() {
  if (currentSource) { try { currentSource.stop(); } catch (e) {} currentSource = null; }
  stopBtn.disabled = true;
}

function downloadWav() {
  if (!lastAudioData) return;
  const wav = (window.HanRhymeAPI ? window.HanRhymeAPI.encodeWav : encodeWavLocal)(lastAudioData, synth.sr);
  const blob = new Blob([wav], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `HanRhyme_${Date.now()}.wav`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  setStatus('WAV 已下载');
}

function encodeWavLocal(samples, sampleRate) {
  const n = samples.length;
  const buffer = new ArrayBuffer(44 + n * 2);
  const view = new DataView(buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  str(36, 'data'); view.setUint32(40, n * 2, true);
  let off = 44;
  for (let j = 0; j < n; j++) {
    const x = Math.max(-1, Math.min(1, samples[j]));
    view.setInt16(off, x < 0 ? x * 0x8000 : x * 0x7fff, true); off += 2;
  }
  return buffer;
}

function drawWaveform(data) {
  const ctx = canvas.getContext('2d');
  const width = canvas.width, height = canvas.height, mid = height / 2;
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(width, mid); ctx.stroke();
  if (!data || data.length === 0) {
    ctx.fillStyle = '#b0b5bd'; ctx.font = '14px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('点击「朗读」查看波形', width / 2, mid + 5);
    return;
  }
  ctx.strokeStyle = '#4f46e5'; ctx.lineWidth = 1.5; ctx.beginPath();
  const step = Math.max(1, Math.floor(data.length / width));
  for (let x = 0; x < width; x++) {
    const start = x * step;
    let min = 1, max = -1;
    for (let i = 0; i < step && start + i < data.length; i++) {
      const val = data[start + i];
      if (val < min) min = val; if (val > max) max = val;
    }
    const y1 = mid - max * (height / 2 - 8);
    const y2 = mid - min * (height / 2 - 8);
    ctx.moveTo(x, y1); ctx.lineTo(x, y2);
  }
  ctx.stroke();
  const duration = data.length / synth.sr;
  ctx.fillStyle = '#6b7280'; ctx.font = '11px sans-serif'; ctx.textAlign = 'right';
  ctx.fillText(`${duration.toFixed(2)}s`, width - 8, height - 8);
}

function setStatus(text, playing = false) {
  status.textContent = text;
  status.className = playing ? 'status playing' : 'status';
}

function setPrecision(p, updateInput = true) {
  synth.setPrecision(p);
  const val = synth.precision;
  precisionValue.textContent = val >= 100 ? val.toFixed(0) + '×' : val + '×';
  if (updateInput) precisionInput.value = val;
  presetBtns.forEach(btn => btn.classList.toggle('active', parseInt(btn.dataset.precision, 10) === val));
  const estMs = Math.round(120 * val);
  const estText = estMs < 1000 ? `约 ${(estMs / 1000).toFixed(2)}s` : `约 ${(estMs / 1000).toFixed(1)}s`;
  precisionInfo.textContent = `${synth.numFormants} 级共振峰 · 每 ${synth.hopSize} 采样更新 · ${estText}`;
  if (val > 16) { precisionInfo.textContent += ' · 高负载'; precisionInfo.style.color = '#d97706'; }
  else { precisionInfo.style.color = ''; }
}

// 暴露给懒加载器手动调用（UI 是动态注入的，DOMContentLoaded 时元素尚不存在）
window.HanRhymeAppInit = init;
// 兜底：若脚本在 DOM 已就绪时被同步加载（非懒加载场景），直接初始化
if (document.readyState === 'complete' && document.getElementById('pinyinInput')) {
  init();
}
document.addEventListener('DOMContentLoaded', function () {
  if (document.getElementById('pinyinInput')) init();
});
})();
