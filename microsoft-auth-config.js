/*
 * Public "Sign in with Microsoft" settings (plano-login-microsoft.md).
 * The Application (client) ID is public and designed for browser use. The client SECRET never goes in this repository:
 * the owner pastes it only in Supabase (Authentication, Providers, Azure). It expires (24 months at most): see beforegolive.md.
 * Empty clientId = no Microsoft button (the sign-in screens keep Google and e-mail with password).
 * The committed file is for PRODUCTION (the Entra app "Nellio" of production, created 2026-12-10); the local copy (hidden from git with
 * skip-worktree) holds the staging client.
 */
window.PATHWAY_MICROSOFT_AUTH = {
  clientId: 'babf7631-3772-4d6a-a1e4-125b01a678d8'
};
