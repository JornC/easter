"""Turn the film export into the fields the easter egg ships: easter/assets/ice/fields.bin (gzip).

    ~/gitRepos/snowman-movie/.venv/bin/python tools/ice/build_fields.py tools/ice/cache/film_ice.npz \
        easter/assets/ice/fields.bin ~/gitRepos/snowman-movie/films/proto_ice_age/music_events.json \
        easter/assets/ice/hebrides.mp3

Samples sit on the AERIUS level-3 grid (430 m apart) in its row/column layout; the module interpolates them back to
level 1. Every value is int16, each row delta coded, then the whole file gzipped. Layout (little endian):
  "ICE3", u16 level, u16 rows, u16 cols, f32 t_stop, f32 t_break, f32 t_clear, f32 t_full, u32 json length, json,
  then five planes of rows x cols int16:
  final  km behind the ice edge at the stand x 100 (> 0: ice)
  arrive (film s - 100) x 100, where the ice comes; extended outward elsewhere so interpolation is smooth at the edge
  depart (film s - 250) x 100, the same
  lake   water depth in m x 10 when the meltwater lakes are full, inside the glacial basins; -500 elsewhere
  wet    (film s - 250) x 100, when the point goes under a lake with the ice gone; extended outward like arrive
The json holds the notes the run flows with: the accents, the pulse and the swells of the clip as heard by ear
(tools/ice/marks.json), each moved to its attack in the recording, found as the film's tools find attacks (snowman-movie
tools/sync.py and tools/lasts.py); the loudness every 10 ms (0 to 255); and the film's measured swell peaks in the clip,
where light sweeps over the ice.
"""
import gzip
import json
import struct
import sys

import subprocess

import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter1d, label
from scipy.signal import butter, find_peaks, sosfiltfilt

LEVEL = 3
SRC, OUT, EVENTS, CLIP = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
MARKS = "tools/ice/marks.json"
CLIP_START, CLIP_END = 384.0, 530.0
SR = 48000


def sound(path):
    """Attacks, as the steepest rise over 30 ms in three bands (snowman-movie tools/sync.py, with a lower threshold so
    soft entries count too), and the loudness every ms (tools/lasts.py)."""
    y = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                                     capture_output=True, check=True).stdout, np.float32)
    c = 0
    for lo, hi, ms in ((40, 200, 14), (200, 1500, 8), (1500, 9000, 5)):
        b = sosfiltfilt(butter(3, [lo, hi], btype="band", fs=SR, output="sos"), y)
        n = SR * ms // 1000
        e = 10 * np.log10(np.convolve(b ** 2, np.ones(n) / n, "same")[::48] + 1e-9)
        r = np.zeros(len(e))
        r[15:-15] = e[30:] - e[:-30]
        c = c + np.maximum(r, 0)
    k, q = find_peaks(c, height=6, distance=60)
    loud = 0
    for lo, hi, g, ms in ((60, 250, 0.35, 40), (250, 800, 0.8, 28), (800, 2500, 1.1, 22), (2500, 8000, 1.0, 18)):
        b = sosfiltfilt(butter(3, [lo, hi], btype="band", fs=SR, output="sos"), y)
        w = np.hanning(SR * ms // 1000)
        loud = loud + (g * np.sqrt(np.convolve(b ** 2, w / w.sum(), "same")[::48] + 1e-12)) ** 0.6
    return k / 1000, q["peak_heights"], gaussian_filter1d(loud, 6)


def jump(loud, t):
    """How much louder it gets on an attack: the top of the next 150 ms over the bottom of the 250 ms before."""
    i = int(round(1000 * t))
    return loud[i:i + 150].max() - loud[max(i - 250, 0):max(i - 20, 1)].min()


def rise(loud, t):
    """How much louder it gets right on an attack: the top of the next 70 ms over the bottom of the 40 ms before."""
    i = int(round(1000 * t))
    return loud[i:i + 70].max() - loud[max(i - 40, 0):max(i, 1)].min()


def steps(marks, attacks, sharp, loud):
    """The marks heard by ear (tools/ice/marks.json, about 0.2 s precise), each moved to the attack in the recording it
    belongs to: the one that rises most, sharp and loud, within 0.3 s of an accent, 0.15 s of a pulse note or 0.2 s of
    the start of a swell. Per step: time, tier (0 accent, 1 pulse, 2 swell), when a swell is loudest (else the time itself) and,
    for accents, a weight from how much louder it gets against the other accents within 10 s."""
    def snap(m, w):
        near = np.flatnonzero((attacks > m - w) & (attacks < m + w))
        return float(attacks[max(near, key=lambda i: rise(loud, attacks[i]) * sharp[i])]) if len(near) else m

    def top(t0, full):
        i0, i1 = int(1000 * (t0 + 0.1)), int(1000 * (full + 0.3))
        return (i0 + int(loud[i0:i1].argmax())) / 1000

    out = [[snap(m, 0.3), 0, 0.0, 1.0] for m in marks["A"]] + [[snap(m, 0.15), 1, 0.0, 1.0] for m in marks["B"]]
    out += [[snap(m, 0.2), 2, full, 1.0] for m, full in marks["S"]]
    out.sort()
    keep = []
    for x in out:
        if keep and x[0] - keep[-1][0] < 0.09:
            if x[1] < keep[-1][1]:
                keep[-1] = x
            continue
        keep.append(x)
    acc = [x[0] for x in keep if x[1] == 0]
    for x in keep:
        x[2] = top(x[0], x[2]) if x[1] == 2 else x[0]
        if x[1] == 0:
            near = [jump(loud, y) for y in acc if abs(y - x[0]) < 10]
            x[3] = 0.7 + 0.6 * float(np.mean([j < jump(loud, x[0]) for j in near]))
    return [[round(x[0], 3), x[1], round(x[2], 3), round(x[3], 2)] for x in keep]


def fill_out(a):
    """Give every nan the value of the nearest finite cell (row/column distance), so edges interpolate smoothly."""
    bad = ~np.isfinite(a)
    idx = distance_transform_edt(bad, return_distances=False, return_indices=True)
    return a[tuple(idx)]


def delta_rows(p):
    p = p.astype(np.int16)
    d = p.copy()
    d[:, 1:] = (p[:, 1:].astype(np.int32) - p[:, :-1].astype(np.int32)).astype(np.int16)
    return d


def main():
    z = np.load(SRC)
    final, arr, dep, lake, wet = z["final"], z["arrive"], z["depart"], z["lake"], z["wet"]
    ice = final > 0
    water, _ = label((lake > 0) & ice)
    basins = np.isin(water, np.unique(water[water > 0]))
    # widen the basins a little so the shore interpolates from real negative depths, not from the -500 filler
    basins = distance_transform_edt(~basins) <= 8

    m = 2 ** (LEVEL - 1)
    rows1, cols1 = final.shape
    rows = (rows1 - 1) // m + 1
    cols = (cols1 - 1) // m + 1
    r3, c3 = np.mgrid[0:rows, 0:cols]
    r1, c1 = m * r3, m * c3 + (m // 2) * (r3 & 1)
    ok = (r1 < rows1) & (c1 < cols1)

    def sample(a, fill):
        out = np.full((rows, cols), fill, np.float32)
        out[ok] = a[r1[ok], c1[ok]]
        return out

    fin = np.clip(sample(final, -20.0), -20.0, 300.0)
    a = fill_out(sample(np.where(ice, arr, np.nan), np.nan))
    d = fill_out(sample(np.where(ice, dep, np.nan), np.nan))
    lk = sample(np.where(basins, lake, -50.0), -50.0)
    lk = np.where(np.isfinite(lk), np.clip(lk, -50.0, 150.0), -50.0)
    w = fill_out(sample(np.where(ice, wet, np.nan), np.nan))

    planes = [np.round(fin * 100), np.round((a - 100.0) * 100), np.round((d - 250.0) * 100), np.round(lk * 10),
              np.round((w - 250.0) * 100)]
    for p in planes:
        assert p.min() >= -32768 and p.max() <= 32767, (p.min(), p.max())

    attacks, sharp, loud = sound(CLIP)
    found = steps(json.load(open(MARKS)), attacks, sharp, loud)
    env = loud[::10]
    env = [int(v) for v in np.round(255 * env / env.max())]
    events = json.load(open(EVENTS))
    peaks = [round(p[0] - CLIP_START, 3) for p in events["swell_peaks"] if CLIP_START <= p[0] < CLIP_END]
    meta = json.dumps({"steps": found, "loud": env, "peaks": sorted(set(peaks))}, separators=(",", ":")).encode()

    head = b"ICE3" + struct.pack("<HHHffffI", LEVEL, rows, cols, float(z["t_stop"]), float(z["t_break"]),
                                 float(z["t_clear"]), float(z["t_full"]), len(meta)) + meta
    body = b"".join(delta_rows(p).tobytes() for p in planes)
    data = gzip.compress(head + body, compresslevel=9, mtime=0)
    open(OUT, "wb").write(data)
    print(f"{rows} x {cols} level-{LEVEL} samples, {len(found)} steps, {len(head + body) / 1e6:.2f} MB raw, "
          f"{len(data) / 1e6:.2f} MB gzip")


if __name__ == "__main__":
    main()
