/**
 * Enriches analysis_cache (the single source of truth for meal nutrition) and embeds every row
 * for vector search. Safe to re-run: existing rows are skipped unless --force.
 *
 *   npm run cache:enrich                              # seed + nutrition + embed (default)
 *   npm run cache:enrich -- --steps generate --target 10000
 *   npm run cache:enrich -- --steps nutrition --limit 500 --rpm 10 --batch 40
 *   npm run cache:enrich -- --steps embed                  # only (re-)embed rows missing embeddings
 *   npm run cache:enrich -- --models gemini-3.1-flash-lite,gemini-2.5-flash-lite
 *   npm run cache:enrich -- --dry-run
 *   npm run food:enrich                                    # diet + price for the food ideas (see below)
 *   npm run food:enrich:autodesk                           # the same, on the Autodesk AI gateway (GPT or Claude) instead of Gemini
 *
 * Embeddings use lib/embeddings.ts: the app embeds user searches with the same model at runtime,
 * and vectors from different models can't be compared.
 *
 * Steps
 *   seed       INDB dishes + IFCT foods from data/indian-foods.json (real lab/recipe data, no AI)
 *   generate   ask Gemini for more regional Indian dish names until the catalog reaches --target
 *   nutrition  Gemini estimates nutrition for catalog dishes that aren't cached yet (batched)
 *   embed      embed every row without an embedding (gemini-embedding-001, 768 dims)
 *   diet       classify dishes as vegan / vegetarian / eggetarian / non_vegetarian (Gemini, cross-checked by lib/food-diet.ts;
 *              the stricter answer wins). Food ideas only ever use rows that have a diet.
 *   price      estimate a rough price in rupees for one serving, for the dishes food ideas can suggest
 *
 * Inputs: data/indian-foods.json, data/dish-catalog.json, data/dish-catalog.generated.json
 * Needs .env.local: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, GEMINI_API_KEY
 * With --provider autodesk (diet and price steps only): APS_AI_ENDPOINT plus either APS_ACCESS_TOKEN (an hour-long token you already have)
 * or APS_CLIENT_ID and APS_CLIENT_SECRET (the script gets one token and reuses it), instead of GEMINI_API_KEY
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import WebSocket from "ws";
import { embedTexts, toVector } from "../lib/embeddings";
import { buildAnalysis, cacheKey, insights, healthScore } from "../lib/food-text";
import { getAI, isRetryable, MODELS, thinkingFor } from "../lib/gemini";
import { dietOfDish } from "../lib/food-diet";
import { emptyNutrients } from "../lib/nutrition";
import type { Analysis, Nutrients } from "../lib/schemas";

// ─── Setup ──────────────────────────────────────────────────

try {
  process.loadEnvFile(".env.local");
} catch {
  /* rely on the environment */
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};

/** Which AI answers the diet and price questions: Gemini (free tier, slow) or the Autodesk AI gateway (GPT or Claude, set by APS_AI_ENDPOINT). */
const PROVIDER = opt("provider", "gemini");
if (PROVIDER !== "gemini" && PROVIDER !== "autodesk") throw new Error(`Unknown --provider ${PROVIDER} (use gemini or autodesk)`);
const STEPS = opt("steps", "seed,nutrition,embed").split(",").map((s) => s.trim());
const LIMIT = Number(opt("limit", "100000"));
const BATCH = Math.min(60, Math.max(5, Number(opt("batch", "40"))));
/** Batches in flight at once; calls are still paced by --rpm. */
const CONCURRENCY = Math.min(16, Math.max(1, Number(opt("concurrency", PROVIDER === "autodesk" ? "8" : "2"))));
const RPM = Math.max(1, Number(opt("rpm", PROVIDER === "autodesk" ? "3000" : "10")));
const TARGET = Number(opt("target", "10000"));
const FORCE = flag("force");
const DRY = flag("dry-run");
/** Each model has its own free quota, so the script can use more models than the app does. */
const SCRIPT_MODELS = [
  ...new Set(
    opt("models", "")
      .split(",")
      .map((m) => m.trim())
      .filter(Boolean)
      .concat(opt("models", "") ? [] : [...MODELS, "gemini-3.5-flash-lite", "gemini-2.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"]),
  ),
];

const ROOT = process.cwd();
const DATA = (f: string) => join(ROOT, "data", f);
const GENERATED_FILE = DATA("dish-catalog.generated.json");

if (PROVIDER === "autodesk" && STEPS.some((st) => !["diet", "price"].includes(st))) throw new Error("--provider autodesk only supports --steps diet,price (the other steps use Gemini embeddings and nutrition)");
const REQUIRED = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY", ...(PROVIDER === "autodesk" ? process.env.APS_ACCESS_TOKEN ? ["APS_AI_ENDPOINT"] : ["APS_CLIENT_ID", "APS_CLIENT_SECRET", "APS_AI_ENDPOINT"] : ["GEMINI_API_KEY"])];
for (const key of REQUIRED) {
  if (!process.env[key]) throw new Error(`Missing ${key} (set it in .env.local)`);
}
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { transport: WebSocket as never }, // Node 20 has no global WebSocket; realtime isn't used here
});

const log = (...m: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...m);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Spaces out AI calls to respect the free-tier requests-per-minute limit. */
let lastCall = 0;
async function throttle() {
  const wait = lastCall + 60_000 / RPM - Date.now();
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
}

class QuotaExhausted extends Error {}

/** Reads Google's quota error: which limit was hit (per minute or per day) and how long to wait. */
function quotaInfo(err: unknown) {
  const status = (err as { status?: number }).status;
  const msg = (err as Error).message ?? "";
  if (status !== 429 && !/RESOURCE_EXHAUSTED|exceeded your current quota/i.test(msg)) return null;
  let quotaId = "";
  let limit: string | number | undefined;
  let retryMs = 60_000;
  try {
    const details = (JSON.parse(msg.slice(msg.indexOf("{"))) as { error?: { details?: Record<string, unknown>[] } }).error?.details ?? [];
    for (const d of details) {
      const violation = (d.violations as { quotaId?: string; quotaValue?: string }[] | undefined)?.[0];
      if (violation) [quotaId, limit] = [violation.quotaId ?? "", violation.quotaValue];
      if (typeof d.retryDelay === "string") retryMs = (parseFloat(d.retryDelay) || 60) * 1000 + 1000;
    }
  } catch {
    /* message wasn't JSON; fall back to text checks */
  }
  const perDay = /PerDay/i.test(quotaId) || /per ?day|daily/i.test(msg);
  return { perDay, limit, retryMs, quotaId };
}

/** Models whose daily quota is used up (or that aren't available) for the rest of this run. */
const exhausted = new Set<string>();

// ─── Autodesk AI gateway (Claude on Bedrock behind an APS token) ───

let apsToken: { value: string; expiresAt: number } | null = null;
let apsTokenPending: Promise<string> | null = null;

/** Asks for a client-credentials token. The dev gateway sometimes answers 403 or 5xx for a moment, so those are retried. */
async function fetchApsToken() {
  const basic = Buffer.from(`${process.env.APS_CLIENT_ID}:${process.env.APS_CLIENT_SECRET}`).toString("base64");
  let lastError = "";
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await fetch(process.env.APS_AUTH_URL || "https://developer-dev.api.autodesk.com/authentication/v2/token", {
        method: "POST",
        headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: "grant_type=client_credentials&scope=data:read",
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) {
        const json = (await res.json()) as { access_token?: string; expires_in?: number };
        if (!json.access_token) throw new Error("Autodesk token response had no access_token");
        apsToken = { value: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
        return apsToken.value;
      }
      lastError = `${res.status} ${(await res.text()).replace(/\s+/g, " ").slice(0, 120)}`;
      if (res.status === 400 || res.status === 401) break; // wrong credentials won't fix themselves
    } catch (err) {
      lastError = (err as Error).message.slice(0, 120);
    }
    log(`  Autodesk token request failed (${lastError}); retrying in ${(attempt + 1) * 3}s`);
    await sleep((attempt + 1) * 3_000);
  }
  throw new Error(`Autodesk token request failed: ${lastError}`);
}

/** A token reused until a minute before it expires. Parallel callers share one request instead of each asking. */
async function apsAccessToken() {
  // A token passed in (valid for about an hour) is used as it is, so a run needs no credentials or token requests at all
  if (process.env.APS_ACCESS_TOKEN) return process.env.APS_ACCESS_TOKEN;
  if (apsToken && apsToken.expiresAt > Date.now() + 60_000) return apsToken.value;
  apsTokenPending ??= fetchApsToken().finally(() => (apsTokenPending = null));
  return apsTokenPending;
}

/**
 * One JSON generation call on the Autodesk gateway. The endpoint decides the format: a `/chat/completions` address is the
 * OpenAI style (GPT), anything else is the Anthropic `invoke` style (Claude on Bedrock). Neither is forced into a schema,
 * so ask for JSON only and parse the reply.
 */
async function generateJsonAutodesk<T>(prompt: string, schema: object): Promise<T> {
  const endpoint = process.env.APS_AI_ENDPOINT!;
  const openAiStyle = /\/chat\/completions\/?$/.test(endpoint);
  const system = "You answer with a single valid JSON value and nothing else: no markdown fences, no commentary.";
  const user = `${prompt}\n\nReturn only JSON that matches this JSON schema:\n${JSON.stringify(schema)}`;
  const body = openAiStyle
    ? { model: process.env.APS_AI_MODEL || "gpt-6-luna", messages: [{ role: "system", content: system }, { role: "user", content: user }] }
    : { anthropic_version: "bedrock-2023-05-31", max_tokens: 4096, temperature: 0.2, system, messages: [{ role: "user", content: [{ type: "text", text: user }] }] };
  let lastError = "";
  for (let attempt = 0; attempt < 6; attempt++) {
    await throttle();
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${await apsAccessToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90_000),
      });
      if ((res.status === 401 || res.status === 403) && process.env.APS_ACCESS_TOKEN) {
        throw new Error(`Autodesk AI refused APS_ACCESS_TOKEN (${res.status}); it has probably expired (they last about an hour). Get a new one and run again.`);
      }
      if (res.status === 401 || res.status === 403) {
        apsToken = null; // expired or revoked: get a new one and try again
        lastError = `auth ${res.status}`;
        if (attempt >= 1) throw new Error(`Autodesk AI refused the request (${res.status}): ${(await res.text()).slice(0, 200)}`);
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        lastError = `status ${res.status}`;
        log(`  Autodesk AI busy (${res.status}); waiting ${(attempt + 1) * 5}s`);
        await sleep((attempt + 1) * 5_000);
        continue;
      }
      if (!res.ok) throw new Error(`Autodesk AI error ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const reply = (await res.json()) as { choices?: { message?: { content?: string } }[]; content?: { type: string; text?: string }[] };
      const text = (openAiStyle ? (reply.choices?.[0]?.message?.content ?? "") : (reply.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("")).trim();
      const json = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      return JSON.parse(json) as T;
    } catch (err) {
      if (err instanceof SyntaxError || (err as Error).name === "TimeoutError" || (err as Error).name === "AbortError" || (err as Error).message === "fetch failed") {
        lastError = (err as Error).message.slice(0, 120);
        log(`  Autodesk AI reply unusable (${lastError}); retrying`);
        continue;
      }
      throw err;
    }
  }
  throw new Error(`Autodesk AI unavailable after retries (${lastError})`);
}

/** One JSON generation call on Gemini with model fallback and quota handling. */
async function generateJson<T>(prompt: string, schema: object): Promise<T> {
  if (PROVIDER === "autodesk") return generateJsonAutodesk<T>(prompt, schema);
  for (let attempt = 0; attempt < 8; attempt++) {
    let waitMs = 30_000 * (attempt + 1);
    const available = SCRIPT_MODELS.filter((m) => !exhausted.has(m));
    if (!available.length) throw new QuotaExhausted(`daily quota used up on all models (${SCRIPT_MODELS.join(", ")})`);
    for (const model of available) {
      await throttle();
      try {
        const res = await getAI().models.generateContent({
          model,
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          config: {
            responseMimeType: "application/json",
            responseJsonSchema: schema,
            temperature: 0.3,
            thinkingConfig: thinkingFor(model),
            abortSignal: AbortSignal.timeout(90_000),
          },
        });
        if (!res.text) throw Object.assign(new Error("empty response"), { status: 502 });
        return JSON.parse(res.text) as T;
      } catch (err) {
        const quota = quotaInfo(err);
        const status = (err as { status?: number }).status;
        if (quota?.perDay) {
          exhausted.add(model);
          log(`  ${model}: daily free quota used up${quota.limit ? ` (${quota.limit} requests/day)` : ""}; switching model`);
        } else if (quota) {
          waitMs = Math.min(waitMs, quota.retryMs);
          log(`  ${model}: per-minute limit hit; trying next model`);
        } else if (status === 404) {
          exhausted.add(model);
          log(`  ${model}: not available to this key; skipping`);
        } else if (isRetryable(err)) {
          log(`  ${model} busy (${status ?? (err as Error).name}), trying next`);
        } else {
          throw err;
        }
      }
    }
    if (SCRIPT_MODELS.every((m) => exhausted.has(m))) throw new QuotaExhausted(`daily quota used up on all models (${SCRIPT_MODELS.join(", ")})`);
    log(`  all available models busy; waiting ${Math.round(waitMs / 1000)}s`);
    await sleep(waitMs);
  }
  throw new Error("AI unavailable after retries");
}

// ─── Cache helpers ──────────────────────────────────────────

type CacheRow = {
  cache_key: string;
  name: string;
  portion: null;
  notes: null;
  analysis: Analysis;
  model: string;
  source: "indb" | "ifct" | "ai-catalog";
  search_text: string;
  cuisine: string | null;
  serving_g: number;
};

async function existingKeys(): Promise<Set<string>> {
  const keys = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("analysis_cache").select("cache_key").range(from, from + 999);
    if (error) throw new Error(`Reading analysis_cache failed: ${error.message}. Did you run npm run db:push?`);
    data.forEach((r) => keys.add(r.cache_key));
    if (data.length < 1000) break;
  }
  return keys;
}

async function upsertRows(rows: CacheRow[]) {
  if (DRY || !rows.length) return;
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("analysis_cache").upsert(rows.slice(i, i + 500), { onConflict: "cache_key", ignoreDuplicates: !FORCE });
    if (error) throw new Error(`Upsert failed: ${error.message}`);
  }
}

const searchText = (name: string, aliases: string[] = []) => (aliases.length ? `${name} (${aliases.join(", ")})` : name);

// ─── Step: seed (INDB + IFCT, no AI) ────────────────────────

type IndbFood = { name: string; aliases: string[]; per100: Nutrients; serving_unit: string | null; serving_g: number | null };
type IfctFood = { name: string; group: string; aliases: string[]; per100: Nutrients };

/** Plausible gram range per serving unit; INDB servings outside it fall back to 100 g. */
const RANGE: Record<string, [number, number]> = { bowl: [80, 400], plate: [100, 500], glass: [150, 450], cup: [80, 300], tablespoon: [5, 30], teaspoon: [2, 10] };
const IFCT_GROUPS = new Set(["Fruits", "Milk and Milk Products", "Edible Oils and Fats", "Nuts and Oil Seeds", "Sugars"]);

/** "Mutton biryani/biriyani (Gosht biryani)" → display "Mutton biryani", aliases ["Mutton biriyani", "Gosht biryani"]. */
function splitName(name: string) {
  const parens = [...name.matchAll(/\(([^)]*)\)/g)].map((m) => m[1].trim()).filter(Boolean);
  const main = name.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const variants = main.includes("/") && !main.split("/").every((p) => p.trim().includes(" "))
    ? main.split(" ").reduce<string[]>((acc, tok) => acc.flatMap((a) => tok.split("/").map((o) => `${a} ${o}`.trim())), [""])
    : main.split("/").map((s) => s.trim());
  return { display: variants[0], aliases: [...new Set([...variants.slice(1), ...parens.flatMap((p) => p.split("/").map((s) => s.trim()))])].filter(Boolean) };
}

async function seed(existing: Set<string>) {
  const data = JSON.parse(readFileSync(DATA("indian-foods.json"), "utf8")) as { indb: IndbFood[]; ifct: IfctFood[] };
  const rows: CacheRow[] = [];

  for (const f of data.indb) {
    const { display, aliases } = splitName(f.name);
    const key = cacheKey({ name: display });
    if (!FORCE && existing.has(key)) continue;
    const unit = f.serving_unit?.split(" ").pop() ?? "";
    const [lo, hi] = RANGE[unit] ?? [10, 300];
    const trusted = f.serving_g && f.serving_unit && f.serving_g >= lo && f.serving_g <= hi;
    const grams = trusted ? f.serving_g! : 100;
    const label = trusted ? `1 ${f.serving_unit} (≈${Math.round(grams)} g)` : "100 g";
    rows.push({
      cache_key: key, name: display, portion: null, notes: null, model: "indb", source: "indb", cuisine: "Indian",
      search_text: searchText(display, [...aliases, ...f.aliases]),
      serving_g: Math.round(grams),
      analysis: buildAnalysis({ mealName: display, foodName: display, per100: f.per100, grams, portionLabel: label, confidence: 0.75 }),
    });
    existing.add(key);
  }

  for (const f of data.ifct.filter((x) => IFCT_GROUPS.has(x.group))) {
    const key = cacheKey({ name: f.name });
    if (!FORCE && existing.has(key)) continue;
    rows.push({
      cache_key: key, name: f.name, portion: null, notes: null, model: "ifct2017", source: "ifct", cuisine: "Indian",
      search_text: searchText(f.name, f.aliases),
      serving_g: 100,
      analysis: buildAnalysis({ mealName: f.name, foodName: f.name, per100: f.per100, grams: 100, portionLabel: "100 g", confidence: 0.8 }),
    });
    existing.add(key);
  }

  log(`seed: ${rows.length} new rows (INDB + IFCT)${DRY ? " [dry run]" : ""}`);
  await upsertRows(rows);
}

// ─── Catalog ────────────────────────────────────────────────

type Dish = { name: string; aliases: string[]; cuisine: string | null; course: string | null; indian: boolean; sources: string[] };

function loadCatalog(): Dish[] {
  const base = (JSON.parse(readFileSync(DATA("dish-catalog.json"), "utf8")) as { dishes: Dish[] }).dishes;
  const extra = existsSync(GENERATED_FILE) ? (JSON.parse(readFileSync(GENERATED_FILE, "utf8")) as { dishes: Dish[] }).dishes : [];
  return [...base, ...extra];
}

const dedupeKey = (name: string) =>
  name.toLowerCase().split(/[^a-z]+/).filter((w) => w && !["and", "with", "the", "a", "of", "in", "recipe"].includes(w)).map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w)).sort().join(" ");

// ─── Step: generate (more dish names) ───────────────────────

const REGIONS = [
  "Punjabi", "Kashmiri", "Himachali", "Uttarakhandi", "Haryanvi", "Rajasthani", "Gujarati", "Kathiawadi", "Sindhi", "Maharashtrian",
  "Malvani", "Goan", "Konkani", "Mangalorean", "Udupi", "Karnataka", "Coorgi", "Kerala", "Tamil Nadu", "Chettinad",
  "Andhra", "Telangana", "Hyderabadi", "Odia", "Bengali", "Bihari", "Uttar Pradesh", "Awadhi", "Mughlai", "Madhya Pradesh",
  "Chhattisgarhi", "Jharkhandi", "Assamese", "Manipuri", "Naga", "Meghalaya", "Mizo", "Tripuri", "Sikkimese", "Parsi",
  "Bohri", "Anglo-Indian", "Indo-Chinese", "Mumbai street food", "Delhi street food", "Kolkata street food", "South Indian tiffin",
];
const COURSES = [
  "breakfast dishes", "vegetarian curries and sabzis", "non-vegetarian curries", "breads and rice dishes", "snacks and street food",
  "sweets and desserts", "drinks and beverages", "dals, chutneys and sides",
];

async function generate(catalog: Dish[]) {
  const seen = new Set(catalog.map((d) => dedupeKey(d.name)));
  const indianCount = () => catalog.filter((d) => d.indian).length;
  const generated: Dish[] = existsSync(GENERATED_FILE) ? (JSON.parse(readFileSync(GENERATED_FILE, "utf8")) as { dishes: Dish[] }).dishes : [];
  log(`generate: ${indianCount()} Indian dishes in catalog, target ${TARGET}`);

  const schema = { type: "array", items: { type: "string" } };
  for (const region of REGIONS) {
    for (const course of COURSES) {
      if (indianCount() >= TARGET) break;
      const prompt = `List 40 distinct, commonly eaten ${region} ${course} as they are usually named in India (English transliteration). One dish per item, no descriptions, no duplicates, no generic categories.`;
      let names: string[];
      try {
        names = await generateJson<string[]>(prompt, schema);
      } catch (err) {
        if (err instanceof QuotaExhausted) throw err;
        log(`  ${region} / ${course}: skipped (${(err as Error).message})`);
        continue;
      }
      let added = 0;
      for (const raw of names) {
        const name = String(raw).replace(/\s+/g, " ").trim();
        const key = dedupeKey(name);
        if (name.length < 3 || name.length > 60 || !key || seen.has(key)) continue;
        seen.add(key);
        const dish: Dish = { name, aliases: [], cuisine: region, course, indian: true, sources: ["ai-generated"] };
        catalog.push(dish);
        generated.push(dish);
        added++;
      }
      log(`  ${region} / ${course}: +${added} (Indian total ${indianCount()})`);
      if (!DRY) writeFileSync(GENERATED_FILE, JSON.stringify({ note: "AI-generated dish names; nutrition is estimated by AI.", dishes: generated }, null, 0));
    }
  }
}

// ─── Step: nutrition (AI estimates for catalog dishes) ──────

/**
 * Compact output: short keys and a dish number instead of the name. Output tokens are what a
 * model spends most of its time on, so this is roughly 3x faster than long field names.
 */
const COMPACT: Record<string, keyof Nutrients> = {
  k: "calories", p: "protein_g", c: "carbs_g", f: "fat_g", fb: "fiber_g",
  su: "sugar_g", sf: "saturated_fat_g", na: "sodium_mg", ch: "cholesterol_mg",
};
const BATCH_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    properties: {
      i: { type: "integer" },
      s: { type: "string" },
      g: { type: "number" },
      ...Object.fromEntries(Object.keys(COMPACT).map((k) => [k, { type: "number" }])),
      h: { type: "integer" },
    },
    required: ["i", "s", "g", ...Object.keys(COMPACT), "h"],
  },
};

const num = (v: unknown) => Math.max(0, Math.round((Number(v) || 0) * 10) / 10);

function nutritionPrompt(batch: Dish[]) {
  const list = batch
    .map((d, j) => `${j + 1}. ${d.name}${d.aliases.length ? ` (also called ${d.aliases.slice(0, 2).join(", ")})` : ""}${d.cuisine ? ` [${d.cuisine}${d.course ? `, ${d.course}` : ""}]` : ""}`)
    .join("\n");
  return `You are a registered dietitian specialising in Indian and international home cooking.
For each dish below, estimate ONE typical home-style serving as commonly eaten in India, including usual cooking oil or ghee.
Use standard references (IFCT 2017, INDB, USDA).
Return a JSON array with one object per dish using these short keys:
i=dish number, s=serving (max 4 words, e.g. "1 bowl", "2 pieces"), g=grams, k=kcal, p=protein g, c=carbs g, f=fat g,
fb=fiber g, su=sugar g, sf=saturated fat g, na=sodium mg, ch=cholesterol mg, h=health score 1-10.
Use whole numbers or one decimal.

${list}`;
}

/** Turns one compact result into a cache row, or null if the estimate is obviously broken. */
function toRow(dish: Dish, r: Record<string, unknown>): CacheRow | null {
  const grams = num(r.g);
  const totals = emptyNutrients();
  for (const [short, key] of Object.entries(COMPACT)) totals[key] = num(r[short]);
  if (!grams || !totals.calories || totals.calories > 3000) return null;
  const analysis: Analysis = {
    is_food: true,
    meal_name: dish.name,
    items: [{ ...totals, name: dish.name, portion: String(r.s || "1 serving").slice(0, 60), grams: Math.round(grams) }],
    totals,
    health_score: Math.min(10, Math.max(1, Math.round(Number(r.h) || healthScore(totals)))),
    confidence: 0.6,
    insights: insights(totals),
  };
  return {
    cache_key: cacheKey({ name: dish.name }),
    name: dish.name,
    portion: null,
    notes: null,
    model: "catalog-ai",
    source: "ai-catalog",
    search_text: searchText(dish.name, dish.aliases),
    cuisine: dish.cuisine,
    serving_g: Math.round(grams),
    analysis,
  };
}

async function nutrition(catalog: Dish[], existing: Set<string>) {
  const todo = catalog
    .filter((d) => FORCE || !existing.has(cacheKey({ name: d.name })))
    .sort((a, b) => Number(b.indian) - Number(a.indian))
    .slice(0, LIMIT);
  const batches: Dish[][] = [];
  for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
  log(
    `nutrition: ${todo.length} dishes in ${batches.length} batches of ${BATCH} · ${CONCURRENCY} at a time · ${RPM} calls/min`,
  );
  if (DRY) return;

  let saved = 0;
  let done = 0;
  let next = 0;
  let stop: unknown = null;
  const started = Date.now();

  // A small worker pool: each worker takes the next batch until none are left (or the quota runs out)
  const worker = async () => {
    while (!stop && next < batches.length) {
      const index = next++;
      const batch = batches[index];
      let results: Record<string, unknown>[];
      try {
        results = await generateJson<Record<string, unknown>[]>(nutritionPrompt(batch), BATCH_SCHEMA);
      } catch (err) {
        if (err instanceof QuotaExhausted) {
          stop = err;
          return;
        }
        done++;
        log(`  batch ${index + 1}/${batches.length}: skipped (${(err as Error).message.slice(0, 120)})`);
        continue;
      }
      const rows = batch
        .map((dish, j) => {
          const r = results.find((x) => Number(x.i) === j + 1) ?? results[j];
          return r ? toRow(dish, r) : null;
        })
        .filter((r): r is CacheRow => r !== null);
      await upsertRows(rows);
      rows.forEach((r) => existing.add(r.cache_key));
      saved += rows.length;
      done++;
      const perMin = (saved / ((Date.now() - started) / 60_000)).toFixed(0);
      const etaMin = Math.round(((batches.length - done) * BATCH) / Math.max(1, Number(perMin)));
      log(`  batch ${index + 1}/${batches.length}: saved ${rows.length}/${batch.length} · total ${saved} · ${perMin} dishes/min · ~${etaMin} min left`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batches.length) }, worker));
  if (stop) throw stop;
}

// ─── Steps: diet and price (for the food ideas) ─────────────

/** Runs `fn` over `items` with at most `size` in flight; stops taking new work after the first failure and rethrows it. */
async function inPool<T>(items: T[], size: number, fn: (item: T, index: number) => Promise<void>) {
  let next = 0;
  let failure: unknown = null;
  const worker = async () => {
    while (!failure && next < items.length) {
      const index = next++;
      try {
        await fn(items[index], index);
      } catch (err) {
        failure ??= err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  if (failure) throw failure;
}

/** Rows the food ideas can use: real dish data, plus popular dishes people typed in. */
const IDEA_SOURCES = ["indb", "ai-catalog", "ai"];
const DIETS = ["vegan", "vegetarian", "eggetarian", "non_vegetarian"] as const;
type DietLabel = (typeof DIETS)[number];
const STRICTNESS: Record<DietLabel, number> = { vegan: 0, vegetarian: 1, eggetarian: 2, non_vegetarian: 3 };

type IdeaRow = { cache_key: string; name: string; cuisine: string | null; analysis: { items?: { name?: string; portion?: string }[]; totals?: Record<string, number> } };

async function* pages(select: string, filter: (q: any) => any): AsyncGenerator<IdeaRow[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  for (let from = 0; ; from += 1000) {
    const { data, error } = await filter(db.from("analysis_cache").select(select).in("source", IDEA_SOURCES)).range(from, from + 999);
    if (error) throw new Error(`Reading rows failed: ${error.message}`);
    if (!data?.length) return;
    yield data as IdeaRow[];
    if (data.length < 1000) return;
  }
}

const DIET_SCHEMA = {
  type: "array",
  items: { type: "object", properties: { i: { type: "integer" }, d: { type: "string", enum: [...DIETS] } }, required: ["i", "d"] },
};

function dietPrompt(batch: IdeaRow[]) {
  const list = batch
    .map((r, j) => {
      const parts = (r.analysis.items ?? []).map((it) => it.name).filter((n) => n && n !== r.name);
      return `${j + 1}. ${r.name}${r.cuisine ? ` [${r.cuisine}]` : ""}${parts.length ? ` (items: ${parts.slice(0, 8).join(", ")})` : ""}`;
    })
    .join("\n");
  return `Classify each dish below by diet, using the Indian convention. Dish names can be in any Indian language
(murgh, kozhi, kodi = chicken; meen, machli, maach, maas, masor, chingri, jhinga = fish or prawn; gosht, mamsam = mutton; anda, mutta = egg).
- non_vegetarian: any meat, poultry, fish, seafood, or their stock, fat or liver.
- eggetarian: no meat or fish, but egg (or mayonnaise) is an ingredient.
- vegetarian: no meat, fish or egg, but dairy, ghee, butter, curd, paneer, cream, honey, gelatin, or a dish that is normally made with them.
- vegan: plant-based only. Do not call a dish vegan if it is normally made with ghee, butter, curd, milk or cream (dal tadka, paratha, naan, pulao, biryani, halwa, korma, kheer and so on).
When unsure, pick the stricter label (the one with more animal products).
Return a JSON array with one object per dish: i = dish number, d = the label.

${list}`;
}

async function diet() {
  const skipped = new Set<string>();
  let total = 0;
  let changed = 0;
  for (;;) {
    const todo: IdeaRow[] = [];
    for await (const page of pages("cache_key, name, cuisine, analysis", (q) => q.is("diet", null))) todo.push(...page.filter((r) => !skipped.has(r.cache_key)));
    const rows = todo.slice(0, LIMIT);
    if (!rows.length) break;
    const batches: IdeaRow[][] = [];
    for (let i = 0; i < rows.length; i += BATCH) batches.push(rows.slice(i, i + BATCH));
    log(`diet: ${rows.length} dishes to classify in ${batches.length} batches of ${BATCH} · ${CONCURRENCY} at a time · up to ${RPM} calls/min`);
    if (DRY) return;

    let progress = 0;
    await inPool(batches, CONCURRENCY, async (batch, n) => {
      let results: { i: number; d: DietLabel }[];
      try {
        results = await generateJson(dietPrompt(batch), DIET_SCHEMA);
      } catch (err) {
        if (err instanceof QuotaExhausted) throw err;
        log(`  batch ${n + 1}/${batches.length}: skipped (${(err as Error).message.slice(0, 120)})`);
        batch.forEach((r) => skipped.add(r.cache_key));
        return;
      }
      const byLabel = new Map<DietLabel, string[]>();
      batch.forEach((r, j) => {
        const ai = results.find((x) => Number(x.i) === j + 1)?.d;
        if (!ai || !(ai in STRICTNESS)) return void skipped.add(r.cache_key);
        const rule = dietOfDish(r.name, (r.analysis.items ?? []).map((it) => it.name ?? ""));
        const label = STRICTNESS[rule] > STRICTNESS[ai] ? rule : ai; // the stricter of the two
        if (label !== ai) changed++;
        byLabel.set(label, [...(byLabel.get(label) ?? []), r.cache_key]);
      });
      for (const [label, keys] of byLabel) {
        const { error } = await db.from("analysis_cache").update({ diet: label }).in("cache_key", keys);
        if (error) throw new Error(`Saving diets failed: ${error.message}`);
        total += keys.length;
        progress += keys.length;
      }
      log(`  batch ${n + 1}/${batches.length}: classified ${batch.length} · total ${total} · ${changed} made stricter by the name check`);
    });
    if (!progress) break; // nothing new was saved this pass; don't loop on rows that keep failing
  }
  log(`diet: done (${total} rows)`);
}

const PRICE_SCHEMA = {
  type: "array",
  items: { type: "object", properties: { i: { type: "integer" }, r: { type: "integer" } }, required: ["i", "r"] },
};

function pricePrompt(batch: IdeaRow[]) {
  const list = batch.map((r, j) => `${j + 1}. ${r.name} — ${r.analysis.items?.[0]?.portion ?? "1 serving"}`).join("\n");
  return `Estimate a typical price in Indian rupees for ONE serving of each dish: what it costs to cook at home or to buy at a casual local eatery in a mid-sized Indian city in 2026 (not a hotel or fine-dining price).
Return a JSON array with one object per dish: i = dish number, r = whole rupees (between 3 and 1500).

${list}`;
}

async function price() {
  const skipped = new Set<string>();
  const todo: IdeaRow[] = [];
  // Only dishes the ideas can pick: rich in protein or fiber for their calories
  for await (const page of pages("cache_key, name, cuisine, analysis", (q) => q.is("price_inr", null).not("diet", "is", null))) {
    for (const r of page) {
      const t = r.analysis.totals ?? {};
      const kcal = Number(t.calories) || 0;
      if (kcal < 40 || kcal > 900) continue;
      if ((Number(t.protein_g) >= 5 && (Number(t.protein_g) / kcal) * 100 >= 3) || (Number(t.fiber_g) >= 3 && (Number(t.fiber_g) / kcal) * 100 >= 1.5)) todo.push(r);
    }
  }
  const rows = todo.slice(0, LIMIT);
  const batches: IdeaRow[][] = [];
  for (let i = 0; i < rows.length; i += BATCH) batches.push(rows.slice(i, i + BATCH));
  log(`price: ${rows.length} dishes in ${batches.length} batches of ${BATCH} · ${RPM} calls/min`);
  if (DRY) return;

  let total = 0;
  await inPool(batches, CONCURRENCY, async (batch, n) => {
    let results: { i: number; r: number }[];
    try {
      results = await generateJson(pricePrompt(batch), PRICE_SCHEMA);
    } catch (err) {
      if (err instanceof QuotaExhausted) throw err;
      log(`  batch ${n + 1}/${batches.length}: skipped (${(err as Error).message.slice(0, 120)})`);
      return;
    }
    for (const [j, r] of batch.entries()) {
      const rupees = Math.round(Number(results.find((x) => Number(x.i) === j + 1)?.r));
      if (!(rupees >= 3 && rupees <= 1500) || skipped.has(r.cache_key)) continue;
      const { error } = await db.from("analysis_cache").update({ price_inr: rupees }).eq("cache_key", r.cache_key);
      if (error) throw new Error(`Saving prices failed: ${error.message}`);
      total++;
    }
    log(`  batch ${n + 1}/${batches.length}: total ${total}`);
  });
  log(`price: done (${total} rows)`);
}

// ─── Step: embed ────────────────────────────────────────────

/** The free embedding quota counts each text, so send small batches and wait out per-minute limits. */
const EMBED_BATCH = Math.min(100, Math.max(10, Number(opt("embed-batch", "50"))));

async function embedWithQuota(texts: string[]) {
  for (let attempt = 0; attempt < 15; attempt++) {
    await throttle();
    try {
      return await embedTexts(texts, "RETRIEVAL_DOCUMENT", { retries: 0 });
    } catch (err) {
      const quota = quotaInfo(err);
      if (quota?.perDay) throw new QuotaExhausted(`embedding daily quota used up${quota.limit ? ` (${quota.limit}/day)` : ""}`);
      if (!quota && !isRetryable(err)) throw err;
      const wait = quota?.retryMs ?? 15_000 * (attempt + 1);
      log(`  embeddings ${quota ? "per-minute limit" : "busy"}; waiting ${Math.round(wait / 1000)}s`);
      await sleep(wait);
    }
  }
  throw new Error("Embedding unavailable after retries");
}

async function embed() {
  let total = 0;
  for (;;) {
    const { data, error } = await db.from("analysis_cache").select("cache_key, name, search_text, embed_text").or("embedding.is.null,embedded_at.is.null").limit(500);
    if (error) throw new Error(`Reading rows to embed failed: ${error.message}`);
    if (!data.length) break;
    if (DRY) {
      log(`embed: ${data.length}+ rows need embeddings [dry run]`);
      return;
    }
    for (let i = 0; i < data.length; i += EMBED_BATCH) {
      const chunk = data.slice(i, i + EMBED_BATCH);
      const vectors = await embedWithQuota(chunk.map((r) => r.embed_text || r.search_text || r.name));
      const { error: setError } = await db.rpc("set_cache_embeddings", {
        p_rows: chunk.map((r, j) => ({ cache_key: r.cache_key, embedding: toVector(vectors[j]) })),
      });
      if (setError) throw new Error(`Saving embeddings failed: ${setError.message}`);
      total += chunk.length;
      log(`  embedded ${total}`);
    }
  }
  log(`embed: done (${total} rows)`);
}

// ─── Main ───────────────────────────────────────────────────

async function main() {
  log(`steps: ${STEPS.join(", ")}${DRY ? " · dry run" : ""}${FORCE ? " · force" : ""} · ${PROVIDER === "autodesk" ? "provider: Autodesk AI gateway" : `models: ${SCRIPT_MODELS.join(", ")}`}`);
  const existing = await existingKeys();
  log(`analysis_cache has ${existing.size} rows`);
  const catalog = loadCatalog();
  log(`catalog: ${catalog.length} dishes (${catalog.filter((d) => d.indian).length} Indian)`);

  try {
    if (STEPS.includes("seed")) await seed(existing);
    if (STEPS.includes("generate")) await generate(catalog);
    if (STEPS.includes("nutrition")) await nutrition(catalog, existing);
    if (STEPS.includes("diet")) await diet();
    if (STEPS.includes("price")) await price();
  } catch (err) {
    if (!(err instanceof QuotaExhausted)) throw err;
    log(`Daily AI quota reached; stopping here. Re-run tomorrow to continue (finished work is saved). ${err.message}`);
  }
  if (STEPS.includes("embed")) {
    try {
      await embed();
    } catch (err) {
      if (!(err instanceof QuotaExhausted)) throw err;
      log(`${err.message}; re-run later to finish embedding (finished rows are saved).`);
    }
  }
  log("done");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
