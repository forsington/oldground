"""Finds: number the taxon tree depth first, place every occurrence on its plate, pack it all.

Input: the four Paleobiology Database tables. Output: chunks of finds for the globe, chunks of
details for the card, the taxon names, the references and a manifest with the histogram.
"""
import csv
import gzip
import re
import sys
from collections import Counter, defaultdict

import numpy as np
import pygplates

from common import MAX_MA, OUT, RAW, WORK, polygon_features, shuffle_bytes, write_gz, write_json

CHUNKS = 10
NOT_FISH = ["Conodonta", "Conodontomorpha", "Tunicata", "Cephalochordata", "Vetulicolida", "Banffozoa", "Pikaidae"]
# Rock laid down on land, in rivers or in lakes. Every other recorded setting counts as sea or shore, deltas included.
ON_LAND = re.compile(r"terrestrial|fluvial|lacustrine|lake|floodplain|channel|levee|crevasse|pond|mire|cave|fissure|"
                     r"sinkhole|karst|tar$|spring|eolian|dune|loess|glacial|alluvial")
csv.field_size_limit(10**9)

# (id, name, taxa it is made of). Later rows win, so a group can be cut out of a wider one.
# Taxa in NOT_FISH stay in "Everything else": chordates, but nothing that anyone calls a fish.
GROUPS = [
    ("other", "Everything else", []),
    ("micro", "Plankton and microfossils", ["Chromista", "Chromalveolata", "Protozoa", "Radiolaria", "Bacillariophyceae",
                                             "Foraminifera", "Dinoflagellata", "Acritarcha", "Radiozoa"]),
    ("plants", "Plants", ["Plantae"]),
    ("corals", "Corals and sponges", ["Cnidaria", "Porifera"]),
    ("brachiopods", "Brachiopods and bryozoans", ["Brachiopoda", "Bryozoa"]),
    ("molluscs", "Molluscs", ["Mollusca"]),
    ("arthropods", "Trilobites, insects, crustaceans", ["Arthropoda"]),
    ("fishes", "Fishes", ["Chordata"]),
    ("reptiles", "Amphibians, reptiles, birds", ["Tetrapoda"]),
    ("mammals", "Mammals", ["Mammalia"]),
]


def rows(name):
    with gzip.open(RAW / f"pbdb/{name}.tsv.gz", "rt", encoding="utf-8", newline="") as f:
        yield from csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE)


def zigzag(a):
    a = np.asarray(a, np.int64)
    return ((a << 1) ^ (a >> 63)).astype(np.uint32)


def steps(a):
    return zigzag(np.diff(np.asarray(a, np.int64), prepend=0))


def three_bytes(a):
    return np.asarray(a, "<u4").view(np.uint8).reshape(-1, 4)[:, :3].T.tobytes()


class Tree:
    """The accepted taxa that hold finds, numbered depth first: a clade is one run of numbers."""

    def __init__(self):
        self.name, self.rank, self.parent, self.common = {}, {}, {}, {}
        self.accepted, self.synonym_rows = {}, []
        for r in rows("taxa"):
            orig, acc = int(r["orig_no"]), int(r["accepted_no"] or 0)
            if "V" in r["flags"]:
                if r["taxon_rank"] not in ("species", "subspecies"):
                    self.synonym_rows.append((r["taxon_name"], orig))
                continue
            self.accepted[orig] = acc
            if orig == acc:
                self.name[orig], self.rank[orig] = r["taxon_name"], r["taxon_rank"]
                self.parent[orig] = int(r["parent_no"] or 0)
                if r["common_name"]:
                    self.common[orig] = r["common_name"].strip()
            elif r["taxon_rank"] not in ("species", "subspecies"):
                self.synonym_rows.append((r["taxon_name"], orig))

    def resolve(self, o):
        for _ in range(20):
            a = self.accepted.get(o, 0)
            if a == o or a == 0:
                return a
            o = a
        return 0

    def number(self, counts):
        own = Counter(counts)
        below, kids, roots = Counter(), defaultdict(list), []
        for node in list(own):
            chain, seen = node, set()
            while chain in self.name and chain not in seen:
                seen.add(chain)
                first = chain not in below
                below[chain] += own[node]
                up = self.resolve(self.parent.get(chain, 0))
                if up == chain or up in seen:
                    up = 0
                if first:
                    (kids[up] if up in self.name else roots).append(chain)
                chain = up
        order, last, stack = [], {}, [(r, False) for r in sorted(roots, key=lambda n: -below[n])[::-1]]
        while stack:
            node, done = stack.pop()
            if done:
                last[node] = len(order) - 1
                continue
            order.append(node)
            stack.append((node, True))
            stack.extend((k, False) for k in sorted(kids[node], key=lambda n: self.name[n], reverse=True))
        self.id = {n: i for i, n in enumerate(order)}
        self.order, self.last, self.below, self.own = order, last, below, own


def assign_plates(lat, lon, oldest):
    """The plate under each site. Where the model's ground is younger than the find, or has no past
    at all, take the nearest ground that is old enough (within 5 degrees)."""
    polys = polygon_features("paleomap")
    ids = sorted({p[0] for p in polys})
    index = {p: i for i, p in enumerate(ids)}
    model = pygplates.RotationModel([])
    order = sorted(range(len(polys)), key=lambda i: -polys[i][1])
    feats = []
    for i in order:
        f = pygplates.Feature()
        f.set_geometry(polys[i][2])
        f.set_reconstruction_plate_id(i)  # carries the polygon's number, not a plate
        feats.append(f)
    part = pygplates.PlatePartitioner(feats, model, sort_partitioning_plates=None)
    plate = np.zeros(len(lat), np.uint8)
    moved = lost = 0
    for k in range(len(lat)):
        pt = pygplates.PointOnSphere(float(np.clip(lat[k], -90, 90)), float(lon[k]))
        hit = part.partition_point(pt)
        i = hit.get_feature().get_reconstruction_plate_id() if hit else -1
        need = oldest[k]
        if i < 0 or polys[i][1] < need:
            best, dist = -1, np.radians(5)
            for j, (_, begin, geom) in enumerate(polys):
                if begin >= max(need, 1):
                    d = pygplates.GeometryOnSphere.distance(pt, geom, dist, geometry2_is_solid=True)
                    if d is not None and d < dist:
                        best, dist = j, d
            if best >= 0:
                i, moved = best, moved + 1
            else:
                lost += 1
        plate[k] = index[polys[i][0]] if i >= 0 else 0
    print(f"plates: {moved:,} of {len(lat):,} sites took neighbouring older ground, {lost:,} kept young ground")
    return plate, moved, lost


def main():
    WORK.mkdir(exist_ok=True)
    tree = Tree()

    # Collections
    formations, regions, countries, envs, ages = (defaultdict(lambda d=None: 0) for _ in range(5))
    def intern(table, key):
        if key not in table:
            table[key] = len(table)
        return table[key]
    for t in (formations, regions, countries, envs):
        intern(t, "")
    coll, too_old = {}, set()
    for r in rows("colls"):
        try:
            lat, lon, old, young = float(r["lat"]), float(r["lng"]), float(r["max_ma"]), float(r["min_ma"])
        except ValueError:
            continue
        if young >= MAX_MA:
            too_old.add(int(r["collection_no"]))
            continue
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue
        rock = r["formation"] or r["geological_group"]
        rock = rock.strip() + (" Group" if not r["formation"] and rock and "Group" not in rock else "")
        coll[int(r["collection_no"])] = (
            round(lat * 1e4), round(lon * 1e4),
            intern(ages, (old, young, r["early_interval"], r["late_interval"])),
            intern(countries, r["cc"]), intern(regions, r["state"].strip()), intern(formations, rock),
            intern(envs, r["environment"].strip()))
    print(f"collections with a place and an age: {len(coll):,}")

    # Occurrences
    total = Counter()
    occ_no, occ_coll, occ_ref, occ_taxon, loose = [], [], [], [], {}
    seen = set()
    for r in rows("occs"):
        total["rows"] += 1
        no, c = int(r["occurrence_no"]), int(r["collection_no"])
        if no in seen:
            total["repeated"] += 1
            continue
        if c not in coll:
            total["older than 540 Ma" if c in too_old else "no place or age"] += 1
            continue
        a = tree.resolve(int(r["accepted_no"] or 0))
        if a == 0:
            # The database has not entered this name yet. Keep the find under the name as written.
            label = re.sub(r"\s+", " ", re.sub(r'\b(n\.|cf\.|aff\.|\?|informal|ex gr\.|sensu lato)|["?]', " ",
                                               r["identified_name"])).strip() or "Unnamed"
            a = loose.setdefault(label, -len(loose) - 1)
            total["name not entered"] += 1
        seen.add(no)
        occ_no.append(no), occ_coll.append(c), occ_ref.append(int(r["reference_no"] or 0)), occ_taxon.append(a)
    del seen
    for label, a in loose.items():
        tree.name[a], tree.rank[a], tree.accepted[a], tree.parent[a] = label, "name as written", a, 0
    tree.number(Counter(occ_taxon))
    print(dict(total), f"kept {len(occ_no):,} finds, {len(tree.order):,} taxa")

    occ_no, occ_coll, occ_ref = (np.array(x, np.int64) for x in (occ_no, occ_coll, occ_ref))
    taxon = np.array([tree.id[t] for t in occ_taxon], np.int64)
    info = np.array([coll[c] for c in occ_coll], np.int64)
    age_list = list(ages)
    age_min = np.array([a[1] for a in age_list])[info[:, 2]]
    age_max = np.array([a[0] for a in age_list])[info[:, 2]]

    # Sites
    key = (info[:, 0] + 900000) * 4000000 + info[:, 1] + 1800000
    sites, site_of = np.unique(key, return_inverse=True)
    s_lat, s_lon = sites // 4000000 - 900000, sites % 4000000 - 1800000
    oldest = np.zeros(len(sites))
    np.maximum.at(oldest, site_of, age_min)
    plate, moved, lost = assign_plates(s_lat / 1e4, s_lon / 1e4, oldest)
    print(f"sites: {len(sites):,}")

    # Every chunk is an even sample of the sites, so the first one already looks like the whole
    chunk = (np.arange(len(sites)) * 2654435761 % 2**32 >> 8) % CHUNKS
    order = np.lexsort((occ_no, occ_coll, age_max[:], site_of, chunk[site_of]))
    manifest_chunks = []
    for k in range(CHUNKS):
        o = order[chunk[site_of[order]] == k]
        c_start = np.flatnonzero(np.diff(occ_coll[o], prepend=-1))
        c_occ = o[c_start]
        n_find = np.diff(np.append(c_start, len(o)))
        s_start = np.flatnonzero(np.diff(site_of[c_occ], prepend=-1))
        s = site_of[c_occ][s_start]
        n_coll = np.diff(np.append(s_start, len(c_occ)))
        assert n_find.max() < 65536 and n_coll.max() < 65536
        manifest_chunks.append({"sites": len(s), "collections": len(c_occ), "finds": len(o)})
        write_gz(OUT / f"finds-{k}.bin", b"".join([
            shuffle_bytes(steps(s_lat[s])), shuffle_bytes(steps(s_lon[s])), plate[s].tobytes(),
            shuffle_bytes(n_coll.astype(np.uint16)), shuffle_bytes(info[c_occ, 2].astype(np.uint16)),
            shuffle_bytes(n_find.astype(np.uint16)), three_bytes(taxon[o])]))
        write_gz(OUT / f"detail-{k}.bin", b"".join([
            shuffle_bytes(steps(occ_coll[c_occ])), info[c_occ, 3].astype(np.uint8).tobytes(),
            shuffle_bytes(info[c_occ, 4].astype(np.uint16)), three_bytes(info[c_occ, 5]),
            info[c_occ, 6].astype(np.uint8).tobytes(),
            shuffle_bytes(steps(occ_no[o])), shuffle_bytes(steps(occ_ref[o]))]))

    # Taxa
    n = len(tree.order)
    lines = []
    for t in tree.order:
        name, up = tree.name[t].replace("\n", " "), tree.resolve(tree.parent.get(t, 0)) if t > 0 else 0
        genus = tree.name[up].split(" ")[0] if up in tree.id else None
        lines.append("~" + name[len(genus) + 1:] if genus and name.startswith(genus + " ") else name)
    write_gz(OUT / "names.txt.bin", "\n".join(lines).encode())
    rank_names = [r for r, _ in Counter(tree.rank[t] for t in tree.order).most_common()]
    rank_id = {r: i for i, r in enumerate(rank_names)}
    write_gz(OUT / "taxa.bin", b"".join([
        three_bytes([tree.last[t] - i for i, t in enumerate(tree.order)]),
        three_bytes([tree.own[t] for t in tree.order]),
        bytes(rank_id[tree.rank[t]] for t in tree.order)]))
    synonyms = sorted({(name, tree.id[tree.resolve(o)]) for name, o in tree.synonym_rows
                       if tree.resolve(o) in tree.id and name != tree.name[tree.resolve(o)]})
    write_json(OUT / "taxa.json.bin", {
        "common": {tree.id[t]: c for t, c in tree.common.items() if t in tree.id},
        "synonyms": synonyms, "ranks": rank_names})

    np.savez(WORK / "taxa.npz", orig=np.array(tree.order), last=np.array([tree.last[t] for t in tree.order]),
             own=np.array([tree.own[t] for t in tree.order]), name=np.array([tree.name[t] for t in tree.order]),
             rank=np.array([tree.rank[t] for t in tree.order]))

    # Groups and the histogram: a find's weight is spread evenly over the span it is dated to
    by_name = defaultdict(list)
    for t in tree.order:
        if tree.rank[t] not in ("species", "genus", "subspecies"):
            by_name[tree.name[t]].append(t)
    group_of, groups = np.zeros(n, np.uint8), []
    for i, (gid, label, members) in enumerate(GROUPS):
        ranges = [[tree.id[t], tree.last[t]] for m in members for t in by_name[m]]
        if gid == "fishes":
            for a, b in sorted([tree.id[t], tree.last[t]] for m in NOT_FISH for t in by_name[m]):
                ranges = [q for c, d in ranges for q in ([[c, a - 1], [b + 1, d]] if c <= a and b <= d else [[c, d]]) if q[0] <= q[1]]
        for a, b in ranges:
            group_of[a:b + 1] = i
        groups.append({"id": gid, "name": label, "ranges": ranges})
    g = group_of[taxon]
    hist = np.zeros((len(GROUPS), MAX_MA))
    for i in range(len(GROUPS)):
        groups[i]["finds"] = int((g == i).sum())
        pairs, count = np.unique(np.stack([age_max[g == i], age_min[g == i]]), axis=1, return_counts=True)
        for old, young, c in zip(*pairs, count):
            span = max(old - young, 0.01)
            lo = np.arange(int(young), min(int(np.ceil(young + span)), MAX_MA))
            hist[i, lo] += c * np.clip(np.minimum(lo + 1, young + span) - np.maximum(lo, young), 0, 1) / span
    print({x["name"]: x["finds"] for x in groups})

    # References, a thousand to a file, fetched when a card needs one
    used, shards = set(occ_ref.tolist()), defaultdict(dict)
    for r in rows("refs"):
        no = int(r["reference_no"])
        if no in used:
            shards[no // 1000][no] = [re.sub(r"</?[a-z]+>", "", r["formatted"]).strip(), r["doi"].strip()]
    sys.stdout.flush()
    size = 0
    for k, shard in shards.items():
        path = OUT / f"refs/{k}.json.bin"
        write_json(path, shard)
        size += path.stat().st_size
    print(f"references: {sum(map(len, shards.values())):,} in {len(shards)} files, {size:,} bytes")

    env_list = list(envs)
    known = info[:, 6] > 0
    land = np.array([bool(ON_LAND.search(e)) for e in env_list])[info[:, 6]]
    print(f"setting recorded: {known.sum():,}, sea or shore: {(known & ~land).sum():,}")

    names = {}
    for line in (RAW / "geonames/countryInfo.txt").read_text(encoding="utf-8").splitlines():
        if line and line[0] != "#":
            f = line.split("\t")
            names[f[0]] = f[4]
    names.update({"UK": "United Kingdom", "O1": "Arctic Ocean", "O2": "North Atlantic", "O3": "South Atlantic",
                  "O4": "North Pacific", "O5": "South Pacific", "O6": "Indian Ocean", "O7": "Southern Ocean", "": ""})
    write_json(OUT / "finds.json.bin", {
        "finds": len(occ_no), "chunks": manifest_chunks,
        "ages": [[a, b, c, d] for a, b, c, d in age_list], "taxa": n, "groups": groups,
        "countries": [names.get(c, c) for c in countries], "regions": list(regions),
        "formations": list(formations), "environments": list(envs),
        "histogram": hist.round(1).tolist(), "fetched": (RAW / "pbdb/fetched.txt").read_text().strip(),
        "sites": len(sites), "plateMoved": moved, "plateYoung": lost, "nameNotEntered": total["name not entered"],
        "tooOld": total["older than 540 Ma"], "noPlace": total["no place or age"], "settingKnown": int(known.sum()), "fromSea": int((known & ~land).sum()), "rows": total["rows"]})
    unknown = [c for c in countries if c not in names]
    if unknown:
        print("country codes without a name:", unknown)


if __name__ == "__main__":
    main()
