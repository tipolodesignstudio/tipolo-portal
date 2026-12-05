-- 0032_address_lookup.sql
-- The Geoapify key for address suggestions on client forms. It's a browser key (it
-- travels with each lookup), so it's kept with the studio's settings, not as a secret;
-- restrict it to portal.tipolo.ca in Geoapify's dashboard.

alter table public.app_settings add column if not exists geoapify_key text;
