"use client";

import { useQuery } from "@tanstack/react-query";

export type FoodIdeaView = { name: string; serving: string; rupees: number | null; kcal: number; protein_g: number; fiber_g: number; region?: string };
export type FixView = { food: FoodIdeaView; servings: number; rupees: number | null; gives: number; short: boolean };

/** Food ideas for a nutrient from the server (they come from the food database and your diet). Empty while loading or if none. */
export function useFoodIdeas(need: "protein" | "fiber" | null, opts: { limit: number; deficit?: number }) {
  const deficit = opts.deficit ? Math.round(opts.deficit) : 0;
  const query = useQuery({
    queryKey: ["food-ideas", need, opts.limit, deficit],
    enabled: need !== null,
    staleTime: 60 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<{ foods: FoodIdeaView[]; fix: FixView | null }> => {
      const res = await fetch(`/api/food-ideas?need=${need}&limit=${opts.limit}${deficit ? `&deficit=${deficit}` : ""}`);
      if (!res.ok) throw new Error("food ideas unavailable");
      return res.json();
    },
  });
  return { foods: query.data?.foods ?? [], fix: query.data?.fix ?? null, loading: query.isPending && query.fetchStatus !== "idle" };
}
