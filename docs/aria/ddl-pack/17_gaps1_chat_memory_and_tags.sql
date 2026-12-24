-- NOT NEEDED since FEAT-186 (24 Dec 2026), kept for the record: src/lib/aria/privacy/chat-marks.ts keeps the switch and the tags in agent_settings ('chat_marks').
-- Applying it is harmless and does nothing: no code reads it.
-- DDL-PACK · 17 · GAPS-1 — a per-chat memory switch (A15) and the owner's own chat tags (A18)
-- PROPOSED. NOT APPLIED. Written by the GAPS-1 run (23 Dec 2026); RULE 10a — Claude applies after founder yes.
-- No code reads these yet: a switch that cannot be saved would be a fake control, so neither is on screen.
-- AFTER APPLYING: memory/write-gate.ts returns not-allowed when memory_off; ThreadsPanel gains tag chips.
-- ROLLBACK: drop the index and the two columns.
begin;
alter table public.aria_conversations add column if not exists memory_off boolean not null default false;
alter table public.aria_conversations add column if not exists tags text[] not null default '{}'
  check (cardinality(tags) <= 5);
create index if not exists aria_conversations_tags_idx on public.aria_conversations using gin (tags);
commit;
-- VERIFY (expect 2 rows)
-- select column_name from information_schema.columns where table_name='aria_conversations' and column_name in ('memory_off','tags');
