-- Job publication options (plano-pagina-carreira.md, section 5; plano-google-vagas.md): the optional closing date of a job and whether the job
-- is listed on the company's career page. Both are publication settings, not part of the candidate form: changing them never counts as an
-- "unpublished change" and they take effect at once. Existing jobs: no closing date, not on the career page.

alter table public.application_flows
  add column if not exists closes_at timestamptz,
  add column if not exists career_page boolean not null default false;

-- The "unpublished changes" notice compares updated_at with published_at: the two new columns do not move updated_at
-- (same function as before, with closes_at and career_page added to the ignored columns).
create or replace function public.set_flow_updated_at()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if (to_jsonb(new) - 'responsible_user_ids' - 'interview_questions' - 'interview_language' - 'interview_language_manual' - 'resume_requirements' - 'resume_weights_manual' - 'closes_at' - 'career_page' - 'updated_at' - 'flow_data') = (to_jsonb(old) - 'responsible_user_ids' - 'interview_questions' - 'interview_language' - 'interview_language_manual' - 'resume_requirements' - 'resume_weights_manual' - 'closes_at' - 'career_page' - 'updated_at' - 'flow_data')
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

-- Rules for the two columns, whoever writes them (the app writes them directly, like publication_status):
-- a NEW closing date must be in the future and at most two years ahead (keeping the same date, even a past one, is fine: a closed job
-- can be saved again); turning the career page ON needs an active plan.
create or replace function public.application_flow_publication_guard()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if new.closes_at is not null and (tg_op = 'INSERT' or new.closes_at is distinct from old.closes_at) then
    if new.closes_at <= now() then
      raise exception 'Choose a closing date in the future.' using errcode = '23514';
    end if;
    if new.closes_at > now() + interval '2 years' then
      raise exception 'Choose a closing date within the next two years.' using errcode = '23514';
    end if;
  end if;
  if new.career_page and (tg_op = 'INSERT' or not old.career_page)
     and not public.workspace_has_active_subscription(new.workspace_id) then
    raise exception 'An active subscription is required to list jobs on the career page.' using errcode = '42501';
  end if;
  return new;
end;
$function$;

drop trigger if exists application_flows_publication_guard on public.application_flows;
create trigger application_flows_publication_guard
  before insert or update of closes_at, career_page on public.application_flows
  for each row execute function public.application_flow_publication_guard();

revoke all on function public.application_flow_publication_guard() from public, anon, authenticated;
grant execute on function public.application_flow_publication_guard() to service_role;

-- The public job page also learns the closing date and whether the job is already closed: a closed job keeps its link
-- (changing or clearing the date reopens it there) and the page says that applications are closed. Same function as before otherwise.
create or replace function public.get_published_flow(p_token uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select (case
    when jsonb_typeof(pf.snapshot -> 'nodes') = 'array' then
      jsonb_set(
        pf.snapshot,
        '{nodes}',
        coalesce(
          (select jsonb_agg(
             case when jsonb_typeof(n.node) = 'object' then ((n.node - 'autoFailOptions') - 'autoFailBelow') - 'autoFailAbove' else n.node end
             order by n.ord)
           from jsonb_array_elements(pf.snapshot -> 'nodes') with ordinality as n(node, ord)),
          '[]'::jsonb
        )
      )
    else pf.snapshot
  end) || jsonb_build_object('jobLanguage', f.interview_language, 'brandColor', c.primary_color,
                             'closesAt', f.closes_at, 'closed', (f.closes_at is not null and f.closes_at <= now()))
  from public.published_flows pf
  join public.application_flows f
    on f.id = pf.flow_id
   and f.workspace_id = pf.workspace_id
  left join public.workspace_companies c
    on c.id = f.company_id
   and c.workspace_id = f.workspace_id
  where pf.id = p_token
    and f.publication_status = 'published'
    and f.active_published_flow_id = pf.id
    and public.flow_data_is_valid(f.flow_data)
    and public.workspace_has_active_subscription(pf.workspace_id)
    and not public.workspace_is_frozen(pf.workspace_id)
  limit 1;
$function$;
