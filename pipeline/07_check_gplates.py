"""Ask the GPlates Web Service, an independent program, where sample points were. Written to
tests/gplates.json, which the unit tests compare with this project's own table and maths."""
import json
import time
import urllib.request


from common import HERE, polygon_features

POINTS = [("Umea", 63.83, 20.26), ("New York", 40.71, -74.0), ("Nairobi", -1.29, 36.82), ("Mumbai", 19.08, 72.88),
          ("Sydney", -33.87, 151.2), ("Beijing", 39.9, 116.4), ("Sao Paulo", -23.55, -46.63), ("South Pole Station", -89.9, 0.0),
          ("Hell Creek", 47.5, -107.0), ("Novosibirsk", 55.0, 82.9)]

polys = sorted(polygon_features("paleomap"), key=lambda p: -p[1])
out = []
for name, lat, lon in POINTS:
    plate = next(p for p, _, g in polys if g.is_point_in_polygon((lat, lon)))
    for ma in (66, 200, 300, 500):
        url = f"https://gws.gplates.org/reconstruct/reconstruct_points/?points={lon},{lat}&time={ma}&model=PALEOMAP"
        with urllib.request.urlopen(url, timeout=60) as r:
            lo, la = json.load(r)["coordinates"][0]
        time.sleep(0.5)
        if abs(la) <= 90:
            out.append({"name": name, "lat": lat, "lon": lon, "plate": plate, "ma": ma, "then": [la, lo]})
(HERE.parent / "tests/gplates.json").write_text(
    json.dumps({"source": "https://gws.gplates.org, model PALEOMAP", "points": out}, indent=1) + "\n")
print(len(out), "points")
