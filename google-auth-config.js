/*
 * Public "Sign in with Google" settings (plano-login-google.md, D1).
 * The Client ID is public and designed for browser use. The Client SECRET never goes in this repository:
 * the owner pastes it only in Supabase (Authentication, Providers, Google).
 * Empty clientId = no Google button (the sign-in screens work with e-mail and password only).
 * The committed file is for PRODUCTION; the local copy (hidden from git with skip-worktree) holds the staging client.
 */
window.PATHWAY_GOOGLE_AUTH = {
  clientId: '1021964914855-2td5aheraqvujukcvm9aedavphv0q14b.apps.googleusercontent.com'
};
