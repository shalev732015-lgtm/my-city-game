#!/usr/bin/env python3
"""
"עדכן תמונות": סורק את תיקיות assets ומעדכן את places.json.

    python3 tools/update_images.py

מה הוא עושה:
1. לכל מבנה מיוחד (home, park-house, ramon, yehuda) – רושם אילו תמונות 1.jpg, 2.jpg... יש בתיקייה שלו.
2. assets/neighborhood – כל תמונה היא מקום. שם הקובץ = שם המקום.
   מקום חדש מקבל מיקום לפי השם ב-OpenStreetMap (data/osm.json). אם לא נמצא – ליד מרכז השכונה.
   מקום שהתמונה שלו נמחקה – יוצא מהרשימה. מקום קיים שומר על המיקום שלו (כדי לא לדרוס הזזה בעורך).
3. assets/satellite – אם יש map.jpg / map.png, רושם אותו.
4. מבנים מיוחדים שעוד לא קשורים לבניין אמיתי – מנסה לקשר לפי OpenStreetMap (בתי ספר לפי שם).

פרטיות: הסקריפט לעולם לא כותב כתובות או מספרי בתים.
"""
import json
import math
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLACES = ROOT / "places.json"
OSM = ROOT / "data" / "osm.json"
IMG_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif"}


def norm(s):
    s = unicodedata.normalize("NFC", s or "").lower()
    s = re.sub(r"[֑-ׇ]", "", s)          # ניקוד
    s = re.sub(r"[\"'״׳`]", "", s)
    s = re.sub(r"[-_.,()]", " ", s)
    s = re.sub(r"^(רחוב|רח|שדרות|שד)\s+", "", s.strip())
    return re.sub(r"\s+", " ", s).strip()


def numbered_images(folder):
    if not folder.exists():
        return []
    files = [f for f in folder.iterdir() if f.suffix.lower() in IMG_EXT and re.fullmatch(r"\d+", f.stem)]
    return [f.name for f in sorted(files, key=lambda f: int(f.stem))]


def signed_area(p):
    return sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) / 2


def point_in_poly(x, z, p):
    inside = False
    j = len(p) - 1
    for i in range(len(p)):
        xi, zi = p[i]; xj, zj = p[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            inside = not inside
        j = i
    return inside


def centroid(p):
    return sum(q[0] for q in p) / len(p), sum(q[1] for q in p) / len(p)


def main():
    places = json.loads(PLACES.read_text(encoding="utf-8"))
    osm = json.loads(OSM.read_text(encoding="utf-8")) if OSM.exists() else None
    W, H = (osm["size"] if osm else (places.get("worldWidth", 720),) * 2)
    to_uv = lambda x, z: (round(x / W + 0.5, 5), round(z / H + 0.5, 5))  # noqa: E731
    report = []

    # ---------- מועמדים לפי שם מ-OpenStreetMap ----------
    cands = []
    if osm:
        for p in osm.get("pois", []):
            cands.append((p["n"], p["p"][0], p["p"][1]))
        for r in osm.get("roads", []):
            if r.get("n") and len(r["p"]) > 1:
                m = r["p"][len(r["p"]) // 2]
                cands.append((r["n"], m[0], m[1]))
        for a in osm.get("areas", []):
            if a.get("n"):
                cands.append((a["n"], *centroid(a["p"])))

    def locate(name):
        q = norm(name)
        if not q:
            return None
        best, score = None, 0
        for n, x, z in cands:
            c = norm(n)
            if not c:
                continue
            if c == q:
                s = 100
            elif len(q) >= 3 and (q in c or c in q):
                s = 75
            else:
                qa, ca = set(q.split()), set(c.split())
                s = 60 * len(qa & ca) / max(len(qa), 1) if qa & ca else 0
            if s > score:
                best, score = (x, z, n), s
        return best if score >= 55 else None

    # ---------- מבנים מיוחדים: תמונות + קישור לבניין ----------
    specials = places.get("specials", [])
    for s in specials:
        folder = ROOT / s.get("folder", "")
        imgs = numbered_images(folder)
        if imgs != s.get("images"):
            report.append(f"{s['name']}: {len(imgs)} תמונות")
        s["images"] = imgs

    if osm:
        buildings = osm["buildings"]
        schools = [a for a in osm.get("areas", []) if a["t"] == "school" and a.get("n")]
        for s in specials:
            if s.get("type") != "school" or s.get("buildings"):
                continue
            key = {"ramon": "רמון", "yehuda": "יהודה"}.get(s["id"])
            if not key:
                continue
            match = [a for a in schools if key in a["n"].replace("אור יהודה", "")]
            if not match:
                continue
            area = max(match, key=lambda a: abs(signed_area(a["p"])))
            inside = [b["id"] for b in buildings if point_in_poly(*centroid(b["p"]), area["p"])]
            if inside:
                s["buildings"] = sorted(set(inside))
                cx, cz = centroid(area["p"])
                s["u"], s["v"] = to_uv(cx, cz)
                report.append(f"{s['name']} קושר ל-{len(inside)} בניינים ({area['n']})")

    # מרכז השכונה = הבית (אם יש), אחרת מרכז המפה
    home = next((s for s in specials if s["id"] == "home"), None)
    cu, cv = (home["u"], home["v"]) if home else (0.5, 0.5)

    # ---------- מקומות בשכונה ----------
    nb_dir = ROOT / "assets" / "neighborhood"
    files = sorted([f for f in nb_dir.iterdir() if f.suffix.lower() in IMG_EXT], key=lambda f: f.name) if nb_dir.exists() else []
    old = {n["file"]: n for n in places.get("neighborhood", [])}
    new_list = []
    unplaced = 0
    for f in files:
        rel = f"assets/neighborhood/{f.name}"
        name = re.sub(r"[_]+", " ", unicodedata.normalize("NFC", f.stem)).strip()
        if rel in old:
            entry = old[rel]
            entry["name"] = name
        else:
            hit = locate(name)
            if hit:
                u, v = to_uv(hit[0], hit[1])
                report.append(f"📍 {name} → נמצא ב-OSM ({hit[2]})")
            else:
                ang = unplaced * 2.4
                r = 0.012 + 0.006 * unplaced
                u, v = round(cu + math.cos(ang) * r, 5), round(cv + math.sin(ang) * r, 5)
                unplaced += 1
                report.append(f"📍 {name} → לא נמצא, הונח ליד מרכז השכונה (אפשר לגרור בעורך)")
            entry = {"name": name, "file": rel, "u": u, "v": v}
        new_list.append(entry)
    for gone in set(old) - {e["file"] for e in new_list}:
        report.append(f"🗑️ {old[gone]['name']} הוסר (התמונה נמחקה)")
    places["neighborhood"] = new_list

    # ---------- תצלום לווין ----------
    sat_dir = ROOT / "assets" / "satellite"
    sat = next((f for f in sorted(sat_dir.glob("map.*")) if f.suffix.lower() in IMG_EXT), None) if sat_dir.exists() else None
    cur = places.get("satellite") or {}
    if sat:
        cur["file"] = f"assets/satellite/{sat.name}"
        places["satellite"] = cur
    elif "file" in cur:
        del cur["file"]
        places["satellite"] = cur or None
        if not places["satellite"]:
            del places["satellite"]

    write_places(places)
    print("\n".join(report) or "אין שינויים בתמונות")
    print(f"✔ places.json עודכן: {len(new_list)} מקומות בשכונה, תצלום לווין: {'יש' if sat else 'אין'}")


def write_places(places):
    """כותב places.json – בית/עץ אחד בכל שורה, כמו העורך במשחק."""
    houses, trees = places.get("houses"), places.get("trees")
    tmp = dict(places)
    tmp["houses"], tmp["trees"] = "__H__", "__T__"
    text = json.dumps(tmp, ensure_ascii=False, indent=1)

    def rows(arr):
        if arr is None:
            return "null"
        if not arr:
            return "[]"
        return "[\n" + ",\n".join("  " + json.dumps(a, ensure_ascii=False, separators=(",", ":")) for a in arr) + "\n ]"

    text = text.replace('"__H__"', rows(houses)).replace('"__T__"', rows(trees))
    PLACES.write_text(text + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
