"""Read the Saalian ice out of the ice age film, at every AERIUS NL level-1 hexagon centre.

Run with the film project's own Python and switches (its v10h release), on the release's pinned tree:

    ICE_LOOK=15 ICE_CAM=2 ICE_CODA=1 ICE_WORKS=1 ICE_BREAK=2 ICE_V9=3 ICE_V10=6 ICE_CREDITS=2 \
        ~/gitRepos/snowman-movie/.venv/bin/python tools/ice/export_film.py \
        ~/gitRepos/snowman-movie/worktrees/kit-v10h/films/proto_ice_age tools/ice/cache/film_ice.npz

It only reads the film. The probe is the film's own (world.probe): e is km behind the ice edge (> 0 is ice), dep is
water depth (> 0 is water). Arrays are on the receptor grid: row dy, column dx, as in AERIUS receptor ids.
- final:  e while the ice stands at its limit
- arrive: film second the ice first covers the point (nan: never)
- depart: film second the ice last leaves the point in the retreat (nan: never)
- lake:   water depth when the meltwater lakes are full (between their filling and their draining); the sea, which
          by then comes into the grid's north-west, counts as dry (its depth negated)
- wet:    film second the point is under a lake with the ice gone (nan: never by the time the lakes are full)
"""
import hashlib
import os
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from pyproj import Transformer

FILM_DIR = Path(sys.argv[1]).resolve()
OUT = Path(sys.argv[2]).resolve()
SWITCHES = {"ICE_LOOK": "15", "ICE_CAM": "2", "ICE_CODA": "1", "ICE_WORKS": "1", "ICE_BREAK": "2", "ICE_V9": "3",
            "ICE_V10": "6", "ICE_CREDITS": "2"}
for k, v in SWITCHES.items():
    assert os.environ.get(k) == v, f"run with {k}={v} (the film's v10h release)"

sys.path.insert(0, str(FILM_DIR))
import cupy as cp  # noqa: E402

cp.get_default_memory_pool().set_limit(size=1300 * 2**20)
import film  # noqa: E402

assert film.NF_ALL == 17166, "not the v10h film"

# AERIUS NL receptor grid (ReceptorGridSettings.NL): level 1 is 1 ha, flat-top, origin at the bounding box minimum
MIN_X, MIN_Y, MAX_X, MAX_Y = 3604.0, 296800.0, 287959.0, 629300.0
HEX_HOR = 1529
R1 = np.sqrt(10000.0 / (3.0 * np.sqrt(3.0) / 2.0))
HALF_H = R1 * np.sqrt(3.0) / 2.0
STEP = 0.25
CHUNK = 2_000_000
# m a lake's surface stands above the sea at least (lakes stand 15 m or more above it, the sea's pockets at most 4 below)
ABOVE_SEA = 5.0


def lattice():
    rows = int(np.floor((MAX_Y - MIN_Y) / HALF_H)) + 1
    dy, dx = np.mgrid[0:rows, 0:HEX_HOR]
    x = MIN_X + dx * 3.0 * R1 + (dy % 2) * 1.5 * R1
    y = MIN_Y + dy * HALF_H
    return x, y


def probe(world, lon, lat, s, keys):
    out = [cp.empty(lon.size, cp.float32) for _ in keys]
    for a in range(0, lon.size, CHUNK):
        p = world.probe(lon[a:a + CHUNK], lat[a:a + CHUNK], s, gpu=True)
        for o, k in zip(out, keys):
            o[a:a + CHUNK] = p[k]
    return out


def file_hashes():
    names = ["film.py", "lib/engine.py", "lib/icelook_f.py", "data/ridge10d.npz", "data/push.npz", "data/full.npz",
             "data/lake10f.npz"]
    return {n: hashlib.sha1((FILM_DIR / n).read_bytes()).hexdigest()[:12] for n in names}


def main():
    t0 = time.time()
    F = film.Film(640, 360, 1, False)
    W = F.world
    x, y = lattice()
    lon, lat = Transformer.from_crs("EPSG:28992", "EPSG:4326", always_xy=True).transform(x.ravel(), y.ravel())
    LON, LAT = cp.asarray(lon, cp.float32), cp.asarray(lat, cp.float32)
    shape = x.shape
    print(f"{shape[0]} x {shape[1]} hexagons, {time.time() - t0:.0f} s", flush=True)

    t_stand = 0.5 * (film.T_STOP + film.T_BREAK)
    final, = probe(W, LON, LAT, film.state(t_stand)[0], ["e"])
    near = cp.nonzero(final > -1.0)[0]
    lo, la = LON[near], LAT[near]
    print(f"{int(near.size)} near the ice at its limit, {time.time() - t0:.0f} s", flush=True)

    arrive = cp.full(near.size, cp.nan, cp.float32)
    t = 95.0
    e0, = probe(W, lo, la, film.state(t)[0], ["e"])
    assert int((e0 > 0).sum()) == 0, "ice already in the grid at 95 s"
    while t < film.T_STOP + 1.0:
        e1, = probe(W, lo, la, film.state(t + STEP)[0], ["e"])
        hit = cp.isnan(arrive) & (e1 > 0) & (e0 <= 0)
        arrive[hit] = (t + STEP * (-e0 / (e1 - e0)))[hit]
        e0, t = e1, t + STEP
    print(f"advance read, {time.time() - t0:.0f} s", flush=True)

    # the lakes are full from the end of their filling to the start of their draining (film.T_WEST)
    t_full = 0.5 * (film.T_WEST[2] + film.T_WEST[3])
    depart = cp.full(near.size, cp.nan, cp.float32)
    flood = cp.full(near.size, cp.nan, cp.float32)
    t = film.T_BREAK - 1.0
    e0, w0 = probe(W, lo, la, film.state(t)[0], ["e", "dep"])
    flood[w0 > 0] = t
    clear = None
    while t < t_full:
        e1, w1 = probe(W, lo, la, film.state(t + STEP)[0], ["e", "dep"])
        gone = (e0 > 0) & (e1 <= 0)
        depart[gone] = (t + STEP * (e0 / (e0 - e1)))[gone]
        rise = cp.isnan(flood) & (w0 <= 0) & (w1 > 0)
        flood[rise] = (t + STEP * (-w0 / (w1 - w0)))[rise]
        e0, w0, t = e1, w1, t + STEP
        if clear is None and int((e1 > 0).sum()) == 0:
            clear = t
    assert clear is not None, f"the ice has not left the grid by {t_full:.2f} s"
    print(f"retreat read, grid clear at {clear:.2f} s, lakes full at {t_full:.2f} s, {time.time() - t0:.0f} s",
          flush=True)

    h, lake = probe(W, lo, la, film.state(t_full)[0], ["h", "dep"])
    sea = (lake > 0) & (h + lake < film.sea_at(t_full) + ABOVE_SEA)
    lake = cp.where(sea, -lake, lake)
    print(f"lakes {int((lake > 0).sum())} ha, sea left out {int(sea.sum())} ha", flush=True)
    # under a lake once both the water has come and the ice has gone; only where the full lake stands
    wet = cp.where(lake > 0, cp.fmax(flood, depart), cp.nan)

    def full(a):
        o = np.full(x.size, np.nan, np.float32)
        o[cp.asnumpy(near)] = cp.asnumpy(a)
        return o.reshape(shape)

    head = subprocess.run(["git", "-C", str(FILM_DIR), "rev-parse", "--short", "HEAD"], capture_output=True,
                          text=True).stdout.strip()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        OUT, final=cp.asnumpy(final).reshape(shape), arrive=full(arrive), depart=full(depart), lake=full(lake),
        wet=full(wet), t_stop=film.T_STOP, t_break=film.T_BREAK, t_clear=clear, t_full=t_full,
        sea_full=film.sea_at(t_full),
        t_west=np.array(film.T_WEST), film_head=head, switches=" ".join(f"{k}={v}" for k, v in SWITCHES.items()),
        hashes=" ".join(f"{k}:{v}" for k, v in file_hashes().items()))
    print(f"wrote {OUT}, {time.time() - t0:.0f} s", flush=True)


if __name__ == "__main__":
    main()
