const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const sql = read('supabase/migrations/20261204160000_companies_permission.sql');

test('the migration adds the Companies permission, keeps what members have today and teaches the permission check', () => {
  assert.match(sql, /alter table public\.workspace_members add column if not exists can_manage_companies boolean not null default true/);
  assert.match(sql, /alter table public\.workspace_invitations add column if not exists can_manage_companies boolean not null default true/);
  assert.match(sql, /update public\.workspace_members set can_manage_companies = can_flows/, 'nobody gains or loses access at the release');
  assert.match(sql, /when 'companies' then m\.can_manage_companies/);
});

test('writing a company needs Companies; reading it stays open to Jobs as well', () => {
  assert.match(sql, /for select to authenticated\s+using \(public\.workspace_user_has_permission\(workspace_id, 'flows'\) or public\.workspace_user_has_permission\(workspace_id, 'companies'\)\)/);
  for (const policy of ['can create companies', 'can attach company logos', 'can delete companies', 'can upload company logos', 'can delete company logos']) {
    const block = sql.slice(sql.indexOf(policy));
    const end = block.indexOf(';\n\n') > 0 ? block.indexOf(';\n\n') : block.length;
    assert.ok(/'companies'/.test(block.slice(0, end)) && !/'flows'/.test(block.slice(0, end)), policy + ' checks only Companies');
  }
  for (const fn of ['delete_workspace_company', 'update_workspace_company_profile']) {
    assert.ok(sql.includes('function public.' + fn), fn + ' is replaced');
  }
  assert.ok(!/has_permission\(v_(company\.workspace_id|workspace_id), 'flows'\)/.test(sql), 'no company function still checks Jobs');
});

test('invitations, member updates and both lists carry the new flag and keep their grants', () => {
  assert.match(sql, /p_can_manage_companies boolean default true/);
  assert.match(sql, /p_can_manage_companies boolean default null/);
  assert.match(sql, /grant execute on function public\.create_team_invitation\([^)]*\) to authenticated, service_role/);
  assert.match(sql, /grant execute on function public\.update_team_member_permissions\([^)]*\) to authenticated, service_role/);
  assert.match(sql, /grant execute on function public\.list_my_workspaces\(\) to authenticated, service_role/);
  assert.match(sql, /grant execute on function public\.list_team_overview\(uuid\) to authenticated, service_role/);
  assert.match(sql, /invitation\.can_manage_companies, invitation\.invited_by/, 'accepting an invitation copies it to the member');
});

test('the team function sends and reads the flag (an older client that does not send it leaves it alone)', () => {
  const fn = read('supabase/functions/team/index.ts');
  assert.match(fn, /can_manage_companies: typeof permissions\.companies === "boolean" \? permissions\.companies : null/);
  assert.match(fn, /p_can_manage_companies: permissions\.can_manage_companies/);
  assert.match(fn, /p_can_manage_companies: p\.can_manage_companies/);
  assert.match(fn, /can_manage_companies: member\.can_manage_companies/);
});

test('the app gates the Companies page and its buttons by Companies, and shows the checkbox in the invite form and the people list', () => {
  const builder = read('builder.js');
  assert.match(builder, /data-invite-permission="companies"/);
  assert.match(builder, /data-permission="companies"/);
  assert.match(builder, /p\.can_manage_companies && t\('Companies'\)/);
  assert.match(builder, /hasPermission\('manage_companies'\) \? `<button class="sidebar-link \$\{active === 'my-companies'/);
  for (const name of ['renderMyCompanies', 'showNewCompany', 'showEditCompany', 'showDeleteCompany']) {
    const start = builder.indexOf('function ' + name + '(');
    assert.ok(start > 0, name + ' exists');
    assert.match(builder.slice(start, start + 200), /hasPermission\('manage_companies'\)\) return renderAccessMessage\('manage_companies'\)/, name + ' needs Companies');
  }
  assert.match(builder, /section === 'manage_companies' \? t\('Companies'\)/);
  assert.match(read('backend.js'), /member\.can_flows \|\| member\.can_manage_companies/, 'a member with only Companies still receives the company list');
});
