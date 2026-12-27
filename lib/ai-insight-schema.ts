import { z } from "zod";

export const INSIGHT_TOPICS = ["protein", "fiber", "sodium", "calories", "consistency", "weekend", "weight"] as const;

/** What the model writes. Foods are named by id only, so every price and number shown comes from our own list. */
export const aiInsightSchema = z.object({
  headline: z.string().min(1).max(120),
  summary: z.string().min(1).max(420),
  wins: z.array(z.string().min(1).max(220)).max(3),
  focus: z
    .array(
      z.object({
        topic: z.enum(INSIGHT_TOPICS),
        title: z.string().min(1).max(100),
        why: z.string().min(1).max(280),
        action: z.string().min(1).max(280),
        food_ids: z.array(z.string()).max(4),
      }),
    )
    .max(3),
  closing: z.string().max(220),
});

export type AiInsightDraft = z.infer<typeof aiInsightSchema>;

/** `rupees` is null when no price is known for the dish; `region` when it isn't just "Indian". */
export type InsightFood = { name: string; serving: string; rupees: number | null; kcal: number; protein_g: number; fiber_g: number; region?: string };

/** What is stored and shown: the draft with food ids swapped for the real foods. */
export type AiInsight = Omit<AiInsightDraft, "focus"> & {
  focus: (Omit<AiInsightDraft["focus"][number], "food_ids"> & { foods: InsightFood[] })[];
};

export type InsightResponse = { insight: AiInsight | null; day: string; reason?: "not-enough-data" | "busy" | "stale"; generatedAt?: string };
