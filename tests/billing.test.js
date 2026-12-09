const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('free accounts see upgrade controls instead of publish actions across editor and flow menu', () => {
  const builder = read('builder.js');
  assert.match(builder, /Upgrade to publish/);
  assert.match(builder, /subscription\?\.active \? t\('Publish'\) : t\('Upgrade to publish'\)/);
  assert.match(builder, /if \(!subscription\?\.active\) \{ showPlanChoice\(\); return; \}/);
  assert.match(builder, /renderPlanControl\(\)/);
  assert.match(builder, /id="upgrade-to-publish"/);
  assert.match(builder, /function renderSubscriptionPage\(\)/);
  assert.match(builder, /subscription-layout/);
  assert.match(builder, /subscription-benefit/);
  assert.match(builder, /subscription-checkout-form/);
  assert.match(builder, /Back to workspace/);
  assert.match(builder, /planPrice\(chosenPlan\)/, 'the subscription page shows the price of the plan being sold');
  assert.match(builder, /Payments are simulated; no real charge will be made/);
  assert.doesNotMatch(builder, /showSubscriptionModal/);
  assert.match(builder, /function refreshSubscriptionAfterCheckout\(\)/);
  assert.match(builder, /getSubscriptionState\(workspace\.id\)/);
  assert.match(builder, /Your plan is active\. You can now publish job flows\./);
  assert.match(builder, /<span class="status-dot"><\/span>\$\{esc\(planName\(workspacePlan\(\)\)\)\}/);
});

test('My Plan shows account status and requires confirmation before scheduling cancellation', () => {
  const builder = read('builder.js');
  assert.match(builder, /data-route="my-plan"/);
  assert.match(builder, /function renderMyPlan\(\)/);
  assert.match(builder, /requestedPage === 'my-plan'/);
  assert.match(builder, /subscription\?\.active/);
  assert.match(builder, /id="my-plan-upgrade"/);
  assert.match(builder, /Payment history/);
  assert.match(builder, /Update your card securely through Stripe/);
  assert.match(builder, /id = 'update-payment-method'/);
  assert.match(builder, /createPaymentMethodUpdateSession\(\)/);
  assert.match(builder, /window\.location\.assign\(portalUrl\)/);
  assert.ok(builder.includes("query.get('billing') === 'payment-method-updated'"));
  assert.match(builder, /Cancel subscription/);
  assert.match(builder, /class="btn plan-placeholder" disabled/);
  assert.match(builder, /historyButton\.id = 'payment-history-toggle'/);
  assert.match(builder, /id="payment-history-panel"/);
  assert.match(builder, /Load older invoices/);
  assert.match(builder, /subscriptionReturnPage === 'my-plan'/);
  assert.match(builder, /function showCancelSubscriptionConfirmation\(\)/);
  assert.match(builder, /if \(premium && subscription\.cancelAtPeriodEnd\)/);
  assert.match(builder, /plan-action-row plan-keep-row/);
  assert.match(builder, /id="keep-premium"/);
  assert.match(builder, /function showKeepPremiumConfirmation\(\)/);
  assert.match(builder, /Automatic renewal will resume/);
  assert.match(builder, /keepPremiumSubscription\(\)/);
  assert.match(builder, /Schedule cancellation/);
  assert.match(builder, /keep your plan and published job links until/);
  assert.match(builder, /Nellio will turn off renewal with Stripe/);
  assert.match(builder, /cancelSubscriptionAtPeriodEnd\(\)/);
  assert.match(builder, /Cancellation scheduled/);
  const start = builder.indexOf('function renderMyPlan()');
  const end = builder.indexOf('function renderApplicantBoard(', start);
  const planScreen = builder.slice(start, end);
  assert.doesNotMatch(planScreen, /plan-state-chip/);
  for (const benefit of ['Publish your job flow', 'Share a public job link', 'Receive applications in Nellio', 'Review candidates and resumes', 'Approve or reject candidates']) {
    assert.ok(planScreen.includes(benefit), `missing Free-plan Premium benefit: ${benefit}`);
  }
  assert.match(planScreen, /id="my-plan-benefits-upgrade"/);
  assert.match(planScreen, /my-plan-benefits-upgrade'\)\?\.addEventListener\('click', showPlanChoice\)/);
});

test('cancellation adapter sends the authenticated period-end cancellation action', () => {
  const backend = read('backend.js');
  assert.match(backend, /async function cancelSubscriptionAtPeriodEnd\(\)/);
  assert.match(backend, /billingBody\(\{ action: 'cancelSubscription' \}\)/);
  assert.match(backend, /Authorization: `Bearer \$\{session\.access_token\}`/);
  assert.match(backend, /if \(!payload\.cancel_at_period_end\)/);
  assert.match(backend, /cancelSubscriptionAtPeriodEnd,/);
});

test('Keep Premium adapter sends an authenticated request to remove scheduled cancellation', () => {
  const backend = read('backend.js');
  assert.match(backend, /async function keepPremiumSubscription\(\)/);
  assert.match(backend, /billingBody\(\{ action: 'resumeSubscription' \}\)/);
  assert.match(backend, /payload\.cancel_at_period_end !== false/);
  assert.match(backend, /keepPremiumSubscription,/);
});

test('payment-method adapter accepts only HTTPS Stripe Billing Portal session URLs', () => {
  const backend = read('backend.js');
  assert.match(backend, /async function createPaymentMethodUpdateSession\(\)/);
  assert.match(backend, /billingBody\(\{ action: 'createPaymentMethodUpdateSession', locale: /);
  assert.match(backend, /Authorization: `Bearer \$\{session\.access_token\}`/);
  assert.match(backend, /portalUrl\.protocol !== 'https:'/);
  assert.match(backend, /portalUrl\.hostname !== 'billing\.stripe\.com'/);
  assert.match(backend, /createPaymentMethodUpdateSession,/);
});

test('payment-method summary is authenticated, uses Stripe default-method precedence, and exposes only masked card fields', () => {
  const edge = read('supabase/functions/billing/index.ts');
  const backend = read('backend.js');
  const builder = read('builder.js');
  assert.match(edge, /action === "getPaymentMethodSummary"/);
  assert.match(edge, /action === "syncPaymentMethodFromCustomer"/);
  assert.match(edge, /stripe\.subscriptions\.update\(existing\.stripe_subscription_id, \{ default_payment_method: customerMethodId \}\)/);
  assert.match(edge, /stripe\.subscriptions\.update\(existing\.stripe_subscription_id, \{ default_source: customerSourceId \}\)/);
  assert.match(edge, /stripe\.subscriptions\.retrieve\(existing\.stripe_subscription_id, \{ expand: \["default_payment_method"\] \}\)/);
  assert.match(edge, /customer\.invoice_settings\?\.default_payment_method/);
  assert.match(edge, /stripe\.customers\.retrieveSource\(existing\.stripe_customer_id, sourceId\)/);
  assert.match(edge, /stripeObjectId\(method\.customer\) !== customerId/);
  assert.match(edge, /return \{ brand, last4, exp_month: month, exp_year: year \}/);
  assert.match(edge, /payment_method: summary/);
  assert.match(backend, /async function getCurrentPaymentMethodSummary\(\)/);
  assert.match(backend, /billingBody\(\{ action: 'getPaymentMethodSummary' \}\)/);
  assert.match(backend, /!\/\^\\d\{4\}\$\/\.test\(card\.last4\)/);
  assert.match(backend, /getCurrentPaymentMethodSummary,/);
  assert.match(builder, /id="current-payment-method"/);
  assert.match(builder, /getCurrentPaymentMethodSummary\(\)/);
  assert.match(builder, /t\('\{brand\} ending in \{last4\} · Expires \{month\}\/\{year\}', \{ brand: card\.brand, last4: card\.last4,/);
  assert.match(builder, /requestId !== currentCardSummaryRequest/);
  assert.match(builder, /syncPaymentMethodFromCustomer\(\)/);
  assert.doesNotMatch(builder, /card\.number|card\.cvc/);
});

test('payment history is authenticated, paginated, and restricted to verified Nellio subscriptions', () => {
  const edge = read('supabase/functions/billing/index.ts');
  const backend = read('backend.js');
  const builder = read('builder.js');
  assert.match(edge, /action === "listPaymentHistory"/);
  assert.match(edge, /stripe\.invoices\.list\(\{\s*customer: existing\.stripe_customer_id,\s*limit: 10/);
  assert.match(edge, /invoiceSubscriptionId\(item\)/);
  assert.match(edge, /invoice\.parent[\s\S]*details\.subscription/);
  assert.match(edge, /subscription\.metadata\?\.workspace_id === workspace\.id/);
  assert.match(edge, /verifiedSubscriptionIds\.has\(subscriptionId\)/);
  assert.match(edge, /if \(rawStatus === "draft"\) return \[\]/);
  assert.match(edge, /safeStripeInvoiceUrl\(invoice\.hosted_invoice_url\)/);
  assert.match(edge, /safeStripeInvoiceUrl\(invoice\.invoice_pdf\)/);
  assert.match(edge, /has_more: Boolean\(page\.has_more\)/);
  assert.match(edge, /limit: 10/);
  assert.match(backend, /async function listPaymentHistory\(startingAfter = null\)/);
  assert.match(backend, /billingBody\(\{ action: 'listPaymentHistory'/);
  assert.match(backend, /invoices\.length > 10/);
  assert.match(backend, /url\.protocol === 'https:'/);
  assert.match(backend, /listPaymentHistory,/);
  assert.match(backend, /hasBillingHistory: Boolean\(data\?\.stripe_customer_id && data\?\.stripe_subscription_id\)/);
  assert.match(builder, /historyButton\.id = 'payment-history-toggle'/);
  assert.match(builder, /loadPaymentHistory\(true\)/);
  assert.match(builder, /View invoice/);
  assert.match(builder, /invoice\.invoicePdf/);
  assert.match(builder, /formatInvoiceAmount\(invoice\)/);
  assert.match(builder, /subscription\?\.hasBillingHistory/);
});

test('header loads Stripe.js directly and checkout form uses the configured beta', () => {
  const html = read('index.html');
  const builder = read('builder.js');
  assert.match(html, /backend\.js\?v=mw3-20261209b/);
  assert.match(html, /builder\.js\?v=mw3-20261209b/);
  assert.match(html, /styles\.css\?v=mw3-20261209b/);
  assert.match(html, /https:\/\/js\.stripe\.com\/dahlia\/stripe\.js/);
  assert.match(html, /stripe-config\.js/);
  assert.match(builder, /betas: \['custom_checkout_payment_form_1'\]/);
  assert.match(builder, /initCheckoutFormSdk\(\{[\s\S]*clientSecret[\s\S]*appearance/);
  assert.match(builder, /createForm\(\{ layout: 'expanded' \}\)/);
  assert.match(builder, /actions\.confirm\(\{ formConfirmEvent: event \}\)/);
});

test('a chosen plan opens Stripe Checkout and sends the active Supabase access token', () => {
  const builder = read('builder.js');
  const backend = read('backend.js');
  assert.match(builder, /closeModal\(\); openSubscriptionPage\(plan\);/);
  assert.match(builder, /const clientSecret = await window\.PathwayBackend\.createCheckoutSession\(chosenPlan\)/);
  assert.doesNotMatch(builder, /Continue to secure checkout|id="start-checkout"/);
  assert.match(backend, /Authorization: `Bearer \$\{session\.access_token\}`/);
});

test('Checkout Session is server-created as a recurring embedded form using the Checkout Studio parameters', () => {
  const edge = read('supabase/functions/billing/index.ts');
  for (const value of [
    'ui_mode: "form"', 'mode: "subscription"', 'billing_address_collection: "auto"',
    'phone_number_collection: { enabled: false }', 'automatic_tax: { enabled: false }',
    'payment_method_collection: "always"', 'submit_type: "auto"',
    'integration_identifier: "custom_embedded_web_0001"', 'pathway_business_monthly', 'pathway_agency_monthly', 'lookup_keys: [PRICE_LOOKUP_KEYS[plan]]',
    'client_secret: session.client_secret', 'custom_checkout_payment_form_preview=v1'
  ]) assert.ok(edge.includes(value), `missing configured Stripe value: ${value}`);
  assert.match(edge, /auth\.getUser\(bearer\)/);
  assert.ok(edge.includes('match(/^Bearer\\s+(.+)$/i)'), 'billing must parse a normal Bearer authorization header');
  assert.ok(!edge.includes('match(/^Bearer\\\\s+(.+)$/i)'), 'billing must not match a literal backslash-s sequence');
  assert.match(edge, /subscription_data: \{ metadata: \{ workspace_id: workspace\.id, plan: requestedPlan \} \}/);
  assert.doesNotMatch(edge, /sk_(?:test|live)_[A-Za-z0-9]+/);
});

test('Checkout never reuses a Stripe customer that does not exist in the current Stripe area (old test area, deleted customer)', () => {
  const edge = read('supabase/functions/billing/index.ts');
  assert.match(edge, /async function usableCustomerId\(/);
  assert.match(edge, /stripe!\.customers\.retrieve\(customerId\)/);
  assert.match(edge, /code === "resource_missing"\) return null/);
  assert.match(edge, /\.deleted \? null : customerId/);
  assert.match(edge, /const customerId = await usableCustomerId\(existing\?\.stripe_customer_id\);/);
  assert.match(edge, /customer: customerId \|\| undefined,/);
  assert.match(edge, /customer_email: customerId \? undefined : auth\.user\.email \|\| undefined,/);
  assert.doesNotMatch(edge, /customer: existing\?\.stripe_customer_id \|\| undefined/);
});

test('billing endpoint schedules cancellation only at period end after verifying the owner and Stripe subscription', () => {
  const edge = read('supabase/functions/billing/index.ts');
  assert.match(edge, /action !== "checkout" && action !== "cancelSubscription" && action !== "resumeSubscription" && action !== "createPaymentMethodUpdateSession" && action !== "getPaymentMethodSummary" && action !== "syncPaymentMethodFromCustomer" && action !== "listPaymentHistory"/);
  assert.match(edge, /auth\.getUser\(bearer\)/);
  assert.match(edge, /owner_id", auth\.user\.id/);
  assert.match(edge, /stripe_subscription_id/);
  assert.match(edge, /current\.metadata\?\.workspace_id !== workspace\.id/);
  assert.match(edge, /stripe\.subscriptions\.update\(existing\.stripe_subscription_id, \{ cancel_at_period_end: true \}\)/);
  assert.match(edge, /if \(action === "resumeSubscription"\)/);
  assert.match(edge, /current\.cancel_at_period_end/);
  assert.match(edge, /stripe\.subscriptions\.update\(existing\.stripe_subscription_id, \{ cancel_at_period_end: false \}\)/);
  assert.match(edge, /if \(action === "createPaymentMethodUpdateSession"\)/);
  assert.match(edge, /stripe\.billingPortal\.sessions\.create\(/);
  assert.match(edge, /customer: existing\.stripe_customer_id/);
  assert.match(edge, /type: "payment_method_update"/);
  assert.match(edge, /redirect: \{ return_url: completedReturnUrl\.href \}/);
  assert.match(edge, /if \(action === "createPaymentMethodUpdateSession"\)/);
  assert.match(edge, /stripe\.billingPortal\.sessions\.create\(/);
  assert.match(edge, /customer: existing\.stripe_customer_id/);
  assert.match(edge, /type: "payment_method_update"/);
  assert.match(edge, /billing", "payment-method-updated"/);
  assert.match(edge, /cancel_at_period_end: Boolean\(updated\.cancel_at_period_end\)/);
  const deleteWorkspaceIndex = edge.indexOf('if (action === "deleteWorkspace")');
  assert.ok(deleteWorkspaceIndex >= 0, 'workspace deletion must be a separate owner action');
  assert.doesNotMatch(edge.slice(0, deleteWorkspaceIndex), /subscriptions\.cancel\(/, 'ordinary plan cancellation must remain at period end');
  assert.doesNotMatch(edge, /refunds\.create\(/);
});

test('signed Stripe subscription webhooks update entitlements and automatically unpublish when access ends', () => {
  const edge = read('supabase/functions/billing-webhook/index.ts');
  assert.match(edge, /constructEventAsync\(rawBody, signature, signingSecret/);
  for (const type of ['checkout.session.completed', 'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.payment_failed']) {
    assert.ok(edge.includes(type), `missing handled billing event: ${type}`);
  }
  assert.match(edge, /from\("workspace_subscriptions"\)\.upsert/);
  assert.match(edge, /subscription\.items\?\.data/);
  assert.match(edge, /function subscriptionPeriodEnd\(/);
  assert.match(edge, /current_period_end/);
  assert.match(edge, /if \(!hasAccess\)[\s\S]*publication_status: "draft", active_published_flow_id: null/);
});

test('database gates block direct publication without active billing and public intake checks paid status', () => {
  const migration = read('supabase/migrations/20260926195500_stripe_subscription_publication_gates.sql');
  const applications = read('supabase/functions/applications/index.ts');
  assert.match(migration, /create table public\.workspace_subscriptions/);
  assert.match(migration, /workspace owners can read their subscription status/);
  assert.match(migration, /published_flows_require_paid_subscription/);
  assert.match(migration, /application_flows_require_paid_subscription/);
  assert.match(migration, /workspace_has_active_subscription\(pf\.workspace_id\)/);
  assert.match(migration, /workspace_has_active_subscription\(f\.workspace_id\)/);
  assert.match(applications, /from\("workspace_subscriptions"\)[\s\S]*status[\s\S]*current_period_end/);
  assert.match(applications, /subscription\?\.status !== "active"/);
  assert.match(applications, /This job is no longer accepting applications\./);
});

test('Stripe server secrets and live configuration requirements are documented without committing secret keys', () => {
  const todo = read('STRIPE_INTEGRATION_TODO.md');
  // The COMMITTED file is what is checked: a developer's local copy may hold another account's publishable key (the staging Stripe) and is hidden from git.
  const config = require('node:child_process').execFileSync('git', ['show', 'HEAD:stripe-config.js'], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
  assert.match(todo, /STRIPE_SECRET_KEY/);
  assert.match(todo, /STRIPE_PRICE_ID/);
  assert.match(todo, /STRIPE_WEBHOOK_SECRET/);
  assert.match(todo, /price_1UKFrzLxHJwAlJp9n6W70f8k/);
  assert.match(config, /pk_test_51UgYwrGiyylY26Gg/);
  assert.doesNotMatch(config, /sk_(?:test|live)_[A-Za-z0-9]+|whsec_[A-Za-z0-9]+/);
});

test('general upgrade buttons show the plans first and never open a checkout directly', () => {
  const builder = read('builder.js');
  // No generic button sends its click event straight to the checkout (it would always choose Business).
  assert.doesNotMatch(builder, /addEventListener\('click', openSubscriptionPage\)/);
  assert.doesNotMatch(builder, /openSubscriptionPage\(\)/);
  for (const id of ['upgrade-to-publish', 'team-upgrade', 'my-plan-upgrade', 'my-plan-benefits-upgrade']) {
    assert.ok(builder.includes(`root.querySelector('#${id}')?.addEventListener('click', showPlanChoice);`), `${id} must show the plans`);
  }
  assert.ok(builder.includes("publishFlow() : showPlanChoice());"));
  const start = builder.indexOf('function showPlanChoice()');
  const body = builder.slice(start, builder.indexOf('function returnFromSubscriptionPage()', start));
  // On My Plan it scrolls to the comparison; elsewhere a modal with the plan cards opens the checkout of the chosen plan.
  assert.match(body, /\.my-plan-page \.my-plan-compare/);
  assert.match(body, /scrollIntoView/);
  assert.match(body, /id="plan-choice-modal"/);
  assert.match(body, /C\.planCardsHtml\(\{ t, tn, esc \}, \{ business: choose\('business'\), agency: choose\('agency'\) \}, workspacePlan\(\)\)/);
  assert.match(body, /openSubscriptionPage\(plan\)/);
  assert.match(read('styles.css'), /\.modal:has\(#plan-choice-modal\)\{width:min\(100%,1000px\)\}/);
});

test('2026-11-26: the daily job deletes company logos no company uses (deleted workspace or account, old leftovers), in its own step', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261126100000_company_logo_orphans.sql'), 'utf8');
  assert.ok(sql.includes("o.bucket_id = 'company-logos'") && sql.includes("o.created_at < now() - interval '1 day'") && sql.includes('not exists (select 1 from public.workspace_companies c where c.logo_path = o.name)'));
  assert.ok(sql.includes('revoke all on function public.company_logo_orphans(integer) from public, anon, authenticated;') && sql.includes('grant execute on function public.company_logo_orphans(integer) to service_role;'));
  const index = fs.readFileSync(path.join(__dirname, '..', 'supabase/functions/billing-reconcile/index.ts'), 'utf8');
  assert.ok(index.includes('admin!.rpc("company_logo_orphans", { p_limit: 500 })') && index.includes('admin!.storage.from("company-logos").remove('));
  assert.ok(/try \{ const removed = await removeLeftoverLogos\(\);[^\n]*\} catch \(logoError\)/.test(index), 'a failure never stops the Stripe check');
});
