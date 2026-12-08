-- edMotion CRM: schedule the prospecting digest.
-- Run once in Supabase → SQL Editor after deploying the "weekly-digest" Edge Function.
-- Runs every hour; the function sends to whoever is due on their own schedule
-- (company default or personal, set by admins in the CRM).
-- Safe to run again: it replaces the existing schedule.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'edm-weekly-digest';

select cron.schedule(
  'edm-weekly-digest',
  '5 * * * *',
  $$ select net.http_post(
       url := 'https://wjvcadbatmnjmcietsbb.supabase.co/functions/v1/weekly-digest',
       headers := '{"Content-Type":"application/json"}'::jsonb,
       body := '{}'::jsonb
     ) $$
);

-- Check it: select jobname, schedule, active from cron.job where jobname = 'edm-weekly-digest';
