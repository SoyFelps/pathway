import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Stripe from "npm:stripe@^22";
import { createClient } from "npm:@supabase/supabase-js@2";

// AI credits, Phase 6 (plano-creditos-ia.md, section 14): charges the "pay as you go" extra in Stripe.
// A database job wakes this function every 10 minutes, only when some period has extra usage that is not settled (ai_extra_billing_tick).
// JWT is OFF and the function takes no input: it charges only what the database says is due (ai_extra_claim), to the card of the workspace's own
// subscription, so calling it by hand does nothing a caller could abuse. Without STRIPE_SECRET_KEY it does nothing.
//
// Order of every charge (each step can be repeated safely, the Stripe idempotency keys are built from the charge id):
//   1. ai_extra_claim writes the charge row as "pending" BEFORE Stripe is called (its unique key stops a double charge);
//   2. a SEPARATE invoice is created (pending_invoice_items_behavior "exclude": it never swallows the subscription's own items) with one line;
//   3. the invoice is finalized and paid with the card of the subscription; the row becomes "paid", or "failed" when the card refuses.
// A charge that stays "pending" for more than 5 minutes (this function died in the middle) is picked up again and finished, never duplicated.

const STRIPE_API_VERSION = "2026-03-25.dahlia; custom_checkout_payment_form_preview=v1";

function envJsonValue(name: string): string {
  try { return String(JSON.parse(Deno.env.get(name) || "{}").default || ""); }
  catch { return ""; }
}
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJsonValue("SUPABASE_SECRET_KEYS");
const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY") || "";
const admin = projectUrl && serviceKey ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const stripe = stripeSecret ? new Stripe(stripeSecret, { apiVersion: STRIPE_API_VERSION as never }) : null;

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

type Charge = { charge_id: number; charge_workspace: string; charge_period: string; charge_kind: string; charge_credits: number; charge_cents: number; charge_invoice?: string | null };

function objectId(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value && typeof (value as { id: unknown }).id === "string") return (value as { id: string }).id;
  return null;
}

async function setStatus(chargeId: number, status: "pending" | "paid" | "failed", invoiceId?: string | null, failure?: string | null) {
  const { error } = await admin!.rpc("ai_extra_set_status", {
    p_charge_id: chargeId, p_invoice_id: null, p_status: status, p_stripe_invoice_id: invoiceId ?? null, p_failure: failure ?? null,
  });
  if (error) console.error("ai-extra-billing: could not record the status", chargeId, status, error.message);
}

// The card of the workspace: the one the subscription is paid with (the same card as the plan).
async function cardOf(workspaceId: string): Promise<{ customer: string; paymentMethod: string | null } | null> {
  const { data, error } = await admin!.from("workspace_subscriptions").select("stripe_customer_id,stripe_subscription_id").eq("workspace_id", workspaceId).maybeSingle();
  if (error || !data?.stripe_customer_id) return null;
  let paymentMethod: string | null = null;
  if (data.stripe_subscription_id) {
    try {
      const subscription = await stripe!.subscriptions.retrieve(data.stripe_subscription_id);
      paymentMethod = objectId(subscription.default_payment_method);
    } catch (error) { console.error("ai-extra-billing: subscription not read", error instanceof Error ? error.message : "unknown error"); }
  }
  if (!paymentMethod) {
    try {
      const customer = await stripe!.customers.retrieve(data.stripe_customer_id);
      if (!("deleted" in customer && customer.deleted)) paymentMethod = objectId((customer as Stripe.Customer).invoice_settings?.default_payment_method);
    } catch { /* no card found */ }
  }
  return { customer: data.stripe_customer_id, paymentMethod };
}

const EXTRA_PRODUCT_ID = "nellio_ai_extra_usage";
let extraProductKnown: boolean | null = null;
async function extraProductExists(): Promise<boolean> {
  if (extraProductKnown !== null) return extraProductKnown;
  try { extraProductKnown = (await stripe!.products.retrieve(EXTRA_PRODUCT_ID)).active === true; }
  catch (error) {
    if ((error as { type?: string })?.type === "StripeInvalidRequestError") extraProductKnown = false; // not created in this Stripe area
    else return false; // an outage: this charge goes without a product, the next call asks again
  }
  return extraProductKnown;
}

// Charges one row. Returns "paid", "failed" or "kept" (left pending to try again later).
async function charge(item: Charge): Promise<"paid" | "failed" | "kept"> {
  const card = await cardOf(item.charge_workspace);
  if (!card) { await setStatus(item.charge_id, "failed", null, "No payment method was found for this workspace."); return "failed"; }
  const metadata = { purpose: "ai_extra", workspace_id: item.charge_workspace, charge_id: String(item.charge_id), period_start: item.charge_period, kind: item.charge_kind };
  let invoiceId = item.charge_invoice || null;
  try {
    if (!invoiceId) {
      const invoice = await stripe!.invoices.create({
        customer: card.customer, currency: "usd", collection_method: "charge_automatically", auto_advance: false,
        pending_invoice_items_behavior: "exclude", description: "Nellio AI extra usage", metadata,
      }, { idempotencyKey: `nellio-ai-extra-invoice-${item.charge_id}` });
      invoiceId = invoice.id as string;
      await setStatus(item.charge_id, "pending", invoiceId);
      const description = `Nellio AI extra usage: ${Number(item.charge_credits).toLocaleString("en-US")} credits`;
      // The line belongs to the fixed Stripe product "Nellio AI extra usage" (id nellio_ai_extra_usage, the same id in every Stripe area) when it exists there;
      // without it the line is still charged, only without a product.
      await stripe!.invoiceItems.create({
        customer: card.customer, invoice: invoiceId, description, metadata,
        ...(await extraProductExists()
          ? { price_data: { currency: "usd", product: EXTRA_PRODUCT_ID, unit_amount: item.charge_cents } }
          : { currency: "usd", amount: item.charge_cents }),
      }, { idempotencyKey: `nellio-ai-extra-item-${item.charge_id}` });
    }
    const current = await stripe!.invoices.retrieve(invoiceId);
    if (current.status === "paid") { await setStatus(item.charge_id, "paid", invoiceId); return "paid"; }
    if (current.status === "draft") await stripe!.invoices.finalizeInvoice(invoiceId, { auto_advance: false });
    if (current.status === "void" || current.status === "uncollectible") { await setStatus(item.charge_id, "failed", invoiceId, `The invoice is ${current.status}.`); return "failed"; }
    const paid = await stripe!.invoices.pay(invoiceId, card.paymentMethod ? { payment_method: card.paymentMethod } : {});
    if (paid.status === "paid") { await setStatus(item.charge_id, "paid", invoiceId); return "paid"; }
    await setStatus(item.charge_id, "failed", invoiceId, `The payment did not complete (${paid.status}).`);
    return "failed";
  } catch (error) {
    const type = (error as { type?: string })?.type || "";
    const message = error instanceof Error ? error.message : "unknown error";
    // a refused card (or any payment error): the invoice stays open in Stripe, the extra pauses until it is paid
    if (type === "StripeCardError" || type === "StripeInvalidRequestError") {
      await setStatus(item.charge_id, "failed", invoiceId, message.slice(0, 280));
      return "failed";
    }
    console.error("ai-extra-billing: charge left pending", item.charge_id, message);
    return "kept"; // network or Stripe outage: the row stays pending and is retried
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
  if (!admin || !stripe) return reply(503, { error: "not_configured" });
  // FINAL mode: the billing function asks for everything a workspace still owes before the workspace (or the account) is deleted. Only the billing function may ask,
  // with the service key; nobody else can force a charge. Every owed extra is claimed as a "final" charge, every charge still pending or failed is tried again, and the
  // answer says how many are still unresolved (the caller must not delete anything while that is more than zero).
  let finalWorkspaceId = "";
  if ((req.headers.get("authorization") || "") === `Bearer ${serviceKey}` && serviceKey) {
    try {
      const body = await req.json();
      if (body && body.final === true && typeof body.workspaceId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.workspaceId)) finalWorkspaceId = body.workspaceId;
    } catch { /* an empty body is the normal job call */ }
  }
  if (finalWorkspaceId) {
    try {
      const { data: finals, error: finalError } = await admin.rpc("ai_extra_claim_final", { p_workspace_id: finalWorkspaceId });
      if (finalError) throw finalError;
      const { data: open, error: openError } = await admin.from("ai_extra_charges").select("id,workspace_id,period_start,kind,credits,amount_cents,stripe_invoice_id")
        .eq("workspace_id", finalWorkspaceId).in("status", ["pending", "failed"]).order("id");
      if (openError) throw openError;
      const seen = new Set<number>();
      const work: Charge[] = [];
      for (const row of Array.isArray(finals) ? finals : []) { seen.add(row.charge_id); work.push(row as Charge); }
      for (const row of Array.isArray(open) ? open : []) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        work.push({ charge_id: row.id, charge_workspace: row.workspace_id, charge_period: row.period_start, charge_kind: row.kind, charge_credits: row.credits, charge_cents: row.amount_cents, charge_invoice: row.stripe_invoice_id });
      }
      const summary = { paid: 0, failed: 0, kept: 0 };
      for (const item of work) summary[await charge(item)]++;
      const { count, error: countError } = await admin.from("ai_extra_charges").select("id", { count: "exact", head: true }).eq("workspace_id", finalWorkspaceId).in("status", ["pending", "failed"]);
      if (countError) throw countError;
      return reply(200, { ...summary, unresolved: count ?? 1 });
    } catch (error) {
      console.error("ai-extra-billing final error:", error instanceof Error ? error.message : "unknown error");
      return reply(500, { error: "server_error", unresolved: 1 });
    }
  }
  try {
    const summary = { claimed: 0, paid: 0, failed: 0, kept: 0 };
    const { data: claimed, error: claimError } = await admin.rpc("ai_extra_claim", { p_limit: 25 });
    if (claimError) throw claimError;
    const { data: stuck, error: stuckError } = await admin.rpc("ai_extra_pending_list", { p_older_than_minutes: 5, p_limit: 25 });
    if (stuckError) throw stuckError;
    const seen = new Set<number>();
    const work: Charge[] = [];
    for (const row of [...(Array.isArray(claimed) ? claimed : []), ...(Array.isArray(stuck) ? stuck : [])] as Charge[]) {
      if (seen.has(row.charge_id)) continue;
      seen.add(row.charge_id);
      work.push(row);
    }
    summary.claimed = Array.isArray(claimed) ? claimed.length : 0;
    for (const item of work) summary[await charge(item)]++;
    return reply(200, summary);
  } catch (error) {
    console.error("ai-extra-billing error:", error instanceof Error ? error.message : "unknown error");
    return reply(500, { error: "server_error" });
  }
});
