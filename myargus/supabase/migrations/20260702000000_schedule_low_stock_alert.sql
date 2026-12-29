-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- Schedule daily low-stock alert at 08:00 UTC
-- Uses anon key: ALTER DATABASE SET app.settings.service_role_key requires superuser
-- The edge function accepts both service_role and anon keys
SELECT cron.schedule(
  'low-stock-alert-daily',
  '0 8 * * *',
  $$
  SELECT net.http_post(
    url := 'https://project-ref.supabase.co/functions/v1/low-stock-alert',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || current_setting('app.settings.anon_key', true)),
    body := '{}'::jsonb
  )
  $$
);
