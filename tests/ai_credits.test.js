const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const sql = read('supabase/migrations/20261130130000_ai_credits.sql');

test('the AI credits tables are closed to the browser and open to the edge functions only', () => {
  for (const table of ['ai_plan_config', 'ai_model_prices', 'workspace_ai_settings', 'workspace_ai_periods', 'ai_usage_events']) {
    assert.match(sql, new RegExp(`alter table public\.${table} enable row level security;`), `${table} has RLS on`);
    assert.match(sql, new RegExp(`revoke all on public\.${table} from public, anon, authenticated;`), `${table} is closed to the browser`);
    assert.match(sql, new RegExp(`grant all on public\.${table} to service_role;`), `${table} is open to the edge functions`);
  }
  assert.doesNotMatch(sql, /grant [^;]*on public\.(ai_plan_config|ai_model_prices|workspace_ai_settings|workspace_ai_periods|ai_usage_events) to (anon|authenticated)/);
});

test('only the two screen functions are open to signed-in people; the rest is for service_role', () => {
  for (const fn of ['ai_model_cost_nano_usd', 'ai_ensure_period', 'ai_record_usage', 'ai_credit_status']) {
    assert.ok(new RegExp(String.raw`revoke all on function public\.${fn}\([^)]*\) from public, anon, authenticated;`).test(sql), `${fn} is closed`);
    assert.ok(new RegExp(String.raw`grant execute on function public\.${fn}\([^)]*\) to service_role;`).test(sql), `${fn} is for service_role`);
  }
  assert.match(sql, /revoke all on function public\.get_ai_credit_summary\(uuid\) from public, anon;\s*grant execute on function public\.get_ai_credit_summary\(uuid\) to authenticated;/);
  assert.match(sql, /revoke all on function public\.set_ai_settings\(uuid, jsonb\) from public, anon;\s*grant execute on function public\.set_ai_settings\(uuid, jsonb\) to authenticated;/);
  // every security definer function pins its search_path
  const definers = sql.match(/security definer\s+set search_path to ''/g) || [];
  assert.equal(definers.length, (sql.match(/security definer/g) || []).length);
});

test('the plan limits and the credit value follow the owner decisions of 2026-11-30', () => {
  assert.match(sql, /\('business', 1000000, 24\.90, 20\)/);
  assert.match(sql, /\('agency', 10000000, 200\.00, 24\.9\)/);
  const value = (price, percent, limit) => (price * percent / 100) * 1e9 / limit;
  assert.equal(Math.round(value(24.9, 20, 1000000)), 4980);
  assert.equal(Math.round(value(200, 24.9, 10000000)), 4980);
  assert.match(sql, /\(v_cfg\.price_usd \* v_cfg\.ai_percent \/ 100\) \* 1000000000 \/ v_cfg\.credit_limit/);
});

test('the Gemini prices are the ones read from Google on 2026-11-30, with the 2027 rise', () => {
  assert.match(sql, /\('gemini-3\.6-flash', '2000-01-01', 0\.75, 0\.75, 3\.75/);
  assert.match(sql, /\('gemini-3\.6-flash', '2027-01-01', 1\.50, 1\.50, 7\.50/);
  assert.match(sql, /\('gemini-3\.8-flash', '2000-01-01', 0\.75, 0\.75, 3\.75/);
  assert.match(sql, /\('gemini-3\.5-flash-lite', '2000-01-01', 0\.30, 0\.30, 2\.50/);
});

test('the ledger keeps numbers only and refuses a second row for the same use', () => {
  const table = sql.slice(sql.indexOf('create table public.ai_usage_events'), sql.indexOf('create index ai_usage_events_workspace_period'));
  assert.match(table, /unique \(feature, source_id, part\)/);
  assert.match(table, /feature text not null check \(feature in \('question', 'interview', 'interview_reevaluate', 'meeting_transcript', 'meeting_minutes'\)\)/);
  assert.doesNotMatch(table, /\b(transcript|body|text_content|prompt|answer|description)\b\s+(text|jsonb)/);
  assert.match(sql, /on conflict \(feature, source_id, part\) do nothing/);
});

test('the Stripe period start comes from the renewals already written, with no function change', () => {
  assert.match(sql, /add column if not exists current_period_start timestamptz/);
  assert.match(sql, /before insert or update on public\.workspace_subscriptions/);
  assert.match(sql, /new\.current_period_start := old\.current_period_end;/);
});

test('ai-questions and meetings write each Gemini answer to the ledger, after the work and without ever failing it', () => {
  const questions = read('supabase/functions/ai-questions/index.ts');
  assert.match(questions, /admin\.rpc\("ai_record_usage"/);
  assert.match(questions, /p_feature: "question"/);
  assert.match(questions, /finally \{[\s\S]*ai_record_usage/, 'recorded even when the second attempt fails');
  assert.doesNotMatch(questions, /usage: reports/, 'the temporary usage list is gone from the reply');
  const meetings = read('supabase/functions/meetings/index.ts');
  assert.match(meetings, /admin!\.rpc\("ai_record_usage"/);
  assert.match(meetings, /recordUsage\(seg\.workspace_id, "meeting_transcript", seg\.id, String\(seg\.attempts \+ 1\), model, usage\)/);
  assert.match(meetings, /recordUsage\(ctx\.iv\.workspace_id, "meeting_minutes", interviewId, "", model, usage\)/);
  assert.ok(meetings.indexOf('recordUsage(seg.workspace_id') < meetings.indexOf('parseUtterances(answer'), 'a piece is recorded before it is parsed (Google billed it anyway)');
});

test('a plan upgrade in the middle of a period gives credits in proportion to the time left, and nothing else acts', () => {
  const upgrade = read('supabase/migrations/20261130140000_ai_credits_upgrade.sql');
  assert.match(upgrade, /after update of plan on public\.workspace_subscriptions\s+for each row when \(old\.plan is distinct from new\.plan\)/);
  assert.match(upgrade, /or new\.current_period_end is distinct from old\.current_period_end then\s+return new;/, 'a renewal is not an upgrade');
  assert.match(upgrade, /if v_new\.credit_limit \* v_new_value <= v_old\.credit_limit \* v_old_value then\s+return new;/, 'only a bigger plan acts');
  assert.match(upgrade, /if v_period\.plan = v_new\.plan then\s+return new;/, 'running it twice changes nothing');
  assert.match(upgrade, /revoke all on function public\.ai_credits_on_plan_upgrade\(\) from public, anon, authenticated;/);
  // the same formula in plain numbers: Business to Agency with half of the period left = 5,500,000 credits
  const proportional = (before, after, fraction) => Math.floor(before + fraction * Math.max(after - before, 0));
  assert.equal(proportional(1000000, 10000000, 0.5), 5500000);
  assert.equal(proportional(1000000, 10000000, 0), 1000000);
  assert.equal(proportional(1000000, 10000000, 1), 10000000);
});

test('the AI interview enters the ledger from Witcher\'s signed notice: only what is new, before "nothing to change", never failing the notice', () => {
  const sql2 = read('supabase/migrations/20261130150000_ai_credits_witcher.sql');
  assert.match(sql2, /revoke all on function public\.ai_record_witcher_usage\(uuid, uuid, jsonb, timestamptz\) from public, anon, authenticated;\s*grant execute on function public\.ai_record_witcher_usage\(uuid, uuid, jsonb, timestamptz\) to service_role;/);
  assert.match(sql2, /pg_advisory_xact_lock/, 'two notices at once are serialised');
  assert.match(sql2, /greatest\(v_text - v_rec_text, 0\), greatest\(v_audio - v_rec_audio, 0\), greatest\(v_out - v_rec_out, 0\)/, 'only the difference is recorded');
  const webhook = read('supabase/functions/ai-interview-webhook/index.ts');
  const notice = webhook.slice(webhook.indexOf('async function handleNotice'), webhook.indexOf('// 2. The worker'));
  assert.ok(notice.indexOf('ai_record_witcher_usage') > 0 && notice.indexOf('ai_record_witcher_usage') < notice.indexOf('nothing_to_change'), 'recorded before the nothing-to-change return');
  assert.match(notice, /try \{[\s\S]*ai_record_witcher_usage[\s\S]*\} catch/, 'best effort');
  assert.match(notice, /p_workspace_id: row\.workspace_id/, 'the workspace comes from our own row, never from the notice');
});

// ------------------------------------------------------------------------------------------------ Phase 3: the limits apply
const load = file => import(require('node:url').pathToFileURL(path.join(root, file)).href);

test('an AI interview is blocked for credits or for the owner\'s switch, after the plan, and only those two wait for the team', async () => {
  const logic = await load('supabase/functions/ai-interview-webhook/logic.ts');
  assert.equal(read('supabase/functions/ai-interview/logic.ts'), read('supabase/functions/ai-interview-webhook/logic.ts'), 'the two copies are identical');
  const ok = { canUse: { interviews: true }, settings: { aiEnabled: true, interviewsEnabled: true } };
  assert.equal(logic.aiInterviewBlock(ok), null);
  assert.equal(logic.aiInterviewBlock({ canUse: { interviews: false }, settings: { aiEnabled: true, interviewsEnabled: true } }), 'no_credits');
  assert.equal(logic.aiInterviewBlock({ canUse: { interviews: false }, settings: { aiEnabled: false } }), 'ai_disabled');
  assert.equal(logic.aiInterviewBlock({ canUse: { interviews: false }, settings: { aiEnabled: true, interviewsEnabled: false } }), 'ai_disabled');
  assert.equal(logic.aiInterviewBlock(null), 'no_credits', 'an unreadable answer never lets an interview through');
  const base = { questions: ['Tell us about yourself.'], premium: true, stillInColumn: true, companyName: 'Acme', language: 'en' };
  assert.deepEqual(logic.checkSendable(base), { ok: true });
  assert.deepEqual(logic.checkSendable({ ...base, aiBlock: 'no_credits' }), { ok: false, action: 'block', reason: 'no_credits' });
  assert.deepEqual(logic.checkSendable({ ...base, premium: false, aiBlock: 'no_credits' }), { ok: false, action: 'block', reason: 'no_plan' }, 'no plan is told first');
  assert.deepEqual(logic.checkSendable({ ...base, questions: [], aiBlock: 'ai_disabled' }), { ok: false, action: 'block', reason: 'no_questions' }, 'a job with no questions is told first');
  assert.deepEqual(logic.checkSendable({ ...base, stillInColumn: false, aiBlock: 'no_credits' }), { ok: false, action: 'drop' }, 'a card that left the column is dropped');
  assert.deepEqual([...logic.BLOCKED_UNTIL_THE_TEAM_ASKS].sort(), ['ai_disabled', 'credits_reserved', 'no_credits']);
  assert.equal(logic.aiInterviewBlock({ canUse: { interviews: false }, blockedBy: { interviews: 'credits_reserved' }, settings: {} }), 'credits_reserved', 'the database says why');
  assert.deepEqual(logic.checkSendable({ ...base, aiBlock: 'credits_reserved' }), { ok: false, action: 'block', reason: 'credits_reserved' });
});

test('the worker holds a credit block until the team asks, and the migration accepts the two reasons', () => {
  const hook = read('supabase/functions/ai-interview-webhook/index.ts');
  assert.match(hook, /const waitsForTheTeam = \(BLOCKED_UNTIL_THE_TEAM_ASKS as readonly string\[\]\)\.includes\(verdict\.reason\);/);
  assert.match(hook, /send_at: inSeconds\(waitsForTheTeam \? 10 \* 365 \* 86400 : BLOCKED_RECHECK_SECONDS\)/);
  assert.match(hook, /admin!\.rpc\("ai_credit_status", \{ p_workspace_id: row\.workspace_id \}\)/);
  assert.match(read('supabase/functions/ai-interview/index.ts'), /const block = await aiBlocked\(row\.workspace_id\);[\s\S]*ai_credits_exhausted/, 'a redone evaluation is refused too');
  const limits = read('supabase/migrations/20261130160000_ai_credits_limits.sql');
  assert.match(limits, /check \(blocked_reason in \('no_questions', 'no_plan', 'no_company_name', 'no_language', 'no_credits', 'ai_disabled'\)\)/);
});

test('ai-questions refuses before asking Gemini, with a code for each reason', () => {
  const questions = read('supabase/functions/ai-questions/index.ts');
  const refusal = questions.indexOf('ai_credits_exhausted');
  assert.ok(refusal > 0 && refusal < questions.indexOf('createQuestion({'), 'refused first');
  assert.match(questions, /aiStatus\?\.canUse\?\.questions !== true/);
  assert.match(questions, /fail\(req, 403, "ai_disabled", "AI features are turned off for this workspace\."\)/);
  assert.match(questions, /fail\(req, 402, "ai_credits_exhausted", "You have used all your AI credits for this period\."\)/);
});

test('meetings: a meeting created with the transcription on keeps it whatever the credits or the switches do later; nothing is asked in the room', () => {
  const meetings = read('supabase/functions/meetings/index.ts');
  assert.doesNotMatch(meetings, /transcriptionBlock/, 'the room never asks for credits (owner decision, 2026-11-30)');
  assert.doesNotMatch(meetings, /ai_credit_status/);
  assert.doesNotMatch(read('meeting.js'), /view\.aiBlocked/);
});

test('the screens show the refusal in red, the new waiting texts, and the schedule switches turned off with the reason', () => {
  const builder = read('builder.js');
  assert.match(builder, /function showToast\(message, duration = 2400, kind\)/);
  assert.match(builder, /code === 'ai_credits_exhausted' \|\| code === 'ai_credits_reserved' \|\| code === 'ai_disabled'[\s\S]{0,1200}'error'\); return;\s*\}/);
  assert.match(builder, /summary\.blockedBy\.meetings === 'credits_reserved'/);
  assert.match(builder, /no_credits: \['AI credits used up'/);
  assert.match(builder, /ai_disabled: \['AI is turned off'/);
  assert.match(builder, /summary\.canUse\.meetings !== false/);
  assert.match(builder, /field\('iv-ai-transcript'\)\.disabled = true; field\('iv-ai-minutes'\)\.disabled = true;/);
  assert.match(read('backend.js'), /client\.rpc\('get_ai_credit_summary'/);
  assert.match(read('styles.css'), /\.toast\.is-error\{background:var\(--red-fill\)/);
});

// ---- Phase 4: usage bars, owner switches, 80% e-mail ----
test('phase 4 migration: the alert is claimed once per period, closed to the browser, and runs from a job only when something is due', () => {
  const alerts = read('supabase/migrations/20261130170000_ai_credit_alerts.sql');
  assert.match(alerts, /credit_alerts_worker_url/);
  assert.match(alerts, /function public\.ai_credit_alerts_due/);
  assert.match(alerts, /function public\.ai_credit_alert_claim/);
  assert.match(alerts, /function public\.ai_credit_alert_release/);
  assert.match(alerts, /revoke all on function public\.ai_credit_alert_claim[\s\S]{0,200}from public, anon, authenticated/);
  assert.match(alerts, /grant execute on function public\.ai_credit_alert_claim[\s\S]{0,120}to service_role/);
});

test('phase 4 e-mail function: claims before sending, gives the period back on failure, sends nothing without a key', () => {
  const index = read('supabase/functions/ai-credit-alerts/index.ts');
  assert.ok(index.indexOf('ai_credit_alert_claim') < index.indexOf('sendMail(item.owner_email'), 'claimed first');
  assert.match(index, /ai_credit_alert_release/);
  assert.match(index, /if \(!RESEND_API_KEY\) return reply\(200, \{ skipped/);
});

test('phase 4 e-mail: three languages, escaped names, compact numbers, link to My Plan', async () => {
  const { buildAlertEmail, languageOf, compactNumber } = await import(require('node:url').pathToFileURL(path.join(root, 'supabase/functions/ai-credit-alerts/email.ts')).href);
  assert.equal(languageOf('pt-BR'), 'pt');
  assert.equal(languageOf('es'), 'es');
  assert.equal(languageOf(null), 'en');
  assert.equal(compactNumber(1000000, 'en'), '1M');
  const base = { workspaceName: 'Acme <b>"x"</b>', percent: 81.4, used: 814000, limit: 1000000, periodEnd: '2026-12-15T00:00:00Z', appUrl: 'https://nellio.app' };
  const en = buildAlertEmail({ ...base, language: 'en' });
  assert.equal(en.subject, 'Your AI credits are at 81%');
  assert.ok(en.html.includes('Acme &lt;b&gt;&quot;x&quot;&lt;/b&gt;'), 'name escaped');
  assert.ok(!en.html.includes('<b>'), 'no raw markup from the name');
  assert.ok(en.html.includes('https://nellio.app/#my-plan') && en.text.includes('https://nellio.app/#my-plan'));
  assert.match(en.text, /814K of 1M/);
  assert.match(buildAlertEmail({ ...base, language: 'pt-BR' }).subject, /Seus créditos de IA chegaram a 81%/);
  assert.match(buildAlertEmail({ ...base, language: 'es' }).subject, /Tus créditos de IA llegaron al 81%/);
  const noDate = buildAlertEmail({ ...base, periodEnd: 'x', language: 'en' });
  assert.ok(!noDate.text.includes('renews on'), 'no date, no broken sentence');
});

test('phase 4 screens: bar and owner switches use the shared card, the saved switches and the read-only note', () => {
  const builder = read('builder.js');
  assert.match(builder, /mountAiCredits\(root\.querySelector\('\.my-team-heading'\), \{ owner: false \}\)/);
  assert.match(builder, /if \(premium\) void mountAiCredits\(root\.querySelector\('\.plan-overview-card'\), \{ owner: true \}\)/);
  assert.match(builder, /const warn = !full && percent \+ reservedPercent >= 80;/);
  assert.match(builder, /data-ai-setting/);
  assert.match(builder, /Turned off by the owner: \{features\}\./);
  assert.match(read('backend.js'), /client\.rpc\('set_ai_settings'/);
  assert.match(read('styles.css'), /\.ai-credits-bar\.is-full \.ai-credits-used/);
});

// ---- Reserved credits (owner decision, 2026-11-30): what is created keeps its AI; new ones need used + reserved + the average to fit ----
test('reserve migration: counted from the interviews, never stored; the estimates are closed to the browser; one reason more', () => {
  const r = read('supabase/migrations/20261130180000_ai_credits_reserve.sql');
  assert.match(r, /alter table public\.ai_reserve_estimates enable row level security;\s*revoke all on public\.ai_reserve_estimates from public, anon, authenticated;\s*grant all on public\.ai_reserve_estimates to service_role;/);
  assert.match(r, /i\.state in \('invited', 'in_progress'\)/, 'AI interviews sent and not over');
  assert.match(r, /c\.state in \('invited', 'confirmed', 'reschedule_requested'\)/);
  assert.match(r, /c\.transcription_enabled is true or c\.minutes_enabled is true/, 'only meetings that use AI');
  assert.match(r, /c\.starts_at \+ interval '2 hours' > now\(\)/, 'released 2 hours after the start (owner decision)');
  assert.match(r, /\('interview', '2027-01-01', 24000000/, 'the estimates follow the Google price rise');
  assert.match(r, /v_can_i := v_ai and v_interviews and v_free >= v_est_interview;/);
  assert.match(r, /v_can_m := v_ai and v_meetings and v_free >= v_est_meeting;/);
  assert.match(r, /'no_credits', 'ai_disabled', 'credits_reserved'/);
  for (const fn of ['ai_reserve_estimate_nano_usd(text)', 'ai_reserved_nano_usd(uuid)', 'ai_credit_status(uuid)']) assert.ok(r.includes(`revoke all on function public.${fn} from public, anon, authenticated;`), fn);
  assert.equal((r.match(/security definer/g) || []).length, (r.match(/security definer\s+set search_path to ''/g) || []).length);
});

test('reserve screens: grey part after the used part, a note with the reserved amount, texts for both new reasons', () => {
  const builder = read('builder.js');
  assert.match(builder, /class="ai-credits-reserved" style="width:' \+ reservedPercent/);
  assert.match(builder, /credits_reserved: \['AI credits reserved'/);
  assert.match(read('styles.css'), /\.ai-credits-bar \.ai-credits-reserved\{/);
  const ai = read('supabase/functions/ai-questions/index.ts');
  assert.match(ai, /fail\(req, 402, "ai_credits_reserved"/);
});

test('a little spent still shows a thin purple bar (at least 1%)', () => {
  const builder = read('builder.js');
  assert.match(builder, /const usedShown = Number\(summary\.used\) > 0 \? Math\.max\(percent, 1\) : percent;/);
  assert.match(builder, /class="ai-credits-used" style="width:' \+ usedShown \+ '%"/);
});

test('reserve release: a meeting stops reserving when its transcript is in a final state, and the migration only replaces the function', () => {
  const r = read('supabase/migrations/20261130190000_ai_credits_reserve_release.sql');
  assert.match(r, /not exists \(select 1 from public\.meeting_transcripts t where t\.interview_id = c\.id and t\.state in \('done', 'failed'\)\)/);
  assert.match(r, /revoke all on function public\.ai_reserved_nano_usd\(uuid\) from public, anon, authenticated;\s*grant execute on function public\.ai_reserved_nano_usd\(uuid\) to service_role;/);
  assert.doesNotMatch(r, /create table|drop |delete from|alter table/i, 'only a function is replaced');
});

test('usage history: owner-only read function, credits only, My Plan button with a window and a CSV download', () => {
  const h = read('supabase/migrations/20261130200000_ai_usage_history.sql');
  assert.match(h, /w\.owner_id = auth\.uid\(\)/, 'only the owner');
  assert.match(h, /revoke all on function public\.get_ai_usage_history\(uuid\) from public, anon;\s*grant execute on function public\.get_ai_usage_history\(uuid\) to authenticated;/);
  assert.match(h, /security definer\s+set search_path to ''/);
  assert.doesNotMatch(h, /'costNano|input_text_tokens|output_tokens|insert into|update public|delete from/i, 'no dollars, no tokens, read only');
  const builder = read('builder.js');
  assert.match(builder, /\(owner \? '<div class="ai-credits-usage-link"><button class="btn btn-sm" type="button" data-ai-usage>'/, 'only the owner sees the button (the Workspace page mounts with owner: false)');
  assert.match(builder, /card\.querySelector\('\[data-ai-usage\]'\)\?\.addEventListener\('click', openAiUsage\)/);
  assert.match(builder, /getAiUsageHistory\(workspace\.id\)/);
  assert.match(builder, /downloadTextFile\('nellio-ai-credits-'/);
  assert.match(read('backend.js'), /client\.rpc\('get_ai_usage_history'/);
});

test('usage history shows the job of a question: optional pointer in the ledger, set by ai-questions, same workspace only, emptied when the job is deleted', () => {
  const m = read('supabase/migrations/20261130210000_ai_usage_question_job.sql');
  assert.match(m, /add column if not exists flow_id uuid references public\.application_flows \(id\) on delete set null/);
  assert.match(m, /f\.workspace_id = p_workspace_id/, 'only a job of the same workspace');
  assert.match(m, /revoke all on function public\.ai_set_usage_flow\(uuid, text, uuid\) from public, anon, authenticated;\s*grant execute on function public\.ai_set_usage_flow\(uuid, text, uuid\) to service_role;/);
  assert.match(m, /left join public\.application_flows f3 on u\.kind = 'question' and f3\.id = u\.flow_id/);
  const q = read('supabase/functions/ai-questions/index.ts');
  assert.match(q, /rpc\("ai_set_usage_flow", \{ p_workspace_id: workspaceId, p_source_id: requestId, p_flow_id: flowId \}\)/);
  assert.match(read('backend.js'), /\.\.\.\(flowId \? \{ flowId \} : \{\}\)/);
  assert.match(read('builder.js'), /generateInterviewQuestion\(\{ workspaceId: workspace\.id, flowId: flow\.cloudId,/, 'the database id of the job (flow.cloudId), not the id the browser makes up');
});

test('usage history keeps the job NAME after the job is deleted: a short snapshot in the ledger, filled by a trigger, no candidate name kept', () => {
  const m = read('supabase/migrations/20261130220000_ai_usage_job_title.sql');
  assert.match(m, /add column if not exists job_title text check \(job_title is null or char_length\(job_title\) <= 120\)/);
  assert.match(m, /before insert on public\.ai_usage_events\s+for each row execute function public\.ai_usage_fill_job_title\(\)/);
  assert.match(m, /coalesce\(f\.job_title, f2\.job_title, f3\.job_title, u\.job_title\) as job_title/, 'the current title when the job exists, the snapshot when it does not');
  assert.match(m, /revoke all on function public\.ai_usage_fill_job_title\(\) from public, anon, authenticated;/);
  assert.doesNotMatch(m, /candidate_name\s+text|add column[^;]*candidate/i, 'the candidate name is never copied into the ledger');
  assert.equal((m.match(/security definer/g) || []).length, (m.match(/security definer\s+set search_path to ''/g) || []).length);
});

// ---- Phase 6: pay as you go e-mails to the owner ----
test('pay as you go e-mails: claimed once before sending, closed to the browser, and the job wakes the function for them', () => {
  const sql = read('supabase/migrations/20261202140000_ai_extra_alerts.sql');
  assert.match(sql, /primary key \(workspace_id, period_start, kind, ref\)/);
  assert.match(sql, /kind in \('started', 'cap80', 'cap100', 'failed'\)/);
  assert.match(sql, /revoke all on function public\.ai_extra_alert_claim[\s\S]{0,200}from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.ai_extra_alerts_due[\s\S]{0,120}to service_role/);
  assert.match(sql, /ai_credit_alerts_due\(1\)\)\s+and not exists \(select 1 from public\.ai_extra_alerts_due\(1\)\)/);
  const index = read('supabase/functions/ai-credit-alerts/index.ts');
  assert.ok(index.indexOf('ai_extra_alert_claim') < index.indexOf('buildExtraEmail('), 'claimed first');
  assert.match(index, /ai_extra_alert_release/);
});

test('pay as you go e-mails: four kinds in three languages, dollars for the owner, no limit said plainly, escaped names', async () => {
  const { buildExtraEmail } = await import(require('node:url').pathToFileURL(path.join(root, 'supabase/functions/ai-credit-alerts/extra-email.ts')).href);
  const base = { workspaceName: 'Acme <b>', usedCents: 2400, capUsd: 30, amountCents: 2100, priceCents: 1000, periodEnd: '2027-01-01T14:30:56Z', appUrl: 'https://nellio.app' };
  assert.match(buildExtraEmail({ ...base, kind: 'started', language: 'en' }).text, /\$10 per 1 million credits[\s\S]*monthly limit is \$30/);
  assert.match(buildExtraEmail({ ...base, kind: 'started', capUsd: null, language: 'en' }).text, /You chose no limit/);
  assert.match(buildExtraEmail({ ...base, kind: 'cap80', language: 'en' }).subject, /80% of its limit/);
  assert.match(buildExtraEmail({ ...base, kind: 'cap100', language: 'pt-BR' }).subject, /limite do seu uso extra de IA foi atingido/);
  assert.match(buildExtraEmail({ ...base, kind: 'failed', language: 'es' }).text, /Intentamos cobrar 21\sUS\$/);
  const failed = buildExtraEmail({ ...base, kind: 'failed', language: 'en' });
  assert.match(failed.text, /#my-plan/);
  assert.ok(!failed.html.includes('<b>'), 'the workspace name is escaped');
  assert.match(failed.html, /Acme &lt;b&gt;/);
});
