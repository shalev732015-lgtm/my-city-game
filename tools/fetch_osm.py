#!/usr/bin/env python3
"""
מוריד מ-OpenStreetMap (דרך Overpass API, ואם הוא לא זמין – דרך ה-API הרשמי) את הבניינים, הרחובות, הפארקים והעצים
באזור השכונה, וממיר אותם לקובץ data/osm.json שהמשחק קורא (בלי צורך באינטרנט).

הפעלה:
    python3 tools/fetch_osm.py                 # האזור שמוגדר למטה
    python3 tools/fetch_osm.py S W N E         # אזור אחר (קווי רוחב/אורך)

פרטיות: כל תגיות הכתובת (addr:*) מוסרות. בקובץ נשמרים רק צורה, גובה, סוג ושם.
הנתונים © OpenStreetMap contributors, ברישיון ODbL.
"""
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "osm.json"
ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]

# אזור ברירת המחדל: סביב רחוב כנען ובתי הספר רמון ויהודה באור יהודה
# [south, west, north, east] – סביב רחוב כנען ותיכון רמון. None = לחפש אוטומטית
DEFAULT_BBOX = [32.0312, 34.8495, 32.0422, 34.8665]
CITY = "אור יהודה"
# כשאין Overpass: סורקים את אור יהודה במשבצות דרך ה-API הרשמי ומחפשים בהן
API = "https://api.openstreetmap.org/api/0.6/map.json"
SCAN = [32.012, 34.835, 32.047, 34.878]  # [south, west, north, east]
TILE = 0.01
CACHE = Path(os.environ.get("OSM_CACHE", "/tmp/osm-tiles"))


def overpass(query, tries=4):
    """שולח שאילתה ל-Overpass. אם השרת הראשי לא עונה, מנסה שרת חלופי."""
    data = urllib.parse.urlencode({"data": query}).encode()
    for i in range(tries * len(ENDPOINTS)):
        endpoint = ENDPOINTS[i % len(ENDPOINTS)]
        try:
            req = urllib.request.Request(endpoint, data=data, headers={"User-Agent": "my-city-game/1.0"})
            with urllib.request.urlopen(req, timeout=180) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            print(f"  ניסיון {i + 1} ({endpoint}) נכשל: {e}")
            time.sleep(5 * (i + 1))
    raise SystemExit("לא הצלחתי להוריד מ-Overpass")


# ---------- ה-API הרשמי (במשבצות, עם מטמון) ----------
def api_tile(s, w, n, e, depth=0):
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / f"{s:.4f}_{w:.4f}_{n:.4f}_{e:.4f}.json"
    if f.exists():
        return json.loads(f.read_text())
    url = f"{API}?bbox={w:.5f},{s:.5f},{e:.5f},{n:.5f}"
    for i in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "my-city-game/1.0 (educational game)"})
            with urllib.request.urlopen(req, timeout=120) as r:
                els = json.loads(r.read().decode("utf-8"))["elements"]
            f.write_text(json.dumps(els))
            time.sleep(1)  # נחמדים לשרת
            return els
        except urllib.error.HTTPError as err:
            if err.code == 400 and depth < 3:  # יותר מדי נקודות – מחלקים לארבע
                ms, mw = (s + n) / 2, (w + e) / 2
                out = []
                for b in ((s, w, ms, mw), (s, mw, ms, e), (ms, w, n, mw), (ms, mw, n, e)):
                    out += api_tile(*b, depth=depth + 1)
                return out
            print(f"  שגיאה {err.code}, מנסה שוב")
        except Exception as err:  # noqa: BLE001
            print(f"  ניסיון {i + 1} נכשל: {err}")
        time.sleep(5 * (i + 1))
    raise SystemExit("לא הצלחתי להוריד מה-API של OpenStreetMap")


def api_area(bbox):
    """מוריד אזור במשבצות מיושרות לרשת (כך המטמון עובד), ומחזיר אלמנטים בפורמט של Overpass (out geom)."""
    s, w, n, e = bbox
    lat = math.floor(s / TILE) * TILE
    tiles = []
    while lat < n:
        lon = math.floor(w / TILE) * TILE
        while lon < e:
            tiles.append((round(lat, 4), round(lon, 4), round(lat + TILE, 4), round(lon + TILE, 4)))
            lon += TILE
        lat += TILE
    seen = {}
    for i, t in enumerate(tiles):
        print(f"  משבצת {i + 1}/{len(tiles)}")
        for el in api_tile(*t):
            seen[(el["type"], el["id"])] = el
    nodes = {k[1]: v for k, v in seen.items() if k[0] == "node"}
    ways = {k[1]: v for k, v in seen.items() if k[0] == "way"}
    out = []
    for (typ, _), el in seen.items():
        if typ == "node":
            if el.get("tags"):
                out.append(el)
        elif typ == "way":
            geom = [{"lat": nodes[r]["lat"], "lon": nodes[r]["lon"]} for r in el.get("nodes", []) if r in nodes]
            if len(geom) == len(el.get("nodes", [])) and len(geom) > 1:
                out.append({**el, "geometry": geom})
        else:
            members = []
            for m in el.get("members", []):
                mm = dict(m)
                if m["type"] == "way" and m["ref"] in ways:
                    refs = ways[m["ref"]].get("nodes", [])
                    if all(r in nodes for r in refs):
                        mm["geometry"] = [{"lat": nodes[r]["lat"], "lon": nodes[r]["lon"]} for r in refs]
                members.append(mm)
            out.append({**el, "members": members})
    return out


def center_of(el):
    if "lat" in el:
        return el["lat"], el["lon"]
    g = el.get("geometry") or [p for m in el.get("members", []) for p in m.get("geometry", [])]
    if not g:
        return None
    return sum(p["lat"] for p in g) / len(g), sum(p["lon"] for p in g) / len(g)


def bbox_around(elements):
    pts, found = [], []
    for el in elements:
        t = el.get("tags", {})
        name = t.get("name", "")
        is_street = "highway" in t and "כנען" in name
        is_school = t.get("amenity") == "school" and ("רמון" in name or "יהודה" in name.replace("אור יהודה", ""))
        if is_street or is_school:
            c = center_of(el)
            if c:
                pts.append(c)
                found.append(name)
    print("נמצאו:", ", ".join(sorted(set(found))) or "כלום")
    if not pts:
        raise SystemExit("לא מצאתי את רחוב כנען / בתי הספר")
    s = min(p[0] for p in pts); n = max(p[0] for p in pts)
    w = min(p[1] for p in pts); e = max(p[1] for p in pts)
    m_lat = 350 / 110574
    m_lon = 350 / (111320 * math.cos(math.radians((s + n) / 2)))
    return [s - m_lat, w - m_lon, n + m_lat, e + m_lon]


def find_bbox():
    """מוצא את רחוב כנען ואת בתי הספר רמון ויהודה, ובונה סביבם אזור עם שוליים."""
    q = f"""
[out:json][timeout:90];
area["name"="{CITY}"]["boundary"="administrative"]->.a;
(
  way(area.a)["highway"]["name"~"כנען"];
  nwr(area.a)["amenity"="school"];
);
out tags center;
"""
    try:
        d = overpass(q, tries=1)
    except SystemExit:
        print("Overpass לא זמין – סורק את אור יהודה דרך ה-API הרשמי...")
        return bbox_around(api_area(SCAN))
    pts, found = [], []
    for e in d["elements"]:
        t = e.get("tags", {})
        c = e.get("center") or {"lat": e.get("lat"), "lon": e.get("lon")}
        name = t.get("name", "")
        is_street = "highway" in t and "כנען" in name
        is_school = t.get("amenity") == "school" and ("רמון" in name or "יהודה" in name.replace("אור יהודה", ""))
        if is_street or is_school:
            pts.append((c["lat"], c["lon"]))
            found.append(name)
    print("נמצאו:", ", ".join(sorted(set(found))) or "כלום")
    if not pts:
        raise SystemExit("לא מצאתי את רחוב כנען / בתי הספר")
    s = min(p[0] for p in pts); n = max(p[0] for p in pts)
    w = min(p[1] for p in pts); e = max(p[1] for p in pts)
    # שוליים של כ-350 מטר לכל כיוון
    m_lat = 350 / 110574
    m_lon = 350 / (111320 * math.cos(math.radians((s + n) / 2)))
    return [s - m_lat, w - m_lon, n + m_lat, e + m_lon]


def main():
    if len(sys.argv) >= 5:
        bbox = [float(x) for x in sys.argv[1:5]]
    elif os.environ.get("OSM_SOURCE") == "api":
        bbox = DEFAULT_BBOX or bbox_around(api_area(SCAN))
    else:
        bbox = DEFAULT_BBOX or find_bbox()
    s, w, n, e = bbox
    print(f"אזור: {s:.5f},{w:.5f} – {n:.5f},{e:.5f}")
    if True:
        q = f"""
[out:json][timeout:180][bbox:{s},{w},{n},{e}];
(
  way["building"];
  relation["building"]["type"="multipolygon"];
  way["highway"];
  way["leisure"]; relation["leisure"]["type"="multipolygon"];
  way["landuse"]; relation["landuse"]["type"="multipolygon"];
  way["natural"]; way["amenity"]; way["waterway"];
  node["natural"="tree"];
  node["name"]["amenity"]; node["name"]["shop"]; node["name"]["leisure"];
  node["name"]["tourism"]; node["name"]["office"]; node["name"]["historic"];
);
out geom;
"""
        if os.environ.get("OSM_SOURCE") == "api":
            d = {"elements": api_area(bbox)}
        else:
            try:
                d = overpass(q, tries=1)
            except SystemExit:
                print("Overpass לא זמין – מוריד דרך ה-API הרשמי...")
                d = {"elements": api_area(bbox)}

    lat0, lon0 = (s + n) / 2, (w + e) / 2
    kx = 111320 * math.cos(math.radians(lat0))
    kz = 110574

    def xy(lat, lon):
        return [round((lon - lon0) * kx, 1), round((lat0 - lat) * kz, 1)]

    def ring(geom):
        pts = [xy(p["lat"], p["lon"]) for p in geom if p]
        if len(pts) > 2 and pts[0] == pts[-1]:
            pts = pts[:-1]
        return pts

    def closed(geom):
        return len(geom) > 3 and geom[0]["lat"] == geom[-1]["lat"] and geom[0]["lon"] == geom[-1]["lon"]

    def num(v):
        try:
            return float(str(v).split(";")[0].replace("m", "").strip())
        except (TypeError, ValueError):
            return None

    buildings, roads, areas, trees, pois = [], [], [], [], []
    AREA_KEYS = {
        ("leisure", "park"): "park", ("leisure", "garden"): "park", ("leisure", "playground"): "playground",
        ("leisure", "pitch"): "pitch", ("leisure", "sports_centre"): "pitch", ("leisure", "stadium"): "pitch",
        ("landuse", "grass"): "grass", ("landuse", "recreation_ground"): "park", ("landuse", "village_green"): "grass",
        ("landuse", "forest"): "wood", ("natural", "wood"): "wood", ("natural", "scrub"): "wood",
        ("natural", "water"): "water", ("landuse", "reservoir"): "water",
        ("amenity", "parking"): "parking", ("amenity", "school"): "school", ("amenity", "kindergarten"): "school",
        ("landuse", "commercial"): "commercial", ("landuse", "retail"): "commercial", ("landuse", "industrial"): "industrial",
        ("landuse", "cemetery"): "grass", ("landuse", "farmland"): "farm", ("landuse", "orchard"): "farm",
        ("landuse", "meadow"): "grass", ("natural", "grassland"): "grass",
    }

    def area_kind(t):
        for (k, v), kind in AREA_KEYS.items():
            if t.get(k) == v:
                return kind
        return None

    def add_poi(t, lat, lon, kind):
        name = t.get("name:he") or t.get("name")
        if name:
            pois.append({"n": name, "p": xy(lat, lon), "t": kind})

    def in_box(lat, lon):
        return s <= lat <= n and w <= lon <= e

    POI_KEYS = ("amenity", "shop", "leisure", "tourism", "office", "historic")
    for el in d["elements"]:
        t = el.get("tags", {})
        typ = el["type"]
        if not t:
            continue
        # רק מה שבתוך האזור (ה-API הרשמי מחזיר גם קצת מסביב)
        if typ == "node" and not in_box(el["lat"], el["lon"]):
            continue
        if typ == "way" and not any(in_box(p["lat"], p["lon"]) for p in el.get("geometry", [])):
            continue
        if typ == "node":
            if t.get("natural") == "tree":
                trees.append(xy(el["lat"], el["lon"]))
            kind = next((t[k] for k in POI_KEYS if k in t), None)
            if kind:
                add_poi(t, el["lat"], el["lon"], kind)
            continue

        # קווי מתאר: way רגיל, או החלקים החיצוניים של relation
        rings = []
        if typ == "way" and "geometry" in el:
            if closed(el["geometry"]):
                rings.append(ring(el["geometry"]))
        elif typ == "relation":
            for m in el.get("members", []):
                if m.get("role") == "outer" and "geometry" in m and closed(m["geometry"]):
                    rings.append(ring(m["geometry"]))

        if "building" in t and rings:
            lv = num(t.get("building:levels"))
            h = num(t.get("height"))
            for r in rings:
                if len(r) < 3:
                    continue
                b = {"id": el["id"], "p": r}
                if lv:
                    b["lv"] = lv
                if h:
                    b["h"] = h
                kind = t.get("building")
                if kind and kind != "yes":
                    b["k"] = kind
                if t.get("name"):
                    b["n"] = t.get("name:he") or t["name"]
                buildings.append(b)
            if t.get("name") and rings[0]:
                c = rings[0]
                cx = sum(p[0] for p in c) / len(c); cz = sum(p[1] for p in c) / len(c)
                pois.append({"n": t.get("name:he") or t["name"], "p": [round(cx, 1), round(cz, 1)], "t": t.get("amenity") or "building"})
            continue

        if typ == "way" and "highway" in t and "geometry" in el:
            hw = t["highway"]
            if hw in ("proposed", "construction", "platform", "corridor", "elevator", "steps", "bus_stop"):
                continue
            pts = [xy(p["lat"], p["lon"]) for p in el["geometry"]]
            road = {"t": hw, "p": pts}
            nm = t.get("name:he") or t.get("name")
            if nm:
                road["n"] = nm
            if t.get("oneway") == "yes":
                road["o"] = 1
            if t.get("area") == "yes":
                continue
            roads.append(road)
            continue

        kind = area_kind(t)
        if kind and rings:
            nm = t.get("name:he") or t.get("name")
            for r in rings:
                areas.append({"t": kind, "p": r, **({"n": nm} if nm else {})})
            if t.get("name"):
                c = rings[0]
                cx = sum(p[0] for p in c) / len(c); cz = sum(p[1] for p in c) / len(c)
                pois.append({"n": t.get("name:he") or t["name"], "p": [round(cx, 1), round(cz, 1)], "t": kind})

    W = round((e - w) * kx, 1)
    H = round((n - s) * kz, 1)
    out = {
        "attribution": "© OpenStreetMap contributors (ODbL)",
        "source": "https://www.openstreetmap.org/copyright",
        "fetched": time.strftime("%Y-%m-%d"),
        "bbox": [round(s, 6), round(w, 6), round(n, 6), round(e, 6)],
        "center": [round(lat0, 6), round(lon0, 6)],
        "size": [W, H],
        "buildings": buildings,
        "roads": roads,
        "areas": areas,
        "trees": trees,
        "pois": pois,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    # שורה לכל פריט – קובץ קל יותר לקריאה ול-git
    for key in ("buildings", "roads", "areas", "pois"):
        text = text.replace(f'"{key}":[{{', f'"{key}":[\n{{')
    text = text.replace("},{", "},\n{")
    OUT.write_text(text + "\n", encoding="utf-8")
    print(f"נשמר {OUT.relative_to(ROOT)}: {len(buildings)} בניינים, {len(roads)} דרכים, "
          f"{len(areas)} אזורים, {len(trees)} עצים, {len(pois)} מקומות. גודל {W}×{H} מ'")


if __name__ == "__main__":
    main()
