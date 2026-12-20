-- DDL-PACK-PARITY · 13 · PARITY-9 P3 (J5, C15 business half) — business-saved prompt RECIPES, shared with the team
-- PROPOSED. NOT APPLIED. Written by the PARITY-9 run (21 Dec 2026); RULE 10a — Claude applies after founder yes.
--
-- WHY A NEW TABLE (reuse check, live 21 Dec 2026):
--   * public.recipes / recipe_* are FOOD recipes (ingredients, waste, training) — different thing.
--   * public.aria_skills is a SYSTEM-PROMPT ADDITION (kind CHECK skill|agent), applied to every turn when
--     enabled; a recipe is a USER message run once on tap. Storing recipes there would inject them into
--     every answer. aria_skills.share_token is deliberately closed (composer.test.ts "V5 stays closed").
--   * The Aria-made starter recipes need no table (src/lib/sharing/recipes.ts) and ship in PARITY-9.
-- WHAT THIS ENABLES (code is ready to follow, not written): the owner saves "my end-of-month pack" from
--   any question; visibility 'team' shows it to members the owner has linked (pos_users manager) once the
--   PARKED role-scoped Ask lands; 'private' = owner only. No cross-business visibility exists in this
--   table — the cross-venue gallery (C15 "a Geelong café's pack") and franchise sharing (J5 across a
--   group's venues, see /areas/franchise decision) stay a FOUNDER DECISION and are not modelled here.
-- PERSONAL DATA: none by design (a question's wording); created_by is an auth user id.
-- ROLLBACK: drop table public.aria_prompt_recipes;

begin;

create table if not exists public.aria_prompt_recipes (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses(id) on delete cascade,
  title             text not null check (char_length(btrim(title)) between 1 and 80),
  prompt            text not null check (char_length(btrim(prompt)) between 2 and 2000),
  visibility        text not null default 'private' check (visibility in ('private','team')),
  source_starter_id text check (source_starter_id is null or source_starter_id ~ '^[a-z0-9-]{1,60}$'),
  created_by        uuid references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  archived_at       timestamptz
);
create index if not exists aria_prompt_recipes_biz_idx on public.aria_prompt_recipes (business_id, created_at desc) where archived_at is null;

alter table public.aria_prompt_recipes enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aria_prompt_recipes'
                 and policyname='aria_prompt_recipes_owner_select') then
    create policy aria_prompt_recipes_owner_select on public.aria_prompt_recipes
      for select to authenticated
      using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()));
  end if;
end $$;
-- Writes go through server routes with supabaseAdmin after the owner check (the aria_shares pattern).

commit;

-- RULE 10 verification:
--   select table_name from information_schema.tables where table_name = 'aria_prompt_recipes';          -- 1
--   select relrowsecurity from pg_class where relname = 'aria_prompt_recipes';                          -- true
--   select conname from pg_constraint where conrelid = 'public.aria_prompt_recipes'::regclass and contype = 'c';  -- 5
