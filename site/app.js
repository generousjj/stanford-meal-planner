import * as P from "./planner.js";
const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } };
const NAMES = { calcium: "Calcium", iron: "Iron", potassium: "Potassium", magnesium: "Magnesium", zinc: "Zinc", vit_c: "Vitamin C", vit_a: "Vitamin A", vit_d: "Vitamin D", b12: "Vitamin B12", folate: "Folate", omega3: "Omega-3" };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], fresh = { ...P.DEFAULTS, near: "" };
let data, day, last, S = { ...fresh, ...load("plateful-settings", {}) }, L = load("plateful-log", {}), newDays = [1, 3], draft;

const pacific = () => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value])); return { iso: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute }; };
const nowFor = iso => { const n = pacific(); return n.iso === iso ? n.min : 0; };
const label = (iso, long) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: long ? "long" : "short", month: long ? "long" : "short", day: "numeric" });
const mealName = (m, iso) => m === "Lunch" && [0, 6].includes(P.weekday(iso)) ? "Brunch" : m;
const settings = () => ({ ...S, from: S.near === "me" ? S.from : data.hours.halls[S.near]?.at || null });
// Saved logs hold dish names, so they survive the daily data refresh.
const logFor = iso => Object.fromEntries(Object.entries(L[iso] || {}).map(([m, v]) => [m, v.ate ? { items: v.ate.map(([n, q, h]) => [(h && P.dishesAt(data, iso, h, m).find(d => d.name === n && d.n)) || data.dishes.find(d => d.name === n && d.n), q]).filter(x => x[0]) } : v]));
const setLog = (m, v) => { L = { ...Object.fromEntries(Object.entries(L).filter(([d]) => d >= pacific().iso)), [day]: { ...(L[day] || {}), [m]: v } }; if (!v) delete L[day][m]; save("plateful-log", L); render(); };

function plate(items) {
  const sum = items.reduce((a, [d, q]) => a + d.g * q, 0); let a = -Math.PI / 2, out = "";
  const at = t => `${(130 + 86 * Math.cos(t)).toFixed(1)} ${(130 + 86 * Math.sin(t)).toFixed(1)}`;
  for (const [d, q] of items) { const b = a + Math.min(.9999, d.g * q / sum) * 2 * Math.PI; out += `<path d="M130 130L${at(a)}A86 86 0 ${b - a > Math.PI ? 1 : 0} 1 ${at(b)}Z" fill="var(--${d.role})" stroke="var(--plate)" stroke-width="7" stroke-linejoin="round"/>`; a = b; }
  return `<svg viewBox="0 0 260 260" aria-hidden="true"><ellipse cx="136" cy="140" rx="120" ry="118" opacity=".16"/><circle cx="130" cy="130" r="120" fill="var(--plate)"/><circle cx="130" cy="130" r="97" fill="none" stroke="#000" stroke-opacity=".09" stroke-width="2"/>${out}</svg>`;
}
const list = items => `<ul class="items">${items.map(([d, q]) => `<li style="--c:var(--${d.role})"><b>${esc(d.name)}</b><br><span class="sm">${esc(P.amount(d.unit, q))}</span></li>`).join("")}</ul>`;
const facts = (n, err) => S.numbers ? `<p class="sm">About ${Math.round(n.kcal / 10) * 10} calories${err ? ` (±${Math.round(err * 100)}%)` : ""}, ${Math.round(n.protein)} g protein, ${Math.round(n.carbs)} g carbs, ${Math.round(n.fat)} g fat, ${Math.round(n.fiber)} g fiber</p>` : "";

function mealCard(m) {
  const name = mealName(m.meal, day), id = m.meal;
  if (m.eaten) return `<section>${plate(m.eaten)}<h2>${name} <small>you ate this</small></h2>${facts(m.n)}${list(m.eaten)}<div class="acts"><button data-log="${id}">Edit</button><button data-undo="${id}">Undo</button></div></section>`;
  if (m.skipped) return `<section><h2>${name} <small>skipped</small></h2><p>That's fine. Your other meals got a little bigger, not huge.</p><div class="acts"><button data-undo="${id}">Undo</button></div></section>`;
  if (!m.chosen) return `<section><h2>${name}</h2><p>${m.over ? "This meal has finished for today." : "Nothing open fits your diet and schedule. Try a grab-and-go café, or loosen a setting."}</p><div class="acts"><button data-log="${id}">I ate something</button></div></section>`;
  const c = m.chosen, key = r => `${r.hall}|${r.items[0][0].name}`;
  return `<section>${plate(c.items)}<h2>${name} at ${esc(c.name)}</h2><p class="where">${P.clock(c.time)}, open until ${P.clock(P.mins(c.open[1]))}${c.go ? `, ${c.go} min ${S.travel === "bike" ? "bike" : "walk"}` : ""}</p>${facts(c.n, c.err)}${list(c.items)}
  <div class="acts"><label class="sm">Swap this plate<select id="pick-${id}" data-pick="${id}">${m.ranked.map(r => `<option value="${esc(key(r))}"${r === c ? " selected" : ""}>${esc(r.name)}: ${esc(r.items[0][0].name)}</option>`).join("")}</select></label><button data-ate="${id}">I ate this</button><button data-log="${id}">Something else</button><button data-skip="${id}">Skip</button></div></section>`;
}

function render() {
  const now = nowFor(day), p = last = P.plan(data, day, settings(), logFor(day), now), planned = p.meals.filter(m => m.chosen || m.eaten);
  p.meals.forEach(m => m.over = now && !Object.keys(data.hours.halls).some(h => { const o = P.hallHours(data.hours, h, day, m.meal); return o && P.mins(o[1]) - 20 > now; }));
  const openDay = P.MEALS.some(m => Object.keys(data.hours.halls).some(h => P.hallHours(data.hours, h, day, m)));
  $("days").innerHTML = Object.keys(data.days).filter(d => d >= pacific().iso).map(d => `<button data-day="${d}" aria-current="${d === day}">${d === pacific().iso ? "Today" : label(d)}</button>`).join("");
  $("title").textContent = !openDay ? `Dining halls are closed ${label(day, true)}` : planned.length ? `${day === pacific().iso ? "Today's" : label(day, true).split(",")[0] + "'s"} plates, picked for you` : `No plates fit on ${label(day, true)}`;
  $("meals").innerHTML = p.meals.map(mealCard).join("");
  const old = (Date.now() - Date.parse(data.fetched)) / 36e5 > 60, note = old ? `These menus are from ${new Date(data.fetched).toLocaleDateString()}, so they may be out of date.` : data.hoursStale ? "Stanford recently changed its hours page. Check a hall's hours before you go." : "";
  $("note").hidden = !note; $("note").textContent = note;
  const n = p.eaten, st = p.settings, num = (v, t) => `<div><b>${v}</b>${t}</div>`;
  $("nums").innerHTML = !planned.length ? "<p>Your totals show up once a meal is planned.</p>" : S.numbers ? num(Math.round(n.kcal / 10) * 10, `of ${st.kcal} calories`) + num(Math.round(n.protein) + " g", `of ${st.protein} g protein`) + num(Math.round(n.fiber) + " g", `of ${st.fiber} g fiber`) + num(Math.round(n.carbs) + " g", "carbs") + num(Math.round(n.fat) + " g", "fat") + num(Math.round(n.sodium / 100) * 100 + " mg", "sodium, likely more") : "<p>Numbers are off. Your plates still balance protein, vegetables and variety.</p>";
  $("snack").innerHTML = p.snackKcal > 80 && planned.length ? p.snackKcal > 500 ? "<p><b>Today looks light.</b> Have a snack or two, or go back for seconds if you're hungry.</p>" : `<p><b>Snack:</b> there's room for one${S.numbers ? `, about ${p.snackKcal} calories` : ""}. Fruit with yogurt, nuts or toast works well.</p>` : "";
  $("bars").innerHTML = planned.length ? Object.keys(P.DAILY).map(k => [NAMES[k], Math.round((n[k] || 0) / P.DAILY[k] * 100)]).sort((a, b) => a[1] - b[1]).map(([k, v]) => `<div class="bar"><span>${k}</span><i><u style="width:${Math.min(100, v)}%"></u></i><span>${v}%</span></div>`).join("") : "<p>Nothing planned yet.</p>";
  browse();
}

const tagLine = d => [d.veg === 2 ? "vegan" : d.veg ? "vegetarian" : "", d.halal && !d.veg ? "halal" : "", ...d.meat.map(m => (d.name.toLowerCase().includes(m) ? "contains " : "may contain ") + m)].filter(Boolean).join(", ");
function browse() {
  const h = $("bhall").value, m = $("bmeal").value, o = P.hallHours(data.hours, h, day, m), ds = P.dishesAt(data, day, h, m);
  $("bhours").textContent = o ? `${label(day, true)}, ${P.clock(P.mins(o[0]))} to ${P.clock(P.mins(o[1]))}. Faded dishes don't match your settings.` : `Not open for ${mealName(m, day).toLowerCase()} on ${label(day, true)}.`;
  $("blist").innerHTML = o ? ds.map(d => `<li class="${P.allowed(d, S) ? "" : "off"}"><details><summary>${esc(d.name)}</summary><p class="sm">${esc(d.ing || "Stanford lists no ingredients. Ask at the hall.")}</p><p class="sm"><b>Allergens:</b> ${d.allergens.length ? esc(d.allergens.map(a => a.toLowerCase().replace("treenuts", "tree nuts")).join(", ")) : d.allergensKnown ? "none declared" : "not clear, ask at the hall"}</p></details><span class="sm soft">${esc(tagLine(d))}${d.n && S.numbers ? `${tagLine(d) ? ". " : ""}About ${Math.round(d.n[0] / 10) * 10} calories, ${Math.round(d.n[1])} g protein per ${esc(d.unit)}` : ""}</span></li>`).join("") || "<li>No menu posted.</li>" : "";
}

function chips(id, opts, on, toggle) {
  $(id).innerHTML = opts.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${on(v)}">${t}</button>`).join("");
  $(id).onclick = e => { const v = e.target.closest("button")?.dataset.v; if (v === undefined) return; toggle(v); store(); chips(id, opts, on, toggle); $(id).querySelector(`[data-v="${v}"]`).focus(); };
}
const store = () => { save("plateful-settings", S); render(); };
const many = (id, key, opts) => chips(id, opts, v => S[key].includes(v), v => S[key] = S[key].includes(v) ? S[key].filter(x => x !== v) : [...S[key], v]);
const one = (id, key, opts) => chips(id, opts, v => S[key] === v, v => S[key] = v);
function busyList() {
  $("busy").innerHTML = S.busy.map((b, i) => `<li><span>${b.days.map(d => DAYS[d]).join(", ")}: ${P.clock(P.mins(b.start))} to ${P.clock(P.mins(b.end))}</span><button type="button" data-rm="${i}" aria-label="Remove this busy time">Remove</button></li>`).join("");
}
function fillSettings() {
  const halls = Object.entries(data.hours.halls).map(([k, h]) => [k, h.name]);
  one("diet", "diet", [["any", "Anything"], ["vegetarian", "Vegetarian"], ["vegan", "Vegan"]]);
  many("avoid", "avoid", [["pork", "Pork"], ["beef", "Beef"], ["chicken", "Poultry"], ["fish", "Fish and seafood"]]);
  $("avoid").insertAdjacentHTML("beforeend", `<button type="button" id="halal" aria-pressed="${S.halal}">Halal only</button>`);
  const base = $("avoid").onclick; $("avoid").onclick = e => { if (e.target.id === "halal") { S.halal = !S.halal; store(); fillSettings(); $("halal").focus(); } else { base(e); if (!$("halal")) fillSettings(); } };
  many("allergens", "allergens", [["MILK", "Milk"], ["EGG", "Egg"], ["WHEAT", "Wheat"], ["SOY", "Soy"], ["PEANUTS", "Peanuts"], ["TREENUTS", "Tree nuts"], ["SESAME", "Sesame"], ["FISH", "Fish"], ["SHELLFISH", "Shellfish"], ["COCONUT", "Coconut"]]);
  many("prefer", "prefer", [["chicken", "Chicken"], ["beef", "Beef"], ["fish", "Fish"], ["pork", "Pork"], ["plant", "Plant-based"]]);
  many("favorites", "favorites", halls); one("travel", "travel", [["walk", "I walk"], ["bike", "I bike"]]);
  chips("mealset", [["Breakfast", "Breakfast"], ["Lunch", "Lunch or brunch"], ["Dinner", "Dinner"], ["Snack", "Save room for a snack"]], v => v === "Snack" ? S.snack : S.meals.includes(v),
    v => { if (v === "Snack") S.snack = !S.snack; else if (S.meals.length > 1 || !S.meals.includes(v)) S.meals = P.MEALS.filter(m => S.meals.includes(m) !== (m === v)); });
  chips("bdays", DAYS.map((d, i) => [i, d]), v => newDays.includes(+v), v => newDays = newDays.includes(+v) ? newDays.filter(d => d !== +v) : [...newDays, +v].sort());
  for (const k of ["kcal", "protein", "fiber"]) $(k).value = S[k];
  $("hide").checked = !S.numbers; $("from").innerHTML = [["", "Doesn't matter"], ...halls, ...(S.near === "me" ? [["me", "My location"]] : [])].map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join(""); $("from").value = S.near; busyList();
}

function wire() {
  $("openset").onclick = () => { fillSettings(); $("set").showModal(); };
  $("days").onclick = e => { const d = e.target.dataset.day; if (d) { day = d; render(); $("days").querySelector("[aria-current=true]")?.focus(); } };
  $("meals").onclick = e => { const b = e.target.closest("button")?.dataset; if (!b) return;
    if (b.undo) setLog(b.undo, null); else if (b.skip) setLog(b.skip, { skipped: true }); else if (b.log) openLog(b.log);
    else if (b.ate) { const c = last.meals.find(m => m.meal === b.ate).chosen; setLog(b.ate, { ate: c.items.map(([d, q]) => [d.name, q, c.hall]) }); } };
  $("meals").onchange = e => { const m = e.target.dataset.pick; if (m) { setLog(m, { pick: e.target.value }); $("pick-" + m)?.focus(); } };
  $("bhall").onchange = $("bmeal").onchange = browse;
  for (const k of ["kcal", "protein", "fiber"]) $(k).onchange = e => { const lo = +e.target.min, hi = +e.target.max; S[k] = Math.max(lo, Math.min(hi, +e.target.value || fresh[k])); e.target.value = S[k]; store(); };
  $("hide").onchange = e => { S.numbers = !e.target.checked; store(); };
  $("from").onchange = e => { S.near = e.target.value; store(); };
  $("loc").onclick = () => { $("locout").textContent = "Finding you…"; navigator.geolocation?.getCurrentPosition(p => { S.from = [p.coords.latitude, p.coords.longitude].map(x => +x.toFixed(3)); S.near = "me"; store(); fillSettings(); $("locout").textContent = "Got it. Your location stays on this device."; }, () => $("locout").textContent = "Couldn't get your location. Pick the closest hall instead."); };
  $("addbusy").onclick = () => { const a = $("bs").value, b = $("be").value; if (!newDays.length || !a || !b || a >= b) { $("busyout").textContent = "Pick at least one day and an end time after the start."; return; } S.busy.push({ days: [...newDays], start: a, end: b }); $("busyout").textContent = "Added."; busyList(); store(); };
  $("busy").onclick = e => { const i = e.target.dataset.rm; if (i !== undefined) { S.busy.splice(+i, 1); busyList(); store(); } };
  $("reset").onclick = () => { S = structuredClone(fresh); L = {}; save("plateful-log", L); store(); fillSettings(); };
  $("suggest").onclick = () => { const age = +$("age").value, h = +$("ht").value * 2.54, kg = +$("wt").value * .4536; if (!(age >= 16 && h > 120 && kg > 35)) { $("sugout").textContent = "Fill in age, height and weight first."; return; }
    let aim = +$("aim").value, why = ""; if (aim < 1 && (age < 18 || kg / (h / 100) ** 2 < 20)) { aim = 1; why = " We kept you at maintenance, because a deficit isn't a good idea at your age or weight."; }
    const c = Math.max(1500, (10 * kg + 6.25 * h - 5 * age + +$("sex").value) * +$("act").value * aim);
    S.kcal = Math.round(c / 50) * 50; S.protein = Math.min(200, Math.round(kg * 1.5 / 5) * 5); S.fiber = Math.round(c * .014); store(); for (const k of ["kcal", "protein", "fiber"]) $(k).value = S[k]; $("sugout").textContent = "Done. It's a starting point, so adjust by how you feel." + why; };
  $("lhall").onchange = logList;
  $("llist").onclick = e => { const b = e.target.closest("[data-step]"); if (!b) return; const n = b.dataset.name, q = Math.max(0, (draft.items.get(n)?.q || 0) + +b.dataset.step); if (q) draft.items.set(n, { q, h: $("lhall").value }); else draft.items.delete(n); b.parentNode.querySelector("output").textContent = q; };
  $("log").onclose = () => { if ($("log").returnValue === "save") setLog(draft.meal, draft.items.size ? { ate: [...draft.items].map(([n, v]) => [n, v.q, v.h]) } : null); };
  for (const d of [$("set"), $("log")]) d.addEventListener("click", e => { if (e.target === d) d.close(""); });
}
function openLog(meal) {
  const m = last.meals.find(x => x.meal === meal), was = L[day]?.[meal]?.ate || [];
  draft = { meal, items: new Map(was.map(([n, q, h]) => [n, { q, h }])) };
  $("lhall").innerHTML = Object.entries(data.hours.halls).filter(([h]) => P.hallHours(data.hours, h, day, meal)).map(([k, h]) => `<option value="${k}">${esc(h.name)}</option>`).join("");
  $("lhall").value = was[0]?.[2] || m?.chosen?.hall || $("lhall").options[0]?.value; $("log").returnValue = ""; logList(); $("log").showModal();
}
function logList() {
  $("llist").innerHTML = P.dishesAt(data, day, $("lhall").value, draft.meal).map(d => d.n ? `<li class="srv"><span><b>${esc(d.name)}</b><br><span class="sm soft">1 serving: ${esc(d.unit)}</span></span><span class="step"><button type="button" data-step="-0.5" data-name="${esc(d.name)}" aria-label="Less ${esc(d.name)}">−</button><output>${draft.items.get(d.name)?.q || 0}</output><button type="button" data-step="0.5" data-name="${esc(d.name)}" aria-label="More ${esc(d.name)}">+</button></span></li>` : `<li class="off">${esc(d.name)} <span class="sm">(can't be estimated)</span></li>`).join("");
}

try {
  const r = await fetch("data.json", { cache: "no-cache" }); if (!r.ok) throw new Error(r.status); data = await r.json();
  const now = pacific(), days = Object.keys(data.days).filter(d => d >= now.iso);
  $("bhall").innerHTML = Object.entries(data.hours.halls).map(([k, h]) => `<option value="${k}">${esc(h.name)}</option>`).join("");
  $("bmeal").innerHTML = P.MEALS.map(m => `<option value="${m}">${m === "Lunch" ? "Lunch or brunch" : m}</option>`).join(""); $("bmeal").value = "Dinner";
  day = days.find(d => P.plan(data, d, settings(), logFor(d), nowFor(d)).meals.some(m => m.chosen || m.eaten)) || days[0];
  if (!day) throw new Error("no upcoming days");
  $("fresh").textContent = `Menus updated ${new Date(data.fetched).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}.`; wire(); render();
} catch (e) { console.error(e); $("title").textContent = "Couldn't load the menus"; $("note").hidden = false; $("note").innerHTML = `Try again in a bit, or see <a href="https://rdeapps.stanford.edu/dininghallmenu/">Stanford's menu page</a>.`; }
