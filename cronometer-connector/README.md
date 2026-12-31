# Cronometer connector for Claude

A small private connector that lets Claude add foods to one person's Cronometer diary. Runs on Cloudflare's free plan. It is separate from the Plateful website, which never touches Cronometer.

Unofficial. It uses the interface behind Cronometer's mobile app, which can change at any time. Request shapes follow [cronometer-api-mcp](https://github.com/rwestergren/cronometer-api-mcp) (MIT, Copyright (c) 2026 Randy Westergren).

## Set up

1. In Cloudflare: **Workers & Pages**, **Create**, import this repository. Project name `cronometer-connector`, root directory `cronometer-connector`, build command empty, deploy command `npx wrangler deploy`.
2. In the Worker's **Settings**, **Variables and Secrets**, add these as type **Secret**:
   - `CRONOMETER_USERNAME` and `CRONOMETER_PASSWORD`
   - `CONNECT_PASSWORD`: a new password of 12 characters or more, used only to connect Claude
   - `CRONOMETER_TOTP_SECRET`: only if the account uses two-factor sign-in
3. Open the Worker's address. It says when it's ready and shows the address to give Claude.
4. In Claude's connector settings, add a custom connector named `Cronometer` with that address, and enter `CONNECT_PASSWORD` when asked.

## What it can do

Add foods, change or remove diary entries by id, read a day's totals, read targets and recent weigh-ins. It can't change targets or account settings. Only claude.ai and claude.com can connect.

`npm install && npm test` runs it locally against a pretend Cronometer.
