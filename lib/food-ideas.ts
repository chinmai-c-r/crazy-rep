import { dietAllows } from "./diet";
import type { Diet } from "./types";

/**
 * Indian foods for suggestions, from cheap staples to regional and restaurant dishes. Price is information, not a filter:
 * suggestions mix price bands unless someone asks for a budget.
 * Nutrition is per the serving shown (home-style or street-stall portions, rounded from IFCT/INDB values).
 * `rupees` is a rough 2026 price for that serving made at home or bought locally. It varies by city and season,
 * so it is only ever shown as "about ₹X". `diet` is the strictest diet the food suits (vegan suits everyone).
 */
export type FoodIdea = { name: string; serving: string; rupees: number; kcal: number; protein_g: number; fiber_g: number; diet: Diet; region?: string };

export const FOOD_IDEAS: FoodIdea[] = [
  // Pulses and legumes: the cheapest protein and fiber
  { name: "Moong dal", serving: "1 katori (150 g)", rupees: 8, kcal: 120, protein_g: 8, fiber_g: 4, diet: "vegan" },
  { name: "Toor dal", serving: "1 katori (150 g)", rupees: 8, kcal: 130, protein_g: 7, fiber_g: 3, diet: "vegan" },
  { name: "Palak dal", serving: "1 katori (150 g)", rupees: 12, kcal: 150, protein_g: 9, fiber_g: 5, diet: "vegan" },
  { name: "Boiled kala chana", serving: "1 katori (100 g)", rupees: 10, kcal: 165, protein_g: 9, fiber_g: 7, diet: "vegan" },
  { name: "Rajma", serving: "1 katori (150 g)", rupees: 12, kcal: 140, protein_g: 8, fiber_g: 6, diet: "vegan" },
  { name: "Sprouts salad", serving: "1 bowl (100 g)", rupees: 8, kcal: 100, protein_g: 7, fiber_g: 5, diet: "vegan" },
  { name: "Soya chunks curry", serving: "30 g dry, cooked", rupees: 9, kcal: 100, protein_g: 15, fiber_g: 4, diet: "vegan" },
  { name: "Roasted chana", serving: "30 g handful", rupees: 7, kcal: 110, protein_g: 6, fiber_g: 5, diet: "vegan" },
  { name: "Sattu drink", serving: "2 tbsp (30 g) in water", rupees: 6, kcal: 105, protein_g: 6, fiber_g: 3, diet: "vegan" },
  { name: "Roasted peanuts", serving: "30 g handful", rupees: 6, kcal: 170, protein_g: 8, fiber_g: 3, diet: "vegan" },
  { name: "Besan chilla", serving: "2 chillas", rupees: 15, kcal: 200, protein_g: 10, fiber_g: 4, diet: "vegan" },
  { name: "Moong dal chilla", serving: "2 chillas", rupees: 14, kcal: 180, protein_g: 12, fiber_g: 4, diet: "vegan" },
  // Grains and breakfast
  { name: "Roti", serving: "1 whole wheat roti", rupees: 3, kcal: 100, protein_g: 3, fiber_g: 2.5, diet: "vegan" },
  { name: "Ragi roti", serving: "1 roti", rupees: 5, kcal: 110, protein_g: 3, fiber_g: 3, diet: "vegan" },
  { name: "Idli with sambar", serving: "3 idlis", rupees: 25, kcal: 230, protein_g: 8, fiber_g: 3, diet: "vegan" },
  { name: "Vegetable dalia khichdi", serving: "1 bowl (250 g)", rupees: 12, kcal: 220, protein_g: 8, fiber_g: 5, diet: "vegan" },
  { name: "Oats upma", serving: "1 bowl (200 g)", rupees: 15, kcal: 200, protein_g: 7, fiber_g: 4, diet: "vegan" },
  { name: "Boiled corn", serving: "1 cob", rupees: 15, kcal: 100, protein_g: 3, fiber_g: 3, diet: "vegan" },
  { name: "Mixed vegetable sabzi", serving: "1 katori (150 g)", rupees: 15, kcal: 110, protein_g: 3, fiber_g: 4, diet: "vegan" },
  // Dairy
  { name: "Curd", serving: "1 katori (150 g)", rupees: 10, kcal: 90, protein_g: 5, fiber_g: 0, diet: "vegetarian" },
  { name: "Chaas (buttermilk)", serving: "1 glass (250 ml)", rupees: 8, kcal: 40, protein_g: 2, fiber_g: 0, diet: "vegetarian" },
  { name: "Milk", serving: "1 glass (250 ml)", rupees: 15, kcal: 150, protein_g: 8, fiber_g: 0, diet: "vegetarian" },
  { name: "Paneer bhurji", serving: "100 g paneer", rupees: 40, kcal: 265, protein_g: 18, fiber_g: 1, diet: "vegetarian" },
  // Fruit (in season is cheapest)
  { name: "Banana", serving: "1 medium", rupees: 6, kcal: 105, protein_g: 1, fiber_g: 3, diet: "vegan" },
  { name: "Guava", serving: "1 medium", rupees: 10, kcal: 70, protein_g: 1, fiber_g: 5, diet: "vegan" },
  { name: "Papaya", serving: "1 bowl (150 g)", rupees: 10, kcal: 60, protein_g: 1, fiber_g: 3, diet: "vegan" },
  // Eggs and non-veg
  { name: "Boiled eggs", serving: "2 eggs", rupees: 14, kcal: 140, protein_g: 12, fiber_g: 0, diet: "eggetarian" },
  { name: "Egg bhurji", serving: "2 eggs", rupees: 20, kcal: 190, protein_g: 13, fiber_g: 0.5, diet: "eggetarian" },
  { name: "Egg curry", serving: "2 eggs with gravy", rupees: 30, kcal: 250, protein_g: 13, fiber_g: 1, diet: "eggetarian" },
  { name: "Home-cooked chicken curry", serving: "100 g chicken", rupees: 45, kcal: 190, protein_g: 20, fiber_g: 1, diet: "non_vegetarian" },
  { name: "Grilled chicken breast", serving: "100 g", rupees: 30, kcal: 165, protein_g: 31, fiber_g: 0, diet: "non_vegetarian" },
  { name: "Rohu or catla fish curry", serving: "100 g fish", rupees: 35, kcal: 150, protein_g: 18, fiber_g: 0.5, diet: "non_vegetarian" },
  // Regional and full-plate dishes (home or restaurant), so suggestions aren't only staples
  { name: "Ragi mudde with saaru", serving: "2 balls with saaru", rupees: 25, kcal: 300, protein_g: 8, fiber_g: 6, diet: "vegan", region: "Karnataka" },
  { name: "Jolada rotti with palya", serving: "2 rotti with a vegetable side", rupees: 20, kcal: 240, protein_g: 6, fiber_g: 5, diet: "vegan", region: "Karnataka" },
  { name: "Bisi bele bath", serving: "1 plate (250 g)", rupees: 40, kcal: 330, protein_g: 10, fiber_g: 7, diet: "vegetarian", region: "Karnataka" },
  { name: "Neer dosa with coconut chutney", serving: "3 dosas", rupees: 35, kcal: 280, protein_g: 5, fiber_g: 2, diet: "vegan", region: "Karnataka" },
  { name: "Pesarattu with ginger chutney", serving: "2 dosas", rupees: 30, kcal: 260, protein_g: 12, fiber_g: 5, diet: "vegan", region: "Andhra" },
  { name: "Ragi dosa", serving: "2 dosas", rupees: 30, kcal: 200, protein_g: 5, fiber_g: 4, diet: "vegan", region: "South India" },
  { name: "Masala dosa", serving: "1 dosa with sambar and chutney", rupees: 60, kcal: 350, protein_g: 7, fiber_g: 3, diet: "vegetarian", region: "South India" },
  { name: "Vegetable uttapam", serving: "1 large uttapam", rupees: 40, kcal: 260, protein_g: 7, fiber_g: 4, diet: "vegan", region: "South India" },
  { name: "Sambar rice", serving: "1 plate", rupees: 30, kcal: 320, protein_g: 9, fiber_g: 5, diet: "vegan", region: "South India" },
  { name: "Curd rice", serving: "1 bowl (250 g)", rupees: 25, kcal: 230, protein_g: 7, fiber_g: 1, diet: "vegetarian", region: "South India" },
  { name: "Avial with red rice", serving: "1 plate", rupees: 60, kcal: 380, protein_g: 8, fiber_g: 7, diet: "vegan", region: "Kerala" },
  { name: "Dhokla", serving: "4 pieces", rupees: 30, kcal: 160, protein_g: 6, fiber_g: 2, diet: "vegetarian", region: "Gujarat" },
  { name: "Methi thepla", serving: "2 theplas", rupees: 25, kcal: 240, protein_g: 7, fiber_g: 4, diet: "vegetarian", region: "Gujarat" },
  { name: "Misal pav", serving: "1 plate", rupees: 60, kcal: 450, protein_g: 14, fiber_g: 9, diet: "vegetarian", region: "Maharashtra" },
  { name: "Palak paneer", serving: "1 katori (150 g)", rupees: 60, kcal: 250, protein_g: 12, fiber_g: 3, diet: "vegetarian", region: "North India" },
  { name: "Paneer tikka", serving: "6 pieces (150 g)", rupees: 120, kcal: 330, protein_g: 20, fiber_g: 2, diet: "vegetarian", region: "North India" },
  { name: "Dal makhani", serving: "1 katori (150 g)", rupees: 50, kcal: 250, protein_g: 9, fiber_g: 5, diet: "vegetarian", region: "Punjab" },
  { name: "Chole", serving: "1 katori (150 g)", rupees: 35, kcal: 210, protein_g: 9, fiber_g: 7, diet: "vegan", region: "Punjab" },
  { name: "Rajma chawal", serving: "1 plate", rupees: 45, kcal: 450, protein_g: 14, fiber_g: 9, diet: "vegan", region: "North India" },
  { name: "Aloo paratha", serving: "1 paratha with curd", rupees: 30, kcal: 330, protein_g: 10, fiber_g: 4, diet: "vegetarian", region: "North India" },
  { name: "Vegetable pulao", serving: "1 plate", rupees: 40, kcal: 300, protein_g: 7, fiber_g: 4, diet: "vegetarian" },
  { name: "Vegetable biryani with raita", serving: "1 plate", rupees: 100, kcal: 450, protein_g: 11, fiber_g: 5, diet: "vegetarian", region: "Hyderabad" },
  { name: "Tofu bhurji", serving: "100 g tofu", rupees: 40, kcal: 140, protein_g: 14, fiber_g: 1, diet: "vegan" },
  { name: "Greek yogurt with nuts", serving: "1 bowl (200 g)", rupees: 90, kcal: 220, protein_g: 18, fiber_g: 1, diet: "vegetarian" },
  { name: "Almonds", serving: "30 g (about 25)", rupees: 25, kcal: 170, protein_g: 6, fiber_g: 3.5, diet: "vegan" },
  { name: "Roasted makhana", serving: "30 g", rupees: 25, kcal: 105, protein_g: 3, fiber_g: 1, diet: "vegan" },
  { name: "Egg biryani with raita", serving: "1 plate", rupees: 110, kcal: 450, protein_g: 16, fiber_g: 3, diet: "eggetarian", region: "Hyderabad" },
  { name: "Tandoori chicken", serving: "2 pieces (150 g)", rupees: 150, kcal: 280, protein_g: 35, fiber_g: 0, diet: "non_vegetarian", region: "North India" },
  { name: "Chicken tikka", serving: "6 pieces", rupees: 180, kcal: 300, protein_g: 38, fiber_g: 1, diet: "non_vegetarian", region: "North India" },
  { name: "Chicken biryani", serving: "1 plate", rupees: 180, kcal: 500, protein_g: 25, fiber_g: 3, diet: "non_vegetarian", region: "Hyderabad" },
  { name: "Fish fry", serving: "1 piece (100 g)", rupees: 150, kcal: 220, protein_g: 22, fiber_g: 0, diet: "non_vegetarian", region: "Coastal" },
  { name: "Macher jhol (fish curry)", serving: "100 g fish with gravy", rupees: 80, kcal: 160, protein_g: 18, fiber_g: 1, diet: "non_vegetarian", region: "Bengal" },
  { name: "Prawn masala", serving: "100 g prawns", rupees: 140, kcal: 150, protein_g: 20, fiber_g: 1, diet: "non_vegetarian", region: "Coastal" },
  { name: "Mutton curry", serving: "100 g mutton", rupees: 150, kcal: 240, protein_g: 18, fiber_g: 1, diet: "non_vegetarian" },
];

export type Need = "protein" | "fiber";

export type FoodPick = FoodIdea & { per100Rupees: number };

/**
 * The foods that give the most of a nutrient per rupee for this diet, cheapest wins ties.
 * `maxKcal` keeps a pick within the calories someone has left, `maxRupees` within a budget for one serving.
 */
export function cheapestFor(need: Need, diet: Diet, opts: { maxKcal?: number; maxRupees?: number; limit?: number } = {}): FoodPick[] {
  const key = need === "protein" ? "protein_g" : "fiber_g";
  return FOOD_IDEAS.filter((f) => dietAllows(diet, f.diet) && f[key] >= (need === "protein" ? 5 : 3) && (opts.maxKcal === undefined || f.kcal <= opts.maxKcal) && (opts.maxRupees === undefined || f.rupees <= opts.maxRupees))
    .map((f) => ({ ...f, per100Rupees: Math.round((f[key] / f.rupees) * 100) }))
    .sort((a, b) => b.per100Rupees - a.per100Rupees || a.rupees - b.rupees)
    .slice(0, opts.limit ?? 4);
}

export type PriceTier = "budget" | "everyday" | "treat";

/** Rough price band for one serving: up to ₹20 budget, up to ₹60 everyday, above that a treat. */
export const tierOf = (f: Pick<FoodIdea, "rupees">): PriceTier => (f.rupees <= 20 ? "budget" : f.rupees <= 60 ? "everyday" : "treat");

/**
 * A varied set of foods for a nutrient: the most nutritious per calorie first, then mixed across price bands and regions so the
 * list isn't all cheap staples or all restaurant food. Pass `maxRupees` only when someone has asked for a budget.
 */
export function variedFor(need: Need, diet: Diet, opts: { maxKcal?: number; maxRupees?: number; limit?: number } = {}): FoodIdea[] {
  const key = need === "protein" ? "protein_g" : "fiber_g";
  const score = (f: FoodIdea) => (f[key] / f.kcal) * Math.sqrt(f[key]);
  const pool = FOOD_IDEAS.filter((f) => dietAllows(diet, f.diet) && f[key] >= (need === "protein" ? 5 : 3) && (f[key] / f.kcal) * 100 >= (need === "protein" ? 3 : 1.5) && (opts.maxKcal === undefined || f.kcal <= opts.maxKcal) && (opts.maxRupees === undefined || f.rupees <= opts.maxRupees)).sort(
    (a, b) => score(b) - score(a),
  );
  const bands: Record<PriceTier, FoodIdea[]> = { budget: [], everyday: [], treat: [] };
  for (const f of pool) bands[tierOf(f)].push(f);
  // One from each band in turn, never more than two dishes from one region
  const out: FoodIdea[] = [];
  const regions = new Map<string, number>();
  const limit = opts.limit ?? 4;
  let took = true;
  while (out.length < limit && took) {
    took = false;
    for (const band of ["everyday", "budget", "treat"] as const) {
      if (out.length >= limit) break;
      const i = bands[band].findIndex((f) => !f.region || (regions.get(f.region) ?? 0) < 2);
      if (i === -1) continue;
      const [f] = bands[band].splice(i, 1);
      if (f.region) regions.set(f.region, (regions.get(f.region) ?? 0) + 1);
      out.push(f);
      took = true;
    }
  }
  return out;
}

/** "Moong dal (1 katori (150 g), about ₹8): 8 g protein, 120 kcal" */
export const describeFood = (f: FoodIdea) => `${f.name} (${f.serving}, about ₹${f.rupees}): ${f.protein_g} g protein, ${f.fiber_g} g fiber, ${f.kcal} kcal`;

export type Fix = { food: FoodIdea; servings: number; rupees: number; gives: number; short: boolean };

/**
 * The cheapest way to cover a daily shortfall of `deficit` grams with one food: how many servings, what that costs and what it gives.
 * Capped at 3 servings so it stays realistic; `short` is true when even that doesn't cover it.
 */
export function cheapestFix(need: Need, deficit: number, diet: Diet): Fix | null {
  const key = need === "protein" ? "protein_g" : "fiber_g";
  const best = cheapestFor(need, diet, { limit: 1 })[0];
  if (!best || deficit <= 0) return null;
  const servings = Math.min(3, Math.max(1, Math.ceil(deficit / best[key])));
  return { food: best, servings, rupees: best.rupees * servings, gives: Math.round(best[key] * servings * 10) / 10, short: best[key] * servings < deficit };
}
