// Small client for the interface Cronometer's own mobile app uses. Unofficial, so it can change without notice.
// Request shapes follow rwestergren/cronometer-api-mcp (MIT, Copyright (c) 2026 Randy Westergren).
const APP = { api: 3, os: "Android", build: "2807", flavour: "free" };
const MACROS = { kcal: 208, protein: 203, fat: 204, carbs: 205, fiber: 291, sodium: 307, satfat: 606 };
// Micronutrient ids and units come from the account's own catalog. Value: [name pattern, our unit].
const MICROS = { calcium: [/^calcium\b/i, "mg"], iron: [/^iron\b/i, "mg"], potassium: [/^potassium\b/i, "mg"], magnesium: [/^magnesium\b/i, "mg"], zinc: [/^zinc\b/i, "mg"],
  vit_c: [/^vitamin c\b/i, "mg"], vit_a: [/^vitamin a\b/i, "mcg"], vit_d: [/^vitamin d\b/i, "mcg"], b12: [/^(vitamin )?b12\b/i, "mcg"], folate: [/^folate\b/i, "mcg"] };
const GROUPS = ["Uncategorized", "Breakfast", "Lunch", "Dinner", "Snacks", "Group 6", "Group 7", "Group 8"];
const HOURS = { Breakfast: "8:30:0", Lunch: "12:30:0", Dinner: "18:30:0", Snack: "15:30:0" };
export class CronometerError extends Error {}

const round = x => Math.round(x * 100) / 100;
const dayFmt = iso => iso.split("-").map(Number).join("-");           // Cronometer wants 2027-1-4
const GRAMS = { g: 1, mg: 1e-3, mcg: 1e-6, "µg": 1e-6, "μg": 1e-6, ug: 1e-6 };
export function convert(v, from, to, key) {
  if (/^iu$/i.test(to || "")) return key === "vit_d" ? v * 40 : null;  // only vitamin D converts safely
  const a = GRAMS[from], b = GRAMS[String(to || "").toLowerCase()]; return a && b ? v * a / b : null;
}

export async function totp(secret, now = Date.now()) {
  let bits = ""; for (const c of secret.replace(/[\s=]/g, "").toUpperCase()) { const i = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c); if (i < 0) throw new CronometerError("CRONOMETER_TOTP_SECRET isn't a valid key"); bits += i.toString(2).padStart(5, "0"); }
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(bits.match(/.{8}/g), b => parseInt(b, 2)), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const msg = new DataView(new ArrayBuffer(8)); msg.setBigUint64(0, BigInt(Math.floor(now / 30000)));
  const h = new DataView(await crypto.subtle.sign("HMAC", key, msg)); return String((h.getUint32(h.getUint8(19) & 15) & 0x7fffffff) % 1e6).padStart(6, "0");
}

export class Cronometer {
  constructor(env) { this.env = env; this.kv = env.OAUTH_KV; this.base = env.CRONOMETER_URL || "https://mobile.cronometer.com"; }

  async login() {
    const { CRONOMETER_USERNAME: email, CRONOMETER_PASSWORD: password, CRONOMETER_TOTP_SECRET: key } = this.env;
    if (!email || !password) throw new CronometerError("Add CRONOMETER_USERNAME and CRONOMETER_PASSWORD to this Worker's secrets in Cloudflare.");
    if (await this.kv.get("cm:wait")) throw new CronometerError("Cronometer refused the last sign-in. Check the login in Cloudflare, then try again in 10 minutes.");
    const r = await fetch(this.base + "/api/v2/login", { method: "POST", headers: this.headers(), body: JSON.stringify({
      email, password, timezone: null,                                 // null: anything else would overwrite the account's time zone
      userCode: key ? await totp(key) : null, build: "4.48.2 b2807-a", device: "Android 14 (SDK 34), Google Pixel 6 Pro", firebaseToken: "",
      features: { food_search_config: '{"newSearch": true, "newSpellcheck": true}', use_gpt_autofill: "true" }, auth: { userId: null, token: null, ...APP }, lastSeen: 0, config: { call_version: 2 } }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.sessionKey) {
      await this.kv.put("cm:wait", "1", { expirationTtl: 600 });       // stops repeated bad logins from locking the account
      throw new CronometerError(d.error === "TOTP_CODE_REQUIRED" ? "This account uses two-factor sign-in. Add CRONOMETER_TOTP_SECRET in Cloudflare." : `Cronometer didn't accept the sign-in (${r.status}).`);
    }
    this.s = { id: d.id, token: d.sessionKey, tz: d.timezone || "America/Los_Angeles", who: email }; await this.kv.put("cm:session", JSON.stringify(this.s), { expirationTtl: 2592000 });
  }
  headers() { return { "user-agent": "Dart/3.9 (dart:io)", "content-type": "text/plain; charset=utf-8" }; }
  async session() { if (!this.s) { const s = await this.kv.get("cm:session", "json"); if (s?.who === this.env.CRONOMETER_USERNAME) this.s = s; else await this.login(); } return this.s; }

  async call(path, body = {}, version = 1, retried = false) {
    const s = await this.session();
    const r = await fetch(`${this.base}/api/v2/${path}`, { method: "POST", headers: this.headers(), body: JSON.stringify({ config: { call_version: version }, lastSeen: 0, ...body, auth: { userId: s.id, token: s.token, ...APP } }) });
    const d = r.ok ? await r.json().catch(() => null) : null, bad = [401, 403].includes(r.status) || /^FAIL/.test(d?.result || "");
    if (bad && !retried) { await this.login(); return this.call(path, body, version, true); }
    if (!d || bad) throw new CronometerError(`Cronometer refused ${path} (${r.status}${d?.error ? ": " + String(d.error).slice(0, 120) : ""}).`); return d;
  }

  async prefs() { return this._prefs ??= Object.assign({}, ...((await this.call("get_profile")).prefs || [])); }
  async groupFor(meal) {
    const p = await this.prefs(), want = { Snack: ["snack", "snacks"] }[meal] || [meal.toLowerCase()];
    const i = GROUPS.findIndex((name, n) => { const k = `DG0${n + 1}`; return String(p[k + "ON"] ?? n < 5).toLowerCase() === "true" && want.includes(String(p[k] ?? name).trim().toLowerCase()); });
    return i < 0 ? 0 : i;
  }
  async catalog() {
    let c = await this.kv.get("cm:catalog", "json");
    if (!c) { const all = (await this.call("get_nutrients", { day: dayFmt(await this.today()) })).nutrients || []; c = {};
      for (const k in MICROS) { const n = all.find(x => MICROS[k][0].test(x.name || "")); if (n) c[k] = { id: n.id, unit: n.unit }; }
      if (Object.keys(c).length) await this.kv.put("cm:catalog", JSON.stringify(c), { expirationTtl: 2592000 }); }
    return c;
  }
  async local() { const { tz } = await this.session(), p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(new Date()).map(x => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, time: `${+p.hour}:${+p.minute}:${+p.second}` }; }
  async today() { return (await this.local()).day; }

  async foodId(f) {                                                    // one custom food per distinct dish, reused after that
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([f.name, f.serving, f.grams, f.nutrients]))))].slice(0, 16).map(b => b.toString(16).padStart(2, "0")).join("");
    const key = "cm:food:" + hash, known = await this.kv.get(key); if (known) return +known;
    const per100 = 100 / f.grams, n = f.nutrients, v = k => round((+n[k] || 0) * per100), nutrients = Object.entries(MACROS).map(([k, id]) => ({ id, amount: v(k) }));
    nutrients.push({ id: -203, amount: v("protein") }, { id: -204, amount: v("fat") }, { id: -205, amount: v("carbs") }, { id: -221, amount: 0 }, { id: -1205, amount: round(Math.max(0, (+n.carbs || 0) - (+n.fiber || 0)) * per100) });
    const cat = await this.catalog().catch(() => ({}));
    for (const k in cat) if (n[k] != null) { const x = convert(+n[k] * per100, MICROS[k][1], cat[k].unit, k); if (x != null) nutrients.push({ id: cat[k].id, amount: round(x) }); }
    const m = (name, value) => ({ id: 0, name, value, amount: 1, type: "Weight" });
    const d = await this.call("add_food", { data: { id: 0, name: f.name, category: 0, owner: null, retired: null, source: null, defaultMeasureId: 0, comments: null, alternateId: null, measures: [m(f.serving, f.grams), m("g", 1), m("oz", 28.3495231)], labelType: "AMERICAN_2016", nutrients, properties: {}, foodTags: [], barcodes: [] } });
    if (!d.id) throw new CronometerError("Cronometer didn't save the food."); await this.kv.put(key, String(d.id)); return d.id;
  }
  async log(date, meal, foods) {
    const group = await this.groupFor(meal), now = await this.local(), s = await this.session(), out = [];
    for (const f of foods) try {
      const foodId = await this.foodId(f), d = await this.call("add_serving", { serving: { order: (group << 16) | 1, day: dayFmt(date), time: date === now.day ? now.time : HOURS[meal], offset: null, source: null, userId: s.id, servingId: null, type: "Serving", foodId, measureId: 0, grams: round(f.grams * f.servings), translationId: 0 } }, 2);
      if (!d.id) throw new CronometerError("Cronometer didn't confirm the entry."); out.push({ name: f.name, saved: true, serving_id: String(d.id) });
    } catch (e) { out.push({ name: f.name, saved: false, error: e instanceof CronometerError ? e.message : "Couldn't reach Cronometer. Check the diary before trying again." }); }
    return out;
  }
  async entries(date) { return (await this.call("get_diary", { day: dayFmt(date) })).diary || []; }
  async change(date, id, grams) {
    const e = (await this.entries(date)).find(x => String(x.servingId) === id); if (!e) throw new CronometerError("That entry isn't in Cronometer any more.");
    await this.call("edit_serving", { serving: { ...e, grams: round(grams) } }, 2); return { changed: true };
  }
  async remove(date, ids) {
    const found = (await this.entries(date)).filter(x => x.servingId != null && ids.includes(String(x.servingId))); if (!found.length) return { removed: [] };
    const s = await this.session(), r = await fetch(`${this.base}/api/v3/user/${s.id}/diary-entries`, { method: "DELETE", headers: { "user-agent": "Dart/3.9 (dart:io)", "content-type": "application/json; charset=utf-8", "x-crono-session": s.token, "x-crono-app-os": "android", "x-crono-app-build-number": "2807", "x-crono-app-version": "4.48.2" },
      body: JSON.stringify({ diaryEntries: found.map(e => ({ ...e, ...(e.meta && typeof e.meta === "object" ? { meta: JSON.stringify(e.meta) } : {}) })) }) });
    if (r.status !== 204) throw new CronometerError(`Cronometer refused the removal (${r.status}).`); return { removed: found.map(e => String(e.servingId)) };
  }
  async day(date) {
    const ids = (await this.entries(date)).filter(e => e.servingId != null).map(e => e.servingId);
    const d = await this.call("get_nutrition_scores", { startDay: "1900-1-1", endDay: "1900-1-1", servingIds: ids, supplements: "true" }), all = (d.scores || []).find(c => c.title === "All Targets")?.components || [], get = id => all.find(c => c.nutrientId === id)?.amount ?? null;
    return { date, entries: ids.length, totals: Object.fromEntries(Object.entries(MACROS).map(([k, id]) => [k, get(id)])) };
  }
  async profile() {
    const rows = (await this.call("get_targets")).targets || [], row = id => { const r = rows.find(x => x.id === id); return r ? { min: r.min ?? null, max: r.max ?? null } : null; }, p = await this.prefs();
    let weights = []; try {
      const w = ((await this.call("get_metrics")).metrics || []).find(m => /^weight$/i.test(m.name)), lb = w?.units.find(u => /lb|pound/i.test(u.name)), u = lb || w?.units.find(x => /kg|kilo/i.test(x.name)), end = await this.today(), start = new Date(Date.parse(end) - 35 * 864e5).toISOString().slice(0, 10);
      if (u) weights = ((await this.call("get_biometrics", { metricId: w.id, unitId: u.id, start: dayFmt(start), end: dayFmt(end) })).data || []).map(x => ({ date: x.day, lb: Math.round(x.value * (lb ? 1 : 2.20462) * 10) / 10 }));
    } catch { /* weight is optional */ }
    return { timezone: (await this.session()).tz, targets: { kcal: row(208), protein: row(203), fiber: row(291) }, weight_goal_per_week: p.weightGoal ?? null, weight_unit: p.weightUnit ?? null, weights };
  }
}
