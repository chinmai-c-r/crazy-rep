import "server-only";
import { dietAllows } from "./diet";
import { dietOfDish } from "./food-diet";
import { createAdmin } from "./supabase/server";
import type { Diet } from "./types";

/**
 * Food ideas for a nutrient, read from analysis_cache (INDB, the dish catalog and popular dishes people logged), so the
 * list grows with the cache instead of living in the code. A dish is only used once it has a `diet`
 * (classified by `npm run food:enrich`); `price_inr` is optional and shown only when known.
 */
export type FoodIdea = {
  name: string;
  /** "1 bowl (≈180 g)" */
  serving: string;
  /** Rough price of one serving in rupees; null when not estimated yet */
  rupees: number | null;
  kcal: number;
  protein_g: number;
  fiber_g: number;
  diet: Diet;
  /** Where the dish is from, when it isn't just "Indian" */
  region?: string;
};

export type Need = "protein" | "fiber";
export type PriceTier = "budget" | "everyday" | "treat";

/** Up to ₹20 budget, up to ₹60 everyday, above that a treat. A dish with no price counts as everyday. */
export const tierOf = (f: Pick<FoodIdea, "rupees">): PriceTier => (f.rupees === null || (f.rupees > 20 && f.rupees <= 60) ? "everyday" : f.rupees <= 20 ? "budget" : "treat");

type Row = { name: string; cuisine: string | null; serving_g: number | null; portion: string | null; kcal: number; protein_g: number; fiber_g: number; price_inr: number | null; diet: Diet };

/** "North Indian Recipes" → "North Indian"; the catch-all "Indian" says nothing, so it's dropped. */
const regionOf = (cuisine: string | null) => {
  const c = (cuisine ?? "").replace(/\s+recipes?$/i, "").trim();
  return c && !/^(indian|fusion|world|asian|continental)$/i.test(c) ? c : undefined;
};

const toIdea = (r: Row): FoodIdea => {
  const grams = Number(r.serving_g) || 0;
  const portion = (r.portion ?? "1 serving").trim();
  return {
    name: r.name.trim(),
    serving: grams && !/\bg\b|gm|ml/i.test(portion) ? `${portion} (≈${Math.round(grams)} g)` : portion,
    rupees: r.price_inr === null ? null : Number(r.price_inr),
    kcal: Math.round(Number(r.kcal)),
    protein_g: Math.round(Number(r.protein_g) * 10) / 10,
    fiber_g: Math.round(Number(r.fiber_g) * 10) / 10,
    diet: r.diet,
    region: regionOf(r.cuisine),
  };
};

/** Candidates change rarely, so each server instance keeps them for an hour instead of asking the database every time. */
const cache = new Map<string, { at: number; foods: FoodIdea[] }>();
const TTL_MS = 60 * 60_000;

async function candidates(need: Need, diet: Diet, maxKcal: number): Promise<FoodIdea[]> {
  const key = `${need}|${diet}|${Math.round(maxKcal / 100)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.foods;
  const { data, error } = await createAdmin().rpc("food_idea_candidates", { p_need: need, p_diet: diet, p_max_kcal: maxKcal, p_limit: 150 });
  if (error) {
    // The function or columns may not exist yet (migration pending): no ideas rather than a broken page
    console.warn("food ideas unavailable", error.message);
    return [];
  }
  const foods = ((data ?? []) as Row[])
    // Belt and braces: the name check can only make a dish stricter, never looser
    .filter((r) => !NOT_A_DISH.test(r.name.trim()) && !BARE_CONDIMENT(r.name, r.portion) && dietAllows(diet, dietOfDish(r.name)) && dietAllows(diet, r.diet))
    .map(toIdea);
  cache.set(key, { at: Date.now(), foods });
  return foods;
}

const STOP = new Set(["with", "and", "style", "recipe", "indian", "curry", "masala", "gravy", "bowl", "plate", "easy", "homemade", "special", "spicy", "mixed", "fresh"]);

/** Spices, sauces, fats and bases: rich per calorie, but not a dish. Keep in step with the name check in food_idea_candidates(). */
/** A bare "100 g" row of a spice mix, pickle or chutney is an ingredient, not a serving. */
export const BARE_CONDIMENT = (name: string, portion: string | null) => /^100 ?g$/i.test((portion ?? "").trim()) && /(masala|pickle|achar|chutney|jam|murabba|podi)$/i.test(name.trim());
export const NOT_A_DISH = /(powder|spice|blend|seasoning|sauce|dressing|paste|syrup|marinade|stock|premix|aspic|jellied|jelly|\b(oil|ghee|butter|masala mix|mix|essence|extract)$)/i;
/** The words that say what a dish is mainly made of, so five kinds of "kala chana" don't fill the list. */
const mainWords = (name: string) => name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && !STOP.has(w));

/**
 * A varied set of dishes for a nutrient and diet: the most nutritious per calorie first, then spread across price bands, regions
 * and main ingredients so the list isn't one dish ten ways. Pass `maxRupees` only when someone has asked for a budget
 * (dishes without a price are left out then, since they can't be checked).
 */
export async function foodsFor(need: Need, diet: Diet, opts: { maxKcal?: number; maxRupees?: number; limit?: number } = {}): Promise<FoodIdea[]> {
  const limit = opts.limit ?? 4;
  const pool = (await candidates(need, diet, opts.maxKcal ?? 900)).filter(
    (f) => (opts.maxKcal === undefined || f.kcal <= opts.maxKcal) && (opts.maxRupees === undefined || (f.rupees !== null && f.rupees <= opts.maxRupees)),
  );
  return pickVaried(pool, limit);
}

/** Spreads a ranked list across price bands, regions and main ingredients. Exported for tests. */
export function pickVaried(pool: FoodIdea[], limit: number): FoodIdea[] {
  const bands: Record<PriceTier, FoodIdea[]> = { budget: [], everyday: [], treat: [] };
  for (const f of pool) bands[tierOf(f)].push(f);

  const out: FoodIdea[] = [];
  const regions = new Map<string, number>();
  const used = new Set<string>();
  const fresh = (f: FoodIdea) => (!f.region || (regions.get(f.region) ?? 0) < 2) && !mainWords(f.name).some((w) => used.has(w));
  let took = true;
  while (out.length < limit && took) {
    took = false;
    for (const band of ["everyday", "budget", "treat"] as const) {
      if (out.length >= limit) break;
      const i = bands[band].findIndex(fresh);
      if (i === -1) continue;
      const [f] = bands[band].splice(i, 1);
      if (f.region) regions.set(f.region, (regions.get(f.region) ?? 0) + 1);
      mainWords(f.name).forEach((w) => used.add(w));
      out.push(f);
      took = true;
    }
  }
  return out;
}

export type Fix = { food: FoodIdea; servings: number; rupees: number | null; gives: number; short: boolean };

/** How many servings of one dish (up to 3) cover a daily shortfall of `deficit` grams, and what that gives and costs. */
export function fixFrom(food: FoodIdea | undefined, need: Need, deficit: number): Fix | null {
  if (!food || deficit <= 0) return null;
  const per = need === "protein" ? food.protein_g : food.fiber_g;
  if (per <= 0) return null;
  const servings = Math.min(3, Math.max(1, Math.ceil(deficit / per)));
  return { food, servings, rupees: food.rupees === null ? null : food.rupees * servings, gives: Math.round(per * servings * 10) / 10, short: per * servings < deficit };
}
