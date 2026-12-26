"""Shared paths, the plate models and small helpers for the build steps."""
import gzip
import json
from pathlib import Path

import numpy as np
import pygplates

HERE = Path(__file__).resolve().parent
RAW = HERE / "raw"
WORK = HERE / "work"
OUT = HERE.parent / "public" / "data"
MAX_MA = 540

PALEOMAP = RAW / "paleomap/x/PALEOMAP Global Plate Model"
MERDITH = RAW / "merdith/x"

MODELS = {
    "paleomap": (PALEOMAP / "PALEOMAP_PlateModel.rot", PALEOMAP / "PALEOMAP_PlatePolygons.gpml"),
    "merdith": (
        MERDITH / "Rotations/1000_0_rotfile_Merdith_etal.rot",
        MERDITH / "StaticPolygons/shapes_static_polygons_Merdith_etal.gpml",
    ),
}


def rotation_model(name):
    return pygplates.RotationModel(str(MODELS[name][0]))


def polygon_features(name):
    """Every present-day plate polygon as (plate id, age the model gives it, polygon)."""
    out = []
    for feature in pygplates.FeatureCollection(str(MODELS[name][1])):
        begin, end = feature.get_valid_time()
        if end > 0:
            continue
        for geom in feature.get_all_geometries():
            if isinstance(geom, pygplates.PolygonOnSphere):
                out.append((feature.get_reconstruction_plate_id(), float(min(begin, 9999)), geom))
    return out


def xyz(lat, lon):
    """Unit vectors with z to the north pole, x to 0N 0E, y to 0N 90E (the pygplates frame)."""
    la, lo = np.radians(lat), np.radians(lon)
    return np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], -1)


def latlon(v):
    v = np.asarray(v)
    return np.degrees(np.arcsin(np.clip(v[..., 2], -1, 1))), np.degrees(np.arctan2(v[..., 1], v[..., 0]))


def quat(rotation):
    """A pygplates finite rotation as a quaternion (x, y, z, w)."""
    pole, angle = rotation.get_euler_pole_and_angle()
    s = np.sin(angle / 2)
    x, y, z = pole.to_xyz()
    return np.array([x * s, y * s, z * s, np.cos(angle / 2)])


def rotate(q, v):
    """Rotate vectors v by quaternions q (broadcasting). The shader does exactly this."""
    u, w = q[..., :3], q[..., 3:4]
    t = 2 * np.cross(u, v)
    return v + w * t + np.cross(u, t)


def rotation_table(name, plate_ids):
    """Quaternions [plate, Ma 0..540, 4], sign-continuous in time so that they can be interpolated."""
    model = rotation_model(name)
    table = np.zeros((len(plate_ids), MAX_MA + 1, 4))
    for i, pid in enumerate(plate_ids):
        last = np.array([0, 0, 0, 1.0])
        for t in range(MAX_MA + 1):
            r = model.get_rotation(float(t), int(pid), use_identity_for_missing_plate_ids=False)
            q = last if r is None else quat(r)
            if np.dot(q, last) < 0:
                q = -q
            table[i, t] = last = q
        first = table[i, 0]
        if first[3] < 0.9999999:
            # A plate must be home today. One small plate in PALEOMAP (198) is not: measure it from today.
            x, y, z, w = first * [-1, -1, -1, 1]
            back = np.array([[w, z, -y, x], [-z, w, x, y], [y, -x, w, z], [-x, -y, -z, w]])
            table[i] = table[i] @ back.T
    return table


def write_gz(path, data):
    """Write gzip bytes with no timestamp, so that the same input gives the same file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = data if isinstance(data, bytes) else data.tobytes()
    path.write_bytes(gzip.compress(raw, 9, mtime=0))
    print(f"  {path.name}: {len(raw):,} bytes, {path.stat().st_size:,} on the wire")


def write_json(path, obj):
    write_gz(path, json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode())


def shuffle_bytes(a):
    """Split a little-endian integer array into byte planes. It compresses better that way."""
    a = np.ascontiguousarray(a)
    return a.view(np.uint8).reshape(-1, a.dtype.itemsize).T.tobytes()
