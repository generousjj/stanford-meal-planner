// Ranks whole plates for each open dining hall. No page code here, so it runs in the browser and in tests.
export const MEALS = ["Breakfast", "Lunch", "Dinner"];
const PREFER = { Breakfast: 495, Lunch: 720, Dinner: 1080 };           // minutes after midnight
const SHARE = { Breakfast: .25, Lunch: .35, Dinner: .40, Snack: .12 };
export const DAILY = { calcium: 1000, iron: 18, potassium: 3400, magnesium: 400, zinc: 11, vit_c: 90, vit_a: 900, vit_d: 15, b12: 2.4, folate: 400, omega3: .25 };
const GOALS = {                                                        // weights; walk = points lost per minute of travel
  best: { kcal: 22, protein: 24, fiber: 14, micro: 16, filling: 10, pref: 14, walk: .8 },
  protein: { kcal: 20, protein: 40, fiber: 10, micro: 10, filling: 8, pref: 12, walk: .8 },
  convenient: { kcal: 20, protein: 22, fiber: 12, micro: 10, filling: 8, pref: 12, walk: 3 },
  filling: { kcal: 20, protein: 22, fiber: 18, micro: 8, filling: 26, pref: 6, walk: .8 },
  nutrients: { kcal: 18, protein: 18, fiber: 12, micro: 38, filling: 6, pref: 8, walk: .8 } };
export const DEFAULTS = { kcal: 2200, protein: 100, fiber: 30, meals: ["Breakfast", "Lunch", "Dinner"], snack: false, goal: "best",
  avoid: [], allergens: [], diet: "any", halal: false, prefer: [], favorites: [], travel: "walk", from: null, busy: [], numbers: true };

export const mins = t => +t.slice(0, 2) * 60 + +t.slice(3);
export const clock = m => `${(Math.floor(m / 60) + 11) % 12 + 1}:${String(m % 60).padStart(2, "0")} ${m < 720 ? "am" : "pm"}`;
export const weekday = iso => new Date(iso + "T12:00:00Z").getUTCDay();      // 0 = Sunday

export function travel(a, b, mode) {       // straight line x 1.3 for real paths; biking adds 2 min to park
  if (!a) return 0;
  const dy = (a[0] - b[0]) * 111000, dx = (a[1] - b[1]) * 111000 * Math.cos(a[0] * Math.PI / 180), d = Math.hypot(dx, dy) * 1.3;
  return Math.ceil(mode === "bike" ? d / 230 + 2 : d / 80);
}

export function hallHours(H, hall, iso, meal) {     // a posted menu does not mean a hall is open
  if (!H.halls[hall] || !H.service.some(([a, b]) => a <= iso && iso <= b)) return null;
  if (H.closures.some(c => c.halls.includes(hall) && c.from <= iso && iso <= c.to)) return null;
  const [d, m] = H.first_meal[hall].split(" ");
  if (iso < d || (iso === d && MEALS.indexOf(meal) < MEALS.indexOf(m))) return null;
  return H.halls[hall][[0, 6].includes(weekday(iso)) ? "weekend" : "weekday"][meal] || null;
}

export function slot(open, at, meal, busy, s, now = 0, stay = 35) {
  const [lo, hi] = open.map(mins), go = travel(s.from, at, s.travel); let best = null;
  for (let t = Math.max(lo, Math.ceil((now + go) / 5) * 5); t <= hi - 20; t += 5)
    if (!busy.some(b => mins(b.start) < t + stay + go && mins(b.end) > t - go))
      if (best === null || Math.abs(t - PREFER[meal]) < Math.abs(best - PREFER[meal])) best = t;
  return best === null ? null : { at: best, go };
}

export function allowed(d, s) {     // "might contain" counts as contains
  if (s.avoid.some(m => d.meat.includes(m)) || (s.diet === "vegetarian" && d.veg < 1) || (s.diet === "vegan" && d.veg < 2) || (s.halal && !d.halal)) return false;
  return !s.allergens.length || (d.allergensKnown && !s.allergens.some(a => d.allergens.includes(a)));
}

const whole = /burger|patty|sandwich|burrito|waffle|1\/2 piece|pancakes|^1 open/;
const sizes = (d, all) => whole.test(d.unit) ? (d.role === "main" ? [1] : [1, 2]) : all;

export function amount(unit, q) {       // "3/4 cup (one scoop)" x 2 -> "1 1/2 cups"
  let m = unit.match(/^(\d+)-(\d+) (.*)/);
  if (m) return q === 1 ? unit : `${Math.round(m[1] * q)}-${Math.round(m[2] * q)} ${m[3]}`;
  m = unit.match(/^(?:(\d+)(?!\/) )?(?:(\d+)\/(\d+) )?(.*)/);
  if (q === 1 || !(m[1] || m[2])) return unit;
  const v = Math.round((+(m[1] || 0) + (m[2] ? m[2] / m[3] : 0)) * q * 4) / 4;
  let rest = m[4].replace(/ \((one|2 l|6-7|5-6|about)[^)]*\)/, "");
  if (v > 1) rest = rest.replace(/^(palm-sized portion|cup|piece|fillet|slice|slab|waffle|patty|bowl)\b/, x => x === "patty" ? "patties" : x + "s");
  return [v >= 1 ? Math.floor(v) : "", { .25: "1/4", .5: "1/2", .75: "3/4" }[v % 1] || "", rest].filter(Boolean).join(" ");
}

export function total(items, keys) {
  const n = Object.fromEntries(keys.map(k => [k, 0]));
  for (const [d, q] of items) keys.forEach((k, i) => n[k] += (d.n[i] || 0) * q);
  return n;
}

function* plates(dishes) {      // a main, usually a starch, one or two vegetables (or fruit), maybe a side
  const by = r => dishes.filter(d => d.role === r), pick = (r, qs) => by(r).flatMap(d => sizes(d, qs).map(q => [[d, q]]));
  let mains = pick("main", [1, 1.5]); const sides = by("side");
  if (!mains.length) mains = sides.flatMap(d => [1, 2].map(q => [[d, q]]));
  const starch = [[], ...pick("starch", [.5, 1, 1.5])], g = by("veg").length ? by("veg") : by("fruit"), veg = g.flatMap(d => [[[d, 1]], [[d, 1.5]]]);
  g.forEach((a, i) => g.slice(i + 1).forEach(b => veg.push([[a, 1], [b, 1]])));
  if (!veg.length) veg.push([]);
  for (const m of mains) for (const c of starch) for (const v of veg) for (const x of [[], ...sides.filter(d => d !== m[0][0]).map(d => [[d, 1]])]) yield [...m, ...c, ...v, ...x];
}

function score(items, n, goal, need, s, seen, w) {
  const part = k => goal[k] > 0 ? Math.min(1, n[k] / goal[k]) : 1, main = items[0][0], micro = Object.keys(DAILY);
  const grams = items.reduce((a, [d, q]) => a + d.g * q, 0), clamp = x => Math.max(0, Math.min(1, x));
  const liked = !s.prefer.length ? .6 : s.prefer.some(p => p === "plant" ? main.veg : main.meat.includes(p)) ? 1 : .45;
  const p = { kcal: clamp(1 - Math.abs(n.kcal - goal.kcal) / (.35 * goal.kcal)), protein: part("protein"), fiber: part("fiber"),
    micro: micro.reduce((a, k) => a + Math.min(1, n[k] / need[k]), 0) / micro.length, filling: clamp((2 - n.kcal / grams) / 1.2),
    pref: clamp(liked - .5 * seen.has(main.name) - .1 * main.bone - .3 * main.standing) };
  let v = Object.keys(p).reduce((a, k) => a + w[k] * p[k], 0);
  v -= 10 * Math.max(0, n.satfat * 9 / n.kcal - .10) / .10;             // saturated fat above 10% of calories
  v -= 6 * Math.max(0, n.sodium / 1000 - 1);                            // sodium above about 1 g in one meal
  v -= 12 * items.reduce((a, [d, q]) => a + d.n[0] * q * d.err, 0) / n.kcal;
  return v - 6 * items.filter(([d]) => seen.has(d.name)).length;        // variety within the day
}

export function dishesAt(data, iso, hall, meal) { return (data.days[iso]?.[hall]?.[meal] || []).map(i => data.dishes[i]); }

// Best plates for one meal, best hall first. `left` = share of the day still to eat, this meal included.
export function rank(data, iso, meal, s, eaten, left, seen, now = 0, perHall = 2, low = .72) {
  const f = SHARE[meal] / left, goal = {}, norm = SHARE[meal] / s._all, need = {}, out = [];
  for (const k of ["kcal", "protein", "fiber"]) goal[k] = Math.min(Math.max(0, s[k] - (eaten[k] || 0)) * f, s[k] * norm * 1.35);   // never the whole day on one plate
  goal.kcal = Math.max(goal.kcal, s.kcal * norm * .7);                  // and never a tiny meal to make up for a big one
  goal.protein = Math.max(goal.protein, 20) * (s.goal === "protein" ? 1.5 : 1);
  for (const k in DAILY) need[k] = Math.max(DAILY[k] * .15, (DAILY[k] - (eaten[k] || 0)) * f) * (s.goal === "nutrients" ? 1.6 : 1);
  const busy = s.busy.filter(b => b.days.includes(weekday(iso))), w = GOALS[s.goal];
  for (const hall in data.hours.halls) {
    const h = data.hours.halls[hall], open = hallHours(data.hours, hall, iso, meal); if (!open) continue;
    const when = slot(open, h.at, meal, busy, s, now); if (!when) continue;
    const list = dishesAt(data, iso, hall, meal).filter(d => d.n && allowed(d, s) && (!/gluten.free/i.test(d.name) || s.allergens.includes("WHEAT")));
    const best = new Map();
    for (const items of plates(list)) {
      const kcal = items.reduce((a, [d, q]) => a + d.n[0] * q, 0);
      if (kcal < low * goal.kcal || kcal > 1.15 * goal.kcal) continue;
      const n = total(items, data.nutrients), v = score(items, n, goal, need, s, seen, w), key = items[0][0].name;
      if (!best.has(key) || best.get(key).v < v) best.set(key, { v, n, items });
    }
    for (const b of [...best.values()].sort((a, b) => b.v - a.v).slice(0, perHall))
      out.push({ hall, name: h.name, meal, open, time: when.at, go: when.go, n: b.n, items: b.items,
        err: b.items.reduce((a, [d, q]) => a + d.n[0] * q * d.err, 0) / b.n.kcal,
        score: b.v - w.walk * when.go + (s.favorites.includes(hall) ? 6 : 0) });
  }
  // Strict diets can have few full-size plates, so allow lighter ones before giving up.
  if (out.length < 4 && low > .5) return rank(data, iso, meal, s, eaten, left, seen, now, perHall, .45);
  return out.sort((a, b) => b.score - a.score);
}

// log[meal] = { items: [[dish, servings]] } eaten, { skipped: true }, or { pick: "Hall|Main dish" } to pin another plate.
export function plan(data, iso, settings, log = {}, now = 0) {
  const s = { ...DEFAULTS, ...settings }, eaten = {}, seen = new Set(), meals = [];
  const bump = (n) => { for (const k in n) eaten[k] = (eaten[k] || 0) + n[k]; };
  const isOpen = m => Object.keys(data.hours.halls).some(h => hallHours(data.hours, h, iso, m) && dishesAt(data, iso, h, m).length);
  const want = MEALS.filter(m => (s.meals.includes(m) || log[m]?.items) && (isOpen(m) || log[m]?.items));
  const extra = s.snack ? SHARE.Snack : 0; s._all = want.reduce((a, m) => a + SHARE[m], extra);
  for (const m of want) if (log[m]?.items?.length) bump(total(log[m].items, data.nutrients));
  const open = want.filter(m => !log[m]?.items && !log[m]?.skipped);
  for (const m of want) {
    if (log[m]?.items) { log[m].items.forEach(([d]) => seen.add(d.name)); meals.push({ meal: m, eaten: log[m].items, n: total(log[m].items, data.nutrients) }); continue; }
    if (log[m]?.skipped) { meals.push({ meal: m, skipped: true }); continue; }
    const left = open.slice(open.indexOf(m)).reduce((a, x) => a + SHARE[x], extra);
    const ranked = rank(data, iso, m, s, eaten, left, seen, now), pin = log[m]?.pick;
    const chosen = ranked.find(r => `${r.hall}|${r.items[0][0].name}` === pin) || ranked[0] || null;
    if (chosen) { bump(chosen.n); chosen.items.forEach(([d]) => seen.add(d.name)); }
    meals.push({ meal: m, ranked, chosen });
  }
  return { meals, eaten, settings: s, snackKcal: s.snack ? Math.max(0, Math.round((s.kcal - (eaten.kcal || 0)) / 10) * 10) : 0 };
}
