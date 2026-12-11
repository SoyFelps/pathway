import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Stripe from "npm:stripe@^22";
import { createClient } from "npm:@supabase/supabase-js@2";
import { deleteCompaniesExcept } from "./plan-cleanup.ts";
import { sendDowngradeNotice } from "./downgrade-email.ts";
import { sendDeletionEmail } from "./workspace-deletion-email.ts";

const STRIPE_API_VERSION = "2026-03-25.dahlia; custom_checkout_payment_form_preview=v1";
const APP_ORIGINS = new Set([
  "https://soyfelps.github.io",
  "https://nellio.app",
  "http://localhost:8765",
  "http://127.0.0.1:8765",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
]);
const envJsonValue = (name: string): string => {
  try { const parsed = JSON.parse(Deno.env.get(name) || "{}"); return String(parsed.default || ""); }
  catch { return ""; }
};
const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY") || "";
// Plans (plano-planos.md): the two prices are found by their Stripe lookup key, so the same code works in every Stripe account (staging sandbox,
// the test area and, later, live mode). The server decides the price: the browser only says which plan it wants.
const PRICE_LOOKUP_KEYS = { business: "pathway_business_monthly", agency: "pathway_agency_monthly" } as const;
type Plan = keyof typeof PRICE_LOOKUP_KEYS;
const appUrl = Deno.env.get("PATHWAY_APP_URL") || "https://soyfelps.github.io/pathway/";
// Notices about a scheduled downgrade go out through Resend (phase 4b); without the key nothing is sent and nothing fails.
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const EMAIL_FROM_ADDRESS = Deno.env.get("EMAIL_FROM") || "onboarding@resend.dev";
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJsonValue("SUPABASE_SECRET_KEYS");
const stripe = stripeSecret
  ? new Stripe(stripeSecret, { apiVersion: STRIPE_API_VERSION as never })
  : null;
const admin = projectUrl && serviceKey
  ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

function response(req: Request, status: number, body: unknown) {
  const origin = req.headers.get("origin") || "";
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Vary": "Origin" });
  if (origin && APP_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, x-client-info, content-type");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Max-Age", "86400");
  }
  return status === 204 ? new Response(null, { status, headers }) : new Response(JSON.stringify(body), { status, headers });
}

function fail(req: Request, status: number, message: string) {
  return response(req, status, { error: message });
}

// The saved Stripe customer of a workspace, only if it exists in the Stripe area this function uses now. A customer of an older Stripe area
// (the test areas were replaced on 2026-12-01) or a deleted one would make Checkout fail with "No such customer": then a new customer is made
// from the e-mail, and the webhook records it when the payment is done.
async function usableCustomerId(customerId: string | null | undefined): Promise<string | null> {
  if (!customerId) return null;
  try {
    const customer = await stripe!.customers.retrieve(customerId);
    return (customer as { deleted?: boolean }).deleted ? null : customerId;
  } catch (error) {
    if ((error as { code?: string })?.code === "resource_missing") return null;
    throw error;
  }
}

// The scheduled downgrade of a workspace (plano-planos.md, phase 4a): at most one pending change.
async function pendingDowngrade(workspaceId: string) {
  const { data, error } = await admin!.from("workspace_plan_changes")
    .select("id,keep_company_id,effective_at,status,stripe_schedule_id").eq("workspace_id", workspaceId).in("status", ["scheduled", "running"]).maybeSingle();
  if (error) throw error;
  return data as { id: string; keep_company_id: string | null; effective_at: string; status: string; stripe_schedule_id: string | null } | null;
}
// Takes the subscription out of its Stripe schedule (what was scheduled stops; the subscription itself is untouched).
async function releaseSchedule(scheduleId: string | null | undefined): Promise<void> {
  if (!scheduleId) return;
  try { await stripe!.subscriptionSchedules.release(scheduleId); }
  catch (error) { console.error("Stripe schedule release failed (it may already be released)", error); }
}

async function priceIdForPlan(plan: Plan): Promise<string | null> {
  const found = await stripe!.prices.list({ lookup_keys: [PRICE_LOOKUP_KEYS[plan]], active: true, limit: 1 });
  return found.data[0]?.id || null;
}

function stripeObjectId(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value && typeof (value as { id: unknown }).id === "string") {
    return (value as { id: string }).id;
  }
  return null;
}

function safeCardSummary(value: unknown, customerId: string) {
  if (!value || typeof value !== "object") return null;
  const method = value as Record<string, unknown>;
  if (stripeObjectId(method.customer) !== customerId) return null;
  if (method.type !== "card" && method.object !== "card") return null;
  const card = (method.object === "card" ? method : method.card) as Record<string, unknown> | null;
  if (!card) return null;
  const last4 = typeof card.last4 === "string" ? card.last4 : "";
  const month = Number(card.exp_month);
  const year = Number(card.exp_year);
  if (!/^\d{4}$/.test(last4) || !Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000) return null;
  const rawBrand = card.display_brand || card.brand;
  const brand = typeof rawBrand === "string" && /^[a-z0-9 _-]{1,24}$/i.test(rawBrand) ? rawBrand : "Card";
  return { brand, last4, exp_month: month, exp_year: year };
}

function invoiceSubscriptionId(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const invoice = value as Record<string, unknown>;
  const parent = invoice.parent && typeof invoice.parent === "object" ? invoice.parent as Record<string, unknown> : {};
  const details = parent.subscription_details && typeof parent.subscription_details === "object"
    ? parent.subscription_details as Record<string, unknown> : {};
  return stripeObjectId(details.subscription) || stripeObjectId(invoice.subscription);
}

function safeStripeInvoiceUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    const stripeHost = url.hostname === "stripe.com" || url.hostname.endsWith(".stripe.com");
    return url.protocol === "https:" && stripeHost ? url.href : null;
  } catch { return null; }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return response(req, 204, {});
  if (req.method !== "POST") return fail(req, 405, "Use POST for this endpoint.");
  const origin = req.headers.get("origin") || "";
  if (origin && !APP_ORIGINS.has(origin)) return fail(req, 403, "This application origin is not allowed.");
  if (!admin || !stripe) return fail(req, 503, "Billing is not configured yet.");

  let action = "checkout";
  let startingAfter = "";
  let requestedWorkspaceId = "";
  // The language of Stripe's page for updating the card: the person's interface language (Stripe's own choice otherwise).
  let portalLocale: "en" | "pt-BR" | "es" | "auto" = "auto";
  let requestedPlan: Plan = "business";
  let keepCompanyId = "";
  let confirmed = false;
  // Why a workspace is scheduled for deletion: deleted on its own ('workspace') or with the whole account ('account', only from delete-account).
  let deletionReason: "workspace" | "account" = "workspace";
  try {
    const body = await req.json();
    if (body && typeof body.action === "string") action = body.action;
    if (body && typeof body.starting_after === "string") startingAfter = body.starting_after;
    if (body && typeof body.workspaceId === "string") requestedWorkspaceId = body.workspaceId.trim();
    if (body && (body.locale === "en" || body.locale === "pt-BR" || body.locale === "es")) portalLocale = body.locale;
    if (body && (body.plan === "business" || body.plan === "agency")) requestedPlan = body.plan;
    if (body && typeof body.keepCompanyId === "string") keepCompanyId = body.keepCompanyId.trim();
    if (body && body.confirmed === true) confirmed = true;
    if (body && body.reason === "account") deletionReason = "account";
  } catch {
    return fail(req, 400, "The request body must be valid JSON.");
  }
  if (action !== "checkout" && action !== "cancelSubscription" && action !== "resumeSubscription" && action !== "createPaymentMethodUpdateSession" && action !== "getPaymentMethodSummary" && action !== "syncPaymentMethodFromCustomer" && action !== "listPaymentHistory" && action !== "changePlan" && action !== "scheduleDowngrade" && action !== "cancelDowngrade" && action !== "resolveCompanyLimit" && action !== "payExtraCharge" && action !== "scheduleWorkspaceDeletion" && action !== "restoreWorkspace") return fail(req, 400, "This billing action is not supported.");

  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!bearer) return fail(req, 401, "Sign in to manage your subscription.");
  const { data: auth, error: authError } = await admin.auth.getUser(bearer);
  if (authError || !auth.user) return fail(req, 401, "Your session expired. Sign in again.");

  // A person can own several workspaces, so the app says which one. An older app version sends none: that works only when the person owns exactly one.
  if (requestedWorkspaceId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedWorkspaceId)) return fail(req, 400, "Choose a valid workspace.");
  let ownedQuery = admin.from("workspaces").select("id,name").eq("owner_id", auth.user.id);
  if (requestedWorkspaceId) ownedQuery = ownedQuery.eq("id", requestedWorkspaceId);
  const { data: ownedWorkspaces, error: workspaceError } = await ownedQuery.order("created_at").order("id").limit(2);
  if (workspaceError) return fail(req, 403, "Your workspace could not be verified.");
  if (!requestedWorkspaceId && (ownedWorkspaces?.length || 0) > 1) return fail(req, 400, "Choose a workspace.");
  const workspace = ownedWorkspaces?.[0];
  if (!workspace) return fail(req, 403, "Your workspace could not be verified.");

  const { data: existing, error: subscriptionError } = await admin
    .from("workspace_subscriptions").select("status,current_period_end,cancel_at_period_end,stripe_customer_id,stripe_subscription_id,plan")
    .eq("workspace_id", workspace.id).maybeSingle();
  if (subscriptionError) return fail(req, 503, "Your subscription status could not be checked.");
  const periodEnd = existing?.current_period_end ? Date.parse(existing.current_period_end) : 0;

  // A workspace scheduled for deletion (plano-exclusao-agendada.md) is frozen: only restoring it and reading its payment history still work. Nothing else may change its plan, card or charges.
  const { data: schedule, error: scheduleError } = await admin.from("workspace_deletion_schedules")
    .select("delete_after,reason,restore_renewal,requested_at").eq("workspace_id", workspace.id).maybeSingle();
  if (scheduleError) return fail(req, 503, "Your subscription status could not be checked.");
  if (schedule && action !== "restoreWorkspace" && action !== "listPaymentHistory" && action !== "getPaymentMethodSummary") {
    return fail(req, 409, "This workspace is scheduled for deletion.");
  }

  // Scheduled deletion (plano-exclusao-agendada.md, E2): the workspace is frozen for 30 days and then deleted by the daily job (billing-reconcile).
  // Before anything changes, extra AI usage still owed is charged (as for an immediate deletion). The subscription stops renewing but keeps the
  // paid period, so a restore inside that period loses nothing. Pending team invitations are revoked. The owner and the members get an e-mail.
  if (action === "scheduleWorkspaceDeletion") {
    if (!confirmed) return fail(req, 400, "Confirm the deletion first.");
    // With the account (stage 3): only while delete-account is scheduling this person's account, whose row it wrote first; the date is that row's.
    let accountDeleteAfter = "";
    if (deletionReason === "account") {
      const { data: accountSchedule, error: accountError } = await admin.from("account_deletion_schedules").select("delete_after").eq("user_id", auth.user.id).maybeSingle();
      if (accountError || !accountSchedule) return fail(req, 409, "The account deletion could not be confirmed. Nothing was deleted; try again.");
      accountDeleteAfter = accountSchedule.delete_after;
    }
    try {
      const { data: owes, error: owesError } = await admin.rpc("ai_extra_needs_settling", { p_workspace_id: workspace.id });
      if (owesError) return fail(req, 503, "The extra AI usage could not be checked, so nothing was deleted. Try again.");
      if (owes === true) {
        const settled = await fetch(`${projectUrl.replace(/\/$/, "")}/functions/v1/ai-extra-billing`, {
          method: "POST",
          headers: { Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ final: true, workspaceId: workspace.id }),
          signal: AbortSignal.timeout(30000),
        });
        const result = await settled.json().catch(() => ({}));
        if (!settled.ok || Number(result.unresolved) !== 0) return response(req, 409, { error: "We could not charge the extra AI usage that is still owed, so nothing was deleted. Update your card, pay it from My Plan and try again.", code: "extra_unpaid" });
      }
    } catch (error) {
      console.error("Extra AI usage settlement before scheduling deletion failed", error instanceof Error ? error.message : "unknown error");
      return response(req, 409, { error: "We could not charge the extra AI usage that is still owed, so nothing was deleted. Update your card, pay it from My Plan and try again.", code: "extra_unpaid" });
    }

    let restoreRenewal = false;
    const renewing = existing?.stripe_subscription_id && existing.status === "active" && periodEnd > Date.now() && !existing.cancel_at_period_end;
    if (renewing) {
      try {
        const current = await stripe.subscriptions.retrieve(existing!.stripe_subscription_id!);
        if (current.metadata?.workspace_id !== workspace.id || (existing!.stripe_customer_id && stripeObjectId(current.customer) !== existing!.stripe_customer_id)) {
          return fail(req, 403, "The Stripe subscription could not be verified for this workspace.");
        }
        if (current.status === "active" && !current.cancel_at_period_end) {
          const pendingChange = await pendingDowngrade(workspace.id);
          if (pendingChange) {
            await releaseSchedule(pendingChange.stripe_schedule_id);
            await admin.from("workspace_plan_changes").update({ status: "cancelled", finished_at: new Date().toISOString() }).eq("id", pendingChange.id);
          }
          await stripe.subscriptions.update(existing!.stripe_subscription_id!, { cancel_at_period_end: true });
          await admin.from("workspace_subscriptions").update({ cancel_at_period_end: true }).eq("workspace_id", workspace.id);
          restoreRenewal = true;
        }
      } catch (error) {
        console.error("Stripe period-end cancellation before scheduling deletion failed", error);
        return fail(req, 502, "Stripe could not stop the renewal of the subscription, so nothing was deleted. Try again.");
      }
    }

    const deleteAfter = accountDeleteAfter || new Date(Date.now() + 30 * 86_400_000).toISOString();
    const { error: insertError } = await admin.from("workspace_deletion_schedules").insert({
      workspace_id: workspace.id, owner_id: auth.user.id, reason: deletionReason, delete_after: deleteAfter, restore_renewal: restoreRenewal,
    });
    if (insertError) {
      if (restoreRenewal) {
        try {
          await stripe.subscriptions.update(existing!.stripe_subscription_id!, { cancel_at_period_end: false });
          await admin.from("workspace_subscriptions").update({ cancel_at_period_end: false }).eq("workspace_id", workspace.id);
        } catch (error) { console.error("Stripe renewal could not be turned back on after a failed schedule", error); }
      }
      return fail(req, 503, "The deletion could not be scheduled. Nothing was deleted; try again.");
    }
    await admin.from("workspace_invitations").update({ status: "revoked" }).eq("workspace_id", workspace.id).eq("status", "pending");

    const env = { resendKey: RESEND_API_KEY, emailFrom: EMAIL_FROM_ADDRESS, appUrl };
    // With the account, the owner gets ONE e-mail about the account (delete-account), not one per workspace. Members are told either way (E1).
    if (deletionReason === "workspace") await sendDeletionEmail(admin, "scheduled_owner", auth.user.id, workspace.name, deleteAfter, `workspace-deletion/${workspace.id}/${deleteAfter}/owner`, env);
    const { data: members } = await admin.from("workspace_members").select("user_id").eq("workspace_id", workspace.id);
    for (const member of members || []) {
      await sendDeletionEmail(admin, "scheduled_member", member.user_id, workspace.name, deleteAfter, `workspace-deletion/${workspace.id}/${deleteAfter}/${member.user_id}`, env);
    }
    return response(req, 200, { scheduled: true, deletion_at: deleteAfter });
  }

  // Restore inside the 30 days: needs a free place among the 5 owned workspaces (the database checks it with the same lock as a new workspace).
  // The subscription renews again only if it was renewing before the deletion and its period is still running. Cancelled interviews stay cancelled.
  if (action === "restoreWorkspace") {
    if (!schedule || schedule.reason !== deletionReason) return fail(req, 404, "This workspace is not scheduled for deletion.");
    if (deletionReason === "account") {
      // Only to undo a half-done account schedule (delete-account, while its row still exists). A scheduled account is restored by account-restore.
      const { data: accountSchedule } = await admin.from("account_deletion_schedules").select("user_id").eq("user_id", auth.user.id).maybeSingle();
      if (!accountSchedule) return fail(req, 404, "This workspace is not scheduled for deletion.");
      const { error: undoError } = await admin.from("workspace_deletion_schedules").delete().eq("workspace_id", workspace.id).eq("reason", "account");
      if (undoError) return fail(req, 503, "The workspace could not be restored. Try again.");
    } else {
      const { data: outcome, error: restoreError } = await admin.rpc("workspace_deletion_restore", { p_workspace_id: workspace.id, p_owner_id: auth.user.id });
      if (restoreError) return fail(req, 503, "The workspace could not be restored. Try again.");
      if (outcome === "limit") return fail(req, 409, "You already have 5 workspaces. Delete one to restore this one.");
      if (outcome !== "restored") return fail(req, 404, "This workspace is not scheduled for deletion.");
    }
    // What the owner must be told (the restore itself never changes a plan): a paid plan that was renewing but ended during the 30 days
    // (the workspace is on Free now, so the team cannot work in it until the owner subscribes again), and a scheduled change to Business
    // that the freeze cancelled (the renewal stays on the current plan until the owner schedules it again).
    const planEnded = Boolean(schedule.restore_renewal) && !(existing?.status === "active" && periodEnd > Date.now());
    let planChangeCancelled = false;
    // The freeze cancels the change a few seconds BEFORE it writes the schedule (Stripe is called in between), hence the 10-minute margin.
    if (!planEnded && schedule.requested_at) {
      const since = new Date(Date.parse(schedule.requested_at) - 10 * 60_000).toISOString();
      const { data: cancelledChanges } = await admin.from("workspace_plan_changes").select("id").eq("workspace_id", workspace.id)
        .eq("status", "cancelled").gte("finished_at", since).limit(1);
      planChangeCancelled = Boolean(cancelledChanges?.length);
    }
    let renewal = "unchanged";
    if (schedule.restore_renewal && existing?.stripe_subscription_id && existing.status === "active" && periodEnd > Date.now()) {
      try {
        const updated = await stripe.subscriptions.update(existing.stripe_subscription_id, { cancel_at_period_end: false });
        await admin.from("workspace_subscriptions").update({ cancel_at_period_end: Boolean(updated.cancel_at_period_end) }).eq("workspace_id", workspace.id);
        renewal = "resumed";
      } catch (error) {
        console.error("Stripe renewal could not be turned back on after a restore", error);
        return response(req, 200, { restored: true, renewal: "failed", planEnded, planChangeCancelled, warning: "The workspace was restored, but its subscription renewal could not be turned back on. Turn it on in My Plan." });
      }
    }
    return response(req, 200, { restored: true, renewal, planEnded, planChangeCancelled });
  }

  if (action === "listPaymentHistory") {
    if (!existing?.stripe_customer_id) return fail(req, 409, "No subscription payment history was found for this workspace.");
    if (startingAfter && !/^in_[A-Za-z0-9]{1,64}$/.test(startingAfter)) return fail(req, 400, "The invoice history cursor is invalid.");
    try {
      const page = await stripe.invoices.list({
        customer: existing.stripe_customer_id,
        limit: 10,
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      });
      const subscriptionIds = [...new Set(page.data.map(item => invoiceSubscriptionId(item)).filter((id): id is string => Boolean(id)))];
      const verificationResults = await Promise.all(subscriptionIds.map(async id => {
        try {
          const subscription = await stripe.subscriptions.retrieve(id);
          return stripeObjectId(subscription.customer) === existing.stripe_customer_id
            && subscription.metadata?.workspace_id === workspace.id ? id : null;
        } catch {
          return null;
        }
      }));
      const verifiedSubscriptionIds = new Set(verificationResults.filter((id): id is string => Boolean(id)));
      const invoices = page.data.flatMap(item => {
        const invoice = item as unknown as Record<string, unknown>;
        const subscriptionId = invoiceSubscriptionId(invoice);
        if (stripeObjectId(invoice.customer) !== existing.stripe_customer_id || !subscriptionId || !verifiedSubscriptionIds.has(subscriptionId)) return [];
        const validStatuses = new Set(["draft", "open", "paid", "uncollectible", "void"]);
        const rawStatus = typeof invoice.status === "string" ? invoice.status : "draft";
        if (rawStatus === "draft") return [];
        const status = validStatuses.has(rawStatus) ? rawStatus : "draft";
        const transitions = invoice.status_transitions && typeof invoice.status_transitions === "object"
          ? invoice.status_transitions as Record<string, unknown> : {};
        const amount = status === "paid" ? invoice.amount_paid : invoice.total ?? invoice.amount_due;
        const amountMinor = Number(amount);
        const createdAt = Number(invoice.created);
        const paidAt = Number(transitions.paid_at);
        const currency = typeof invoice.currency === "string" && /^[a-z]{3}$/i.test(invoice.currency) ? invoice.currency.toLowerCase() : "usd";
        return [{
          id: typeof invoice.id === "string" ? invoice.id : "",
          number: typeof invoice.number === "string" ? invoice.number : null,
          billing_reason: typeof invoice.billing_reason === "string" ? invoice.billing_reason : "manual",
          status,
          currency,
          amount_minor: Number.isSafeInteger(amountMinor) ? amountMinor : 0,
          created_at: Number.isFinite(createdAt) ? createdAt : 0,
          paid_at: Number.isFinite(paidAt) && paidAt > 0 ? paidAt : null,
          hosted_invoice_url: safeStripeInvoiceUrl(invoice.hosted_invoice_url),
          invoice_pdf: safeStripeInvoiceUrl(invoice.invoice_pdf),
        }];
      });
      const lastInvoiceId = page.data.length ? page.data[page.data.length - 1].id : null;
      return response(req, 200, {
        invoices,
        has_more: Boolean(page.has_more),
        next_after: page.has_more ? lastInvoiceId : null,
      });
    } catch (error) {
      console.error("Stripe invoice history retrieval failed", error);
      return fail(req, 502, "Payment history could not be loaded. Please try again.");
    }
  }

  if (action === "cancelSubscription") {
    if (!existing?.stripe_subscription_id) return fail(req, 409, "No active subscription was found for this workspace.");
    if (existing.cancel_at_period_end) {
      return response(req, 200, {
        status: existing.status,
        current_period_end: existing.current_period_end,
        cancel_at_period_end: true,
      });
    }
    if (existing.status !== "active" || periodEnd <= Date.now()) {
      return fail(req, 409, "Only an active subscription can be scheduled for cancellation.");
    }

    try {
      const current = await stripe.subscriptions.retrieve(existing.stripe_subscription_id);
      if (current.status !== "active" || stripeObjectId(current.customer) !== existing.stripe_customer_id) {
        return fail(req, 409, "The Stripe subscription no longer matches this workspace's active plan.");
      }
      if (current.metadata?.workspace_id !== workspace.id) {
        return fail(req, 403, "The Stripe subscription could not be verified for this workspace.");
      }
      const pendingChange = await pendingDowngrade(workspace.id);
      if (pendingChange) {
        await releaseSchedule(pendingChange.stripe_schedule_id);
        await admin.from("workspace_plan_changes").update({ status: "cancelled", finished_at: new Date().toISOString() }).eq("id", pendingChange.id);
      }
      const updated = await stripe.subscriptions.update(existing.stripe_subscription_id, { cancel_at_period_end: true });
      return response(req, 200, {
        status: updated.status,
        current_period_end: existing.current_period_end,
        cancel_at_period_end: Boolean(updated.cancel_at_period_end),
      });
    } catch (error) {
      console.error("Stripe period-end cancellation request failed", error);
      return fail(req, 502, "Stripe could not schedule the subscription cancellation. Please try again.");
    }
  }

  if (action === "resumeSubscription") {
    if (!existing?.stripe_subscription_id || !existing.cancel_at_period_end) {
      return fail(req, 409, "No scheduled cancellation was found for this workspace.");
    }
    if (existing.status !== "active" || periodEnd <= Date.now()) {
      return fail(req, 409, "Only an active subscription can have its cancellation removed.");
    }

    try {
      const current = await stripe.subscriptions.retrieve(existing.stripe_subscription_id);
      if (current.status !== "active" || stripeObjectId(current.customer) !== existing.stripe_customer_id) {
        return fail(req, 409, "The Stripe subscription no longer matches this workspace's active plan.");
      }
      if (current.metadata?.workspace_id !== workspace.id) {
        return fail(req, 403, "The Stripe subscription could not be verified for this workspace.");
      }
      const updated = current.cancel_at_period_end
        ? await stripe.subscriptions.update(existing.stripe_subscription_id, { cancel_at_period_end: false })
        : current;
      const { error: syncError } = await admin.from("workspace_subscriptions")
        .update({ status: updated.status, current_period_end: existing.current_period_end, cancel_at_period_end: false })
        .eq("workspace_id", workspace.id);
      if (syncError) {
        console.error("Subscription renewal was restored in Stripe but could not be synced to Pathway", syncError);
        return fail(req, 503, "Stripe restored your renewal, but Nellio is still syncing. Refresh the page in a moment.");
      }
      return response(req, 200, {
        status: updated.status,
        current_period_end: existing.current_period_end,
        cancel_at_period_end: Boolean(updated.cancel_at_period_end),
      });
    } catch (error) {
      console.error("Stripe renewal restoration request failed", error);
      return fail(req, 502, "Stripe could not remove the scheduled cancellation. Please try again.");
    }
  }

  if (action === "syncPaymentMethodFromCustomer") {
    if (!existing?.stripe_customer_id || !existing.stripe_subscription_id) return fail(req, 409, "An active Stripe subscription was not found for this workspace.");
    if (existing.status !== "active" || periodEnd <= Date.now()) return fail(req, 409, "An active subscription is required to update its payment method.");
    try {
      const current = await stripe.subscriptions.retrieve(existing.stripe_subscription_id, { expand: ["default_payment_method"] });
      if (current.status !== "active" || stripeObjectId(current.customer) !== existing.stripe_customer_id) return fail(req, 409, "The Stripe subscription no longer matches this workspace's active plan.");
      if (current.metadata?.workspace_id !== workspace.id) return fail(req, 403, "The Stripe subscription could not be verified for this workspace.");
      const customer = await stripe.customers.retrieve(existing.stripe_customer_id, { expand: ["invoice_settings.default_payment_method"] });
      if ("deleted" in customer && customer.deleted) return fail(req, 409, "The Stripe customer for this workspace is no longer available.");
      const customerMethod = customer.invoice_settings?.default_payment_method;
      const customerMethodId = stripeObjectId(customerMethod);
      const customerSourceId = stripeObjectId(customer.default_source);
      if (customerMethodId) {
        const method = typeof customerMethod === "string" ? await stripe.paymentMethods.retrieve(customerMethodId) : customerMethod;
        if (stripeObjectId(method.customer) !== existing.stripe_customer_id) return fail(req, 403, "The selected payment method could not be verified for this workspace.");
        if (method.type !== "card") return fail(req, 409, "The selected payment method is not a card and cannot be shown in My Plan.");
        if (stripeObjectId(current.default_payment_method) !== customerMethodId) {
          await stripe.subscriptions.update(existing.stripe_subscription_id, { default_payment_method: customerMethodId });
        }
      } else if (customerSourceId && stripeObjectId(current.default_source) !== customerSourceId) {
        const source = await stripe.customers.retrieveSource(existing.stripe_customer_id, customerSourceId);
        if (stripeObjectId(source.customer) !== existing.stripe_customer_id || source.object !== "card") return fail(req, 409, "Stripe did not return a supported default card for this workspace.");
        await stripe.subscriptions.update(existing.stripe_subscription_id, { default_source: customerSourceId });
      } else if (!customerMethodId) {
        return fail(req, 409, "Stripe did not return a new default card to apply to this subscription.");
      }
      return response(req, 200, { payment_method: await (async () => {
        const updated = await stripe.subscriptions.retrieve(existing.stripe_subscription_id, { expand: ["default_payment_method"] });
        let summary = safeCardSummary(updated.default_payment_method, existing.stripe_customer_id);
        if (!summary && updated.default_payment_method) {
          const methodId = stripeObjectId(updated.default_payment_method);
          if (methodId) summary = safeCardSummary(await stripe.paymentMethods.retrieve(methodId), existing.stripe_customer_id);
        }
        if (!summary && updated.default_source) {
          const sourceId = stripeObjectId(updated.default_source);
          if (sourceId) summary = safeCardSummary(await stripe.customers.retrieveSource(existing.stripe_customer_id, sourceId), existing.stripe_customer_id);
        }
        return summary;
      })() });
    } catch (error) {
      console.error("Stripe customer-to-subscription payment method sync failed", error);
      return fail(req, 502, "Stripe could not sync the updated card to this subscription. Please try again.");
    }
  }

  if (action === "getPaymentMethodSummary") {
    if (!existing?.stripe_customer_id || !existing.stripe_subscription_id) return fail(req, 409, "An active Stripe subscription was not found for this workspace.");
    if (existing.status !== "active" || periodEnd <= Date.now()) return fail(req, 409, "An active subscription is required to view its payment method.");
    try {
      const current = await stripe.subscriptions.retrieve(existing.stripe_subscription_id, { expand: ["default_payment_method"] });
      if (current.status !== "active" || stripeObjectId(current.customer) !== existing.stripe_customer_id) {
        return fail(req, 409, "The Stripe subscription no longer matches this workspace's active plan.");
      }
      if (current.metadata?.workspace_id !== workspace.id) return fail(req, 403, "The Stripe subscription could not be verified for this workspace.");

      let summary = safeCardSummary(current.default_payment_method, existing.stripe_customer_id);
      if (!summary && current.default_payment_method) {
        const methodId = stripeObjectId(current.default_payment_method);
        if (methodId) summary = safeCardSummary(await stripe.paymentMethods.retrieve(methodId), existing.stripe_customer_id);
      }
      if (!summary && current.default_source) {
        const sourceId = stripeObjectId(current.default_source);
        if (sourceId) summary = safeCardSummary(await stripe.customers.retrieveSource(existing.stripe_customer_id, sourceId), existing.stripe_customer_id);
      }
      if (!summary && !current.default_payment_method && !current.default_source) {
        const customer = await stripe.customers.retrieve(existing.stripe_customer_id, { expand: ["invoice_settings.default_payment_method"] });
        if (!("deleted" in customer && customer.deleted)) {
          const customerDefault = customer.invoice_settings?.default_payment_method;
          summary = safeCardSummary(customerDefault, existing.stripe_customer_id);
          if (!summary && customerDefault) {
            const methodId = stripeObjectId(customerDefault);
            if (methodId) summary = safeCardSummary(await stripe.paymentMethods.retrieve(methodId), existing.stripe_customer_id);
          }
          if (!summary && customer.default_source) {
            const sourceId = stripeObjectId(customer.default_source);
            if (sourceId) summary = safeCardSummary(await stripe.customers.retrieveSource(existing.stripe_customer_id, sourceId), existing.stripe_customer_id);
          }
        }
      }
      return response(req, 200, { payment_method: summary });
    } catch (error) {
      console.error("Stripe default payment method summary retrieval failed", error);
      return fail(req, 502, "The current payment method could not be loaded. Please try again.");
    }
  }

  if (action === "createPaymentMethodUpdateSession") {
    if (!existing?.stripe_customer_id || !existing.stripe_subscription_id) {
      return fail(req, 409, "An active Stripe subscription was not found for this workspace.");
    }
    if (existing.status !== "active" || periodEnd <= Date.now()) {
      return fail(req, 409, "An active subscription is required to update its payment method.");
    }

    try {
      const current = await stripe.subscriptions.retrieve(existing.stripe_subscription_id);
      if (current.status !== "active" || stripeObjectId(current.customer) !== existing.stripe_customer_id) {
        return fail(req, 409, "The Stripe subscription no longer matches this workspace's active plan.");
      }
      if (current.metadata?.workspace_id !== workspace.id) {
        return fail(req, 403, "The Stripe subscription could not be verified for this workspace.");
      }
      const returnUrl = new URL("index.html", appUrl);
      returnUrl.hash = "my-plan";
      const completedReturnUrl = new URL(returnUrl.href);
      completedReturnUrl.searchParams.set("billing", "payment-method-updated");
      const portalSession = await stripe.billingPortal.sessions.create({
        customer: existing.stripe_customer_id,
        return_url: returnUrl.href,
        locale: portalLocale,
        flow_data: {
          type: "payment_method_update",
          after_completion: {
            type: "redirect",
            redirect: { return_url: completedReturnUrl.href },
          },
        },
      });
      return response(req, 200, { url: portalSession.url });
    } catch (error) {
      console.error("Stripe payment method portal session creation failed", error);
      return fail(req, 502, "Stripe could not open the secure payment method page. Please try again.");
    }
  }

  // Business to Agency: the plan changes now and Stripe charges the difference for the rest of the period right away. If the card is refused
  // nothing changes. (Moving to a smaller plan is a scheduled change with its own warning, not done here.)
  if (action === "changePlan") {
    if (!existing?.stripe_subscription_id) return fail(req, 409, "No active subscription was found for this workspace.");
    if (existing.status !== "active" || periodEnd <= Date.now()) return fail(req, 409, "Only an active subscription can change plan.");
    if (existing.cancel_at_period_end) return fail(req, 409, "Remove the scheduled cancellation before changing plan.");
    if (requestedPlan !== "agency") return fail(req, 409, "Moving to a smaller plan is scheduled from My Plan.");
    if (existing.plan === "agency") return fail(req, 409, "Your workspace is already on the Agency plan.");
    try {
      const current = await stripe.subscriptions.retrieve(existing.stripe_subscription_id);
      if (current.status !== "active" || stripeObjectId(current.customer) !== existing.stripe_customer_id) {
        return fail(req, 409, "The Stripe subscription no longer matches this workspace's active plan.");
      }
      if (current.metadata?.workspace_id !== workspace.id) {
        return fail(req, 403, "The Stripe subscription could not be verified for this workspace.");
      }
      const item = current.items.data[0];
      if (!item || current.items.data.length !== 1) return fail(req, 409, "The Stripe subscription has an unexpected shape.");
      const priceId = await priceIdForPlan("agency");
      if (!priceId) return fail(req, 503, "Checkout is not configured yet.");
      const updated = await stripe.subscriptions.update(existing.stripe_subscription_id, {
        items: [{ id: item.id, price: priceId }],
        proration_behavior: "always_invoice",
        payment_behavior: "error_if_incomplete",
        metadata: { ...current.metadata, plan: "agency" },
      });
      const { error: syncError } = await admin.from("workspace_subscriptions").update({ plan: "agency" }).eq("workspace_id", workspace.id);
      if (syncError) {
        console.error("The plan was changed in Stripe but could not be synced to Pathway", syncError);
        return fail(req, 503, "Stripe moved your plan, but Nellio is still syncing. Refresh the page in a moment.");
      }
      return response(req, 200, { plan: "agency", status: updated.status });
    } catch (error) {
      console.error("Stripe plan change failed", error);
      return fail(req, 502, "Stripe could not change the plan. Please check the card and try again.");
    }
  }

  // Agency to Business is scheduled for the end of the period already paid: Stripe changes the price at the renewal (a subscription schedule) and,
  // once the workspace is on Business, the daily run deletes every company but the one chosen. Nothing is deleted now.
  if (action === "scheduleDowngrade") {
    if (!existing?.stripe_subscription_id) return fail(req, 409, "No active subscription was found for this workspace.");
    if (existing.status !== "active" || periodEnd <= Date.now()) return fail(req, 409, "Only an active subscription can change plan.");
    if (existing.plan !== "agency") return fail(req, 409, "Only an Agency workspace can move to Business.");
    if (existing.cancel_at_period_end) return fail(req, 409, "Remove the scheduled cancellation before changing plan.");
    if (!confirmed) return fail(req, 400, "Confirm the change before it is scheduled.");
    const { data: companies, error: companiesError } = await admin.from("workspace_companies").select("id").eq("workspace_id", workspace.id);
    if (companiesError) return fail(req, 503, "The companies of this workspace could not be checked.");
    const ids = (companies || []).map((company) => company.id as string);
    let keep: string | null = null;
    if (ids.length === 1) keep = ids[0];
    else if (ids.length > 1) {
      if (!ids.includes(keepCompanyId)) return fail(req, 400, "Choose the company to keep.");
      keep = keepCompanyId;
    }
    try {
      const pending = await pendingDowngrade(workspace.id);
      if (pending) {
        // Already scheduled: only the company to keep can change.
        const { error: changeError } = await admin.from("workspace_plan_changes").update({ keep_company_id: keep, last_error: null }).eq("id", pending.id);
        if (changeError) return fail(req, 503, "The scheduled change could not be updated.");
        return response(req, 200, { effective_at: pending.effective_at, keep_company_id: keep });
      }
      const current = await stripe.subscriptions.retrieve(existing.stripe_subscription_id);
      if (current.status !== "active" || stripeObjectId(current.customer) !== existing.stripe_customer_id) {
        return fail(req, 409, "The Stripe subscription no longer matches this workspace's active plan.");
      }
      if (current.metadata?.workspace_id !== workspace.id) return fail(req, 403, "The Stripe subscription could not be verified for this workspace.");
      const businessPriceId = await priceIdForPlan("business");
      if (!businessPriceId) return fail(req, 503, "Checkout is not configured yet.");
      const schedule = await stripe.subscriptionSchedules.create({ from_subscription: existing.stripe_subscription_id });
      try {
        const phase = schedule.phases[0];
        const defaultPaymentMethod = stripeObjectId(phase.default_payment_method);
        await stripe.subscriptionSchedules.update(schedule.id, {
          end_behavior: "release",
          phases: [
            {
              items: phase.items.map((item) => ({ price: stripeObjectId(item.price) as string, quantity: item.quantity ?? 1 })),
              start_date: phase.start_date,
              end_date: phase.end_date,
              ...(defaultPaymentMethod ? { default_payment_method: defaultPaymentMethod } : {}),
              metadata: { workspace_id: workspace.id, plan: "agency" },
            },
            {
              items: [{ price: businessPriceId, quantity: 1 }],
              duration: { interval: "month", interval_count: 1 },
              ...(defaultPaymentMethod ? { default_payment_method: defaultPaymentMethod } : {}),
              metadata: { workspace_id: workspace.id, plan: "business" },
            },
          ],
        });
      } catch (scheduleError) {
        await releaseSchedule(schedule.id);
        throw scheduleError;
      }
      const effectiveAt = existing.current_period_end as string;
      const { data: created, error: insertError } = await admin.from("workspace_plan_changes").insert({
        workspace_id: workspace.id, target_plan: "business", keep_company_id: keep, effective_at: effectiveAt, stripe_schedule_id: schedule.id, created_by: auth.user.id,
      }).select("id,workspace_id,keep_company_id,effective_at").single();
      if (insertError) {
        await releaseSchedule(schedule.id);
        console.error("The scheduled downgrade could not be recorded", insertError);
        return fail(req, 503, "The change could not be scheduled. Nothing was changed.");
      }
      // The confirmation e-mail is best effort: whatever happens to it, the change is already scheduled.
      try {
        if (created && await sendDowngradeNotice(admin, created, "confirmation", { resendKey: RESEND_API_KEY, emailFrom: EMAIL_FROM_ADDRESS, appUrl })) {
          await admin.from("workspace_plan_changes").update({ confirmation_sent_at: new Date().toISOString() }).eq("id", created.id);
        }
      } catch (noticeError) { console.error("Confirmation notice could not be recorded", noticeError instanceof Error ? noticeError.name : "unknown error"); }
      return response(req, 200, { effective_at: effectiveAt, keep_company_id: keep });
    } catch (error) {
      console.error("Stripe downgrade scheduling failed", error);
      return fail(req, 502, "Stripe could not schedule the change to Business. Nothing was changed.");
    }
  }

  if (action === "cancelDowngrade") {
    const pending = await pendingDowngrade(workspace.id);
    if (!pending) return fail(req, 409, "No scheduled change was found for this workspace.");
    if (pending.status === "running") return fail(req, 409, "The change is already being applied.");
    await releaseSchedule(pending.stripe_schedule_id);
    const { error: cancelError } = await admin.from("workspace_plan_changes").update({ status: "cancelled", finished_at: new Date().toISOString() }).eq("id", pending.id);
    if (cancelError) return fail(req, 503, "The scheduled change could not be cancelled. Try again.");
    return response(req, 200, { cancelled: true });
  }

  // Pay as you go (AI credits, phase 6): the owner pays the extra charges that failed, with the card the subscription uses now (after updating it).
  // A charge that failed before an invoice existed is given back to the billing job (ai-extra-billing), which creates the invoice.
  if (action === "payExtraCharge") {
    const { data: failedCharges, error: failedError } = await admin.from("ai_extra_charges").select("id,stripe_invoice_id")
      .eq("workspace_id", workspace.id).eq("status", "failed").order("id").limit(5);
    if (failedError) return fail(req, 503, "The charges could not be loaded. Try again.");
    if (!failedCharges || !failedCharges.length) return fail(req, 409, "No failed extra charge was found for this workspace.");
    const { data: sub } = await admin.from("workspace_subscriptions").select("stripe_customer_id,stripe_subscription_id").eq("workspace_id", workspace.id).maybeSingle();
    let paymentMethod: string | null = null;
    try {
      if (sub?.stripe_subscription_id) paymentMethod = stripeObjectId((await stripe.subscriptions.retrieve(sub.stripe_subscription_id)).default_payment_method);
    } catch (error) { console.error("Extra charge: subscription not read", error); }
    let paid = 0, stillFailed = 0, retry = 0;
    for (const item of failedCharges) {
      try {
        if (!item.stripe_invoice_id) {
          await admin.rpc("ai_extra_set_status", { p_charge_id: item.id, p_invoice_id: null, p_status: "pending", p_stripe_invoice_id: null, p_failure: null });
          retry++;
          continue;
        }
        const invoice = await stripe.invoices.retrieve(item.stripe_invoice_id);
        if (invoice.status === "paid") { await admin.rpc("ai_extra_set_status", { p_charge_id: item.id, p_invoice_id: null, p_status: "paid", p_stripe_invoice_id: null, p_failure: null }); paid++; continue; }
        if (invoice.status !== "open") { stillFailed++; continue; }
        const result = await stripe.invoices.pay(item.stripe_invoice_id, paymentMethod ? { payment_method: paymentMethod } : {});
        if (result.status === "paid") { await admin.rpc("ai_extra_set_status", { p_charge_id: item.id, p_invoice_id: null, p_status: "paid", p_stripe_invoice_id: null, p_failure: null }); paid++; }
        else stillFailed++;
      } catch (error) {
        console.error("Extra charge payment failed", error instanceof Error ? error.message : "unknown error");
        await admin.rpc("ai_extra_set_status", { p_charge_id: item.id, p_invoice_id: null, p_status: "failed", p_stripe_invoice_id: null, p_failure: "The card was declined or the payment failed." });
        stillFailed++;
      }
    }
    return response(req, 200, { paid, failed: stillFailed, retry });
  }

  // A workspace that is on Business but still holds more than one company (for example it subscribed to Business again after a lapse) must
  // choose the company to keep. Only then are the others deleted. The screen calls this again until it says it is finished.
  if (action === "resolveCompanyLimit") {
    if (!confirmed) return fail(req, 400, "Confirm the deletion before it starts.");
    if (!existing || existing.status !== "active" || periodEnd <= Date.now() || existing.plan !== "business") return fail(req, 409, "Only a Business workspace holding more than one company needs to choose.");
    if (await pendingDowngrade(workspace.id)) return fail(req, 409, "A scheduled change is already waiting for this workspace.");
    try {
      const result = await deleteCompaniesExcept(admin, workspace.id, keepCompanyId, Date.now() + 40_000);
      return response(req, 200, result);
    } catch (error) {
      console.error("Company cleanup failed", error);
      return fail(req, 503, "The companies could not be deleted completely. Nothing else was touched; try again.");
    }
  }

  if (existing?.status === "active" && periodEnd > Date.now()) {
    return fail(req, 409, "Your workspace already has an active subscription.");
  }
  let checkoutPriceId: string | null = null;
  try { checkoutPriceId = await priceIdForPlan(requestedPlan); } catch (error) {
    console.error("Stripe price lookup failed", error);
    return fail(req, 502, "The subscription checkout could not be started.");
  }
  if (!checkoutPriceId) return fail(req, 503, "Checkout is not configured yet.");

  try {
    const customerId = await usableCustomerId(existing?.stripe_customer_id);
    const returnUrl = new URL("index.html", appUrl);
    returnUrl.searchParams.set("checkout", "complete");
    const session = await stripe.checkout.sessions.create({
      ui_mode: "form",
      mode: "subscription",
      billing_address_collection: "auto",
      phone_number_collection: { enabled: false },
      automatic_tax: { enabled: false },
      payment_method_collection: "always",
      submit_type: "auto",
      integration_identifier: "custom_embedded_web_0001",
      line_items: [{ price: checkoutPriceId, quantity: 1 }],
      return_url: returnUrl.href,
      customer: customerId || undefined,
      customer_email: customerId ? undefined : auth.user.email || undefined,
      client_reference_id: workspace.id,
      metadata: { workspace_id: workspace.id, plan: requestedPlan },
      subscription_data: { metadata: { workspace_id: workspace.id, plan: requestedPlan } },
    });
    if (!session.client_secret) return fail(req, 502, "Stripe did not return a Checkout form secret.");
    return response(req, 200, { client_secret: session.client_secret });
  } catch (error) {
    console.error("Stripe Checkout Session creation failed", error);
    return fail(req, 502, "The subscription checkout could not be started.");
  }
});
