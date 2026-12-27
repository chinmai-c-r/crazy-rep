import { NextResponse } from "next/server";
import { z } from "zod";
import { insightFor } from "@/lib/ai-insights";
import { safeTimeZone } from "@/lib/coach";
import { createAdmin, createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

export const maxDuration = 60;

const bodySchema = z.object({ tz: z.string().min(1).max(64) });

/**
 * Today's AI-written insight. The first call of the day writes it (from numbers worked out here, not sent by the browser)
 * and saves it; later calls return the saved one. Never an error for the screen: with nothing to show it says why.
 */
export async function POST(request: Request) {
  const db = await createClient();
  const { data: auth } = await db.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const { data: profile } = await db.from("profiles").select("*").maybeSingle();
  if (!profile) return NextResponse.json({ insight: null, reason: "not-enough-data" });

  try {
    return NextResponse.json(await insightFor({ db, admin: createAdmin(), userId, tz: safeTimeZone(body.data.tz), profile: profile as Profile }));
  } catch (err) {
    console.error("insights failed", err);
    return NextResponse.json({ insight: null, reason: "busy" });
  }
}
