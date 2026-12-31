# Plateful

A free website that turns Stanford dining hall menus into full plates that fit your diet, targets and schedule.

Unofficial student project. Not affiliated with or endorsed by Stanford University.

## What it does

- Suggests a hall, dishes, portions and a time for each meal, with other plates to swap to.
- Filters by diet, meats, halal and allergens. A dish that might contain something you avoid is hidden.
- Works around classes, walking or biking distance, and hall hours.
- Replans the day when you eat something else or skip a meal.
- Keeps settings in the visitor's browser. There are no accounts, trackers or servers.

## What the numbers mean

Stanford's menu site lists ingredients and allergens, not calories or serving sizes. All nutrition is **estimated** from USDA foods with an error range. Dishes that can't be estimated are shown but never recommended. This is not medical or allergy advice: check labels and ask staff.

## How it works

| File | Job |
|---|---|
| `ingest.py` | Gets 7 days of menus from Stanford R&DE, one request per second |
| `nutrition.py` | Matches dishes to USDA foods and sets diet and allergen flags |
| `build.py` | Writes `site/data.json` |
| `site/` | The website. `planner.js` picks the plates in the browser |
| `.github/workflows/site.yml` | Runs all of this every morning and publishes to GitHub Pages |

Python and Node standard libraries only, nothing to install.

```
python3 ingest.py && python3 build.py && node --test test.mjs
python3 -m http.server -d site
```

## Upkeep

- **Hours** are in `data/hours.json`, entered by hand. The site shows a warning when Stanford's hours page changes. Update the file, then run `python3 build.py --check-hours --accept-hours`.
- **New dishes** without an estimate can be added to `RULES` in `nutrition.py`.
- **Menu access:** the menu site's robots.txt disallows crawlers. Get R&DE's permission before running your own copy, and keep the request rate low.
