-- 0036_time_start.sql
-- A time entry can carry the time it started, so the timesheet can lay the week out as a
-- calendar. Entries without one (everything logged before this) sit above the timeline.

alter table public.time_entries add column if not exists start_time time;
