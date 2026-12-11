// Deletes ONE workspace for good: what the old "Delete workspace" did at once, now also run by the daily job when a scheduled deletion is due
// (plano-exclusao-agendada.md). Used by `billing` (account deletion still deletes at once until stage 3) and `billing-reconcile` (the final
// deletion 30 days after the request). The same file lives in both functions and must stay identical (a test checks it).
// Order matters and the first failure stops everything, so the workspace is never deleted while a subscription, a resume or an unpaid extra
// AI charge is left behind: extra AI usage is charged first, then the job pages go offline, Stripe is cancelled at once (no refund), then
// invitations, members and private resumes go, and last the workspace row (the database deletes the rest with it).

const RESUME_BUCKET = "applicant-resumes";
const STORAGE_LIST_LIMIT = 100;
const MAX_STORAGE_PAGES_PER_FOLDER = 10000;

// deno-lint-ignore no-explicit-any
type Admin = any;
// deno-lint-ignore no-explicit-any
type StripeClient = any;

export interface CleanupDeps { admin: Admin; stripe: StripeClient; projectUrl: string; serviceKey: string }
export type CleanupOutcome =
  | { ok: true; subscriptionCancelled: boolean; resumesRemoved: number }
  | { ok: false; status: number; error: string; code?: string };

function stripeObjectId(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value && typeof (value as { id: unknown }).id === "string") return (value as { id: string }).id;
  return null;
}

async function collectResumePaths(admin: Admin, workspaceId: string): Promise<string[]> {
  const folders = [workspaceId];
  const visited = new Set<string>();
  const paths: string[] = [];
  while (folders.length) {
    const folder = folders.pop()!;
    if (visited.has(folder)) continue;
    visited.add(folder);
    let offset = 0;
    let complete = false;
    for (let page = 0; page < MAX_STORAGE_PAGES_PER_FOLDER; page++) {
      const { data: entries, error } = await admin.storage.from(RESUME_BUCKET).list(folder, { limit: STORAGE_LIST_LIMIT, offset });
      if (error) throw new Error("Private resume files could not be listed. The workspace was kept; retry deletion.");
      const listed = entries || [];
      for (const entry of listed) {
        if (entry.id) paths.push(`${folder}/${entry.name}`);
        else if (entry.name) folders.push(`${folder}/${entry.name}`);
      }
      if (listed.length < STORAGE_LIST_LIMIT) { complete = true; break; }
      offset += listed.length;
    }
    if (!complete) throw new Error("The workspace has too many private storage entries to delete safely in one request.");
  }
  return paths;
}

async function removeResumeFiles(admin: Admin, workspaceId: string): Promise<number> {
  const paths = await collectResumePaths(admin, workspaceId);
  for (let index = 0; index < paths.length; index += STORAGE_LIST_LIMIT) {
    const { error } = await admin.storage.from(RESUME_BUCKET).remove(paths.slice(index, index + STORAGE_LIST_LIMIT));
    if (error) throw new Error("Private resume cleanup is incomplete. Workspace records were kept; retry deletion.");
  }
  return paths.length;
}

export async function deleteWorkspaceNow(deps: CleanupDeps, workspaceId: string, ownerId: string): Promise<CleanupOutcome> {
  const { admin, stripe, projectUrl, serviceKey } = deps;
  // Pay as you go (AI credits, phase 6): whatever extra AI usage is still owed is charged BEFORE anything is touched, because the usage records go with
  // the workspace. If it cannot be charged, nothing is deleted and the person is told to pay it first (My Plan, "Pay now"). A rest under the minimum is forgiven.
  try {
    const { data: owes, error: owesError } = await admin.rpc("ai_extra_needs_settling", { p_workspace_id: workspaceId });
    if (owesError) return { ok: false, status: 503, error: "The extra AI usage could not be checked, so nothing was deleted. Try again." };
    if (owes === true) {
      const settled = await fetch(`${projectUrl.replace(/\/$/, "")}/functions/v1/ai-extra-billing`, {
        method: "POST",
        headers: { Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ final: true, workspaceId }),
        signal: AbortSignal.timeout(30000),
      });
      const result = await settled.json().catch(() => ({}));
      if (!settled.ok || Number(result.unresolved) !== 0) return { ok: false, status: 409, error: "We could not charge the extra AI usage that is still owed, so nothing was deleted. Update your card, pay it from My Plan and try again.", code: "extra_unpaid" };
    }
  } catch (error) {
    console.error("Extra AI usage settlement before deletion failed", error instanceof Error ? error.message : "unknown error");
    return { ok: false, status: 409, error: "We could not charge the extra AI usage that is still owed, so nothing was deleted. Update your card, pay it from My Plan and try again.", code: "extra_unpaid" };
  }
  const { error: unpublishError } = await admin.from("application_flows")
    .update({ publication_status: "draft", active_published_flow_id: null })
    .eq("workspace_id", workspaceId);
  if (unpublishError) return { ok: false, status: 503, error: "Published job pages could not be taken offline. The workspace was kept; retry deletion." };

  const { data: existing, error: subscriptionError } = await admin.from("workspace_subscriptions")
    .select("stripe_customer_id,stripe_subscription_id").eq("workspace_id", workspaceId).maybeSingle();
  if (subscriptionError) return { ok: false, status: 503, error: "Your subscription status could not be checked." };
  let subscriptionCancelled = false;
  if (existing?.stripe_subscription_id) {
    try {
      const current = await stripe.subscriptions.retrieve(existing.stripe_subscription_id);
      if (existing.stripe_customer_id && stripeObjectId(current.customer) !== existing.stripe_customer_id) {
        return { ok: false, status: 403, error: "The Stripe subscription does not match this workspace. The workspace was kept." };
      }
      if (current.metadata?.workspace_id !== workspaceId) {
        return { ok: false, status: 403, error: "The Stripe subscription could not be verified for this workspace. The workspace was kept." };
      }
      if (current.status !== "canceled" && current.status !== "incomplete_expired") {
        const { data: pendingChange } = await admin.from("workspace_plan_changes")
          .select("stripe_schedule_id").eq("workspace_id", workspaceId).in("status", ["scheduled", "running"]).maybeSingle();
        if (pendingChange?.stripe_schedule_id) {
          try { await stripe.subscriptionSchedules.release(pendingChange.stripe_schedule_id); }
          catch (error) { console.error("Stripe schedule release failed (it may already be released)", error); }
        }
        await stripe.subscriptions.cancel(existing.stripe_subscription_id, { invoice_now: false, prorate: false });
      }
      subscriptionCancelled = true;
      const { error: syncError } = await admin.from("workspace_subscriptions")
        .update({ status: "canceled", current_period_end: new Date().toISOString(), cancel_at_period_end: false })
        .eq("workspace_id", workspaceId);
      if (syncError) return { ok: false, status: 503, error: "Stripe canceled the subscription, but Nellio could not finish workspace cleanup. The workspace was kept; retry deletion." };
    } catch (error) {
      console.error("Stripe immediate cancellation during workspace deletion failed", error);
      return { ok: false, status: 502, error: "Stripe could not cancel the subscription. The workspace was kept; retry deletion before deleting it." };
    }
  }

  const { error: invitationsError } = await admin.from("workspace_invitations").delete().eq("workspace_id", workspaceId);
  if (invitationsError) return { ok: false, status: 503, error: "The subscription was canceled, but invitations could not be revoked. The workspace was kept; retry deletion." };
  const { error: membersError } = await admin.from("workspace_members").delete().eq("workspace_id", workspaceId);
  if (membersError) return { ok: false, status: 503, error: "The subscription was canceled, but member access could not be fully revoked. The workspace was kept; retry deletion." };

  let resumesRemoved = 0;
  try {
    resumesRemoved = await removeResumeFiles(admin, workspaceId);
  } catch (error) {
    console.error("Workspace private resume cleanup failed", error);
    return { ok: false, status: 503, error: error instanceof Error ? error.message : "Private resume cleanup failed. The workspace was kept; retry deletion." };
  }

  const { error: deleteError } = await admin.from("workspaces").delete().eq("id", workspaceId).eq("owner_id", ownerId);
  if (deleteError) return { ok: false, status: 503, error: "Private resumes were removed, but the workspace could not be deleted. Retry to finish cleanup." };
  return { ok: true, subscriptionCancelled, resumesRemoved };
}
