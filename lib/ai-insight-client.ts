"use client";

import { useQuery } from "@tanstack/react-query";
import type { InsightResponse } from "./ai-insight-schema";
import { localDay } from "./day";

/**
 * Today's AI insight. The server writes it on the first call of the day and returns the saved one after that,
 * so opening Today again costs nothing. Any failure just means "no AI note": the rest of the card still works.
 */
export function useAiInsight(enabled: boolean) {
  const day = localDay(new Date());
  const query = useQuery({
    queryKey: ["ai-insight", day],
    enabled,
    staleTime: 6 * 60 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<InsightResponse> => {
      const res = await fetch("/api/insights", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone }) });
      if (!res.ok) throw new Error("insight unavailable");
      return (await res.json()) as InsightResponse;
    },
  });
  return { insight: query.data?.insight ?? null, generatedAt: query.data?.generatedAt, loading: query.isPending && query.fetchStatus !== "idle" };
}
