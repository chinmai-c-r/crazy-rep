import { NextResponse } from "next/server";
import { z } from "zod";
import { dietOf } from "@/lib/diet";
import { fixFrom, foodsFor } from "@/lib/food-ideas";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 30;

const querySchema = z.object({
  need: z.enum(["protein", "fiber"]),
  limit: z.coerce.number().int().min(1).max(12).default(4),
  /** Grams still missing per day; when given, the answer includes how many servings of the best dish close it */
  deficit: z.coerce.number().min(0).max(500).optional(),
});

/** Food ideas for a nutrient, for the signed-in person's diet, from analysis_cache. */
export async function GET(request: Request) {
  const db = await createClient();
  const { data: auth } = await db.auth.getClaims();
  if (!auth?.claims) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const q = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!q.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const { data: profile } = await db.from("profiles").select("*").maybeSingle();
  const diet = dietOf(profile);
  const foods = await foodsFor(q.data.need, diet, { limit: q.data.limit });
  return NextResponse.json({ foods, fix: q.data.deficit ? fixFrom(foods[0], q.data.need, q.data.deficit) : null });
}
