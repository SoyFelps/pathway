/* Authenticated Supabase data access for the static GitHub Pages client. */
(function () {
  const config = window.PATHWAY_SUPABASE_CONFIG;
  // If the settings file or the Supabase library did not load (a momentary hosting or network hiccup), do not crash with a technical error:
  // leave window.PathwayBackend undefined and flag it, so the pages can show a plain "try again in a few seconds" message.
  if (!config || !window.supabase || !window.supabase.createClient) { window.PathwayBackendUnavailable = true; return; }
  const client = window.supabase.createClient(config.url, config.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  let passwordRecoveryPending = false;
  client.auth.onAuthStateChange(event => { if (event === 'PASSWORD_RECOVERY') passwordRecoveryPending = true; });
  // Messages shown to the signed-in person follow the interface language (i18n.js); English when it is not loaded.
  const t = (text, vars) => (window.PathwayI18n ? window.PathwayI18n.t(text, vars) : String(text).replace(/\{(\w+)\}/g, (all, name) => (vars && name in vars ? vars[name] : all)));
  const translatedError = error => {
    if (error && typeof error.message === 'string' && !error.englishMessage) { try { error.englishMessage = error.message; error.message = t(error.message); } catch (_) { /* a frozen error keeps its English text */ } }
    return error;
  };
  const saveQueues = new Map();
  // The workspace this tab is working in (a person can belong to several). Set by bootstrap and added to every call that needs it.
  let currentWorkspaceId = '';
  const billingBody = body => JSON.stringify({ ...body, ...(currentWorkspaceId ? { workspaceId: currentWorkspaceId } : {}) });
  const APPLICATIONS_FUNCTION = `${config.url.replace(/\/$/, '')}/functions/v1/applications`;
  const BILLING_FUNCTION = `${config.url.replace(/\/$/, '')}/functions/v1/billing`;
  const TEAM_FUNCTION = `${config.url.replace(/\/$/, '')}/functions/v1/team`;
  const AI_INTERVIEW_FUNCTION = `${config.url.replace(/\/$/, '')}/functions/v1/ai-interview`;
  const AI_QUESTIONS_FUNCTION = `${config.url.replace(/\/$/, '')}/functions/v1/ai-questions`;
  const RESUME_MATCH_FUNCTION = `${config.url.replace(/\/$/, '')}/functions/v1/resume-match`;
  const DELETE_ACCOUNT_FUNCTION = `${config.url.replace(/\/$/, '')}/functions/v1/delete-account`;
  const ACCOUNT_RESTORE_FUNCTION = `${config.url.replace(/\/$/, '')}/functions/v1/account-restore`;
  const APPLICANT_STATUSES = new Set(['failed', 'new', 'screening', 'team_fit', 'behavioral', 'skill_fit', 'ai_interview', 'interview', 'promising', 'offer', 'withdrawn', 'hired']);
  const CUSTOM_STATUS_PATTERN = /^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const isApplicantStatus = status => APPLICANT_STATUSES.has(status) || CUSTOM_STATUS_PATTERN.test(String(status));

  async function callApplications(body, accessToken = '', translate = false) {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    const headers = { apikey: config.publishableKey };
    if (!isFormData && accessToken && currentWorkspaceId && !body.workspaceId && (body.action === 'listApplicantFlowLabels' || body.action === 'deleteFailedApplicants' || body.action === 'deleteFlow')) body = { ...body, workspaceId: currentWorkspaceId };
    if (!isFormData) headers['Content-Type'] = 'application/json';
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    let result;
    try { result = await fetch(APPLICATIONS_FUNCTION, { method: 'POST', headers, body: isFormData ? body : JSON.stringify(body) }); }
    catch (_) { throw new Error('Could not reach the application service. Check your connection and try again.'); }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) { const message = payload.error || 'The application service could not complete this request.'; throw new Error(translate ? t(message) : message); }
    return payload;
  }

  async function sha256Hex(value) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value)));
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function requireSession() {
    const { data, error } = await client.auth.getSession();
    if (error) throw translatedError(error);
    if (!data.session) throw new Error(t('Your session expired. Sign in again to continue.'));
    return data.session;
  }

  // The person was removed from (or never belonged to) the workspace this tab has open: tell the app once, so it can move them elsewhere.
  let workspaceLostAnnounced = false;
  function announceWorkspaceLost() {
    if (workspaceLostAnnounced) return;
    workspaceLostAnnounced = true;
    window.dispatchEvent(new CustomEvent('pathway:workspace-lost'));
  }

  async function callTeam(body, accessToken = null) {
    const session = accessToken === null ? await requireSession() : null;
    const token = accessToken === null ? session.access_token : accessToken;
    const headers = { apikey: config.publishableKey, 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (token && currentWorkspaceId && !body.workspaceId) body = { ...body, workspaceId: currentWorkspaceId };
    let result;
    try { result = await fetch(TEAM_FUNCTION, { method: 'POST', headers, body: JSON.stringify(body) }); }
    catch (_) { throw new Error(t('Could not reach the team service. Check your connection and try again.')); }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (result.status === 403 && /do not belong to this workspace/i.test(String(payload.error || '')) && body.workspaceId && body.workspaceId === currentWorkspaceId) announceWorkspaceLost();
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('The team service could not complete this request.'));
    return payload;
  }

  async function previewTeamInvitation(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) throw new Error(t('This invitation link is invalid.'));
    return callTeam({ action: 'previewInvitation', token }, '');
  }

  async function createTeamInvitation(email, permissions) {
    return callTeam({ action: 'createInvitation', email, permissions, appUrl: window.location.origin + window.location.pathname });
  }

  async function listWorkspacePeople(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('list_workspace_people', { p_workspace_id: workspaceId });
    if (error) throw translatedError(error);
    return (data || []).map(person => ({ userId: person.user_id, email: person.email, isOwner: Boolean(person.is_owner), firstName: person.first_name || '', lastName: person.last_name || '' }));
  }
  // AI interview (Witcher). The questions of a job are a column of their own, never part of flow_data. The database accepts 1 to 5
  // questions of 3 to 500 characters, so what is typed halfway (empty or very short lines) is left out of every save.
  function cleanInterviewQuestions(value) {
    if (!Array.isArray(value)) return [];
    return value.map(item => String(item ?? '').replace(/\s+/g, ' ').trim().slice(0, 500)).filter(item => item.length >= 3).slice(0, 5);
  }
  // The language of the AI interview of a job (the language of its description): 'en', 'pt' or 'es'. Anything else means "not chosen yet".
  function cleanInterviewLanguage(value) {
    const code = String(value ?? '').toLowerCase();
    return code === 'en' || code === 'pt' || code === 'es' ? code : null;
  }
  // Resume match (plano-avaliacao-curriculo.md): the requirements of a job and their weights, a column of their own, never part of flow_data.
  // Items: { kind: 'requirement', text, weight } or ONE { kind: 'description', weight } (the line "fit with the job description"). Whole weights 1 to 100
  // that add up to 100, or an empty list. Returns the clean list, or null while what is on screen is not valid yet (the total is not 100, an empty
  // line...): then the save leaves the stored list as it was, because the database would refuse it and the whole job would not be saved.
  const RESUME_MAX_REQUIREMENTS = 20, RESUME_MAX_REQUIREMENT_CHARS = 80;
  function cleanResumeRequirements(value) {
    if (!Array.isArray(value)) return [];
    const list = [];
    let descriptions = 0, requirements = 0, total = 0;
    for (const item of value) {
      const weight = Number(item?.weight);
      if (!Number.isInteger(weight) || weight < 1 || weight > 100) return null;
      total += weight;
      if (item?.kind === 'description') { descriptions += 1; list.push({ kind: 'description', weight }); continue; }
      if (item?.kind !== 'requirement') return null;
      const text = String(item.text ?? '').replace(/\s+/g, ' ').trim();
      if (!text || text.length > RESUME_MAX_REQUIREMENT_CHARS) return null;
      requirements += 1;
      list.push({ kind: 'requirement', text, weight });
    }
    if (requirements > RESUME_MAX_REQUIREMENTS || descriptions > 1) return null;
    return list.length === 0 || total === 100 ? list : null;
  }
  const mapResumeMatch = row => ({
    id: row.id, applicantId: row.applicant_id, flowId: row.flow_id, state: row.state, skipReason: row.skip_reason || null, level: row.level || null,
    nameMismatch: row.resume_name_mismatch || '', result: row.result || null, language: row.language || null, requestedBy: row.requested_by || null, evaluatedAt: row.evaluated_at || null, updatedAt: row.updated_at || null
  });
  // The resume match of the candidates this person may review (the database policy decides which). The internal score never reaches the browser.
  async function listResumeMatches(workspaceId, flowId = '') {
    await requireSession();
    let query = client.from('resume_matches').select('id,applicant_id,flow_id,state,skip_reason,level,result,language,resume_name_mismatch,requested_by,evaluated_at,updated_at')
      .eq('workspace_id', workspaceId).limit(5000);
    if (flowId) query = query.eq('flow_id', flowId);
    const { data, error } = await query;
    if (error) throw translatedError(error);
    return (data || []).map(mapResumeMatch);
  }
  // The points the AI took from the published description of a job (read only), or null before the first evaluation.
  async function getResumeMatchPoints(flowCloudId) {
    await requireSession();
    const { data, error } = await client.from('resume_match_criteria').select('points,updated_at').eq('flow_id', flowCloudId).maybeSingle();
    if (error) throw translatedError(error);
    return data ? { points: Array.isArray(data.points) ? data.points.map(String) : [], updatedAt: data.updated_at || null } : null;
  }
  // Evaluates one application again (spends AI credits). Resolves to the new match; a refusal rejects with an error whose `code` says which
  // (no_criteria, no_plan, ai_disabled, no_credits, busy, ai_unavailable, network).
  async function redoResumeMatch(applicantId) {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(RESUME_MATCH_FUNCTION, { method: 'POST', headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ action: 'redo', applicantId }) });
    } catch (_) { const error = new Error(t('Could not reach the AI. Check your connection and try again.')); error.code = 'network'; throw error; }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* the code below covers it */ }
    if (!result.ok) { const error = new Error(payload.error ? t(payload.error) : t('The AI could not answer right now. Try again in a moment.')); error.code = payload.code || 'ai_unavailable'; throw error; }
    return payload.match ? mapResumeMatch({ ...payload.match, applicant_id: payload.match.applicantId, skip_reason: payload.match.skipReason, resume_name_mismatch: payload.match.nameMismatch, requested_by: payload.match.requestedBy, evaluated_at: payload.match.evaluatedAt }) : null;
  }
  const mapAiInterview = row => ({
    id: row.id, workspaceId: row.workspace_id, flowId: row.flow_id, email: row.candidate_email, applicantId: row.applicant_id || null,
    state: row.state, blockedReason: row.blocked_reason || null, sendAt: row.send_at, impression: row.impression || null,
    evaluationReady: Boolean(row.evaluation_ready), completedAt: row.completed_at || null, createdAt: row.created_at, updatedAt: row.updated_at || null
  });
  // The state of the AI interviews of the candidates this person may review (the database policy decides which). Newest first.
  async function listAiInterviews(workspaceId, flowId = '') {
    await requireSession();
    let query = client.from('ai_interviews').select('id,workspace_id,flow_id,candidate_email,applicant_id,state,blocked_reason,send_at,impression,evaluation_ready,completed_at,created_at,updated_at')
      .eq('workspace_id', workspaceId).order('created_at', { ascending: false }).limit(2000);
    if (flowId) query = query.eq('flow_id', flowId);
    const { data, error } = await query;
    if (error) throw translatedError(error);
    return (data || []).map(mapAiInterview);
  }
  // One call to the checked server function: status (live from Witcher), resend, cancel, reevaluate, retry. The browser never talks to Witcher.
  async function callAiInterview(body) {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(AI_INTERVIEW_FUNCTION, { method: 'POST', headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) });
    } catch (_) { throw new Error(t('Could not reach the interview service. Check your connection and try again.')); }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) { const error = new Error(payload.error ? t(payload.error) : t('The interview service could not complete this request.')); error.code = payload.code || null; error.retryAt = payload.retryAt || null; throw translatedError(error); }
    return payload;
  }
  // Asks the AI for ONE interview question from the job description, different from the questions already in the field. Resolves to
  // { generated: true, question } or { generated: false, reason: 'insufficient' | 'similar' }; a real problem rejects with an error whose `code` says which.
  async function generateInterviewQuestion({ workspaceId, flowId, jobTitle, description, existing }) {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(AI_QUESTIONS_FUNCTION, { method: 'POST', headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ workspaceId, ...(flowId ? { flowId } : {}), jobTitle: String(jobTitle || ''), description: String(description || ''), existing: Array.isArray(existing) ? existing : [] }) });
    } catch (_) { const error = new Error('network'); error.code = 'network'; throw translatedError(error); }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* the code below covers it */ }
    if (!result.ok) { const error = new Error(payload.error ? t(payload.error) : t('The AI could not answer.')); error.code = payload.code || 'ai_unavailable'; throw translatedError(error); }
    return payload;
  }
  // `purpose` "export" is the candidate data export, the one place that still reads the transcript on the free plan.
  async function getAiInterviewStatus(flowId, email, purpose) {
    const payload = await callAiInterview({ action: 'status', flowId, email, ...(purpose ? { purpose } : {}) });
    return { interview: payload.interview ? { id: payload.interview.id, flowId: payload.interview.flowId, email: payload.interview.email, state: payload.interview.state, blockedReason: payload.interview.blockedReason || null, sendAt: payload.interview.sendAt, impression: payload.interview.impression || null, evaluationReady: Boolean(payload.interview.evaluationReady), completedAt: payload.interview.completedAt || null, createdAt: payload.interview.createdAt || null, cancelReason: payload.interview.cancelReason || null } : null, live: payload.live || null, liveError: payload.liveError || '', locked: Boolean(payload.locked) };
  }
  const aiInterviewAction = (action, aiInterviewId) => callAiInterview({ action, aiInterviewId });
  // AI credits (plano-creditos-ia.md): what any member of the workspace may read: the limit, what was used, the owner's switches and what may be used now. Numbers only.
  async function getAiCreditSummary(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('get_ai_credit_summary', { p_workspace_id: workspaceId || currentWorkspaceId });
    if (error) throw translatedError(error);
    return data || null;
  }
  // The owner's AI switches (only the owner may change them; the database checks). Returns the switches as saved.
  async function setAiSettings(workspaceId, patch) {
    await requireSession();
    const { data, error } = await client.rpc('set_ai_settings', { p_workspace_id: workspaceId || currentWorkspaceId, p_patch: patch });
    if (error) throw translatedError(error);
    return data;
  }
  // Session timeout of a workspace (2026-12-03): { idleTimeoutMinutes: 30..720, or null = never }. Everyone in the workspace reads it; only the owner writes it (the database checks).
  async function getSessionSettings(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('get_session_settings', { p_workspace_id: workspaceId || currentWorkspaceId });
    if (error) throw translatedError(error);
    return data;
  }
  async function setSessionSettings(workspaceId, idleMinutes) {
    await requireSession();
    const { data, error } = await client.rpc('set_session_settings', { p_workspace_id: workspaceId || currentWorkspaceId, p_idle_minutes: idleMinutes });
    if (error) throw translatedError(error);
    return data;
  }
  // Where the AI credits of the running period went (the owner only; the database checks): one row per use, newest first. Credits only.
  async function getAiUsageHistory(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('get_ai_usage_history', { p_workspace_id: workspaceId || currentWorkspaceId });
    if (error) throw translatedError(error);
    return data || { periodStart: null, periodEnd: null, rows: [] };
  }
  // Bell notices for finished interviews (one per interview and person; each person marks it seen on their own).
  async function listAiInterviewNotices(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('get_ai_interview_notices', { p_workspace_id: workspaceId });
    if (error) throw translatedError(error);
    return (data || []).map(row => ({ id: row.ai_interview_id, flowId: row.flow_id, jobTitle: row.job_title, companyName: row.company_name, candidateName: row.candidate_name, candidateEmail: row.candidate_email, impression: row.impression || null, completedAt: row.completed_at }));
  }
  async function markAiInterviewNoticeSeen(aiInterviewId) {
    await requireSession();
    const { error } = await client.rpc('mark_ai_interview_notice_seen', { p_ai_interview_id: aiInterviewId });
    if (error) throw translatedError(error);
  }
  // ---- Human interviews (the Interview column): the browser reads the rows (database policy); every change goes through the checked
  // `interviews` function (schedule, edit, cancel, re-send, start another round). ----
  const INTERVIEWS_FUNCTION = `${config.url.replace(/\/$/, '')}/functions/v1/interviews`;
  const mapInterview = row => ({
    id: row.id, workspaceId: row.workspace_id, flowId: row.flow_id, email: row.candidate_email, applicantId: row.applicant_id || null,
    state: row.state, kind: row.kind || null, localStart: row.local_start ? String(row.local_start).slice(0, 16).replace(' ', 'T') : null, timeZone: row.time_zone || null,
    startsAt: row.starts_at || null, durationMinutes: row.duration_minutes || null, meetingLink: row.meeting_link || null, address: row.address || null, notes: row.notes || null,
    sequence: row.sequence || 0, responseNote: row.response_note || null, proposedTimes: Array.isArray(row.proposed_times) ? row.proposed_times : [],
    invitedAt: row.invited_at || null, respondedAt: row.responded_at || null, createdAt: row.created_at, updatedAt: row.updated_at || null,
    responsibleIds: Array.isArray(row.responsible_user_ids) ? row.responsible_user_ids : [],
    resultReason: row.result_reason || null, resultImpression: row.result_impression || null, resultRecommended: typeof row.result_recommended === 'boolean' ? row.result_recommended : null,
    resultNotes: row.result_notes || null, resultAt: row.result_at || null, resultBy: row.result_by || null,
    roomOpenedAt: row.room_opened_at || null,
    transcriptionEnabled: row.transcription_enabled !== false, minutesEnabled: row.minutes_enabled !== false, transcriptionRefusedAt: row.transcription_refused_at || null, teamMeetingLink: row.team_meeting_link || null
  });
  // Transcript and minutes of the Nellio meeting room of some interviews (team only; the database policy decides). Phase 3 of plano-reunioes.md.
  async function listMeetingTranscripts(interviewIds) {
    await requireSession();
    const ids = [...new Set((interviewIds || []).filter(Boolean))];
    if (!ids.length) return new Map();
    const { data, error } = await client.from('meeting_transcripts').select('interview_id,state,ended_at,transcript,minutes,processed_at,updated_at').in('interview_id', ids);
    if (error) throw translatedError(error);
    return new Map((data || []).map(row => [row.interview_id, { state: row.state, endedAt: row.ended_at || null, transcript: Array.isArray(row.transcript) ? row.transcript : [], minutes: row.minutes || '', processedAt: row.processed_at || null }]));
  }
  // The interviews of the candidates this person may review (the database policy decides which). Newest first.
  async function listCandidateInterviews(workspaceId, flowId = '') {
    await requireSession();
    let query = client.from('candidate_interviews').select('id,workspace_id,flow_id,candidate_email,applicant_id,state,kind,local_start,time_zone,starts_at,duration_minutes,meeting_link,address,notes,sequence,response_note,proposed_times,invited_at,responded_at,created_at,updated_at,responsible_user_ids,result_reason,result_impression,result_recommended,result_notes,result_at,result_by,room_opened_at,transcription_enabled,minutes_enabled,transcription_refused_at,team_meeting_link')
      .eq('workspace_id', workspaceId).order('created_at', { ascending: false }).limit(2000);
    if (flowId) query = query.eq('flow_id', flowId);
    const { data, error } = await query;
    if (error) throw translatedError(error);
    return (data || []).map(mapInterview);
  }
  async function listCandidateInterviewEvents(interviewId) {
    await requireSession();
    const { data, error } = await client.from('candidate_interview_events').select('id,kind,actor,actor_user_id,data,created_at').eq('interview_id', interviewId).order('created_at', { ascending: true }).limit(200);
    if (error) throw translatedError(error);
    return (data || []).map(row => ({ id: row.id, kind: row.kind, actor: row.actor, actorUserId: row.actor_user_id || null, data: row.data || {}, createdAt: row.created_at }));
  }
  // The names of the candidates of some interviews (by application id): a light read for the Interviews page (the Applicants list is not loaded there).
  async function listInterviewCandidateNames(workspaceId, applicantIds) {
    await requireSession();
    const ids = [...new Set((applicantIds || []).filter(Boolean))];
    const names = {};
    for (let index = 0; index < ids.length; index += 100) {
      const { data, error } = await client.from('applicants').select('id,candidate_name').eq('workspace_id', workspaceId).in('id', ids.slice(index, index + 100));
      if (error) throw translatedError(error);
      for (const row of data || []) names[row.id] = row.candidate_name || '';
    }
    return names;
  }
  async function callInterviews(body) {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(INTERVIEWS_FUNCTION, { method: 'POST', headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) });
    } catch (_) { throw new Error(t('Could not reach the interview service. Check your connection and try again.')); }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('Something went wrong. Please try again.'));
    return payload;
  }
  const scheduleInterview = async (interviewId, form) => { const payload = await callInterviews({ action: 'schedule', interviewId, ...form }); return { ...payload, interview: mapInterviewResult(payload.interview) }; };
  // Registers how an interview went (once), and corrects it afterwards. The same checked function does both.
  const finalizeInterview = async (interviewId, form) => mapInterviewResult((await callInterviews({ action: 'finalize', interviewId, ...form })).interview);
  const correctInterviewResult = async (interviewId, form) => mapInterviewResult((await callInterviews({ action: 'correctResult', interviewId, ...form })).interview);
  // The empty row of a new round, when the window is closed without sending an invitation.
  const discardInterviewRound = interviewId => callInterviews({ action: 'discardRound', interviewId });
  const cancelInterview = interviewId => callInterviews({ action: 'cancel', interviewId });
  const resendInterview = interviewId => callInterviews({ action: 'resend', interviewId });
  // A new round for a candidate whose earlier interview is over or was cancelled: the function makes a waiting row, ready to be scheduled.
  // Only the responsible people change (no e-mail to the candidate); the history of the interview says who did it.
  async function setInterviewResponsibles(interviewId, responsibleIds) { const payload = await callInterviews({ action: 'setResponsibles', interviewId, responsibleIds }); return mapInterviewResult(payload.interview); }
  // Nellio meeting rooms (plano-reunioes.md, Phase 2). Turned on per backend: only a config with meetings: true shows the button
  // (the local staging config does; production's committed config does not until the rooms are released there).
  const MEETINGS_FUNCTION = `${config.url.replace(/\/$/, '')}/functions/v1/meetings`;
  const meetingsEnabled = config.meetings === true;
  async function createMeetingRoom(interviewId) {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(MEETINGS_FUNCTION, { method: 'POST', headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ action: 'create', interviewId }) });
    } catch (_) { throw new Error(t('Could not reach the meeting service. Check your connection and try again.')); }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok || !payload.link) throw new Error(payload.error ? t(payload.error) : t('Something went wrong. Please try again.'));
    return payload.link;
  }
  async function startInterviewRound(flowId, email) { const payload = await callInterviews({ action: 'newRound', flowId, email }); return mapInterviewResult(payload.interview); }
  // The function answers with its own field names (camelCase); the window wants the same shape as the rows read from the database.
  const mapInterviewResult = row => row ? ({ id: row.id, workspaceId: row.workspaceId || null, flowId: row.flowId, email: row.email, state: row.state, kind: row.kind || null, localStart: row.localStart || null, timeZone: row.timeZone || null, startsAt: row.startsAt || null, durationMinutes: row.durationMinutes || null, meetingLink: row.meetingLink || null, address: row.address || null, notes: row.notes || null, sequence: row.sequence || 0, responseNote: row.responseNote || null, proposedTimes: row.proposedTimes || [], responsibleIds: row.responsibleIds || [], resultReason: row.resultReason || null, resultImpression: row.resultImpression || null, resultRecommended: typeof row.resultRecommended === 'boolean' ? row.resultRecommended : null, resultNotes: row.resultNotes || null, resultAt: row.resultAt || null, resultBy: row.resultBy || null, roomOpenedAt: row.roomOpenedAt || null, transcriptionEnabled: row.transcriptionEnabled !== false, minutesEnabled: row.minutesEnabled !== false, teamMeetingLink: row.teamMeetingLink || null }) : null;
  // Bell notices: a candidate answered an interview invitation (one per interview and answer; each person marks it seen on their own).
  async function listCandidateInterviewNotices(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('get_candidate_interview_notices', { p_workspace_id: workspaceId });
    if (error) throw translatedError(error);
    return (data || []).map(row => ({ id: row.interview_id, flowId: row.flow_id, jobTitle: row.job_title, companyName: row.company_name, candidateName: row.candidate_name, candidateEmail: row.candidate_email, state: row.state, startsAt: row.starts_at, noticeAt: row.notice_at }));
  }
  async function markCandidateInterviewNoticeSeen(interviewId) {
    await requireSession();
    const { error } = await client.rpc('mark_candidate_interview_notice_seen', { p_interview_id: interviewId });
    if (error) throw translatedError(error);
  }
  // ---- Culture fit (plano-fit-cultural.md): the browser reads the tests, the company cultures and the invitations (database policies);
  // every change goes through the checked `culture-test` function. The internal correlation and the answers never reach the browser. ----
  const CULTURE_FUNCTION = `${config.url.replace(/\/$/, '')}/functions/v1/culture-test`;
  const mapCultureTest = row => ({
    id: row.id, flowId: row.flow_id, email: row.candidate_email, applicantId: row.applicant_id || null, companyId: row.company_id || null, state: row.state,
    blockedReason: row.blocked_reason || null, result: row.result || null, fitLevel: row.fit_level || null, reusedFromCompletedAt: row.reused_from_completed_at || null, language: row.language || null, sentBy: row.sent_by || null,
    invitedAt: row.invited_at || null, reminderAt: row.reminder_at || null, startedAt: row.started_at || null, completedAt: row.completed_at || null,
    expiresAt: row.expires_at || null, createdAt: row.created_at || null
  });
  const fromCultureResult = row => row ? ({
    id: row.id, flowId: row.flowId, email: row.email, applicantId: row.applicantId || null, companyId: row.companyId || null, state: row.state, blockedReason: row.blockedReason || null,
    result: row.result || null, fitLevel: row.fitLevel || null, reusedFromCompletedAt: row.reusedFromCompletedAt || null, language: row.language || null, sentBy: null, invitedAt: row.invitedAt || null, reminderAt: row.reminderAt || null,
    startedAt: row.startedAt || null, completedAt: row.completedAt || null, expiresAt: row.expiresAt || null, createdAt: row.createdAt || null
  }) : null;
  async function listCultureTests(workspaceId, flowId = '') {
    await requireSession();
    let query = client.from('culture_tests').select('id,flow_id,candidate_email,applicant_id,company_id,state,blocked_reason,result,fit_level,reused_from_completed_at,language,sent_by,invited_at,reminder_at,started_at,completed_at,expires_at,created_at')
      .eq('workspace_id', workspaceId).order('created_at', { ascending: true }).limit(5000);
    if (flowId) query = query.eq('flow_id', flowId);
    const { data, error } = await query;
    if (error) throw translatedError(error);
    return (data || []).map(mapCultureTest);
  }
  async function listCultureTestEvents(testIds) {
    await requireSession();
    const ids = [...new Set((testIds || []).filter(Boolean))];
    const out = [];
    for (let index = 0; index < ids.length; index += 100) {
      const { data, error } = await client.from('culture_test_events').select('id,test_id,kind,actor,actor_user_id,data,created_at').in('test_id', ids.slice(index, index + 100)).order('created_at', { ascending: true });
      if (error) throw translatedError(error);
      for (const row of data || []) out.push({ id: row.id, testId: row.test_id, kind: row.kind, actor: row.actor, actorUserId: row.actor_user_id || null, data: row.data || {}, createdAt: row.created_at });
    }
    return out;
  }
  const mapCultureProfile = row => ({ companyId: row.company_id, dimensions: row.dimensions || {}, scores: row.scores || {}, answeredByName: row.answered_by_name || '', answeredByRole: row.answered_by_role || '', answeredByEmail: row.answered_by_email || '', answeredByUserId: row.answered_by_user_id || null, answeredAt: row.answered_at });
  async function listCultureProfiles(workspaceId) {
    await requireSession();
    const { data, error } = await client.from('culture_profiles').select('company_id,dimensions,scores,answered_by_name,answered_by_role,answered_by_email,answered_by_user_id,answered_at').eq('workspace_id', workspaceId);
    if (error) throw translatedError(error);
    return (data || []).map(mapCultureProfile);
  }
  // Automatic rejection e-mail (owner decisions 2026-12-17): the switch and text of each company (people who manage companies read them),
  // and the e-mails waiting, sent or cancelled of each candidate (people who review candidates read them).
  const mapRejectionSetting = row => ({ companyId: row.company_id || row.companyId, enabled: row.enabled === true, customBody: row.custom_body ?? row.customBody ?? null, updatedAt: row.updated_at || row.updatedAt || null });
  async function listCompanyRejectionSettings(workspaceId) {
    await requireSession();
    const { data, error } = await client.from('company_rejection_settings').select('company_id,enabled,custom_body,updated_at').eq('workspace_id', workspaceId);
    if (error) throw translatedError(error);
    return (data || []).map(mapRejectionSetting);
  }
  // body: the text (null keeps the saved one); resetBody: back to the default text of each job's language.
  // Company career page (2026-12-18, plano-pagina-carreira.md): nellio.app/careers?c=<slug>, on or off per company (paid plans).
  function careerPageUrl(slug) {
    const url = new URL('careers', window.location.href);
    url.hash = '';
    url.search = `?c=${encodeURIComponent(slug)}`;
    return url.href;
  }
  async function setCompanyCareerPage(companyId, enabled) {
    await requireSession();
    const { data, error } = await client.rpc('set_company_career_page', { p_company_id: companyId, p_enabled: enabled === true });
    if (error) throw translatedError(error);
    return { careerSlug: data?.slug || '', careerEnabled: data?.enabled === true };
  }
  // Public: anyone can read a career page (null = not available; { redirect } = an old link of the company).
  async function getCareerPage(slug) {
    const { data, error } = await client.rpc('get_career_page', { p_slug: String(slug || '').slice(0, 80) });
    if (error) throw translatedError(error);
    return data || null;
  }

  async function setCompanyRejectionEmail(companyId, enabled, body, resetBody = false) {
    await requireSession();
    const { data, error } = await client.rpc('set_company_rejection_email', { p_company_id: companyId, p_enabled: enabled === true, p_body: body ?? null, p_reset_body: resetBody === true });
    if (error) throw translatedError(error);
    return mapRejectionSetting(data || {});
  }
  const mapRejectionEmail = row => ({ id: row.id, flowId: row.flow_id, email: row.candidate_email, companyId: row.company_id || null, state: row.state, cancelReason: row.cancel_reason || null, cancelledBy: row.cancelled_by || null, cancelledAt: row.cancelled_at || null, sendAt: row.send_at, sentAt: row.sent_at || null, createdAt: row.created_at });
  async function listRejectionEmails(workspaceId, flowId = '') {
    await requireSession();
    let query = client.from('rejection_emails').select('id,flow_id,candidate_email,company_id,state,cancel_reason,cancelled_by,cancelled_at,send_at,sent_at,created_at')
      .eq('workspace_id', workspaceId).order('created_at', { ascending: true }).limit(5000);
    if (flowId) query = query.eq('flow_id', flowId);
    const { data, error } = await query;
    if (error) throw translatedError(error);
    return (data || []).map(mapRejectionEmail);
  }
  // Cancels waiting rejection e-mails; returns how many were cancelled.
  async function cancelRejectionEmails(ids) {
    await requireSession();
    const list = [...new Set((ids || []).filter(Boolean))];
    if (!list.length) return 0;
    const { data, error } = await client.rpc('cancel_rejection_emails', { p_ids: list });
    if (error) throw translatedError(error);
    return Number(data) || 0;
  }
  // New-candidate e-mails (Notifications page): the signed-in person's choice for one workspace ('daily', 'instant' or 'off').
  async function getNewCandidateEmailSetting(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('get_new_candidate_email_setting', { p_workspace_id: workspaceId });
    if (error) throw translatedError(error);
    return data || 'daily';
  }
  async function setNewCandidateEmailSetting(workspaceId, mode) {
    await requireSession();
    const { data, error } = await client.rpc('set_new_candidate_email_setting', { p_workspace_id: workspaceId, p_mode: mode });
    if (error) throw translatedError(error);
    return data;
  }
  // The browser's time zone, so the daily summary arrives at 8 AM for this person. Sent once per page load; failures are ignored.
  let timeZoneSent = false;
  async function sendMyTimeZone() {
    if (timeZoneSent) return;
    let zone = '';
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) { return; }
    if (!zone || zone.length > 64) return;
    timeZoneSent = true;
    try { await client.rpc('set_my_time_zone', { p_time_zone: zone }); } catch (_) { timeZoneSent = false; }
  }
  // The new-candidate e-mail links to "#applicants=<job>&workspace=<id>": the workspace in the address is opened first.
  function workspaceFromAddress() {
    try { return new URLSearchParams(String(window.location.hash || '').replace(/^#/, '')).get('workspace') || ''; } catch (_) { return ''; }
  }
  const mapCultureRater = row => ({ id: row.id, companyId: row.company_id || row.companyId, name: row.name, email: row.email, state: row.state, roleTitle: row.role_title || row.roleTitle || '', invitedBy: row.invited_by || row.invitedBy || null, invitedAt: row.invited_at || row.invitedAt, completedAt: row.completed_at || row.completedAt || null, expiresAt: row.expires_at || row.expiresAt });
  // The open invitations (at most one per company). Only people who manage companies can read them.
  async function listCultureRaters(workspaceId) {
    await requireSession();
    const { data, error } = await client.from('culture_raters').select('id,company_id,name,email,state,role_title,invited_by,invited_at,completed_at,expires_at').eq('workspace_id', workspaceId).in('state', ['invited', 'started']);
    if (error) throw translatedError(error);
    return (data || []).map(mapCultureRater);
  }
  async function callCulture(body) {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(CULTURE_FUNCTION, { method: 'POST', headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) });
    } catch (_) { throw new Error(t('Could not reach the server. Check your connection and try again.')); }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('Something went wrong. Please try again.'));
    return payload;
  }
  const resendCultureTest = async testId => fromCultureResult((await callCulture({ action: 'resend', testId })).test);
  const cancelCultureTest = async testId => fromCultureResult((await callCulture({ action: 'cancel', testId })).test);
  async function inviteCultureRater(companyId, form) {
    const payload = await callCulture({ action: 'inviteRater', companyId, name: form.name, email: form.email, message: form.message || '' });
    return { rater: mapCultureRater(payload.rater), emailSent: payload.emailSent !== false, warning: payload.warning ? t(payload.warning) : '' };
  }
  const resendCultureRater = async raterId => mapCultureRater((await callCulture({ action: 'resendRater', raterId })).rater);
  const cancelCultureRater = raterId => callCulture({ action: 'cancelRater', raterId });
  async function answerCompanyCulture(companyId, answers, roleTitle) {
    const payload = await callCulture({ action: 'answerNow', companyId, answers, roleTitle: roleTitle || '' });
    return payload.profile ? mapCultureProfile(payload.profile) : null;
  }
  // The switch of a job (people who can edit jobs). Live: never an unpublished change.
  async function listCultureTestNotices(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('get_culture_test_notices', { p_workspace_id: workspaceId });
    if (error) throw translatedError(error);
    return (data || []).map(row => ({ id: row.test_id, flowId: row.flow_id, jobTitle: row.job_title, companyName: row.company_name, candidateName: row.candidate_name, candidateEmail: row.candidate_email, fitLevel: row.fit_level || null, noticeAt: row.notice_at }));
  }
  async function markCultureTestNoticeSeen(testId) {
    await requireSession();
    const { error } = await client.rpc('mark_culture_test_notice_seen', { p_test_id: testId });
    if (error) throw translatedError(error);
  }
  // ---- Behavioral profile (plano-teste-comportamental.md): the browser reads the tests and their history (database policies); every change goes
  // through the checked `behavior-test` function. The answers, the candidate's Nellio profile and the order of the pairs never reach the browser. ----
  const BEHAVIOR_FUNCTION = `${config.url.replace(/\/$/, '')}/functions/v1/behavior-test`;
  const mapBehaviorTest = row => ({
    id: row.id, flowId: row.flow_id ?? row.flowId, email: row.candidate_email ?? row.email, applicantId: row.applicant_id ?? row.applicantId ?? null, state: row.state,
    blockedReason: row.blocked_reason ?? row.blockedReason ?? null, result: row.result || null, reusedFromCompletedAt: row.reused_from_completed_at ?? row.reusedFromCompletedAt ?? null,
    language: row.language || null, invitedAt: row.invited_at ?? row.invitedAt ?? null, reminderAt: row.reminder_at ?? row.reminderAt ?? null,
    startedAt: row.started_at ?? row.startedAt ?? null, completedAt: row.completed_at ?? row.completedAt ?? null, expiresAt: row.expires_at ?? row.expiresAt ?? null,
    createdAt: row.created_at ?? row.createdAt ?? null
  });
  async function listBehaviorTests(workspaceId, flowId = '') {
    await requireSession();
    let query = client.from('behavior_tests').select('id,flow_id,candidate_email,applicant_id,state,blocked_reason,result,reused_from_completed_at,language,invited_at,reminder_at,started_at,completed_at,expires_at,created_at')
      .eq('workspace_id', workspaceId).order('created_at', { ascending: true }).limit(5000);
    if (flowId) query = query.eq('flow_id', flowId);
    const { data, error } = await query;
    if (error) throw translatedError(error);
    return (data || []).map(mapBehaviorTest);
  }
  async function listBehaviorTestEvents(testIds) {
    await requireSession();
    const ids = [...new Set((testIds || []).filter(Boolean))];
    const out = [];
    for (let index = 0; index < ids.length; index += 100) {
      const { data, error } = await client.from('behavior_test_events').select('id,test_id,kind,actor,actor_user_id,data,created_at').in('test_id', ids.slice(index, index + 100)).order('created_at', { ascending: true });
      if (error) throw translatedError(error);
      for (const row of data || []) out.push({ id: row.id, testId: row.test_id, kind: row.kind, actor: row.actor, actorUserId: row.actor_user_id || null, data: row.data || {}, createdAt: row.created_at });
    }
    return out;
  }
  async function callBehavior(body) {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(BEHAVIOR_FUNCTION, { method: 'POST', headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) });
    } catch (_) { throw new Error(t('Could not reach the server. Check your connection and try again.')); }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('Something went wrong. Please try again.'));
    return payload;
  }
  const resendBehaviorTest = async testId => mapBehaviorTest((await callBehavior({ action: 'resend', testId })).test);
  const cancelBehaviorTest = async testId => mapBehaviorTest((await callBehavior({ action: 'cancel', testId })).test);
  async function listBehaviorTestNotices(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('get_behavior_test_notices', { p_workspace_id: workspaceId });
    if (error) throw translatedError(error);
    return (data || []).map(row => ({ id: row.test_id, flowId: row.flow_id, jobTitle: row.job_title, companyName: row.company_name, candidateName: row.candidate_name, candidateEmail: row.candidate_email, reused: row.reused === true, noticeAt: row.notice_at }));
  }
  async function markBehaviorTestNoticeSeen(testId) {
    await requireSession();
    const { error } = await client.rpc('mark_behavior_test_notice_seen', { p_test_id: testId });
    if (error) throw translatedError(error);
  }
  // Everything the person was notified about in the last 30 days, seen or not (the "All notifications" page). The day boundaries are the person's own.
  async function listNotificationHistory(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('get_notification_history', { p_workspace_id: workspaceId, p_utc_offset_minutes: -new Date().getTimezoneOffset() });
    if (error) throw translatedError(error);
    return (data || []).map(row => ({
      kind: row.kind, at: row.event_at, seen: Boolean(row.seen), flowId: row.flow_id, jobTitle: row.job_title || '', companyName: row.company_name || '',
      candidateName: row.candidate_name || '', candidateEmail: row.candidate_email || '', newCount: Number(row.new_count) || 0, authorName: row.author_name || '',
      impression: row.impression || null, id: row.ref_id || null, state: row.state || null
    }));
  }
  async function listFlowNotifications(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('get_flow_notifications', { p_workspace_id: workspaceId });
    if (error) throw translatedError(error);
    return (data || []).map(row => ({ flowId: row.flow_id, jobTitle: row.job_title, companyName: row.company_name, newCount: row.new_count, latestAt: row.latest_at }));
  }
  async function markFlowNotificationSeen(flowId) {
    await requireSession();
    const { error } = await client.rpc('mark_flow_notification_seen', { p_flow_id: flowId });
    if (error) throw translatedError(error);
  }
  async function listTeamOverview(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('list_team_overview', { p_workspace_id: workspaceId });
    if (error) throw translatedError(error);
    return (data || []).map(row => ({ userId: row.user_id, email: row.email, isOwner: Boolean(row.is_owner), can_flows: row.can_flows, can_applicants: row.can_applicants, can_manage_team: row.can_manage_team, can_customize_stages: row.can_customize_stages, can_view_reports: row.can_view_reports, can_diversity: row.can_diversity, can_workflows: row.can_workflows, can_manage_companies: row.can_manage_companies, memberSince: row.member_since, firstName: row.first_name || '', lastName: row.last_name || '' }));
  }
  // Internal team comments: one list per candidate (same job + same e-mail address, so repeat applications share it).
  const mapComment = row => ({ id: row.id, authorId: row.author_id || null, authorName: row.author_name, body: row.body, createdAt: row.created_at, mentions: Array.isArray(row.mentions) ? row.mentions.map(item => ({ userId: item.userId, name: String(item.name || '') })) : [], kind: row.kind === 'referral' ? 'referral' : 'comment', referrerName: row.referrer_name || '', referrerEmail: row.referrer_email || '' });
  async function listApplicantComments(flowId, email) {
    await requireSession();
    const { data, error } = await client.from('applicant_comments').select('id,author_id,author_name,body,created_at,mentions,kind,referrer_name,referrer_email')
      .eq('flow_id', flowId).eq('candidate_email', String(email || '').trim().toLowerCase()).order('created_at', { ascending: true }).limit(500);
    if (error) throw translatedError(error);
    return (data || []).map(mapComment);
  }
  async function addApplicantComment(flowId, email, body, mentionedUserIds = []) {
    await requireSession();
    const text = String(body || '').trim();
    if (!text) throw new Error(t('Write a comment first.'));
    if (text.length > 2000) throw new Error(t('A comment can have at most 2000 characters.'));
    const { data, error } = await client.rpc('add_applicant_comment', { p_flow_id: flowId, p_candidate_email: email, p_body: text, p_mentions: mentionedUserIds });
    if (error) throw translatedError(error);
    return mapComment(data);
  }
  // Referral (2026-12-18): who referred the candidate, recorded by the team as a special comment. One per candidate.
  async function addApplicantReferral(flowId, email, referrerName, referrerEmail) {
    await requireSession();
    const name = String(referrerName || '').trim().replace(/\s+/g, ' ');
    const mail = String(referrerEmail || '').trim().toLowerCase();
    if (!name) throw new Error(t('Enter the name of the person who referred the candidate.'));
    if (name.length > 200) throw new Error(t('The name can have at most 200 characters.'));
    if (mail && (mail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail))) throw new Error(t('Enter a valid e-mail address for the person who referred the candidate.'));
    const { data, error } = await client.rpc('add_applicant_referral', { p_flow_id: flowId, p_candidate_email: email, p_referrer_name: name, p_referrer_email: mail || null });
    if (error) throw translatedError(error);
    return mapComment(data);
  }
  // The candidates (job + e-mail) of the workspace that have a referral, for the "Referral: Yes" line on the cards.
  async function listReferredCandidates(workspaceId, flowId = '') {
    await requireSession();
    let query = client.from('applicant_comments').select('flow_id,candidate_email').eq('workspace_id', workspaceId).eq('kind', 'referral').limit(5000);
    if (flowId) query = query.eq('flow_id', flowId);
    const { data, error } = await query;
    if (error) throw translatedError(error);
    return (data || []).map(row => ({ flowId: row.flow_id, email: String(row.candidate_email || '').toLowerCase() }));
  }
  // In-app notifications for @mentions: unseen mentions of the signed-in person, and "seen" when they open that candidate.
  async function listCommentMentions(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('get_comment_mentions', { p_workspace_id: workspaceId });
    if (error) throw translatedError(error);
    return (data || []).map(row => ({ commentId: row.comment_id, flowId: row.flow_id, candidateEmail: row.candidate_email, candidateName: row.candidate_name, jobTitle: row.job_title, authorName: row.author_name, createdAt: row.created_at }));
  }
  async function markCommentMentionsSeen(flowId, email) {
    await requireSession();
    const { error } = await client.rpc('mark_comment_mentions_seen', { p_flow_id: flowId, p_candidate_email: email });
    if (error) throw translatedError(error);
  }
  // Only the author or the workspace owner may delete; the database enforces it.
  async function deleteApplicantComment(commentId) {
    await requireSession();
    const { error } = await client.rpc('delete_applicant_comment', { p_comment_id: commentId });
    if (error) throw translatedError(error);
  }
  // Everything Pathway holds about the signed-in person (read by one checked database function).
  async function exportMyData() {
    await requireSession();
    const { data, error } = await client.rpc('export_my_data');
    if (error) throw translatedError(error);
    return data;
  }
  async function getMyProfile() {
    await requireSession();
    const { data: authData } = await client.auth.getSession();
    const userId = authData?.session?.user?.id;
    if (!userId) return null;
    const { data, error } = await client.from('profiles').select('first_name,last_name,ui_language').eq('user_id', userId).maybeSingle();
    if (error) throw translatedError(error);
    return data ? { firstName: data.first_name, lastName: data.last_name, uiLanguage: data.ui_language || null } : null;
  }
  // Interface language of the signed-in person: 'en', 'pt-BR', 'es', or null (follow the browser).
  async function updateMyLanguage(code) {
    await requireSession();
    const value = code ? String(code) : null;
    if (value !== null && !['en', 'pt-BR', 'es'].includes(value)) throw new Error(t('This language is not available.'));
    const { data: authData } = await client.auth.getSession();
    const userId = authData?.session?.user?.id;
    const { data, error } = await client.from('profiles').update({ ui_language: value }).eq('user_id', userId).select('ui_language').maybeSingle();
    if (error) throw translatedError(error);
    if (!data) throw new Error(t('Could not save your language. Please refresh and try again.'));
    return data.ui_language || null;
  }
  // Keeps a copy of the interface language in the sign-in account (user metadata), because the e-mails of Supabase Auth (password reset) can only read
  // that, not the profile. Called when the app opens and when the language is changed. Never blocks or fails the app.
  async function syncAuthLanguage(code) {
    try {
      if (!['en', 'pt-BR', 'es'].includes(code)) return;
      const { data: authData } = await client.auth.getSession();
      const user = authData?.session?.user;
      if (!user || (user.user_metadata && user.user_metadata.ui_language === code)) return;
      await client.auth.updateUser({ data: { ui_language: code } });
    } catch (_) { /* the e-mails fall back to the three languages together */ }
  }
  async function updateMyProfile(firstName, lastName) {
    await requireSession();
    const first = String(firstName || '').replace(/\s+/g, ' ').trim();
    const last = String(lastName || '').replace(/\s+/g, ' ').trim();
    if (!first || !last) throw new Error(t('Enter your first and last name.'));
    if (first.length > 60 || last.length > 60) throw new Error(t('Each name can have at most 60 characters.'));
    const { data: authData } = await client.auth.getSession();
    const userId = authData?.session?.user?.id;
    const { data, error } = await client.from('profiles').update({ first_name: first, last_name: last }).eq('user_id', userId).select('first_name,last_name,ui_language').maybeSingle();
    if (error) throw translatedError(error);
    if (!data) throw new Error(t('Could not save your name. Please refresh and try again.'));
    return { firstName: data.first_name, lastName: data.last_name, uiLanguage: data.ui_language || null };
  }
  async function getFlowResponsibles(flowId) {
    await requireSession();
    const { data, error } = await client.rpc('get_flow_responsibles', { p_flow_id: flowId });
    if (error) throw translatedError(error);
    return { everyone: Boolean(data?.everyone), people: Array.isArray(data?.people) ? data.people.map(person => ({ email: String(person.email || ''), isOwner: Boolean(person.isOwner), firstName: String(person.firstName || ''), lastName: String(person.lastName || '') })) : [] };
  }
  async function listTeam() { return callTeam({ action: 'listTeam' }); }
  async function acceptTeamInvitation(token) { return callTeam({ action: 'acceptInvitation', token }); }
  async function acceptPendingTeamInvitation() { return callTeam({ action: 'acceptPendingInvitation' }); }
  async function updateTeamMemberPermissions(memberId, permissions) { return callTeam({ action: 'updateMemberPermissions', memberId, permissions }); }
  async function updateTeamInvitationPermissions(invitationId, permissions) { return callTeam({ action: 'updateInvitationPermissions', invitationId, permissions }); }
  // Team invitations go by e-mail (owner, 2026-12-10): the server e-mails the link to the invitee and never returns it here.
  async function resendTeamInvitation(invitationId) { return callTeam({ action: 'resendInvitation', invitationId, appUrl: window.location.origin + window.location.pathname }); }
  async function revokeTeamInvitation(invitationId) { return callTeam({ action: 'revokeInvitation', invitationId }); }
  async function removeTeamMember(memberId) { return callTeam({ action: 'removeMember', memberId }); }
  async function leaveTeam(workspaceId = '') { return callTeam({ action: 'leaveTeam', ...(workspaceId ? { workspaceId } : {}) }); }

  // Scheduled deletion (plano-exclusao-agendada.md): deleting a workspace freezes it for 30 days; it can be restored from Settings until then.
  async function callBillingWorkspace(action, workspaceId, extra = {}) {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(BILLING_FUNCTION, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, workspaceId, ...extra })
      });
    } catch (_) {
      throw new Error(t('Could not reach the workspace service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('The workspace could not be changed. Try again.'));
    return payload;
  }
  async function scheduleWorkspaceDeletion(workspaceId) {
    const payload = await callBillingWorkspace('scheduleWorkspaceDeletion', workspaceId, { confirmed: true });
    if (!payload.scheduled) throw new Error(t('The workspace deletion was not confirmed. Refresh the page before retrying.'));
    return payload;
  }
  async function restoreWorkspace(workspaceId) {
    const payload = await callBillingWorkspace('restoreWorkspace', workspaceId);
    if (!payload.restored) throw new Error(t('The workspace could not be changed. Try again.'));
    return payload;
  }

  // Account deletion is confirmed by a code sent to the account's e-mail (owner decision, 2026-12-11), for every account.
  async function callDeleteAccount(body) {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(DELETE_ACCOUNT_FUNCTION, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
    } catch (_) {
      throw new Error(t('Could not reach the account service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    return { result, payload };
  }
  async function sendAccountDeletionCode() {
    const { result, payload } = await callDeleteAccount({ action: 'sendCode' });
    if (!result.ok || !payload.sent) throw new Error(payload.error ? t(payload.error) : t('The code e-mail could not be sent. Try again in a few minutes.'));
    return payload;
  }
  async function deleteAccount(code) {
    const clean = String(code || '').replace(/\D/g, '');
    if (clean.length !== 6) throw new Error(t('Enter the 6-digit code from the e-mail.'));
    const { result, payload } = await callDeleteAccount({ code: clean });
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('The account deletion could not be scheduled. Nothing was changed; try again.'));
    if (!payload.scheduled) throw new Error(t('The account deletion could not be scheduled. Nothing was changed; try again.'));
    // The server already blocked the account and ended its sessions (plano-exclusao-agendada.md, stage 3): this device forgets its own.
    try { await client.auth.signOut({ scope: 'local' }); } catch (_) { /* nothing left to end */ }
    return { scheduled: true, deletionAt: payload.deletion_at || '' };
  }
  // The account is blocked while it is scheduled for deletion, so restoring needs no session (function account-restore, JWT off).
  async function callAccountRestore(body) {
    let result;
    try {
      result = await fetch(ACCOUNT_RESTORE_FUNCTION, { method: 'POST', headers: { apikey: config.publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (_) {
      throw new Error(t('Could not reach the account service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    return { result, payload };
  }
  async function requestAccountRestoreLink(email) {
    const { result, payload } = await callAccountRestore({ action: 'requestLink', email: String(email || '').trim() });
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('The link could not be sent. Try again in a few minutes.'));
    return true;
  }
  async function restoreAccount(token) {
    const { result, payload } = await callAccountRestore({ action: 'restore', token: String(token || '') });
    if (!result.ok || !payload.restored) throw new Error(payload.error ? t(payload.error) : t('The account could not be restored. Try again.'));
    const names = (value) => (Array.isArray(value) ? value : []).map(name => String(name || '').trim()).filter(Boolean);
    return { email: payload.email || '', renewalFailed: payload.renewal === 'failed', planEnded: names(payload.planEnded), planChangeCancelled: names(payload.planChangeCancelled) };
  }

  async function createWorkspace(name) {
    await requireSession();
    const cleanName = String(name || '').trim().slice(0, 120);
    if (!cleanName) throw new Error(t('Enter a name for your workspace.'));
    const { data, error } = await client.rpc('create_workspace', { p_name: cleanName });
    if (error) throw translatedError(error);
    return data;
  }

  async function getSubscriptionState(workspaceId) {
    const session = await requireSession();
    const { data, error } = await client.from('workspace_subscriptions')
      .select('status,current_period_end,cancel_at_period_end,stripe_customer_id,stripe_subscription_id,plan')
      .eq('workspace_id', workspaceId).maybeSingle();
    if (error) throw translatedError(error);
    const currentPeriodEnd = data?.current_period_end ? Date.parse(data.current_period_end) : 0;
    if (!data) {
      const { data: membership, error: membershipError } = await client.from('workspace_members').select('id').eq('workspace_id', workspaceId).eq('user_id', session.user.id).maybeSingle();
      if (membershipError) throw membershipError;
      if (membership) {
        const team = await callTeam({ action: 'context', workspaceId });
        if (team.workspace?.id === workspaceId && team.isMember) {
          return { status: team.premiumActive ? 'active' : 'expired', currentPeriodEnd: null, cancelAtPeriodEnd: false, hasBillingHistory: false, active: Boolean(team.premiumActive), plan: team.plan || null };
        }
      }
    }
    return {
      status: data?.status || 'free',
      currentPeriodEnd: data?.current_period_end || null,
      cancelAtPeriodEnd: Boolean(data?.cancel_at_period_end),
      hasBillingHistory: Boolean(data?.stripe_customer_id && data?.stripe_subscription_id),
      active: data?.status === 'active' && currentPeriodEnd > Date.now(),
      plan: data?.plan || null
    };
  }

  // The plan being bought ('business' or 'agency'); the server decides the price from it.
  async function createCheckoutSession(plan) {
    const session = await requireSession();
    // The return from Stripe reopens the workspace being paid for: remember it now (best effort).
    if (currentWorkspaceId) { try { await callTeam({ action: 'setLastWorkspace', workspaceId: currentWorkspaceId }); } catch (_) { /* the checkout itself still works */ } }
    let result;
    try {
      result = await fetch(BILLING_FUNCTION, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: billingBody({ plan: plan === 'agency' ? 'agency' : 'business' })
      });
    } catch (_) {
      throw new Error(t('Could not reach the billing service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('The subscription checkout could not be started.'));
    if (!payload.client_secret) throw new Error(t('Stripe did not return a checkout form.'));
    return payload.client_secret;
  }

  async function createPaymentMethodUpdateSession() {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(BILLING_FUNCTION, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: billingBody({ action: 'createPaymentMethodUpdateSession', locale: window.PathwayI18n ? window.PathwayI18n.language : 'en' })
      });
    } catch (_) {
      throw new Error(t('Could not reach the billing service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('The secure payment method update could not be opened.'));
    if (typeof payload.url !== 'string') throw new Error(t('Stripe did not return a secure payment method update link.'));
    let portalUrl;
    try { portalUrl = new URL(payload.url); } catch (_) { throw new Error(t('Stripe returned an invalid billing portal link.')); }
    if (portalUrl.protocol !== 'https:' || portalUrl.hostname !== 'billing.stripe.com') {
      throw new Error(t('Stripe returned an unexpected billing portal domain.'));
    }
    return portalUrl.href;
  }

  async function getCurrentPaymentMethodSummary() {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(BILLING_FUNCTION, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: billingBody({ action: 'getPaymentMethodSummary' })
      });
    } catch (_) {
      throw new Error(t('Could not reach the billing service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('The current payment method could not be loaded.'));
    if (payload.payment_method == null) return null;
    const card = payload.payment_method;
    if (typeof card.brand !== 'string' || !/^\d{4}$/.test(card.last4) || !Number.isInteger(card.exp_month) || card.exp_month < 1 || card.exp_month > 12 || !Number.isInteger(card.exp_year) || card.exp_year < 2000) {
      throw new Error(t('Stripe returned incomplete payment method details.'));
    }
    return { brand: card.brand, last4: card.last4, expMonth: card.exp_month, expYear: card.exp_year };
  }

  async function listPaymentHistory(startingAfter = null) {
    const session = await requireSession();
    if (startingAfter != null && (typeof startingAfter !== 'string' || !/^in_[A-Za-z0-9]{1,64}$/.test(startingAfter))) {
      throw new Error(t('The invoice history cursor is invalid.'));
    }
    let result;
    try {
      result = await fetch(BILLING_FUNCTION, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: billingBody({ action: 'listPaymentHistory', ...(startingAfter ? { starting_after: startingAfter } : {}) })
      });
    } catch (_) {
      throw new Error(t('Could not reach the billing service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('Payment history could not be loaded.'));
    if (!Array.isArray(payload.invoices) || payload.invoices.length > 10 || typeof payload.has_more !== 'boolean') {
      throw new Error(t('Stripe returned an invalid invoice history page.'));
    }
    const allowedStatuses = new Set(['draft', 'open', 'paid', 'uncollectible', 'void']);
    const invoices = payload.invoices.map(invoice => {
      if (!invoice || typeof invoice.id !== 'string' || !/^in_[A-Za-z0-9]+$/.test(invoice.id)
        || typeof invoice.status !== 'string' || !allowedStatuses.has(invoice.status)
        || typeof invoice.currency !== 'string' || !/^[a-z]{3}$/.test(invoice.currency)
        || !Number.isSafeInteger(invoice.amount_minor) || !Number.isFinite(invoice.created_at)) {
        throw new Error(t('Stripe returned an invalid invoice record.'));
      }
      const safeUrl = value => {
        if (typeof value !== 'string') return null;
        let url;
        try { url = new URL(value); } catch (_) { return null; }
        return url.protocol === 'https:' && (url.hostname === 'stripe.com' || url.hostname.endsWith('.stripe.com')) ? url.href : null;
      };
      return {
        id: invoice.id,
        number: typeof invoice.number === 'string' ? invoice.number : null,
        billingReason: typeof invoice.billing_reason === 'string' ? invoice.billing_reason : 'manual',
        status: invoice.status,
        currency: invoice.currency,
        amountMinor: invoice.amount_minor,
        createdAt: invoice.created_at,
        paidAt: Number.isFinite(invoice.paid_at) ? invoice.paid_at : null,
        hostedInvoiceUrl: safeUrl(invoice.hosted_invoice_url),
        invoicePdf: safeUrl(invoice.invoice_pdf)
      };
    });
    if (payload.has_more && (typeof payload.next_after !== 'string' || !/^in_[A-Za-z0-9]+$/.test(payload.next_after))) {
      throw new Error(t('Stripe returned an invalid invoice history cursor.'));
    }
    return { invoices, hasMore: payload.has_more, nextAfter: payload.has_more ? payload.next_after : null };
  }

  async function syncPaymentMethodFromCustomer() {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(BILLING_FUNCTION, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: billingBody({ action: 'syncPaymentMethodFromCustomer' })
      });
    } catch (_) {
      throw new Error(t('Could not reach the billing service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('The updated payment method could not be applied to this subscription.'));
    if (payload.payment_method == null) throw new Error(t('Stripe did not confirm a card for this subscription.'));
    return payload.payment_method;
  }

  // The billing function with an action and the usual error handling (the server message is translated by its text).
  async function billingAction(body, fallbackMessage) {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(BILLING_FUNCTION, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: billingBody(body)
      });
    } catch (_) {
      throw new Error(t('Could not reach the billing service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t(fallbackMessage));
    return payload;
  }
  // Agency to Business, scheduled for the end of the period already paid (plano-planos.md, phase 4a). Nothing is deleted when it is scheduled.
  const scheduleDowngrade = keepCompanyId => billingAction({ action: 'scheduleDowngrade', keepCompanyId: keepCompanyId || '', confirmed: true }, 'The change to Business could not be scheduled.');
  const cancelDowngrade = () => billingAction({ action: 'cancelDowngrade' }, 'The scheduled change could not be cancelled.');
  // A Business workspace that still holds more than one company: delete the others after the person chose one. Call again until finished.
  const resolveCompanyLimit = keepCompanyId => billingAction({ action: 'resolveCompanyLimit', keepCompanyId, confirmed: true }, 'The companies could not be deleted.');
  // The pending downgrade of the workspace (the owner may read it), or null.
  async function getPlanChange(workspaceId) {
    await requireSession();
    const { data, error } = await client.from('workspace_plan_changes').select('id,keep_company_id,effective_at,status,last_error')
      .eq('workspace_id', workspaceId).in('status', ['scheduled', 'running']).maybeSingle();
    if (error) throw translatedError(error);
    return data ? { id: data.id, keepCompanyId: data.keep_company_id || null, effectiveAt: data.effective_at, status: data.status, lastError: data.last_error || null } : null;
  }
  // How much would go with a company: its jobs, applications and AI interviews (the owner reads them with the usual access rules).
  async function countCompanyData(flowIds) {
    await requireSession();
    const ids = (flowIds || []).filter(id => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id));
    if (!ids.length) return { applications: 0, interviews: 0 };
    const [applications, interviews] = await Promise.all([
      client.from('applicants').select('id', { count: 'exact', head: true }).in('flow_id', ids),
      client.from('ai_interviews').select('id', { count: 'exact', head: true }).in('flow_id', ids)
    ]);
    if (applications.error) throw translatedError(applications.error);
    return { applications: applications.count || 0, interviews: interviews.error ? 0 : (interviews.count || 0) };
  }
  // Every application of some jobs, for the CSV a person takes before deleting a company (the details of one candidate stay in "Export data").
  async function listApplicationsOfFlows(flowIds) {
    await requireSession();
    const ids = (flowIds || []).filter(id => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id));
    if (!ids.length) return [];
    const { data, error } = await client.from('applicants').select('flow_id,candidate_name,candidate_email,status,submitted_at').in('flow_id', ids).order('submitted_at', { ascending: false }).limit(5000);
    if (error) throw translatedError(error);
    return data || [];
  }

  // Business to Agency on an active subscription: the plan changes now and Stripe charges the difference for the rest of the period.
  async function changePlan(plan) {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(BILLING_FUNCTION, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: billingBody({ action: 'changePlan', plan: plan === 'agency' ? 'agency' : 'business' })
      });
    } catch (_) {
      throw new Error(t('Could not reach the billing service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('The plan could not be changed.'));
    return payload;
  }

  async function cancelSubscriptionAtPeriodEnd() {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(BILLING_FUNCTION, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: billingBody({ action: 'cancelSubscription' })
      });
    } catch (_) {
      throw new Error(t('Could not reach the billing service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('The cancellation request could not be completed.'));
    if (!payload.cancel_at_period_end) throw new Error(t('Stripe did not confirm the scheduled cancellation.'));
    return payload;
  }

  // Pay as you go (AI credits, phase 6): the owner pays the extra charges that failed, with the card the subscription uses now. Returns { paid, failed, retry }.
  async function payExtraCharge() {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(BILLING_FUNCTION, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: billingBody({ action: 'payExtraCharge' })
      });
    } catch (_) {
      throw new Error(t('Could not reach the billing service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('The payment could not be completed.'));
    return payload;
  }

  async function keepPremiumSubscription() {
    const session = await requireSession();
    let result;
    try {
      result = await fetch(BILLING_FUNCTION, {
        method: 'POST',
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: billingBody({ action: 'resumeSubscription' })
      });
    } catch (_) {
      throw new Error(t('Could not reach the billing service. Check your connection and try again.'));
    }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error ? t(payload.error) : t('The subscription renewal could not be restored.'));
    if (payload.cancel_at_period_end !== false) throw new Error(t('Stripe did not confirm that cancellation was removed.'));
    return payload;
  }

  function companyRecord(row) {
    const logoUrl = row.logo_path ? client.storage.from('company-logos').getPublicUrl(row.logo_path).data?.publicUrl || '' : '';
    return { id: row.id, workspaceId: row.workspace_id, name: row.name, description: row.description || '', logoPath: row.logo_path || null, logoUrl, primaryColor: row.primary_color || '', careerSlug: row.career_slug || '', careerEnabled: row.career_enabled === true, createdAt: row.created_at };
  }

  async function listCompanies(workspaceId) {
    await requireSession();
    const { data, error } = await client.from('workspace_companies').select('id,workspace_id,name,description,logo_path,primary_color,career_slug,career_enabled,created_at')
      .eq('workspace_id', workspaceId).order('created_at', { ascending: true }).limit(10); // the Agency plan holds up to 10
    if (error) throw translatedError(error);
    return (data || []).map(companyRecord);
  }

  // The company's primary colour: '#rrggbb' in lower case, or null for "use the default".
  function companyColor(value) {
    const text = String(value || '').trim().toLowerCase();
    if (!text) return null;
    if (!/^#[0-9a-f]{6}$/.test(text)) throw new Error(t('Choose a valid primary colour.'));
    return text;
  }

  async function createCompany(input, workspace) {
    const session = await requireSession();
    const name = String(input?.name || '').trim();
    const description = String(input?.description || '').trim();
    const logoFile = input?.logoFile || null;
    const primaryColor = companyColor(input?.primaryColor);
    if (!name || name.length > 120) throw new Error(t('Enter a company name (up to 120 characters).'));
    if (!description || description.length > 3000) throw new Error(t('Enter a company description (up to 3,000 characters).'));
    const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
    if (logoFile && (!(logoFile instanceof File) || !allowedTypes.has(logoFile.type) || logoFile.size < 1 || logoFile.size > 2 * 1024 * 1024)) {
      throw new Error(t('Choose a PNG, JPG, or WebP logo that is 2 MB or smaller.'));
    }
    const id = crypto.randomUUID();
    let logoPath = null;
    const { data, error } = await client.from('workspace_companies').insert({ id, workspace_id: workspace.id, created_by: session.user.id, name, description, primary_color: primaryColor })
      .select('id,workspace_id,name,description,logo_path,primary_color,created_at').single();
    if (error) throw translatedError(error);
    if (logoFile) {
      const extension = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' })[logoFile.type];
      logoPath = `${workspace.id}/${id}/logo.${extension}`;
      const bucket = client.storage.from('company-logos');
      try {
        const uploaded = await bucket.upload(logoPath, logoFile, { contentType: logoFile.type, upsert: false });
        if (uploaded.error) throw uploaded.error;
        const updated = await client.from('workspace_companies').update({ logo_path: logoPath }).eq('workspace_id', workspace.id).eq('id', id).select('id').single();
        if (updated.error) throw updated.error;
        data.logo_path = logoPath;
      } catch (uploadError) {
        try { await bucket.remove([logoPath]); } catch (_) { /* best-effort cleanup after failed upload */ }
        await client.from('workspace_companies').delete().eq('workspace_id', workspace.id).eq('id', id);
        throw uploadError;
      }
    }
    return companyRecord(data);
  }

  async function updateCompany(input, company, workspace) {
    await requireSession();
    const name = String(input?.name || '').trim();
    const description = String(input?.description || '').trim();
    const logoFile = input?.logoFile || null;
    const primaryColor = companyColor(input?.primaryColor);
    if (!name || name.length > 120) throw new Error(t('Enter a company name (up to 120 characters).'));
    if (!description || description.length > 3000) throw new Error(t('Enter a company description (up to 3,000 characters).'));
    const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
    if (logoFile && (!(logoFile instanceof File) || !allowedTypes.has(logoFile.type) || logoFile.size < 1 || logoFile.size > 2 * 1024 * 1024)) {
      throw new Error(t('Choose a PNG, JPG, or WebP logo that is 2 MB or smaller.'));
    }

    const bucket = client.storage.from('company-logos');
    const previousLogoPath = company.logoPath || null;
    let nextLogoPath = input?.removeLogo ? null : previousLogoPath;
    let uploadedLogoPath = null;
    if (logoFile) {
      const extension = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' })[logoFile.type];
      uploadedLogoPath = `${workspace.id}/${company.id}/logo-${crypto.randomUUID()}.${extension}`;
      const uploaded = await bucket.upload(uploadedLogoPath, logoFile, { contentType: logoFile.type, upsert: false });
      if (uploaded.error) throw uploaded.error;
      nextLogoPath = uploadedLogoPath;
    }

    let result;
    try {
      result = await client.rpc('update_workspace_company_profile', {
        p_company_id: company.id,
        p_name: name,
        p_description: description,
        p_logo_path: nextLogoPath,
        p_primary_color: primaryColor
      });
      if (result.error) throw result.error;
    } catch (error) {
      if (uploadedLogoPath) {
        try { await bucket.remove([uploadedLogoPath]); } catch (_) { /* best-effort cleanup after failed profile update */ }
      }
      throw translatedError(error);
    }

    // The career page link follows the name (the database gives the new slug): read it back with the switch.
    const career = await client.from('workspace_companies').select('career_slug,career_enabled').eq('id', company.id).maybeSingle();
    const updatedCompany = companyRecord({ ...result.data, ...(career.data || { career_slug: company.careerSlug, career_enabled: company.careerEnabled }) });
    let cleanupWarning = false;
    if (previousLogoPath && previousLogoPath !== nextLogoPath) {
      const removed = await bucket.remove([previousLogoPath]);
      cleanupWarning = Boolean(removed.error);
    }
    return { company: updatedCompany, cleanupWarning };
  }

  async function deleteCompany(company, workspace, linkedFlows, onFlowDeleted = () => {}) {
    await requireSession();
    const deletedFlowIds = [];
    try {
      for (const flow of linkedFlows || []) {
        await deleteFlow(flow, workspace);
        deletedFlowIds.push(flow.id);
        onFlowDeleted(flow);
      }

      if (company.logoPath) {
        const { error: logoError } = await client.storage.from('company-logos').remove([company.logoPath]);
        if (logoError) throw logoError;
      }
      const { data, error } = await client.rpc('delete_workspace_company', { p_company_id: company.id });
      if (error) throw translatedError(error);
      if (data !== true) throw new Error(t('The company deletion was not confirmed. Refresh the page before retrying.'));
      return { deletedFlowIds };
    } catch (error) {
      const failure = new Error(error?.message || t('The company or its linked flows could not be deleted.'));
      failure.deletedFlowIds = deletedFlowIds;
      throw failure;
    }
  }

  // Every workspace the person owns or belongs to, oldest first.
  async function listMyWorkspaces() {
    await requireSession();
    const { data, error } = await client.rpc('list_my_workspaces');
    if (error) throw new Error(error.message || t('Your workspaces could not be loaded.'));
    return (data || []).map(row => ({
      id: row.workspace_id, name: row.name, createdAt: row.created_at, isOwner: Boolean(row.is_owner), isLast: Boolean(row.is_last), premiumActive: Boolean(row.premium_active), plan: ['business', 'agency'].includes(row.plan) ? row.plan : (row.premium_active ? 'agency' : 'free'),
      // the date of the final deletion when the workspace is scheduled for deletion (plano-exclusao-agendada.md), else null
      deletionAt: row.deletion_at || null
    }));
  }
  // Remembers the choice on the server (the next sign-in opens it). The page reloads afterwards, so nothing of the old workspace stays in memory.
  async function selectWorkspace(workspaceId) {
    await callTeam({ action: 'setLastWorkspace', workspaceId });
  }
  async function renameWorkspace(workspaceId, name) {
    const result = await callTeam({ action: 'renameWorkspace', workspaceId, name: String(name || '').trim() });
    return result.workspace;
  }

  async function bootstrap(preferredWorkspaceId = '') {
    const { data: authData, error: authError } = await client.auth.getSession();
    if (authError) throw authError;
    currentWorkspaceId = '';
    if (!authData.session) return { session: null, workspace: null, workspaces: [], flows: [], companies: [], teamMember: null, canCreateWorkspace: false };
    const user = authData.session.user;
    const [profile, workspaces] = await Promise.all([getMyProfile().catch(() => null), listMyWorkspaces()]);
    if (!preferredWorkspaceId) preferredWorkspaceId = workspaceFromAddress();
    void sendMyTimeZone();
    // A workspace the person OWNS that is scheduled for deletion cannot be opened (it is restored from Settings). One they are a MEMBER of opens
    // on the "scheduled for deletion" screen, unless another workspace can be opened instead.
    const usable = workspaces.filter(row => !(row.isOwner && row.deletionAt));
    const open = usable.filter(row => !row.deletionAt);
    const chosen = open.find(row => row.id === preferredWorkspaceId) || usable.find(row => row.id === preferredWorkspaceId)
      || usable.find(row => row.isLast) || open.find(row => row.isOwner) || open[0] || usable[0];
    if (chosen && chosen.deletionAt) {
      currentWorkspaceId = chosen.id;
      const workspace = { id: chosen.id, name: chosen.name, created_at: chosen.createdAt };
      return { session: authData.session, user, profile, workspace, workspaces, subscription: null, flows: [], companies: [], isOwner: false, teamMember: {}, canCreateWorkspace: false, frozenAt: chosen.deletionAt };
    }
    if (chosen) {
      currentWorkspaceId = chosen.id;
      if (chosen.isOwner) {
        const workspace = { id: chosen.id, name: chosen.name, created_at: chosen.createdAt };
        const [subscription, flows, companies] = await Promise.all([getSubscriptionState(workspace.id), listFlows(workspace.id), listCompanies(workspace.id)]);
        return { session: authData.session, user, profile, workspace, workspaces, subscription, flows, companies, isOwner: true, teamMember: null, canCreateWorkspace: false };
      }
      const team = await callTeam({ action: 'context', workspaceId: chosen.id });
      if (team.workspace) {
        const subscription = { status: team.premiumActive ? 'active' : 'expired', currentPeriodEnd: null, cancelAtPeriodEnd: false, hasBillingHistory: false, active: Boolean(team.premiumActive), plan: team.plan || null };
        const member = team.member || {};
        const [flows, companies] = team.premiumActive && (member.can_flows || member.can_manage_companies) ? await Promise.all([member.can_flows ? listFlows(team.workspace.id) : Promise.resolve([]), listCompanies(team.workspace.id)]) : [[], []];
        return { session: authData.session, user, profile, workspace: team.workspace, workspaces, subscription, flows, companies, isOwner: false, teamMember: member, canCreateWorkspace: false };
      }
    }
    currentWorkspaceId = '';
    const { data: canCreateWorkspace, error: setupError } = await client.rpc('current_user_can_create_workspace');
    if (setupError) throw new Error(t('Could not verify workspace setup: {reason}', { reason: setupError.message }));
    return { session: authData.session, user, profile, workspace: null, workspaces, subscription: null, flows: [], companies: [], isOwner: false, teamMember: null, canCreateWorkspace: Boolean(canCreateWorkspace) };
  }

  async function listFlows(workspaceId) {
    await requireSession();
    const { data, error } = await client.from('application_flows').select('id,workspace_id,created_by,company_id,company_name,job_title,flow_data,responsible_user_ids,interview_questions,interview_language,interview_language_manual,resume_requirements,resume_weights_manual,publication_status,active_published_flow_id,published_at,closes_at,career_page,google_jobs,created_at,updated_at').eq('workspace_id', workspaceId).order('updated_at', { ascending: false });
    if (error) throw translatedError(error);
    return (data || []).map(row => ({ ...row.flow_data, id: row.flow_data.id || row.id, cloudId: row.id, workspaceId: row.workspace_id, createdBy: row.created_by, companyId: row.company_id || null, companyProfile: row.company_id ? row.flow_data.companyProfile || null : null, companyName: row.company_name, jobTitle: row.job_title, responsibleIds: Array.isArray(row.responsible_user_ids) ? row.responsible_user_ids : [], interviewQuestions: Array.isArray(row.interview_questions) ? row.interview_questions : [], interviewLanguage: cleanInterviewLanguage(row.interview_language), interviewLanguageManual: row.interview_language_manual === true, resumeRequirements: Array.isArray(row.resume_requirements) ? row.resume_requirements : [], resumeWeightsManual: row.resume_weights_manual === true, publicationStatus: row.publication_status || 'draft', activePublishedFlowId: row.active_published_flow_id || null, publishedAt: row.published_at || null, closesAt: row.closes_at || null, careerPage: row.career_page === true, googleJobs: row.google_jobs === true, updatedAt: row.updated_at }));
  }

  function saveFlow(flow, workspace) {
    const previous = saveQueues.get(flow.id) || Promise.resolve();
    const pending = previous.catch(() => {}).then(async () => {
      const session = await requireSession();
      const { cloudId, workspaceId, createdBy, companyId, publicationStatus, activePublishedFlowId, publishedAt, closesAt, careerPage, googleJobs, responsibleIds, interviewQuestions, interviewLanguage, interviewLanguageManual, resumeRequirements, resumeWeightsManual, ...flowData } = flow;
      const row = { workspace_id: workspace.id, created_by: cloudId ? (createdBy || session.user.id) : session.user.id, company_id: companyId || null, company_name: flow.companyName, job_title: flow.jobTitle, responsible_user_ids: Array.isArray(responsibleIds) ? responsibleIds : [], interview_questions: cleanInterviewQuestions(interviewQuestions), interview_language: cleanInterviewLanguage(interviewLanguage), interview_language_manual: interviewLanguageManual === true, resume_weights_manual: resumeWeightsManual === true, flow_data: flowData };
      const requirements = cleanResumeRequirements(resumeRequirements);
      if (requirements) row.resume_requirements = requirements;
      let result;
      if (cloudId) result = await client.from('application_flows').update(row).eq('id', cloudId).eq('workspace_id', workspace.id).select('id,updated_at').single();
      else result = await client.from('application_flows').insert(row).select('id,updated_at').single();
      if (result.error) throw result.error;
      flow.cloudId = result.data.id;
      flow.workspaceId = workspace.id;
      flow.createdBy = row.created_by;
      if (result.data.updated_at) flow.updatedAt = result.data.updated_at;
      return flow;
    });
    saveQueues.set(flow.id, pending);
    pending.finally(() => { if (saveQueues.get(flow.id) === pending) saveQueues.delete(flow.id); }).catch(() => {});
    return pending;
  }

  async function deleteFlow(flow, workspace) {
    await requireSession();
    await saveQueues.get(flow.id)?.catch(() => {});
    if (!flow.cloudId) return;
    const session = await requireSession();
    const cleanup = await callApplications({ action: 'deleteFlow', flowId: flow.cloudId }, session.access_token, true);
    if (!cleanup.deleted) throw new Error(t('The flow could not be deleted.'));
    return cleanup;
  }

  // options (2026-12-18): { closesAt: ISO date or null, careerPage: boolean, googleJobs: boolean }, the publication settings chosen in the "Where to publish" window.
  async function publishFlow(flow, workspace, options = {}) {
    await saveQueues.get(flow.id)?.catch(() => {});
    const subscription = await getSubscriptionState(workspace.id);
    if (!subscription.active) throw new Error(t('An active subscription is required to publish job flows.'));
    await saveFlow(flow, workspace);
    const session = await requireSession();
    const { cloudId, workspaceId, createdBy, companyId, publicationStatus, activePublishedFlowId, publishedAt, closesAt, careerPage, googleJobs, responsibleIds, interviewQuestions, interviewLanguage, interviewLanguageManual, resumeRequirements, resumeWeightsManual, ...flowData } = flow;
    delete flowData.templateId; // which ready-made template the job came from is private
    const { data, error } = await client.from('published_flows').insert({
      workspace_id: workspace.id,
      flow_id: flow.cloudId,
      created_by: session.user.id,
      snapshot: flowData
    }).select('id').single();
    if (error) throw translatedError(error);
    const { data: activeFlow, error: stateError } = await client.from('application_flows')
      .update({ publication_status: 'published', active_published_flow_id: data.id, ...publicationColumns(flow, options) })
      .eq('id', flow.cloudId).eq('workspace_id', workspace.id).select('id,published_at,closes_at,career_page,google_jobs,updated_at').single();
    if (stateError) {
      await client.from('published_flows').delete().eq('id', data.id).eq('workspace_id', workspace.id);
      throw stateError;
    }
    flow.publicationStatus = 'published';
    flow.activePublishedFlowId = data.id;
    flow.publishedAt = activeFlow.published_at || new Date().toISOString();
    flow.updatedAt = activeFlow.updated_at || flow.updatedAt;
    flow.closesAt = activeFlow.closes_at || null;
    flow.careerPage = activeFlow.career_page === true;
    flow.googleJobs = activeFlow.google_jobs === true;
    return data.id;
  }

  // The closing date and the career page are publication settings: kept as they are unless the window sent a new value.
  // An unchanged closing date is not sent again (the database refuses a NEW date in the past, but a closed job keeps its own).
  function publicationColumns(flow, options) {
    const columns = {};
    if ('closesAt' in options && (options.closesAt || null) !== (flow.closesAt || null)) columns.closes_at = options.closesAt || null;
    if ('careerPage' in options) columns.career_page = options.careerPage === true;
    if ('googleJobs' in options) columns.google_jobs = options.googleJobs === true;
    return columns;
  }

  // Changes the publication settings of a job at once (the "Publication" window): no "Publish changes" needed, the form is untouched.
  async function setFlowPublication(flow, workspace, options = {}) {
    await requireSession();
    if (!flow.cloudId) throw new Error(t('This flow has not been saved to your workspace yet.'));
    const columns = publicationColumns(flow, options);
    if (!Object.keys(columns).length) return flow;
    const { data, error } = await client.from('application_flows').update(columns)
      .eq('id', flow.cloudId).eq('workspace_id', workspace.id).select('closes_at,career_page,google_jobs').single();
    if (error) throw translatedError(error);
    flow.closesAt = data.closes_at || null;
    flow.careerPage = data.career_page === true;
    flow.googleJobs = data.google_jobs === true;
    return flow;
  }

  async function updatePublishedFlow(flow, workspace) {
    await saveQueues.get(flow.id)?.catch(() => {});
    const subscription = await getSubscriptionState(workspace.id);
    if (!subscription.active) throw new Error(t('An active subscription is required to publish job flows.'));
    if (!flow.cloudId || flow.publicationStatus !== 'published' || !flow.activePublishedFlowId) {
      throw new Error(t('This flow does not have an active public link to update.'));
    }
    await requireSession();
    const { data, error } = await client.rpc('update_published_flow_snapshot', { p_flow_id: flow.cloudId });
    if (error) throw translatedError(error);
    if (!data) throw new Error(t('The published form could not be updated.'));
    flow.publishedAt = data;
    flow.updatedAt = data;
    return data;
  }

  async function unpublishFlow(flow, workspace) {
    await saveQueues.get(flow.id)?.catch(() => {});
    await requireSession();
    if (!flow.cloudId) throw new Error(t('This flow has not been saved to your workspace yet.'));
    const { error } = await client.from('application_flows')
      .update({ publication_status: 'draft', active_published_flow_id: null })
      .eq('id', flow.cloudId).eq('workspace_id', workspace.id).select('id').single();
    if (error) throw translatedError(error);
    flow.publicationStatus = 'draft';
    flow.activePublishedFlowId = null;
  }

  function getPublishedJobUrl(flow) {
    if (!flow || flow.publicationStatus !== 'published' || !flow.activePublishedFlowId) {
      throw new Error(t('Publish this flow to create a public job link.'));
    }
    return publishedJobUrl(flow.activePublishedFlowId);
  }

  // The public link of a job: apply.html?id=<published id>. Since 2026-12-18 the id goes in the query (search engines ignore what follows #);
  // apply.html still reads the old #id= links.
  function publishedJobUrl(publishedFlowId) {
    const url = new URL('apply.html', window.location.href);
    url.hash = '';
    url.search = `?id=${encodeURIComponent(publishedFlowId)}`;
    return url.href;
  }

  async function getPublishedFlow(token) {
    const { data, error } = await client.rpc('get_published_flow', { p_token: token });
    if (error) throw error;
    if (!data) throw new Error('This application link is invalid or unavailable.');
    return data;
  }

  async function listApplicants(workspaceId, flowId = '') {
    await requireSession();
    let query = client.from('applicants')
      .select('id,workspace_id,flow_id,published_flow_id,candidate_name,candidate_email,candidate_info,responses,resume_path,resume_filename,resume_content_type,status,submitted_at,updated_at,privacy_notice_version,privacy_acknowledged_at,auto_fail_reason,board_position')
      .eq('workspace_id', workspaceId)
      .order('submitted_at', { ascending: false })
      .limit(1000);
    if (flowId) query = query.eq('flow_id', flowId);
    const { data, error } = await query;
    if (error) throw translatedError(error);
    return data || [];
  }

  async function countNewApplicants(workspaceId) {
    await requireSession();
    if (typeof workspaceId !== 'string' || !/^[0-9a-f-]{36}$/i.test(workspaceId)) throw new Error(t('A valid workspace is required to count applicants.'));
    // Counts candidates, not applications: repeat applications from one address to one job are a single candidate.
    // Only the job and address columns are read, never applicant details.
    const { data, error } = await client.from('applicants')
      .select('flow_id,candidate_email')
      .eq('workspace_id', workspaceId)
      .eq('status', 'new')
      .limit(1000);
    if (error) throw translatedError(error);
    return new Set((data || []).map(row => `${row.flow_id}|${String(row.candidate_email || '').trim().toLowerCase()}`)).size;
  }

  async function listApplicantFlowLabels() {
    const session = await requireSession();
    const payload = await callApplications({ action: 'listApplicantFlowLabels' }, session.access_token, true);
    if (!Array.isArray(payload.flows) || payload.flows.length > 1000) throw new Error(t('The applicant job filters could not be validated.'));
    return payload.flows.map(flow => {
      if (!flow || typeof flow.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(flow.id) || typeof flow.jobTitle !== 'string' || typeof flow.companyName !== 'string') {
        throw new Error(t('The applicant job filters could not be validated.'));
      }
      return { cloudId: flow.id, jobTitle: flow.jobTitle, companyName: flow.companyName };
    });
  }

  // The numbers on the Reports page. One checked database function (permission "Reports") returns aggregated figures only.
  // Dates are UTC days as 'YYYY-MM-DD'; leave from/to empty for "everything so far".
  async function getWorkspaceReport(workspaceId, { from = null, to = null, flowId = null, company = '' } = {}) {
    await requireSession();
    const day = value => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);
    const { data, error } = await client.rpc('get_workspace_report', { p_workspace_id: workspaceId, p_from: day(from), p_to: day(to), p_flow_id: flowId || null, p_company: company || null });
    if (error) throw translatedError(error);
    if (!data || typeof data !== 'object' || !Array.isArray(data.daily) || !data.totals) throw new Error(t('The report could not be read. Please try again.'));
    return data;
  }
  // Where candidates stop in ONE job's form: the steps of its published form with how many people reached each one.
  async function getReportSteps(workspaceId, flowId, { from = null, to = null, versionId = null } = {}) {
    await requireSession();
    if (typeof flowId !== 'string' || !/^[0-9a-f-]{36}$/i.test(flowId)) throw new Error(t('Choose a job to see where candidates stop.'));
    const day = value => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);
    const version = typeof versionId === 'string' && /^[0-9a-f-]{36}$/i.test(versionId) ? versionId : null;
    const { data, error } = await client.rpc('get_report_steps', { p_workspace_id: workspaceId, p_flow_id: flowId, p_from: day(from), p_to: day(to), p_version_id: version });
    if (error) throw translatedError(error);
    if (!data || typeof data !== 'object' || typeof data.hasData !== 'boolean') throw new Error(t('The steps could not be read. Please try again.'));
    if (data.hasData && (!Array.isArray(data.nodes) || !Array.isArray(data.edges) || !data.transitions || !data.completions)) throw new Error(t('The steps could not be read. Please try again.'));
    return data;
  }
  // The jobs of the report, one page at a time (search, sorting and counting happen in the database, so there is no cap).
  async function getReportJobs(workspaceId, { from = null, to = null, company = '', search = '', sort = 'candidates', limit = 10, offset = 0 } = {}) {
    await requireSession();
    const day = value => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);
    const { data, error } = await client.rpc('get_report_jobs', { p_workspace_id: workspaceId, p_from: day(from), p_to: day(to), p_company: company || null, p_search: String(search || '').slice(0, 100), p_sort: sort, p_limit: limit, p_offset: offset });
    if (error) throw translatedError(error);
    if (!data || typeof data !== 'object' || !Array.isArray(data.jobs) || !Number.isFinite(Number(data.total))) throw new Error(t('The list of jobs could not be read. Please try again.'));
    return { total: Number(data.total), jobs: data.jobs };
  }

  // Diversity reports (permission "Diversity"). The database returns rounded percentages only: never a head count, a name or an e-mail address.
  async function getDiversityJobs(workspaceId) {
    await requireSession();
    const { data, error } = await client.rpc('get_diversity_jobs', { p_workspace_id: workspaceId });
    if (error) throw translatedError(error);
    if (!Array.isArray(data)) throw new Error(t('The list of jobs could not be read. Please try again.'));
    return data;
  }
  async function getDiversityReport(workspaceId, flowId) {
    await requireSession();
    if (typeof flowId !== 'string' || !/^[0-9a-f-]{36}$/i.test(flowId)) throw new Error(t('Choose a job to see its diversity report.'));
    const { data, error } = await client.rpc('get_diversity_report', { p_workspace_id: workspaceId, p_flow_id: flowId });
    if (error) throw translatedError(error);
    if (!data || typeof data !== 'object' || typeof data.enough !== 'boolean' || !Array.isArray(data.questions)) throw new Error(t('The report could not be read. Please try again.'));
    return data;
  }

  // Board setup shared by the whole workspace: custom columns, their order and which columns are on.
  async function getBoardConfig(workspaceId) {
    await requireSession();
    const [stages, settings] = await Promise.all([
      client.from('workspace_custom_stages').select('id,name').eq('workspace_id', workspaceId).order('created_at', { ascending: true }),
      client.from('workspace_board_settings').select('stage_order,stage_enabled').eq('workspace_id', workspaceId).maybeSingle()
    ]);
    if (stages.error) throw stages.error;
    if (settings.error) throw settings.error;
    return {
      customStages: (stages.data || []).map(row => ({ id: row.id, name: row.name })),
      order: Array.isArray(settings.data?.stage_order) ? settings.data.stage_order : [],
      enabled: settings.data?.stage_enabled && typeof settings.data.stage_enabled === 'object' ? settings.data.stage_enabled : {}
    };
  }
  async function createCustomStage(workspaceId, name) {
    await requireSession();
    const { data, error } = await client.rpc('create_custom_stage', { p_workspace_id: workspaceId, p_name: name });
    if (error) throw translatedError(error);
    return data;
  }
  async function renameCustomStage(workspaceId, stageId, name) {
    await requireSession();
    const { data, error } = await client.rpc('rename_custom_stage', { p_workspace_id: workspaceId, p_stage_id: stageId, p_name: name });
    if (error) throw translatedError(error);
    return data;
  }
  async function deleteCustomStage(workspaceId, stageId) {
    await requireSession();
    const { error } = await client.rpc('delete_custom_stage', { p_workspace_id: workspaceId, p_stage_id: stageId });
    if (error) throw translatedError(error);
    return true;
  }
  async function saveBoardSettings(workspaceId, order, enabled) {
    await requireSession();
    const { data, error } = await client.rpc('save_board_settings', { p_workspace_id: workspaceId, p_order: order, p_enabled: enabled });
    if (error) throw translatedError(error);
    return data;
  }

  // The stage changes of a candidate's applications (who moved it, from where, when), newest first. The database policy lets only people with the Applicants permission read it.
  async function listApplicantHistory(applicantIds) {
    await requireSession();
    const ids = (applicantIds || []).filter(id => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id));
    if (!ids.length) return [];
    const { data, error } = await client.from('applicant_stage_history').select('id,applicant_id,from_status,to_status,kind,changed_at,changed_by')
      .in('applicant_id', ids).order('changed_at', { ascending: false }).limit(500);
    if (error) throw translatedError(error);
    return (data || []).map(row => ({ id: row.id, applicantId: row.applicant_id, from: row.from_status || null, to: row.to_status, kind: row.kind, changedAt: row.changed_at, changedBy: row.changed_by || null }));
  }
  // ---- Workflows (plano-workflows.md): every rule is checked and stored by the database functions; the browser never touches the tables ----
  async function workflowRpc(name, args) {
    await requireSession();
    const { data, error } = await client.rpc(name, args);
    if (error) throw translatedError(error);
    return data;
  }
  const listWorkflows = async workspaceId => (await workflowRpc('list_workflows', { p_workspace_id: workspaceId })) || [];
  const getWorkflowOptions = async workspaceId => ({ jobs: [], companies: [], people: [], ...(await workflowRpc('get_workflow_options', { p_workspace_id: workspaceId })) });
  /** Returns { saved, id, conflicts }; with a conflict nothing was saved. disableIds = the conflicting rules the person agreed to turn off. */
  const saveWorkflow = (workspaceId, rule, disableIds = []) => workflowRpc('save_workflow', {
    p_workspace_id: workspaceId, p_workflow_id: rule.id || null, p_all_jobs: rule.allJobs, p_flow_ids: rule.flowIds, p_signal: rule.signal,
    p_values: rule.values, p_target: rule.target, p_enabled: rule.enabled, p_disable_ids: disableIds
  });
  const setWorkflowEnabled = (workspaceId, workflowId, enabled, disableIds = []) => workflowRpc('set_workflow_enabled', { p_workspace_id: workspaceId, p_workflow_id: workflowId, p_enabled: enabled, p_disable_ids: disableIds });
  const deleteWorkflow = (workspaceId, workflowId) => workflowRpc('delete_workflow', { p_workspace_id: workspaceId, p_workflow_id: workflowId });
  async function getWorkflowRuns(workspaceId, { job = '', responsible = '', company = '', search = '', rule = '', before = null, limit = 50 } = {}) {
    const data = await workflowRpc('get_workflow_runs', {
      p_workspace_id: workspaceId, p_flow_id: job || null, p_responsible: responsible || null, p_company_id: company || null, p_search: search.trim() || null,
      p_workflow_id: rule || null, p_before: before ? before.at : null, p_before_id: before ? before.id : null, p_limit: limit
    });
    return { items: (data && data.items) || [], more: Boolean(data && data.more) };
  }
  // These two only need the Candidates access: whoever works with a candidate sees what the rules do to them.
  const workflowFailsCandidate = async interviewId => (await workflowRpc('workflow_fails_candidate', { p_interview_id: interviewId })) === true;
  const getCandidateWorkflowMoves = async applicantId => (await workflowRpc('get_candidate_workflow_moves', { p_applicant_id: applicantId })) || [];
  async function updateApplicantStatus(applicantId, status) {
    if (!isApplicantStatus(status)) throw new Error(t('Choose a valid applicant stage.'));
    await requireSession();
    const { data, error } = await client.from('applicants').update({ status }).eq('id', applicantId).select('id,status,updated_at').single();
    if (error) throw translatedError(error);
    return data;
  }

  // Moves every application of one candidate to the same stage in a single request.
  async function updateApplicantStatuses(applicantIds, status) {
    if (!isApplicantStatus(status)) throw new Error(t('Choose a valid applicant stage.'));
    if (!Array.isArray(applicantIds) || !applicantIds.length || applicantIds.length > 200 || applicantIds.some(id => typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id))) {
      throw new Error(t('The applicant could not be updated.'));
    }
    await requireSession();
    // A card that changes stage loses its manual place (it is shown at the top of the new column, or placed again by the caller).
    const { data, error } = await client.from('applicants').update({ status, board_position: null }).in('id', applicantIds).select('id,status,updated_at');
    if (error) throw translatedError(error);
    return data || [];
  }

  // Saves the manual order of the cards of a column: one { id, position } per application (the applications of one candidate share a position).
  async function setApplicantOrder(items) {
    if (!Array.isArray(items) || !items.length || items.length > 2000 || items.some(item => !item || typeof item.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(item.id) || typeof item.position !== 'number' || !Number.isFinite(item.position))) {
      throw new Error(t('The new order could not be saved.'));
    }
    await requireSession();
    const { data, error } = await client.rpc('set_applicant_order', { p_items: items.map(item => ({ id: item.id, position: item.position })) });
    if (error) throw translatedError(error);
    return Number(data) || 0;
  }

  async function deleteFailedApplicants(flowId = '') {
    const session = await requireSession();
    const body = { action: 'deleteFailedApplicants' };
    if (flowId) body.flowId = flowId;
    const result = await callApplications(body, session.access_token, true);
    if (typeof result.deleted !== 'number') throw new Error(t('The failed applicants could not be deleted.'));
    return result;
  }

  // Deletes one candidate (all of their applications to that job), their resume files and the team's comments about them.
  async function deleteCandidate(flowId, email) {
    const session = await requireSession();
    const result = await callApplications({ action: 'deleteCandidate', flowId, email: String(email || '').trim().toLowerCase() }, session.access_token, true);
    if (typeof result.deleted !== 'number') throw new Error(t('The candidate could not be deleted.'));
    return result;
  }
  // The file itself (not a link), for browsers that cannot show a PDF inside a page. Same access rules as the link.
  async function downloadApplicantResume(path) {
    await requireSession();
    if (typeof path !== 'string' || !path || path.startsWith('/') || path.includes('..')) throw new Error(t('This resume link is not valid.'));
    const { data, error } = await client.storage.from('applicant-resumes').download(path);
    if (error) throw translatedError(error);
    return data;
  }
  async function getApplicantResumeUrl(path, download = false, filename = '') {
    await requireSession();
    if (typeof path !== 'string' || !path || path.startsWith('/') || path.includes('..')) throw new Error(t('This resume link is not valid.'));
    const bucket = client.storage.from('applicant-resumes');
    const result = download
      ? await bucket.createSignedUrl(path, 120, { download: filename || true })
      : await bucket.createSignedUrl(path, 120);
    if (result.error) throw result.error;
    return result.data.signedUrl;
  }

  // Anonymous counter of a job page: "view" when it opens, "start" at the first keystroke in the form, and "step" (with the
  // step's id and the step the visit came from) when the first page ("details") or a question is reached. Never blocks the page.
  function trackJobEvent(publishedFlowId, event, nodeId, fromNodeId) {
    try {
      void fetch(APPLICATIONS_FUNCTION, {
        method: 'POST', keepalive: true,
        headers: { apikey: config.publishableKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'trackEvent', publishedFlowId, event, ...(nodeId ? { nodeId: String(nodeId) } : {}), ...(fromNodeId ? { fromNodeId: String(fromNodeId) } : {}) })
      }).catch(() => {});
    } catch (_) { /* counting is best effort */ }
  }

  async function submitApplication(application) {
    const resume = application && application.resume;
    if (!(resume instanceof File) || !resume.size) throw new Error('Select a PDF, DOC, or DOCX resume before continuing.');
    if (resume.size > 10 * 1024 * 1024) throw new Error('Your resume must be 10 MB or smaller.');
    const submissionKey = application.submissionKey || crypto.randomUUID();
    const form = new FormData();
    form.set('publishedFlowId', application.publishedFlowId);
    form.set('submissionKey', submissionKey);
    form.set('name', application.name);
    form.set('email', application.email);
    form.set('candidateInfo', JSON.stringify(application.candidateInfo || {}));
    if (application.diversity) form.set('diversity', JSON.stringify(application.diversity));
    form.set('answers', JSON.stringify(application.answers || []));
    form.set('privacyAcknowledged', String(Boolean(application.privacyAcknowledged)));
    form.set('website', application.website || '');
    form.set('turnstileToken', application.turnstileToken || '');
    form.set('resume', resume, resume.name);
    return await callApplications(form);
  }

  async function updateWorkspaceName(workspace, name) {
    return renameWorkspace(workspace.id, name);
  }

  async function signOut() {
    const { error } = await client.auth.signOut();
    if (error) throw translatedError(error);
  }

  async function sendPasswordReset(email, captchaToken = '') {
    const cleanEmail = String(email || '').trim();
    if (!cleanEmail) throw new Error(t('Enter your work email address.'));
    const { error } = await client.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: window.location.origin + window.location.pathname,
      ...(captchaToken ? { captchaToken } : {})
    });
    if (error) throw translatedError(error);
  }

  async function updatePassword(password) {
    if (typeof password !== 'string' || password.length < 8) throw new Error(t('Choose a password with at least 8 characters.'));
    const { data, error } = await client.auth.updateUser({ password });
    if (error) throw translatedError(error);
    return data;
  }

  // "Sign-in and security" in Settings (plano-login-google.md, 5.4): whether this account has a password and whether Google and Microsoft are connected.
  async function getMySignInMethods() {
    const { data, error } = await client.rpc('my_sign_in_methods');
    if (error) throw translatedError(error);
    const row = Array.isArray(data) ? data[0] : data;
    return { hasPassword: Boolean(row && row.has_password), hasGoogle: Boolean(row && row.has_google), hasMicrosoft: Boolean(row && row.has_microsoft) };
  }

  const passwordError = error => {
    const message = String(error && error.message || '');
    if (/should be different from the old password|same_password/i.test(message)) return new Error(t('Choose a password different from the current one.'));
    if (/Password should be at least|weak_password|weak password/i.test(message)) return new Error(t('Choose a password with at least 8 characters.'));
    if (/nonce|reauthenticat|expired or is invalid|otp/i.test(message)) return new Error(t('That code is wrong or has expired. Ask for a new code.'));
    if (/rate limit|only request this after/i.test(message)) return new Error(t('Too many attempts in a short time. Please wait a moment and try again.'));
    return translatedError(error);
  };

  // Change the password of an account that already has one: the current password is checked by signing in again
  // (with the CAPTCHA token), the new one is saved, and every OTHER device is signed out (decision D5).
  async function changePassword(currentPassword, newPassword, captchaToken = '') {
    if (typeof newPassword !== 'string' || newPassword.length < 8) throw new Error(t('Choose a password with at least 8 characters.'));
    const { data: sessionData } = await client.auth.getSession();
    const email = sessionData?.session?.user?.email;
    if (!email) throw new Error(t('Your session has ended. Sign in again.'));
    const { error: checkError } = await client.auth.signInWithPassword({ email, password: String(currentPassword || ''), ...(captchaToken ? { options: { captchaToken } } : {}) });
    if (checkError) {
      if (/Invalid login credentials/i.test(checkError.message || '')) throw new Error(t('The current password is not correct.'));
      if (/captcha/i.test(checkError.message || '')) throw new Error(t('We could not confirm that you are not a robot. Please try again.'));
      throw passwordError(checkError);
    }
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) throw passwordError(error);
    await client.auth.signOut({ scope: 'others' }).catch(() => {});
  }

  // Create a password for an account that has none (created with Google): a code goes to the account's e-mail (Supabase
  // "reauthentication", decision D4; 6 to 10 digits, the length is a Supabase setting) and must be typed with the new password.
  async function sendPasswordCode() {
    const { error } = await client.auth.reauthenticate();
    if (error) throw passwordError(error);
  }

  async function createPassword(code, newPassword) {
    if (typeof newPassword !== 'string' || newPassword.length < 8) throw new Error(t('Choose a password with at least 8 characters.'));
    const nonce = String(code || '').replace(/\s+/g, '');
    if (!/^\d{6,10}$/.test(nonce)) throw new Error(t('Enter the code we sent to your email.'));
    const { error } = await client.auth.updateUser({ password: newPassword, nonce });
    if (error) throw passwordError(error);
  }

  async function signOutLocal() {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw translatedError(error);
  }

  function consumePasswordRecovery() {
    const currentUrl = new URL(window.location.href);
    const hashType = new URLSearchParams(currentUrl.hash.replace(/^#/, '')).get('type');
    const hashParams = new URLSearchParams(currentUrl.hash.replace(/^#/, ''));
    const expiredLink = currentUrl.searchParams.get('error_code') === 'otp_expired' || hashParams.get('error_code') === 'otp_expired';
    const eventPending = passwordRecoveryPending;
    const detected = passwordRecoveryPending || currentUrl.searchParams.get('type') === 'recovery' || hashType === 'recovery';
    passwordRecoveryPending = false;
    if (expiredLink && !eventPending) return 'expired';
    return detected ? 'recovery' : '';
  }

  window.PathwayBackend = {
    client,
    bootstrap,
    listMyWorkspaces,
    selectWorkspace,
    renameWorkspace,
    getSubscriptionState,
    createWorkspace,
    previewTeamInvitation,
    createTeamInvitation,
    listTeam,
    getFlowResponsibles,
    getMyProfile,
    exportMyData,
    listApplicantComments,
    addApplicantComment, addApplicantReferral, listReferredCandidates,
    deleteApplicantComment,
    listCommentMentions,
    markCommentMentionsSeen,
    updateMyProfile,
    updateMyLanguage,
    syncAuthLanguage,
    listTeamOverview,
    getWorkspaceReport,
    getReportJobs,
    getDiversityJobs,
    getDiversityReport,
    getReportSteps,
    getBoardConfig,
    createCustomStage,
    renameCustomStage,
    deleteCustomStage,
    saveBoardSettings,
    listWorkspacePeople,
    listFlowNotifications,
    listNotificationHistory,
    markFlowNotificationSeen,
    cleanInterviewQuestions,
    cleanInterviewLanguage,
    generateInterviewQuestion,
    listAiInterviews,
    cleanResumeRequirements,
    listResumeMatches,
    getResumeMatchPoints,
    redoResumeMatch,
    listCandidateInterviews,
    listCandidateInterviewEvents,
    listMeetingTranscripts,
    listInterviewCandidateNames,
    scheduleInterview,
    meetingsEnabled,
    createMeetingRoom,
    setInterviewResponsibles,
    cancelInterview,
    finalizeInterview,
    discardInterviewRound,
    correctInterviewResult,
    resendInterview,
    startInterviewRound,
    listCandidateInterviewNotices,
    listCultureTests,
    listCultureTestEvents,
    listCultureProfiles,
    listCompanyRejectionSettings,
    setCompanyRejectionEmail,
    careerPageUrl,
    setCompanyCareerPage,
    getCareerPage,
    listRejectionEmails,
    cancelRejectionEmails,
    getNewCandidateEmailSetting,
    setNewCandidateEmailSetting,
    listCultureRaters,
    resendCultureTest,
    cancelCultureTest,
    inviteCultureRater,
    resendCultureRater,
    cancelCultureRater,
    answerCompanyCulture,
    listCultureTestNotices,
    markCultureTestNoticeSeen,
    listBehaviorTests,
    listBehaviorTestEvents,
    resendBehaviorTest,
    cancelBehaviorTest,
    listBehaviorTestNotices,
    markBehaviorTestNoticeSeen,
    markCandidateInterviewNoticeSeen,
    getAiInterviewStatus,
    aiInterviewAction,
    listAiInterviewNotices,
    getAiCreditSummary,
    setAiSettings,
    getSessionSettings,
    setSessionSettings,
    getAiUsageHistory,
    markAiInterviewNoticeSeen,
    acceptTeamInvitation,
    acceptPendingTeamInvitation,
    updateTeamMemberPermissions,
    updateTeamInvitationPermissions,
    resendTeamInvitation,
    revokeTeamInvitation,
    removeTeamMember,
    leaveTeam,
    scheduleWorkspaceDeletion,
    restoreWorkspace,
    deleteAccount,
    requestAccountRestoreLink,
    restoreAccount,
    sendAccountDeletionCode,
    createCheckoutSession,
    changePlan,
    scheduleDowngrade,
    cancelDowngrade,
    resolveCompanyLimit,
    getPlanChange,
    countCompanyData,
    listApplicationsOfFlows,
    createPaymentMethodUpdateSession,
    getCurrentPaymentMethodSummary,
    listPaymentHistory,
    syncPaymentMethodFromCustomer,
    cancelSubscriptionAtPeriodEnd,
    payExtraCharge,
    keepPremiumSubscription,
    listCompanies,
    createCompany,
    updateCompany,
    deleteCompany,
    listFlows,
    saveFlow,
    deleteFlow,
    publishFlow,
    updatePublishedFlow,
    unpublishFlow,
    getPublishedFlow,
    getPublishedJobUrl,
    setFlowPublication,
    publishedJobUrl,
    listApplicants,
    countNewApplicants,
    listApplicantFlowLabels,
    listWorkflows,
    getWorkflowOptions,
    saveWorkflow,
    setWorkflowEnabled,
    deleteWorkflow,
    getWorkflowRuns,
    workflowFailsCandidate,
    getCandidateWorkflowMoves,
    listApplicantHistory,
    updateApplicantStatus,
    updateApplicantStatuses,
    setApplicantOrder,
    deleteFailedApplicants,
    deleteCandidate,
    getApplicantResumeUrl,
    downloadApplicantResume,
    submitApplication,
    trackJobEvent,
    updateWorkspaceName,
    signOut,
    sendPasswordReset,
    updatePassword,
    getMySignInMethods,
    changePassword,
    sendPasswordCode,
    createPassword,
    signOutLocal,
    consumePasswordRecovery,
    signIn: (email, password, captchaToken = '') => client.auth.signInWithPassword({ email, password, ...(captchaToken ? { options: { captchaToken } } : {}) }),
    // "Continue with Google" / "Continue with Microsoft" (plano-login-google.md D1, plano-login-microsoft.md): the provider hands over an
    // ID token; Supabase checks it (and the nonce whose SHA-256 the provider signed) and signs in the account with that e-mail, creating
    // it when there is none. Microsoft is the provider 'azure' in Supabase.
    signInWithProvider: (provider, idToken, nonce, captchaToken = '') => client.auth.signInWithIdToken({ provider: provider === 'microsoft' ? 'azure' : 'google', token: idToken, nonce, ...(captchaToken ? { options: { captchaToken } } : {}) }),
    signUp: async (email, password, workspaceName, inviteToken = '', firstName = '', lastName = '', captchaToken = '') => client.auth.signUp({
      email,
      password,
      options: {
        // ui_language: the language chosen on the sign-up screen; the e-mail templates of Supabase Auth (confirm sign-up, reset password) read it to write in that language.
        data: inviteToken ? { pathway_team_invite_pending: true, pathway_team_invite_hash: await sha256Hex(inviteToken), first_name: firstName, last_name: lastName, ui_language: window.PathwayI18n.language } : { workspace_name: workspaceName, first_name: firstName, last_name: lastName, ui_language: window.PathwayI18n.language },
        emailRedirectTo: window.location.origin + window.location.pathname,
        ...(captchaToken ? { captchaToken } : {})
      }
    })
  };
})();
