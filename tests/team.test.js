const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('team schema reserves three Premium seats and supports hashed acceptance with encrypted link recovery', () => {
  const sql = read('supabase/migrations/20260929150000_my_team.sql');
  const invitationFix = read('supabase/migrations/20260929185600_fix_team_invitation_expiry_column.sql');
  assert.match(sql, /create table public\.workspace_members/);
  assert.match(sql, /user_id uuid not null unique references auth\.users/);
  assert.match(sql, /index workspace_invitations_pending_email_idx/);
  assert.match(sql, /token_hash text not null unique check \(token_hash ~ '\^\[a-f0-9\]\{64\}\$'\)/);
  assert.match(sql, /interval '7 days'/);
  assert.match(sql, /if seat_count >= 3/);
  assert.match(sql, /if seat_count >= 3 then raise exception 'This workspace no longer has an available member seat\.'/);
  assert.match(sql, /public\.workspace_has_active_subscription\(p_workspace_id\)/);
  assert.match(sql, /pathway_team_invite_pending/);
  assert.match(invitationFix, /wi\.expires_at <= now\(\)/);
  const recoverableLinks = read('supabase/migrations/20260929194000_recoverable_team_invite_links.sql');
  const inviteReadHardening = read('supabase/migrations/20260929194800_restrict_invitation_token_reads.sql');
  assert.match(recoverableLinks, /encrypted_token text/);
  assert.match(recoverableLinks, /Acceptance still uses only token_hash/);
  assert.match(inviteReadHardening, /revoke select on public\.workspace_invitations from authenticated/);
});

test('team permissions independently gate flows, candidates, team administration, and resume access', () => {
  const sql = read('supabase/migrations/20260929150000_my_team.sql');
  assert.match(sql, /when 'flows' then m\.can_flows/);
  assert.match(sql, /when 'applicants' then m\.can_applicants/);
  assert.match(sql, /when 'team' then m\.can_manage_team/);
  assert.match(sql, /workspace flow editors can (read|create|update|delete) flows/);
  assert.match(sql, /workspace applicant reviewers can (read|update applicant status)/);
  assert.match(sql, /workspace applicant reviewers can view applicant resumes/);
  assert.match(sql, /can_manage_team and public\.workspace_has_active_subscription/);
  assert.match(sql, /f\.id = published_flows\.flow_id and f\.workspace_id = published_flows\.workspace_id/);
});

test('members cannot read subscription records and My Plan is rendered only for the owner', () => {
  const sql = read('supabase/migrations/20260929150000_my_team.sql');
  const billingSql = read('supabase/migrations/20260926195500_stripe_subscription_publication_gates.sql');
  const builder = read('builder.js');
  assert.match(billingSql, /workspace owners can read their subscription status/);
  assert.doesNotMatch(sql, /create policy[^;]+workspace_subscriptions/is);
  assert.match(builder, /if \(!isOwner\) return hasPermission\('flows'\) \? renderDashboard\(\) : renderAccessMessage\('flows'\)/);
  assert.match(builder, /\$\{isOwner \? `<button class="sidebar-link \$\{active === 'my-plan'/);
  assert.match(builder, /if \(!isOwner\) return subscription\?\.active \? premiumPill : '';/);
});

test('invitation auth accepts the invited email, allows existing-account sign-in, and keeps former accounts reusable', () => {
  const auth = read('auth.js');
  const backend = read('backend.js');
  const sql = read('supabase/migrations/20260929150000_my_team.sql');
  assert.match(auth, /getInviteToken\(\)/);
  assert.match(auth, /Already registered\? Sign in/);
  assert.match(auth, /Create account and join/);
  assert.match(auth, /acceptTeamInvitation\(inviteToken\)/);
  assert.match(auth, /acceptPendingTeamInvitation\(\)/);
  assert.match(read('builder.js'), /Create a workspace/);
  assert.doesNotMatch(auth, /already belongs to a workspace|renderInviteConflict/);
  assert.match(auth, /You can belong to several workspaces and create your own whenever you like\./);
  assert.match(auth, /After confirmation, Nellio will add you to the invited workspace automatically/);
  assert.doesNotMatch(auth, /reopen the copied invitation link to finish joining/i);
  assert.match(backend, /pathway_team_invite_pending/);
  assert.match(backend, /emailRedirectTo: window\.location\.origin \+ window\.location\.pathname/);
  assert.match(sql, /u\.email_confirmed_at is not null into actor_email, actor_email_verified/);
  assert.doesNotMatch(backend, /pathway_team_invite_token/);
  assert.match(sql, /delete from public\.workspace_members where workspace_id = p_workspace_id and user_id = auth\.uid\(\)/);
  assert.doesNotMatch(sql, /auth\.admin|delete from auth\.users/i);
});

test('confirmed invite signups are joined automatically from the standard app URL using the verified email', () => {
  const auth = read('auth.js');
  const backend = read('backend.js');
  const edge = read('supabase/functions/team/index.ts');
  assert.match(auth, /context\.user\?\.user_metadata\?\.pathway_team_invite_pending === true\)/);
  assert.match(auth, /const result = await window\.PathwayBackend\.acceptPendingTeamInvitation\(\)/);
  assert.match(auth, /context = await acceptPendingTeamIfNeeded\(context\)/);
  assert.match(auth, /clearInviteUrl\(\)/);
  assert.match(backend, /acceptPendingTeamInvitation\(\) \{ return callTeam\(\{ action: 'acceptPendingInvitation' \}\); \}/);
  assert.match(edge, /body\.action === "acceptPendingInvitation"/);
  assert.match(edge, /if \(!user\.email_confirmed_at\) return fail\(req, 403, "Confirm your email address before joining a workspace\."\)/);
  assert.match(edge, /user\.user_metadata\?\.pathway_team_invite_pending !== true/);
  assert.match(edge, /\.eq\("invited_email", email\)\.eq\("status", "pending"\)/);
  assert.match(edge, /userClient\.rpc\("accept_team_invitation", \{ p_token_hash: invitation\.token_hash \}\)/);
  assert.match(edge, /pathway_team_invite_pending: false/);
});

test('team invitations go by e-mail: the link goes only to the invitee, a pending one can be e-mailed again', () => {
  const backend = read('backend.js');
  const builder = read('builder.js');
  const edge = read('supabase/functions/team/index.ts');
  const migration = read('supabase/migrations/20260929194000_recoverable_team_invite_links.sql');
  const expiryFix = read('supabase/migrations/20260929195300_fix_recoverable_invitation_expiry_ambiguity.sql');
  assert.match(builder, /data-resend-invitation="\$\{esc\(invite\.id\)\}"/);
  assert.match(builder, /resendTeamInvite\(button\)/);
  assert.doesNotMatch(builder, /copyTeamInviteLink|result\.url|Copy invitation link/);
  assert.match(backend, /resendTeamInvitation\(invitationId\) \{ return callTeam\(\{ action: 'resendInvitation', invitationId, appUrl: window\.location\.origin \+ window\.location\.pathname \}\); \}/);
  assert.doesNotMatch(backend, /getInvitationLink/);
  assert.match(edge, /body\.action === "resendInvitation"/);
  assert.doesNotMatch(edge, /getInvitationLink|url: inviteUrl/, 'the link is never returned to the browser');
  assert.match(edge, /return response\(req, 200, \{ invitation, emailSent \}\);/);
  assert.match(edge, /sendTeamInviteEmail\(invitation\.invitation_id, email, inviteUrl\.href/);
  assert.match(edge, /sendTeamInviteEmail\(invitationId, String\(existing\.invited_email\), inviteUrl\.href/);
  assert.match(edge, /"Idempotency-Key": \`team-invite\/\$\{invitationId\}\/\$\{Math\.floor\(Date\.now\(\) \/ RESEND_WINDOW_MS\)\}\`/);
  assert.match(edge, /const permissionDenied = requireManager\(\);[\s\S]{0,120}if \(!context\.premiumActive\)/);
  assert.match(edge, /\.eq\("id", invitationId\)\.eq\("workspace_id", workspaceId\)\.eq\("status", "pending"\)/);
  assert.match(edge, /async function encryptInviteToken\(token: string\)/);
  assert.match(edge, /async function decryptInviteToken\(encrypted: string\)/);
  assert.match(edge, /\[A-Za-z0-9_-\]\{107\}/);
  assert.match(edge, /p_encrypted_token: await encryptInviteToken\(token\)/);
  assert.match(edge, /let token = "";[\s\S]*if \(existing\.encrypted_token\)[\s\S]*await decryptInviteToken\(existing\.encrypted_token\)/);
  assert.match(migration, /add column if not exists encrypted_token text/);
  assert.match(expiryFix, /returns table \(invitation_id uuid, expires_at timestamptz\)/);
});

test('the team invitation e-mail names who invited and the workspace, in the inviter\'s language, and escapes what people typed', async () => {
  const { buildTeamInviteEmail } = await import('../supabase/functions/team/invite-email.ts');
  const base = { workspaceName: 'Acme <b>Talent</b>', inviterName: 'Ana Lima', inviterEmail: 'ana@example.test', inviteUrl: 'https://nellio.app/#team-invite=abc', expiresAt: '2026-12-17T12:00:00Z' };
  const en = buildTeamInviteEmail(base);
  assert.equal(en.subject, 'Ana Lima invited you to Acme <b>Talent</b> on Nellio');
  assert.ok(en.html.includes('Acme &lt;b&gt;Talent&lt;/b&gt;') && !en.html.includes('<b>Talent'));
  assert.ok(en.html.includes('href="https://nellio.app/#team-invite=abc"') && en.text.includes('Accept invitation: https://nellio.app/#team-invite=abc'));
  assert.ok(en.text.includes('December 17, 2026'));
  const pt = buildTeamInviteEmail({ ...base, language: 'pt-BR' });
  assert.ok(pt.subject.startsWith('Ana Lima convidou você') && pt.html.includes('lang="pt-BR"') && pt.text.includes('Aceitar convite'));
  const es = buildTeamInviteEmail({ ...base, language: 'es', inviterName: '  ' });
  assert.ok(es.subject.startsWith('ana@example.test le invitó'), 'no name: the e-mail address');
});

test('team Edge Function separates public invite preview from authenticated membership changes', () => {
  const edge = read('supabase/functions/team/index.ts');
  assert.match(edge, /action === "previewInvitation"/);
  assert.match(edge, /action === "acceptInvitation"/);
  assert.match(edge, /action === "createInvitation"/);
  assert.match(edge, /action === "updateMemberPermissions"/);
  assert.match(edge, /action === "updateInvitationPermissions"/);
  assert.match(edge, /action === "revokeInvitation"/);
  assert.match(edge, /action === "removeMember"/);
  assert.match(edge, /action === "leaveTeam"/);
  assert.match(edge, /admin\.auth\.getUser\(token\)/);
  assert.match(edge, /if \(!user\.email_confirmed_at\)/);
  assert.match(edge, /const canManage = frozen !== true && \(isOwner \|\| \(context\.premiumActive && Boolean\(context\.member\?\.can_manage_team\)\)\)/);
  assert.match(edge, /inviteUrl\.hash = `team-invite=\$\{token\}`/);
  assert.match(edge, /workspace_invitations.*select\("workspace_id,invited_email,expires_at,status"\)/s);
});

test('My Team shows the seats of the plan, defaults permissions on, and supports leave without deleting account', () => {
  const builder = read('builder.js');
  const sql = read('supabase/migrations/20260929150000_my_team.sql');
  assert.match(builder, /Your plan includes up to \{count\} additional members at no extra seat charge/);
  assert.match(builder, /data\.seatsUsed >= \(data\.seatLimit \|\| 3\)/);
  assert.match(builder, /data-invite-permission="flows" checked/);
  assert.match(builder, /data-invite-permission="applicants" checked/);
  assert.match(builder, /data-invite-permission="team" checked/);
  assert.match(builder, /async function showLeaveTeamConfirmation|function showLeaveTeamConfirmation/);
  assert.match(builder, /Your account will remain active/);
  assert.match(builder, /id="leave-team"/);
  assert.match(builder, /data-route="my-team"/);
  assert.match(builder, /if \(!isOwner\) return subscription\?\.active \? premiumPill : '';/);
  assert.match(builder, /if \(!hasPermission\('flows'\)\) return renderAccessMessage\('flows'\)/);
  assert.match(sql, /The workspace owner cannot leave their own workspace/);
  assert.match(sql, /The workspace owner cannot be removed/);
  assert.match(sql, /lower\(invited_email\) = \(\s*select lower\(m\.member_email\) from public\.workspace_members m\s*where m\.workspace_id = p_workspace_id and m\.user_id = auth\.uid\(\)/);
  assert.match(builder, /if \(id === user\.id\) \{ await openWorkspaceDashboard\(\); return; \}/);
  assert.match(builder, /if \(card\.dataset\.memberId === user\.id\) \{ await renderMyTeam\(\); return; \}/);
});

test('My Team stylesheet and static page load are versioned for immediate deployment', () => {
  const html = read('index.html');
  const css = read('styles.css');
  assert.match(html, /auth\.js\?v=mw3-20261222a/);
  assert.match(html, /backend\.js\?v=mw3-20261222a/);
  assert.match(html, /builder\.js\?v=mw3-20261222a/);
  assert.match(html, /styles\.css\?v=mw3-20261222a/);
  assert.match(css, /\/\* My Team \*\//);
  assert.match(css, /\.my-team-page/);
});

test('My Team renders loading cards before its list request resolves and ignores stale route responses', () => {
  const builder = read('builder.js');
  const edge = read('supabase/functions/team/index.ts');
  assert.match(builder, /function renderMyTeamLoadingMarkup\(\)/);
  assert.match(builder, /role="status">\$\{t\('Loading your team…'\)\}/);
  assert.match(builder, /team-skeleton-seat/);
  assert.match(builder, /team-skeleton-field/);
  assert.match(builder, /const requestId = \+\+teamRenderRequestId;\s*renderMyTeamLoading\(\);\s*try \{\s*let data = await window\.PathwayBackend\.listTeam\(\)/);
  assert.match(builder, /requestId !== teamRenderRequestId/);
  assert.match(edge, /Promise\.all\(\[\s*admin\.from\("workspace_members"\)[\s\S]*admin\.from\("workspace_invitations"\)[\s\S]*admin\.auth\.admin\.getUserById/);
  assert.doesNotMatch(edge, /await admin\.from\("workspace_invitations"\)\.update\(\{ status: "expired" \}\)/);
  assert.doesNotMatch(edge, /const \{ data: ownMembership, error: ownError \} = await admin\.from\("workspace_members"\)/);
});

test('the Workspace sidebar item has its own stacked-layers icon, distinct from the other menu icons', () => {
  const builder = read('builder.js');
  const applicantsIcon = builder.match(/applicants: '(.*?)',\n\s*workspace:/s)?.[1];
  const workspaceIcon = builder.match(/workspace: '(.*?)',\n\s*dashboard:/s)?.[1];
  assert.ok(applicantsIcon && workspaceIcon, 'both sidebar icons must be defined');
  assert.notEqual(workspaceIcon, applicantsIcon);
  assert.equal((workspaceIcon.match(/<circle/g) || []).length, 0, 'no person any more: it is not the team screen');
  assert.equal((workspaceIcon.match(/<path/g) || []).length, 3, 'three stacked layers');
  assert.equal(builder.includes('ICONS.team'), false, 'the old name is gone');
});

test('My Companies appears immediately below My Team in the sidebar', () => {
  const sidebar = read('builder.js').split('function renderSidebar(active) {')[1].split('\n  }')[0];
  // The team link is labelled "Workspace" in the sidebar (owner, 2026-11-17); the page itself is still titled My Team.
  const teamLabel = "${ICONS.workspace}</span>${t('Workspace')}</button>";
  const teamEnd = sidebar.indexOf(teamLabel) + teamLabel.length;
  const nextLink = sidebar.indexOf('data-route="', teamEnd);
  const companiesLink = sidebar.indexOf('data-route="my-companies"', teamEnd);
  assert.ok(teamEnd > teamLabel.length - 1);
  assert.ok(companiesLink >= 0, 'My Companies link must be present after My Team');
  assert.equal(nextLink, companiesLink);
});

test('workspace sidebar stays visible on desktop and sticks below the topbar on mobile', () => {
  const css = read('styles.css');
  assert.match(css, /@media\(min-width:761px\)\{\.workspace-body\{align-items:flex-start\}\.app-sidebar\{position:sticky;top:70px;align-self:flex-start;height:calc\(100vh - 70px\);max-height:calc\(100vh - 70px\);overflow-y:auto/);
  assert.match(css, /@media\(max-width:760px\)\{\.app-sidebar\{position:sticky;top:62px;z-index:25\}\}/);
});

test('on phones the menu sticks right under the 62px topbar, with no gap above it', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  const topbar = css.match(/@media\(max-width:760px\)\{\.topbar\{height:(\d+)px/);
  const sidebar = css.match(/@media\(max-width:760px\)\{\.app-sidebar\{position:sticky;top:(\d+)px/);
  assert.ok(topbar && sidebar);
  assert.equal(sidebar[1], topbar[1], 'the sticky offset of the menu equals the phone topbar height');
});

test('the team page is titled with the workspace name (escaped, numbered like the header), never a fixed "My Team"', () => {
  const builder = read('builder.js');
  assert.ok(!builder.includes("<h1>${t('My Team')}</h1>"));
  assert.equal(builder.split('<h1>${teamPageTitle()}</h1>').length - 1, 2, 'loading and loaded pages');
  assert.ok(builder.includes("return esc(workspaceLabels().get(workspace.id) || workspace.name || t('My Team'));"));
});
