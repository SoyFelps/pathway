-- Fix of 20261218100000_job_publication.sql: the guard trigger runs as the person saving, who may not call
-- workspace_has_active_subscription ("permission denied"). It now runs as its owner (security definer), like the other guards.
-- It only reads NEW/OLD and the subscription check; nothing else changes.
alter function public.application_flow_publication_guard() security definer;
