"use client";

import { Loader2, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { dietOf, itemIdeasFor } from "@/lib/diet";
import { useProfile } from "@/lib/hooks";
import { useOnline } from "@/lib/offline";
import { addItemSchema, foodItemSchema, type FoodItem } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import Typewriter from "./Typewriter";

/**
 * "Missing something?" Type one item the way you'd say it ("2 rotis", "1 cup rice", "paneer 100g")
 * and it's looked up like the meal name: saved results, then USDA, then AI. Found items are handed to onAdd.
 */
export default function AddItem({ onAdd, onBusyChange, className }: { onAdd: (items: FoodItem[], insights: string[]) => void; onBusyChange?: (busy: boolean) => void; className?: string }) {
  const online = useOnline();
  const reduce = useReducedMotion() ?? false;
  const { profile } = useProfile();
  const ideas = useMemo(() => itemIdeasFor(dietOf(profile)), [profile]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // Tell the parent while a lookup is running, so it can hold the Log/Save button until the item has landed
  const setBusyAndNotify = (b: boolean) => {
    setBusy(b);
    onBusyChange?.(b);
  };
  useEffect(() => () => onBusyChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const parsed = addItemSchema.safeParse({ text });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Type an item");

    setBusyAndNotify(true);
    setError(null);
    try {
      // A busy or failed lookup often works on the very next try, so retry once by itself (not for "not a food" or bad input)
      const send = () => fetch("/api/analyze/item", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) });
      let res = await send().catch(() => null);
      if (!res || [429, 500, 502, 503, 504].includes(res.status)) res = await send();
      const json = (await res.json().catch(() => ({}))) as { items?: unknown[]; insights?: unknown[]; error?: string };
      if (!res.ok) throw new Error(json.error || "We couldn't find that item.");
      const items = (json.items ?? []).map((it) => foodItemSchema.parse(it));
      if (!items.length) throw new Error("We couldn't find that item.");
      onAdd(items, (json.insights ?? []).filter((t): t is string => typeof t === "string" && t.trim() !== ""));
      setText("");
      toast.success(`Added ${items.map((i) => i.name).join(", ")}`);
      input.current?.focus();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAndNotify(false);
    }
  }

  return (
    // minmax(0, 1fr): a single auto column would stretch to the input's own width and push the page sideways on phones
    <form onSubmit={submit} className={cn("grid grid-cols-[minmax(0,1fr)] gap-2 rounded-2xl border border-dashed bg-muted/20 p-3 max-sm:rounded-none max-sm:border-0 max-sm:border-t max-sm:bg-transparent max-sm:p-0 max-sm:pt-4", className)}>
      <label htmlFor="add-item" className="text-sm font-semibold">
        Missing something?
      </label>
      <div className="relative h-11">
        <input
          id="add-item"
          ref={input}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          disabled={busy || !online}
          maxLength={120}
          enterKeyHint="done"
          autoComplete="off"
          placeholder={online ? undefined : "Connect to the internet to add items"}
          aria-label="Add an item"
          aria-invalid={error ? true : undefined}
          aria-describedby="add-item-help"
          className="size-full rounded-xl border bg-background/60 px-3.5 text-base outline-none placeholder:text-muted-foreground/70 focus-visible:border-primary disabled:opacity-60"
        />
        {/* Example items typed out one after another, like the meal name box */}
        {!text && online && <Typewriter reduce={reduce} ideas={ideas} className="px-3.5" />}
      </div>
      {/* While looking up, the button stays at full strength with a light sweep across it, so it reads as working, not disabled */}
      <Button
        type="submit"
        aria-busy={busy}
        className={cn("relative h-11 w-full overflow-hidden rounded-xl", busy && "disabled:opacity-100")}
        disabled={busy || !online || text.trim().length < 2}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Plus />}
        {busy ? "Adding…" : "Add item"}
        {busy && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-1/3 animate-bar-slide bg-linear-to-r from-transparent via-white/30 to-transparent motion-reduce:hidden" />}
      </Button>
      <p id="add-item-help" role={error ? "alert" : undefined} className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}>
        {busy ? "Looking it up…" : (error ?? "Add an amount if you like.")}
      </p>
    </form>
  );
}
