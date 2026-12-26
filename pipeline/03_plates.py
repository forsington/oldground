"""Plates: the rotation table, the continental mesh,
today's coastline cut by plate, and a sharp mask of today's land.

Input: PALEOMAP plate model (Scotese), Natural Earth.
"""
import re

import matplotlib.tri as mtri
import numpy as np
import pygplates
import shapefile
import shapely
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt

from common import (MAX_MA, OUT, RAW, WORK, polygon_features, rotation_model,
                    rotation_table, shuffle_bytes, write_gz, write_json, xyz)

SPACING = 0.8  # degrees between mesh vertices


def fibonacci(n):
    i = np.arange(n) + 0.5
    z = 1 - 2 * i / n
    lon = np.pi * (1 + 5**0.5) * i
    r = np.sqrt(1 - z * z)
    return np.stack([r * np.cos(lon), r * np.sin(lon), z], -1)


def local_frame(centre):
    up = centre / np.linalg.norm(centre)
    a = np.array([0, 0, 1.0]) if abs(up[2]) < 0.9 else np.array([1.0, 0, 0])
    e = np.cross(a, up)
    e /= np.linalg.norm(e)
    return e, np.cross(up, e), up


def project(v, frame):
    """Lambert azimuthal equal-area projection around the frame's third axis."""
    e, n, up = frame
    k = np.sqrt(2 / np.maximum(1 + v @ up, 1e-9))
    return np.stack([v @ e * k, v @ n * k], -1)


def mesh_polygon(ring, cloud):
    """Triangulate one spherical polygon: dense boundary plus an even cloud of inner points."""
    centre = ring.mean(0)
    frame = local_frame(centre)
    flat = shapely.Polygon(project(ring, frame)).buffer(0)
    if flat.is_empty:
        return None
    step = np.radians(SPACING)
    if flat.area < (step * step) * 0.05:
        return None
    near = cloud[cloud @ frame[2] > np.cos(np.radians(100))]
    xy = project(near, frame)
    inner = shapely.contains_xy(flat.buffer(-0.35 * step), xy[:, 0], xy[:, 1])
    border = []
    for part in getattr(flat, "geoms", [flat]):
        for loop in [part.exterior, *part.interiors]:
            n = max(int(loop.length / step), 6)
            simple = shapely.segmentize(loop.simplify(0.15 * step), step)
            border.append(np.asarray(simple.coords)[:-1] if len(simple.coords) > 4 else
                          np.array([loop.interpolate(k / n, True).coords[0] for k in range(n)]))
    pts = np.unique(np.concatenate([*border, xy[inner]]).round(9), axis=0)
    if len(pts) < 3:
        return None
    try:
        tri = mtri.Triangulation(pts[:, 0], pts[:, 1]).triangles
    except (RuntimeError, ValueError):
        return None
    mid = pts[tri].mean(1)
    tri = tri[shapely.contains_xy(flat, mid[:, 0], mid[:, 1])]
    used, inv = np.unique(tri, return_inverse=True)
    pts, tri = pts[used], inv.reshape(-1, 3)
    # back to the sphere
    rho2 = (pts**2).sum(1)
    k = np.sqrt(np.maximum(1 - rho2 / 4, 0))
    e, n, up = frame
    v = pts[:, :1] * k[:, None] * e + pts[:, 1:] * k[:, None] * n + (1 - rho2 / 2)[:, None] * up
    return v / np.linalg.norm(v, axis=1, keepdims=True), tri


def map_ages():
    """The ages of the elevation maps that 08_ground.py turns into pictures."""
    found = {float(re.search(r"_(\d+(?:\.\d+)?)Ma", p.name).group(1)) for p in (RAW / "paleodem6/x").glob("S*/*.nc")}
    return sorted(a for a in found if a <= MAX_MA)


def coastlines(index):
    """Natural Earth's 1:50m coastline, cut where it crosses a plate boundary."""
    model = rotation_model("paleomap")
    from common import MODELS

    polys = [f for f in pygplates.FeatureCollection(str(MODELS["paleomap"][1])) if f.get_valid_time()[1] <= 0]
    feats = []
    for shape in shapefile.Reader(str(RAW / "naturalearth/x/ne_50m_coastline.shp")).shapes():
        ends = [*shape.parts, len(shape.points)]
        for a, b in zip(ends, ends[1:]):
            pts = [(max(-90, min(90, y)), x) for x, y in shape.points[a:b]]
            if len(set(pts)) > 1:
                feats.append(pygplates.Feature.create_reconstructable_feature(
                    pygplates.FeatureType.gpml_unclassified_feature, pygplates.PolylineOnSphere(pts)))
    parts = pygplates.partition_into_plates(
        polys, model, feats, partition_method=pygplates.PartitionMethod.split_into_plates,
        properties_to_copy=[pygplates.PartitionProperty.reconstruction_plate_id,
                            pygplates.PartitionProperty.valid_time_begin])
    verts, plates, begins, lines = [], [], [], []
    base = 0
    for f in parts:
        pid, begin = f.get_reconstruction_plate_id(), min(f.get_valid_time()[0], 9999)
        if pid not in index:
            continue
        for g in f.get_all_geometries():
            v = np.array([p.to_xyz() for p in g.get_points()])
            n = len(v)
            verts.append(v)
            plates.append(np.full(n, index[pid]))
            begins.append(np.full(n, begin))
            lines.append(np.stack([np.arange(n - 1), np.arange(1, n)], -1) + base)
            base += n
    return np.concatenate(verts), np.concatenate(plates), np.concatenate(begins), np.concatenate(lines)


def land_mask(width=2048):
    """Signed distance to today's coast as bytes, 128 at the shore (equirectangular, north up)."""
    height, over = width // 2, 4
    img = Image.new("L", (width * over, height * over))
    draw = ImageDraw.Draw(img)
    s = width * over / 360
    for shape in shapefile.Reader(str(RAW / "naturalearth/x/ne_10m_land.shp")).shapes():
        ends = [*shape.parts, len(shape.points)]
        rings = [shape.points[a:b] for a, b in zip(ends, ends[1:])]
        for ring in rings:
            area = sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(ring, ring[1:]))
            draw.polygon([((x + 180) * s, (90 - y) * s) for x, y in ring], fill=255 if area < 0 else 0)
    big = np.asarray(img) > 127
    d = (distance_transform_edt(big) - distance_transform_edt(~big)) / over
    d = d.reshape(height, over, width, over).mean((1, 3))
    return np.clip(128 + d * 32, 0, 255).astype(np.uint8)


def main():
    WORK.mkdir(exist_ok=True)
    polys = polygon_features("paleomap")
    plate_ids = sorted({p[0] for p in polys})
    index = {p: i for i, p in enumerate(plate_ids)}
    rot = rotation_table("paleomap", plate_ids)
    np.save(WORK / "rotations.npy", rot)

    cloud = fibonacci(int(4 * np.pi / (np.radians(SPACING) ** 2 * 0.866)))
    V, P, B, T = [], [], [], []
    base = 0
    for pid, begin, poly in polys:
        if begin <= 0:
            continue  # ocean floor and young arcs: the model gives them no past
        made = mesh_polygon(np.array([p.to_xyz() for p in poly.get_points()]), cloud)
        if made is None:
            continue
        v, tri = made
        V.append(v), T.append(tri + base)
        P.append(np.full(len(v), index[pid])), B.append(np.full(len(v), begin))
        base += len(v)
    V, P, B, T = map(np.concatenate, (V, P, B, T))
    print(f"mesh: {len(V):,} vertices, {len(T):,} triangles")

    np.savez(WORK / "mesh.npz", V=V, P=P, B=B, T=T)

    CV, CP, CB, CL = coastlines(index)
    print(f"coast: {len(CV):,} vertices")

    q16 = lambda a: (np.clip(a, -1, 1) * 32767).round().astype(np.int16)
    begin16 = lambda b: np.clip(b, 0, 999).astype(np.uint16)
    d_rot = np.diff(q16(rot).astype(np.int32), axis=1, prepend=0).astype(np.int16)
    write_gz(OUT / "rotations.bin", shuffle_bytes(d_rot.transpose(2, 0, 1)))
    order = lambda idx: idx.astype(np.uint32)
    write_gz(OUT / "mesh.bin", b"".join([
        shuffle_bytes(q16(V).T), P.astype(np.uint16).tobytes(), begin16(B).tobytes(), shuffle_bytes(order(T))]))
    write_gz(OUT / "coast.bin", b"".join([
        shuffle_bytes(q16(CV).T), CP.astype(np.uint16).tobytes(), begin16(CB).tobytes(), shuffle_bytes(order(CL))]))
    write_gz(OUT / "land.bin", land_mask())
    write_json(OUT / "plates.json", {
        "plates": plate_ids, "maxMa": MAX_MA, "demAges": map_ages(),
        "mesh": [len(V), len(T)], "coast": [len(CV), len(CL)], "land": [2048, 1024]})


if __name__ == "__main__":
    main()
