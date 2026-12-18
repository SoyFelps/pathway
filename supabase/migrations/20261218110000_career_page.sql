-- Company career page (plano-pagina-carreira.md): nellio.app/careers?c=<career_slug> lists the open jobs of a company that turned the page on.
-- Owner decisions (2026-12-18): the slug comes from the company name (never typed): lower case, no accents, hyphens; repeats get -1, -2...;
-- renaming the company changes the link, and the old slugs keep leading to the company (never given to another one while the company exists).
-- Paid plans only. Deleting the company, the workspace or the account deletes the page (cascade). During the 30-day scheduled deletion the
-- company row stays, so its slug stays reserved (a new company with the same name gets -1) and a restore brings the page back on the same link.

alter table public.workspace_companies
  add column if not exists career_slug text,
  add column if not exists career_enabled boolean not null default false;

-- Old slugs of a company (after a rename): they redirect to its current slug and are never reused while the company exists.
create table if not exists public.company_career_slug_history (
  slug text primary key,
  company_id uuid not null references public.workspace_companies(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists company_career_slug_history_company_idx on public.company_career_slug_history (company_id);
alter table public.company_career_slug_history enable row level security;
revoke all on public.company_career_slug_history from public, anon, authenticated;
grant all on public.company_career_slug_history to service_role;

-- The base slug of a name: "Loodle Noodle Ltda." -> "loodle-noodle-ltda"; empty -> "company".
create or replace function public.career_slug_base(p_name text)
 returns text
 language sql
 immutable
 set search_path to ''
as $function$
  select coalesce(nullif(btrim(left(btrim(regexp_replace(
    replace(replace(replace(replace(translate(lower(coalesce(p_name, '')),
      'áàâãäåāăąçćčďéèêëēėęěíìîïīįñńňóòôõöōőřśšşťúùûüūůűųýÿžźż',
      'aaaaaaaaacccdeeeeeeeeiiiiiinnnoooooooorsssstuuuuuuuuyyzzz'),
      'ß', 'ss'), 'æ', 'ae'), 'œ', 'oe'), 'ø', 'o'),
    '[^a-z0-9]+', '-', 'g'), '-'), 60), '-'), ''), 'company');
$function$;

-- Words that are never a company slug.
create or replace function public.career_slug_reserved(p_slug text)
 returns boolean
 language sql
 immutable
 set search_path to ''
as $function$
  select p_slug = any (array['admin', 'nellio', 'pathway', 'api', 'www', 'careers', 'career', 'jobs', 'vagas', 'empleos', 'support', 'help', 'login', 'app']);
$function$;

-- Gives the company its slug: on insert, and on a rename that changes the base slug. The browser never writes career_slug or
-- career_enabled (insert: forced; update: only through the functions below, which run as the definer).
create or replace function public.workspace_company_career_slug()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_base text := public.career_slug_base(new.name);
  v_candidate text;
  v_n integer := 0;
begin
  if tg_op = 'INSERT' then
    new.career_enabled := false;
  else
    -- career_enabled changes only through set_company_career_page (which marks the change for this transaction).
    if coalesce(current_setting('pathway.career_page_change', true), '') <> 'on' then
      new.career_enabled := old.career_enabled;
    end if;
    -- Same base slug as now (renamed to something that gives the same address, or not renamed): the link does not change.
    if old.career_slug is not null and (new.name is not distinct from old.name or regexp_replace(old.career_slug, '-[0-9]+$', '') = v_base or old.career_slug = v_base) then
      new.career_slug := old.career_slug;
      return new;
    end if;
  end if;
  -- One slug decision at a time across all workspaces (two companies with the same name created at the same moment).
  perform pg_advisory_xact_lock(hashtext('pathway.career_slug'));
  loop
    v_candidate := case when v_n = 0 then v_base else left(v_base, 55) || '-' || v_n end;
    exit when not public.career_slug_reserved(v_candidate)
      and not exists (select 1 from public.workspace_companies c where c.career_slug = v_candidate and c.id <> new.id)
      and not exists (select 1 from public.company_career_slug_history h where h.slug = v_candidate and h.company_id <> new.id);
    v_n := v_n + 1;
  end loop;
  if tg_op = 'UPDATE' and old.career_slug is not null and old.career_slug <> v_candidate then
    insert into public.company_career_slug_history (slug, company_id) values (old.career_slug, new.id) on conflict (slug) do nothing;
  end if;
  -- Going back to an old name: that slug is current again, no longer an old one.
  delete from public.company_career_slug_history h where h.slug = v_candidate and h.company_id = new.id;
  new.career_slug := v_candidate;
  return new;
end;
$function$;

-- Existing companies get their slug now, oldest first (the oldest keeps the plain name). The trigger is created after this.
do $backfill$
declare
  r record;
  v_base text;
  v_candidate text;
  v_n integer;
begin
  for r in select id, name from public.workspace_companies where career_slug is null order by created_at, id loop
    v_base := public.career_slug_base(r.name);
    v_n := 0;
    loop
      v_candidate := case when v_n = 0 then v_base else left(v_base, 55) || '-' || v_n end;
      exit when not public.career_slug_reserved(v_candidate)
        and not exists (select 1 from public.workspace_companies c where c.career_slug = v_candidate);
      v_n := v_n + 1;
    end loop;
    update public.workspace_companies set career_slug = v_candidate where id = r.id;
  end loop;
end
$backfill$;

alter table public.workspace_companies alter column career_slug set not null;
create unique index if not exists workspace_companies_career_slug_key on public.workspace_companies (career_slug);

drop trigger if exists workspace_companies_career_slug on public.workspace_companies;
create trigger workspace_companies_career_slug
  before insert or update on public.workspace_companies
  for each row execute function public.workspace_company_career_slug();

-- Turns the career page of a company on or off (Companies page; permission "companies"). On needs an active plan and a workspace
-- that is not scheduled for deletion. Returns the company's slug and state.
create or replace function public.set_company_career_page(p_company_id uuid, p_enabled boolean)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_company public.workspace_companies%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in to change the career page.' using errcode = '42501';
  end if;
  select * into v_company from public.workspace_companies where id = p_company_id for update;
  if not found then
    raise exception 'This company no longer exists.' using errcode = 'P0002';
  end if;
  if not public.workspace_user_has_permission(v_company.workspace_id, 'companies') then
    raise exception 'You do not have permission to edit this company.' using errcode = '42501';
  end if;
  perform public.assert_workspace_not_frozen(v_company.workspace_id);
  if p_enabled and not public.workspace_has_active_subscription(v_company.workspace_id) then
    raise exception 'The career page is part of the paid plans.' using errcode = '42501';
  end if;
  perform set_config('pathway.career_page_change', 'on', true);
  update public.workspace_companies set career_enabled = coalesce(p_enabled, false) where id = p_company_id
  returning * into v_company;
  perform set_config('pathway.career_page_change', 'off', true);
  return jsonb_build_object('slug', v_company.career_slug, 'enabled', v_company.career_enabled);
end;
$function$;

revoke all on function public.career_slug_base(text), public.career_slug_reserved(text), public.workspace_company_career_slug(),
  public.set_company_career_page(uuid, boolean) from public, anon, authenticated;
grant execute on function public.career_slug_base(text) to authenticated, service_role;
grant execute on function public.career_slug_reserved(text) to service_role;
grant execute on function public.workspace_company_career_slug() to service_role;
grant execute on function public.set_company_career_page(uuid, boolean) to authenticated, service_role;

-- The public career page. Returns only public data: the company (name, description, logo, colour) and its open jobs listed on the page
-- (published, career_page on, not closed, valid, active plan, workspace not scheduled for deletion). An old slug returns {redirect: <slug>}.
-- Anything unavailable (unknown slug, page off, no plan, frozen workspace) returns null: the page says only "not available".
create or replace function public.get_career_page(p_slug text)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_company public.workspace_companies%rowtype;
  v_jobs jsonb;
begin
  if v_slug = '' or char_length(v_slug) > 80 then return null; end if;
  select * into v_company from public.workspace_companies where career_slug = v_slug;
  if not found then
    select c.* into v_company from public.company_career_slug_history h join public.workspace_companies c on c.id = h.company_id where h.slug = v_slug;
    if not found then return null; end if;
    if not v_company.career_enabled or not public.workspace_has_active_subscription(v_company.workspace_id) or public.workspace_is_frozen(v_company.workspace_id) then return null; end if;
    return jsonb_build_object('redirect', v_company.career_slug);
  end if;
  if not v_company.career_enabled or not public.workspace_has_active_subscription(v_company.workspace_id) or public.workspace_is_frozen(v_company.workspace_id) then
    return null;
  end if;
  select coalesce(jsonb_agg(job order by (job ->> 'publishedAt') desc nulls last), '[]'::jsonb) into v_jobs
  from (
    select jsonb_build_object(
      'id', f.active_published_flow_id,
      'title', coalesce(nullif(btrim(pf.snapshot ->> 'jobTitle'), ''), f.job_title),
      'workMode', pf.snapshot ->> 'workMode',
      'workLocation', pf.snapshot ->> 'workLocation',
      'remoteCountries', case when jsonb_typeof(pf.snapshot -> 'remoteCountries') = 'array' then pf.snapshot -> 'remoteCountries' else '[]'::jsonb end,
      'language', f.interview_language,
      'publishedAt', f.published_at,
      'closesAt', f.closes_at
    ) as job
    from public.application_flows f
    join public.published_flows pf on pf.id = f.active_published_flow_id and pf.flow_id = f.id and pf.workspace_id = f.workspace_id
    where f.workspace_id = v_company.workspace_id
      and f.company_id = v_company.id
      and f.publication_status = 'published'
      and f.career_page
      and (f.closes_at is null or f.closes_at > now())
      and public.flow_data_is_valid(f.flow_data)
  ) jobs;
  return jsonb_build_object(
    'slug', v_company.career_slug,
    'name', v_company.name,
    'description', v_company.description,
    'logoPath', v_company.logo_path,
    'primaryColor', v_company.primary_color,
    'jobs', v_jobs
  );
end;
$function$;

revoke all on function public.get_career_page(text) from public, anon, authenticated;
grant execute on function public.get_career_page(text) to anon, authenticated, service_role;

-- The job page links back to the career page ("See other jobs at ...") when the job is listed there and the page is on.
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
                             'closesAt', f.closes_at, 'closed', (f.closes_at is not null and f.closes_at <= now()),
                             'careerSlug', case when f.career_page and c.career_enabled then c.career_slug end)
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
