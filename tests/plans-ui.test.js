const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');

test('plans, phase 2: no screen or server message says Premium any more; the plan name comes from the plan', () => {
  for (const file of ['builder.js', 'auth.js', 'backend.js', 'pathway.js']) {
    const source = read(file);
    assert.equal(/\bt\(\s*'[^']*Premium/.test(source), false, file + ' still has a Premium text');
  }
  for (const fn of ['applications', 'team', 'ai-interview', 'ai-questions']) {
    const source = read('supabase/functions/' + fn + '/index.ts');
    assert.equal(/(?:fail\([^;\n]*|error:\s*)"[^"]*Premium/.test(source), false, fn + ' still sends a Premium message');
  }
  const builder = read('builder.js');
  assert.ok(builder.includes("const planName = plan => (plan === 'free' ? t('Free') : (C.PLANS[plan] || C.PLANS.business).name);"));
  assert.ok(builder.includes('<span class="status-dot"></span>${esc(planName(workspacePlan()))}</span>'), 'the header pill names the plan');
  assert.ok(builder.includes("${esc(planName(item.plan))}"), 'the workspace badges name the plan');
  assert.ok(builder.includes('<h2>${premium ? esc(planName(currentPlan())) : t(\'Free\')}</h2>'), 'My Plan names the plan');
});

test('plans, phase 2: My Plan shows the three plans and the subscription page sells the chosen one', () => {
  const builder = read('builder.js');
  assert.ok(builder.includes('function planCompareHtml()') && builder.includes("root.querySelector('.my-plan-page')?.insertAdjacentHTML('beforeend', planCompareHtml());"));
  assert.ok(builder.includes("C.planCardsHtml({ t, tn, esc }, { business: action('business'), agency: action('agency') }, current)"));
  assert.ok(builder.includes("function openSubscriptionPage(plan) {\n    chosenPlan = plan === 'agency' ? 'agency' : 'business';"));
  assert.ok(builder.includes("t('Nellio {plan} subscription', { plan: planName(chosenPlan) })"));
  assert.ok(builder.includes("${esc(planPrice(chosenPlan))}"));
  const backend = read('backend.js');
  assert.ok(backend.includes(".select('status,current_period_end,cancel_at_period_end,stripe_customer_id,stripe_subscription_id,plan')"), 'the subscription state carries the plan');
});

test('plans, phase 4a: the scheduled downgrade has one shared cleanup, a runner, a table and the screens', () => {
  assert.equal(read('supabase/functions/billing/plan-cleanup.ts'), read('supabase/functions/billing-reconcile/plan-cleanup.ts'), 'the two plan-cleanup.ts copies must stay identical');
  const migration = read('supabase/migrations/20261109130000_plan_downgrade.sql');
  assert.match(migration, /create unique index workspace_plan_changes_one_pending_idx[\s\S]*where status in \('scheduled', 'running'\)/);
  assert.match(migration, /revoke all on public\.workspace_plan_changes from public, anon, authenticated/);
  assert.match(migration, /grant all on public\.workspace_plan_changes to service_role/);
  const reconcile = read('supabase/functions/billing-reconcile/index.ts');
  assert.match(reconcile, /runDueDowngrades\(\)[\s\S]*return await run\(\)/, 'the runner goes first and never stops the daily comparison');
  assert.match(reconcile, /subscription\.plan === "business"/, 'nothing is deleted before Stripe moved the subscription to Business');
  const builder = read('builder.js');
  assert.match(builder, /function showDowngradeModal/);
  assert.match(builder, /DELETE/, 'deleting companies needs a typed confirmation');
  assert.match(builder, /plan-change-banner/);
  assert.match(builder, /overCompanyLimit\(\)\) \{ showChooseCompanyModal/, 'publishing is blocked while a Business workspace holds several companies');
  assert.match(builder, /new MutationObserver\(\(\) => \{ if \(!root\.querySelector\('\.plan-change-banner'\)\)/, 'the banner is painted again after every screen');
  const backend = read('backend.js');
  for (const name of ['scheduleDowngrade', 'cancelDowngrade', 'resolveCompanyLimit', 'getPlanChange']) assert.match(backend, new RegExp(name + ','));
});

test('plans: after a checkout the list of workspaces is read again, so the header plan, the company limit and the free-plan locks follow the new plan', () => {
  const builder = read('builder.js');
  const body = builder.slice(builder.indexOf('async function refreshSubscriptionAfterCheckout'), builder.indexOf('function renderSubscriptionPage'));
  assert.match(body, /setWorkspaceList\(await window\.PathwayBackend\.listMyWorkspaces\(\)\)/);
  assert.ok(body.indexOf('listMyWorkspaces') < body.indexOf('renderMyPlan()'), 'the list is read before the screen is drawn');
});

test('plan cards: the highlighted card is Business, but an Agency workspace sees Agency highlighted', () => {
  const window = {};
  new Function('window', read('pathway.js'))(window);
  const view = { t: s => s, tn: (one, other, n) => (n === 1 ? one : other).replace('{count}', n), esc: s => String(s) };
  const highlighted = current => (window.PathwayCore.planCardsHtml(view, {}, current).match(/plan-card plan-card-premium[^>]*data-plan-card="(\w+)"/) || [])[1];
  assert.equal(highlighted('free'), 'business');
  assert.equal(highlighted('business'), 'business');
  assert.equal(highlighted(undefined), 'business');
  assert.equal(highlighted('agency'), 'agency');
});

test('interviews: Join meeting disappears once the room is closed (2 hours after the start)', () => {
  const builder = read('builder.js');
  assert.ok(builder.includes('const INTERVIEW_ROOM_CLOSE_MS = 2 * 60 * 60 * 1000;'));
  assert.ok(builder.includes('INTERVIEW_ON.includes(row.state) && !interviewRoomClosed(row)'));
  assert.match(read('supabase/functions/meetings/logic.ts'), /CLOSE_AFTER_MINUTES = 120;/);
});

test('job work model: editor fields, clean-up and labels on the job page', () => {
  const window = {};
  new Function('window', read('pathway.js'))(window);
  const C = window.PathwayCore;
  const flow = extra => C.normalizeFlow({ ...C.createFlow('Acme', 'Designer', 'Text'), ...extra });
  assert.equal(flow({}).workMode, '');
  assert.equal(flow({ workMode: 'remote', workLocation: 'Lisbon' }).workLocation, '', 'remote has no location');
  assert.equal(flow({ workMode: 'hybrid', workLocation: '  Lisbon, Portugal ' }).workLocation, 'Lisbon, Portugal');
  assert.equal(flow({ workMode: 'onsite', workLocation: 'x'.repeat(400) }).workLocation.length, 150);
  assert.equal(flow({ workMode: 'anywhere' }).workMode, '', 'unknown values are dropped');
  const builder = read('builder.js'), candidate = read('candidate.js');
  assert.ok(builder.includes('id="role-work-mode"') && builder.includes('id="role-work-location"') && builder.includes('data-geo="city"'));
  assert.ok(builder.indexOf('id="role-description"') < builder.indexOf('id="role-work-mode"') && builder.indexOf('id="role-work-mode"') < builder.indexOf('role-requirements-label'), 'below the job description, above the requirements');
  assert.ok(candidate.includes('</h1>${workChipsHtml(flow)}${careerLinkHtml(brandName)}<div class="job-description">'), 'the labels sit right below the job title');
  assert.ok(builder.includes("['input', 'change'].forEach(name => workLocationInput.addEventListener(name"), 'a city picked from the list is saved');
});

test('customize stages: columns that start an action are marked with an icon and a tooltip', () => {
  const builder = read('builder.js');
  for (const key of ['ai_interview', 'interview', 'team_fit', 'behavioral']) assert.ok(new RegExp(key + ": t\\('").test(builder), key + ' has its automation text');
  assert.ok(builder.includes('${automation ? `<span class="stage-auto"') && builder.includes('<p class="stage-legend">'));
  assert.ok(read('styles.css').includes('.stage-legend{'));
});
