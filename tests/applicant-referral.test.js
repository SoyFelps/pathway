const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const migration = read('supabase/migrations/20261218130000_applicant_referral.sql');
const builder = read('builder.js');
const backend = read('backend.js');

test('a referral is a special team comment: one per candidate, added only through a checked function', () => {
  assert.match(migration, /add column kind text not null default 'comment' check \(kind in \('comment', 'referral'\)\)/);
  assert.match(migration, /create unique index applicant_comments_one_referral_idx on public\.applicant_comments \(flow_id, candidate_email\) where kind = 'referral'/);
  assert.match(migration, /function public\.add_applicant_referral[\s\S]*security definer[\s\S]*workspace_user_has_permission\(v_workspace, 'applicants'\)/);
  assert.match(migration, /revoke all on function public\.add_applicant_referral\(uuid, text, text, text\) from public, anon, authenticated;/);
  assert.match(migration, /grant execute on function public\.add_applicant_referral\(uuid, text, text, text\) to authenticated, service_role;/);
  assert.equal(/grant (insert|update)/.test(migration), false, 'the table stays read-only for the browser');
});

test('the backend adds a referral and lists the referred candidates for the cards', () => {
  assert.ok(backend.includes("client.rpc('add_applicant_referral', { p_flow_id: flowId, p_candidate_email: email, p_referrer_name: name, p_referrer_email: mail || null })"));
  assert.ok(backend.includes(".select('flow_id,candidate_email').eq('workspace_id', workspaceId).eq('kind', 'referral')"));
  assert.ok(backend.includes('addApplicantReferral, listReferredCandidates,'));
});

test('the panel has "Add referral" next to the comment box, a small window, and a highlighted referral comment', () => {
  assert.ok(builder.includes('id="applicant-referral-add" hidden>${t(\'Add referral\')}</button>'));
  assert.ok(builder.includes('if (referralButton) referralButton.hidden = hasReferral;'), 'the button hides once the candidate has a referral');
  assert.ok(builder.includes("t('Referred by {name}, e-mail {email}', { name: referralValue(comment.referrerName), email: referralValue(comment.referrerEmail) })"));
  assert.ok(builder.includes("const referralValue = value => '<span class=\"referral-value\">' + esc(value) + '</span>';"), 'the names are escaped');
  assert.ok(builder.includes("'<article class=\"comment' + (referral ? ' is-referral' : '') + '\" data-comment-id=\"'"));
  assert.match(read('styles.css'), /\.comment\.is-referral \.comment-body\{border:2px solid var\(--green\)/);
  assert.ok(builder.includes("<button class=\"btn modal-action-start\" type=\"button\" data-close>' + t('Cancel')"));
});

test('the card shows "Referral: Yes" only for referred candidates, and redraws after a change in the panel', () => {
  assert.ok(builder.includes("[t('Referral'), CARD_REFERRAL_ICON, isReferred(applicant.flow_id, applicant.candidate_email) ? '<span class=\"match-chip is-card is-high\">' + t('Yes') + '</span>' : '']"));
  assert.ok(builder.includes('window.PathwayBackend.listReferredCandidates(workspace.id, applicantFilter).catch(() => null)'));
  assert.ok(builder.includes('(resumeMatchesChanged() || referralsDirty)) renderApplicantBoard();'));
});
