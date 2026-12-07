-- Culture fit without a job switch (owner decision, 2026-12-07): the test is always on; moving a candidate into the Culture Fit
-- column is the only trigger. Removes what 20261207100000_culture_fit.sql added for the switch.
-- Undo: re-run section 1 and section 6 of 20261207100000_culture_fit.sql (column, set_flow_updated_at, set_flow_culture_test).

-- A test held back by the switch goes out now (none are expected).
update public.culture_tests set state = 'pending', blocked_reason = null, next_at = now() where state = 'blocked' and blocked_reason = 'disabled';
alter table public.culture_tests drop constraint if exists culture_tests_blocked_reason_check;
alter table public.culture_tests add constraint culture_tests_blocked_reason_check check (blocked_reason is null or blocked_reason in ('no_plan', 'no_company', 'no_culture'));

drop function if exists public.set_flow_culture_test(uuid, boolean);

-- Back to the definition of 20261204100000_resume_match.sql (before the column is dropped, so the trigger never reads it).
create or replace function public.set_flow_updated_at()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if (to_jsonb(new) - 'responsible_user_ids' - 'interview_questions' - 'interview_language' - 'interview_language_manual' - 'resume_requirements' - 'resume_weights_manual' - 'updated_at' - 'flow_data') = (to_jsonb(old) - 'responsible_user_ids' - 'interview_questions' - 'interview_language' - 'interview_language_manual' - 'resume_requirements' - 'resume_weights_manual' - 'updated_at' - 'flow_data')
     and (new.flow_data - 'nodes' - 'updatedAt') = (old.flow_data - 'nodes' - 'updatedAt')
     and (select coalesce(jsonb_agg(case when jsonb_typeof(n) = 'object' then n - 'x' - 'y' else n end order by ord), '[]'::jsonb)
          from jsonb_array_elements(case when jsonb_typeof(new.flow_data -> 'nodes') = 'array' then new.flow_data -> 'nodes' else '[]'::jsonb end) with ordinality as t(n, ord))
       = (select coalesce(jsonb_agg(case when jsonb_typeof(n) = 'object' then n - 'x' - 'y' else n end order by ord), '[]'::jsonb)
          from jsonb_array_elements(case when jsonb_typeof(old.flow_data -> 'nodes') = 'array' then old.flow_data -> 'nodes' else '[]'::jsonb end) with ordinality as t(n, ord))
  then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$function$;

alter table public.application_flows drop column if exists culture_test_enabled;
