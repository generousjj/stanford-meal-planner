#!/usr/bin/env python3
"""Fetch Stanford R&DE dining menus into data/menus/YYYY-MM-DD.json (stdlib only).

The source is an ASP.NET form, not an API: each hall/day/meal is one postback, and the hidden
tokens must come from the previous response. One request at a time, 1 s apart; saved days are
not refetched unless --refresh is given.

    python3 ingest.py                  # every published day not already saved
    python3 ingest.py 2027-01-04       # just that day
"""
import datetime as dt, html, http.cookiejar, json, pathlib, re, sys, time, urllib.parse, urllib.request

URL = "https://rdeapps.stanford.edu/dininghallmenu/Menu.aspx"
OUT = pathlib.Path(__file__).parent / "data" / "menus"
F = {k: f"ctl00$MainContent$lst{v}" for k, v in
     dict(hall="Locations", day="Day", meal="MealType").items()}
MEALS = ("Breakfast", "Lunch", "Dinner")      # the form's "Brunch" is empty; brunch is filed as Lunch
DIET = {"clsGF_Row": "gluten-free", "clsVGN_Row": "vegan", "clsV_Row": "vegetarian", "clsHALAL_Row": "halal"}
DELAY = 1.0


def clean(s):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", s)).split())


def span(li, cls):
    m = re.search(rf'<span class="{cls}">(.*?)</span>\s*</div>', li, re.S)
    return clean(re.sub(r'<span class="clsSectionName[^"]*">.*?</span>', "", m[1], flags=re.S)) if m else ""


def parse(page):
    out = {}
    for m in re.finditer(r'<li[^>]*class="(clsMenuItem[^"]*)"[^>]*>(.*?)</li>', page, re.S):
        name = re.search(r'<h3[^>]*class="clsLabel_Name">(.*?)</h3>', m[2], re.S)
        if name:
            out.setdefault(clean(name[1]), {          # setdefault: some meals list every dish twice
                "name": clean(name[1]), "ingredients": span(m[2], "clsLabel_Ingredients"),
                "allergens": span(m[2], "clsLabel_Allergens"),
                "tags": sorted(v for k, v in DIET.items() if k in m[1])})
    return list(out.values())


class Form:
    def __init__(self):
        self.http = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.http.addheaders = [("User-Agent", "personal-meal-planner/1.0")]
        self.load(None)

    def load(self, data):
        time.sleep(DELAY)
        self.page = self.http.open(URL, data, timeout=45).read().decode("utf-8", "replace")
        self.tokens = {}
        for tag in re.findall(r"<input\b[^>]*>", self.page):
            a = dict(re.findall(r'([\w-]+)="([^"]*)"', tag))
            if a.get("name") and a.get("type") in ("hidden", "submit"):
                self.tokens[a["name"]] = html.unescape(a.get("value", ""))
        return self.page

    def options(self, field):
        m = re.search(rf'<select\b[^>]*name="{re.escape(F[field])}"[^>]*>(.*?)</select>', self.page, re.S)
        return [v for v in re.findall(r'value="([^"]*)"', m[1]) if v]

    def menu(self, hall, day, meal):
        want = {F["hall"]: hall, F["day"]: day, F["meal"]: meal}
        page = self.load(urllib.parse.urlencode({**self.tokens, **want, "__EVENTTARGET": "", "__EVENTARGUMENT": ""}).encode())
        for field, value in want.items():              # an error page must not read as "hall closed"
            sel = re.search(rf'name="{re.escape(field)}".*?<option[^>]*selected[^>]*value="([^"]*)"', page, re.S)
            if not sel or html.unescape(sel[1]) != value:
                raise RuntimeError(f"unexpected page for {hall} {day} {meal}")
        items = parse(page)
        if not items and re.search(r'<li[^>]*class="clsMenuItem', page):
            raise RuntimeError("menu markup changed: dishes present but none parsed")
        return items


def main(args):
    refresh = "--refresh" in args
    wanted = {a for a in args if not a.startswith("--")}
    form = Form()
    halls = form.options("hall")
    for day in form.options("day"):
        iso = dt.datetime.strptime(day, "%m/%d/%Y").date().isoformat()
        path = OUT / f"{iso}.json"
        if (wanted and iso not in wanted) or (path.exists() and not refresh):
            continue
        menus = {h: {m: form.menu(h, day, m) for m in MEALS} for h in halls}
        OUT.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"date": iso, "source": URL, "menus": menus,
                                    "fetched": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")}, indent=1))
        print(iso, {h: sum(map(len, v.values())) for h, v in menus.items()}, flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
