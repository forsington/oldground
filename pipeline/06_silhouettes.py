"""Silhouettes: one PhyloPic drawing for each well-known clade, only CC0, public domain or CC BY.

PhyloPic knows the Paleobiology Database's taxon numbers, so nothing is matched by name.
"""
import io
import json
import time
import urllib.error
import urllib.request

import numpy as np
from PIL import Image

from common import OUT, RAW, WORK, write_json

API = "https://api.phylopic.org"
CACHE = RAW / "phylopic"
FREE = {
    "https://creativecommons.org/publicdomain/zero/1.0/": "CC0",
    "https://creativecommons.org/publicdomain/mark/1.0/": "public domain",
    "https://creativecommons.org/licenses/by/4.0/": "CC BY 4.0",
    "https://creativecommons.org/licenses/by/3.0/": "CC BY 3.0",
}
# Clades above an order whose members look enough alike for one drawing to stand for them
LOOKALIKE = {
    "Trilobita", "Ammonoidea", "Nautiloidea", "Belemnoidea", "Crinoidea", "Echinoidea", "Asteroidea", "Ophiuroidea",
    "Blastoidea", "Brachiopoda", "Bryozoa", "Conodonta", "Eurypterida", "Theropoda", "Sauropodomorpha", "Sauropoda",
    "Ornithischia", "Pterosauria", "Ichthyosauria", "Plesiosauria", "Rugosa", "Tabulata", "Scleractinia", "Aves", "Bivalvia",
    "Gastropoda", "Bacillariophyceae", "Ostracoda", "Graptolithina", "Pinniped", "Archaeocyatha", "Scaphopoda",
    "Elasmobranchii", "Holocephali", "Placodermi", "Radiolaria", "Foraminifera", "Polypodiopsida",
}
TOPICS = LOOKALIKE | {"Mammalia", "Reptilia", "Dinosauria", "Tetrapoda", "Chordata", "Vertebrata", "Arthropoda", "Mollusca",
                      "Insecta", "Cephalopoda", "Amphibia", "Porifera", "Cnidaria", "Echinodermata", "Actinopterygii",
                      "Chondrichthyes", "Angiospermae", "Plantae", "Synapsida", "Anthozoa", "Malacostraca"}

PLAIN = {"d92d2313-359a-4649-9cb8-5c4d84474f4b"}  # a smooth oval that tells nobody it is a clam


def get(url, path):
    if path.exists():
        return path.read_bytes()
    time.sleep(0.12)
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"Accept-Encoding": "identity"})
            with urllib.request.urlopen(req, timeout=40) as r:
                body = r.read()
            break
        except urllib.error.HTTPError as e:
            if e.code in (404, 410, 400):
                body = b""
                break
            time.sleep(10 * (attempt + 1))
        except (urllib.error.URLError, TimeoutError):
            time.sleep(10 * (attempt + 1))
    else:
        raise RuntimeError(f"gave up on {url}")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(body)
    return body


def pick(node, build):
    """The node's own picture when its licence is free, else the first free picture of the clade."""
    first = (node.get("_embedded") or {}).get("primaryImage")
    if first and first["_links"]["license"]["href"] in FREE:
        return first
    body = get(f"{API}/images?build={build}&filter_clade={node['uuid']}&filter_license_nc=false&filter_license_sa=false"
               "&embed_items=true&page=0", CACHE / f"clade/{node['uuid']}.json")
    items = json.loads(body).get("_embedded", {}).get("items", []) if body else []
    return next((i for i in items if i["_links"]["license"]["href"] in FREE), None)


def main():
    t = dict(np.load(WORK / "taxa.npz", allow_pickle=False))
    total = np.concatenate([[0], np.cumsum(t["own"])])
    n = len(t["orig"])
    finds = total[t["last"] + 1] - total[np.arange(n)]
    dino = np.zeros(n, bool)
    for name in ("Dinosauria", "Pterosauria", "Ichthyosauria", "Plesiosauria", "Synapsida"):
        for i in np.flatnonzero(t["name"] == name):
            dino[i:t["last"][i] + 1] = True
    need = {"genus": 1500, "family": 1100, "order": 300, "suborder": 1000, "superfamily": 2500, "subfamily": 3000,
            "infraorder": 1000, "class": 500, "subclass": 1000}
    want = []
    for i in range(n):
        rank = str(t["rank"][i])
        floor = need.get(rank, 10**9)
        if dino[i] and rank in ("genus", "family"):
            floor = 45 if rank == "genus" else 60
        if t["orig"][i] > 0 and (finds[i] >= floor or t["name"][i] in TOPICS):
            want.append(i)
    print(f"asking for {len(want)} clades", flush=True)
    build = 564
    out, files = {}, {}
    for i in want:
        body = get(f"{API}/resolve/paleobiodb.org/txn/{t['orig'][i]}?build={build}&embed_primaryImage=true",
                   CACHE / f"node/{t['orig'][i]}.json")
        node = json.loads(body) if body else {}
        image = pick(node, build) if "uuid" in node else None
        if not image or image["uuid"] in PLAIN:
            continue
        thumb = next(f["href"] for f in image["_links"]["thumbnailFiles"] if f["sizes"] == "192x192")
        uid = image["uuid"]
        if uid not in files:
            png = get(thumb, CACHE / f"img/{uid}.png")
            alpha = Image.open(io.BytesIO(png)).convert("RGBA").getchannel("A")
            box = alpha.getbbox()
            if not box:
                continue
            alpha = alpha.crop(box)
            pic = Image.new("LA", alpha.size, 0)
            pic.putalpha(alpha)
            files[uid] = uid[:8]
            path = OUT / f"shapes/{uid[:8]}.webp"
            path.parent.mkdir(parents=True, exist_ok=True)
            pic.convert("RGBA").save(path, "WEBP", quality=60, alpha_quality=70, method=6)
        rank, name = str(t["rank"][i]), str(t["name"][i])
        lends = rank in ("genus", "subfamily", "family") or name in LOOKALIKE
        out[int(i)] = [files[uid], image["_links"]["specificNode"]["title"], image.get("attribution") or "",
                       FREE[image["_links"]["license"]["href"]], uid, int(lends)]
    write_json(OUT / "shapes.json.bin", out)
    size = sum(p.stat().st_size for p in (OUT / "shapes").glob("*.webp"))
    print(f"{len(out)} clades with a silhouette, {len(files)} drawings, {size:,} bytes")
    credits = sorted({(v[2] or "Unnamed", v[1], v[3], v[4]) for v in out.values()})
    (OUT.parent / "data/shapes/CREDITS.txt").write_text(
        "Silhouettes from PhyloPic (https://www.phylopic.org). Artist, what it shows, licence, page.\n"
        "Changed: cropped, reduced to 192 pixels, colour set by the page.\n"
        "Licences: " + ", ".join(f"{name} {url}" for url, name in FREE.items()) + "\n\n" +
        "\n".join(f"{a}, {s}, {l}, https://www.phylopic.org/images/{u}" for a, s, l, u in credits) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
