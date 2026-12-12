-- 0049 — time is logged against a phase
--
-- A project's phases are its deliverables (seeded from the proposal's fee schedule).
-- Each time entry can name the phase it belongs to, so the Projects list can show how
-- the current phase is doing against its share of the fee. Holds the deliverable's
-- label; renaming a deliverable in the portal renames it here too. Null = no phase
-- (counts toward the overall budget only).

alter table public.time_entries add column if not exists phase text;
create index if not exists time_entries_project_phase_idx on public.time_entries (project_id, phase);
