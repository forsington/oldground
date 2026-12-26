"""The ground through time: one picture of the whole Earth's elevation for each of 109 moments.

Input: PALEOMAP PaleoDEMs at six arc minutes (Scotese and Wright, 2018).
Output: relief/<age>.avif, 2048 by 1024, north up, longitude -180 at the left edge.
A pixel is 128 + 127 * sign(m) * sqrt(|m| / 6000): fine steps near the shore, coarse ones far from it.
"""
import re
from concurrent.futures import ProcessPoolExecutor

import netCDF4
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

from common import MAX_MA, OUT, RAW, latlon, rotate, WORK

W, H = 2048, 1024


def age_of(path):
    return float(re.search(r"_(\d+(?:\.\d+)?)Ma", path.name).group(1))


def load(path):
    with netCDF4.Dataset(path) as nc:
        z = np.asarray(nc["z"][:], dtype=np.float32)
        if nc["latitude"][0] < nc["latitude"][-1]:
            z = z[::-1]
        assert z.shape == (1801, 3601) and nc["longitude"][0] == -180, path
    # The maps come in steps of 40 metres, so 0 only means close to sea level. In the one-degree map of today
    # 81% of those cells are sea by Natural Earth's coast, so they count as shallow sea at every age.
    return np.where(z == 0, -10, z)


def picture(path):
    z = load(path)
    soft = gaussian_filter(z[:, :-1], 3600 / W * 0.45, mode=("nearest", "wrap"))
    soft = np.concatenate([soft, soft[:, :1]], 1)
    row, col = (np.arange(H) + 0.5) * 1800 / H, (np.arange(W) + 0.5) * 3600 / W
    m = map_coordinates(soft, np.meshgrid(row, col, indexing="ij"), order=1)
    e = (128 + 127 * np.sign(m) * np.sqrt(np.clip(np.abs(m) / 6000, 0, 1))).round().astype(np.uint8)
    out = OUT / f"relief/{age_of(path):g}.avif"
    Image.fromarray(e).save(out, "AVIF", quality=84, speed=3, range="full", subsampling="4:0:0")
    back = np.asarray(Image.open(out).convert("L"))
    return age_of(path), out.stat().st_size, float(((back >= 128) != (e >= 128)).mean())


def check(path, lat, lon, plate, want):
    """Known ground at a known time: is it land or sea?"""
    import json, gzip
    raw = (OUT / "plates.json").read_bytes()
    info = json.loads(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw)
    rot = np.load(WORK / "rotations.npy")
    a, o = np.radians(lat), np.radians(lon)
    v = rotate(rot[info["plates"].index(plate), int(age_of(path))][None],
               np.array([[np.cos(a) * np.cos(o), np.cos(a) * np.sin(o), np.sin(a)]]))
    la, lo = latlon(v)
    m = float(load(path)[int(round((90 - la[0]) * 10)), int(round((lo[0] + 180) * 10))])
    print(f"  {lat} {lon} at {age_of(path):g} Ma: {m:.0f} m, expected {want}")
    assert (m > 0) == (want == "land")


def main():
    (OUT / "relief").mkdir(exist_ok=True)
    paths = sorted((p for p in (RAW / "paleodem6/x").glob("S*/*.nc") if age_of(p) <= MAX_MA), key=age_of)
    with ProcessPoolExecutor(3) as pool:
        made = list(pool.map(picture, paths))
    print(f"{len(made)} maps, {sum(m[1] for m in made):,} bytes; shore cells changed by the encoding: "
          f"mean {100 * np.mean([m[2] for m in made]):.2f}%, worst {100 * max(m[2] for m in made):.2f}%")
    at = {age_of(p): p for p in paths}
    check(at[90.0], 38.8, -99.3, 101, "sea")  # Kansas under the Western Interior Seaway
    check(at[0.0], 38.8, -99.3, 101, "land")
    check(at[90.0], 45.0, -75.0, 101, "land")


if __name__ == "__main__":
    main()
