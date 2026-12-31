#!/usr/bin/env python3
"""Turn saved menus into site/data.json: each dish once, with its estimate, diet flags and where it's served."""
import datetime as dt, hashlib, html, json, pathlib, re, sys, urllib.request
from collections import Counter
from zoneinfo import ZoneInfo
import nutrition

HERE = pathlib.Path(__file__).parent
MEALS = ("Breakfast", "Lunch", "Dinner")
KEEP = ["kcal", "protein", "carbs", "fat", "fiber", "satfat", "sodium", "calcium", "iron", "potassium", "magnesium",
        "zinc", "vit_c", "vit_a", "vit_d", "b12", "folate", "omega3"]


def hours_fingerprint(url):
    """Hash of Stanford's posted hours, ignoring the weekly specials line. Changes mean hours.json needs a look."""
    req = urllib.request.Request(url, headers={"User-Agent": "student-meal-planner/1.0"})
    page = urllib.request.urlopen(req, timeout=45).read().decode("utf-8", "replace")
    text = html.unescape(re.sub(r"<[^>]+>", "\n", re.sub(r"<(script|style).*?</\1>", "", page, flags=re.S)))
    lines = [" ".join(x.split()) for x in text.splitlines() if x.strip()]
    start = next(i for i, x in enumerate(lines) if x == "Arrillaga Family Dining Commons")
    end = next(i for i, x in enumerate(lines) if x.startswith("Hours are subject to change"))
    keep = [x for x in lines[start:end] if re.search(r"\d[ap:. ]|day", x, re.I) and not re.search(r"^view ", x, re.I)]
    return hashlib.sha256("\n".join(keep).encode()).hexdigest()[:16]


def build(today, stale=False):
    H = json.loads((HERE / "data/hours.json").read_text()); db = nutrition.load()
    files = [f for f in sorted((HERE / "data/menus").glob("*.json"))]
    menus = {f.stem: json.loads(f.read_text()) for f in files}
    count, slots = Counter(), 0
    for m in menus.values():
        for h in m["menus"].values():
            for meal in ("Lunch", "Dinner"):
                slots += bool(h[meal]); count.update({d["name"] for d in h[meal]})
    index, dishes, days = {}, [], {}
    for iso, m in menus.items():
        if iso < today: continue
        days[iso] = {}
        for hall, meals in m["menus"].items():
            if hall not in H["halls"]: continue
            for meal in MEALS:
                ids = []
                for d in meals[meal]:
                    key = (d["name"], d["ingredients"], d["allergens"])      # same name can differ by hall
                    if key not in index:
                        index[key] = len(dishes); e = nutrition.estimate(d, db)
                        row = {"name": d["name"], "ing": d["ingredients"], **nutrition.flags(d), "standing": count[d["name"]] > slots / 3}
                        if e: row.update(role=e["role"], unit=e["unit"], g=round(e["grams"]), err=e["err"], bone=e["bone"],
                                         n=[round(e["n"][k], 2) for k in KEEP])
                        dishes.append(row)
                    ids.append(index[key])
                if ids: days[iso].setdefault(hall, {})[meal] = ids
    fetched = max(m["fetched"] for m in menus.values())
    return {"fetched": fetched, "hoursChecked": H["checked"], "hoursStale": stale, "nutrients": KEEP,
            "hours": {k: H[k] for k in ("service", "first_meal", "closures", "halls")}, "dishes": dishes, "days": days}


if __name__ == "__main__":
    today = dt.datetime.now(ZoneInfo("America/Los_Angeles")).date().isoformat()
    H = json.loads((HERE / "data/hours.json").read_text()); stale = False
    if "--check-hours" in sys.argv:
        try:
            now = hours_fingerprint(H["source"])
            if "--accept-hours" in sys.argv: H["fingerprint"] = now; (HERE / "data/hours.json").write_text(json.dumps(H, indent=1) + "\n")
            stale = now != H.get("fingerprint")
            if stale: print("::warning::Stanford's hours page changed. Update data/hours.json, then run: python3 build.py --check-hours --accept-hours")
        except Exception as e:       # hours check must never take the menus down
            print(f"::warning::Could not check hours: {e}")
    out = build(today, stale)
    if not any(out["days"].values()): raise SystemExit("No upcoming menus. Refusing to publish an empty site.")
    (HERE / "site/data.json").write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    est = sum("n" in d for d in out["dishes"]); print(f"{len(out['days'])} days, {len(out['dishes'])} dishes, {est} with estimates, hours stale: {stale}")
