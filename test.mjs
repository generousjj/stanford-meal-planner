import test from "node:test"; import assert from "node:assert"; import fs from "node:fs";
import * as P from "./site/planner.js";
const data = JSON.parse(fs.readFileSync(new URL("./site/data.json", import.meta.url)));
const H = data.hours, days = Object.keys(data.days).filter(d => P.plan(data, d, {}).meals.some(m => m.chosen)), day = days.find(d => ![0, 6].includes(P.weekday(d))) || days[0];
const chosen = p => p.meals.filter(m => m.chosen).flatMap(m => m.chosen.items.map(([d]) => d));
test("closed days stay closed even when a menu is posted", () => {
  for (const d of ["2026-12-31", "2027-01-01", "2027-03-22", "2027-06-10"]) assert.equal(P.hallHours(H, "Stern", d, "Lunch"), null);
  assert.equal(P.hallHours(H, "GerhardCasper", "2027-01-05", "Breakfast"), null); assert.equal(P.hallHours(H, "Branner", "2027-01-09", "Lunch"), null);
  assert.ok(P.hallHours(H, "Stern", "2027-01-05", "Lunch")); });
test("every diet setting is respected on every day", () => {
  const cases = [[{ avoid: ["pork"] }, d => !d.meat.includes("pork")], [{ diet: "vegan" }, d => d.veg === 2], [{ diet: "vegetarian" }, d => d.veg >= 1], [{ halal: true }, d => d.halal],
    [{ allergens: ["MILK"] }, d => d.allergensKnown && !d.allergens.includes("MILK")], [{ allergens: ["WHEAT", "EGG"] }, d => d.allergensKnown && !d.allergens.some(a => ["WHEAT", "EGG"].includes(a))]];
  for (const iso of days) for (const [s, ok] of cases) for (const m of P.plan(data, iso, s).meals) for (const r of m.ranked || []) for (const [d] of r.items) assert.ok(ok(d), `${JSON.stringify(s)} got ${d.name}`); });
test("a normal day lands near its targets", () => { for (const k of [1800, 2200, 2800, 3400]) { const t = P.plan(data, day, { kcal: k }).eaten.kcal; assert.ok(Math.abs(t / k - 1) < .15, `${k} -> ${t}`); } });
test("busy times move or remove a meal", () => { const wd = [P.weekday(day)], m = b => P.plan(data, day, { busy: b }).meals.find(m => m.meal === "Dinner").chosen;
  assert.ok(m([{ days: wd, start: "17:00", end: "18:30" }]).time >= 1110); assert.equal(m([{ days: wd, start: "16:30", end: "21:00" }]), null); });
test("a big meal never causes a tiny next one, and skipped meals don't pile up", () => {
  const d = data.dishes.find(d => d.n && d.role === "main"), big = P.plan(data, day, {}, { Breakfast: { items: [[d, 6]] }, Lunch: { items: [[d, 6]] } });
  assert.ok(big.meals[2].chosen.n.kcal > .72 * .7 * .4 * 2200 - 1);
  assert.ok(P.plan(data, day, {}, { Breakfast: { skipped: true }, Lunch: { skipped: true } }).meals[2].chosen.n.kcal <= 1.15 * 1.35 * .4 * 2200 + 1); });
test("portions read naturally", () => { for (const [u, q, e] of [["3/4 cup (one scoop)", 1.5, "1 1/4 cups"], ["2 eggs", 1.5, "3 eggs"], ["12 chips", 1.5, "18 chips"], ["1/2 cup", 1, "1/2 cup"], ["3-4 slices (4 oz)", 1.5, "5-6 slices (4 oz)"], ["1 1/4 cups", 1.5, "2 cups"]]) assert.equal(P.amount(u, q), e); });
test("estimates are physically consistent", () => { const i = k => data.nutrients.indexOf(k); for (const d of data.dishes) if (d.n) { const e = 4 * d.n[i("protein")] + 4 * d.n[i("carbs")] + 9 * d.n[i("fat")]; assert.ok(Math.abs(d.n[0] / e - 1) < .25, `${d.name} ${d.n[0]} vs ${e}`); } });
test("allergen names are matched whole", () => { for (const d of data.dishes) if (/shellfish/i.test(d.name)) assert.ok(d.allergens.includes("SHELLFISH")); assert.ok(data.dishes.some(d => d.allergens.includes("SHELLFISH") && !d.allergens.includes("FISH"))); });
