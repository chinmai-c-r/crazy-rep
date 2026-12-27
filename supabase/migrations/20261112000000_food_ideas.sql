-- ─────────────────────────────────────────────────────────────
-- Food ideas come from analysis_cache instead of a fixed list in the app.
--   diet       who a dish suits, classified once by scripts/enrich-cache.ts (--steps diet). Rows without one are never suggested.
--   price_inr  rough price of one serving in rupees (--steps price). Optional: shown only when present.
-- food_idea_candidates() returns the dishes richest in protein or fiber per calorie for a diet; the server picks a varied set from them.
-- ─────────────────────────────────────────────────────────────
alter table public.analysis_cache
  add column if not exists diet text check (diet in ('vegan', 'vegetarian', 'eggetarian', 'non_vegetarian')),
  add column if not exists price_inr int check (price_inr between 1 and 5000);

create index if not exists analysis_cache_diet_idx on public.analysis_cache (diet) where diet is not null;

create or replace function public.food_idea_candidates(p_need text, p_diet text, p_max_kcal int default 900, p_limit int default 120)
returns table (
  name text, cuisine text, source text, serving_g numeric, portion text,
  kcal numeric, protein_g numeric, fiber_g numeric, price_inr int, diet text
)
language sql
stable
security definer
set search_path = ''
as $$
  with r as (
    select c.name, c.cuisine, c.source, c.serving_g, c.price_inr, c.diet, c.analysis,
           coalesce((c.analysis->'totals'->>'calories')::numeric, 0)  as kcal,
           coalesce((c.analysis->'totals'->>'protein_g')::numeric, 0) as protein_g,
           coalesce((c.analysis->'totals'->>'fiber_g')::numeric, 0)   as fiber_g
      from public.analysis_cache c
     where c.diet is not null
       and (c.source in ('indb', 'ai-catalog') or (c.source = 'ai' and c.hits >= 3))
       and coalesce((c.analysis->>'is_food')::boolean, true)
       -- a dish suits a diet when it is no stricter than it: vegan suits everyone, non-vegetarian only suits non-vegetarians
       and array_position(array['vegan', 'vegetarian', 'eggetarian', 'non_vegetarian'], c.diet)
           <= array_position(array['vegan', 'vegetarian', 'eggetarian', 'non_vegetarian'], p_diet)
  )
  select r.name, r.cuisine, r.source, r.serving_g, r.analysis->'items'->0->>'portion',
         r.kcal, r.protein_g, r.fiber_g, r.price_inr, r.diet
    from r
   where r.kcal between 80 and least(greatest(p_max_kcal, 100), 900)
     -- spices, sauces, fats and bases are rich per calorie but nobody eats them as a dish (keep in step with NOT_A_DISH in lib/food-ideas.ts)
     and r.name !~* '(powder|spice|blend|seasoning|sauce|dressing|paste|syrup|marinade|stock|premix|aspic|jellied|jelly|\m(oil|ghee|butter|masala mix|mix|essence|extract)$)'
     -- a bare "100 g" row of a spice mix, pickle or chutney is an ingredient, not something eaten by the serving
     and not (r.analysis->'items'->0->>'portion' ~* '^100 ?g$' and r.name ~* '(masala|pickle|achar|chutney|jam|murabba|podi)$')
     -- enough of the nutrient in one serving to matter, and rich for its calories
     and case when p_need = 'protein'
              then r.protein_g between 8 and 55 and r.protein_g / r.kcal * 100 >= 3
              else r.fiber_g between 4 and 18 and r.fiber_g / r.kcal * 100 >= 1.5 end
   order by case when p_need = 'protein' then r.protein_g / r.kcal * sqrt(r.protein_g)
                 else r.fiber_g / r.kcal * sqrt(r.fiber_g) end desc
   limit least(greatest(p_limit, 1), 400);
$$;

revoke all on function public.food_idea_candidates(text, text, int, int) from public, anon, authenticated;
grant execute on function public.food_idea_candidates(text, text, int, int) to service_role;
