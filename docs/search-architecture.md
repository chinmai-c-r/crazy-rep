# Search architecture

How the log meal page looks up nutrition for what you type.

## Overview: log meal page

What happens when you type a meal name (and optionally a portion, notes or a photo) on the log meal page and press analyse.

```
┌────────────────────────────┐
│  Browser: log meal page    │
│  name + portion + notes    │
│  (+ optional photo)        │
└──────────────┬─────────────┘
               │ POST /api/analyze
               ▼
┌────────────────────────────┐
│  Next.js API route         │
│  sign-in check, validation │
└───────┬────────────┬───────┘
        │ photo      │ text only
        ▼            ▼
┌──────────────┐  ┌──────────────────────────────────────────┐
│  Gemini      │  │  lookupTextMeal: tries each step in turn │
│  reads the   │  │                                          │
│  photo       │  │  1. Exact match in cache ───────► done   │
│  (never      │  │          │ miss                          │
│   cached)    │  │          ▼                               │
└──────┬───────┘  │  2. Vector match (similar names) ► done  │
       │          │          │ miss    ▲                     │
       │          │          ▼         │ USDA runs alongside │
       │          │  3. USDA FoodData Central ──────► done   │
       │          │          │ miss                          │
       │          │          ▼                               │
       │          │  4. Gemini estimates ───────────► done   │
       │          └───────┬──────────────────────────────────┘
       │                  │ steps 3 and 4 save their answer
       │                  ▼
       │          ┌──────────────────────────────┐
       │          │  Supabase: analysis_cache    │
       │          │  (shared, pgvector)          │
       │          └──────────────────────────────┘
       ▼
┌────────────────────────────┐
│  Nutrition result          │
│  tips fitted to your diet  │
│  → you review and save     │
│  → meals table             │
└────────────────────────────┘
```

Adding a single item to a meal (the Add item box) uses the same four-step lookup through `/api/analyze/item`.

## Detail: Add item lookup (`/api/analyze/item`)

```
 AddItem.tsx ─► POST /api/analyze/item ─► splitItemText ─► lookupTextMeal(ctx)
                                                               │
        1. exact cache key hit ───────────────► analysis_cache ─┤ hit → return (source: cache)
        2. lookupVector(): embed → pgvector top-N               │
           + word checks (MIN_SIMILARITY 0.7,                   │  (USDA lookup runs in parallel)
             ambiguity margin 0.02, portion scaling) ───────────┤ hit → return (cache)
        3. USDA FoodData Central ───────────────────────────────┤ hit → save to cache, return
        4. Gemini analyzeMeal ──────────────────────────────────┘ → save to cache, return
```

Each new answer is saved with an embedding, so the cache grows for everyone.

## Key files

| File | Role |
| --- | --- |
| `app/api/analyze/route.ts` | Log meal endpoint (photo or text) |
| `app/api/analyze/item/route.ts` | Add item endpoint |
| `lib/meal-lookup.ts` | The four-step text lookup |
| `lib/analysis-cache.ts` | Exact cache read and save |
| `lib/vector-lookup.ts` | Vector match plus word checks |
| `lib/embeddings.ts` | Gemini `gemini-embedding-001`, 768 dims |
| `lib/usda.ts` | USDA FoodData Central lookup |
| `lib/gemini.ts` | AI analysis |
| `supabase/migrations/*cache_vector_search.sql` | Vector index and match function |
