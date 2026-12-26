"""Places: every town of 5,000 people or more, with its plate in both models.
Time scale: the ICS intervals and colours, as the Paleobiology Database serves them."""
import csv
import gzip
import json
import re
import unicodedata

import numpy as np
import pygplates

from common import HERE, MAX_MA, OUT, RAW, polygon_features, rotation_table, shuffle_bytes, write_gz, write_json


def partitioner(name):
    polys = sorted(polygon_features(name), key=lambda p: -p[1])
    feats = []
    for i, (_, _, geom) in enumerate(polys):
        f = pygplates.Feature()
        f.set_geometry(geom)
        f.set_reconstruction_plate_id(i)
        feats.append(f)
    part = pygplates.PlatePartitioner(feats, pygplates.RotationModel([]), sort_partitioning_plates=None)

    def find(lat, lon):
        pt = pygplates.PointOnSphere(lat, lon)
        hit = part.partition_point(pt)
        i = hit.get_feature().get_reconstruction_plate_id() if hit else -1
        if i >= 0 and polys[i][1] > 1:
            return polys[i][0], polys[i][1]
        best, dist = i, np.radians(1.5)
        for j, (_, begin, geom) in enumerate(polys):
            if begin > 1:
                d = pygplates.GeometryOnSphere.distance(pt, geom, dist, geometry2_is_solid=True)
                if d is not None and d < dist:
                    best, dist = j, d
        return (polys[best][0], polys[best][1]) if best >= 0 else (-1, 0)
    return find


OTHER_NAMES_FROM = 100_000  # people. Smaller towns are known by their main name only.


def fold(s):
    s = "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c)).lower()
    for a, b in (("ø", "o"), ("đ", "d"), ("ł", "l"), ("ß", "ss"), ("æ", "ae"), ("œ", "oe")):
        s = s.replace(a, b)
    return s


def other_names(main, listed):
    """Names in Latin letters that the main name does not already lead to. An accented spelling wins over a plain one."""
    keep = {}
    for a in listed.split(","):
        k = fold(a)
        if re.fullmatch(r"[a-z][a-z' .-]{2,28}", k) and not re.fullmatch("[A-Z]{3,4}", a) and not k.startswith(fold(main)):
            if k not in keep or a.isascii() < keep[k].isascii():
                keep[k] = a
    return list(keep.values())


def places():
    admin = {}
    for line in (RAW / "geonames/admin1.txt").read_text(encoding="utf-8").splitlines():
        f = line.split("\t")
        admin[f[0]] = f[1]
    country = {}
    for line in (RAW / "geonames/countryInfo.txt").read_text(encoding="utf-8").splitlines():
        if line and line[0] != "#":
            f = line.split("\t")
            country[f[0]] = f[4]
    rows = []
    for line in (RAW / "geonames/x/cities5000.txt").open(encoding="utf-8"):
        f = line.rstrip("\n").split("\t")
        if f[7] == "PPLX":  # a part of a town that is listed already
            continue
        rows.append((int(f[0]), f[1], admin.get(f"{f[8]}.{f[10]}", ""), country.get(f[8], f[8]),
                     round(float(f[4]), 3), round(float(f[5]), 3), int(f[14] or 0), f[3]))
    rows.sort(key=lambda r: -r[6])
    one, two = partitioner("paleomap"), partitioner("merdith")
    ids1 = json.loads(gzip.decompress((OUT / "plates.json").read_bytes()))["plates"]
    index1 = {p: i for i, p in enumerate(ids1)}
    p2 = [two(r[4], r[5]) for r in rows]
    ids2 = sorted({p for p, _ in p2 if p >= 0})
    index2 = {p: i for i, p in enumerate(ids2)}
    regions = {r: i for i, r in enumerate(dict.fromkeys(r[2] for r in rows))}
    countries = {c: i for i, c in enumerate(dict.fromkeys(r[3] for r in rows))}
    table = [[r[0], r[1], regions[r[2]], countries[r[3]], r[4], r[5], index1[one(r[4], r[5])[0]],
              index2.get(p2[k][0], -1)] for k, r in enumerate(rows)]
    # the rows run from the largest town down, so the lists of other names line up with the first of them
    also = [other_names(r[1], r[7]) for r in rows if r[6] >= OTHER_NAMES_FROM]
    write_json(OUT / "places.json.bin", {"countries": list(countries), "regions": list(regions), "rows": table, "also": also})
    rot = (rotation_table("merdith", ids2) * 32767).round().astype(np.int32)
    model = pygplates.RotationModel(str(RAW / "merdith/x/Rotations/1000_0_rotfile_Merdith_etal.rot"))
    reach = []
    for p in ids2:
        t = MAX_MA
        while t > 0 and model.get_rotation(float(t), p, use_identity_for_missing_plate_ids=False) is None:
            t -= 1
        reach.append(t)
    write_gz(OUT / "rotations2.bin", shuffle_bytes(np.diff(rot, axis=1, prepend=0).astype(np.int16).transpose(2, 0, 1)))
    write_json(OUT / "plates2.json", {"plates": ids2, "reach": reach})
    print(f"places: {len(rows):,}")


def timescale():
    with gzip.open(RAW / "intervals.tsv.gz", "rt") as f:
        rows = list(csv.DictReader(f, delimiter="\t"))
    out = [{"name": r["interval_name"], "type": r["type"], "from": float(r["b_age"]), "to": float(r["t_age"]), "color": r["color"]}
           for r in rows if r["type"] in ("period", "epoch", "age") and float(r["t_age"]) < MAX_MA]
    path = HERE.parent / "src/data/timescale.json"
    path.write_text("[\n" + ",\n".join(json.dumps(r) for r in out) + "\n]\n")
    print(f"time scale: {len(out)} intervals")


if __name__ == "__main__":
    places()
    timescale()
