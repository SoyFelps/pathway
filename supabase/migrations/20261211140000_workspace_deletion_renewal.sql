-- Scheduled deletion, stage 2: remembers whether the subscription was renewing when the deletion was asked for, so a restore turns the
-- renewal back on only in that case (a subscription the owner had already set to end stays as it was).
alter table public.workspace_deletion_schedules add column restore_renewal boolean not null default false;
