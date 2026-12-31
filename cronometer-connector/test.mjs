// Runs the real Worker locally against a pretend Cronometer. No account needed: npm test
import http from "node:http"; import { spawn } from "node:child_process"; import assert from "node:assert"; import { createHash, randomBytes } from "node:crypto";
import { totp, convert } from "./src/cronometer.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js"; import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
assert.equal(await totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 59000), "287082");            // RFC 6238
assert.equal(convert(10, "mcg", "IU", "vit_d"), 400); assert.equal(convert(900, "mcg", "IU", "vit_a"), null); assert.equal(convert(1000, "mg", "g"), 1);

const db = { foods: [], diary: [], logins: 0, token: "t1", expire: false, badLogin: false }, day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date()), short = day.split("-").map(Number).join("-");
const fake = http.createServer(async (q, r) => {
  let b = ""; for await (const c of q) b += c; const j = b ? JSON.parse(b) : {}, send = (o, s = 200) => { r.writeHead(s, { "content-type": "application/json" }); r.end(s === 204 ? undefined : JSON.stringify(o)); }, p = q.url.split("/").pop();
  if (p === "login") { db.logins++; assert.equal(j.timezone, null); if (db.badLogin) return send({ result: "FAIL" }); db.token = "t" + (db.logins + 1); db.expire = false; return send({ result: "SUCCESS", id: 7, sessionKey: db.token, timezone: "America/Los_Angeles" }); }
  if (q.method === "DELETE") { assert.equal(q.headers["x-crono-session"], db.token); const ids = j.diaryEntries.map(e => e.servingId); assert.equal(typeof j.diaryEntries[0].meta, "string"); db.diary = db.diary.filter(e => !ids.includes(e.servingId)); return send(null, 204); }
  if (db.expire || j.auth.token !== db.token) return send({ result: "FAIL", error: "session" });
  const routes = { get_profile: () => ({ prefs: [{ DG01: "Breakfast" }, { DG02: "Lunch" }, { DG03: "Dinner" }, { DG04: "Snacks" }, { DG05ON: "false" }, { weightGoal: "-0.5" }] }),
    get_nutrients: () => ({ nutrients: [{ id: 301, name: "Calcium", unit: "mg" }, { id: 324, name: "Vitamin D", unit: "IU" }, { id: 418, name: "B12 (Cobalamin)", unit: "µg" }] }),
    add_food: () => { db.foods.push(j.data); return { id: 1000 + db.foods.length }; }, add_serving: () => { const e = { ...j.serving, servingId: 5000 + db.diary.length, meta: { a: 1 } }; db.diary.push(e); return { id: e.servingId }; },
    edit_serving: () => { Object.assign(db.diary.find(e => e.servingId === j.serving.servingId), j.serving); return { id: j.serving.servingId }; }, get_diary: () => ({ diary: db.diary.filter(e => e.day === j.day) }),
    get_nutrition_scores: () => ({ scores: [{ title: "All Targets", components: [{ nutrientId: 208, amount: j.servingIds.length * 100 }] }] }), get_targets: () => ({ targets: [{ id: 208, min: 2100, max: null }, { id: 203, min: 150, max: null }] }),
    get_metrics: () => ({ metrics: [{ id: 1, name: "Weight", units: [{ id: 1, name: "kg" }] }] }), get_biometrics: () => ({ data: [{ day, value: 77 }] }) };
  send(routes[p] ? routes[p]() : { result: "FAIL" });
}).listen(8791);
const vars = { CRONOMETER_URL: "http://127.0.0.1:8791", CRONOMETER_USERNAME: "a@example.com", CRONOMETER_PASSWORD: "x", CONNECT_PASSWORD: "correct horse battery" };
const dir = `.wrangler/test-${Date.now()}`, w = spawn("npx", ["wrangler", "dev", "--port", "8790", "--persist-to", dir, ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`])], { stdio: ["ignore", "pipe", "pipe"], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
let logs = ""; w.stdout.on("data", d => logs += d); w.stderr.on("data", d => logs += d); const stop = c => { try { process.kill(-w.pid); } catch {} process.exit(c); };
const O = "http://localhost:8790";
try {
  for (let i = 0; i < 60; i++) { if (await fetch(O).then(r => r.ok, () => false)) break; await new Promise(r => setTimeout(r, 500)); }
  assert.match(await (await fetch(O)).text(), /It's running/);
  assert.equal((await fetch(O + "/mcp", { method: "POST", body: "{}" })).status, 401); assert.equal((await fetch(O + "/mcp", { method: "POST", body: "{}", headers: { authorization: "Bearer nope" } })).status, 401);
  assert.equal((await (await fetch(O + "/.well-known/oauth-authorization-server")).json()).registration_endpoint, O + "/oauth/register");
  const reg = async uri => (await fetch(O + "/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude <b>", redirect_uris: [uri], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) })).json();
  const verifier = randomBytes(32).toString("base64url"), challenge = createHash("sha256").update(verifier).digest("base64url");
  const link = (c, uri) => O + "/authorize?" + new URLSearchParams({ response_type: "code", client_id: c.client_id, redirect_uri: uri, scope: "diary", state: "s", code_challenge: challenge, code_challenge_method: "S256", resource: O + "/mcp" });
  const evil = await reg("https://evil.example/cb"); assert.equal((await fetch(link(evil, "https://evil.example/cb"), { redirect: "manual" })).status, 403);
  const uri = "https://claude.ai/api/mcp/auth_callback", client = await reg(uri);
  const attempt = async password => { const g = await fetch(link(client, uri)), html = await g.text(); assert.ok(html.includes("Claude &#60;b&#62;"), html); const handle = html.match(/name="handle" value="([^"]+)"/)[1];
    return fetch(link(client, uri), { method: "POST", redirect: "manual", headers: { cookie: g.headers.getSetCookie().map(x => x.split(";")[0]).join("; "), origin: O, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ handle, password, decision: "approve" }) }); };
  assert.equal((await attempt("wrong")).status, 403);
  const good = await attempt(vars.CONNECT_PASSWORD); assert.equal(good.status, 302, await good.clone().text()); const back = new URL(good.headers.get("location")); assert.equal(back.origin, "https://claude.ai");
  const tok = await (await fetch(O + "/oauth/token", { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code"), redirect_uri: uri, client_id: client.client_id, code_verifier: verifier, resource: O + "/mcp" }) })).json(); assert.ok(tok.access_token && tok.refresh_token, JSON.stringify(tok));

  const mcp = new Client({ name: "t", version: "1" }); await mcp.connect(new StreamableHTTPClientTransport(new URL(O + "/mcp"), { requestInit: { headers: { authorization: "Bearer " + tok.access_token } } }));
  assert.equal((await mcp.listTools()).tools.length, 5); const call = async (name, args = {}) => { const r = await mcp.callTool({ name, arguments: args }); return r.isError ? r.content[0].text : r.structuredContent; };
  const prof = await call("read_profile"); assert.equal(prof.targets.kcal.min, 2100); assert.equal(prof.weights[0].lb, 169.8);
  const food = { name: "Grilled Chicken", serving: "1 piece", grams: 200, servings: 1.5, nutrients: { kcal: 300, protein: 50, carbs: 0, fat: 8, calcium: 20, vit_d: 1 } };
  const a = await call("log_foods", { date: day, meal: "Lunch", foods: [food] }); assert.equal(a.foods[0].saved, true, JSON.stringify(a)); const e = db.diary[0];
  assert.equal(e.grams, 300); assert.equal(e.order >> 16, 1); assert.equal(e.day, short); const n = Object.fromEntries(db.foods[0].nutrients.map(x => [x.id, x.amount])); assert.equal(n[208], 150); assert.equal(n[301], 10); assert.equal(n[324], 20);
  await call("log_foods", { date: day, meal: "Snack", foods: [{ ...food, servings: 1 }] }); assert.equal(db.foods.length, 1, "same dish is reused"); assert.equal(db.diary[1].order >> 16, 3);
  assert.equal((await call("read_day", { date: day })).totals.kcal, 200);
  await call("change_food", { date: day, serving_id: a.foods[0].serving_id, grams: 100 }); assert.equal(db.diary[0].grams, 100);
  const before = db.logins; db.expire = true; await call("read_day", { date: day }); assert.equal(db.logins, before + 1, "signs in again when the session ends");
  assert.deepEqual((await call("remove_foods", { date: day, serving_ids: [a.foods[0].serving_id] })).removed, [a.foods[0].serving_id]); assert.equal(db.diary.length, 1);
  assert.match(await call("log_foods", { date: "2020-01-01", meal: "Lunch", foods: [food] }), /date must/); assert.match(await call("log_foods", { date: day, meal: "Lunch", foods: [{ name: "x" }] }), /Each food needs/);
  db.expire = true; db.badLogin = true; const l = db.logins; assert.match(await call("read_day", { date: day }), /didn't accept/); assert.match(await call("read_day", { date: day }), /refused the last/); assert.equal(db.logins, l + 1, "bad logins aren't repeated");
  for (let i = 0; i < 4; i++) await attempt("wrong"); assert.equal((await attempt(vars.CONNECT_PASSWORD)).status, 429);
  console.log("all checks passed"); stop(0);
} catch (e) { console.error(e.message || e, "\n", e.stack?.split("\n").slice(0, 4).join("\n"), "\n", logs.slice(-1800)); stop(1); }
