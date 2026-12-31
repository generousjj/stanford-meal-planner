import { OAuthProvider, AuthorizationError, CimdFetchError } from "@cloudflare/workers-oauth-provider";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { Cronometer, CronometerError } from "./cronometer.js";

const MEALS = ["Breakfast", "Lunch", "Dinner", "Snack"], num = { type: "number", minimum: 0 }, date = { type: "string", description: "YYYY-MM-DD" };
const obj = (properties, required = Object.keys(properties)) => ({ type: "object", properties, required, additionalProperties: false });
const NUT = ["kcal", "protein", "carbs", "fat", "fiber", "satfat", "sodium", "calcium", "iron", "potassium", "magnesium", "zinc", "vit_c", "vit_a", "vit_d", "b12", "folate"];
const TOOLS = [
  { name: "log_foods", description: "Add foods the person confirmed eating to their Cronometer diary. Only call after they confirm. Returns a serving_id for each saved food.", annotations: { readOnlyHint: false, destructiveHint: false },
    inputSchema: obj({ date, meal: { type: "string", enum: MEALS }, foods: { type: "array", minItems: 1, maxItems: 15, items: obj({ name: { type: "string" }, serving: { type: "string", description: "What one serving is, e.g. 1 cup" }, grams: { type: "number", description: "Weight of one serving" }, servings: { type: "number" },
      nutrients: { ...obj(Object.fromEntries(NUT.map(k => [k, num])), ["kcal", "protein", "carbs", "fat"]), description: "For ONE serving. g for macros, fiber, satfat; mg for sodium to vit_c; mcg for vit_a, vit_d, b12, folate" } }) } }) },
  { name: "change_food", description: "Change how much of a logged food was eaten.", annotations: { readOnlyHint: false, destructiveHint: true }, inputSchema: obj({ date, serving_id: { type: "string" }, grams: { type: "number", description: "New total grams" } }) },
  { name: "remove_foods", description: "Remove foods from the Cronometer diary by serving_id. Only when the person asks.", annotations: { readOnlyHint: false, destructiveHint: true }, inputSchema: obj({ date, serving_ids: { type: "array", minItems: 1, maxItems: 15, items: { type: "string" } } }) },
  { name: "read_day", description: "Read one day's Cronometer totals.", annotations: { readOnlyHint: true }, inputSchema: obj({ date }) },
  { name: "read_profile", description: "Read Cronometer targets and the last five weeks of weigh-ins. Also a way to check the connection.", annotations: { readOnlyHint: true }, inputSchema: obj({}) }];

const need = (ok, msg) => { if (!ok) throw new CronometerError(msg); };
const between = (x, lo, hi) => typeof x === "number" && x >= lo && x <= hi;
export async function run(env, name, a = {}) {
  const c = new Cronometer(env);
  if (name !== "read_profile") need(/^\d{4}-\d\d-\d\d$/.test(a.date) && !isNaN(Date.parse(a.date)) && Math.abs(Date.parse(a.date) - Date.now()) < 40 * 864e5, "date must be YYYY-MM-DD, within the last month or so.");
  if (name === "read_profile") return c.profile();
  if (name === "read_day") return c.day(a.date);
  if (name === "log_foods") {
    need(MEALS.includes(a.meal) && Array.isArray(a.foods) && a.foods.length > 0 && a.foods.length <= 15, "Give a meal and 1 to 15 foods.");
    const foods = a.foods.map(f => { need(f?.name && between(f.grams, 1, 3000) && between(f.servings, .1, 20) && ["kcal", "protein", "carbs", "fat"].every(k => between(f.nutrients?.[k], 0, 5000)), "Each food needs a name, grams, servings and nutrients.");
      return { name: String(f.name).slice(0, 100), serving: String(f.serving || "1 serving").slice(0, 60), grams: f.grams, servings: f.servings, nutrients: Object.fromEntries(NUT.filter(k => between(f.nutrients[k], 0, 1e5)).map(k => [k, f.nutrients[k]])) }; });
    return { foods: await c.log(a.date, a.meal, foods) };
  }
  if (name === "change_food") { need(typeof a.serving_id === "string" && between(a.grams, 1, 20000), "Give a serving_id and grams."); return c.change(a.date, a.serving_id, a.grams); }
  if (name === "remove_foods") { need(Array.isArray(a.serving_ids) && a.serving_ids.length > 0 && a.serving_ids.length <= 15, "Give 1 to 15 serving_ids."); return c.remove(a.date, a.serving_ids.map(String)); }
  throw new CronometerError("Unknown tool.");
}

const api = { async fetch(request, env) {
  const server = new Server({ name: "cronometer-connector", version: "1.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try { const r = await run(env, params.name, params.arguments); return { content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r }; }
    catch (e) { if (!(e instanceof CronometerError)) console.error(e?.message); return { isError: true, content: [{ type: "text", text: e instanceof CronometerError ? e.message : "Couldn't reach Cronometer. Try again in a minute." }] }; } });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport); return transport.handleRequest(request);
} };

// ---------- the approval page ----------
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), HOSTS = ["claude.ai", "claude.com"];
const digest = s => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
const same = async (a, b) => { const [x, y] = (await Promise.all([digest(a), digest(b)])).map(v => new Uint8Array(v)); let d = 0; x.forEach((v, i) => d |= v ^ y[i]); return d === 0; };
const page = (title, body, status = 200, headers = new Headers()) => { headers.set("content-type", "text/html; charset=utf-8"); headers.set("cache-control", "no-store");
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>:root{color-scheme:light dark}body{font:17px/1.5 system-ui,sans-serif;max-width:30rem;margin:12vh auto;padding:0 20px}input,button{font:inherit;width:100%;padding:12px;margin:8px 0;border-radius:10px;border:1px solid #888;box-sizing:border-box}</style><h1>${esc(title)}</h1>${body}</html>`, { status, headers }); };
const site = { async fetch(request, env) {
  const url = new URL(request.url), oauth = env.OAUTH_PROVIDER, ready = env.CONNECT_PASSWORD?.length >= 12 && env.CRONOMETER_USERNAME && env.CRONOMETER_PASSWORD;
  if (url.pathname === "/") return page("Cronometer connector", ready ? `<p>It's running. In Claude, add a custom connector with this address:</p><p><b>${esc(url.origin)}/mcp</b></p>` : "<p>Almost there. In Cloudflare, add CRONOMETER_USERNAME, CRONOMETER_PASSWORD and CONNECT_PASSWORD (12 characters or more) as secrets.</p>");
  if (url.pathname !== "/authorize") return page("Not found", "", 404);
  if (!ready) return page("Not set up yet", "<p>Add the three secrets in Cloudflare first.</p>", 503);
  try {
    if (request.method === "GET") {
      const req = await oauth.parseAuthRequest(request), d = await oauth.describeConsent(req);
      if (!HOSTS.includes(d.redirectHost)) return page("Not allowed", "<p>This connector only accepts Claude.</p>", 403);
      const c = await oauth.beginConsent(req);
      return page("Connect Cronometer to Claude?", `<p>${esc(d.clientName)} will be able to read your Cronometer totals, targets and weight, and add, change or remove diary foods. Access goes to <b>${esc(d.redirectHost)}</b>.</p><form method="post"><input type="hidden" name="handle" value="${esc(c.handle)}"><label>Your CONNECT_PASSWORD<input type="password" name="password" autocomplete="current-password" autofocus></label><button name="decision" value="approve">Allow</button><button name="decision" value="deny">Cancel</button></form>`, 200, c.headers);
    }
    if (request.method !== "POST") return page("Not found", "", 405);
    const form = await request.formData(), handle = String(form.get("handle"));
    if (form.get("decision") !== "approve") { const n = await oauth.denyConsent(request, handle); return new Response(null, { status: 302, headers: n.headers }); }
    const ip = "cm:try:" + (request.headers.get("cf-connecting-ip") || "x"), tries = +(await env.OAUTH_KV.get(ip)) || 0;
    if (tries >= 5) return page("Too many tries", "<p>Wait 15 minutes, then connect again from Claude.</p>", 429);
    if (!await same(String(form.get("password") || ""), env.CONNECT_PASSWORD)) { await env.OAUTH_KV.put(ip, String(tries + 1), { expirationTtl: 900 }); return page("Wrong password", "<p>Go back to Claude and choose Connect again.</p>", 403); }
    const ok = await oauth.approveConsent(request, handle), { redirectTo } = await oauth.completeAuthorization({ request: ok.request, userId: "owner", metadata: {}, scope: ok.request.scope, props: {} });
    ok.headers.set("Location", redirectTo); return new Response(null, { status: 302, headers: ok.headers });
  } catch (e) {
    if (e instanceof AuthorizationError && e.redirectTo && HOSTS.includes(new URL(e.redirectTo).hostname)) return Response.redirect(e.redirectTo, 302);
    if (e instanceof AuthorizationError || e instanceof CimdFetchError) return page("That didn't work", "<p>Go back to Claude and choose Connect again.</p>", 400); throw e;
  }
} };

const made = {};      // the Worker learns its own address from the request, so there's nothing to configure
export default { fetch(request, env, ctx) {
  const o = new URL(request.url).origin;
  made[o] ??= new OAuthProvider({ apiRoute: "/mcp", apiHandler: api, defaultHandler: site, authorizeEndpoint: "/authorize", tokenEndpoint: "/oauth/token", clientRegistrationEndpoint: "/oauth/register", clientIdMetadataDocumentEnabled: true,
    scopesSupported: ["diary", "offline_access"], requiredScopes: ["diary"], resourceMetadata: { resource: o + "/mcp", authorization_servers: [o] }, refreshTokenTTL: 15552000, refreshTokenIdleTTL: 15552000 });
  return made[o].fetch(request, env, ctx);
} };
