# -*- coding: utf-8 -*-
"""共振峰与声学分析：验证元音音色与四声轮廓。"""
import os, glob
import numpy as np
from scipy.io import wavfile
from scipy.signal import lfilter, stft
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

FS = 22050

def lpc_formants(x, fs=FS, order=14):
    """用 LPC 求前三个共振峰（Hz）。"""
    x = np.asarray(x, dtype=float)
    if len(x) < order * 3:
        return []
    # 预加重
    x = lfilter([1.0, -0.95], [1.0], x)
    x = x * np.hanning(len(x))
    # 自相关法 + Levinson-Durbin
    r = np.correlate(x, x, mode='full')[len(x)-1:len(x)+order]
    a = np.ones(order + 1)
    e = r[0]
    if e <= 1e-12:
        return []
    for i in range(1, order + 1):
        k = -(r[i] + np.dot(a[1:i], r[i-1:0:-1])) / e
        a_new = a.copy()
        a_new[i] = k
        a_new[1:i] = a[1:i] + k * a[i-1:0:-1]
        a = a_new
        e *= (1 - k*k)
    roots = np.roots(a)
    roots = [r for r in roots if np.imag(r) > 0]
    ang = np.arctan2(np.imag(roots), np.real(roots))
    frqs = sorted(ang * fs / (2 * np.pi))
    # 用根半径估算带宽，过滤过宽的峰
    out = []
    for f, r in sorted(zip(ang * fs/(2*np.pi), [abs(z) for z in roots])):
        bw = -0.5 * fs / (2*np.pi) * np.log(max(r, 1e-6))
        if 150 < f < 5000 and bw < 350:
            out.append((round(f), round(bw)))
    return out[:4]

def formant_of_file(path, t0=0.12, t1=0.35):
    fs, data = wavfile.read(path)
    data = data.astype(float) / 32768.0
    i0, i1 = int(fs*t0), int(fs*t1)
    i1 = min(i1, len(data))
    if i1 - i0 < 500:
        return []
    return lpc_formants(data[i0:i1], fs)

# 参考值（汉语普通话元音F1/F2近似，男声）
print('=== 元音共振峰分析（F1/F2/F3）===')
print(f"{'字':<4}{'F1':>7}{'F2':>7}{'F3':>7}   说明")
targets = [
    ('妈','a 低元音'), ('你','i 前高元音'), ('好','ao 复合元音'),
    ('中','ong 鼻韵母'), ('国','uo'), ('学','üe'), ('习','i'),
    ('说','uo'), ('话','ua'), ('人','en'), ('世','-i 舌尖元音'),
    ('地','i'), ('不','u'), ('错','uo'),
]
for ch, desc in targets:
    p = f'../analysis/samples/{ch}.wav'
    if not os.path.exists(p):
        continue
    f = formant_of_file(p)
    if not f:
        print(f'{ch:<4}  (no data)')
        continue
    fs_ = [x[0] for x in f]
    f1 = fs_[0] if len(fs_) > 0 else 0
    f2 = fs_[1] if len(fs_) > 1 else 0
    f3 = fs_[2] if len(fs_) > 2 else 0
    print(f'{ch:<4}{f1:>7}{f2:>7}{f3:>7}   {desc}')

# 四声 F0 曲线可视化
print('\n生成分析图...')
fig, axes = plt.subplots(2, 1, figsize=(11, 7))

# 图1：四声 F0 轨迹
from scipy.signal import find_peaks
def simple_f0(x, fs=FS, fmin=70, fmax=400, hop=220):
    v = []
    for s in range(0, len(x)-int(fs*0.04), hop):
        frame = x[s:s+int(fs*0.04)]
        frame = frame - frame.mean()
        if np.sqrt((frame**2).mean()) < 0.01:
            v.append((s/fs, np.nan)); continue
        best, bestlag = -1, 0
        for lag in range(int(fs/fmax), int(fs/fmin)):
            c = np.corrcoef(frame[:-lag], frame[lag:])[0,1]
            if c > best: best, bestlag = c, lag
        v.append((s/fs, fs/bestlag if best > 0.6 else np.nan))
    return v

for ch, label, color in [('妈','Tone1 (ma1)','#e74c3c'), ('麻','Tone2 (ma2)','#3498db'),
                          ('马','Tone3 (ma3)','#2ecc71'), ('骂','Tone4 (ma4)','#9b59b6')]:
    fs, data = wavfile.read(f'../analysis/samples/{ch}.wav')
    pts = simple_f0(data.astype(float)/32768.0, fs)
    t = np.array([p[0] for p in pts]); f = np.array([p[1] for p in pts])
    axes[0].plot(t, f, 'o-', ms=3, label=label, color=color, alpha=0.85)
axes[0].set_xlim(0, 0.55); axes[0].set_ylim(80, 320)
axes[0].set_xlabel('Time (s)'); axes[0].set_ylabel('F0 (Hz)')
axes[0].set_title('Four tones F0 contour (base=180Hz)')
axes[0].legend(loc='upper right'); axes[0].grid(alpha=0.3)

# 图2：你好世界 语谱图
fs, data = wavfile.read('out_e4bda0e5a5bde4b896e7958c.wav')
f, t, Z = stft(data.astype(float)/32768.0, fs, nperseg=1024, noverlap=768)
S = np.abs(Z)
axes[1].pcolormesh(t, f, 20*np.log10(S+1e-8), shading='auto', vmin=-70, vmax=-10, cmap='magma')
axes[1].set_ylim(0, 3500); axes[1].set_xlim(0, len(data)/fs)
axes[1].set_xlabel('Time (s)'); axes[1].set_ylabel('Frequency (Hz)')
axes[1].set_title('Spectrogram: ni3 hao3 shi4 jie4')

plt.tight_layout()
plt.savefig('analysis.png', dpi=130)
print('saved analysis.png')
