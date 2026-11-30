-- AI credits, Phase 1 of plano-creditos-ia.md (owner decisions 2026-11-30). SHADOW MODE: everything that uses AI is now MEASURED and written to a
-- ledger, but nothing is limited or blocked yet (that is Phase 3).
--
--  * Credits are a "mask" over the real cost. A plan always has the same number of credits (Business 1,000,000, Agency 10,000,000, Free 0), which
--    represent a fixed share of the plan price (20% of Business, 24.9% of Agency). The dollar value of one credit is therefore
--    price x share / credits, per plan: US$ 24.90 x 20% / 1,000,000 = US$ 0.00000498 = 4,980 nano-dollars (the same for Agency today:
--    200 x 24.9% / 10,000,000). If a price changes, only that plan's credit value changes, and only from the next period (see below).
--  * The ledger (ai_usage_events) keeps the REAL cost in nano-dollars (integers; 1 US$ = 1,000,000,000), computed from the tokens Gemini reported
--    and the price of the model that answered (ai_model_prices, with dates: gemini-3.6-flash and 3.8-flash double on 2027-01-01). Credits are
--    always derived: cost / credit value of the period. No text of any candidate or job is stored here: only numbers.
--  * The BILLING PERIOD is Stripe's (owner decision): workspace_subscriptions gets current_period_start, kept by a trigger from the renewals the
--    Stripe webhook already writes (no edge function changes). Each period stores a snapshot of its limit and credit value the first time it is
--    used (workspace_ai_periods), so changing a plan's limit or value only affects the periods that start later.
--  * workspace_ai_settings: the owner's switches (all AI, questions, AI interviews, meetings). Read by ai_credit_status; enforced in Phase 3.
--  * Not decided yet (Phase 3/4): what a mid-period upgrade (Business to Agency) does to the snapshot of the running period.
--
-- Additive: no existing row changes except the new column current_period_start on workspace_subscriptions (filled from current_period_end).
-- Every table has RLS on, no access for the browser, service_role only; the browser reads through the two security-definer functions at the end.
--
-- To undo (nothing else depends on these objects yet):
--   drop function if exists public.set_ai_settings(uuid, jsonb), public.get_ai_credit_summary(uuid), public.ai_credit_status(uuid),
--     public.ai_record_usage(uuid, text, text, text, text, bigint, bigint, bigint, timestamptz), public.ai_ensure_period(uuid),
--     public.ai_model_cost_nano_usd(text, bigint, bigint, bigint, timestamptz);
--   drop table if exists public.ai_usage_events, public.workspace_ai_periods, public.workspace_ai_settings, public.ai_model_prices, public.ai_plan_config;
--   drop trigger if exists workspace_subscriptions_period_start on public.workspace_subscriptions; drop function if exists public.workspace_subscription_period_start();
--   alter table public.workspace_subscriptions drop column current_period_start;

-- ---------------------------------------------------------------------------------------------------------------- Stripe period start
alter table public.workspace_subscriptions add column if not exists current_period_start timestamptz;

create or replace function public.workspace_subscription_period_start()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if new.current_period_end is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.current_period_start := coalesce(new.current_period_start, new.current_period_end - interval '1 month');
  elsif new.current_period_end is distinct from old.current_period_end then
    if old.current_period_end is not null and new.current_period_end > old.current_period_end
       and old.current_period_end >= new.current_period_end - interval '1 month 3 days' then
      new.current_period_start := old.current_period_end; -- a renewal: the new period starts where the old one ended
    elsif new.current_period_end > coalesce(old.current_period_end, '-infinity'::timestamptz) then
      new.current_period_start := new.current_period_end - interval '1 month'; -- a new subscription after a gap
    end if; -- an end moved back (a cancellation sets it to now) keeps the start
  elsif new.current_period_start is null then
    new.current_period_start := new.current_period_end - interval '1 month';
  end if;
  return new;
end;
$function$;

drop trigger if exists workspace_subscriptions_period_start on public.workspace_subscriptions;
create trigger workspace_subscriptions_period_start
  before insert or update on public.workspace_subscriptions
  for each row execute function public.workspace_subscription_period_start();

update public.workspace_subscriptions set current_period_start = current_period_end - interval '1 month'
 where current_period_start is null and current_period_end is not null;

-- ---------------------------------------------------------------------------------------------------------------- configuration
create table public.ai_plan_config (
  plan text primary key check (plan in ('business', 'agency')),
  credit_limit bigint not null check (credit_limit > 0),
  price_usd numeric(10, 2) not null check (price_usd > 0), -- the price the share is taken from; update it when the plan price changes
  ai_percent numeric(5, 2) not null check (ai_percent > 0 and ai_percent <= 100), -- the share of the price that the credits represent
  updated_at timestamptz not null default now()
);
alter table public.ai_plan_config enable row level security;
revoke all on public.ai_plan_config from public, anon, authenticated;
grant all on public.ai_plan_config to service_role;
comment on table public.ai_plan_config is 'Monthly AI credits of each paid plan and the share of the plan price they represent. Free has none. Changing a row only affects the periods that start later.';
insert into public.ai_plan_config (plan, credit_limit, price_usd, ai_percent) values
  ('business', 1000000, 24.90, 20),
  ('agency', 10000000, 200.00, 24.9);

create table public.ai_model_prices (
  model text not null check (char_length(model) between 1 and 80),
  valid_from date not null,
  input_text_usd_per_million numeric(12, 4) not null check (input_text_usd_per_million >= 0),
  input_audio_usd_per_million numeric(12, 4) not null check (input_audio_usd_per_million >= 0),
  output_usd_per_million numeric(12, 4) not null check (output_usd_per_million >= 0), -- the model's thinking is billed as output
  note text,
  primary key (model, valid_from)
);
alter table public.ai_model_prices enable row level security;
revoke all on public.ai_model_prices from public, anon, authenticated;
grant all on public.ai_model_prices to service_role;
comment on table public.ai_model_prices is 'Google Gemini API prices per million tokens (paid tier, standard), by model and start date. Update it when Google changes a price.';
insert into public.ai_model_prices (model, valid_from, input_text_usd_per_million, input_audio_usd_per_million, output_usd_per_million, note) values
  ('gemini-3.6-flash', '2000-01-01', 0.75, 0.75, 3.75, 'Google price page, read 2026-11-30; doubles on 2027-01-01'),
  ('gemini-3.6-flash', '2027-01-01', 1.50, 1.50, 7.50, 'announced by Google for 2027-01-01'),
  ('gemini-3.8-flash', '2000-01-01', 0.75, 0.75, 3.75, 'Google price page, read 2026-11-30; doubles on 2027-01-01'),
  ('gemini-3.8-flash', '2027-01-01', 1.50, 1.50, 7.50, 'announced by Google for 2027-01-01'),
  ('gemini-3.5-flash-lite', '2000-01-01', 0.30, 0.30, 2.50, 'Google price page, read 2026-11-30');

create table public.workspace_ai_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  ai_enabled boolean not null default true,
  questions_enabled boolean not null default true,
  interviews_enabled boolean not null default true,
  meetings_enabled boolean not null default true,
  overage_enabled boolean not null default false, -- "pay as you use" (a later phase); nothing reads it yet
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.workspace_ai_settings enable row level security;
revoke all on public.workspace_ai_settings from public, anon, authenticated;
grant all on public.workspace_ai_settings to service_role;
comment on table public.workspace_ai_settings is 'The owner''s switches for AI features of a workspace. A workspace without a row has everything on. Changed only through set_ai_settings.';

-- ---------------------------------------------------------------------------------------------------------------- periods and ledger
create table public.workspace_ai_periods (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  period_start timestamptz not null,
  period_end timestamptz not null,
  plan text not null check (plan in ('business', 'agency')),
  credit_limit bigint not null check (credit_limit > 0),
  credit_nano_usd numeric(20, 6) not null check (credit_nano_usd > 0), -- real cost, in nano-dollars, of ONE credit in this period
  created_at timestamptz not null default now(),
  primary key (workspace_id, period_start)
);
alter table public.workspace_ai_periods enable row level security;
revoke all on public.workspace_ai_periods from public, anon, authenticated;
grant all on public.workspace_ai_periods to service_role;
comment on table public.workspace_ai_periods is 'One row per billing period of a workspace: the limit and the credit value that were in force when the period started being used.';

create table public.ai_usage_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  occurred_at timestamptz not null default now(),
  feature text not null check (feature in ('question', 'interview', 'interview_reevaluate', 'meeting_transcript', 'meeting_minutes')),
  source_id text not null check (char_length(source_id) between 1 and 80), -- the thing that used AI (interview, piece of audio, request)
  part text not null default '' check (char_length(part) <= 80), -- separates several uses of the same source (a retry, a second model call)
  model text not null check (char_length(model) between 1 and 80),
  input_text_tokens bigint not null default 0 check (input_text_tokens >= 0),
  input_audio_tokens bigint not null default 0 check (input_audio_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  cost_nano_usd bigint not null check (cost_nano_usd >= 0),
  period_start timestamptz, -- the period it counts in; null when the workspace had no active plan at that moment
  created_at timestamptz not null default now(),
  unique (feature, source_id, part)
);
create index ai_usage_events_workspace_period on public.ai_usage_events (workspace_id, period_start);
alter table public.ai_usage_events enable row level security;
revoke all on public.ai_usage_events from public, anon, authenticated;
grant all on public.ai_usage_events to service_role;
grant usage, select on sequence public.ai_usage_events_id_seq to service_role;
comment on table public.ai_usage_events is 'Ledger of every use of AI: real cost in nano-dollars and tokens, never any text. Written only by the edge functions (ai_record_usage); read through ai_credit_status.';

-- ---------------------------------------------------------------------------------------------------------------- functions
-- Real cost, in nano-dollars, of one Gemini answer. The price in force on `p_at` is used; a model with no price row is charged the highest
-- price known on that date (never cheaper than reality). USD per million tokens x 1,000 = nano-dollars per token.
create or replace function public.ai_model_cost_nano_usd(p_model text, p_input_text bigint, p_input_audio bigint, p_output bigint, p_at timestamptz default now())
returns bigint
language plpgsql
stable
set search_path to ''
as $function$
declare
  v_text numeric;
  v_audio numeric;
  v_out numeric;
begin
  select p.input_text_usd_per_million, p.input_audio_usd_per_million, p.output_usd_per_million
    into v_text, v_audio, v_out
    from public.ai_model_prices p
   where p.model = p_model and p.valid_from <= p_at::date
   order by p.valid_from desc limit 1;
  if v_text is null then
    select max(p.input_text_usd_per_million), max(p.input_audio_usd_per_million), max(p.output_usd_per_million)
      into v_text, v_audio, v_out
      from public.ai_model_prices p where p.valid_from <= p_at::date;
  end if;
  return round((greatest(p_input_text, 0) * coalesce(v_text, 0) + greatest(p_input_audio, 0) * coalesce(v_audio, 0) + greatest(p_output, 0) * coalesce(v_out, 0)) * 1000)::bigint;
end;
$function$;
revoke all on function public.ai_model_cost_nano_usd(text, bigint, bigint, bigint, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_model_cost_nano_usd(text, bigint, bigint, bigint, timestamptz) to service_role;

-- The current billing period of a workspace (Stripe's), with the limit and credit value that apply to it. The snapshot is made the first time
-- the period is used and never changes afterwards. Returns nothing when the workspace has no active paid plan.
create or replace function public.ai_ensure_period(p_workspace_id uuid)
returns public.workspace_ai_periods
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sub record;
  v_cfg public.ai_plan_config;
  v_start timestamptz;
  v_row public.workspace_ai_periods;
begin
  select s.plan, s.current_period_start, s.current_period_end into v_sub
    from public.workspace_subscriptions s
   where s.workspace_id = p_workspace_id and s.status = 'active' and s.current_period_end > now();
  if not found then
    return null;
  end if;
  select * into v_cfg from public.ai_plan_config c where c.plan = v_sub.plan;
  if not found then
    return null;
  end if;
  v_start := coalesce(v_sub.current_period_start, v_sub.current_period_end - interval '1 month');
  insert into public.workspace_ai_periods (workspace_id, period_start, period_end, plan, credit_limit, credit_nano_usd)
  values (p_workspace_id, v_start, v_sub.current_period_end, v_cfg.plan, v_cfg.credit_limit,
          (v_cfg.price_usd * v_cfg.ai_percent / 100) * 1000000000 / v_cfg.credit_limit)
  on conflict (workspace_id, period_start) do nothing;
  select * into v_row from public.workspace_ai_periods p where p.workspace_id = p_workspace_id and p.period_start = v_start;
  return v_row;
end;
$function$;
revoke all on function public.ai_ensure_period(uuid) from public, anon, authenticated;
grant execute on function public.ai_ensure_period(uuid) to service_role;

-- Writes one use of AI to the ledger (idempotent: the same feature + source + part is written once). Returns the cost in nano-dollars.
-- Used only by the edge functions (service_role). It never fails because of a missing plan: the use is recorded with no period then.
create or replace function public.ai_record_usage(
  p_workspace_id uuid, p_feature text, p_source_id text, p_part text, p_model text,
  p_input_text bigint, p_input_audio bigint, p_output bigint, p_at timestamptz default now()
)
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cost bigint;
  v_period public.workspace_ai_periods;
  v_start timestamptz;
begin
  v_cost := public.ai_model_cost_nano_usd(p_model, p_input_text, p_input_audio, p_output, p_at);
  v_period := public.ai_ensure_period(p_workspace_id);
  if v_period.period_start is not null and p_at >= v_period.period_start and p_at < v_period.period_end then
    v_start := v_period.period_start;
  else
    select p.period_start into v_start from public.workspace_ai_periods p
     where p.workspace_id = p_workspace_id and p_at >= p.period_start and p_at < p.period_end limit 1;
  end if;
  insert into public.ai_usage_events (workspace_id, occurred_at, feature, source_id, part, model, input_text_tokens, input_audio_tokens, output_tokens, cost_nano_usd, period_start)
  values (p_workspace_id, p_at, p_feature, p_source_id, coalesce(p_part, ''), p_model, greatest(p_input_text, 0), greatest(p_input_audio, 0), greatest(p_output, 0), v_cost, v_start)
  on conflict (feature, source_id, part) do nothing;
  return v_cost;
end;
$function$;
revoke all on function public.ai_record_usage(uuid, text, text, text, text, bigint, bigint, bigint, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_record_usage(uuid, text, text, text, text, bigint, bigint, bigint, timestamptz) to service_role;

-- The state of the credits of a workspace, for the edge functions (service_role) and, through get_ai_credit_summary, for the screens.
-- `canUse` says whether each feature may start NOW (switch on and credits left); nothing enforces it yet (Phase 3).
create or replace function public.ai_credit_status(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_period public.workspace_ai_periods;
  v_ai boolean := true;
  v_questions boolean := true;
  v_interviews boolean := true;
  v_meetings boolean := true;
  v_cost numeric;
  v_used bigint;
  v_left bigint;
  v_ok boolean;
  v_switches jsonb;
begin
  select s.ai_enabled, s.questions_enabled, s.interviews_enabled, s.meetings_enabled
    into v_ai, v_questions, v_interviews, v_meetings
    from public.workspace_ai_settings s where s.workspace_id = p_workspace_id;
  if not found then
    v_ai := true; v_questions := true; v_interviews := true; v_meetings := true;
  end if;
  v_switches := jsonb_build_object('aiEnabled', v_ai, 'questionsEnabled', v_questions, 'interviewsEnabled', v_interviews, 'meetingsEnabled', v_meetings);
  v_period := public.ai_ensure_period(p_workspace_id);
  if v_period.period_start is null then
    return jsonb_build_object('hasCredits', false, 'limit', 0, 'used', 0, 'remaining', 0, 'percent', 0, 'settings', v_switches,
      'canUse', jsonb_build_object('questions', false, 'interviews', false, 'meetings', false));
  end if;
  select coalesce(sum(e.cost_nano_usd), 0) into v_cost from public.ai_usage_events e
   where e.workspace_id = p_workspace_id and e.period_start = v_period.period_start;
  v_used := floor(v_cost / v_period.credit_nano_usd);
  v_left := greatest(v_period.credit_limit - v_used, 0);
  v_ok := v_ai and v_left > 0;
  return jsonb_build_object(
    'hasCredits', true, 'plan', v_period.plan, 'limit', v_period.credit_limit, 'used', v_used, 'remaining', v_left,
    'percent', least(100, floor(v_used * 100.0 / v_period.credit_limit)),
    'periodStart', v_period.period_start, 'periodEnd', v_period.period_end, 'settings', v_switches,
    'canUse', jsonb_build_object('questions', v_ok and v_questions, 'interviews', v_ok and v_interviews, 'meetings', v_ok and v_meetings)
  );
end;
$function$;
revoke all on function public.ai_credit_status(uuid) from public, anon, authenticated;
grant execute on function public.ai_credit_status(uuid) to service_role;

-- What the screens may read: any member of the workspace (no permission needed) while the plan is active. Only numbers and the switches.
create or replace function public.get_ai_credit_summary(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not public.workspace_user_has_active_subscription(p_workspace_id) then
    raise exception 'You do not have access to this workspace.' using errcode = '42501';
  end if;
  return public.ai_credit_status(p_workspace_id) - 'canUse';
end;
$function$;
revoke all on function public.get_ai_credit_summary(uuid) from public, anon;
grant execute on function public.get_ai_credit_summary(uuid) to authenticated;

-- The owner's switches. Only the owner of the workspace; only the keys below; anything else is ignored.
create or replace function public.set_ai_settings(p_workspace_id uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_row public.workspace_ai_settings;
begin
  if auth.uid() is null or not exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid()) then
    raise exception 'Only the owner of the workspace can change the AI settings.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_patch) is distinct from 'object' then
    raise exception 'Send the settings as an object.' using errcode = '22023';
  end if;
  insert into public.workspace_ai_settings (workspace_id) values (p_workspace_id) on conflict (workspace_id) do nothing;
  update public.workspace_ai_settings s set
    ai_enabled = case when jsonb_typeof(p_patch -> 'aiEnabled') = 'boolean' then (p_patch ->> 'aiEnabled')::boolean else s.ai_enabled end,
    questions_enabled = case when jsonb_typeof(p_patch -> 'questionsEnabled') = 'boolean' then (p_patch ->> 'questionsEnabled')::boolean else s.questions_enabled end,
    interviews_enabled = case when jsonb_typeof(p_patch -> 'interviewsEnabled') = 'boolean' then (p_patch ->> 'interviewsEnabled')::boolean else s.interviews_enabled end,
    meetings_enabled = case when jsonb_typeof(p_patch -> 'meetingsEnabled') = 'boolean' then (p_patch ->> 'meetingsEnabled')::boolean else s.meetings_enabled end,
    updated_at = now(), updated_by = auth.uid()
   where s.workspace_id = p_workspace_id
  returning * into v_row;
  return jsonb_build_object('aiEnabled', v_row.ai_enabled, 'questionsEnabled', v_row.questions_enabled, 'interviewsEnabled', v_row.interviews_enabled, 'meetingsEnabled', v_row.meetings_enabled);
end;
$function$;
revoke all on function public.set_ai_settings(uuid, jsonb) from public, anon;
grant execute on function public.set_ai_settings(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------- history (owner decision: "launch what was already done")
-- The tokens that every meeting already stored become ledger rows with their original dates (idempotent: running this twice adds nothing).
-- The old tables keep input tokens as one number, so they are charged at the text price (audio costs the same on these models).
do $history$
declare
  r record;
begin
  for r in
    select s.workspace_id, s.id::text as source_id, coalesce(s.model, 'gemini-3.6-flash') as model, s.input_tokens, s.output_tokens, s.created_at
      from public.meeting_audio_segments s
     where s.state = 'done' and s.input_tokens is not null
  loop
    perform public.ai_record_usage(r.workspace_id, 'meeting_transcript', r.source_id, '', r.model, r.input_tokens, 0, coalesce(r.output_tokens, 0), r.created_at);
  end loop;
  for r in
    select t.workspace_id, t.interview_id::text as source_id, t.minutes_input_tokens, t.minutes_output_tokens, coalesce(t.processed_at, t.updated_at) as at
      from public.meeting_transcripts t
     where t.minutes_input_tokens is not null
  loop
    perform public.ai_record_usage(r.workspace_id, 'meeting_minutes', r.source_id, '', 'gemini-3.6-flash', r.minutes_input_tokens, 0, coalesce(r.minutes_output_tokens, 0), r.at);
  end loop;
end
$history$;

-- The trigger function is not for anyone to call (same closed pattern as every other function of the project).
revoke all on function public.workspace_subscription_period_start() from public, anon, authenticated;
grant execute on function public.workspace_subscription_period_start() to service_role;
