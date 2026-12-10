# 文化財めぐりノートの BGM「蔵のあかり」を、計算だけで作る（他の人の素材は使わない）。
# 使い方: python make_bgm.py 出力.wav   → ffmpeg で mp3 に変える
# 音：箏のようなつま弾き（都節音階 D・E♭・G・A・B♭）＋低い持続音＋遠い鈴。終わりが頭につながる（くり返し再生用）。
import sys
import wave

import numpy as np

SR = 44100
BPM = 54
BEAT = 60 / BPM
BARS = 24                      # 4拍子 × 24小節 ≒ 107秒
N = int(SR * BEAT * 4 * BARS)
rng = np.random.default_rng(1210)
L = np.zeros(N)
R = np.zeros(N)

SCALE = [62, 63, 67, 69, 70]   # D4 E♭4 G4 A4 B♭4（都節）


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def note(deg):                 # 音階の何番目か（負・5以上はオクターブをまたぐ）
    return SCALE[deg % 5] + 12 * (deg // 5)


def pluck(f, dur, bright=0.5):
    """箏のような弦（Karplus-Strong）"""
    n = int(SR * dur)
    p = max(2, int(SR / f))
    buf = rng.uniform(-1, 1, p)
    k = int(2 + (1 - bright) * 6)
    buf = np.convolve(buf, np.ones(k) / k, mode='same')      # はじく音の硬さ
    out = np.empty(n)
    damp = 0.996 - 0.0000025 * f
    for i in range(0, n, p):
        m = min(p, n - i)
        out[i:i + m] = buf[:m]
        buf = damp * 0.5 * (buf + np.roll(buf, -1))
    out *= np.exp(-np.arange(n) / (SR * dur * 0.45))
    return out


def bell(f, dur):
    t = np.arange(int(SR * dur)) / SR
    return (np.sin(2 * np.pi * f * t) + 0.4 * np.sin(2 * np.pi * f * 2.76 * t) + 0.2 * np.sin(2 * np.pi * f * 5.4 * t)) * np.exp(-t * 2.2)


def put(sig, at_beat, gain, pan):
    """終わりからはみ出た分は頭へ回す（くり返しても切れ目が出ない）"""
    i0 = int(at_beat * BEAT * SR) % N
    idx = (i0 + np.arange(len(sig))) % N
    np.add.at(L, idx, sig * gain * (1 - pan) ** 0.5)
    np.add.at(R, idx, sig * gain * pan ** 0.5)


# 旋律（1小節＝4拍。(拍, 音階の番号, 長さ)）。8小節の節を、少しずつ形を変えて3回
A = [
    [(0, 2, 3.5), (2.5, 3, 2.5)],
    [(0, 4, 4), (3, 3, 2)],
    [(0, 2, 2.5), (1.5, 1, 2.5), (3, 0, 4)],
    [(1, 0, 5)],
    [(0, 5, 3.5), (2, 4, 3), (3.5, 3, 2.5)],
    [(0, 2, 4), (2.5, 4, 3)],
    [(0, 3, 2.5), (1.5, 2, 2.5), (3, 1, 3)],
    [(0.5, 0, 6)],
]
for rep in range(3):
    for b, bar in enumerate(A):
        for (bt, deg, ln) in bar:
            d = deg + (5 if rep == 1 and b in (4, 5) else 0)
            if rep == 2 and b == 3:
                d = deg + 2
            t0 = (rep * 8 + b) * 4 + bt + rng.uniform(-0.03, 0.03)
            put(pluck(hz(note(d)), ln * BEAT + 1.5, 0.55), t0, 0.42, 0.42 + 0.16 * rng.random())
            if rng.random() < 0.3:                                  # ときどき1オクターブ下を重ねる
                put(pluck(hz(note(d) - 12), ln * BEAT + 2.0, 0.3), t0 + 0.02, 0.2, 0.6)

# 低い弦（2小節に1度。D と A を行き来する）
for b in range(0, BARS, 2):
    root = 38 if (b // 2) % 4 != 3 else 33
    put(pluck(hz(root), 7.5, 0.2), b * 4, 0.5, 0.5)
    put(pluck(hz(root + 12), 6.0, 0.25), b * 4 + 2, 0.22, 0.35)

# 遠い鈴（4小節に1度）
for b in range(2, BARS, 4):
    put(bell(hz(note(7 + (b // 4) % 3)), 3.0), b * 4 + 1.5, 0.05, 0.75)
    put(bell(hz(note(9)), 2.5), b * 4 + 2.25, 0.03, 0.25)

# 持続音（D と A。ゆっくり息をするように強さが変わる。周期を曲の長さの整数分の1にして、頭と終わりをつなぐ）
t = np.arange(N) / SR
T = N / SR
for f, g, k in ((hz(38), 0.05, 3), (hz(45), 0.035, 4), (hz(50), 0.03, 5), (hz(57), 0.014, 7)):
    f = round(f * T) / T                                            # 曲の長さでちょうど整数回ゆれる高さにそろえる
    env = 0.6 + 0.4 * np.sin(2 * np.pi * k * t / T)
    L += np.sin(2 * np.pi * f * t) * g * env
    R += np.sin(2 * np.pi * f * t + 0.6) * g * env

# 響き（くし形の残響を、輪にした波形にかける）
for ch in (L, R):
    wet = np.zeros(N)
    for dl, g in ((0.0297, 0.5), (0.0371, 0.45), (0.0411, 0.4), (0.0437, 0.38), (0.113, 0.3), (0.171, 0.22)):
        wet += np.roll(ch, int(dl * SR)) * g + np.roll(ch, int(dl * SR * 2)) * g * 0.5 + np.roll(ch, int(dl * SR * 3)) * g * 0.25
    ch += wet * 0.22

peak = max(np.abs(L).max(), np.abs(R).max())
st = np.stack([L, R], axis=1) / peak * 0.8
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((st * 32767).astype('<i2').tobytes())
print('ok', round(T, 1), 'sec')
