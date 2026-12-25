"""
Generates the seven original sample tracks that ship with Sona.

Each piece is synthesised from scratch with numpy (felt piano, pads, FM
electric piano, bells, brushed percussion, sub bass, convolution reverb and
vinyl crackle), written as 16-bit WAV and encoded to lossless FLAC with
ffmpeg. Vorbis comments and the album artwork are embedded in every file so
the player can also parse them like any other imported FLAC.

Usage: python scripts/generate_demo_audio.py
Requires: numpy, scipy, ffmpeg on PATH
"""
from __future__ import annotations

import json
import os
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

SR = 44100
ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "demo"
COVER_DIR = ROOT / "src" / "assets" / "covers"
DURATIONS_FILE = ROOT / "src" / "data" / "demoDurations.json"

os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(DURATIONS_FILE.parent, exist_ok=True)


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------
def hz(midi: float) -> float:
    return 440.0 * 2.0 ** ((midi - 69.0) / 12.0)


def pan_gains(pan: float) -> tuple[float, float]:
    theta = (np.clip(pan, -1.0, 1.0) + 1.0) * np.pi / 4.0
    return float(np.cos(theta)), float(np.sin(theta))


def stereo(sig: np.ndarray, pan: float = 0.0) -> np.ndarray:
    l, r = pan_gains(pan)
    return np.column_stack([sig * l, sig * r])


def envelope_ar(n: int, attack: float, release: float) -> np.ndarray:
    env = np.ones(n, dtype=np.float64)
    na = min(n, int(attack * SR))
    nr = min(n, int(release * SR))
    if na > 0:
        env[:na] *= 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, na))
    if nr > 0:
        env[-nr:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, nr))
    return env


def fade_out(sig: np.ndarray, seconds: float) -> np.ndarray:
    n = min(len(sig), int(seconds * SR))
    if n > 0:
        sig[-n:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, n))[:, None]
    return sig


# --------------------------------------------------------------------------
# instruments
# --------------------------------------------------------------------------
def felt_piano(freq: float, dur: float, velocity: float, pan: float, rng: np.random.Generator) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    sig = np.zeros(n, dtype=np.float64)
    inharm = 0.00032
    base_decay = 0.95 + (freq / 260.0) * 0.55
    partials = rng.uniform(0, 2 * np.pi, 16)
    for k in range(1, 15):
        fk = freq * k * np.sqrt(1.0 + inharm * k * k)
        if fk > 9000:
            break
        amp = (1.0 / (k ** 1.85)) * (0.72 + 0.28 * np.exp(-(k - 1) * 0.3))
        dec = base_decay * (1.0 + 0.36 * (k - 1))
        sig += amp * np.exp(-t * dec) * np.sin(2 * np.pi * fk * t + partials[k])
    # soft hammer noise
    nh = min(n, int(0.022 * SR))
    if nh > 0:
        noise = rng.standard_normal(nh) * np.exp(-np.arange(nh) / (0.0042 * SR))
        sos = butter(2, 1700, "low", fs=SR, output="sos")
        sig[:nh] += 0.22 * sosfilt(sos, noise)
    sig *= 1.0 - np.exp(-t / 0.0045)
    sig *= 0.5 * velocity
    # subtle stereo movement: slightly different decay on one side
    l, r = pan_gains(pan)
    width = 0.04 * np.exp(-t * 0.7) * np.sin(2 * np.pi * 0.21 * t + partials[0])
    out = np.column_stack([sig * l * (1 + width), sig * r * (1 - width)])
    return fade_out(out, min(0.12, dur * 0.25))


def pad_chord(freqs: list[float], dur: float, amp: float, attack: float, release: float,
              pan: float, rng: np.random.Generator, brightness: float = 2.0,
              partials: int = 6) -> np.ndarray:
    total = dur + release
    n = int(total * SR)
    t = np.arange(n, dtype=np.float64) / SR
    env = envelope_ar(n, attack, release)
    out = np.zeros((n, 2), dtype=np.float64)
    if not freqs:
        return out
    scale = amp / len(freqs)
    voices = [(-6.5, -0.72), (6.0, 0.72), (0.0, 0.0)]
    for f0 in freqs:
        for det, vpan in voices:
            f = f0 * 2.0 ** (det / 1200.0)
            v = np.zeros(n, dtype=np.float64)
            phase = rng.uniform(0, 2 * np.pi)
            for k in range(1, partials + 1):
                fk = f * k
                if fk > 7500:
                    break
                v += (1.0 / (k ** brightness)) * np.sin(2 * np.pi * fk * t + phase * k + rng.uniform(-0.2, 0.2))
            lfo_rate = rng.uniform(0.045, 0.11)
            lfo_phase = rng.uniform(0, 2 * np.pi)
            v *= 1.0 + 0.13 * np.sin(2 * np.pi * lfo_rate * t + lfo_phase)
            v *= env * scale
            l, r = pan_gains(np.clip(pan + vpan, -1, 1))
            out[:, 0] += v * l
            out[:, 1] += v * r
    return out


def sub_bass(freq: float, dur: float, amp: float) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    env = np.ones(n, dtype=np.float64)
    na = min(n, int(0.035 * SR))
    env[:na] = 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, na))
    env *= 0.72 + 0.28 * np.exp(-t * 1.3)
    rel = min(n, int(0.18 * SR))
    env[-rel:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, rel))
    sig = np.sin(2 * np.pi * freq * t)
    sig += 0.24 * np.sin(4 * np.pi * freq * t) * np.exp(-t * 1.6)
    sig += 0.07 * np.sin(6 * np.pi * freq * t) * np.exp(-t * 3.0)
    sig = np.tanh(sig * 1.1) / 1.1
    return stereo(sig * env * amp, 0.0)


def ep_note(freq: float, dur: float, velocity: float, pan: float, rng: np.random.Generator) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    out = np.zeros((n, 2), dtype=np.float64)
    for det, spread in [(-0.0012, -0.28), (0.0012, 0.28), (0.0, 0.0)]:
        f = freq * (1.0 + det)
        index = (1.35 * velocity + 0.25) * np.exp(-t * 4.5) + 0.18
        mod = np.sin(2 * np.pi * f * t)
        carrier = np.sin(2 * np.pi * f * t + index * mod)
        tine = 0.11 * np.sin(2 * np.pi * f * 4.02 * t + 0.4) * np.exp(-t * 11.0)
        env = (1.0 - np.exp(-t / 0.005)) * (0.62 * np.exp(-t * 1.25) + 0.38 * np.exp(-t * 3.1))
        sig = (carrier + tine) * env * velocity * 0.33
        l, r = pan_gains(np.clip(pan + spread, -1, 1))
        out[:, 0] += sig * l
        out[:, 1] += sig * r
    return fade_out(out, min(0.14, dur * 0.3))


def bell(freq: float, dur: float, amp: float, pan: float) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    sig = np.zeros(n, dtype=np.float64)
    for ratio, a, dec in [(1.0, 1.0, 1.8), (2.76, 0.42, 3.2), (5.4, 0.18, 5.2), (8.93, 0.07, 8.0)]:
        f = freq * ratio
        if f < SR / 2.2:
            sig += a * np.exp(-t * dec) * np.sin(2 * np.pi * f * t)
    sig *= (1.0 - np.exp(-t / 0.003)) * amp
    return fade_out(stereo(sig, pan), min(0.15, dur * 0.25))


def glass_pluck(freq: float, dur: float, velocity: float, pan: float) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    index = 2.2 * np.exp(-t * 9.0) + 0.12
    sig = np.sin(2 * np.pi * freq * t + index * np.sin(2 * np.pi * freq * 2.0 * t))
    sig *= (1.0 - np.exp(-t / 0.004)) * np.exp(-t * (3.0 + freq * 0.002)) * velocity * 0.3
    return fade_out(stereo(sig, pan), 0.08)


def kick(amp: float, rng: np.random.Generator, soft: bool = True) -> np.ndarray:
    dur = 0.45
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = 46.0 + 76.0 * np.exp(-t * 32.0)
    phase = 2 * np.pi * np.cumsum(f) / SR
    sig = np.sin(phase) * np.exp(-t * (11.5 if soft else 8.5))
    click = rng.standard_normal(int(0.008 * SR)) * np.exp(-np.arange(int(0.008 * SR)) / (0.0018 * SR))
    sig[: len(click)] += 0.12 * click
    sig *= (1.0 - np.exp(-t / 0.002)) * amp
    return stereo(sig, 0.0)


def brush(amp: float, rng: np.random.Generator, decay: float = 14.0, center: float = 2400.0) -> np.ndarray:
    dur = 0.38
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    noise = rng.standard_normal(n)
    sos = butter(2, [center * 0.55, min(center * 2.2, 10000)], "bandpass", fs=SR, output="sos")
    sig = sosfilt(sos, noise)
    env = (1.0 - np.exp(-t / 0.006)) * np.exp(-t * decay)
    sig = sig * env * amp
    # slightly decorrelated stereo noise
    other = np.roll(sig, 11) * 0.88
    return np.column_stack([sig, other])


def shaker(amp: float, rng: np.random.Generator) -> np.ndarray:
    dur = 0.14
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    noise = rng.standard_normal(n)
    sos = butter(2, [5200, 10500], "bandpass", fs=SR, output="sos")
    sig = sosfilt(sos, noise)
    env = (1.0 - np.exp(-t / 0.012)) * np.exp(-t * 34.0)
    sig = sig * env * amp
    return np.column_stack([sig * 0.82, np.roll(sig, 7) * 0.7])


def rim(amp: float, rng: np.random.Generator) -> np.ndarray:
    dur = 0.09
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    sig = np.sin(2 * np.pi * 1720 * t) * np.exp(-t * 85) + 0.35 * np.sin(2 * np.pi * 2620 * t) * np.exp(-t * 120)
    noise = rng.standard_normal(n) * np.exp(-t * 170)
    sig = (sig + 0.35 * noise) * amp
    return stereo(sig, 0.18)


def crackle(total_dur: float, amount: float, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(total_dur * SR)
    out = np.zeros((n, 2), dtype=np.float64)
    if amount <= 0:
        return out
    # sparse pops
    count = int(total_dur * 26 * amount)
    pos = rng.integers(int(0.2 * SR), n - int(0.2 * SR), count)
    impulses = np.zeros((n, 2), dtype=np.float64)
    for p in pos:
        a = rng.uniform(0.25, 1.0) * rng.choice([-1, 1])
        impulses[p, 0] += a
        impulses[min(n - 1, p + rng.integers(0, 9)), 1] += a * rng.uniform(0.55, 1.0)
    sos = butter(2, [1400, 6800], "bandpass", fs=SR, output="sos")
    crack = sosfilt(sos, impulses, axis=0) * 0.05 * amount
    # low hiss
    hiss = rng.standard_normal((n, 2)) * 0.0014 * amount
    hs = butter(2, [900, 7000], "bandpass", fs=SR, output="sos")
    hiss = sosfilt(hs, hiss, axis=0)
    out = crack + hiss
    # gentle wobble in level
    t = np.arange(n) / SR
    out *= (0.9 + 0.1 * np.sin(2 * np.pi * 0.13 * t))[:, None]
    return out


def noise_swell(dur: float, amp: float, lo: float, hi: float, rng: np.random.Generator) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    noise = rng.standard_normal((n, 2))
    sos = butter(2, [lo, hi], "bandpass", fs=SR, output="sos")
    noise = sosfilt(sos, noise, axis=0)
    env = np.sin(np.linspace(0, np.pi, n)) ** 1.6
    pan_lfo = 0.5 + 0.5 * np.sin(2 * np.pi * 0.08 * t)
    out = noise * env[:, None] * amp
    out[:, 0] *= 0.75 + 0.35 * pan_lfo
    out[:, 1] *= 1.1 - 0.35 * pan_lfo
    return out


# --------------------------------------------------------------------------
# arrangement / mixer
# --------------------------------------------------------------------------
class Arrangement:
    def __init__(self, bpm: float, bars: int, seed: int, tail: float = 4.0):
        self.spb = 60.0 / bpm
        self.bars = bars
        self.duration = bars * 4.0 * self.spb
        self.bus = np.zeros((int((self.duration + tail) * SR), 2), dtype=np.float64)
        self.rng = np.random.default_rng(seed)
        self._pad_cache: dict[tuple, np.ndarray] = {}

    def at(self, bar: int, beat: float = 0.0) -> float:
        return ((bar - 1) * 4.0 + beat) * self.spb

    def place(self, start: float, sig: np.ndarray, gain: float = 1.0) -> None:
        i0 = int(round(start * SR))
        if i0 < 0:
            sig = sig[-i0:]
            i0 = 0
        n = min(len(sig), len(self.bus) - i0)
        if n > 0:
            self.bus[i0:i0 + n] += sig[:n] * gain

    def piano(self, bar: int, beat: float, note: float, beats: float, vel: float,
              pan: float = 0.0, hold: float = 1.9, gain: float = 1.0) -> None:
        dur = beats * self.spb + hold
        sig = felt_piano(hz(note), dur, vel, pan, self.rng)
        self.place(self.at(bar, beat), sig, gain)

    def piano_abs(self, start: float, notes: list[tuple[float, float, float, float]],
                  pan: float = 0.0, hold: float = 1.9, gain: float = 1.0) -> None:
        for beat, note, beats, vel in notes:
            self.piano(1, beat, note, beats, vel, pan, hold, gain)

    def ep(self, start: float, notes: list[float], dur: float, vel: float, pan: float = 0.0,
           gain: float = 1.0) -> None:
        # cached per (chord, rounded duration, velocity bucket) to keep generation quick
        key = ("ep", tuple(notes), round(dur, 3), round(vel, 2))
        sig = self._pad_cache.get(key)
        if sig is None:
            total = max(len(notes) * 0, int(dur * SR))
            sig = np.zeros((total, 2), dtype=np.float64)
            for i, note in enumerate(notes):
                n = ep_note(hz(note), dur, vel, pan + (-0.18 if i % 2 else 0.18), self.rng)
                sig += n
            sig *= 0.8
            self._pad_cache[key] = sig
        self.place(start, sig, gain)

    def pad(self, start: float, notes: list[float], beats: float, amp: float, attack: float = 1.3,
            release: float = 2.4, pan: float = 0.0, brightness: float = 2.0,
            partials: int = 6, shimmer: bool = False) -> None:
        key = ("pad", tuple(notes), round(beats, 3), amp, attack, release, pan, brightness, partials, shimmer)
        sig = self._pad_cache.get(key)
        if sig is None:
            dur = beats * self.spb
            sig = pad_chord([hz(n) for n in notes], dur, amp, attack, release, pan, self.rng, brightness, partials)
            if shimmer:
                high = [n + 12 for n in notes[2:]]
                sig = sig + pad_chord([hz(n) for n in high], dur, amp * 0.28, attack * 1.3, release,
                                      -pan, self.rng, 2.7, 4)
            self._pad_cache[key] = sig
        self.place(start, sig)

    def bass(self, start: float, note: float, beats: float, amp: float = 0.19) -> None:
        self.place(start, sub_bass(hz(note), beats * self.spb, amp))


def master(arr: Arrangement, *, wet: float = 0.32, reverb_len: float = 3.4, reverb_decay: float = 2.0,
           reverb_seed: int = 7, crackle_amount: float = 0.0, crackle_seed: int = 3,
           target_rms_db: float = -18.0, fade: float = 2.6, fade_in: float = 0.04) -> np.ndarray:
    n_final = int(arr.duration * SR)
    dry = arr.bus.copy()
    if crackle_amount > 0:
        ck = crackle(arr.duration + 4.0, crackle_amount, crackle_seed)[: len(dry)]
        dry[: len(ck)] += ck
    # build stereo reverb impulse response
    rng = np.random.default_rng(reverb_seed)
    n_ir = int(reverb_len * SR)
    t_ir = np.arange(n_ir, dtype=np.float64) / SR
    ir = rng.standard_normal((n_ir, 2)) * np.exp(-t_ir * 6.9 / reverb_len * (reverb_decay / 2.0))[:, None]
    pre = int(0.018 * SR)
    ir = np.vstack([np.zeros((pre, 2)), ir])
    sos_lp = butter(2, 5200, "low", fs=SR, output="sos")
    sos_hp = butter(1, 170, "high", fs=SR, output="sos")
    ir = sosfilt(sos_hp, sosfilt(sos_lp, ir, axis=0), axis=0)
    ir /= np.sqrt(np.sum(ir ** 2, axis=0, keepdims=True)) + 1e-9
    wet_l = fftconvolve(dry[:, 0], ir[:, 0])[: len(dry)] * 0.78 + fftconvolve(dry[:, 1], ir[:, 0])[: len(dry)] * 0.22
    wet_r = fftconvolve(dry[:, 1], ir[:, 1])[: len(dry)] * 0.78 + fftconvolve(dry[:, 0], ir[:, 1])[: len(dry)] * 0.22
    mix = dry + wet * np.column_stack([wet_l, wet_r])
    mix = mix[:n_final]
    # rumble filter
    sos = butter(2, 24, "high", fs=SR, output="sos")
    mix = sosfilt(sos, mix, axis=0)
    # fades
    fade_out(mix, fade)
    ni = int(fade_in * SR)
    if ni > 0:
        mix[:ni] *= np.linspace(0, 1, ni)[:, None] ** 2
    # normalize to RMS then catch peaks with soft limiting
    rms = np.sqrt(np.mean(mix[: int((arr.duration - fade) * SR)] ** 2))
    mix *= 10 ** (target_rms_db / 20.0) / (rms + 1e-9)
    # soft-knee limiter
    mix = np.tanh(mix * 1.02) / 1.02
    peak = np.max(np.abs(mix))
    if peak > 0.92:
        mix *= 0.92 / peak
    return mix


def write_wav(path: Path, mix: np.ndarray) -> None:
    pcm = np.clip(mix, -1, 1)
    # TPDF dither
    rng = np.random.default_rng(123)
    dither = (rng.random(pcm.shape) - rng.random(pcm.shape)) / 32768.0
    pcm = np.round((pcm + dither) * 32767.0).astype("<i2")
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(2)
        wav.setsampwidth(2)
        wav.setframerate(SR)
        wav.writeframes(pcm.tobytes())


# --------------------------------------------------------------------------
# compositions
# --------------------------------------------------------------------------
def slow_light() -> tuple[Arrangement, dict]:
    arr = Arrangement(78, 24, seed=101)
    chords = [
        [50, 57, 61, 64, 66, 69],  # Dmaj9
        [47, 54, 57, 61, 62, 66],  # Bm9
        [43, 50, 54, 57, 59, 62],  # Gmaj9
        [45, 52, 54, 59, 62, 64],  # A6/9
    ]
    bass_roots = [38, 35, 31, 33]
    # melody phrases in beats over a 4-bar cycle
    mel_a = [
        (0.0, 78, 1.5, 0.70), (1.5, 81, 0.5, 0.54), (2.0, 83, 2.0, 0.68),
        (4.0, 81, 0.75, 0.60), (4.75, 78, 0.75, 0.54), (5.5, 76, 2.0, 0.62),
        (8.0, 74, 1.5, 0.64), (9.5, 76, 0.5, 0.54), (10.0, 78, 2.4, 0.62),
        (12.5, 76, 0.5, 0.5), (13.0, 74, 0.75, 0.56), (13.75, 76, 0.75, 0.52), (14.5, 74, 1.4, 0.58),
    ]
    mel_b = [
        (0.0, 81, 0.75, 0.66), (0.75, 83, 0.75, 0.6), (1.5, 85, 1.9, 0.64),
        (4.0, 83, 1.0, 0.6), (5.0, 81, 0.75, 0.56), (5.75, 78, 0.75, 0.52), (6.5, 76, 1.4, 0.58),
        (8.0, 78, 0.75, 0.62), (8.75, 81, 0.75, 0.58), (9.5, 83, 2.2, 0.64),
        (12.0, 81, 1.0, 0.58), (13.0, 78, 1.0, 0.54), (14.0, 76, 1.5, 0.56),
    ]
    for cycle in range(6):
        for i, chord in enumerate(chords):
            bar = 1 + cycle * 4 + i
            arr.pad(arr.at(bar), chord, 4.0, amp=0.088, attack=1.15, release=2.3, brightness=2.05)
            if cycle >= 1:
                arr.bass(arr.at(bar), bass_roots[i], 3.85, amp=0.185)
            if cycle == 0:
                if i in (0, 2):
                    arr.place(arr.at(bar, 1.0), bell(hz(chord[-1] + 12), 3.2, 0.035, 0.35 if i else -0.3))
                # two-loose piano notes to open the piece
                if i == 1:
                    arr.piano(bar, 1.5, 81, 1.5, 0.5, pan=0.15)
                if i == 3:
                    arr.piano(bar, 0.0, 78, 2.0, 0.52, pan=-0.12)
                    arr.piano(bar, 2.5, 76, 1.5, 0.46, pan=0.1)
                continue
            # left hand
            arr.piano(bar, 0.0, chord[0], 1.75, 0.5, pan=-0.12, hold=2.4)
            if cycle >= 2 and cycle <= 4:
                arr.piano(bar, 2.0, chord[1] + 12, 1.5, 0.42, pan=-0.18, hold=2.0)
                arr.piano(bar, 3.0, chord[2] + 12, 1.0, 0.36, pan=-0.08, hold=1.8)
            # right hand
            if cycle == 5:
                continue
            phrase = mel_a if cycle in (1, 4) else (mel_b if cycle == 3 else mel_a)
            for beat, note, beats, vel in phrase:
                transposed = note
                if cycle == 2 and beat in (8.0, 10.0):
                    transposed = note + 12
                arr.piano(bar - i, beat, transposed, beats, vel * (0.94 if cycle == 4 else 1.0),
                          pan=0.16 + 0.04 * np.sin(beat), hold=2.2)
        # light sparkle at cycle starts
        if cycle in (2, 3, 4):
            arr.place(arr.at(1 + cycle * 4, 2.5), bell(hz(86), 3.0, 0.025, 0.4))
    # closing gestures (bars 21-24)
    for j, (bar, beat, note, beats, vel) in enumerate([
        (21, 0, 74, 2.0, 0.55), (21, 2.0, 78, 2.0, 0.52),
        (22, 0, 81, 3.0, 0.56), (22, 2.0, 76, 2.0, 0.48),
        (23, 0, 74, 2.0, 0.5), (23, 2.0, 71, 2.0, 0.46),
        (24, 0, 69, 2.0, 0.5), (24, 1.5, 74, 3.0, 0.52), (24, 2.5, 78, 3.5, 0.48),
    ]):
        arr.piano(bar, beat, note, beats, vel, pan=(-0.12 if j % 2 == 0 else 0.18), hold=2.6)
    for i, chord in enumerate(chords):
        arr.bass(arr.at(21 + i), bass_roots[i], 3.8, amp=0.16)
    # air
    for bar in (1, 9, 17):
        arr.place(arr.at(bar, -1.0), noise_swell(6.0 * arr.spb / 2, 0.025, 500, 2200, arr.rng))
    return arr, dict(wet=0.34, crackle_amount=0.25, target_rms_db=-18.5, fade=2.8)


def paper_moons() -> tuple[Arrangement, dict]:
    arr = Arrangement(66, 22, seed=202)
    chords = [
        [42, 54, 57, 61, 64, 68],  # F#m9
        [38, 50, 57, 61, 64, 66],  # Dmaj9
        [37, 45, 52, 56, 59, 64],  # Amaj9/C#
        [40, 44, 52, 59, 62, 66],  # E6/9
    ]
    bass_roots = [30, 26, 25, 28]
    phrases = {
        1: [(0, 78, 2.0, 0.58), (2.5, 76, 1.0, 0.5), (4.0, 73, 2.4, 0.54), (8.0, 81, 1.5, 0.58),
            (9.5, 78, 0.75, 0.5), (10.25, 76, 1.7, 0.54), (12.0, 78, 1.0, 0.55), (13.0, 71, 2.0, 0.5),
            (15.0, 76, 1.2, 0.48)],
        2: [(0, 85, 1.5, 0.56), (1.5, 81, 0.75, 0.5), (2.25, 78, 2.0, 0.54), (4.0, 76, 1.0, 0.52),
            (5.0, 73, 1.0, 0.48), (6.0, 76, 2.2, 0.54), (8.5, 81, 1.5, 0.56), (10.0, 83, 0.75, 0.5),
            (10.75, 81, 1.25, 0.52), (12.0, 78, 1.0, 0.52), (13.0, 76, 1.0, 0.5), (14.0, 73, 1.8, 0.52)],
        3: [(0, 78, 0.75, 0.6), (0.75, 81, 0.75, 0.54), (1.5, 85, 2.2, 0.6), (4.0, 83, 1.0, 0.56),
            (5.0, 81, 0.75, 0.52), (5.75, 78, 0.75, 0.5), (6.5, 76, 1.4, 0.54), (8.0, 78, 0.75, 0.56),
            (8.75, 81, 0.75, 0.52), (9.5, 83, 2.0, 0.58), (12.0, 81, 1.0, 0.54), (13.0, 78, 1.0, 0.5),
            (14.0, 76, 1.6, 0.52)],
        4: [(0, 85, 2.4, 0.56), (3.0, 81, 1.0, 0.5), (4.0, 78, 2.8, 0.54), (8.0, 76, 1.5, 0.52),
            (9.5, 73, 0.5, 0.46), (10.0, 76, 2.4, 0.54), (12.5, 81, 1.5, 0.52), (14.0, 78, 1.8, 0.5)],
    }
    for cycle in range(5):
        bar_base = 1 + cycle * 4
        for i, chord in enumerate(chords):
            bar = bar_base + i
            arr.pad(arr.at(bar), chord, 4.0, amp=0.105, attack=1.6, release=2.9, brightness=1.9, shimmer=True)
            if cycle >= 1:
                arr.bass(arr.at(bar), bass_roots[i], 3.9, amp=0.155)
                arr.piano(bar, 0.0, chord[0], 1.8, 0.46, pan=-0.15, hold=2.8)
            if cycle == 0:
                if i in (0, 2):
                    arr.piano(bar, 1.0 + 0.5 * i, chord[4] + 12, 1.5, 0.46, pan=0.22, hold=2.6)
                    arr.piano(bar, 2.5, chord[5] + 12 if chord[5] + 12 < 90 else chord[5], 1.2, 0.38, pan=-0.22, hold=2.4)
                arr.place(arr.at(bar, 0.0), bell(hz(chord[-1] + 12), 3.4, 0.03, 0.3 if i % 2 else -0.3))
                continue
            for beat, note, beats, vel in phrases[cycle]:
                arr.piano(bar_base, beat, note, beats, vel, pan=0.15 + 0.1 * np.sin(beat * 0.7), hold=2.6)
            if cycle in (2, 3):
                arr.place(arr.at(bar, 2.75), bell(hz(chord[-1] + 24 if chord[-1] + 24 < 93 else chord[-1] + 12), 2.8, 0.028, 0.38 if i % 2 else -0.34))
        arr.place(arr.at(bar_base, -0.8), noise_swell(7.5, 0.032, 600, 2600, arr.rng))
    # closing two bars (21-22): F#m9 -> Dmaj9(add6), a quiet cadence
    arr.pad(arr.at(21), chords[0], 4.2, amp=0.09, attack=1.4, release=3.0, brightness=1.9, shimmer=True)
    arr.pad(arr.at(22), [38, 50, 57, 61, 64, 66], 4.6, amp=0.085, attack=1.3, release=3.4, brightness=1.9, shimmer=True)
    arr.bass(arr.at(21), 30, 3.9, amp=0.13)
    arr.bass(arr.at(22), 26, 4.4, amp=0.13)
    closing = [(21, 0, 78, 2.5, 0.5, -0.1), (21, 2.5, 76, 1.5, 0.44, 0.12),
               (22, 0, 78, 2.0, 0.48, -0.08), (22, 1.5, 69, 2.0, 0.4, 0.12), (22, 2.5, 74, 3.5, 0.46, 0.05)]
    for bar, beat, note, beats, vel, pan in closing:
        arr.piano(bar, beat, note, beats, vel, pan=pan, hold=3.0)
    arr.place(arr.at(22, 2.0), bell(hz(90), 3.0, 0.028, 0.3))
    return arr, dict(wet=0.5, reverb_len=4.0, crackle_amount=0.4, target_rms_db=-19.0, fade=3.4)


def north_window() -> tuple[Arrangement, dict]:
    arr = Arrangement(74, 20, seed=303)
    chords = [
        [36, 48, 55, 59, 62, 64],  # Cmaj9
        [33, 45, 52, 55, 59, 60],  # Am9
        [41, 48, 53, 57, 60, 64],  # Fmaj9
        [43, 50, 55, 57, 59, 64],  # G6/9
    ]
    bass_roots = [24, 21, 29, 31]  # low, mellow roots
    melody = [
        (0.0, 76, 1.5, 0.62), (1.5, 74, 0.5, 0.52), (2.0, 72, 1.5, 0.58), (3.5, 69, 0.5, 0.48),
        (4.0, 71, 1.5, 0.58), (5.5, 72, 0.5, 0.5), (6.0, 74, 2.0, 0.56),
        (8.0, 76, 1.0, 0.6), (9.0, 79, 1.0, 0.58), (10.0, 81, 2.0, 0.62),
        (12.0, 79, 0.75, 0.56), (12.75, 76, 0.75, 0.52), (13.5, 74, 1.0, 0.52), (14.5, 71, 1.5, 0.54),
    ]
    melody_high = [
        (0.0, 79, 1.0, 0.6), (1.0, 76, 0.5, 0.52), (1.5, 74, 0.5, 0.5), (2.0, 76, 2.0, 0.58),
        (4.0, 76, 1.0, 0.56), (5.0, 74, 0.5, 0.5), (5.5, 72, 0.5, 0.48), (6.0, 71, 2.0, 0.54),
        (8.0, 72, 1.0, 0.56), (9.0, 76, 0.5, 0.52), (9.5, 79, 0.5, 0.56), (10.0, 81, 2.0, 0.6),
        (12.0, 79, 1.0, 0.56), (13.0, 76, 1.0, 0.52), (14.0, 74, 1.0, 0.5), (15.0, 72, 1.2, 0.5),
    ]
    melody_end = [
        (0.0, 76, 1.5, 0.58), (1.5, 74, 0.5, 0.5), (2.0, 72, 2.0, 0.56),
        (4.0, 71, 1.0, 0.54), (5.0, 72, 1.0, 0.5), (6.0, 74, 2.0, 0.54),
        (8.0, 76, 1.0, 0.56), (9.0, 79, 1.0, 0.54), (10.0, 76, 2.5, 0.56),
        (12.0, 74, 1.0, 0.52), (13.0, 72, 1.0, 0.5), (14.0, 72, 2.5, 0.52),
    ]
    for cycle in range(5):
        bar_base = 1 + cycle * 4
        for i, chord in enumerate(chords):
            bar = bar_base + i
            arr.pad(arr.at(bar), chord, 4.0, amp=0.072, attack=1.2, release=2.3, brightness=2.15)
            if cycle <= 3:
                arr.bass(arr.at(bar), bass_roots[i], 3.8, amp=0.17)
            # left hand broken chord (quarter / eighth pattern)
            if cycle in (0, 1, 4):
                pattern = [(0.0, chord[1], 0.9, 0.46), (1.0, chord[2], 0.9, 0.4), (2.0, chord[3], 0.8, 0.42),
                           (2.75, chord[4], 0.6, 0.38), (3.25, chord[5], 0.6, 0.4)]
            else:
                pattern = [(0.0, chord[1], 1.4, 0.48), (1.5, chord[2], 0.5, 0.38), (2.0, chord[3], 1.0, 0.42),
                           (3.0, chord[4], 0.5, 0.38), (3.5, chord[5], 0.5, 0.4)]
            for beat, note, beats, vel in pattern:
                arr.piano(bar, beat, note, beats, vel, pan=-0.16, hold=1.7)
            if cycle >= 1:
                phrase = melody_end if cycle == 4 else (melody if cycle in (1, 2) else melody_high)
                for beat, note, beats, vel in phrase:
                    arr.piano(bar_base, beat, note, beats, vel, pan=0.14 + 0.08 * np.cos(beat), hold=2.0)
            # gentle brushed kit enters in cycle 2
            if cycle >= 2:
                acc = 1.0 if cycle != 4 else 0.72
                arr.place(arr.at(bar, 0.0), kick(0.22 * acc, arr.rng, soft=True))
                if i % 2 == 1:
                    arr.place(arr.at(bar, 2.5), kick(0.15 * acc, arr.rng, soft=True))
                for b in (1.0, 3.0):
                    arr.place(arr.at(bar, b), brush(0.085 * acc, arr.rng, decay=17, center=2200))
                for e in range(8):
                    beat = e * 0.5
                    amp = (0.032 if e % 2 == 0 else 0.02) * acc
                    arr.place(arr.at(bar, beat), shaker(amp, arr.rng))
        arr.place(arr.at(bar_base, -0.5), noise_swell(8.0, 0.022, 700, 2300, arr.rng))
    return arr, dict(wet=0.31, crackle_amount=0.18, target_rms_db=-18.2, fade=2.6)


def salt_and_static() -> tuple[Arrangement, dict]:
    arr = Arrangement(88, 24, seed=404)
    chords = [
        [40, 52, 55, 59, 62, 66],  # Em9
        [36, 48, 55, 59, 64, 67],  # Cmaj7
        [43, 50, 55, 59, 62, 64],  # G6
        [38, 45, 50, 57, 62, 64],  # Dsus2
    ]
    bass_roots = [28, 24, 31, 26]
    arp_order = [2, 3, 4, 5, 4, 3, 2, 4]
    melody = [
        (0.0, 71, 1.5, 0.6), (1.5, 74, 0.5, 0.52), (2.0, 76, 2.0, 0.62),
        (4.0, 74, 1.0, 0.55), (5.0, 71, 1.0, 0.52), (6.0, 67, 2.0, 0.56),
        (8.0, 71, 1.0, 0.58), (9.0, 74, 1.0, 0.54), (10.0, 76, 1.5, 0.6), (11.5, 79, 0.5, 0.54),
        (12.0, 76, 1.5, 0.58), (13.5, 74, 0.5, 0.5), (14.0, 71, 1.8, 0.55),
    ]
    melody_b = [
        (0.0, 79, 1.0, 0.6), (1.0, 76, 0.5, 0.52), (1.5, 74, 0.5, 0.5), (2.0, 76, 2.0, 0.58),
        (4.0, 79, 1.0, 0.56), (5.0, 76, 0.5, 0.52), (5.5, 74, 0.5, 0.5), (6.0, 72, 2.0, 0.55),
        (8.0, 74, 1.0, 0.56), (9.0, 76, 0.5, 0.52), (9.5, 79, 0.5, 0.56), (10.0, 83, 1.5, 0.6),
        (11.5, 81, 0.5, 0.52), (12.0, 79, 1.0, 0.56), (13.0, 76, 1.0, 0.52), (14.0, 74, 1.2, 0.52), (15.2, 71, 0.8, 0.5),
    ]
    melody_end = [
        (0.0, 76, 1.5, 0.56), (1.5, 74, 0.5, 0.48), (2.0, 71, 2.0, 0.54),
        (4.0, 72, 1.0, 0.52), (5.0, 74, 1.0, 0.5), (6.0, 76, 2.0, 0.54),
        (8.0, 74, 1.0, 0.52), (9.0, 71, 1.0, 0.5), (10.0, 67, 2.4, 0.52),
        (12.0, 71, 1.0, 0.5), (13.0, 74, 1.0, 0.46), (14.0, 71, 2.6, 0.5),
    ]
    for cycle in range(6):
        bar_base = 1 + cycle * 4
        for i, chord in enumerate(chords):
            bar = bar_base + i
            arr.pad(arr.at(bar), chord, 4.0, amp=0.07, attack=1.0, release=2.1, brightness=2.0, shimmer=(cycle >= 2))
            # arpeggio / pluck pattern
            if cycle >= 1:
                for e in range(8):
                    beat = e * 0.5
                    note = chord[arp_order[e]] + 12
                    vel = 0.62 if e in (0, 4) else (0.5 if e % 2 == 0 else 0.42)
                    pan = -0.35 if e % 2 == 0 else 0.35
                    arr.place(arr.at(bar, beat), glass_pluck(hz(note), 1.1, vel, pan), 0.62)
                    if cycle in (3, 4) and e in (2, 6):
                        arr.ep(arr.at(bar, beat), [chord[arp_order[e]] + 12], 0.9, 0.5, pan, 0.35)
            # bass
            if cycle >= 1:
                acc = 1.0 if cycle >= 2 else 0.8
                arr.bass(arr.at(bar, 0.0), bass_roots[i], 1.55, amp=0.185 * acc)
                arr.bass(arr.at(bar, 1.75), bass_roots[i] + 12 if bass_roots[i] + 12 < 38 else bass_roots[i], 1.1, amp=0.14 * acc)
                if i % 2 == 1:
                    arr.bass(arr.at(bar, 3.0), bass_roots[i] + 7, 0.9, amp=0.13 * acc)
            # drums
            if cycle >= 1:
                acc = 1.0 if cycle >= 2 else 0.72
                if cycle == 5:
                    acc = 0.82
                arr.place(arr.at(bar, 0.0), kick(0.25 * acc, arr.rng, soft=True))
                arr.place(arr.at(bar, 2.5), kick(0.18 * acc, arr.rng, soft=True))
                for b in (1.0, 3.0):
                    arr.place(arr.at(bar, b), brush(0.105 * acc, arr.rng, decay=19, center=2500))
                for e in range(8):
                    beat = e * 0.5
                    amp = (0.036 if e % 2 == 0 else 0.024) * acc
                    arr.place(arr.at(bar, beat), shaker(amp, arr.rng))
                if i % 2 == 1:
                    arr.place(arr.at(bar, 3.5), rim(0.045 * acc, arr.rng))
            if cycle >= 2:
                phrase = melody_end if cycle == 5 else (melody if cycle in (2, 3) else melody_b)
                for beat, note, beats, vel in phrase:
                    arr.piano(bar_base, beat, note, beats, vel, pan=0.1 + 0.06 * np.sin(beat), hold=2.0)
                    if beat in (0.0, 8.0, 10.0) and cycle < 5:
                        arr.place(arr.at(bar_base, beat), bell(hz(note + 12), 2.6, 0.024, -0.28))
        if cycle in (1, 2, 3, 4):
            arr.place(arr.at(bar_base, -0.6), noise_swell(7.0, 0.028, 900, 3200, arr.rng))
    return arr, dict(wet=0.26, reverb_len=3.0, crackle_amount=0.12, target_rms_db=-17.8, fade=2.5)


def glasshouse_track() -> tuple[Arrangement, dict]:
    arr = Arrangement(72, 22, seed=505)
    chords = [
        [46, 53, 57, 60, 62, 65],  # Bbmaj9
        [43, 50, 53, 57, 58, 62],  # Gm9
        [39, 51, 55, 58, 60, 65],  # Ebmaj9
        [41, 48, 55, 57, 62, 65],  # F6/9
    ]
    bass_roots = [34, 31, 27, 29]
    phrase_a = [
        (0.0, 77, 2.0, 0.6), (2.0, 74, 1.0, 0.52), (3.0, 70, 1.0, 0.5),
        (4.0, 72, 1.5, 0.56), (5.5, 74, 0.5, 0.48), (6.0, 77, 2.0, 0.58),
        (8.0, 79, 1.5, 0.6), (9.5, 77, 0.5, 0.5), (10.0, 74, 1.25, 0.54), (11.25, 72, 0.75, 0.48),
        (12.0, 69, 1.0, 0.52), (13.0, 72, 1.0, 0.5), (14.0, 77, 2.0, 0.56),
    ]
    phrase_b = [
        (0.0, 82, 1.5, 0.58), (1.5, 79, 0.5, 0.5), (2.0, 77, 2.0, 0.56),
        (4.0, 79, 1.0, 0.52), (5.0, 77, 1.0, 0.5), (6.0, 74, 1.5, 0.52), (7.5, 72, 0.5, 0.46),
        (8.0, 74, 1.0, 0.54), (9.0, 77, 0.75, 0.52), (9.75, 79, 0.75, 0.54), (10.5, 81, 1.8, 0.56),
        (12.5, 79, 0.5, 0.5), (13.0, 77, 1.0, 0.52), (14.0, 74, 2.0, 0.54),
    ]
    phrase_end = [
        (0.0, 77, 1.5, 0.56), (1.5, 74, 0.5, 0.48), (2.0, 70, 2.0, 0.52),
        (4.0, 72, 1.0, 0.52), (5.0, 74, 1.0, 0.5), (6.0, 77, 2.0, 0.54),
        (8.0, 79, 1.0, 0.54), (9.0, 77, 1.0, 0.5), (10.0, 74, 2.0, 0.52),
        (12.0, 77, 1.0, 0.52), (13.0, 74, 1.0, 0.48), (14.0, 70, 2.6, 0.5),
    ]
    for cycle in range(5):
        bar_base = 1 + cycle * 4
        for i, chord in enumerate(chords):
            bar = bar_base + i
            arr.pad(arr.at(bar), chord, 4.0, amp=0.105, attack=1.6, release=2.8, brightness=1.95, shimmer=True)
            if cycle >= 1:
                arr.bass(arr.at(bar), bass_roots[i], 3.9, amp=0.16)
            # low left-hand octave + fifth, very sparse
            if cycle >= 1:
                arr.piano(bar, 0.0, chord[0], 2.2, 0.46, pan=-0.18, hold=2.6)
                if i % 2 == 0:
                    arr.piano(bar, 2.5, chord[2], 1.5, 0.38, pan=-0.1, hold=2.4)
            if cycle == 0:
                arr.place(arr.at(bar, 0.0), bell(hz(chord[3] + 24), 3.8, 0.032, 0.36 if i % 2 else -0.34))
                if i == 2:
                    arr.piano(bar, 1.5, 77, 2.0, 0.46, pan=0.14, hold=2.8)
                continue
            phrase = phrase_end if cycle == 4 else (phrase_a if cycle in (1, 2) else phrase_b)
            for beat, note, beats, vel in phrase:
                arr.piano(bar_base, beat, note, beats, vel, pan=0.14 + 0.09 * np.sin(beat * 0.8), hold=2.5)
            # glass pings and air
            if cycle >= 2:
                for beat, note in [(1.5 + i, chord[4] + 24), (6.5 + i * 0.5, chord[3] + 24)]:
                    arr.place(arr.at(bar_base, beat), bell(hz(min(note, 96)), 3.2, 0.022, 0.4 if i % 2 else -0.38))
        arr.place(arr.at(bar_base, -1.0), noise_swell(8.0, 0.03, 500, 2400, arr.rng))
        arr.place(arr.at(bar_base, 8.5), noise_swell(7.0, 0.022, 800, 3000, arr.rng))
    # final two bars
    arr.pad(arr.at(21), chords[0], 4.0, amp=0.085, attack=1.4, release=3.0, brightness=1.95, shimmer=True)
    arr.pad(arr.at(22), [46, 53, 58, 60, 62, 65], 4.6, amp=0.08, attack=1.3, release=3.6, brightness=1.95, shimmer=True)
    arr.bass(arr.at(21), 34, 3.8, amp=0.12)
    arr.bass(arr.at(22), 34, 4.4, amp=0.12)
    for bar, beat, note, beats, vel in [(21, 0.0, 79, 2.0, 0.5), (21, 2.0, 77, 2.0, 0.46), (21, 3.0, 74, 2.0, 0.42),
                                        (22, 0.0, 70, 2.5, 0.48), (22, 2.0, 74, 3.0, 0.44), (22, 3.0, 77, 3.0, 0.4)]:
        arr.piano(bar, beat, note, beats, vel, pan=0.1, hold=3.0)
    return arr, dict(wet=0.46, reverb_len=4.0, crackle_amount=0.16, target_rms_db=-19.0, fade=3.6)


def night_orchard() -> tuple[Arrangement, dict]:
    arr = Arrangement(82, 22, seed=606)
    chords = [
        [45, 52, 55, 59, 60, 64],  # Am9
        [41, 48, 52, 55, 57, 60],  # Fmaj9
        [36, 48, 52, 55, 59, 62],  # Cmaj9
        [43, 50, 53, 57, 60, 62],  # G7sus / G6/9
    ]
    comp_a = [(0.0, 1.15, 0.62), (1.5, 0.55, 0.44), (2.5, 1.1, 0.52)]
    comp_b = [(0.0, 0.9, 0.6), (1.0, 0.45, 0.42), (2.0, 0.7, 0.5), (3.0, 0.8, 0.48)]
    melody = [
        (0.0, 76, 1.5, 0.58), (1.5, 74, 0.5, 0.5), (2.0, 72, 1.0, 0.54), (3.0, 69, 1.0, 0.5),
        (4.0, 72, 0.75, 0.52), (4.75, 74, 0.75, 0.5), (5.5, 76, 1.5, 0.56), (7.0, 79, 1.0, 0.52),
        (8.0, 76, 1.0, 0.54), (9.0, 74, 0.5, 0.48), (9.5, 72, 1.0, 0.52), (10.5, 69, 0.5, 0.46), (11.0, 72, 1.5, 0.52),
        (12.5, 74, 0.75, 0.5), (13.25, 76, 0.75, 0.52), (14.0, 74, 1.0, 0.5), (15.0, 72, 0.95, 0.46),
    ]
    melody_b = [
        (0.0, 79, 1.0, 0.56), (1.0, 76, 0.5, 0.5), (1.5, 74, 0.5, 0.48), (2.0, 76, 1.5, 0.54), (3.5, 72, 0.5, 0.46),
        (4.0, 74, 0.75, 0.52), (4.75, 76, 0.75, 0.5), (5.5, 79, 1.5, 0.55), (7.0, 81, 1.0, 0.52),
        (8.0, 79, 0.75, 0.54), (8.75, 76, 0.75, 0.5), (9.5, 74, 1.0, 0.5), (10.5, 72, 0.5, 0.46), (11.0, 74, 1.5, 0.52),
        (12.5, 76, 0.75, 0.5), (13.25, 79, 0.75, 0.52), (14.0, 76, 1.0, 0.5), (15.0, 74, 0.95, 0.48),
    ]
    for cycle in range(5):
        bar_base = 1 + cycle * 4
        for i, chord in enumerate(chords):
            bar = bar_base + i
            arr.pad(arr.at(bar), chord, 4.0, amp=0.055, attack=1.1, release=2.0, brightness=2.25)
            # EP comping (chord upper structure)
            comp = comp_a if i % 2 == 0 else comp_b
            if cycle == 5:
                comp = comp[:1]
            for beat, dur_beats, vel in comp:
                notes = chord[1:] if len(chord[1:]) <= 5 else chord[1:6]
                if beat == 0.0:
                    notes = chord[1:]
                arr.ep(arr.at(bar, beat), notes, dur_beats * arr.spb + 0.7, vel, pan=-0.08, gain=0.9)
            # bass
            if cycle >= 1 or i >= 2:
                root = chord[0] - 12
                acc = 0.82 if cycle == 0 else 1.0
                arr.bass(arr.at(bar, 0.0), root, 1.7, amp=0.19 * acc)
                arr.bass(arr.at(bar, 2.5), chord[0] - 5 if i % 2 == 0 else root + 7, 0.9, amp=0.145 * acc)
                if i == 3:
                    arr.bass(arr.at(bar, 3.5), root + 12, 0.45, amp=0.1 * acc)
            # drums (brushed, light swing on shaker)
            if cycle >= 1:
                acc = 0.78 if cycle == 1 else (0.8 if cycle == 4 else 1.0)
                arr.place(arr.at(bar, 0.0), kick(0.225 * acc, arr.rng, soft=True))
                arr.place(arr.at(bar, 2.5), kick(0.15 * acc, arr.rng, soft=True))
                if i % 2 == 1:
                    arr.place(arr.at(bar, 1.75), kick(0.11 * acc, arr.rng, soft=True))
                for b in (1.0, 3.0):
                    arr.place(arr.at(bar, b), brush(0.105 * acc, arr.rng, decay=15, center=1900))
                arr.place(arr.at(bar, 3.75), brush(0.04 * acc, arr.rng, decay=24, center=2600))
                for e in range(8):
                    swing = 0.0 if e % 2 == 0 else 0.055
                    beat = e * 0.5 + swing
                    amp = (0.03 if e % 2 == 0 else 0.018) * acc
                    arr.place(arr.at(bar, beat), shaker(amp, arr.rng))
                if i % 2 == 1:
                    arr.place(arr.at(bar, 3.5), rim(0.055 * acc, arr.rng))
            # lead
            if cycle >= 2:
                phrase = melody if cycle in (2, 3) else melody_b
                if cycle == 4:
                    phrase = melody
                for beat, note, beats, vel in phrase:
                    dur = beats * arr.spb + 0.5
                    arr.ep(arr.at(bar_base, beat), [note], dur, vel, pan=0.2, gain=0.95)
                    if beat in (0.0, 4.0, 8.0, 12.0) and cycle == 2:
                        arr.place(arr.at(bar_base, beat), bell(hz(note + 12), 2.4, 0.022, -0.3))
            # small EP fill at end of cycle
            if i == 3 and cycle >= 1 and cycle < 4:
                arr.ep(arr.at(bar, 3.5), [chord[3] + 12, chord[5] + 12], 0.6, 0.42, pan=0.28, gain=0.8)
    # outro two bars: Am9 -> Am9/Fmaj7(no3)
    arr.pad(arr.at(21), chords[0], 4.0, amp=0.06, attack=1.2, release=2.8, brightness=2.25)
    arr.pad(arr.at(22), [41, 48, 52, 55, 57, 64], 4.6, amp=0.058, attack=1.2, release=3.2, brightness=2.25)
    arr.ep(arr.at(21, 0.0), chords[0][1:], 2.2, 0.56, gain=0.9)
    arr.ep(arr.at(22, 0.0), [48, 52, 55, 57, 64], 3.2, 0.52, gain=0.9)
    arr.bass(arr.at(21), 33, 3.7, amp=0.14)
    arr.bass(arr.at(22), 29, 4.3, amp=0.13)
    for beat, note, beats, vel in [(0.0, 76, 1.5, 0.52), (1.5, 72, 0.5, 0.46), (2.0, 69, 2.0, 0.5),
                                   (4.0, 72, 1.5, 0.48), (5.5, 71, 0.5, 0.44), (6.0, 69, 2.4, 0.48)]:
        arr.ep(arr.at(21, beat), [note], beats * arr.spb + 0.6, vel, pan=0.2, gain=0.95)
    return arr, dict(wet=0.24, reverb_len=2.8, reverb_decay=1.8, crackle_amount=0.75, crackle_seed=12,
                     target_rms_db=-17.4, fade=2.6)


def low_tide() -> tuple[Arrangement, dict]:
    arr = Arrangement(68, 20, seed=707)
    chords = [
        [38, 50, 53, 57, 60, 64],  # Dm9
        [34, 46, 53, 57, 60, 62],  # Bbmaj9
        [41, 48, 55, 57, 60, 64],  # Fmaj9
        [36, 48, 55, 57, 62, 64],  # C6/9
    ]
    bass_roots = [26, 34, 29, 36]
    phrase_a = [
        (0.0, 74, 2.0, 0.58), (2.0, 77, 1.0, 0.52), (3.0, 81, 1.0, 0.55),
        (4.0, 79, 1.5, 0.56), (5.5, 77, 0.5, 0.5), (6.0, 74, 2.0, 0.54),
        (8.0, 72, 1.0, 0.5), (9.0, 74, 1.0, 0.52), (10.0, 77, 1.5, 0.56), (11.5, 79, 0.5, 0.5),
        (12.0, 74, 1.0, 0.52), (13.0, 72, 1.0, 0.5), (14.0, 67, 2.0, 0.5),
    ]
    phrase_b = [
        (0.0, 81, 1.5, 0.58), (1.5, 79, 0.5, 0.5), (2.0, 77, 1.5, 0.55), (3.5, 74, 0.5, 0.48),
        (4.0, 77, 1.0, 0.54), (5.0, 74, 1.0, 0.5), (6.0, 72, 2.0, 0.54),
        (8.0, 74, 0.75, 0.52), (8.75, 77, 0.75, 0.5), (9.5, 79, 1.0, 0.54), (10.5, 81, 1.5, 0.56),
        (12.0, 79, 1.0, 0.54), (13.0, 77, 1.0, 0.5), (14.0, 74, 2.0, 0.52),
    ]
    phrase_end = [
        (0.0, 77, 1.5, 0.56), (1.5, 74, 0.5, 0.48), (2.0, 72, 2.0, 0.52),
        (4.0, 74, 1.0, 0.52), (5.0, 77, 1.0, 0.5), (6.0, 79, 2.0, 0.54),
        (8.0, 77, 1.0, 0.52), (9.0, 74, 1.0, 0.5), (10.0, 72, 2.0, 0.5),
        (12.0, 74, 1.0, 0.5), (13.0, 72, 1.0, 0.46), (14.0, 74, 3.2, 0.5),
    ]
    for cycle in range(4):
        bar_base = 1 + cycle * 4
        for i, chord in enumerate(chords):
            bar = bar_base + i
            arr.pad(arr.at(bar), chord, 4.0, amp=0.1, attack=1.7, release=2.8, brightness=2.0, shimmer=True)
            arr.bass(arr.at(bar), bass_roots[i], 3.9, amp=0.17 if cycle > 0 else 0.14)
            # left hand
            arr.piano(bar, 0.0, chord[0], 2.0, 0.46, pan=-0.18, hold=2.6)
            if cycle >= 1:
                arr.piano(bar, 2.0, chord[2], 1.5, 0.38, pan=-0.1, hold=2.4)
            if cycle == 0:
                if i in (0, 2):
                    arr.place(arr.at(bar, 1.5), bell(hz(chord[4] + 24), 3.4, 0.03, 0.35 if i == 0 else -0.35))
                    arr.piano(bar, 2.0, chord[5] + 12, 1.5, 0.44, pan=0.18, hold=2.8)
                continue
            phrase = phrase_a if cycle == 1 else (phrase_b if cycle == 2 else phrase_a)
            for beat, note, beats, vel in phrase:
                arr.piano(bar_base, beat, note, beats, vel, pan=0.14 + 0.08 * np.sin(beat), hold=2.5)
            # wave wash
            arr.place(arr.at(bar, -0.5), noise_swell(5.0, 0.028, 450, 1900, arr.rng))
        if cycle >= 1:
            arr.place(arr.at(bar_base, 2.0), bell(hz(86), 3.2, 0.022, -0.32))
    # closing: bars 17-20
    for cycle, bar_base in [(4, 17)]:
        for i, chord in enumerate(chords):
            bar = bar_base + i
            arr.pad(arr.at(bar), chord, 4.0, amp=0.095, attack=1.6, release=3.0, brightness=2.0, shimmer=True)
            arr.bass(arr.at(bar), bass_roots[i], 3.9, amp=0.145)
            arr.piano(bar, 0.0, chord[0], 2.0, 0.44, pan=-0.16, hold=2.8)
            arr.place(arr.at(bar, -0.5), noise_swell(5.0, 0.024, 450, 1900, arr.rng))
        for beat, note, beats, vel in phrase_end:
            arr.piano(17, beat, note, beats, vel, pan=0.13, hold=3.0)
        arr.place(arr.at(17, 2.0), bell(hz(86), 3.4, 0.024, -0.3))
        arr.place(arr.at(19, 2.0), bell(hz(81), 3.4, 0.02, 0.32))
    return arr, dict(wet=0.44, reverb_len=4.0, crackle_amount=0.35, target_rms_db=-19.0, fade=3.8)


# --------------------------------------------------------------------------
# rendering
# --------------------------------------------------------------------------
TRACKS = [
    dict(id="slow-light", title="Slow Light", artist="Elias Vane", album="Paper Moons", album_artist="Elias Vane",
         track=1, total=3, year=2026, genre="Ambient", cover="paper-moons", fn=slow_light),
    dict(id="paper-moons", title="Paper Moons", artist="Elias Vane", album="Paper Moons", album_artist="Elias Vane",
         track=2, total=3, year=2026, genre="Ambient", cover="paper-moons", fn=paper_moons),
    dict(id="north-window", title="North Window", artist="Elias Vane", album="Paper Moons", album_artist="Elias Vane",
         track=3, total=3, year=2026, genre="Ambient", cover="paper-moons", fn=north_window),
    dict(id="salt-and-static", title="Salt & Static", artist="Mira Sol", album="Glasshouse", album_artist="Mira Sol",
         track=1, total=2, year=2025, genre="Dream Pop", cover="glasshouse", fn=salt_and_static),
    dict(id="glasshouse", title="Glasshouse", artist="Mira Sol", album="Glasshouse", album_artist="Mira Sol",
         track=2, total=2, year=2025, genre="Dream Pop", cover="glasshouse", fn=glasshouse_track),
    dict(id="night-orchard", title="Night Orchard", artist="The Quiet Hours", album="Night Orchard", album_artist="The Quiet Hours",
         track=1, total=2, year=2024, genre="Lo-fi Jazz", cover="night-orchard", fn=night_orchard),
    dict(id="low-tide", title="Low Tide", artist="The Quiet Hours", album="Night Orchard", album_artist="The Quiet Hours",
         track=2, total=2, year=2024, genre="Lo-fi Jazz", cover="night-orchard", fn=low_tide),
]


def main() -> None:
    durations: dict[str, float] = {}
    with tempfile.TemporaryDirectory() as td:
        for spec in TRACKS:
            print(f"-> rendering {spec['title']} ...", flush=True)
            arr, options = spec["fn"]()
            mix = master(arr, **options)
            duration = len(mix) / SR
            durations[spec["id"]] = round(duration, 2)
            wav_path = Path(td) / f"{spec['id']}.wav"
            write_wav(wav_path, mix)
            cover = COVER_DIR / f"{spec['cover']}.png"
            out = OUT_DIR / f"{spec['id']}.flac"
            cmd = [
                "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                "-i", str(wav_path), "-i", str(cover),
                "-map", "0:a", "-map", "1:v",
                "-c:a", "flac", "-compression_level", "8",
                "-c:v", "png", "-disposition:v", "attached_pic",
                "-metadata", f"title={spec['title']}",
                "-metadata", f"artist={spec['artist']}",
                "-metadata", f"album={spec['album']}",
                "-metadata", f"album_artist={spec['album_artist']}",
                "-metadata", f"date={spec['year']}",
                "-metadata", f"track={spec['track']}/{spec['total']}",
                "-metadata", f"genre={spec['genre']}",
                "-metadata", "comment=Sona original sample recording",
                "-metadata:s:v", "title=Album cover",
                "-metadata:s:v", "comment=Cover (front)",
                str(out),
            ]
            subprocess.run(cmd, check=True)
            peak = float(np.max(np.abs(mix)))
            rms = float(np.sqrt(np.mean(mix ** 2)))
            size_mb = out.stat().st_size / (1024 * 1024)
            print(f"   {duration:.2f}s  rms {20*np.log10(rms+1e-9):.1f} dBFS  peak {20*np.log10(peak+1e-9):.1f} dBFS  {size_mb:.2f} MB")
    DURATIONS_FILE.write_text(json.dumps(durations, indent=2) + "\n", encoding="utf-8")
    print("durations ->", DURATIONS_FILE)


if __name__ == "__main__":
    main()
