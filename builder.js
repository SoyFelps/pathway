/* Pathway static flow builder. */
(function () {
  const C = window.PathwayCore;
  // Interface language (i18n.js): every visible text goes through t()/tn() with the English text as the key.
  const { t, tn } = window.PathwayI18n;
  const root = document.getElementById('app');
  const modalRoot = document.getElementById('modal-root');
  const toast = document.getElementById('toast');
  // Copies text to the clipboard. Some browsers (embedded ones, or pages without permission) refuse the Clipboard API: then a hidden field and the
  // older copy command are tried. It throws when nothing worked, so callers keep their "select the link" fallback.
  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try { await navigator.clipboard.writeText(text); return; } catch (_) { /* try the older way below */ }
    }
    const field = document.createElement('textarea');
    field.value = text; field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(field);
    let copied = false;
    try { field.select(); field.setSelectionRange(0, text.length); copied = document.execCommand('copy'); } finally { field.remove(); }
    if (!copied) throw new Error('Clipboard access is unavailable.');
  }
  const ICONS = {
    published: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9S14.5 18.3 12 21c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></svg>',
    flows: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
    interviews: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>',
    applicants: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.8 20c.4-3.9 3.2-6 7.2-6s6.8 2.1 7.2 6"/></svg>',
    workspace: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l8.5 4.6L12 12.7 3.5 8.1 12 3.5z"/><path d="M3.5 12.2l8.5 4.6 8.5-4.6"/><path d="M3.5 16.1l8.5 4.6 8.5-4.6"/></svg>',
    dashboard: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="9" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.6"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.6"/><rect x="3.5" y="15.5" width="7" height="5" rx="1.6"/></svg>',
    companies: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 20.5v-15A1.5 1.5 0 0 1 6 4h7a1.5 1.5 0 0 1 1.5 1.5v15"/><path d="M14.5 9.5H18a1.5 1.5 0 0 1 1.5 1.5v9.5"/><path d="M3 20.5h18"/><path d="M8 8h3M8 12h3M8 16h3"/></svg>',
    plan: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="2.2"/><path d="M3 10h18M7 15h3.5"/></svg>',
    settings: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>',
    node: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="4" width="8" height="6" rx="1.5"/><rect x="13" y="14" width="8" height="6" rx="1.5"/><path d="M11 7h3a2 2 0 0 1 2 2v5"/></svg>',
    arrow: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 12h14M13 5l7 7-7 7"/></svg>',
    copy: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>',
    workflows: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="12" r="2.5"/><path d="M8.5 6H11a2.5 2.5 0 0 1 2.5 2.5v1A2.5 2.5 0 0 0 15.5 12M8.5 18H11a2.5 2.5 0 0 0 2.5-2.5v-1a2.5 2.5 0 0 1 2-2.5"/></svg>',
    reports: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 20.5h15"/><path d="M7.5 17v-5.5M12 17V6M16.5 17v-8"/></svg>',
    diversity: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4.2A8.3 8.3 0 1 0 19.8 13H11z"/><path d="M14.2 3.9A8.3 8.3 0 0 1 20.1 9.8h-5.9z"/></svg>'
  };
  let flows = [];
  let companies = [];
  let workspace = null;
  let user = null;
  let isOwner = false;
  let teamMember = null;
  let myWorkspaces = [];
  // Scheduled deletion (plano-exclusao-agendada.md): the owner's workspaces scheduled for deletion are kept apart (Settings, "Deleted workspaces")
  // and do not count in the limit; a member's one stays in the list with a tag. frozenAt = the open workspace is scheduled for deletion (member view).
  let deletedWorkspaces = [];
  let frozenAt = null;
  function setWorkspaceList(list) {
    const all = Array.isArray(list) ? list : [];
    deletedWorkspaces = all.filter(row => row.isOwner && row.deletionAt);
    myWorkspaces = all.filter(row => !(row.isOwner && row.deletionAt));
  }
  let pendingCloudSave = null;
  let subscription = { status: 'free', active: false, currentPeriodEnd: null, cancelAtPeriodEnd: false };
  let subscriptionReturnPage = 'dashboard';
  let subscriptionReturnFlowId = null;
  let currentId = null;
  let selectedId = null;
  let connectFrom = null;
  let toastTimer;
  let saveTimer;
  let cloudSaveTimer;
  let previewController = null;
  let dragState = null;
  let applicants = [];
  let applicantFlowLabels = [];
  let applicantFilter = '';
  let failedColumnOpen = false;
  let applicantSearch = '';
  let applicantResponsible = '';
  let boardConfig = { customStages: [], order: [], enabled: {} };
  let currentCardSummaryRequest = 0;
  let paymentHistoryOpen = false;
  let paymentHistoryLoaded = false;
  let paymentHistoryLoading = false;
  let paymentHistoryRequestId = 0;
  let paymentHistoryInvoices = [];
  let paymentHistoryNextAfter = null;
  let paymentHistoryHasMore = false;
  let teamRenderRequestId = 0;
  let dashboardApplicantCountRequestId = 0;
  const locallyUnpublishedFlows = new WeakSet();
  const flowEditRevisions = new WeakMap();
  const standardApplicantStages = [
    { key: 'failed', label: 'Failed', color: 'stage-failed', locked: true },
    { key: 'new', label: 'New', color: 'stage-new', locked: true },
    { key: 'screening', label: 'Screening', color: 'stage-screening', defaultOn: true },
    { key: 'team_fit', label: 'Culture Fit', color: 'stage-team-fit' },
    { key: 'behavioral', label: 'Behavioral', color: 'stage-behavioral' },
    { key: 'skill_fit', label: 'Skill Fit', color: 'stage-skill-fit' },
    { key: 'ai_interview', label: 'AI Interview', color: 'stage-ai-interview', defaultOn: true },
    { key: 'interview', label: 'Interview', color: 'stage-interview', defaultOn: true },
    { key: 'promising', label: 'Promising', color: 'stage-promising', defaultOn: true },
    { key: 'offer', label: 'Offer', color: 'stage-offer', defaultOn: true },
    { key: 'withdrawn', label: 'Withdrawn', color: 'stage-withdrawn' },
    { key: 'hired', label: 'Hired', color: 'stage-hired', defaultOn: true, pinnedLast: true }
  ];
  // The standard stages are shown in the interface language; the key (what the database stores) never changes.
  // Custom stages keep the name the team gave them.
  standardApplicantStages.forEach(stage => { const english = stage.label; Object.defineProperty(stage, 'label', { get: () => t(english), enumerable: true }); });
  const MAX_CUSTOM_STAGES = 5;
  // The board setup (custom columns, their order and which columns are on) is stored per workspace and shared by the whole team.
  // Failed and New stay first and Hired stays last; the stages in between can be reordered in Customize.
  const customStageDefinitions = () => boardConfig.customStages.map(stage => ({ key: `custom:${stage.id}`, label: stage.name, color: 'stage-custom', custom: true, customId: stage.id }));
  const allApplicantStages = () => [...standardApplicantStages, ...customStageDefinitions()];
  const applicantStageLabel = key => allApplicantStages().find(stage => stage.key === key)?.label || String(key || '');
  function movableApplicantStageKeys() { return allApplicantStages().filter(stage => !stage.locked && !stage.pinnedLast).map(stage => stage.key); }
  function orderedApplicantStages() {
    const all = allApplicantStages();
    const byKey = new Map(all.map(stage => [stage.key, stage]));
    const movable = movableApplicantStageKeys();
    const saved = boardConfig.order.filter((key, index, list) => movable.includes(key) && list.indexOf(key) === index);
    // A stage the saved order does not know yet (for example a standard column added later) goes right before the next stage that follows it
    // in the default order, so it lands where it belongs; with nothing saved this is just the default order.
    const order = [...saved];
    movable.filter(key => !saved.includes(key)).forEach(key => {
      const next = movable.slice(movable.indexOf(key) + 1).find(candidate => order.includes(candidate));
      if (next) order.splice(order.indexOf(next), 0, key); else order.push(key);
    });
    return [...all.filter(stage => stage.locked), ...order.map(key => byKey.get(key)), ...all.filter(stage => stage.pinnedLast)];
  }
  function applicantStageEnabled(stage) {
    if (stage.locked) return true;
    const saved = boardConfig.enabled[stage.key];
    return typeof saved === 'boolean' ? saved : Boolean(stage.defaultOn || stage.custom);
  }
  function applicantHasStage(stageKey) { return C.groupApplicants(applicants).some(group => group.status === stageKey); }
  function visibleApplicantStages() {
    return orderedApplicantStages().filter(stage => applicantStageEnabled(stage) || applicantHasStage(stage.key));
  }

  const currentFlow = () => flows.find(flow => flow.id === currentId);
  const hasPermission = permission => Boolean(isOwner || (subscription?.active && teamMember?.[`can_${permission}`]));
  const canManageTeam = () => Boolean(isOwner || (subscription?.active && teamMember?.can_manage_team));
  const esc = C.esc;
  function hasUnpublishedChanges(flow) {
    if (!flow || flow.publicationStatus !== 'published' || !flow.activePublishedFlowId) return false;
    if (locallyUnpublishedFlows.has(flow)) return true;
    const updatedAt = Date.parse(flow.updatedAt || '');
    const publishedAt = Date.parse(flow.publishedAt || '');
    return !Number.isFinite(publishedAt) || (Number.isFinite(updatedAt) && updatedAt > publishedAt);
  }
  const publishingFlows = new WeakSet();
  let publishingCount = 0;
  function updatePublicationNotice() {
    const slot = root.querySelector('#publish-changes-slot');
    if (!slot) return;
    const flow = currentFlow();
    if (!hasUnpublishedChanges(flow)) { slot.innerHTML = ''; return; }
    slot.innerHTML = `<div class="unpublished-changes" role="status"><span>${t('You have changes that aren’t published yet.')}</span><button type="button" class="btn btn-sm btn-primary" id="publish-changes">${t('Publish changes')}</button></div>`;
    const button = slot.querySelector('#publish-changes');
    button.disabled = publishingFlows.has(flow);
    if (button.disabled) button.textContent = t('Publishing…');
    button.addEventListener('click', publishFlowChanges);
  }
  // internal: true for changes candidates never see (the people responsible), which do not count as unpublished changes.
  const save = ({ internal = false } = {}) => {
    const flow = currentFlow();
    if (!flow || !workspace) return;
    flowEditRevisions.set(flow, (flowEditRevisions.get(flow) || 0) + 1);
    if (!internal && flow.publicationStatus === 'published' && flow.activePublishedFlowId) locallyUnpublishedFlows.add(flow);
    if (!internal) flow.updatedAt = new Date().toISOString();
    updatePublicationNotice();
    const indicator = document.querySelector('.save-indicator');
    if (indicator) indicator.innerHTML = '<span class="status-dot"></span> ' + t('Saving…');
    clearTimeout(cloudSaveTimer);
    const runCloudSave = async () => {
      pendingCloudSave = null;
      try {
        await window.PathwayBackend.saveFlow(flow, workspace);
        if (flow.cloudId && currentFlow() === flow) setRoute(`flow=${flow.cloudId}`); // a brand-new flow only gets its id after the first save
        const item = document.querySelector('.save-indicator');
        if (item) item.innerHTML = '<span class="status-dot"></span> ' + t('Saved securely');
        updatePublicationNotice();
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { const current = document.querySelector('.save-indicator'); if (current) current.innerHTML = '<span class="status-dot"></span> ' + t('Saved to workspace'); }, 1800);
      } catch (error) {
        const item = document.querySelector('.save-indicator');
        if (item) item.innerHTML = '<span class="save-failed">' + t('Save failed') + '</span>';
        showToast(t('Could not save this flow: {reason}', { reason: error.message || t('check your connection') }));
      }
    };
    pendingCloudSave = runCloudSave;
    cloudSaveTimer = setTimeout(runCloudSave, 350);
  };
  // Keep the current page in the URL hash so a browser refresh returns to it. replaceState avoids polluting history.
  function setRoute(route) {
    const hash = `#${route}`;
    // Going to another page removes the Undo offer; refreshing the address of the SAME page does not (the automatic save does that about a second after a deletion).
    if (window.location.hash !== hash) clearUndoDelete();
    try {
      if (window.location.hash !== hash) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
    } catch (_) { /* Navigation still works without URL persistence. */ }
  }
  function cssToken(name, fallback) { return getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim() || fallback; }
  // `kind` 'error' paints the message red (used when something was refused, e.g. no AI credits left).
  function showToast(message, duration = 2400, kind) {
    toast.textContent = message; toast.classList.toggle('is-error', kind === 'error'); toast.classList.add('show'); clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), duration);
  }
  // Undo for a deleted step. It is offered ONLY right after the deletion: any other action (a click on something else, a key, adding or moving a step,
  // opening another page) removes the offer for good. Scrolling and dragging the empty canvas background (to look around) do not.
  let undoDelete = null;
  function clearUndoDelete() {
    if (undoDelete && undoDelete.onResize) window.removeEventListener('resize', undoDelete.onResize);
    undoDelete = null;
    document.getElementById('undo-delete-bar')?.remove();
  }
  function offerUndoDelete(flowId, snapshot, selectedBefore) {
    clearUndoDelete();
    undoDelete = { flowId, snapshot, selectedBefore };
    const bar = document.createElement('div');
    bar.id = 'undo-delete-bar'; bar.className = 'undo-bar'; bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>' + t('Step deleted') + '</span><button type="button" id="undo-delete-btn">' + t('Undo') + '</button>';
    document.body.appendChild(bar);
    // centred in the canvas area (not in the whole window: the settings panel sits on the right)
    const place = () => { const view = document.getElementById('workspace'); if (!view || !bar.isConnected) return; const box = view.getBoundingClientRect(); bar.style.left = (box.left + view.clientWidth / 2) + 'px'; };
    place();
    undoDelete.onResize = place;
    window.addEventListener('resize', place);
    bar.querySelector('#undo-delete-btn').addEventListener('click', restoreDeletedStep);
  }
  function restoreDeletedStep() {
    const state = undoDelete;
    const flow = state && currentId === state.flowId ? currentFlow() : null;
    if (!flow) { clearUndoDelete(); return; }
    flow.nodes = state.snapshot.nodes; flow.edges = state.snapshot.edges;
    selectedId = flow.nodes.some(node => node.id === state.selectedBefore) ? state.selectedBefore : flow.nodes.find(node => node.type === 'candidateInfo').id;
    clearUndoDelete();
    save(); renderEditor(); showToast(t('Step restored.'));
  }
  const CANVAS_THINGS = '.node, .port, .target-port, .edge-path, .edge-hit, .canvas-toolbar, button, input, textarea, select'; // same list the canvas uses to tell the background from a step
  ['pointerdown', 'keydown'].forEach(type => document.addEventListener(type, event => {
    if (!undoDelete) return;
    const target = event.target && event.target.closest ? event.target : null;
    if (target && target.closest('#undo-delete-bar')) return; // using the Undo button itself
    if (type === 'pointerdown' && target && target.closest('#workspace') && !target.closest(CANVAS_THINGS)) return; // dragging the empty background only moves the view
    if (type === 'keydown' && (event.key === 'Tab' || event.key === 'Shift')) return; // only moving the focus (keyboard users must be able to reach Undo)
    clearUndoDelete();
  }, true));
  window.addEventListener('hashchange', clearUndoDelete);

  function initials(name) { return (name || '?').trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase(); }
  function companySnapshot(company) { return company ? { id: company.id, name: company.name, description: company.description || '', logoPath: company.logoPath || null, logoUrl: company.logoUrl || '' } : null; }
  // In-app notifications: one entry per job with new candidates; it disappears when this person opens that job's board.
  let notifications = [];
  let mentionNotifs = [];
  // AI interviews (Witcher): bell notices for finished interviews, the state of each candidate's interview (key "jobId|e-mail"),
  // and whether a candidate opened from the bell should land on the AI Interview tab.
  let aiNotifs = [];
  let aiInterviewMap = new Map();
  let aiInterviewSignature = '';
  let pendingOpenAiTab = false;
  let pendingCandidateOpen = null;
  let notifLoadedAt = 0;
  let notifTimer = null;
  let notifObserver = null;
  const NOTIF_REFRESH_MS = 60000;
  const BELL_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
  async function refreshNotifications(force = false) {
    if (!workspace || !hasPermission('applicants')) { notifications = []; mentionNotifs = []; aiNotifs = []; interviewNotifs = []; cultureNotifs = []; behaviorNotifs = []; paintNotifications(); return; }
    if (!force && Date.now() - notifLoadedAt < 15000) return;
    try {
      notifications = await window.PathwayBackend.listFlowNotifications(workspace.id);
      notifLoadedAt = Date.now();
    } catch (error) { return; /* keep what we had; the next check tries again */ }
    try { mentionNotifs = await window.PathwayBackend.listCommentMentions(workspace.id); } catch (error) { /* keep what we had */ }
    try { aiNotifs = await window.PathwayBackend.listAiInterviewNotices(workspace.id); } catch (error) { /* keep what we had */ }
    try { interviewNotifs = await window.PathwayBackend.listCandidateInterviewNotices(workspace.id); } catch (error) { /* keep what we had */ }
    try { cultureNotifs = await window.PathwayBackend.listCultureTestNotices(workspace.id); } catch (error) { /* keep what we had */ }
    try { behaviorNotifs = await window.PathwayBackend.listBehaviorTestNotices(workspace.id); } catch (error) { /* keep what we had */ }
    if (interviewNotifs.some(item => item.state === 'reschedule_requested')) await loadInterviewProposals();
    // The notifications page, when open, follows the bell: it is redrawn only if something changed.
    if (root.querySelector('.notifications-page')) void refreshNotificationPage();
    // On the board, the interview tags (sent, completed, badge) follow what happened since the board was loaded.
    if (root.querySelector('.applicants-page') && !modalRoot.innerHTML) { void refreshAiInterviewTags(); void refreshInterviewTags(); void refreshResumeMatches(); void refreshCultureTests(); void refreshBehaviorTests(); }
    // Already looking at that job's board: show the new candidates there instead of lighting the bell.
    const onBoard = root.querySelector('.applicants-page') && !modalRoot.innerHTML;
    const showingThatJob = applicantFilter && notifications.some(item => item.flowId === applicantFilter);
    const showingAllJobs = !applicantFilter && notifications.length && !applicantSearch.trim() && applicants.length < APPLICANT_LIST_LIMIT;
    if (onBoard && (showingThatJob || showingAllJobs)) { void renderApplicants(); return; }
    paintNotifications();
  }
  function paintNotifications() {
    const host = root.querySelector('#notif'); if (!host) return;
    const badge = host.querySelector('.notif-badge'), menu = host.querySelector('.notif-menu'), button = host.querySelector('#notif-bell');
    const total = notifications.length + mentionNotifs.length + aiNotifs.length + interviewNotifs.length + cultureNotifs.length + behaviorNotifs.length;
    badge.textContent = total > 9 ? '9+' : String(total);
    badge.hidden = !total;
    button.setAttribute('aria-label', total ? t('Notifications, {count} unread', { count: total }) : t('Notifications'));
    const mentionItems = mentionNotifs.map(item => '<button type="button" class="notif-item" data-notif-mention-flow="' + esc(item.flowId) + '" data-notif-mention-email="' + esc(item.candidateEmail) + '"><span class="notif-text">' + notifMentionText(item.authorName) + '</span><span class="notif-sub">' + esc(item.candidateName) + (item.jobTitle ? ' · ' + esc(item.jobTitle) : '') + '</span></button>').join('');
    const aiItems = aiNotifs.map(item => '<button type="button" class="notif-item" data-notif-ai="' + esc(item.id) + '" data-notif-ai-flow="' + esc(item.flowId) + '" data-notif-ai-email="' + esc(item.candidateEmail) + '"><span class="notif-text">' + notifAiText(item.candidateName) + '</span><span class="notif-sub">' + notifImpressionText(item.impression) + (item.jobTitle ? ' · ' + esc(item.jobTitle) : '') + '</span></button>').join('');
    const interviewItems = interviewNotifs.map(item => '<button type="button" class="notif-item" data-notif-iv="' + esc(item.id) + '" data-notif-iv-flow="' + esc(item.flowId) + '" data-notif-iv-email="' + esc(item.candidateEmail) + '"><span class="notif-text">' + notifInterviewText(item.state, item.candidateName) + '</span><span class="notif-sub">' + interviewNoticeSub(item.id, item.jobTitle) + '</span></button>').join('');
    const cultureItems = cultureNotifs.map(item => '<button type="button" class="notif-item" data-notif-culture="' + esc(item.id) + '" data-notif-culture-flow="' + esc(item.flowId) + '" data-notif-culture-email="' + esc(item.candidateEmail) + '"><span class="notif-text">' + notifCultureText(item.candidateName) + '</span><span class="notif-sub">' + esc(CULTURE_LEVEL()[item.fitLevel] ? CULTURE_LEVEL()[item.fitLevel][0] : t('Culture fit')) + (item.jobTitle ? ' · ' + esc(item.jobTitle) : '') + '</span></button>').join('');
    const behaviorItems = behaviorNotifs.map(item => '<button type="button" class="notif-item" data-notif-behavior="' + esc(item.id) + '" data-notif-behavior-flow="' + esc(item.flowId) + '" data-notif-behavior-email="' + esc(item.candidateEmail) + '"><span class="notif-text">' + notifBehaviorText(item.candidateName) + '</span><span class="notif-sub">' + esc(t('Behavioral profile')) + (item.jobTitle ? ' · ' + esc(item.jobTitle) : '') + '</span></button>').join('');
    menu.innerHTML = (total
      ? interviewItems + cultureItems + behaviorItems + aiItems + mentionItems + notifications.map(item => '<button type="button" class="notif-item" data-notif-flow="' + esc(item.flowId) + '"><span class="notif-text">' + notifJobText(item.jobTitle) + '</span><span class="notif-sub">' + tn('{count} new candidate', '{count} new candidates', item.newCount) + (item.companyName ? ' · ' + esc(item.companyName) : '') + '</span></button>').join('')
      : `<div class="notif-empty">${t('You are all caught up.')}</div>`) + `<div class="notif-footer"><button type="button" class="notif-see-all" data-notif-all>${t('See all')}</button></div>`;
  }
  // Notification texts, shared by the bell and the notifications page (names are escaped before going into the sentence).
  const notifMentionText = author => t('{name} mentioned you in a comment', { name: '<strong>' + esc(author || t('A teammate')) + '</strong>' });
  const notifCultureText = candidate => t('{name} completed the culture fit test', { name: '<strong>' + esc(candidate) + '</strong>' });
  const notifBehaviorText = candidate => t('{name} completed the behavioral profile', { name: '<strong>' + esc(candidate) + '</strong>' });
  const notifAiText = candidate => t('{name} finished the AI interview', { name: '<strong>' + esc(candidate) + '</strong>' });
  const notifJobText = title => t('There are new applications for {job}', { job: '<strong>' + esc(title || t('Untitled role')) + '</strong>' });
  const notifImpressionText = impression => !impression ? t('Evaluation pending') : impression === 'positive' ? t('Positive impression') : impression === 'mixed' ? t('Mixed impression') : t('Negative impression');
  // Opens what a notification is about (the bell and the notifications page share this): a finished AI interview, a mention, or a job's new candidates.
  function openNotificationTarget(target) {
    const behaviorNotice = target.closest('[data-notif-behavior]');
    if (behaviorNotice) {
      const noticeId = behaviorNotice.dataset.notifBehavior;
      behaviorNotifs = behaviorNotifs.filter(item => item.id !== noticeId); paintNotifications();
      window.PathwayBackend.markBehaviorTestNoticeSeen(noticeId).catch(() => {});
      pendingCandidateOpen = { flowId: behaviorNotice.dataset.notifBehaviorFlow, email: String(behaviorNotice.dataset.notifBehaviorEmail || '').trim().toLowerCase() };
      pendingOpenBehaviorTab = true; applicantFilter = pendingCandidateOpen.flowId; applicantSearch = ''; void renderApplicants(); return true;
    }
    const cultureNotice = target.closest('[data-notif-culture]');
    if (cultureNotice) {
      const noticeId = cultureNotice.dataset.notifCulture;
      cultureNotifs = cultureNotifs.filter(item => item.id !== noticeId); paintNotifications();
      window.PathwayBackend.markCultureTestNoticeSeen(noticeId).catch(() => {});
      pendingCandidateOpen = { flowId: cultureNotice.dataset.notifCultureFlow, email: String(cultureNotice.dataset.notifCultureEmail || '').trim().toLowerCase() };
      pendingOpenCultureTab = true; applicantFilter = pendingCandidateOpen.flowId; applicantSearch = ''; void renderApplicants(); return true;
    }
    const interviewNotice = target.closest('[data-notif-iv]');
    if (interviewNotice) {
      const noticeId = interviewNotice.dataset.notifIv;
      interviewNotifs = interviewNotifs.filter(item => item.id !== noticeId); paintNotifications();
      window.PathwayBackend.markCandidateInterviewNoticeSeen(noticeId).catch(() => {});
      pendingCandidateOpen = { flowId: interviewNotice.dataset.notifIvFlow, email: String(interviewNotice.dataset.notifIvEmail || '').trim().toLowerCase() };
      pendingOpenInterviewTab = true; applicantFilter = pendingCandidateOpen.flowId; applicantSearch = ''; void renderApplicants(); return true;
    }
    const aiNotice = target.closest('[data-notif-ai]');
    if (aiNotice) {
      const noticeId = aiNotice.dataset.notifAi;
      aiNotifs = aiNotifs.filter(item => item.id !== noticeId); paintNotifications();
      window.PathwayBackend.markAiInterviewNoticeSeen(noticeId).catch(() => {});
      pendingCandidateOpen = { flowId: aiNotice.dataset.notifAiFlow, email: String(aiNotice.dataset.notifAiEmail || '').trim().toLowerCase() };
      pendingOpenAiTab = true; applicantFilter = pendingCandidateOpen.flowId; applicantSearch = ''; void renderApplicants(); return true;
    }
    const mention = target.closest('[data-notif-mention-flow]');
    if (mention) {
      pendingCandidateOpen = { flowId: mention.dataset.notifMentionFlow, email: String(mention.dataset.notifMentionEmail || '').trim().toLowerCase() };
      applicantFilter = pendingCandidateOpen.flowId; applicantSearch = ''; void renderApplicants(); return true;
    }
    const item = target.closest('[data-notif-flow]');
    if (!item) return false;
    applicantFilter = item.dataset.notifFlow; applicantSearch = ''; void renderApplicants(); return true;
  }
  function mountNotificationBell() {
    const actions = root.querySelector('.top-actions');
    if (!actions || actions.querySelector('#notif') || !workspace || !hasPermission('applicants')) return;
    const bellHost = actions.querySelector('.ws-switch'); (bellHost ? (html => bellHost.insertAdjacentHTML('afterend', html)) : (html => actions.insertAdjacentHTML('afterbegin', html)))('<div class="notif" id="notif"><button type="button" class="notif-btn" id="notif-bell" aria-haspopup="true" aria-expanded="false" aria-label="' + t('Notifications') + '">' + BELL_ICON + '<span class="notif-badge" hidden></span></button><div class="notif-menu" role="menu" hidden></div></div>');
    const host = actions.querySelector('#notif'), button = host.querySelector('#notif-bell'), menu = host.querySelector('.notif-menu');
    const setOpen = open => { menu.hidden = !open; button.setAttribute('aria-expanded', String(open)); };
    button.addEventListener('click', () => { setOpen(menu.hidden); if (!menu.hidden) void refreshNotifications(true); });
    menu.addEventListener('click', event => {
      if (event.target.closest('[data-notif-all]')) { setOpen(false); void renderNotifications(); return; }
      if (openNotificationTarget(event.target)) setOpen(false);
    });
    host.addEventListener('keydown', event => { if (event.key === 'Escape' && !menu.hidden) { setOpen(false); button.focus(); } });
    const closeOnOutside = event => {
      if (!host.isConnected) { document.removeEventListener('pointerdown', closeOnOutside, true); return; }
      if (!host.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutside, true);
    paintNotifications();
    void refreshNotifications();
  }
  // Called when the board of one job has loaded: that is "opening" its notification.
  function markFlowSeen(flowId) {
    if (!flowId) return;
    if (notifications.some(item => item.flowId === flowId)) { notifications = notifications.filter(item => item.flowId !== flowId); paintNotifications(); }
    window.PathwayBackend.markFlowNotificationSeen(flowId).catch(() => {});
  }
  // "All jobs" shows every candidate of the workspace (the backend returns at most this many, newest first).
  // Only when the whole list was shown can every job's notification be cleared safely.
  const APPLICANT_LIST_LIMIT = 1000;
  function markAllFlowsSeen() {
    const flowIds = notifications.map(item => item.flowId);
    if (!flowIds.length) return;
    notifications = []; paintNotifications();
    flowIds.forEach(flowId => window.PathwayBackend.markFlowNotificationSeen(flowId).catch(() => {}));
  }
  // ---- All notifications (page): the last 30 days, seen or not -------------------------------------------------------------------
  // "Today" and "This week" (the previous six days) are open; "Last 30 days" (the rest) is folded until the person opens it.
  let notificationPageRequestId = 0;
  let notificationMonthOpen = false;
  let notificationPageSignature = '';
  // Times follow the interface language (formatDate of i18n.js).
  function notificationTimeLabel(value, section) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const I18N = window.PathwayI18n;
    if (section === 'today') return I18N.formatDate(date, { hour: 'numeric', minute: '2-digit' });
    if (section === 'week') return I18N.formatDate(date, { weekday: 'short' }) + ', ' + I18N.formatDate(date, { hour: 'numeric', minute: '2-digit' });
    return I18N.formatDate(date, { month: 'short', day: 'numeric' });
  }
  function notificationRowHtml(item, section) {
    let attrs = '', icon = '', text = '', sub = '';
    if (item.kind === 'mention') {
      attrs = 'data-notif-mention-flow="' + esc(item.flowId) + '" data-notif-mention-email="' + esc(item.candidateEmail) + '"';
      icon = '<span class="notif-row-icon is-mention" aria-hidden="true">@</span>';
      text = notifMentionText(item.authorName);
      sub = esc(item.candidateName) + (item.jobTitle ? ' · ' + esc(item.jobTitle) : '');
    } else if (item.kind === 'candidate_interview') {
      attrs = 'data-notif-iv="' + esc(item.id) + '" data-notif-iv-flow="' + esc(item.flowId) + '" data-notif-iv-email="' + esc(item.candidateEmail) + '"';
      icon = '<span class="notif-row-icon is-interview" aria-hidden="true">' + INTERVIEW_ICON.replace('width="11" height="11"', 'width="18" height="18"') + '</span>';
      text = notifInterviewText(item.state, item.candidateName);
      sub = interviewNoticeSub(item.id, item.jobTitle);
    } else if (item.kind === 'ai_interview') {
      attrs = 'data-notif-ai="' + esc(item.id) + '" data-notif-ai-flow="' + esc(item.flowId) + '" data-notif-ai-email="' + esc(item.candidateEmail) + '"';
      icon = '<span class="notif-row-icon is-ai" aria-hidden="true">✦</span>';
      text = notifAiText(item.candidateName);
      sub = notifImpressionText(item.impression) + (item.jobTitle ? ' · ' + esc(item.jobTitle) : '');
    } else if (item.kind === 'culture_test') {
      attrs = 'data-notif-culture="' + esc(item.id) + '" data-notif-culture-flow="' + esc(item.flowId) + '" data-notif-culture-email="' + esc(item.candidateEmail) + '"';
      icon = '<span class="notif-row-icon is-culture" aria-hidden="true">' + CARD_CULTURE_ICON.replace('width="13" height="13"', 'width="18" height="18"') + '</span>';
      text = notifCultureText(item.candidateName);
      sub = esc(CULTURE_LEVEL()[item.impression] ? CULTURE_LEVEL()[item.impression][0] : t('Culture fit')) + (item.jobTitle ? ' · ' + esc(item.jobTitle) : '');
    } else if (item.kind === 'behavior_test') {
      attrs = 'data-notif-behavior="' + esc(item.id) + '" data-notif-behavior-flow="' + esc(item.flowId) + '" data-notif-behavior-email="' + esc(item.candidateEmail) + '"';
      icon = '<span class="notif-row-icon is-behavior" aria-hidden="true">' + CARD_BEHAVIOR_ICON.replace('width="13" height="13"', 'width="18" height="18"') + '</span>';
      text = notifBehaviorText(item.candidateName);
      sub = esc(t('Behavioral profile')) + (item.jobTitle ? ' · ' + esc(item.jobTitle) : '');
    } else {
      attrs = 'data-notif-flow="' + esc(item.flowId) + '"';
      icon = '<span class="notif-row-icon is-candidates" aria-hidden="true">' + ICONS.applicants + '</span>';
      text = notifJobText(item.jobTitle);
      sub = tn('{count} new candidate', '{count} new candidates', item.newCount) + (item.companyName ? ' · ' + esc(item.companyName) : '');
    }
    return '<button type="button" class="notif-row' + (item.seen ? '' : ' is-unread') + '" ' + attrs + '>' + icon + '<span class="notif-row-body"><span class="notif-text">' + text + '</span><span class="notif-sub">' + sub + '</span></span><span class="notif-row-time">' + esc(notificationTimeLabel(item.at, section)) + '</span>' + (item.seen ? '' : '<span class="notif-unread-dot" role="img" aria-label="' + t('Unread') + '"></span>') + '</button>';
  }
  function paintNotificationPage(items) {
    const content = root.querySelector('#notifications-content');
    if (!content) return;
    content.setAttribute('aria-busy', 'false');
    const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
    const startOfWeek = new Date(startOfToday); startOfWeek.setDate(startOfWeek.getDate() - 6);
    const today = [], week = [], month = [];
    for (const item of items) {
      const at = new Date(item.at);
      if (Number.isNaN(at.getTime())) continue;
      (at >= startOfToday ? today : at >= startOfWeek ? week : month).push(item);
    }
    notificationPageSignature = startOfToday.getTime() + '|' + JSON.stringify(items); // the day matters too: at midnight things move from Today to This week
    const unread = list => list.filter(item => !item.seen).length;
    const count = list => '<span class="notif-section-count">' + list.length + (unread(list) ? ' · ' + t('{count} unread', { count: unread(list) }) : '') + '</span>';
    const open = (title, list, section, empty) => '<section class="notif-section"><h2 class="notif-section-title">' + title + ' ' + count(list) + '</h2><div class="notif-list">' + (list.length ? list.map(item => notificationRowHtml(item, section)).join('') : '<p class="notif-section-empty">' + empty + '</p>') + '</div></section>';
    content.innerHTML = open(t('Today'), today, 'today', t('Nothing new today.')) + open(t('This week'), week, 'week', t('Nothing else this week.')) +
      '<section class="notif-section"><h2 class="notif-section-heading"><button type="button" class="notif-section-toggle" id="notif-month-toggle" aria-expanded="' + notificationMonthOpen + '" aria-controls="notif-month-list"><span class="notif-chevron" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 4.5 13 10l-5.5 5.5"/></svg></span><span class="notif-section-title">' + t('Last 30 days') + '</span> ' + count(month) + '</button></h2>' +
      '<div class="notif-list" id="notif-month-list"' + (notificationMonthOpen ? '' : ' hidden') + '>' + (month.length ? month.map(item => notificationRowHtml(item, 'month')).join('') : '<p class="notif-section-empty">' + t('Nothing older than this week.') + '</p>') + '</div></section>';
  }
  // Asks again while the page is open (the bell's check calls this); nothing is redrawn unless the list or the day changed.
  async function refreshNotificationPage() {
    if (!workspace || !hasPermission('applicants') || !notificationPageSignature) return; // the first load has not finished (or failed): it paints by itself
    const requestId = ++notificationPageRequestId;
    try {
      const items = await window.PathwayBackend.listNotificationHistory(workspace.id);
      if (requestId !== notificationPageRequestId || !root.querySelector('.notifications-page')) return;
      const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
      if (startOfToday.getTime() + '|' + JSON.stringify(items) === notificationPageSignature) return;
      if (items.some(item => item.kind === 'candidate_interview' && item.state === 'reschedule_requested')) await loadInterviewProposals();
      paintNotificationPage(items);
    } catch (error) { /* keep what is on the screen; the next check tries again */ }
  }
  async function renderNotifications() {
    if (!workspace || !hasPermission('applicants')) return renderAccessMessage('applicants');
    setRoute('notifications');
    currentId = null; selectedId = null;
    notificationMonthOpen = false; // every visit starts with "Last 30 days" folded
    notificationPageSignature = '';
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('')}<main class="notifications-page"><div class="reports-heading"><div><h1>${t('Notifications')}</h1><p>${t('Everything you were notified about in the last 30 days, including what you have already seen.')}</p></div><button class="btn" type="button" id="notif-configure">${t('Configure notifications')}</button></div><div id="notifications-content" aria-live="polite" aria-busy="true"></div></main></div></div>`;
    bindSidebar(); bindPlanControl();
    root.querySelector('#brand-home')?.addEventListener('click', event => { event.preventDefault(); hasPermission('flows') ? renderDashboard() : renderAccessMessage('flows'); });
    root.querySelector('#notif-configure')?.addEventListener('click', () => { void showNotificationSettings(); });
    const content = root.querySelector('#notifications-content');
    content.addEventListener('click', event => {
      const toggle = event.target.closest('#notif-month-toggle');
      if (toggle) {
        notificationMonthOpen = !notificationMonthOpen;
        toggle.setAttribute('aria-expanded', String(notificationMonthOpen));
        content.querySelector('#notif-month-list').hidden = !notificationMonthOpen;
        return;
      }
      const row = event.target.closest('.notif-row');
      if (row) openNotificationTarget(row);
    });
    const requestId = ++notificationPageRequestId;
    content.innerHTML = '<p class="rpt-empty">' + t('Loading…') + '</p>';
    try {
      const items = await window.PathwayBackend.listNotificationHistory(workspace.id);
      if (requestId !== notificationPageRequestId || !root.querySelector('.notifications-page')) return;
      if (items.some(item => item.kind === 'candidate_interview' && item.state === 'reschedule_requested')) await loadInterviewProposals();
      paintNotificationPage(items);
    } catch (error) {
      if (requestId !== notificationPageRequestId || !root.querySelector('.notifications-page')) return;
      content.setAttribute('aria-busy', 'false');
      content.innerHTML = '<div class="auth-error show" role="alert">' + esc(t('Could not load the notifications: {reason}', { reason: error.message || t('check your connection and try again') })) + '</div><button class="btn" id="notifications-retry" style="margin-top:12px">' + t('Try again') + '</button>';
      content.querySelector('#notifications-retry')?.addEventListener('click', () => { void renderNotifications(); });
    }
  }
  // New-candidate e-mails (owner decisions 2026-12-17): each person chooses, for the workspace open now, a daily summary at 8 AM
  // (default), an e-mail as candidates arrive (grouped every 15 minutes) or nothing. Same candidates as the bell.
  const NEW_CANDIDATE_EMAIL_MODES = [
    ['daily', 'Daily summary', 'One e-mail at 8 AM with the candidates of the last 24 hours. No e-mail on days without new candidates.'],
    ['instant', 'As they arrive', 'An e-mail shortly after new candidates apply. Candidates who arrive close together come in the same e-mail.'],
    ['off', 'Off', 'No e-mail. New candidates still show in the bell.'],
  ];
  async function showNotificationSettings() {
    if (!workspace || !hasPermission('applicants')) return;
    const ws = workspace;
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${esc(ws.name)}</div><h2>${t('Configure notifications')}</h2><p>${t('E-mails about new candidates in the jobs you follow in this workspace. Each workspace has its own choice.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div id="notif-settings-body"><p class="field-help">${t('Loading…')}</p></div>`);
    const body = modalRoot.querySelector('#notif-settings-body');
    const bindModalClose = () => body?.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', closeModal));
    let mode = 'daily';
    try { mode = await window.PathwayBackend.getNewCandidateEmailSetting(ws.id); }
    catch (error) { if (body) body.innerHTML = '<div class="auth-error show" role="alert">' + esc(error.message || t('Please try again.')) + '</div><div class="modal-actions"><button class="btn" type="button" data-close>' + t('Close') + '</button></div>'; bindModalClose(); return; }
    if (!body || !body.isConnected) return;
    body.innerHTML = `<fieldset class="notif-settings-options"><legend class="form-label">${t('E-mail me about new candidates')}</legend><div class="downgrade-options">${NEW_CANDIDATE_EMAIL_MODES.map(([value, label, help]) => `<label class="downgrade-option"><input type="radio" name="new-candidate-email" value="${value}"${value === mode ? ' checked' : ''}><span><strong>${t(label)}</strong><small>${t(help)}</small></span></label>`).join('')}</div></fieldset><div class="auth-error" id="notif-settings-error" role="alert"></div><div class="modal-actions"><button class="btn" type="button" data-close>${t('Cancel')}</button><button class="btn btn-primary" type="button" id="notif-settings-save">${t('Save')}</button></div>`;
    bindModalClose();
    const save = body.querySelector('#notif-settings-save');
    save.addEventListener('click', async () => {
      const chosen = body.querySelector('input[name="new-candidate-email"]:checked')?.value || 'daily';
      save.disabled = true;
      try {
        await window.PathwayBackend.setNewCandidateEmailSetting(ws.id, chosen);
        closeModal();
        showToast(chosen === 'off' ? t('New-candidate e-mails turned off.') : chosen === 'instant' ? t('You will get an e-mail as new candidates arrive.') : t('You will get a daily summary at 8 AM.'));
      } catch (error) {
        save.disabled = false;
        const box = body.querySelector('#notif-settings-error');
        if (box) { box.textContent = error.message || t('Please try again.'); box.classList.add('show'); }
      }
    });
  }
  function startNotifications() {
    if (!notifObserver) { notifObserver = new MutationObserver(() => mountNotificationBell()); notifObserver.observe(root, { childList: true }); }
    if (!notifTimer) {
      notifTimer = setInterval(() => { if (document.visibilityState === 'visible') void refreshNotifications(true); }, NOTIF_REFRESH_MS);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void refreshNotifications(); });
    }
    notifications = []; aiNotifs = []; interviewNotifs = []; cultureNotifs = []; notifLoadedAt = 0; mountNotificationBell();
  }
  // ---- Human interviews (the Interview column): tag on the card, schedule window, tab in the candidate panel, bell notices -----------
  // Plan: plano-entrevistas.md. The browser only READS the interviews (database policy); every change goes through the checked
  // `interviews` function. Moving a card into the column creates a waiting row ("Waiting to be scheduled") by itself; a single move
  // opens the schedule window, a bulk move (Select mode) does not. Leaving the column never cancels anything.
  let interviewNames = new Map(); // "jobId|e-mail" -> the candidate's name, for the windows opened from the Interviews page (where the Applicants list is not loaded)
  let interviewMap = new Map(); // "jobId|e-mail" -> the interview in play for that candidate (the newest one when none is in play)
  let interviewSignature = '';
  let interviewNotifs = [];
  // The times a candidate suggested when asking for another time: interview id -> ["2026-12-03T14:00", ...] (wall-clock time in the interview's zone). Read with the interviews (database policy), only when a notice needs it.
  let interviewProposals = new Map();
  let interviewEarlier = new Map(); // key -> how many interviews (not waiting ones) the candidate already had: a new round is not the first one
  let pendingOpenInterviewTab = false;
  const INTERVIEW_OPEN = ['awaiting_schedule', 'invited', 'confirmed', 'declined', 'reschedule_requested'];
  const INTERVIEW_ON = ['invited', 'confirmed', 'declined', 'reschedule_requested']; // scheduled and not finalized
  // Nellio meeting rooms (plano-reunioes.md, Phase 2): a link of our own room, and "Join meeting" for any online interview that is on.
  const NELLIO_MEETING_LINK = /\/(meeting\.html|lab\/room\.html)#[A-Za-z0-9_-]{20,}$/;
  // A Nellio room has two links (2026-11-25): the CANDIDATE link (meeting_link, in the candidate's e-mails) and the TEAM link, the one the
  // team uses ("Join meeting"): the role in the room comes from the link. Any other link (Meet, Zoom) is the same for everyone.
  const teamJoinLink = row => (row && NELLIO_MEETING_LINK.test(String(row.meetingLink || '')) ? row.teamMeetingLink || null : (row && row.meetingLink) || null);
  // The Nellio room closes 2 hours after the start (same rule as CLOSE_AFTER_MINUTES in the meetings function): after that there is nothing to join.
  const INTERVIEW_ROOM_CLOSE_MS = 2 * 60 * 60 * 1000;
  const interviewRoomClosed = row => Boolean(row && row.startsAt && new Date(row.startsAt).getTime() + INTERVIEW_ROOM_CLOSE_MS <= Date.now());
  const interviewJoinable = row => Boolean(row && row.kind === 'online' && teamJoinLink(row) && INTERVIEW_ON.includes(row.state) && !interviewRoomClosed(row));
  // On the local app (localhost), a staging room link (nellio.app/lab/room.html) opens the local copy of the room, which shares the sign-in of the app.
  const meetingHref = link => (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /^https:\/\/nellio\.app\/lab\/room\.html#/.test(link) ? 'meeting.html' + link.slice(link.indexOf('#')) : link);
  const openInterviewMeeting = row => { if (interviewJoinable(row)) window.open(meetingHref(teamJoinLink(row)), '_blank', 'noopener'); };
  // The link shown to the team in the details: for a Nellio room it is the TEAM link, never the candidate's (owner, 2026-11-25: the team
  // does not see the candidate link). Under it, a note: it is not for the candidate, who gets their own link with Re-send link.
  const candidateLinkNote = (row, inMenu) => (NELLIO_MEETING_LINK.test(String(row.meetingLink || '')) ? '<span class="team-permission-hint iv-link-note">' + esc(inMenu ? t('Do not share this link with the candidate. If needed, use Re-send link in the ⋮ menu.') : t('Do not share this link with the candidate. If needed, click Re-send link below.')) + '</span>' : '');
  const meetingLinkLabel = row => (NELLIO_MEETING_LINK.test(String(row.meetingLink || '')) ? t('Team link') : t('Meeting link'));
  const interviewStarted = row => Boolean(row && row.startsAt && new Date(row.startsAt).getTime() <= Date.now());
  // Once someone opened the Nellio meeting room the interview can no longer be edited or cancelled (owner decision, 2026-11-24; the server refuses too).
  const interviewRoomOpened = row => Boolean(row && row.roomOpenedAt);
  // "Re-send link": the details and the link go again to the candidate and the responsible people, while the interview is on and until its end time.
  const interviewResendable = row => Boolean(row && (row.state === 'invited' || row.state === 'confirmed') && row.startsAt && new Date(row.startsAt).getTime() + (row.durationMinutes || 0) * 60000 > Date.now());
  const interviewResendLabel = row => (row && row.kind === 'online' && row.meetingLink ? t('Re-send link') : t('Re-send e-mail'));
  const interviewResendToast = result => showToast(result.emailSent === false ? t(result.warning || 'The e-mail could not be sent. Try again.') : t('Sent again to the candidate and the responsible people.'));
  // The time has passed and nobody registered the result yet ("Waiting for results": the screen decides, the state still says invited / confirmed /...).
  // Interviews that an older version closed by itself (finished, no result) count too, so a person can still register how they went.
  const interviewAwaitingResult = row => Boolean(row && (INTERVIEW_ON.includes(row.state) || (row.state === 'finished' && !row.resultAt)) && interviewStarted(row));
  const interviewFor = (flowId, email) => interviewMap.get(aiInterviewKey(flowId, email)) || null;
  const INTERVIEW_ICON = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M8 3.5v4M16 3.5v4M4 10h16"/></svg>';
  // rows arrive newest first: one in play wins over a finished or cancelled one
  function setInterviews(rows) {
    const next = new Map();
    for (const row of rows) {
      const key = aiInterviewKey(row.flowId, row.email);
      const have = next.get(key);
      // newest first: one in play wins; a cancelled latest round gives way to an earlier round that has a result
      if (!have || (!INTERVIEW_OPEN.includes(have.state) && INTERVIEW_OPEN.includes(row.state)) || (have.state === 'cancelled' && row.state === 'finished')) next.set(key, row);
    }
    interviewMap = next;
    interviewEarlier = new Map();
    for (const row of rows) if (row.state !== 'awaiting_schedule') { const key = aiInterviewKey(row.flowId, row.email); interviewEarlier.set(key, (interviewEarlier.get(key) || 0) + 1); }
    interviewSignature = rows.map(row => row.id + row.state + row.sequence + (row.startsAt || '') + (row.resultAt || '') + (row.resultReason || '') + (row.resultImpression || '') + String(row.resultRecommended)).join('|');
  }
  async function refreshInterviewTags(force = false) {
    if (!workspace || !hasPermission('applicants')) return;
    try {
      const rows = await window.PathwayBackend.listCandidateInterviews(workspace.id, applicantFilter);
      const before = interviewSignature;
      setInterviews(rows);
      if (interviewSignature !== before && root.querySelector('.applicants-page') && (force || !modalRoot.innerHTML)) renderApplicantBoard();
    } catch (error) { /* keep what the board shows; the next check tries again */ }
  }
  // The date and time of an interview as the recruiter who scheduled it wrote it (the interview's own time zone), in the interface language.
  function interviewWhen(row, options = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) {
    const date = row && row.startsAt ? new Date(row.startsAt) : null;
    if (!date || Number.isNaN(date.getTime())) return '';
    try { return window.PathwayI18n.formatDate(date, { ...options, timeZone: row.timeZone || undefined }); }
    catch (error) { return window.PathwayI18n.formatDate(date, options); }
  }
  // [label, tone] of the small tag on a candidate's card (only while an interview is in play)
  function interviewTag(row) {
    if (interviewAwaitingResult(row)) return ['Waiting for results', 'warn'];
    // the result of an interview that was finalized (the card keeps showing it; a cancelled one is shown only when nothing else happened)
    if (row && row.state === 'finished' && row.resultAt) {
      if (row.resultReason === 'no_show') return ['Candidate did not show up', 'warn'];
      const tone = row.resultImpression === 'positive' ? 'ok' : row.resultImpression === 'negative' ? 'warn' : 'wait';
      return [row.resultReason === 'held' ? 'Interview held' : 'Interview finished', tone];
    }
    if (row && row.state === 'cancelled') return ['Interview cancelled', 'warn'];
    switch (row && row.state) {
      case 'awaiting_schedule': return ['Waiting to be scheduled', 'warn'];
      case 'invited': return ['Interview invite sent', 'wait'];
      case 'confirmed': return ['Interview confirmed', 'ok'];
      case 'declined': return ['Denied the interview', 'warn'];
      case 'reschedule_requested': return ['Asked for another time', 'warn'];
      default: return null;
    }
  }
  // The recommendation seal: an icon on the card, the icon with the word in the candidate's panel and in the Interview tab.
  const RECOMMEND_SEAL_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"/><path d="m9 12 2 2 4-4" fill="none"/></svg>';
  // The team recommends the candidate: the interview shown for them (the latest one that is not cancelled) was finalized with the recommendation on.
  const interviewRecommended = row => Boolean(row && row.state === 'finished' && row.resultAt && row.resultRecommended === true);
  function recommendSeal(withWord) {
    const label = t('Recommended');
    return withWord
      ? '<span class="ai-recommend-chip" title="' + label + '">' + RECOMMEND_SEAL_SVG + '<span>' + label + '</span></span>'
      : '<span class="ai-recommend" role="img" aria-label="' + label + '" title="' + label + '">' + RECOMMEND_SEAL_SVG + '</span>';
  }
  // On the card of a finalized interview: the impression (a thumb, like the AI interview) and, when the team recommends the candidate, the seal next to it.
  function interviewBadges(row) {
    if (!row || row.state !== 'finished' || !row.resultAt) return '';
    const impression = aiImpressionBadge(row.resultImpression);
    const seal = interviewRecommended(row) ? recommendSeal(false) : '';
    return impression || seal ? '<span class="ai-badges">' + impression + seal + '</span>' : '';
  }
  // What the Interview filter of the Applicants page can ask about a candidate's interview (the one the card shows): its stage, the result and the
  // impression of a finalized one, and whether the team recommends the candidate. "none" = no interview at all.
  function interviewFilterKeys(row) {
    const keys = new Set();
    if (!row) { keys.add('none'); return keys; }
    if (interviewAwaitingResult(row)) keys.add('waiting_results');
    else if (row.state === 'finished' && row.resultAt) {
      keys.add(row.resultReason === 'held' ? 'held' : row.resultReason === 'no_show' ? 'no_show' : 'other');
      if (row.resultImpression) keys.add(row.resultImpression);
    } else keys.add(row.state); // awaiting_schedule, invited, confirmed, declined, reschedule_requested, cancelled
    if (interviewRecommended(row)) keys.add('recommended');
    return keys;
  }
  function interviewCardHtml(row) {
    const tag = interviewTag(row);
    if (!tag) return '';
    const when = (row.state === 'invited' || row.state === 'confirmed') && !interviewAwaitingResult(row) ? interviewWhen(row) : '';
    const badges = interviewBadges(row);
    return '<div class="applicant-card-ai applicant-card-interview ai-tone-' + tag[1] + '"><span class="ai-tag-icon">' + INTERVIEW_ICON + '</span><span class="ai-tag-text">' + esc(t(tag[0]) + (when ? ' · ' + when : '')) + '</span>' + badges + '</div>';
  }
  // The candidate in the board data for a job and e-mail (name and job title for the windows).
  function interviewCandidate(row) {
    const group = C.groupApplicants(applicants).find(item => item.latest.flow_id === row.flowId && String(item.latest.candidate_email || '').trim().toLowerCase() === row.email);
    const flow = flows.find(item => item.cloudId === row.flowId) || applicantFlowLabels.find(item => item.cloudId === row.flowId);
    return { group, name: group ? group.latest.candidate_name : (interviewNames.get(row.flowId + '|' + row.email) || row.email), jobTitle: (flow && flow.jobTitle) || '' };
  }
  // "UTC-3", "UTC+5:30", "UTC": the difference of a time zone to UTC on a given day (it changes with summer time).
  function interviewZoneOffset(zone, day) {
    const date = new Date((/^\d{4}-\d{2}-\d{2}$/.test(day || '') ? day : new Date().toISOString().slice(0, 10)) + 'T12:00:00Z');
    try {
      const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(date).find(item => item.type === 'timeZoneName');
      const match = part && /GMT([+-])(\d{2}):(\d{2})/.exec(part.value);
      return match ? 'UTC' + match[1] + Number(match[2]) + (match[3] !== '00' ? ':' + match[3] : '') : 'UTC';
    } catch (error) { return ''; }
  }
  function interviewZoneLabel(zone, day) {
    const name = zone.replace(/_/g, ' ');
    const offset = interviewZoneOffset(zone, day);
    return !offset || zone === 'UTC' ? name : name + ' · ' + offset;
  }
  function interviewTimeZones(selected) {
    let zones = [];
    try { zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []; } catch (error) { zones = []; }
    if (!zones.length) zones = ['UTC', 'America/Sao_Paulo', 'America/New_York', 'America/Los_Angeles', 'America/Mexico_City', 'America/Bogota', 'America/Argentina/Buenos_Aires', 'Europe/London', 'Europe/Lisbon', 'Europe/Madrid', 'Europe/Paris', 'Asia/Tokyo', 'Australia/Sydney'];
    if (selected && !zones.includes(selected)) zones.unshift(selected);
    return zones;
  }
  // The "Schedule interview" window: opened after a card is moved into the Interview column, and from the candidate's Interview tab
  // (schedule, edit, or schedule a new time after the candidate asked for another). Closing it leaves the candidate waiting to be scheduled.
  // options.afterClose: what to do when the window is closed or the invitation was sent (for example, open the candidate's panel again).
  function openScheduleInterviewModal(row, options = {}) {
    const B = window.PathwayBackend;
    const who = interviewCandidate(row);
    const editing = INTERVIEW_ON.includes(row.state);
    // A NEW round (the candidate already had an interview): no "Schedule later", only send or cancel; cancelling throws the empty row away, so the earlier interview shows again.
    const newRound = row.state === 'awaiting_schedule' && (Boolean(options.rowPromise) || (interviewEarlier.get(aiInterviewKey(row.flowId, row.email)) || 0) > 0);
    let invitationSent = false;
    // A new round opened from the tab: the window opens at once and the row is made in the background (options.rowPromise); sending waits for it.
    const pendingRow = options.rowPromise || null;
    const browserZone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (error) { return 'UTC'; } })();
    const zone = row.timeZone || browserZone;
    const pastRow = row.state !== 'awaiting_schedule' && interviewStarted(row); // its time has passed: the new time must be chosen again
    const day = row.localStart && !pastRow ? row.localStart.slice(0, 10) : '';
    const time = row.localStart && !pastRow ? row.localStart.slice(11, 16) : '';
    const kind = row.kind || 'online';
    const minutes = row.durationMinutes || 30;
    const pad = number => String(number).padStart(2, '0');
    const isoDay = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    const today = new Date();
    const lastDay = new Date(today.getFullYear(), today.getMonth() + 6, today.getDate() - 1);
    const suggested = (row.state === 'reschedule_requested' ? row.proposedTimes : []).map(item => String(item.local || '')).filter(Boolean);
    // Who is told when the candidate answers: the interview's own list, which starts as the job's responsible people (empty = as the job says).
    const jobOfInterview = flows.find(item => item.cloudId === row.flowId);
    let responsibleIds = (row.responsibleIds && row.responsibleIds.length ? row.responsibleIds : (jobOfInterview && jobOfInterview.responsibleIds) || []).slice();
    const suggestedHtml = suggested.length ? `<div class="field-group"><label>${t('The candidate suggested')}</label><div class="interview-chips">${suggested.map(local => `<button class="btn btn-sm" type="button" data-iv-suggested="${esc(local)}">${esc(local.replace('T', ' '))}</button>`).join('')}</div></div>` : '';
    const requestNote = row.state === 'reschedule_requested' && row.responseNote ? `<div class="ai-note"><strong>${t('Message from the candidate')}</strong> ${esc(row.responseNote)}</div>` : '';
    const pastNote = pastRow ? `<div class="ai-note">${t('The time of this interview has passed. Choose a new day and time: the candidate gets an updated invitation.')}</div>` : '';
    setLayer(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Interview')}</div><h2>${editing ? t('Edit interview') : t('Schedule interview')}</h2><p>${esc(who.name)}${who.jobTitle ? ' · ' + esc(who.jobTitle) : ''}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div>
      <form id="schedule-interview-form" novalidate>
        ${pastNote}${requestNote}${suggestedHtml}
        <div class="field-group"><div class="interview-kind" role="group" aria-label="${t('Format')}"><button class="btn${kind === 'online' ? ' btn-primary' : ''}" type="button" data-iv-kind="online" aria-pressed="${kind === 'online'}">${t('Online')}</button><button class="btn${kind === 'in_person' ? ' btn-primary' : ''}" type="button" data-iv-kind="in_person" aria-pressed="${kind === 'in_person'}">${t('In person')}</button></div><input type="hidden" id="iv-kind" value="${kind === 'in_person' ? 'in_person' : 'online'}"></div>
        <div class="field-group" id="iv-link-field"><label for="iv-link">${t('Meeting link')}</label><input class="text-input" id="iv-link" type="url" maxlength="500" placeholder="${esc(t('https://link.com or leave empty to send later.'))}" value="${esc(row.meetingLink || '')}">${B.meetingsEnabled ? `<div class="iv-nellio iv-nellio-room" id="iv-nellio-room" hidden><span class="iv-nellio-room-text">${t('Nellio meeting room generated.')}</span><button class="btn btn-sm" type="button" id="iv-nellio-remove">${t('Remove')}</button></div><div class="iv-nellio"><button class="btn btn-sm" type="button" id="iv-nellio">${t('Generate Nellio link')}</button><p class="team-permission-hint" id="iv-nellio-hint">${t('A video room in Nellio, nothing to install. Transcript and minutes.')}</p></div><div class="iv-ai" id="iv-ai" hidden><label class="iv-switch"><input type="checkbox" id="iv-ai-transcript" role="switch"${row.transcriptionEnabled === false ? '' : ' checked'}><span class="iv-switch-track" aria-hidden="true"></span><span class="iv-switch-text">${t('Transcription')}</span></label><label class="iv-switch"><input type="checkbox" id="iv-ai-minutes" role="switch"${row.transcriptionEnabled === false || row.minutesEnabled === false ? '' : ' checked'}${row.transcriptionEnabled === false ? ' disabled' : ''}><span class="iv-switch-track" aria-hidden="true"></span><span class="iv-switch-text">${t('Minutes')}</span></label><p class="team-permission-hint">${t('Automatic transcription and minutes use AI credits.')}</p></div>` : ''}</div>
        <div class="field-group" id="iv-address-field" hidden><label for="iv-address">${t('Address')}</label><input class="text-input" id="iv-address" maxlength="300" value="${esc(row.address || '')}"></div>
        <div class="field-row iv-when-row"><div class="field-group"><label for="iv-day">${t('Day')}</label><input class="text-input" id="iv-day" type="date" min="${isoDay(today)}" max="${isoDay(lastDay)}" value="${esc(day)}"></div><div class="field-group"><label for="iv-time">${t('Time')}</label><input class="text-input" id="iv-time" type="time" value="${esc(time)}"></div><div class="field-group"><label for="iv-zone">${t('Time zone')}</label><select class="text-input" id="iv-zone">${interviewTimeZones(zone).map(name => `<option value="${esc(name)}"${name === zone ? ' selected' : ''}>${esc(interviewZoneLabel(name, day))}</option>`).join('')}</select></div></div>
        <div class="field-group"><label for="iv-minutes">${t('Duration (minutes)')}</label><div class="interview-duration"><button class="btn btn-sm" type="button" data-iv-minutes="30">${t('30 min')}</button><button class="btn btn-sm" type="button" data-iv-minutes="60">${t('1 hour')}</button><input class="text-input" id="iv-minutes" type="number" min="5" max="480" step="5" value="${minutes}" aria-label="${t('Duration (minutes)')}"></div></div>
        <div class="field-group"><label for="iv-notes">${t('Notes for the candidate (optional)')}</label><textarea class="text-area" id="iv-notes" rows="2" maxlength="1000">${esc(row.notes || '')}</textarea></div>
        ${editing ? '' : `<div class="field-group"><span class="form-label" id="iv-responsible-label">${t('Responsible for the interview')}</span><div id="iv-responsible"></div><p class="team-permission-hint">${t('They are told when the candidate answers.')}</p></div>`}
        <p class="settings-delete-error" id="iv-error" role="alert" hidden></p>
        <div class="modal-actions"><button class="btn" type="button" data-close>${row.state === 'awaiting_schedule' && !newRound ? t('Schedule later') : t('Cancel')}</button><button class="btn btn-primary" id="iv-send" type="submit">${editing ? t('Send updated invitation') : t('Send invitation')}</button></div>
      </form>`);
    const form = modalRoot.querySelector('#schedule-interview-form');
    const field = id => form.querySelector('#' + id);
    const error = field('iv-error');
    const showKind = () => { const online = field('iv-kind').value === 'online'; field('iv-link-field').hidden = !online; field('iv-address-field').hidden = online; };
    const markMinutes = () => form.querySelectorAll('[data-iv-minutes]').forEach(button => button.classList.toggle('is-active', button.dataset.ivMinutes === String(field('iv-minutes').value)));
    showKind(); markMinutes();
    // The two lists of this window are the application's own list (same as the filters), not the browser's native select.
    upgradeSelect(field('iv-zone'), { search: true, empty: t('No time zones match') });
    // the offsets follow the chosen day (summer time moves them)
    field('iv-day').addEventListener('change', () => { for (const option of field('iv-zone').options) option.textContent = interviewZoneLabel(option.value, field('iv-day').value); });
    if (!editing) mountResponsibleField(form.querySelector('#iv-responsible'), 'iv-responsible-label', () => responsibleIds, ids => { responsibleIds = ids; });
    field('iv-kind').addEventListener('change', showKind);
    // "Generate Nellio link": the room is made on the server and its link goes into the same field, so the invitation, the calendar
    // files, the reminders and the Interview tab carry it like any other link. Hidden while the field already holds a Nellio link.
    const nellio = field('iv-nellio');
    if (nellio) {
      // With a Nellio link the Transcription and Minutes switches show instead (on by default; Phase 3 of plano-reunioes.md, not saved or used yet).
      // A Nellio room shows only 'Nellio meeting room generated.' (the team never sees the candidate link, owner 2026-11-25); the link stays in the hidden field and is saved.
      const showNellio = () => { const nellioLink = NELLIO_MEETING_LINK.test(field('iv-link').value.trim()); nellio.closest('.iv-nellio').hidden = nellioLink; field('iv-link').hidden = nellioLink; field('iv-nellio-room').hidden = !nellioLink; field('iv-ai').hidden = !nellioLink; };
      showNellio();
      field('iv-link').addEventListener('input', showNellio);
      field('iv-nellio-remove').addEventListener('click', () => { field('iv-link').value = ''; showNellio(); field('iv-link').focus(); });
      // the minutes are written from the transcript: no transcription, no minutes
      field('iv-ai-transcript').addEventListener('change', () => { const on = field('iv-ai-transcript').checked; field('iv-ai-minutes').disabled = !on; if (!on) field('iv-ai-minutes').checked = false; });
      // AI credits (plano-creditos-ia.md, phase 3): with the credits used up, or AI turned off by the owner, both switches start OFF and cannot be turned on, with the reason
      // under them. The database does the same whatever this window sends, so a slow answer here cannot let a switch through.
      if (B.getAiCreditSummary) B.getAiCreditSummary(row.workspaceId).then(summary => {
        if (summary && summary.extra) aiExtraSeen = summary.extra;
        if (!summary || !summary.canUse || summary.canUse.meetings !== false || !form.isConnected) return;
        const off = summary.settings && (summary.settings.aiEnabled === false || summary.settings.meetingsEnabled === false);
        field('iv-ai-transcript').checked = false; field('iv-ai-minutes').checked = false;
        field('iv-ai-transcript').disabled = true; field('iv-ai-minutes').disabled = true;
        field('iv-ai').classList.add('is-ai-blocked');
        const hint = field('iv-ai').querySelector('.team-permission-hint');
        const reserved = !off && summary.blockedBy && summary.blockedBy.meetings === 'credits_reserved';
        if (hint) hint.textContent = off ? t('AI features are turned off for this workspace.') : (reserved ? t('The AI credits left are reserved for interviews already created.') : t('You have used all your AI credits for this period.')) + ' ' + t('Transcription and minutes are off.') + (off || !aiExtraSentence() ? '' : ' ' + aiExtraSentence());
      }).catch(() => {});
      nellio.addEventListener('click', async () => {
        error.hidden = true;
        nellio.disabled = true; nellio.textContent = t('Generating…');
        try {
          const interviewId = pendingRow ? (await pendingRow).id : row.id;
          field('iv-link').value = await B.createMeetingRoom(interviewId);
          showNellio();
        } catch (failure) {
          error.textContent = failure.message || t('Something went wrong. Please try again.'); error.hidden = false;
        } finally { nellio.disabled = false; nellio.textContent = t('Generate Nellio link'); }
      });
    }
    form.querySelectorAll('[data-iv-kind]').forEach(button => button.addEventListener('click', () => {
      field('iv-kind').value = button.dataset.ivKind;
      form.querySelectorAll('[data-iv-kind]').forEach(other => { const on = other === button; other.classList.toggle('btn-primary', on); other.setAttribute('aria-pressed', String(on)); });
      showKind();
    }));
    field('iv-minutes').addEventListener('input', markMinutes);
    form.querySelectorAll('[data-iv-minutes]').forEach(button => button.addEventListener('click', () => { field('iv-minutes').value = button.dataset.ivMinutes; markMinutes(); }));
    form.querySelectorAll('[data-iv-suggested]').forEach(button => button.addEventListener('click', () => { const [d, h] = button.dataset.ivSuggested.split('T'); field('iv-day').value = d; field('iv-time').value = h; }));
    layerCloseHook = () => {
      if (newRound && !invitationSent) (pendingRow ? pendingRow.then(created => created.id).catch(() => null) : Promise.resolve(row.id)).then(id => id ? B.discardInterviewRound(id).catch(() => {}) : null).then(() => { void refreshInterviewTags(true); if (options.afterClose) options.afterClose(); });
      else if (options.afterClose) options.afterClose();
    };
    form.addEventListener('submit', async event => {
      event.preventDefault();
      error.hidden = true;
      const online = field('iv-kind').value === 'online';
      if (!field('iv-day').value || !field('iv-time').value) { error.textContent = t('Choose a valid day and time.'); error.hidden = false; return; }
      const send = field('iv-send');
      send.disabled = true; send.textContent = t('Sending…');
      try {
        let interviewId = row.id;
        if (pendingRow) interviewId = (await pendingRow).id;
        const result = await B.scheduleInterview(interviewId, {
          kind: online ? 'online' : 'in_person', localStart: `${field('iv-day').value}T${field('iv-time').value}`, timeZone: field('iv-zone').value,
          durationMinutes: Number(field('iv-minutes').value), meetingLink: online ? field('iv-link').value : '', address: online ? '' : field('iv-address').value, notes: field('iv-notes').value,
          responsibleIds: !editing && people.length ? currentResponsibleIds(responsibleIds) : undefined, // chosen only when the interview is created; afterwards they change in the Interview tab
          // Nellio meeting room switches (Phase 3); without the room feature they stay on, as the database default
          transcription: field('iv-ai-transcript') ? field('iv-ai-transcript').checked : true, minutes: field('iv-ai-minutes') ? field('iv-ai-minutes').checked : true
        });
        showToast(result.emailSent === false ? t(result.warning || 'The interview was saved, but the e-mail could not be sent. Use Resend to try again.') : t('Invitation sent.'), result.emailSent === false ? 6000 : 2400);
        invitationSent = true;
        closeLayer(); // runs afterClose
        void refreshInterviewTags(true);
      } catch (failure) {
        send.disabled = false; send.textContent = editing ? t('Send updated invitation') : t('Send invitation');
        error.textContent = failure.message || t('Something went wrong. Please try again.'); error.hidden = false;
      }
    });
  }
  // Back to the candidate's panel on the Interview tab (after a window of the Interview tab closes). The comments are read again: the notes of a result are added there.
  function reopenInterviewTab(flowId, email) {
    const wanted = String(email || '').trim().toLowerCase();
    pendingOpenInterviewTab = true;
    applicantCommentsCache.delete(flowId + '|' + wanted);
    const open = C.groupApplicants(applicants).find(item => item.latest.flow_id === flowId && String(item.latest.candidate_email || '').trim().toLowerCase() === wanted);
    if (open) showApplicantDetails(open.latest.id);
  }
  // The "Finalize interview" window (and "Correct result"): what happened, the impression, whether the team recommends the candidate, and notes.
  // The notes are also added as a team comment (a correction with new notes adds a new comment). options.afterClose runs when the window closes.
  function openFinalizeInterviewModal(row, options = {}) {
    const B = window.PathwayBackend;
    const who = interviewCandidate(row);
    const correcting = Boolean(options.correcting);
    const state = { reason: correcting ? row.resultReason || '' : '', impression: correcting ? row.resultImpression || '' : '', recommended: correcting && row.resultRecommended === true };
    const reasonLabels = { held: t('The interview was held'), no_show: t('The candidate did not show up'), other: t('Other') };
    const impressionLabels = { positive: t('Positive impression'), mixed: t('Mixed impression'), negative: t('Negative impression') };
    const choices = (attr, labels) => Object.keys(labels).map(value => `<button class="btn" type="button" data-${attr}="${value}" aria-pressed="false">${esc(labels[value])}</button>`).join('');
    setLayer(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Interview')}</div><h2>${correcting ? t('Correct result') : t('Finalize interview')}</h2><p>${esc(who.name)}${who.jobTitle ? ' · ' + esc(who.jobTitle) : ''}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div>
      <form id="finalize-interview-form" novalidate>
        <div class="field-group"><span class="form-label" id="ivf-reason-label">${t('What happened?')}</span><div class="iv-choices" role="group" aria-labelledby="ivf-reason-label">${choices('ivf-reason', reasonLabels)}</div></div>
        <div id="ivf-judgement" hidden>
          <div class="field-group"><span class="form-label" id="ivf-impression-label">${t('Your impression of the candidate')}</span><div class="iv-choices" role="group" aria-labelledby="ivf-impression-label">${choices('ivf-impression', impressionLabels)}</div></div>
          <div class="field-group"><label class="iv-switch"><input type="checkbox" id="ivf-recommend" role="switch"><span class="iv-switch-track" aria-hidden="true"></span><span class="iv-switch-text">${t('Recommend this candidate')}</span></label></div>
        </div>
        <p class="iv-note" id="ivf-workflow" role="status" hidden>${t('On save, the candidate goes to {stage} because of a workflow rule.', { stage: esc(applicantStageLabel('failed')) })}</p>
        <div class="field-group"><label for="ivf-notes" id="ivf-notes-label">${t('Notes (optional)')}</label><textarea class="text-area" id="ivf-notes" rows="4" maxlength="1700">${esc(correcting ? row.resultNotes || '' : '')}</textarea><p class="team-permission-hint">${t('These notes are also added to the team comments.')}</p></div>
        <p class="settings-delete-error" id="ivf-error" role="alert" hidden></p>
        <div class="modal-actions"><button class="btn" type="button" data-close>${t('Cancel')}</button><button class="btn btn-primary" id="ivf-send" type="submit">${correcting ? t('Save correction') : t('Finalize interview')}</button></div>
      </form>`);
    const form = modalRoot.querySelector('#finalize-interview-form');
    const field = id => form.querySelector('#' + id);
    const error = field('ivf-error');
    // Is there a rule that sends a negative impression to Failed? Whoever gives the impression has to know before saving, with or without the Workflows access.
    let failsOnNegative = false;
    void B.workflowFailsCandidate(row.id).then(answer => { if (answer && form.isConnected) { failsOnNegative = true; sync(); } }).catch(() => { /* the window works without the notice */ });
    const sync = () => {
      form.querySelectorAll('[data-ivf-reason]').forEach(button => { const on = button.dataset.ivfReason === state.reason; button.classList.toggle('is-active', on); button.setAttribute('aria-pressed', String(on)); });
      form.querySelectorAll('[data-ivf-impression]').forEach(button => { const on = button.dataset.ivfImpression === state.impression; button.classList.toggle('is-active', on); button.setAttribute('aria-pressed', String(on)); });
      field('ivf-judgement').hidden = state.reason !== 'held' && state.reason !== 'other'; // a no-show has no impression and no recommendation
      field('ivf-recommend').checked = state.recommended;
      field('ivf-workflow').hidden = !(failsOnNegative && state.impression === 'negative' && !field('ivf-judgement').hidden);
      field('ivf-notes-label').textContent = state.reason === 'other' ? t('Notes') : t('Notes (optional)');
    };
    sync();
    form.addEventListener('click', event => {
      error.hidden = true; // an old message goes away as soon as something is chosen
      const reason = event.target.closest('[data-ivf-reason]');
      const impression = event.target.closest('[data-ivf-impression]');
      if (reason) { state.reason = reason.dataset.ivfReason; sync(); }
      else if (impression) { state.impression = impression.dataset.ivfImpression; sync(); }
    });
    field('ivf-recommend').addEventListener('change', () => { state.recommended = field('ivf-recommend').checked; });
    layerCloseHook = () => { if (options.afterClose) options.afterClose(); };
    let submitting = false;
    // While the result is being saved: the button says so and nothing in the window can be clicked, so it cannot be sent twice.
    const setBusy = busy => {
      submitting = busy;
      form.querySelectorAll('button, textarea, input').forEach(item => { item.disabled = busy; });
      field('ivf-send').textContent = busy ? t('Saving…') : (correcting ? t('Save correction') : t('Finalize interview'));
      field('ivf-send').setAttribute('aria-busy', String(busy));
    };
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submitting) return;
      error.hidden = true;
      const notes = field('ivf-notes').value.trim();
      const refuse = text => { error.textContent = text; error.hidden = false; };
      if (!state.reason) { refuse(t('Choose what happened in the interview.')); return; }
      if (state.reason === 'held' && !state.impression) { refuse(t('Choose your impression of the candidate.')); return; }
      if (state.reason === 'other' && !notes) { refuse(t('Write a note to explain what happened.')); return; }
      setBusy(true);
      try {
        const judged = state.reason !== 'no_show';
        const payload = { reason: state.reason, impression: judged ? state.impression || null : null, recommended: judged ? state.recommended : null, notes };
        await (correcting ? B.correctInterviewResult(row.id, payload) : B.finalizeInterview(row.id, payload));
        let commentFailed = false;
        if (notes && (!correcting || notes !== (row.resultNotes || ''))) {
          const parts = [reasonLabels[state.reason]];
          if (payload.impression) parts.push(impressionLabels[payload.impression]);
          if (payload.recommended === true) parts.push(t('Recommended'));
          const text = ((correcting ? t('Interview result (corrected)') : t('Interview result')) + ': ' + parts.join(' · ') + '\n\n' + notes).slice(0, 2000);
          try { await B.addApplicantComment(row.flowId, row.email, text); } catch (failure) { commentFailed = true; }
        }
        showToast(commentFailed ? t('Saved, but the notes could not be added to the team comments.') : correcting ? t('Result corrected.') : t('Interview finalized.'));
        // The result can make a workflow rule move the candidate: the board gets the new stage before the panel opens again.
        if (judged && root.querySelector('.applicants-page')) { try { applicants = await B.listApplicants(workspace.id, applicantFilter); renderApplicantBoard(); } catch (failure) { /* Refresh still updates the board */ } }
        closeLayer(); // runs afterClose
        void refreshInterviewTags(true);
      } catch (failure) {
        setBusy(false);
        refuse(failure.message || t('Something went wrong. Please try again.'));
      }
    });
  }
  // After a SINGLE move into the Interview column (drag, or the stage list of the candidate panel): the waiting row exists already (a
  // database trigger made it), so offer the schedule window. A candidate who already has a scheduled interview is left alone.
  async function offerInterviewScheduling(applicantId, reopenDetails) {
    const group = C.groupApplicants(applicants).find(item => item.items.some(member => member.id === applicantId));
    if (!group) return;
    await refreshInterviewTags(true);
    const row = interviewFor(group.latest.flow_id, group.latest.candidate_email);
    if (!row || row.state !== 'awaiting_schedule' || !root.querySelector('.applicants-page')) return;
    const afterClose = () => { if (reopenDetails) { pendingOpenInterviewTab = true; showApplicantDetails(group.latest.id); } };
    openScheduleInterviewModal(row, { afterClose });
  }
  const INTERVIEW_STATE_LABEL = () => ({ awaiting_schedule: t('Waiting to be scheduled'), invited: t('Invite sent'), confirmed: t('Confirmed'), declined: t('Denied the interview'), reschedule_requested: t('Asked for another time'), cancelled: t('Cancelled'), finished: t('Finished') });
  const INTERVIEW_EVENT_LABEL = () => ({ scheduled: t('Invitation sent'), updated: t('Invitation updated'), cancelled: t('Interview cancelled'), resent: t('E-mail sent again'), confirmed: t('Candidate confirmed'), declined: t('Candidate denied the interview'), reschedule_requested: t('Candidate asked for another time'), reminder_24h: t('Reminder sent (24 hours before)'), reminder_2h: t('Reminder sent (2 hours before)'), reminder_10m: t('Reminder sent (10 minutes before)'), link_missing: t('Team warned: no meeting link'), room_opened: t('Meeting room opened'), transcription_accepted: t('Candidate accepted the transcription'), transcription_refused: t('Candidate refused the transcription'), transcription_ended: t('Transcription ended'), finished: t('Interview time passed'), finalized: t('Interview finalized'), result_corrected: t('Result corrected') });
  // Transcript and minutes of the Nellio meeting room of one interview (Phase 3 of plano-reunioes.md): team only, inside the Interview tab.
  // The minutes come from Gemini as short Markdown (## headings and - bullets): only those two are turned into HTML, everything is escaped first.
  // The same rule as dropEmptySections of the meetings function, also for minutes written before it: a heading with nothing under it
  // (only blank lines or a lone dash) is not shown nor downloaded (owner, 2026-11-25).
  function minutesWithoutEmptySections(text) {
    const out = [];
    let head = null, body = [];
    const empty = line => /^\s*([-*—–]\s*)*$/.test(line);
    const flush = () => { if (head === null) out.push(...body); else if (body.some(line => !empty(line))) out.push(head, ...body); };
    for (const line of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
      if (/^#{1,4}\s/.test(line)) { flush(); head = line; body = []; } else body.push(line);
    }
    flush();
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function minutesHtml(text) {
    const lines = minutesWithoutEmptySections(text).split('\n');
    let html = '', list = false;
    const inline = value => esc(value).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    for (const raw of lines) {
      const line = raw.trim();
      const bullet = line.match(/^[-*]\s+(.*)$/);
      if (bullet && bullet[1]) { if (!list) { html += '<ul>'; list = true; } html += '<li>' + inline(bullet[1]) + '</li>'; continue; }
      if (list) { html += '</ul>'; list = false; }
      const head = line.match(/^#{1,4}\s+(.*)$/);
      if (head) html += '<h5>' + inline(head[1]) + '</h5>';
      else if (line && line !== '-') html += '<p>' + inline(line) + '</p>';
    }
    return html + (list ? '</ul>' : '');
  }
  function transcriptHtml(row, item) {
    if (!item) return '';
    const states = { recording: t('The meeting is being transcribed. The transcript and the minutes appear here a few minutes after it ends.'), processing: t('The transcript and the minutes are being prepared.'), failed: t('The transcript could not be prepared.') };
    if (item.state !== 'done') return '<div class="iv-transcript"><h4>' + t('Transcription') + '</h4><p class="muted">' + esc(states[item.state] || '') + '</p></div>';
    const clock = iso => window.PathwayI18n.formatDate(iso, { hour: '2-digit', minute: '2-digit', timeZone: row.timeZone || undefined });
    const lines = item.transcript.map(line => '<li class="' + (line.role === 'team' ? 'is-team' : 'is-candidate') + '"><time>' + esc(clock(line.at)) + '</time><strong>' + esc(line.name) + '</strong><span>' + esc(line.text) + '</span></li>').join('');
    return '<div class="iv-transcript">'
      + (item.minutes ? '<div class="iv-minutes-head"><h4>' + t('Minutes') + '</h4><button type="button" class="btn btn-sm" data-iv-action="minutes-txt" data-iv-id="' + esc(row.id) + '">' + t('Download') + '</button></div><div class="iv-minutes">' + minutesHtml(item.minutes) + '<p class="iv-minutes-ai">' + t('Minutes written by AI. They may contain errors.') + '</p></div>' : '')
      + '<details class="iv-fold iv-transcript-fold"><summary>' + esc(t('Transcription') + ' · ' + tn('{count} line', '{count} lines', item.transcript.length)) + '</summary>'
      + (lines ? '<ol class="iv-transcript-lines">' + lines + '</ol>' : '<p class="muted">' + t('Nothing was said in the meeting while it was transcribed.') + '</p>') + '</details></div>';
  }
  // The Interview tab of a candidate: what is scheduled, what the candidate answered, what the recruiter can still do, and the history.
  // stage.getStage() says in which column the candidate is; stage.close() goes back to the resume tab.
  function mountInterviewPanel(host, flowId, email, stage = {}) {
    if (!host) return;
    const B = window.PathwayBackend;
    let confirming = false;
    let busy = false;
    let responsibleSaveTimer = null;
    // The name shown in the history for the person who did something (the team list; "A teammate" when they are not in it any more).
    const interviewActorName = userId => { const person = people.find(item => item.userId === userId); return person ? personLabel(person) : t('A teammate'); };
    const info = (label, value) => value ? '<div class="applicant-info-item"><span>' + esc(label) + '</span><strong>' + value + '</strong></div>' : '';
    const button = (action, label, extra = '') => '<button type="button" class="btn btn-sm' + (extra ? ' ' + extra : '') + '" data-iv-action="' + action + '"' + (busy ? ' disabled' : '') + '>' + esc(label) + '</button>';
    const wanted = String(email || '').trim().toLowerCase();
    // What was scheduled (shown as it is while the interview is on, and inside a fold once it was finalized).
    const detailsGrid = row => '<div class="applicant-info-grid">' + info(t('When'), esc(interviewWhen(row, { dateStyle: 'full', timeStyle: 'short' })) + ' <small>(' + esc(row.timeZone || '') + ')</small>')
      + info(t('Format'), row.kind === 'online' ? t('Online') : t('In person')) + info(t('Duration'), row.durationMinutes ? esc(tn('{count} minute', '{count} minutes', row.durationMinutes)) : '')
      + (row.kind === 'online' ? info(meetingLinkLabel(row), teamJoinLink(row) ? '<a href="' + esc(teamJoinLink(row)) + '" target="_blank" rel="noopener noreferrer">' + esc(teamJoinLink(row)) + '</a>' + candidateLinkNote(row) : '<span class="iv-nolink">' + esc(t('No link yet')) + '</span>') : info(t('Address'), esc(row.address || '')))
      + info(t('Notes'), esc(row.notes || '').replace(/\n/g, '<br>')) + info(t('Sent to'), esc(row.email)) + '</div>';
    // The result of a finalized interview: what happened, the impression, the recommendation, the notes, who registered it and when.
    const resultHtml = row => {
      const reasons = { held: t('The interview was held'), no_show: t('The candidate did not show up'), other: t('Other') };
      const person = row.resultBy ? interviewActorName(row.resultBy) : t('A teammate');
      return '<div class="applicant-info-grid">' + info(t('What happened'), esc(reasons[row.resultReason] || ''))
        + (row.resultImpression ? info(t('Impression'), aiImpressionLabelled(row.resultImpression)) : '')
        + (row.resultRecommended === null ? '' : info(t('Recommended'), row.resultRecommended ? t('Yes') : t('No'))) + '</div>'
        + (row.resultNotes ? '<div class="ai-note"><strong>' + t('Notes') + '</strong> ' + esc(row.resultNotes).replace(/\n/g, '<br>') + '</div>' : '')
        + '<p class="muted">' + t('Finalized by {name} on {date}', { name: esc(person), date: esc(window.PathwayI18n.formatDate(row.resultAt, { dateStyle: 'medium', timeStyle: 'short' })) }) + '</p>';
    };
    let transcripts = new Map();
    // The minutes of one round as a plain-text file (.txt, without the Markdown marks), with the job, candidate and date on top (owner decision: .txt only).
    const downloadMinutes = row => {
      const item = row && transcripts.get(row.id);
      if (!item || !item.minutes) return;
      const job = (flows.find(flow => flow.cloudId === flowId) || {}).jobTitle || '';
      const person = (applicants.find(entry => entry.flow_id === flowId && String(entry.candidate_email || '').trim().toLowerCase() === wanted) || {}).candidate_name || wanted;
      const when = interviewWhen(row, { dateStyle: 'long', timeStyle: 'short' });
      const plain = text => text.split('\n').map(line => { const head = line.match(/^#{1,4}\s+(.*)$/); return (head ? head[1].toUpperCase() : line).replace(/\*\*([^*]+)\*\*/g, '$1'); }).join('\n');
      const top = t('Minutes').toUpperCase() + (job ? ' · ' + job : '') + '\n' + t('Candidate') + ': ' + person + '\n' + t('Interview') + ': ' + when + '\n\n';
      const slug = (t('Minutes') + '-' + person + '-' + String(row.startsAt || '').slice(0, 10)).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      // the AI notice is added here, never asked of the model (owner decision, 2026-11-24), so it is always there
      downloadTextFile(slug + '.txt', top + plain(minutesWithoutEmptySections(item.minutes)) + '\n\n' + t('Minutes written by AI. They may contain errors.') + '\n', 'text/plain;charset=utf-8');
    };
    const render = (rows, eventsById, errorText = '') => {
      const mine = rows.filter(item => item.flowId === flowId && item.email === wanted);
      const row = mine.find(item => INTERVIEW_OPEN.includes(item.state)) || mine[0] || null;
      const labels = INTERVIEW_STATE_LABEL();
      const events = row ? eventsById.get(row.id) || [] : [];
      // The latest round is over (cancelled, or finalized): no round gets the spotlight, every round is listed in its own fold.
      const terminal = Boolean(row && (row.state === 'cancelled' || (row.state === 'finished' && row.resultAt)));
      const rounds = mine.filter(item => item.state === 'finished' || item.state === 'cancelled');
      const seal = interviewRecommended(mine.find(item => item.state !== 'cancelled') || null) ? recommendSeal(true) : '';
      let body = '';
      const cancelControl = confirming
        ? '<span class="ai-confirm">' + t('Cancel this interview?') + ' <button type="button" class="btn btn-sm btn-danger" data-iv-action="cancel-yes">' + t('Yes, cancel') + '</button><button type="button" class="btn btn-sm" data-iv-action="cancel-no">' + t('Keep it') + '</button></span>'
        : button('cancel', t('Cancel interview'), 'btn-danger-ghost');
      const head = '<header class="applicant-ai-head"><div><span class="eyebrow">' + t('Interview') + '</span><h3>' + esc(row ? (terminal ? tn('{count} interview', '{count} interviews', rounds.length) : interviewAwaitingResult(row) ? t('Waiting for results') : labels[row.state] || row.state) : t('No interview')) + '</h3></div>' + seal + '<button type="button" class="btn btn-sm applicant-ai-close" data-iv-close>' + t('Close') + '</button></header>';
      if (!row) body = '<p class="muted">' + t('This candidate has no interview yet. Moving the card to the Interview column creates one.') + '</p>';
      else if (row.state === 'awaiting_schedule') body = '<p>' + t('This interview has not been scheduled yet. The candidate receives an e-mail invitation as soon as you schedule it.') + '</p><div class="ai-actions">' + button('schedule', t('Schedule interview'), 'btn-primary') + cancelControl + '</div>';
      else if (terminal) body = '<div class="ai-actions">' + button('new', t('Schedule another interview'), 'btn-primary') + '</div>';
      else {
        const awaiting = interviewAwaitingResult(row);
        const text = awaiting ? t('The time of this interview has passed. Finalize it to record how it went, or edit it to a new date if it did not happen.') : { invited: t('Waiting for the candidate to answer.'), confirmed: t('The candidate confirmed that they can attend.'), declined: row.transcriptionRefusedAt ? t('The candidate refused the transcription when entering the meeting room, so the interview was marked as declined. Nothing was changed on the board: moving or rejecting the candidate is your decision.') : t('The candidate denied the interview. Nothing was changed on the board: moving or rejecting the candidate is your decision.'), reschedule_requested: t('The candidate asked for another time. Schedule a new time to send a new invitation.') }[row.state];
        const requested = row.state === 'reschedule_requested'
          ? ((row.proposedTimes.length ? '<div class="applicant-info-grid">' + info(t('Suggested times'), row.proposedTimes.map(item => esc(interviewSlotText(item.local, 'full'))).join('<br>')) + '</div>' : '') + (row.responseNote ? '<div class="ai-note"><strong>' + t('Message from the candidate') + '</strong> ' + esc(row.responseNote) + '</div>' : ''))
          : (row.state === 'declined' && row.responseNote ? '<div class="ai-note"><strong>' + t('Message from the candidate') + '</strong> ' + esc(row.responseNote) + '</div>' : '');
        const away = !awaiting && stage.getStage && stage.getStage() !== 'interview' ? '<p class="muted">' + t('This candidate is not in the Interview column any more. The interview is still on, and the reminders still go out, until you cancel it here.') + '</p>' : '';
        const responsibleField = row.state === 'finished' ? '' : '<div class="field-group iv-tab-responsible"><span class="form-label" id="iv-tab-resp-label">' + t('Responsible for the interview') + '</span><div id="iv-tab-resp"></div></div>';
        const scheduleLabel = row.state === 'reschedule_requested' ? t('Schedule a new time') : t('Edit interview');
        const opened = interviewRoomOpened(row);
        const resend = interviewResendable(row) ? button('resend', interviewResendLabel(row)) : '';
        const actions = awaiting
          ? button('finalize', t('Finalize interview'), 'btn-primary') + resend + (row.state === 'finished' ? button('new', t('Schedule another interview')) : opened ? '' : button('schedule', scheduleLabel))
          : (opened ? '' : button('schedule', scheduleLabel, row.state === 'reschedule_requested' ? 'btn-primary' : '')) + resend + (opened ? '' : cancelControl);
        const lockedNote = opened && row.state !== 'finished' ? '<p class="muted">' + t('The meeting room was already opened, so this interview can no longer be edited or cancelled.') + '</p>' : '';
        const join = interviewJoinable(row) ? '<a class="btn btn-sm btn-primary" href="' + esc(meetingHref(teamJoinLink(row))) + '" target="_blank" rel="noopener noreferrer">' + esc(t('Join meeting')) + '</a>' : '';
        body = '<p>' + esc(text) + '</p>' + requested + detailsGrid(row) + responsibleField + away + lockedNote + '<div class="ai-actions">' + join + actions + '</div>';
      }
      // Every finished or cancelled round, newest first, each in a fold with what happened, the scheduling details and its own history.
      const historyList = list => '<ul class="interview-history">' + list.map(item => '<li><span>' + (item.kind === 'transcription_ended' && item.actorUserId ? t('{name} ended the transcription', { name: esc(interviewActorName(item.actorUserId)) }) : item.kind === 'cancelled' && item.actorUserId ? t('{name} cancelled the interview', { name: esc(interviewActorName(item.actorUserId)) }) : item.kind === 'resent' && item.actorUserId ? t('{name} sent the interview again', { name: esc(interviewActorName(item.actorUserId)) }) : item.kind === 'responsibles_changed' ? t('{name} changed the responsible people', { name: esc(interviewActorName(item.actorUserId)) }) : item.kind === 'finalized' ? t('{name} finalized the interview', { name: esc(interviewActorName(item.actorUserId)) }) : item.kind === 'result_corrected' ? t('{name} corrected the interview result', { name: esc(interviewActorName(item.actorUserId)) }) : esc((INTERVIEW_EVENT_LABEL()[item.kind]) || item.kind)) + '</span><time>' + esc(window.PathwayI18n.formatDate(item.createdAt, { dateStyle: 'medium', timeStyle: 'short' })) + '</time></li>').join('') + '</ul>';
      const folds = (terminal ? rounds : rounds.filter(item => item !== row));
      const foldHtml = item => '<details class="iv-fold"' + (terminal && rounds.length === 1 ? ' open' : '') + '><summary>' + esc(t('Interview') + ' · ' + (interviewWhen(item, { dateStyle: 'medium', timeStyle: 'short' }) || t('Not scheduled')) + ' · ' + (item.state === 'cancelled' ? t('Cancelled') : t('Finished'))) + '</summary>'
        + (item.resultAt ? resultHtml(item) : '') + transcriptHtml(item, transcripts.get(item.id)) + (item.startsAt ? '<h4>' + t('Scheduling details') + '</h4>' + detailsGrid(item) : '')
        + (item.resultAt ? '<div class="ai-actions"><button type="button" class="btn btn-sm" data-iv-action="correct" data-iv-id="' + esc(item.id) + '"' + (busy ? ' disabled' : '') + '>' + t('Correct result') + '</button></div>' : '')
        + ((eventsById.get(item.id) || []).length ? '<h4>' + t('History') + '</h4>' + historyList(eventsById.get(item.id)) : '') + '</details>';
      const earlierHtml = folds.length ? (terminal ? '' : '<h4>' + t('Previous interviews') + '</h4>') + folds.map(foldHtml).join('') : '';
      const history = !terminal && events.length ? '<h4>' + t('History') + '</h4>' + historyList(events) : '';
      const meetingNotes = row && !terminal ? transcriptHtml(row, transcripts.get(row.id)) : '';
      host.innerHTML = head + '<div class="applicant-ai-body">' + (errorText ? '<div class="ai-note is-warn" role="alert">' + esc(errorText) + '</div>' : '') + body + meetingNotes + history + earlierHtml + '</div>';
      host.dataset.interviewId = row ? row.id : '';
      host._interviewRow = row;
      host._interviewRows = mine;
      // The responsible people change here at any time and save by themselves; nothing is sent to the candidate.
      const respHost = host.querySelector('#iv-tab-resp');
      if (respHost && row) {
        const jobOfRow = flows.find(item => item.cloudId === row.flowId);
        let chosen = (row.responsibleIds && row.responsibleIds.length ? row.responsibleIds : (jobOfRow && jobOfRow.responsibleIds) || []).slice();
        mountResponsibleField(respHost, 'iv-tab-resp-label', () => chosen, ids => {
          chosen = ids;
          clearTimeout(responsibleSaveTimer);
          responsibleSaveTimer = setTimeout(async () => {
            try { await B.setInterviewResponsibles(row.id, currentResponsibleIds(chosen)); showToast(t('Responsible people updated.')); await load(); }
            catch (failure) { await load(failure.message || t('Something went wrong. Try again.')); }
          }, 700);
        });
      }
    };
    const load = async (errorText = '') => {
      try {
        await refreshPeople();
        const rows = await B.listCandidateInterviews(workspace.id, flowId);
        const mine = rows.filter(item => item.flowId === flowId && item.email === wanted);
        const current = mine.find(item => INTERVIEW_OPEN.includes(item.state)) || mine[0] || null;
        const eventsById = new Map();
        await Promise.all(mine.filter(item => item === current || item.state === 'finished' || item.state === 'cancelled').map(async item => { eventsById.set(item.id, await B.listCandidateInterviewEvents(item.id).catch(() => [])); }));
        transcripts = B.listMeetingTranscripts ? await B.listMeetingTranscripts(mine.filter(item => item.kind === 'online').map(item => item.id)).catch(() => new Map()) : new Map();
        render(rows, eventsById, errorText);
      } catch (failure) { host.innerHTML = '<div class="ai-note is-warn" role="alert">' + esc(failure.message || t('Something went wrong. Try again.')) + '</div>'; }
    };
    host.addEventListener('click', async event => {
      if (event.target.closest('[data-iv-close]')) { if (stage.close) stage.close(); return; }
      const control = event.target.closest('[data-iv-action]');
      if (!control || busy) return;
      const row = host._interviewRow;
      const action = control.dataset.ivAction;
      if (action === 'schedule' && row) { openScheduleInterviewModal(row, { afterClose: () => { pendingOpenInterviewTab = true; const open = C.groupApplicants(applicants).find(item => item.latest.flow_id === flowId && String(item.latest.candidate_email || '').trim().toLowerCase() === wanted); if (open) showApplicantDetails(open.latest.id); } }); return; }
      if (action === 'finalize' && row) { openFinalizeInterviewModal(row, { afterClose: () => reopenInterviewTab(flowId, wanted) }); return; }
      if (action === 'minutes-txt') { downloadMinutes((host._interviewRows || []).find(item => item.id === control.dataset.ivId)); return; }
      if (action === 'correct') { const target = (host._interviewRows || []).find(item => item.id === control.dataset.ivId) || row; if (target) openFinalizeInterviewModal(target, { correcting: true, afterClose: () => reopenInterviewTab(flowId, wanted) }); return; }
      if (action === 'cancel') { confirming = true; void load(); return; }
      if (action === 'cancel-no') { confirming = false; void load(); return; }
      busy = true;
      try {
        if (action === 'new') {
          busy = false;
          // The window opens at once with an empty round; the row is made at the same time, in the background.
          const creating = B.startInterviewRound(flowId, wanted);
          creating.catch(() => {});
          const empty = { id: null, flowId, email: wanted, state: 'awaiting_schedule', kind: null, localStart: null, timeZone: null, durationMinutes: null, meetingLink: null, address: null, notes: null, proposedTimes: [], responseNote: null, responsibleIds: [] };
          openScheduleInterviewModal(empty, { rowPromise: creating, afterClose: () => { pendingOpenInterviewTab = true; const open = C.groupApplicants(applicants).find(item => item.latest.flow_id === flowId && String(item.latest.candidate_email || '').trim().toLowerCase() === wanted); if (open) showApplicantDetails(open.latest.id); } });
          return;
        }
        if (action === 'resend' && row) interviewResendToast(await B.resendInterview(row.id));
        else if (action === 'cancel-yes' && row) { confirming = false; const result = await B.cancelInterview(row.id); showToast(result.emailSent === false ? t(result.warning || 'The interview was cancelled, but the e-mail could not be sent.') : t('Interview cancelled.')); }
        busy = false;
        await load();
        void refreshInterviewTags(true);
      } catch (failure) { busy = false; confirming = false; await load(failure.message || t('Something went wrong. Try again.')); }
    });
    void load();
  }
  // One wall-clock time of an interview ("2026-12-03T14:00") written for the screen, in the interface language.
  function interviewSlotText(local, style = 'medium') {
    const date = new Date(String(local || '') + ':00Z');
    if (Number.isNaN(date.getTime())) return String(local || '').replace('T', ' ');
    return window.PathwayI18n.formatDate(date, { dateStyle: style, timeStyle: 'short', timeZone: 'UTC' });
  }
  // Second line of an interview notice: the times the candidate suggested (when the notice is about that) and the job.
  function interviewNoticeSub(id, jobTitle) {
    const slots = interviewProposals.get(id) || [];
    const suggested = slots.length ? t('Suggested: {times}', { times: esc(slots.map(local => interviewSlotText(local)).join(' · ')) }) : '';
    return [suggested, esc(jobTitle || '')].filter(Boolean).join(' · ');
  }
  async function loadInterviewProposals() {
    try {
      const rows = await window.PathwayBackend.listCandidateInterviews(workspace.id);
      const next = new Map();
      for (const row of rows) if (row.state === 'reschedule_requested' && Array.isArray(row.proposedTimes) && row.proposedTimes.length) next.set(row.id, row.proposedTimes.map(item => String(item.local || '')).filter(Boolean));
      interviewProposals = next;
    } catch (error) { /* the notice is shown without the times */ }
  }
  const notifInterviewText = (state, candidate) => {
    const name = '<strong>' + esc(candidate) + '</strong>';
    if (state === 'responsible_added') return t('You were added as responsible for the interview with {name}', { name });
    if (state === 'link_missing') return t('The interview with {name} has no meeting link yet', { name });
    if (state === 'starting_soon') return t('The interview with {name} starts in 10 minutes', { name });
    return state === 'confirmed' ? t('{name} confirmed the interview', { name }) : state === 'declined' ? t('{name} denied the interview', { name }) : t('{name} asked for another time for the interview', { name });
  };
  // ---- AI interview: tags on the cards, the tab in the candidate panel, the questions of a job -------------------------------
  const aiInterviewKey = (flowId, email) => flowId + '|' + String(email || '').trim().toLowerCase();
  const aiInterviewFor = (flowId, email) => aiInterviewMap.get(aiInterviewKey(flowId, email)) || null;
  // Witcher erases every interview one year after it was created (transcript, written evaluation, name, e-mail, all of it). Only the
  // state and the impression badge, kept here, remain. Same rule as `witcher_purge_old` in Witcher's database (one year, not configurable).
  const AI_RETENTION_MS = 365 * 24 * 3600 * 1000;
  const aiInterviewPurged = row => Boolean(row && row.state === 'completed' && row.createdAt && Date.now() - Date.parse(row.createdAt) > AI_RETENTION_MS);
  // A workspace on the free plan (it was Premium before, since only published jobs bring candidates): candidates cannot be moved between stages
  // (the database refuses it too), and the transcript and written evaluation of AI interviews are hidden. Only the owner sees these notes.
  const workspaceIsFree = () => { const item = workspace && myWorkspaces.find(entry => entry.id === workspace.id); return Boolean(item) && !item.premiumActive; };
  // Plans (plano-planos.md): how many companies a workspace may have. The database enforces it (plan_company_limit); this only shows it.
  const PLAN_COMPANY_LIMITS = { free: 1, business: 1, agency: 10 };
  const workspacePlan = () => { const item = workspace && myWorkspaces.find(entry => entry.id === workspace.id); return item ? (item.plan || (item.premiumActive ? 'agency' : 'free')) : 'free'; };
  const companyLimit = () => PLAN_COMPANY_LIMITS[workspacePlan()] || 1;
  const companyLimitNote = () => (workspacePlan() === 'agency' ? 'The Agency plan includes up to 10 companies.' : 'Your plan includes one company. Upgrade to Agency to add up to 10.');
  // Plan names and prices (plano-planos.md; the data is in pathway.js). The plan being sold on the subscription page is `chosenPlan`.
  const planName = plan => (plan === 'free' ? t('Free') : (C.PLANS[plan] || C.PLANS.business).name);
  const planPrice = plan => (C.PLANS[plan] || C.PLANS.business).price;
  const currentPlan = () => (subscription && subscription.active && subscription.plan) || workspacePlan();
  let chosenPlan = 'business';
  const FREE_MOVE_NOTE = 'This workspace is on the free plan. Upgrade your plan to move candidates between stages.';
  const aiPurgedText = impression => t('This interview is more than 12 months old, so its transcript and written evaluation were deleted from the interview service to save space.')
    + (impression === 'positive' ? ' ' + t('Even though they were deleted, the system recorded that the impression was positive.')
      : impression === 'mixed' ? ' ' + t('Even though they were deleted, the system recorded that the impression was mixed.')
      : impression === 'negative' ? ' ' + t('Even though they were deleted, the system recorded that the impression was negative.') : '');
  // ---- AI resume match (plano-avaliacao-curriculo.md): one row per application, written by the server. Only a level is shown (never a number):
  // high (3 green bars), medium (2 grey bars), low (1 red bar); "Evaluating…" while it runs and "Not evaluated" when it could not be done.
  let resumeMatchMap = new Map();
  // What the cards on screen show: the board is redrawn only when what we know differs from it (also when the candidate window closes,
  // because that window reads the analysis on its own while it is open).
  let drawnMatchSignature = '';
  const resumeMatchSignatureOf = rows => [...rows].map(row => row.id + row.state + (row.level || '') + (row.skipReason || '') + (row.evaluatedAt || '')).join('|');
  const resumeMatchesChanged = () => resumeMatchSignatureOf(resumeMatchMap.values()) !== drawnMatchSignature;
  function setResumeMatches(rows) {
    resumeMatchMap = new Map(rows.map(row => [row.applicantId, row]));
    scheduleResumeMatchPoll();
  }
  const resumeMatchFor = applicantId => resumeMatchMap.get(applicantId) || null;
  async function refreshResumeMatches(force = false) {
    if (!workspace || !hasPermission('applicants')) return;
    try {
      const rows = await window.PathwayBackend.listResumeMatches(workspace.id, applicantFilter);
      setResumeMatches(rows);
      if (resumeMatchesChanged() && root.querySelector('.applicants-page') && (force || !modalRoot.innerHTML)) renderApplicantBoard();
    } catch (error) { scheduleResumeMatchPoll(); /* keep what the board shows; the next check tries again */ }
  }
  // While a card says "Evaluating…", the board looks again every 10 seconds (the normal check is once a minute). It stops when none is left
  // or the board is closed, and sends no request while the browser tab is hidden.
  const RESUME_MATCH_POLL_MS = 10000;
  let resumeMatchPollTimer = null;
  function scheduleResumeMatchPoll() {
    if (resumeMatchPollTimer || ![...resumeMatchMap.values()].some(row => row.state === 'pending')) return;
    resumeMatchPollTimer = setTimeout(() => {
      resumeMatchPollTimer = null;
      if (!root.querySelector('.applicants-page')) return;
      if (document.visibilityState !== 'visible') { scheduleResumeMatchPoll(); return; } // no request while the tab is hidden
      void refreshResumeMatches();
    }, RESUME_MATCH_POLL_MS);
  }
  const MATCH_LEVEL = () => ({ high: [t('High match'), 3], medium: [t('Medium match'), 2], low: [t('Low match'), 1] });
  // Skipped for one of these reasons = "Not evaluated" on the card too; the others (no criteria, no plan, AI off) are explained only in the tab.
  const MATCH_CARD_SKIPS = new Set(['unreadable_file', 'unsupported_file', 'failed', 'no_credits']);
  function matchBarsSvg(filled) {
    return '<svg class="match-bars" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">' + [[1, 9, 4], [5.5, 5, 8], [10, 1, 12]].map(([x, y, h], index) => '<rect x="' + x + '" y="' + y + '" width="3" height="' + h + '" rx="1" fill="currentColor"' + (index < filled ? '' : ' fill-opacity=".22"') + '/>').join('') + '</svg>';
  }
  // [label, filled bars, tone] of a match, or null when nothing should be shown.
  function resumeMatchLook(match, onCard) {
    if (!match) return null;
    if (match.state === 'pending') return [t('Evaluating…'), 0, 'wait'];
    if (match.state === 'done' && MATCH_LEVEL()[match.level]) { const [label, bars] = MATCH_LEVEL()[match.level]; return [label, bars, match.level]; }
    if (match.state === 'skipped' && (!onCard || MATCH_CARD_SKIPS.has(match.skipReason))) return [t('Not evaluated'), 0, 'none'];
    return null;
  }
  function resumeMatchChip(match, onCard) {
    const look = resumeMatchLook(match, onCard);
    if (!look) return '';
    const title = t('AI resume analysis') + ': ' + look[0];
    return '<span class="match-chip is-' + look[2] + (onCard ? ' is-card' : '') + '" title="' + esc(title) + '">' + matchBarsSvg(look[1]) + '<span>' + esc(look[0]) + '</span></span>';
  }
  const MATCH_SKIP_TEXT = () => ({
    no_criteria: t('This job has no description or requirements to compare the resume with. Add them in the job details (first step), then analyze again.'),
    no_plan: t('Resume analysis needs a paid plan.'),
    ai_disabled: t('AI features are turned off for this workspace. The owner can turn them back on in My Plan.'),
    no_credits: t('The AI credits for this period were used up when this resume arrived, so it was not analyzed.'),
    unsupported_file: t('This file type cannot be analyzed. Only PDF and DOCX resumes are read.'),
    unreadable_file: t('The AI could not read this resume. The file may be damaged, protected or not a resume.'),
    failed: t('The analysis failed after several tries. Try again.')
  });
  const MATCH_VERDICT = () => ({ met: [t('Met'), '✓'], partial: [t('Partly met'), '◐'], not_found: [t('Not found'), '–'] });
  function resumeMatchCriterionHtml(item, weight) {
    const [label, icon] = MATCH_VERDICT()[item.verdict] || MATCH_VERDICT().not_found;
    return '<li class="match-criterion is-' + esc(item.verdict) + '"><span class="match-verdict" title="' + esc(label) + '" aria-label="' + esc(label) + '">' + icon + '</span><div><strong>' + esc(item.text) + '</strong>' + (weight !== undefined ? ' <small class="match-weight">' + esc(String(weight)) + '%</small>' : '') + (item.evidence ? '<q class="match-evidence">' + esc(item.evidence) + '</q>' : '') + '</div></li>';
  }
  // The "Resume analysis" tab of the candidate panel: the level, the AI's short summary, each requirement and each point of the description with
  // what the AI found in the resume, and a button to analyze again (it spends AI credits, so it asks first).
  function mountResumeMatchPanel(host, applicant, onChange = () => {}) {
    if (!host) return;
    let confirming = false, busy = false, timer = 0;
    const render = (match, errorText = '') => {
      clearTimeout(timer);
      if (!host.isConnected) return;
      const look = resumeMatchLook(match, false);
      const head = '<header class="applicant-ai-head"><div><span class="eyebrow">' + t('Resume analysis') + '</span><h3>' + esc(busy ? t('Analyzing…') : look ? look[0] : t('Not analyzed')) + '</h3></div><button type="button" class="btn btn-sm applicant-ai-close" data-match-close>' + t('Close') + '</button></header>';
      let body = '';
      if (busy) body = '<p class="muted">' + t('The AI is reading the resume. This takes a few seconds.') + '</p>';
      else if (!match) body = '<p class="muted">' + t('This resume has not been analyzed.') + '</p>';
      else if (match.state === 'pending') body = '<p class="muted">' + t('The AI is reading the resume. This takes a few seconds.') + '</p>';
      else if (match.state === 'skipped') body = '<div class="ai-note is-warn">' + esc(MATCH_SKIP_TEXT()[match.skipReason] || t('This resume could not be analyzed.')) + '</div>';
      else if (match.state === 'done' && match.result) {
        const result = match.result;
        const requirements = Array.isArray(result.requirements) ? result.requirements : [];
        const description = result.description && Array.isArray(result.description.points) ? result.description : null;
        body = '<div class="match-head-chip">' + resumeMatchChip(match, false) + '</div>'
          + (result.summary ? '<p class="match-summary">' + esc(result.summary) + '</p>' : '')
          + (match.nameMismatch ? '<div class="ai-note is-warn match-name-alert" role="note"><strong>' + t('The name on the resume does not match the application') + '</strong><span>' + t('Name on the resume: {name}', { name: esc(match.nameMismatch) }) + '</span></div>' : '') // only an alert: it never changes the match
          + (requirements.length ? '<h4 class="match-section-title">' + t('Requirements') + '</h4><ul class="match-criteria">' + requirements.map(item => resumeMatchCriterionHtml(item, item.weight)).join('') + '</ul>' : '')
          + (description ? '<h4 class="match-section-title">' + t('Fit with the job description') + ' <small class="match-weight">' + esc(String(description.weight)) + '%</small></h4><ul class="match-criteria">' + description.points.map(item => resumeMatchCriterionHtml(item)).join('') + '</ul>' : '')
          + '<p class="match-disclaimer">' + t('AI analysis. It may contain errors and it is not a decision.') + '</p>';
      }
      const when = match && match.evaluatedAt && !busy && match.state !== 'pending' ? '<p class="match-when">' + esc(t('Analyzed on {date}', { date: window.PathwayI18n.formatDate(match.evaluatedAt, { dateStyle: 'medium', timeStyle: 'short' }) })) + (match.requestedBy ? ' · ' + esc(t('By {name}', { name: (people.find(item => item.userId === match.requestedBy) ? personLabel(people.find(item => item.userId === match.requestedBy)) : t('a former team member')) })) : '') + '</p>' : '';
      const canRedo = !workspaceIsFree() && !busy && !(match && match.state === 'pending');
      const actions = !canRedo ? '' : confirming
        ? '<div class="ai-actions"><span class="ai-confirm">' + t('Analyze this resume again? This uses AI credits.') + ' <button type="button" class="btn btn-sm btn-primary" data-match-action="redo-yes">' + t('Yes, analyze') + '</button><button type="button" class="btn btn-sm" data-match-action="redo-no">' + t('Cancel') + '</button></span></div>'
        : '<div class="ai-actions"><button type="button" class="btn btn-sm" data-match-action="redo">' + (match && match.state === 'done' ? t('Analyze again') : t('Analyze now')) + '</button></div>';
      host.innerHTML = head + '<div class="applicant-ai-body">' + (errorText ? '<div class="ai-note is-warn" role="alert">' + esc(errorText) + '</div>' : '') + body + when + actions + '</div>';
      // While the server works on it, look again every few seconds (only while this tab is open).
      if (match && match.state === 'pending' && !busy) timer = setTimeout(load, 5000);
    };
    const load = async () => {
      if (!host.isConnected) return;
      try {
        const rows = await window.PathwayBackend.listResumeMatches(workspace.id, applicant.flow_id);
        const mine = rows.find(row => row.applicantId === applicant.id) || null;
        if (mine) resumeMatchMap.set(applicant.id, mine); else resumeMatchMap.delete(applicant.id);
        render(mine); onChange(mine);
      } catch (error) { render(resumeMatchFor(applicant.id), error.message || t('Please try again.')); }
    };
    host.addEventListener('click', async event => {
      if (event.target.closest('[data-match-close]')) { host.closest('.applicant-review-layout')?.classList.remove('is-previewing'); return; }
      const action = event.target.closest('[data-match-action]')?.dataset.matchAction;
      if (!action || busy) return;
      if (action === 'redo') { confirming = true; render(resumeMatchFor(applicant.id)); return; }
      if (action === 'redo-no') { confirming = false; render(resumeMatchFor(applicant.id)); return; }
      confirming = false; busy = true; render(resumeMatchFor(applicant.id));
      try {
        const match = await window.PathwayBackend.redoResumeMatch(applicant.id);
        busy = false;
        if (match) resumeMatchMap.set(applicant.id, match);
        render(match); onChange(match);
      } catch (error) {
        busy = false;
        const code = error && error.code;
        let text = error.message || t('Something went wrong. Try again.');
        if (code === 'no_credits') { await refreshAiExtra(); const extra = aiExtraSentence(); text = t('You have used all your AI credits for this period.') + (extra ? ' ' + extra : ''); }
        else if (code === 'no_criteria') text = MATCH_SKIP_TEXT().no_criteria;
        else if (code === 'busy') text = t('This resume is being analyzed right now. Try again in a moment.');
        else if (code === 'no_plan') text = MATCH_SKIP_TEXT().no_plan;
        else if (code === 'ai_disabled') text = t('AI features are turned off for this workspace.');
        render(resumeMatchFor(applicant.id), text);
      }
    });
    render(resumeMatchFor(applicant.id));
    void refreshPeople().then(() => { if (!busy) void load(); });
  }
  // ---- Culture fit (plano-fit-cultural.md): one test per candidate and job, sent when the card enters the Culture Fit column (team_fit).
  // The team sees a level (high / medium / low, never a number), the dimensions of both sides, the points in common and the points to talk about.
  // Candidates with a referral (job + e-mail), for the "Referral: Yes" line on the cards. referralsDirty: the panel added or deleted one.
  let referredSet = new Set();
  let referralsDirty = false;
  const referralKey = (flowId, email) => flowId + '|' + String(email || '').trim().toLowerCase();
  const isReferred = (flowId, email) => referredSet.has(referralKey(flowId, email));
  let cultureMap = new Map();
  let cultureNotifs = [];
  let pendingOpenCultureTab = false;
  const cultureKey = (flowId, email) => flowId + '|' + String(email || '').trim().toLowerCase();
  // The newest test of each candidate is the one shown (an older expired or cancelled one is history).
  function setCultureTests(rows) {
    const next = new Map();
    for (const row of rows) { const key = cultureKey(row.flowId, row.email); const known = next.get(key); if (!known || String(row.createdAt || '') >= String(known.createdAt || '')) next.set(key, row); }
    cultureMap = next;
  }
  // The board follows the tests (sent, done) once a minute, with the bell; it is redrawn only when something changed.
  const cultureSignature = () => [...cultureMap.values()].map(row => row.id + row.state + (row.fitLevel || '') + (row.blockedReason || '')).join('|');
  async function refreshCultureTests() {
    if (!workspace || !hasPermission('applicants')) return;
    try {
      const before = cultureSignature();
      setCultureTests(await window.PathwayBackend.listCultureTests(workspace.id, applicantFilter));
      if (cultureSignature() !== before && root.querySelector('.applicants-page') && !modalRoot.innerHTML) renderApplicantBoard();
    } catch (error) { /* keep what the board shows */ }
  }
  const cultureFor = (flowId, email) => cultureMap.get(cultureKey(flowId, email)) || null;
  // Keeps the newest test of a candidate (a placeholder always gives way to what the server says).
  function storeCultureTest(row) {
    if (!row) return;
    const key = cultureKey(row.flowId, row.email);
    const known = cultureMap.get(key);
    if (!known || known.placeholder || String(row.createdAt || '') >= String(known.createdAt || '')) cultureMap.set(key, row);
  }
  // Entering the Culture Fit column creates a new test on the server (in the same save) unless one is already in play:
  // show it as "Preparing the test…" right away, then follow it until it is sent, without waiting for the minute check.
  const CULTURE_OPEN = ['pending', 'blocked', 'invited', 'started'];
  function expectCultureTests(groups) {
    for (const group of groups) {
      const latest = group.latest || group.items[0];
      const known = cultureFor(latest.flow_id, latest.candidate_email);
      if (known && CULTURE_OPEN.includes(known.state)) continue;
      cultureMap.set(cultureKey(latest.flow_id, latest.candidate_email), { id: '', flowId: latest.flow_id, email: String(latest.candidate_email || '').trim().toLowerCase(), state: 'pending', createdAt: new Date().toISOString(), placeholder: true });
    }
  }
  let cultureWatchTimer = null;
  function watchCultureTests() {
    clearTimeout(cultureWatchTimer);
    const startedAt = Date.now();
    const tick = async () => {
      if (!root.querySelector('.applicants-page')) return;
      await refreshCultureTests();
      const settingUp = [...cultureMap.values()].some(row => row.state === 'pending');
      const elapsed = Date.now() - startedAt;
      if (elapsed < 120000 && (settingUp || elapsed < 12000)) cultureWatchTimer = setTimeout(tick, 3000);
    };
    cultureWatchTimer = setTimeout(tick, 1500);
  }
  const CULTURE_LEVEL = () => ({ high: [t('High culture fit'), 3], medium: [t('Medium culture fit'), 2], low: [t('Low culture fit'), 1] });
  // [label, filled bars, tone] of a test, or null when nothing should be shown (same chip as the resume analysis).
  // On the card the row already says "Culture fit", so the chip is shorter there.
  const CULTURE_CARD_LEVEL = () => ({ high: [t('High fit'), 3], medium: [t('Medium fit'), 2], low: [t('Low fit'), 1] });
  function cultureLook(test, onCard) {
    if (!test) return null;
    const levels = onCard ? CULTURE_CARD_LEVEL() : CULTURE_LEVEL();
    if (test.state === 'completed' && levels[test.fitLevel]) { const [label, bars] = levels[test.fitLevel]; return [label, bars, test.fitLevel]; }
    if (test.state === 'pending') return [t('Preparing the test…'), 0, 'wait'];
    if (test.state === 'invited' || test.state === 'started') return [onCard ? t('Test sent') : t('Culture test sent'), 0, 'wait'];
    if (test.state === 'blocked') return [onCard ? t('Test not sent') : t('Culture test not sent'), 0, 'none'];
    return null;
  }
  const CARD_RESUME_ICON = '<svg class="card-check-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>';
  const CARD_REFERRAL_ICON = '<svg class="card-check-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 11l2 2 4-4"/></svg>';
  const CARD_CULTURE_ICON = '<svg class="card-check-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.1A5 5 0 0 1 21 19"/></svg>';
  // The analyses of a card (resume, culture fit), one per line, so it is clear which result is which.
  function cardChecksHtml(applicant) {
    const rows = [
      [t('Resume'), CARD_RESUME_ICON, resumeMatchChip(resumeMatchFor(applicant.id), true)],
      [t('Culture fit'), CARD_CULTURE_ICON, cultureChip(cultureFor(applicant.flow_id, applicant.candidate_email), true)],
      [t('Behavior'), CARD_BEHAVIOR_ICON, behaviorChip(behaviorFor(applicant.flow_id, applicant.candidate_email), true)],
      [t('Referral'), CARD_REFERRAL_ICON, isReferred(applicant.flow_id, applicant.candidate_email) ? '<span class="match-chip is-card is-high">' + t('Yes') + '</span>' : '']
    ].filter(row => row[2]);
    return rows.length ? '<div class="applicant-card-checks">' + rows.map(([name, icon, chip]) => '<div class="card-check"><span class="card-check-name">' + icon + esc(name) + '</span>' + chip + '</div>').join('') + '</div>' : '';
  }
  function cultureChip(test, onCard) {
    const look = cultureLook(test, onCard);
    if (!look) return '';
    return '<span class="match-chip culture-chip is-' + look[2] + (onCard ? ' is-card' : '') + '" title="' + esc(t('Culture fit') + ': ' + look[0]) + '">' + matchBarsSvg(look[1]) + '<span>' + esc(look[0]) + '</span></span>';
  }
  const CULTURE_BLOCKED_TEXT = () => ({
    no_plan: t('Culture fit needs a paid plan.'),
    no_company: t('This job has no company, so there is no culture to compare with. Choose a company in the job details, then click Try again.'),
    no_culture: t('The company of this job has no culture described yet. Describe it on the Companies page: the test goes out by itself as soon as it is saved.')
  });
  const CULTURE_EVENT_LABEL = () => ({
    sent: t('Culture fit test sent'), resent: t('Culture fit test sent again'), reminder: t('Culture fit reminder sent'), started: t('Culture fit test started'),
    completed: t('Culture fit test completed'), reused: t('Culture fit answers reused'), expired: t('Culture fit link expired'), cancelled: t('Culture fit test cancelled'), blocked: t('Culture fit test could not be sent')
  });
  // What one side's points mean, in words (company and candidate use the same scale: -3 to 3).
  function culturePointLabel(points) {
    return points >= 3 ? t('Most important') : points === 2 ? t('Very important') : points === 1 ? t('Important') : points === 0 ? t('Neutral') : points === -2 ? t('Less important') : t('Least important');
  }
  function cultureDimensionsHtml(dimensions) {
    const company = (dimensions && dimensions.company) || {}, candidate = (dimensions && dimensions.candidate) || {};
    const width = value => Math.max(4, Math.round(((Number(value) || 0) + 3) / 6 * 100));
    return '<div class="culture-legend"><span class="culture-key is-company"></span>' + t('Company') + '<span class="culture-key is-candidate"></span>' + t('Candidate') + '</div><ul class="culture-dims">'
      + window.NellioCulture.DIMENSIONS.map(item => '<li><span class="culture-dim-name">' + esc(t(item.label)) + '</span><span class="culture-bar is-company"><span style="width:' + width(company[item.key]) + '%"></span></span><span class="culture-bar is-candidate"><span style="width:' + width(candidate[item.key]) + '%"></span></span></li>').join('')
      + '</ul>';
  }
  const cultureText = id => { const item = window.NellioCulture.statement(id); return item ? t(item.text) : id; };
  function cultureResultHtml(test) {
    const result = test.result || {};
    const common = Array.isArray(result.common) ? result.common : [];
    const talk = Array.isArray(result.talk) ? result.talk : [];
    const list = ids => '<ul class="culture-list">' + ids.map(id => '<li>' + esc(cultureText(id)) + '</li>').join('') + '</ul>';
    return '<div class="match-head-chip">' + cultureChip(test, false) + '</div>'
      + '<h4 class="match-section-title">' + t('How each side sees the work') + '</h4>' + cultureDimensionsHtml(result.dimensions)
      + (common.length ? '<h4 class="match-section-title">' + t('Where they agree') + '</h4>' + list(common) : '')
      + (talk.length ? '<h4 class="match-section-title">' + t('Worth talking about') + '</h4><ul class="match-criteria">' + talk.map(item => '<li class="match-criterion"><div><strong>' + esc(cultureText(item.id)) + '</strong><span class="culture-sides">' + esc(t('Company: {company} · Candidate: {candidate}', { company: culturePointLabel(item.company), candidate: culturePointLabel(item.candidate) })) + '</span></div></li>').join('') + '</ul>' : '')
      + (Array.isArray(result.candidateTop) && result.candidateTop.length ? '<h4 class="match-section-title">' + t('What matters most to the candidate') + '</h4>' + list(result.candidateTop) : '')
      + (Array.isArray(result.candidateLeast) && result.candidateLeast.length ? '<h4 class="match-section-title">' + t('What matters least to the candidate') + '</h4>' + list(result.candidateLeast) : '')
      + '<p class="match-disclaimer">' + t('Compares what the candidate values with how the company described itself. Use it to guide a conversation, never as the only reason for a decision.') + '</p>';
  }
  // The "Culture fit" tab of the candidate panel.
  function mountCulturePanel(host, flowId, email, inColumn) {
    if (!host) return;
    let busy = false, confirming = false;
    // In the column with no test known yet (someone else just moved the card): the server is creating it.
    if (inColumn && !cultureFor(flowId, email)) expectCultureTests([{ items: [{ flow_id: flowId, candidate_email: email }] }]);
    const dateOf = value => value ? window.PathwayI18n.formatDate(value, { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const render = (errorText = '') => {
      if (!host.isConnected) return;
      const test = cultureFor(flowId, email);
      const look = cultureLook(test);
      const title = !test ? t('No culture fit test') : test.state === 'pending' ? t('Preparing the test…') : test.state === 'expired' ? t('Link expired') : test.state === 'cancelled' ? t('Test cancelled') : test.state === 'started' ? t('Started, not finished') : look ? look[0] : '';
      const head = '<header class="applicant-ai-head"><div><span class="eyebrow">' + t('Culture fit') + '</span><h3>' + esc(title) + '</h3></div><button type="button" class="btn btn-sm applicant-ai-close" data-culture-close>' + t('Close') + '</button></header>';
      let body = '';
      const canAct = hasPermission('applicants') && !workspaceIsFree();
      const buttons = [];
      if (test && test.state === 'completed') body = cultureResultHtml(test) + '<p class="match-when">' + esc(t('Completed on {date}', { date: dateOf(test.completedAt) })) + '</p>'
        // answers the candidate kept in Nellio and chose to use again (scored against this company's culture)
        + (test.reusedFromCompletedAt ? '<p class="match-when">' + esc(t('Answers reused from a questionnaire taken on {date}.', { date: dateOf(test.reusedFromCompletedAt) })) + '</p>' : '');
      else if (test && test.state === 'pending') body = '<p class="muted">' + t('The test is being prepared and will be e-mailed to the candidate in a few seconds.') + '</p>';
      else if (test && test.state === 'blocked') { body = '<div class="ai-note is-warn">' + esc(CULTURE_BLOCKED_TEXT()[test.blockedReason] || t('The test could not be sent.')) + '</div>'; if (canAct) buttons.push(['resend', t('Try again'), true]); }
      else if (test && (test.state === 'invited' || test.state === 'started')) {
        body = '<p class="muted">' + esc(t('Sent on {date}. The link works until {until}.', { date: dateOf(test.invitedAt), until: dateOf(test.expiresAt) })) + '</p>'
          + (test.startedAt ? '<p class="muted">' + esc(t('The candidate started on {date}.', { date: dateOf(test.startedAt) })) + '</p>' : '')
          + (test.reminderAt ? '<p class="muted">' + esc(t('Reminder sent on {date}.', { date: dateOf(test.reminderAt) })) + '</p>' : '');
        if (canAct) { buttons.push(['resend', t('Re-send e-mail'), false]); if (test.state === 'invited') buttons.push(['cancel', t('Cancel test'), false]); }
      } else if (test && (test.state === 'expired' || test.state === 'cancelled')) {
        body = '<p class="muted">' + esc(test.state === 'expired' ? t('The link expired on {date} without an answer.', { date: dateOf(test.expiresAt) }) : t('The test was cancelled.')) + '</p>';
        if (canAct) buttons.push(['resend', t('Send a new test'), true]);
      } else body = '<p class="muted">' + t('This candidate has no culture fit test.') + '</p>';
      const actions = !buttons.length || busy ? '' : confirming
        ? '<div class="ai-actions"><span class="ai-confirm">' + t('Cancel this test? The link stops working.') + ' <button type="button" class="btn btn-sm btn-danger" data-culture-action="cancel-yes">' + t('Yes, cancel') + '</button><button type="button" class="btn btn-sm" data-culture-action="cancel-no">' + t('Back') + '</button></span></div>'
        : '<div class="ai-actions">' + buttons.map(([action, label, primary]) => '<button type="button" class="btn btn-sm' + (primary ? ' btn-primary' : '') + '" data-culture-action="' + action + '">' + esc(label) + '</button>').join('') + '</div>';
      host.innerHTML = head + '<div class="applicant-ai-body">' + (errorText ? '<div class="ai-note is-warn" role="alert">' + esc(errorText) + '</div>' : '') + body + (busy ? '<p class="muted">' + t('Working…') + '</p>' : '') + actions + '</div>';
    };
    const store = test => { if (test) cultureMap.set(cultureKey(test.flowId, test.email), test); };
    // While the test is being prepared, look again every 3 seconds (for 2 minutes at most) so the tab follows without reopening.
    let polls = 0;
    const follow = () => {
      const test = cultureFor(flowId, email);
      if (!host.isConnected || polls >= 40 || !test || test.state !== 'pending') return;
      polls++;
      setTimeout(() => { if (host.isConnected) void reload().then(follow); }, 3000);
    };
    host.addEventListener('click', async event => {
      if (event.target.closest('[data-culture-close]')) { host.closest('.applicant-review-layout')?.classList.remove('is-previewing'); return; }
      const action = event.target.closest('[data-culture-action]')?.dataset.cultureAction;
      if (!action || busy) return;
      if (action === 'cancel') { confirming = true; render(); return; }
      if (action === 'cancel-no') { confirming = false; render(); return; }
      const test = cultureFor(flowId, email);
      if (!test) return;
      confirming = false; busy = true; render();
      try {
        store(action === 'cancel-yes' ? await window.PathwayBackend.cancelCultureTest(test.id) : await window.PathwayBackend.resendCultureTest(test.id));
        busy = false; render();
        if (action === 'resend' && (cultureFor(flowId, email) || {}).state === 'invited') showToast(t('The culture fit test was sent.'));
      } catch (error) { busy = false; render(error.message || t('Please try again.')); }
    });
    render();
    // Read again on open: the board may be a minute old.
    const reload = () => window.PathwayBackend.listCultureTests(workspace.id, flowId).then(rows => {
      const wanted = String(email || '').trim().toLowerCase();
      rows.filter(row => row.email === wanted).forEach(storeCultureTest);
      if (!busy) render();
    }).catch(() => {});
    void reload().then(follow);
  }
  // ---- Behavioral profile (plano-teste-comportamental.md): one test per candidate and job, sent when the card enters the Behavioral column.
  // The team sees the 7 styles the candidate described (self-reported), one interview question per strong style and a note when the answers
  // look careless. Never a decision, never a "personality" label.
  let behaviorMap = new Map();
  let behaviorNotifs = [];
  let pendingOpenBehaviorTab = false;
  function setBehaviorTests(rows) {
    const next = new Map();
    for (const row of rows) { const key = cultureKey(row.flowId, row.email); const known = next.get(key); if (!known || String(row.createdAt || '') >= String(known.createdAt || '')) next.set(key, row); }
    behaviorMap = next;
  }
  const behaviorSignature = () => [...behaviorMap.values()].map(row => row.id + row.state + (row.blockedReason || '')).join('|');
  async function refreshBehaviorTests() {
    if (!workspace || !hasPermission('applicants')) return;
    try {
      const before = behaviorSignature();
      setBehaviorTests(await window.PathwayBackend.listBehaviorTests(workspace.id, applicantFilter));
      if (behaviorSignature() !== before && root.querySelector('.applicants-page') && !modalRoot.innerHTML) renderApplicantBoard();
    } catch (error) { /* keep what the board shows */ }
  }
  const behaviorFor = (flowId, email) => behaviorMap.get(cultureKey(flowId, email)) || null;
  function storeBehaviorTest(row) {
    if (!row) return;
    const key = cultureKey(row.flowId, row.email);
    const known = behaviorMap.get(key);
    if (!known || known.placeholder || String(row.createdAt || '') >= String(known.createdAt || '')) behaviorMap.set(key, row);
  }
  // Entering the Behavioral column creates a test on the server (in the same save) unless one is already in play: "Preparing the test…" at once.
  function expectBehaviorTests(groups) {
    for (const group of groups) {
      const latest = group.latest || group.items[0];
      const known = behaviorFor(latest.flow_id, latest.candidate_email);
      if (known && CULTURE_OPEN.includes(known.state)) continue;
      behaviorMap.set(cultureKey(latest.flow_id, latest.candidate_email), { id: '', flowId: latest.flow_id, email: String(latest.candidate_email || '').trim().toLowerCase(), state: 'pending', createdAt: new Date().toISOString(), placeholder: true });
    }
  }
  let behaviorWatchTimer = null;
  function watchBehaviorTests() {
    clearTimeout(behaviorWatchTimer);
    const startedAt = Date.now();
    const tick = async () => {
      if (!root.querySelector('.applicants-page')) return;
      await refreshBehaviorTests();
      const settingUp = [...behaviorMap.values()].some(row => row.state === 'pending');
      const elapsed = Date.now() - startedAt;
      if (elapsed < 120000 && (settingUp || elapsed < 12000)) behaviorWatchTimer = setTimeout(tick, 3000);
    };
    behaviorWatchTimer = setTimeout(tick, 1500);
  }
  // [label, tone] of a test, or null when nothing should be shown.
  function behaviorLook(test, onCard) {
    if (!test) return null;
    if (test.state === 'completed') return [t('Profile ready'), 'high'];
    if (test.state === 'pending') return [t('Preparing the test…'), 'wait'];
    if (test.state === 'invited' || test.state === 'started') return [onCard ? t('Test sent') : t('Behavioral test sent'), 'wait'];
    if (test.state === 'blocked') return [onCard ? t('Test not sent') : t('Behavioral test not sent'), 'none'];
    return null;
  }
  const CARD_BEHAVIOR_ICON = '<svg class="card-check-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="1.8"/><circle cx="15" cy="12" r="1.8"/><circle cx="7" cy="17" r="1.8"/></svg>';
  function behaviorChip(test, onCard) {
    const look = behaviorLook(test, onCard);
    if (!look) return '';
    return '<span class="match-chip culture-chip is-' + look[1] + (onCard ? ' is-card' : '') + '" title="' + esc(t('Behavioral profile') + ': ' + look[0]) + '"><span>' + esc(look[0]) + '</span></span>';
  }
  const BEHAVIOR_BLOCKED_TEXT = () => ({ no_plan: t('The behavioral profile needs a paid plan.') });
  const BEHAVIOR_EVENT_LABEL = () => ({
    sent: t('Behavioral test sent'), resent: t('Behavioral test sent again'), reminder: t('Behavioral test reminder sent'), started: t('Behavioral test started'),
    completed: t('Behavioral profile completed'), reused: t('Behavioral profile reused'), expired: t('Behavioral test link expired'),
    cancelled: t('Behavioral test cancelled'), blocked: t('Behavioral test could not be sent')
  });
  const BEHAVIOR_FLAG_TEXT = () => ({
    checks: t('Point of attention: in some similar pairs, the answers went to different sides.'),
    same_answers: t('Point of attention: 90% or more of the answers were the same button.')
  });
  function behaviorFlagNotes(result) {
    const flags = Array.isArray(result.flags) ? result.flags : [];
    return flags.filter(flag => BEHAVIOR_FLAG_TEXT()[flag]).map(flag => '<div class="ai-note is-warn">' + esc(BEHAVIOR_FLAG_TEXT()[flag]) + '</div>').join('');
  }
  function behaviorResultHtml(test) {
    const P = window.NellioBehaviorProfile;
    const result = test.result || {};
    const dateOf = value => value ? window.PathwayI18n.formatDate(value, { dateStyle: 'medium' }) : '';
    const questions = P.questionsOf(result.spectra);
    return '<div class="match-head-chip">' + behaviorChip(test, false) + '</div>'
      + (test.reusedFromCompletedAt ? '<p class="muted">' + esc(t('Result reused from a questionnaire taken on {date}.', { date: dateOf(test.reusedFromCompletedAt) })) + '</p>' : '')
      // One note per reason the answers looked unusual (never shown to the candidate, never changes the result).
      + behaviorFlagNotes(result)
      + '<h4 class="match-section-title">' + t('Work styles') + '</h4>' + P.barsHtml(result.spectra, t)
      + (questions.length ? '<h4 class="match-section-title">' + t('Questions for the interview') + '</h4><ul class="behavior-questions">' + questions.map(item => '<li><span>' + esc(t('{style} style', { style: t(item.style) })) + '</span>' + esc(t(item.question)) + '</li>').join('') + '</ul>' : '')
      + '<p class="match-disclaimer">' + t('Self-reported behavioral profile: these are the preferences the candidate described. Use it to support a conversation, never as the only reason for a decision.') + '</p>';
  }
  // The "Behavioral" tab of the candidate panel.
  function mountBehaviorPanel(host, flowId, email, inColumn) {
    if (!host) return;
    let busy = false, confirming = false;
    if (inColumn && !behaviorFor(flowId, email)) expectBehaviorTests([{ items: [{ flow_id: flowId, candidate_email: email }] }]);
    const dateOf = value => value ? window.PathwayI18n.formatDate(value, { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const render = (errorText = '') => {
      if (!host.isConnected) return;
      const test = behaviorFor(flowId, email);
      const look = behaviorLook(test);
      const title = !test ? t('No behavioral test') : test.state === 'pending' ? t('Preparing the test…') : test.state === 'expired' ? t('Link expired') : test.state === 'cancelled' ? t('Test cancelled') : test.state === 'started' ? t('Started, not finished') : look ? look[0] : '';
      const head = '<header class="applicant-ai-head"><div><span class="eyebrow">' + t('Behavioral profile') + '</span><h3>' + esc(title) + '</h3></div><button type="button" class="btn btn-sm applicant-ai-close" data-behavior-close>' + t('Close') + '</button></header>';
      let body = '';
      const canAct = hasPermission('applicants') && !workspaceIsFree();
      const buttons = [];
      if (test && test.state === 'completed') body = behaviorResultHtml(test) + '<p class="match-when">' + esc(t('Completed on {date}', { date: dateOf(test.completedAt) })) + '</p>';
      else if (test && test.state === 'pending') body = '<p class="muted">' + t('The test is being prepared and will be e-mailed to the candidate in a few seconds.') + '</p>';
      else if (test && test.state === 'blocked') { body = '<div class="ai-note is-warn">' + esc(BEHAVIOR_BLOCKED_TEXT()[test.blockedReason] || t('The test could not be sent.')) + '</div>'; if (canAct) buttons.push(['resend', t('Try again'), true]); }
      else if (test && (test.state === 'invited' || test.state === 'started')) {
        body = '<p class="muted">' + esc(t('Sent on {date}. The link works until {until}.', { date: dateOf(test.invitedAt), until: dateOf(test.expiresAt) })) + '</p>'
          + (test.startedAt ? '<p class="muted">' + esc(t('The candidate started on {date}.', { date: dateOf(test.startedAt) })) + '</p>' : '')
          + (test.reminderAt ? '<p class="muted">' + esc(t('Reminder sent on {date}.', { date: dateOf(test.reminderAt) })) + '</p>' : '');
        if (canAct) { buttons.push(['resend', t('Re-send e-mail'), false]); if (test.state === 'invited') buttons.push(['cancel', t('Cancel test'), false]); }
      } else if (test && (test.state === 'expired' || test.state === 'cancelled')) {
        body = '<p class="muted">' + esc(test.state === 'expired' ? t('The link expired on {date} without an answer.', { date: dateOf(test.expiresAt) }) : t('The test was cancelled.')) + '</p>';
        if (canAct) buttons.push(['resend', t('Send a new test'), true]);
      } else body = '<p class="muted">' + t('This candidate has no behavioral test.') + '</p>';
      const actions = !buttons.length || busy ? '' : confirming
        ? '<div class="ai-actions"><span class="ai-confirm">' + t('Cancel this test? The link stops working.') + ' <button type="button" class="btn btn-sm btn-danger" data-behavior-action="cancel-yes">' + t('Yes, cancel') + '</button><button type="button" class="btn btn-sm" data-behavior-action="cancel-no">' + t('Back') + '</button></span></div>'
        : '<div class="ai-actions">' + buttons.map(([action, label, primary]) => '<button type="button" class="btn btn-sm' + (primary ? ' btn-primary' : '') + '" data-behavior-action="' + action + '">' + esc(label) + '</button>').join('') + '</div>';
      host.innerHTML = head + '<div class="applicant-ai-body">' + (errorText ? '<div class="ai-note is-warn" role="alert">' + esc(errorText) + '</div>' : '') + body + (busy ? '<p class="muted">' + t('Working…') + '</p>' : '') + actions + '</div>';
    };
    const store = test => { if (test) behaviorMap.set(cultureKey(test.flowId, test.email), test); };
    let polls = 0;
    const follow = () => {
      const test = behaviorFor(flowId, email);
      if (!host.isConnected || polls >= 40 || !test || test.state !== 'pending') return;
      polls++;
      setTimeout(() => { if (host.isConnected) void reload().then(follow); }, 3000);
    };
    host.addEventListener('click', async event => {
      if (event.target.closest('[data-behavior-close]')) { host.closest('.applicant-review-layout')?.classList.remove('is-previewing'); return; }
      const action = event.target.closest('[data-behavior-action]')?.dataset.behaviorAction;
      if (!action || busy) return;
      if (action === 'cancel') { confirming = true; render(); return; }
      if (action === 'cancel-no') { confirming = false; render(); return; }
      const test = behaviorFor(flowId, email);
      if (!test) return;
      confirming = false; busy = true; render();
      try {
        store(action === 'cancel-yes' ? await window.PathwayBackend.cancelBehaviorTest(test.id) : await window.PathwayBackend.resendBehaviorTest(test.id));
        busy = false; render();
        if (action === 'resend' && (behaviorFor(flowId, email) || {}).state === 'invited') showToast(t('The behavioral test was sent.'));
      } catch (error) { busy = false; render(error.message || t('Please try again.')); }
    });
    render();
    const reload = () => window.PathwayBackend.listBehaviorTests(workspace.id, flowId).then(rows => {
      const wanted = String(email || '').trim().toLowerCase();
      rows.filter(row => row.email === wanted).forEach(storeBehaviorTest);
      if (!busy) render();
    }).catch(() => {});
    void reload().then(follow);
  }
  // rows arrive newest first: the first one of a candidate is the interview in play, older cancelled ones are history
  function setAiInterviews(rows) {
    const next = new Map();
    for (const row of rows) { const key = aiInterviewKey(row.flowId, row.email); if (!next.has(key)) next.set(key, row); }
    aiInterviewMap = next;
    aiInterviewSignature = rows.map(row => row.id + row.state + (row.blockedReason || '') + (row.impression || '') + row.evaluationReady).join('|');
  }
  async function refreshAiInterviewTags(force = false) {
    if (!workspace || !hasPermission('applicants')) return;
    try {
      const rows = await window.PathwayBackend.listAiInterviews(workspace.id, applicantFilter);
      const before = aiInterviewSignature;
      setAiInterviews(rows);
      if (aiInterviewSignature !== before && root.querySelector('.applicants-page') && (force || !modalRoot.innerHTML)) renderApplicantBoard();
    } catch (error) { /* keep what the board shows; the next check tries again */ }
  }
  const AI_BLOCK_TEXT = {
    no_questions: ['Add interview questions', 'This job has no AI interview questions yet. Add them in the job details (first step); the interview goes out by itself once they are there.'],
    no_plan: ['Plan needed', 'AI interviews need a paid plan. The interview goes out by itself once the workspace has an active plan.'],
    no_company_name: ['Company name missing', 'The company needs a name before the interview can be sent.'],
    no_language: ['Choose the interview language', 'Choose the language of this job in the job details (first step). The interview goes out by itself once it is set.'],
    no_credits: ['AI credits used up', 'This workspace has used all its AI credits for this period, so the AI interview was not sent. Once credits are available again, use "Check again now" to send it.'],
    credits_reserved: ['AI credits reserved', 'The AI credits left in this period are **reserved** for interviews already created, so the AI interview was not sent. Cancel an interview you no longer need to free credits, or wait for the period to renew; then use "Check again now" to send it.'],
    ai_disabled: ['AI is turned off', 'AI features are turned off for this workspace, so the AI interview was not sent. The owner can turn them back on in My Plan; then use "Check again now" to send it.']
  };
  // [label, tone] of the small tag on a candidate's card
  function aiInterviewTag(row) {
    switch (row.state) {
      case 'pending': return ['Setting up AI Interview', 'wait'];
      case 'blocked': return [(AI_BLOCK_TEXT[row.blockedReason] || ['Interview waiting'])[0], 'warn'];
      case 'invited': return ['Invite sent for AI Interview', 'ok'];
      case 'in_progress': return ['AI Interview in progress', 'ok'];
      case 'completed': return ['AI Interview completed', 'ok']; // the card never talks about the evaluation: a grey dash stands in for the thumb until there is one
      case 'abandoned': return ['AI Interview left', 'muted'];
      case 'expired': return ['AI Interview expired', 'muted'];
      case 'cancelled': return ['AI Interview cancelled', 'muted'];
      case 'failed': return ['AI Interview not sent', 'warn'];
      default: return null;
    }
  }
  // The impression is shown as a thumb, never as a word on the card: green thumbs up (positive), amber dash (mixed) or red thumbs down (negative).
  const THUMB_PATHS = {
    positive: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
    mixed: '<path d="M5 12h14"/>',
    negative: '<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>'
  };
  const AI_IMPRESSION_LABELS = { positive: 'Positive impression', mixed: 'Mixed impression', negative: 'Negative impression' };
  function aiImpressionBadge(impression) {
    if (!AI_IMPRESSION_LABELS[impression]) return '';
    const label = t(AI_IMPRESSION_LABELS[impression]);
    return '<span class="ai-impression is-' + impression + '" role="img" aria-label="' + label + '" title="' + label + '"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + THUMB_PATHS[impression] + '</svg></span>';
  }
  // Small sparkle in a lilac circle, as in the first plan of the card
  const AI_SPARKLE_ICON = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.9 4.6 11 8l3.4 1.1L11 10.2 9.9 13.6 8.8 10.2 5.4 9.1 8.8 8z"/><path d="M17 12.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/></svg>';
  // In the Impression field of the AI Interview tab the thumb comes with its words in front of it (red or green, bold).
  function aiImpressionLabelled(impression) {
    const badge = aiImpressionBadge(impression);
    if (!badge) return '';
    return '<span class="ai-impression-line is-' + impression + '"><span class="ai-impression-text">' + t(AI_IMPRESSION_LABELS[impression]) + '</span>' + badge + '</span>';
  }
  function aiInterviewCardHtml(row) {
    const tag = row && aiInterviewTag(row);
    if (!tag) return '';
    return '<div class="applicant-card-ai ai-tone-' + tag[1] + '"><span class="ai-tag-icon">' + AI_SPARKLE_ICON + '</span><span class="ai-tag-text">' + esc(t(tag[0])) + '</span>' + (row.state === 'completed' ? (aiImpressionBadge(row.impression) || '<span class="ai-impression is-none" role="img" aria-label="' + t('No impression yet') + '" title="' + t('No impression yet') + '"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M7 12h10"/></svg></span>') : '') + '</div>';
  }
  // After a card moves into or out of the AI Interview column the interview is set up (or dropped) on the server within seconds:
  // look again soon, and keep looking while one is being set up, so the tag follows without pressing Refresh.
  let aiWatchTimer = null;
  function watchAiInterviewTags() {
    clearTimeout(aiWatchTimer);
    const startedAt = Date.now();
    const tick = async () => {
      if (!root.querySelector('.applicants-page')) return;
      await refreshAiInterviewTags(true);
      const settingUp = [...aiInterviewMap.values()].some(row => row.state === 'pending');
      const elapsed = Date.now() - startedAt;
      if (elapsed < 120000 && (settingUp || elapsed < 12000)) aiWatchTimer = setTimeout(tick, 3000);
    };
    aiWatchTimer = setTimeout(tick, 1200);
  }
  // The AI Interview tab of a candidate: what happened, and what the reviewer can still do. Everything shown about a finished
  // interview (evaluation, badge, conversation) is fetched live from Witcher by the checked server function, never stored here.
  // `stage` tells the panel where the candidate is on the board: getStage() the current hiring stage, canMove() whether the
  // AI Interview column is turned on, moveTo() moves the candidate into it.
  function mountAiInterviewPanel(host, flowId, email, stage = {}) {
    if (!host) return;
    const B = window.PathwayBackend;
    // Texts in the interface language; the state keys come from the server and never change.
    const STATE_LABEL = { pending: t('Being prepared'), blocked: t('Waiting'), invited: t('Sent'), in_progress: t('In progress'), completed: t('Completed'), cancelled: t('Cancelled'), abandoned: t('Left before finishing'), expired: t('Expired'), failed: t('Not sent') };
    // The only way to send another invitation after one ended without a result, whatever column the candidate is in.
    const reinviteBlock = row => '<div class="ai-actions">' + button('reinvite', t('Invite again')) + '</div><p class="muted">' + t('Sends a new e-mail to {email} with a new link and access code. Moving the card between columns does not send another invitation.', { email: esc(row.email) }) + '</p>';
    const when = value => { const date = value ? new Date(value) : null; return date && !Number.isNaN(date.getTime()) ? window.PathwayI18n.formatDate(date, { dateStyle: 'medium', timeStyle: 'short' }) : ''; };
    const clock = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    const info = (label, value) => value ? '<div class="applicant-info-item"><span>' + esc(label) + '</span><strong>' + esc(value) + '</strong></div>' : '';
    const impressionItem = row => '<div class="applicant-info-item"><span>' + t('Impression') + '</span><strong>' + (aiImpressionLabelled(row.impression) || t('Not available')) + '</strong></div>';
    let confirming = '';
    let busy = false;
    let timer = null;
    let waits = 0;
    // Redoing an evaluation: '' (nothing), 'sending' (clicked, the request is going out) or 'running' (Witcher is writing it).
    // The button is replaced by a notice from the moment of the click, and only comes back when the AI really failed.
    let reevaluating = '';
    // Any other action that goes to the server (Invite again, Re-send, Cancel invitation, Check again): from the click on, its button is
    // replaced by a notice that it is being done, so there is feedback at once and nothing to press twice. null when nothing is going on.
    let working = null;
    const WORKING_TEXT = {
      reinvite: [t('Sending the invitation again…'), t('The e-mail goes out in a few seconds. This page updates by itself.')],
      resend: [t('Sending the e-mail again…'), t('This takes a few seconds.')],
      'cancel-yes': [t('Cancelling the invitation…'), t('This takes a few seconds.')],
      retry: [t('Checking again…'), t('The interview goes out in a few seconds if nothing blocks it.')]
    };
    let triedReevaluating = false;
    let evalPolls = 0;
    let lastData = null;
    const conversationHtml = messages => {
      const items = (Array.isArray(messages) ? messages : []).filter(message => message.kind !== 'closing').map(message => {
        if (message.role === 'ai') return '<div class="ai-msg is-ai"><span class="ai-msg-who">' + (message.kind === 'followup' ? t('Follow-up') : t('Question')) + '</span><p>' + esc(message.body || '') + '</p></div>';
        const skipped = message.answer_status === 'skipped' || !message.body;
        return '<div class="ai-msg is-candidate"><span class="ai-msg-who">' + t('Candidate') + (!skipped && message.audio_seconds ? ' · ' + esc(clock(message.audio_seconds)) : '') + '</span><p' + (skipped ? ' class="is-skipped"' : '') + '>' + (skipped ? t('Skipped') : esc(message.body)) + '</p></div>';
      });
      return items.length ? '<div class="ai-conversation">' + items.join('') + '</div>' : '<p class="muted">' + t('No conversation was saved.') + '</p>';
    };
    const button = (action, label, extra = '', disabled = false) => working ? '' : '<button type="button" class="btn btn-sm' + (extra ? ' ' + extra : '') + '" data-ai-action="' + action + '"' + (busy || disabled ? ' disabled' : '') + '>' + esc(label) + '</button>';
    const cancelControl = label => confirming === 'cancel'
      ? '<span class="ai-confirm">' + t('Cancel this invitation?') + ' <button type="button" class="btn btn-sm btn-danger" data-ai-action="cancel-yes">' + t('Yes, cancel') + '</button><button type="button" class="btn btn-sm" data-ai-action="cancel-no">' + t('Keep it') + '</button></span>'
      : button('cancel', label, 'btn-danger-ghost');
    const render = (data, errorText = '') => {
      lastData = data;
      const row = data.interview, live = data.live || {};
      const head = '<header class="applicant-ai-head"><div><span class="eyebrow">' + t('AI Interview') + '</span><h3>' + esc(row ? (row.state === 'blocked' && (row.blockedReason === 'credits_reserved' || row.blockedReason === 'no_credits') ? t('Not Enough AI Credits') : STATE_LABEL[row.state] || row.state) : t('No interview')) + '</h3></div><button type="button" class="btn btn-sm applicant-ai-close" data-ai-close>' + t('Close') + '</button></header>';
      let body = '';
      if (!row) body = '<p class="muted">' + t('This candidate has no AI interview.') + '</p>';
      else if (row.state === 'pending') body = '<p>' + t('The interview is being prepared. It will be e-mailed to the candidate in a few seconds.') + '</p><div class="ai-actions">' + cancelControl(t('Cancel')) + '</div>';
      else if (row.state === 'blocked') body = '<p>' + esc(t((AI_BLOCK_TEXT[row.blockedReason] || ['', 'The interview is waiting to be sent.'])[1])).replace(/\*\*(.+?)\*\*/g, '<strong class="ai-key-word">$1</strong>') + (row.blockedReason === 'no_credits' || row.blockedReason === 'credits_reserved' ? (aiExtraSentence() ? ' ' + esc(aiExtraSentence()) : '') : '') + '</p><div class="ai-actions">' + button('retry', t('Check again now')) + cancelControl(t('Cancel')) + '</div>';
      else if (row.state === 'failed') body = '<p>' + t('The interview could not be sent because the interview service did not answer. Nothing was sent to the candidate.') + '</p><div class="ai-actions">' + button('retry', t('Try again')) + '</div>';
      else if (row.state === 'invited') {
        const left = typeof live.resendsLeft === 'number' ? live.resendsLeft : null;
        body = '<div class="applicant-info-grid">' + info(t('Sent to'), row.email) + info(t('Last e-mail'), when(live.lastInviteAt)) + info(t('Link valid until'), when(live.expiresAt)) + (left === null ? '' : info(t('Re-sends left'), String(left))) + '</div><p class="muted">' + t('The candidate has not started yet. Re-sending e-mails the same link with a new access code (once a day, up to 3 times).') + '</p><div class="ai-actions">' + button('resend', t('Re-send e-mail'), '', left === 0) + cancelControl(t('Cancel invitation')) + '</div>';
      } else if (row.state === 'in_progress') body = '<p>' + t('The candidate is answering the interview right now.') + '</p><div class="applicant-info-grid">' + info(t('Started'), when(live.startedAt)) + '</div><p class="muted">' + t('Leaving or refreshing the page cancels the interview automatically.') + '</p>';
      else if (aiInterviewPurged(row)) body = '<div class="applicant-info-grid">' + info(t('Completed'), when(row.completedAt)) + impressionItem(row) + '</div><div class="ai-note">' + esc(aiPurgedText(row.impression)) + '</div>';
      else if (data.locked && row.state === 'completed') body = '<div class="applicant-info-grid">' + info(t('Completed'), when(row.completedAt)) + impressionItem(row) + '</div><div class="ai-note is-warn"><strong>' + t('Upgrade your plan to see the transcript and the written evaluation of this interview.') + '</strong> ' + t('The impression above was recorded when the interview ended.') + '</div>';
      else if (row.state === 'completed') {
        const ready = row.evaluationReady && live.evaluation;
        const working = !ready && (reevaluating === 'sending' || live.evaluating === true);
        if (live.evaluating === true) triedReevaluating = true;
        if (reevaluating === 'running' && live.evaluating !== true) reevaluating = ''; // Witcher stopped: it either wrote the evaluation or failed
        body = '<div class="applicant-info-grid">' + info(t('Completed'), when(row.completedAt || live.completedAt)) + impressionItem(row) + '</div>'
          + (ready ? '<h4>' + t('Evaluation') + '</h4><p class="ai-evaluation">' + esc(live.evaluation) + '</p>'
            : working ? '<div class="ai-note is-working" role="status"><strong>' + t('Writing the evaluation…') + '</strong> ' + t('This can take up to a minute. This page updates by itself.') + '</div>'
            : '<div class="ai-note is-warn"><strong>' + t('The evaluation is not ready.') + '</strong> ' + (triedReevaluating ? t('The AI could not write it this time either. You can try again, or read the conversation below.') : t('The AI could not write it automatically. Read the conversation below, or ask for a new evaluation.')) + '</div><div class="ai-actions">' + button('reevaluate', t('Write the evaluation again')) + '</div>')
          + '<p class="muted">' + t('The impression and the evaluation are written by an AI to help your team. The AI does not decide who moves forward; your team does.') + '</p><h4>' + t('Conversation') + '</h4>' + conversationHtml(live.messages);
      } else if (row.state === 'cancelled') body = '<p>' + (row.cancelReason === 'plan' ? t('This interview was cancelled when the workspace was on the free plan, and its link no longer works. Invite this candidate again if you want them to take the AI interview.') : t('This invitation was cancelled and its link no longer works.')) + '</p>' + reinviteBlock(row);
      else if (row.state === 'abandoned') {
        const progress = live.progress || null;
        let where = '';
        if (progress && progress.questionNumber && progress.totalQuestions) {
          const numbers = { number: progress.questionNumber, total: progress.totalQuestions };
          where = progress.phase === 'followup' ? t('On the follow-up to question {number} of {total}', numbers)
            : t('On question {number} of {total}', numbers) + (progress.questionText ? ': “' + progress.questionText + '”' : '');
        }
        body = '<p>' + t('The candidate left the interview before finishing, so it was cancelled and the answers were discarded. The same link no longer works.') + '</p>'
          + '<div class="applicant-info-grid">' + info(t('Left on'), when(live.abandonedAt)) + info(t('Where they left'), where) + '</div>'
          + '<div class="ai-note is-warn"><strong>' + t('Before inviting again:') + '</strong> ' + t('the candidate has already seen the questions and has had time to think about their answers. If the questions of this job stay the same, a new interview may give this candidate an advantage. Consider changing the questions in the job details first.') + '</div>'
          + reinviteBlock(row);
      }
      else if (row.state === 'expired') body = '<p>' + t('The invitation expired before the candidate started.') + '</p>' + reinviteBlock(row);
      // An interview that is still going on (being prepared, sent, in progress) while the card sits in another column: offer the way back.
      if (working) body = '<div class="ai-note is-working" role="status"><strong>' + esc(working[0]) + '</strong> ' + esc(working[1]) + '</div>' + body;
      const away = !working && row && ['pending', 'blocked', 'invited', 'in_progress'].includes(row.state) && stage.getStage && stage.getStage() !== 'ai_interview' && stage.canMove && stage.canMove();
      if (away) body += '<div class="ai-note is-warn ai-column-note" role="status"><span>' + t('This candidate is not in the AI Interview column of the Kanban.') + '</span><div class="ai-actions">' + button('move-stage', t('Move to AI Interview column')) + '</div></div>';
      host.innerHTML = head + '<div class="applicant-ai-body">' + (errorText ? '<div class="ai-note is-warn" role="alert">' + esc(errorText) + '</div>' : '') + (data.liveError ? '<div class="ai-note is-warn">' + esc(t(data.liveError)) + '</div>' : '') + body + '</div>';
      schedule(row, live);
    };
    // Keep it fresh while something is about to happen: the e-mail going out, the candidate answering, the evaluation being written.
    const schedule = (row, live) => {
      clearTimeout(timer);
      if (!row) return;
      const evaluating = row.state === 'completed' && !row.evaluationReady && live && live.evaluating === true && evalPolls < 60;
      const waitingForEvaluation = row.state === 'completed' && !row.evaluationReady && !evaluating && waits < 20;
      const delay = row.state === 'pending' ? 3000 : row.state === 'in_progress' ? 10000 : evaluating ? 4000 : waitingForEvaluation ? 8000 : 0;
      if (!delay) return;
      if (evaluating) evalPolls += 1;
      if (waitingForEvaluation) waits += 1;
      timer = setTimeout(() => { if (host.isConnected && !busy) void load(); }, delay);
    };
    const load = async (errorText = '') => {
      try { render(await B.getAiInterviewStatus(flowId, email), errorText); }
      catch (error) { clearTimeout(timer); host.innerHTML = '<header class="applicant-ai-head"><div><span class="eyebrow">' + t('AI Interview') + '</span><h3>' + t('Could not load') + '</h3></div><button type="button" class="btn btn-sm applicant-ai-close" data-ai-close>' + t('Close') + '</button></header><div class="applicant-ai-body"><p>' + esc(error.message || t('Please try again.')) + '</p><div class="ai-actions"><button type="button" class="btn btn-sm" data-ai-action="reload">' + t('Try again') + '</button></div></div>'; }
    };
    host.addEventListener('click', async event => {
      if (event.target.closest('[data-ai-close]')) { host.closest('.applicant-review-layout')?.classList.remove('is-previewing'); return; }
      const trigger = event.target.closest('[data-ai-action]');
      if (!trigger || busy) return;
      const action = trigger.dataset.aiAction;
      if (action === 'reload') { void load(); return; }
      // Asking "are you sure?" needs no round trip: draw it from what is already on the page.
      if (action === 'cancel') { confirming = 'cancel'; if (lastData) render(lastData); else void load(); return; }
      if (action === 'cancel-no') { confirming = ''; if (lastData) render(lastData); else void load(); return; }
      if (action === 'move-stage') {
        // Moving rebuilds the candidate view; asking for the AI Interview tab keeps the person where they were.
        busy = true; trigger.disabled = true; pendingOpenAiTab = true;
        try { await stage.moveTo(); } finally { pendingOpenAiTab = false; busy = false; }
        if (host.isConnected) void load();
        return;
      }
      if (action === 'reevaluate') {
        // The button is replaced by the "writing" notice at the very moment of the click, before anything goes over the network, so it
        // cannot be pressed twice. It comes back only if Witcher says the AI stopped without writing the evaluation.
        const interviewId = lastData && lastData.interview && lastData.interview.id;
        if (!interviewId) { void load(); return; }
        busy = true; reevaluating = 'sending'; evalPolls = 0; render(lastData);
        try {
          await B.aiInterviewAction('reevaluate', interviewId);
          reevaluating = 'running'; busy = false;
          await load();
        } catch (error) {
          reevaluating = ''; busy = false;
          await load(error.message || t('Something went wrong. Try again.'));
        }
        void refreshAiInterviewTags(true);
        return;
      }
      const names = { 'cancel-yes': 'cancel', resend: 'resend', retry: 'retry', reinvite: 'reinvite' };
      const interviewId = lastData && lastData.interview && lastData.interview.id;
      if (!names[action] || !interviewId) { void load(); return; }
      // The notice replaces the button before anything goes over the network (no extra lookup first): that lookup used to leave the
      // button on the screen for a few seconds, and people pressed it again. The server checks the state anyway.
      confirming = ''; busy = true; working = WORKING_TEXT[action]; render(lastData);
      try {
        const result = await B.aiInterviewAction(names[action], interviewId);
        if (action === 'resend') showToast(result.emailSent ? t('E-mail sent again with a new access code.') : t('The e-mail could not be sent right now. Try again in a moment.'));
        else if (action === 'cancel-yes') showToast(t('Invitation cancelled.'));
        else if (action === 'retry') showToast(t('Checking again. The interview goes out in a few seconds if nothing blocks it.'));
        else if (action === 'reinvite') watchAiInterviewTags(); // the card tag follows: "Setting up AI Interview", then "Invite sent"
        busy = false; working = null; // nothing is drawn again until the fresh state arrives below
        await load();
        void refreshAiInterviewTags(true);
      } catch (error) {
        busy = false; confirming = ''; working = null;
        await load(error.message || t('Something went wrong. Try again.'));
      }
    });
    void load();
  }
  // The questions the AI asks in the interview (1 to 5, three lines to start with). Empty lines are ignored; with none, the interview is not sent.
  // The language of the AI interview is the language of the job description (owner decision, 2026-11-04). It is detected while the employer
  // types and shown here; choosing another one is always possible, and a language chosen on purpose is never changed by later edits of
  // the description. Without a language the interview waits (see AI_BLOCK_TEXT.no_language). Returns a function that runs the detection again.
  function mountInterviewLanguageField(panel, flow, saveFlow) {
    const select = panel.querySelector('#role-interview-language'), help = panel.querySelector('#role-language-help');
    const description = panel.querySelector('#role-description');
    const L = window.PathwayLanguage;
    if (!select || !help || !L) return () => {};
    const text = () => (description ? description.value : flow.jobDescription || '');
    const paint = () => {
      const chosen = flow.interviewLanguage;
      select.innerHTML = '<option value=""' + (chosen ? '' : ' selected') + ' disabled>' + t('Choose the language…') + '</option>' + L.LANGUAGES.map(code => '<option value="' + code + '"' + (chosen === code ? ' selected' : '') + '>' + esc(L.NAMES[code]) + '</option>').join('');
      // The job's language is used by the public job page, the candidate's confirmation e-mail and the AI interview.
      let note;
      if (!chosen) note = t('We could not tell the language of the job description. Choose it manually. Until then the job page and the confirmation e-mail are in English, and AI interviews are not sent.');
      else if (flow.interviewLanguageManual) { const found = L.detect(text()); note = t('Chosen by you.') + (found.code && found.code !== chosen ? ' ' + t('The description looks like {language}.', { language: L.NAMES[found.code] }) : ''); }
      else if (flow.templateId && !L.detect(text()).code) note = t('It comes from the template you chose.');
      else note = t('Detected from the job description.');
      help.textContent = chosen ? note + ' ' + t('The job page, the confirmation e-mail and the AI interview use this language; the AI expects the answers in it.') : note;
      help.classList.toggle('is-warning', !chosen);
    };
    const detect = () => {
      if (!flow.interviewLanguageManual) {
        const found = L.detect(text());
        if (found.code && found.code !== flow.interviewLanguage) { flow.interviewLanguage = found.code; saveFlow({ internal: true }); }
      }
      paint();
    };
    select.addEventListener('change', () => { flow.interviewLanguage = select.value || null; flow.interviewLanguageManual = true; saveFlow({ internal: true }); paint(); });
    let timer = 0;
    if (description) description.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(detect, 400); });
    detect();
    return detect;
  }

  // Requirements of the job for the AI resume match (plano-avaliacao-curriculo.md). A DRAFT like the AI interview questions: the job gets the list
  // only with "Save requirements", and only when the weights add up to 100%. Weights are spread equally until the person types one; from then on
  // adding or removing a line never changes the weights typed (the total is shown, and saving waits until it is 100%). "Spread equally" goes back
  // to equal weights. The job description is one weighted line of its own ("Fit with the job description"), present while the job has a description.
  const RESUME_DESCRIPTION_MIN_WORDS = 15; // the same rule as the server (logic.ts MIN_DESCRIPTION_WORDS)
  const resumeDescriptionUsable = text => (String(text || '').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length >= RESUME_DESCRIPTION_MIN_WORDS;
  function spreadEqually(list) {
    const count = list.length;
    if (!count) return list;
    const base = Math.floor(100 / count), extra = 100 - base * count;
    return list.map((item, index) => ({ ...item, weight: base + (index < extra ? 1 : 0) }));
  }
  function mountResumeRequirementsField(host, flow, saveFlow, getDescription, options = {}) {
    if (!host) return null;
    const B = window.PathwayBackend;
    // [] on the server means "the description alone"; the same as one description line at 100%.
    // The job description line comes first, the requirements after it (the server does not care about the order).
    const descriptionFirst = list => [...list.filter(item => item.kind === 'description'), ...list.filter(item => item.kind !== 'description')];
    const normalize = list => (list && list.length === 1 && list[0].kind === 'description') ? [] : descriptionFirst(list || []);
    const fromStored = () => {
      const stored = Array.isArray(flow.resumeRequirements) ? flow.resumeRequirements : [];
      const rows = stored.map(item => item.kind === 'description' ? { kind: 'description', weight: String(item.weight) } : { kind: 'requirement', text: String(item.text || ''), weight: String(item.weight) });
      return rows.length ? descriptionFirst(rows) : [{ kind: 'description', weight: '100' }];
    };
    // The larger window (options.large) starts from the draft of the field in the panel and hands its own draft back when it closes.
    const copyRows = rows => rows.map(item => ({ ...item }));
    let list = options.initialDraft ? copyRows(options.initialDraft.list) : fromStored();
    let manual = options.initialDraft ? options.initialDraft.manual === true : flow.resumeWeightsManual === true;
    let pointsShown = false, points = null;
    const hasDescription = () => resumeDescriptionUsable(getDescription());
    const clean = () => B.cleanResumeRequirements(list.map(item => item.kind === 'description' ? { kind: 'description', weight: Number(item.weight) } : { kind: 'requirement', text: item.text, weight: Number(item.weight) }));
    const total = () => list.reduce((sum, item) => sum + (Number.isFinite(Number(item.weight)) && String(item.weight).trim() !== '' ? Number(item.weight) : 0), 0);
    const isDirty = () => {
      const now = clean();
      return now === null || JSON.stringify(normalize(now)) !== JSON.stringify(normalize(B.cleanResumeRequirements(flow.resumeRequirements || []) || [])) || manual !== (flow.resumeWeightsManual === true);
    };
    const reweigh = () => { if (!manual) list = spreadEqually(list).map(item => ({ ...item, weight: String(item.weight) })); };
    const syncActions = () => {
      const saveButton = host.querySelector('#resume-req-save'), revertButton = host.querySelector('#resume-req-revert'), status = host.querySelector('#resume-req-status'), totalBox = host.querySelector('#resume-req-total');
      if (!saveButton || !revertButton || !status) return;
      const changed = isDirty(), valid = clean() !== null, sum = total();
      saveButton.disabled = !changed || !valid; revertButton.disabled = !changed;
      if (totalBox) { totalBox.textContent = t('Total: {percent}%', { percent: sum }); totalBox.classList.toggle('is-wrong', list.length > 0 && sum !== 100); }
      status.textContent = !changed ? '' : valid ? t('Not saved yet') : (list.length && sum !== 100 ? t('The weights must add up to 100%.') : t('Fill in every requirement and weight.'));
      (host.closest('.field-group') || host).classList.toggle('has-unsaved', changed);
    };
    const paint = () => {
      const descriptionOn = list.some(item => item.kind === 'description');
      const requirementCount = list.filter(item => item.kind === 'requirement').length;
      const rows = list.map((item, index) => {
        const weight = '<span class="resume-req-weight"><input class="text-input resume-req-weight-input" data-index="' + index + '" type="number" inputmode="numeric" min="1" max="100" step="1" value="' + esc(item.weight) + '" aria-label="' + t('Weight in %') + '"><span aria-hidden="true">%</span></span>';
        // The job description line is always part of the list: its remove button stays locked (its weight can still change).
        const remove = item.kind === 'description'
          ? '<button type="button" class="icon-btn resume-req-remove is-locked" disabled title="' + t('The job description line cannot be removed.') + '" aria-label="' + t('The job description line cannot be removed.') + '"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>'
          : '<button type="button" class="icon-btn resume-req-remove" data-index="' + index + '" aria-label="' + t('Remove requirement {number}', { number: index + 1 }) + '"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
        if (item.kind === 'description') return '<div class="ai-question-row resume-req-row is-description"><span class="resume-req-description">' + t('Job description') + '</span>' + weight + remove + '</div>';
        return '<div class="ai-question-row resume-req-row"><input class="text-input resume-req-text" data-index="' + index + '" maxlength="80" value="' + esc(item.text) + '" placeholder="' + t('e.g. Advanced Figma') + '" aria-label="' + t('Requirement {number}', { number: index + 1 }) + '">' + weight + remove + '</div>';
      }).join('');
      host.innerHTML = '<p class="field-help">' + t('The AI uses the requirements and the job description to evaluate each resume. The weights add up to 100%.') + '</p>'
        + (list.length ? '<div class="ai-questions resume-req-list">' + rows + '</div>' + (descriptionOn && !hasDescription() ? '<p class="field-help is-warning">' + t('The job has no description yet: this line is left out.') + '</p>' : '') : '<p class="field-help is-warning">' + t('Without a description or requirements, resumes are not evaluated.') + '</p>')
        + '<div class="resume-req-tools">' + (requirementCount < 20 ? '<button type="button" class="add-option" id="resume-req-add">＋ ' + t('Add a requirement') + '</button>' : '') + (descriptionOn ? '' : '<button type="button" class="add-option" id="resume-req-add-description">＋ ' + t('Use the job description') + '</button>') + '</div>'
        + (list.length ? '<div class="resume-req-total-row"><span class="resume-req-total" id="resume-req-total" role="status"></span><button type="button" class="icon-btn resume-req-spread" id="resume-req-spread" title="' + t('Spread equally') + '" aria-label="' + t('Spread equally') + '"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11a8 8 0 0 1 14-4.5L20 9"/><path d="M20 4v5h-5"/><path d="M20 13a8 8 0 0 1-14 4.5L4 15"/><path d="M4 20v-5h5"/></svg></button></div>' : '')
        + (descriptionOn && flow.cloudId ? '<button type="button" class="company-link-btn resume-req-points-toggle" id="resume-req-points" aria-expanded="' + pointsShown + '">' + (pointsShown ? t('Hide what the AI looks for in the description') : t('See what the AI looks for in the description')) + '</button>' + (pointsShown ? '<div class="resume-req-points">' + (points === null ? '<small class="field-help">' + t('Loading…') + '</small>' : points.length ? '<ul>' + points.map(point => '<li>' + esc(point) + '</li>').join('') + '</ul><small class="field-help">' + t('Taken from the published description when the first resume is evaluated.') + '</small>' : '<small class="field-help">' + t('Nothing yet: these points are taken from the published description when the first resume is evaluated.') + '</small>') + '</div>' : '') : '')
        + '<div class="ai-questions-actions"><button type="button" class="btn btn-sm" id="resume-req-revert">' + t('Revert') + '</button><span class="ai-questions-status" id="resume-req-status" role="status"></span><button type="button" class="btn btn-sm btn-primary ai-questions-save" id="resume-req-save">' + t('Save requirements') + '</button></div>';
      host.querySelectorAll('.resume-req-text').forEach(input => input.addEventListener('input', event => { list[Number(event.target.dataset.index)].text = event.target.value; syncActions(); }));
      host.querySelectorAll('.resume-req-weight-input').forEach(input => input.addEventListener('input', event => { list[Number(event.target.dataset.index)].weight = event.target.value; manual = true; syncActions(); }));
      host.querySelectorAll('.resume-req-remove:not(.is-locked)').forEach(button => button.addEventListener('click', event => { list.splice(Number(event.currentTarget.dataset.index), 1); reweigh(); paint(); }));
      host.querySelector('#resume-req-add')?.addEventListener('click', () => {
        list.push({ kind: 'requirement', text: '', weight: '' }); reweigh(); paint();
        [...host.querySelectorAll('.resume-req-text')].pop()?.focus();
      });
      host.querySelector('#resume-req-add-description')?.addEventListener('click', () => { list.unshift({ kind: 'description', weight: '' }); reweigh(); paint(); });
      host.querySelector('#resume-req-spread')?.addEventListener('click', () => { manual = false; reweigh(); paint(); });
      host.querySelector('#resume-req-points')?.addEventListener('click', async () => {
        pointsShown = !pointsShown; paint();
        if (pointsShown && points === null) {
          try { const found = await B.getResumeMatchPoints(flow.cloudId); points = found ? found.points : []; }
          catch (_) { points = []; }
          if (host.isConnected) paint();
        }
      });
      host.querySelector('#resume-req-save')?.addEventListener('click', () => {
        const kept = clean();
        if (kept === null) { syncActions(); return; }
        flow.resumeRequirements = normalize(kept); flow.resumeWeightsManual = manual;
        saveFlow({ internal: true });
        list = fromStored(); paint();
        showToast(t('Requirements saved.'));
      });
      host.querySelector('#resume-req-revert')?.addEventListener('click', () => { list = fromStored(); manual = flow.resumeWeightsManual === true; paint(); });
      syncActions();
    };
    paint();
    return {
      refresh: () => { if (!host.isConnected) return; const focused = document.activeElement && host.contains(document.activeElement); if (!focused) paint(); },
      getDraft: () => ({ list: copyRows(list), manual }),
      setDraft: draft => { if (!draft) return; list = copyRows(draft.list); manual = draft.manual === true; if (host.isConnected) paint(); }
    };
  }

  function mountInterviewQuestionsField(host, getList, setList, options) {
    if (!host) return;
    let list = ((options && Array.isArray(options.initialDraft) ? options.initialDraft : getList()) || []).map(item => String(item ?? ''));
    // The same field also opens in a large window (options.large): one big, wrapping box per question, easier to read. The window starts from the draft
    // of the field in the panel and hands its own draft back when it closes (see openInterviewQuestionsEditor).
    const large = Boolean(options && options.large);
    const placeholderFor = index => index === 0 ? t('e.g. Tell us about a project you are proud of.') : t('Question {number}', { number: index + 1 });
    // The new-job form starts with three empty lines; the job editor shows only the saved questions (even none): no empty lines are added for the person.
    const minRows = options && options.saveButtons ? 0 : 3;
    while (list.length < minRows) list.push('');
    // With saveButtons (the job editor) the lines are a DRAFT: the job only gets them when the person clicks "Save questions" ("Revert" or leaving the
    // page drops the draft). So a half-typed question, or one an AI fills in, can never reach an interview by accident. Without it (the new-job form) every change is kept at once.
    const draftMode = Boolean(options && options.saveButtons);
    const clean = values => window.PathwayBackend.cleanInterviewQuestions(values);
    const isDirty = () => JSON.stringify(clean(list)) !== JSON.stringify(clean(getList() || []));
    const padded = values => { const copy = values.map(item => String(item ?? '')); while (copy.length < minRows) copy.push(''); return copy; };
    const syncActions = () => {
      if (!draftMode) return;
      const saveButton = host.querySelector('#ai-questions-save'), revertButton = host.querySelector('#ai-questions-revert'), status = host.querySelector('#ai-questions-status');
      if (!saveButton || !revertButton || !status) return;
      const changed = isDirty();
      saveButton.disabled = !changed; revertButton.disabled = !changed;
      status.textContent = changed ? t('Not saved yet') : '';
      (host.closest('.field-group') || host).classList.toggle('has-unsaved', changed); // the whole section (title included) is highlighted while the draft differs from what is saved
    };
    const paint = () => {
      const number = index => ({ number: index + 1 });
      host.innerHTML = '<p class="field-help ai-questions-help">' + t('These are the questions the AI asks the candidate in the AI Interview, with one follow-up for each.') + '</p><div class="ai-questions">' + list.map((text, index) => '<div class="ai-question-row' + (large ? ' is-large' : '') + '">' + (large ? '<span class="ai-question-number" aria-hidden="true">' + (index + 1) + '</span><textarea class="text-area ai-question-input" data-index="' + index + '" maxlength="300" rows="3" placeholder="' + placeholderFor(index) + '" aria-label="' + t('Interview question {number}', number(index)) + '">' + esc(text) + '</textarea>' : '<input class="text-input ai-question-input" data-index="' + index + '" maxlength="300" value="' + esc(text) + '" placeholder="' + placeholderFor(index) + '" aria-label="' + t('Interview question {number}', number(index)) + '">') + (options && options.generate ? '<button type="button" class="icon-btn ai-question-sparkles" data-index="' + index + '" aria-label="' + t('Write question {number} with AI', number(index)) + '" title="' + t('Write this question with AI') + '"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 6.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9 1.9-5.1z"/><path d="M19 3v4M17 5h4"/></svg></button>' : '') + (list.length > (options && options.saveButtons ? 0 : 1) ? '<button type="button" class="icon-btn ai-question-remove" data-index="' + index + '" aria-label="' + t('Remove question {number}', number(index)) + '"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' : '') + '</div>').join('') + '</div>' + (list.length < 5 ? '<button type="button" class="add-option" id="ai-question-add">＋ ' + t('Add a question') + '</button>' : '') + (draftMode ? '<div class="ai-questions-actions"><button type="button" class="btn btn-sm" id="ai-questions-revert">' + t('Revert') + '</button><span class="ai-questions-status" id="ai-questions-status" role="status"></span><button type="button" class="btn btn-sm btn-primary ai-questions-save" id="ai-questions-save">' + t('Save questions') + '</button></div>' : '');
      const grow = box => { if (large && box && box.style) { box.style.height = 'auto'; box.style.height = Math.max(84, box.scrollHeight + 2) + 'px'; } };
      host.querySelectorAll('.ai-question-input').forEach(input => { grow(input); input.addEventListener('input', event => { list[Number(event.target.dataset.index)] = event.target.value; grow(event.target); if (draftMode) syncActions(); else setList(list.slice()); }); });
      host.querySelectorAll('.ai-question-remove').forEach(button => button.addEventListener('click', event => { list.splice(Number(event.currentTarget.dataset.index), 1); if (!draftMode) setList(list.slice()); paint(); }));
      // The sparkles button writes THAT line with the AI, from the job description and the lines that are in the field right now (the draft, not what is saved).
      host.querySelectorAll('.ai-question-sparkles').forEach(button => button.addEventListener('click', async event => {
        const index = Number(event.currentTarget.dataset.index);
        if (!options || !options.generate || button.disabled) return;
        button.disabled = true; button.classList.add('is-working'); button.setAttribute('aria-busy', 'true');
        const others = list.filter((text, position) => position !== index && String(text).trim());
        try {
          const result = await options.generate(others);
          if (result && result.generated && index < list.length && host.isConnected) {
            list[index] = result.question; paint(); syncActions();
            showToast(t('Question written. Review it, then save.'));
          } else if (result && result.reason === 'long') showToast(t('We couldn’t write a question short enough. Try again.'), 5000);
          else if (result && result.reason === 'similar') showToast(t('We couldn’t come up with a different question. Try again, or edit the existing ones.'), 6000);
          else if (!result || !result.generated) showToast(t('We couldn’t generate a question from the job description. Add more detail about the role and try again.'), 6500);
        } catch (error) {
          const code = error && error.code;
          if (code === 'ai_credits_exhausted' || code === 'ai_credits_reserved' || code === 'ai_disabled') {
            if (code !== 'ai_disabled') await refreshAiExtra();
            const extraSentence = aiExtraSentence();
            showToast(code === 'ai_disabled' ? t('AI features are turned off for this workspace.') : (code === 'ai_credits_reserved' ? t('The AI credits left are reserved for interviews already created.') : t('You have used all your AI credits for this period.')) + (extraSentence ? ' ' + extraSentence : ''), 6000, 'error'); return;
          }
          showToast(code === 'premium_required' ? t('Writing questions with AI needs a paid plan.') : code === 'forbidden' ? t('You are not allowed to edit jobs in this workspace.') : code === 'signed_out' ? t('Your session expired. Sign in again.') : t('AI is unavailable right now. Try again in a moment.'), 5000);
        } finally {
          if (button.isConnected) { button.disabled = false; button.classList.remove('is-working'); button.removeAttribute('aria-busy'); }
        }
      }));
      host.querySelector('#ai-question-add')?.addEventListener('click', () => { list.push(''); paint(); host.querySelectorAll('.ai-question-input')[list.length - 1]?.focus(); });
      if (draftMode) {
        host.querySelector('#ai-questions-save')?.addEventListener('click', () => {
          const kept = clean(list);
          const left = list.filter(item => String(item).trim()).length - kept.length;
          setList(kept); list = padded(kept); paint();
          showToast(left > 0 ? t('Questions saved. Lines shorter than 3 characters were left out.') : t('Questions saved.'));
        });
        host.querySelector('#ai-questions-revert')?.addEventListener('click', () => { list = padded(clean(getList() || [])); paint(); });
        syncActions();
      }
    };
    paint();
    return { getDraft: () => list.slice(), setDraft: values => { list = padded((values || []).map(item => String(item ?? ''))); paint(); } };
  }
  let myProfile = null;
  let teamDirectory = [];
  function personName(person) {
    return [person?.firstName, person?.lastName].map(part => String(part || '').trim()).filter(Boolean).join(' ');
  }
  // The name shown for a teammate; when two people share the same name the e-mail is added so they can be told apart.
  function personLabel(person, list = people) {
    const name = personName(person);
    if (!name) return person.email;
    const clash = list.some(other => other !== person && other.userId !== person.userId && personName(other).toLowerCase() === name.toLowerCase());
    return clash ? name + ' (' + person.email + ')' : name;
  }
  let people = [];
  let peopleLoadedAt = 0;
  async function refreshPeople(force = false) {
    if (!workspace || (!force && Date.now() - peopleLoadedAt < 30000)) return;
    try { people = await window.PathwayBackend.listWorkspacePeople(workspace.id); peopleLoadedAt = Date.now(); }
    catch (error) { /* the field simply offers "All" when the team list cannot be loaded */ }
  }
  function currentResponsibleIds(ids) {
    const known = new Set(people.map(person => person.userId));
    return (ids || []).filter(id => known.has(id));
  }
  function mountResponsibleField(host, labelId, getIds, setIds) {
    host.classList.add('multi-select');
    host.innerHTML = '<button type="button" class="select-input multi-select-trigger" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="' + labelId + '"></button><div class="multi-select-menu" role="listbox" aria-multiselectable="true" hidden></div>';
    const trigger = host.querySelector('.multi-select-trigger'), menu = host.querySelector('.multi-select-menu');
    const summary = () => {
      const names = currentResponsibleIds(getIds()).map(id => people.find(person => person.userId === id)).filter(Boolean).map(person => personLabel(person));
      if (!names.length) return t('All');
      return names.length > 2 ? names[0] + ', ' + names[1] + ' +' + (names.length - 2) : names.join(', ');
    };
    const paintTrigger = () => { trigger.innerHTML = '<span class="multi-select-value">' + esc(summary()) + '</span><span class="multi-select-caret" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7.5 10 13l5.5-5.5"/></svg></span>'; };
    const paintMenu = () => {
      const ids = currentResponsibleIds(getIds());
      menu.innerHTML = '<label class="multi-select-option"><input type="checkbox" class="check" data-all-people ' + (ids.length ? '' : 'checked') + '><span>' + t('All') + '</span></label>'
        + people.map(person => '<label class="multi-select-option"><input type="checkbox" class="check" value="' + esc(person.userId) + '" ' + (ids.includes(person.userId) ? 'checked' : '') + '><span class="multi-select-person"><span class="multi-select-name">' + esc(personName(person) || person.email) + '</span>' + (personName(person) ? '<small class="multi-select-email">' + esc(person.email) + '</small>' : '') + '</span>' + (person.isOwner ? '<small>' + t('Owner') + '</small>' : '') + '</label>').join('');
    };
    const setOpen = open => { menu.hidden = !open; trigger.setAttribute('aria-expanded', String(open)); if (open) paintMenu(); };
    trigger.addEventListener('click', () => setOpen(menu.hidden));
    menu.addEventListener('change', event => {
      const input = event.target;
      let ids = currentResponsibleIds(getIds());
      if (input.hasAttribute('data-all-people')) ids = [];
      else ids = input.checked ? [...ids, input.value] : ids.filter(id => id !== input.value);
      setIds(ids); paintMenu(); paintTrigger();
    });
    const closeOnOutside = event => {
      if (!host.isConnected) { document.removeEventListener('pointerdown', closeOnOutside, true); return; }
      if (!host.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutside, true);
    host.addEventListener('keydown', event => { if (event.key === 'Escape' && !menu.hidden) { event.stopPropagation(); setOpen(false); trigger.focus(); } });
    paintTrigger();
    void refreshPeople().then(() => { if (host.isConnected) { paintTrigger(); if (!menu.hidden) paintMenu(); } });
  }
  function companyOptionsHtml(selectedId = '') {
    return `<option value="" ${selectedId ? '' : 'selected'}>${t('Use workspace name ({name})', { name: esc(workspace.name) })}</option>${companies.map(company => `<option value="${esc(company.id)}" ${company.id === selectedId ? 'selected' : ''}>${esc(company.name)}</option>`).join('')}`;
  }
  function nodeSummary(flow) { return tn('{count} step', '{count} steps', flow.nodes.length) + ' · ' + tn('{count} connection', '{count} connections', flow.edges.length); }
  const flowIsDamaged = flow => !C.flowIsUsable(flow);
  function ago(value) {
    if (!value) return t('Just created');
    const mins = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
    if (mins < 1) return t('Edited just now');
    if (mins < 60) return t('Edited {count}m ago', { count: mins });
    const hours = Math.floor(mins / 60); if (hours < 24) return t('Edited {count}h ago', { count: hours });
    return t('Edited {count}d ago', { count: Math.floor(hours / 24) });
  }
  function setModal(html) {
    const applicantReview = html.includes('applicant-review-layout');
    const wideModal = html.includes('id="job-description-modal"') || html.includes('id="ai-questions-modal"') || html.includes('id="resume-req-modal"') || html.includes('id="ai-usage-modal"') || html.includes('id="culture-answer-box"');
    modalRoot.innerHTML = `<div class="modal-backdrop${applicantReview ? ' applicant-review-backdrop' : ''}" role="presentation"><section class="modal${applicantReview ? ' applicant-review-shell' : ''}${wideModal ? ' modal-wide' : ''}" role="dialog" aria-modal="true">${html}</section></div>`;
    modalRoot.querySelector('.modal-backdrop').addEventListener('click', event => { if (event.target === event.currentTarget) closeModal(); });
    modalRoot.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', closeModal));
  }
  // A window can ask to be told when it closes (the interview questions window hands its unsaved draft back to the panel).
  let modalCloseHook = null;
  // A window that opens ON TOP of what is already there (the interview windows opened from the candidate's panel): the panel stays where it is,
  // behind it. It has its own close hook; closing it never touches the window underneath.
  let layerCloseHook = null;
  function setLayer(html) {
    modalRoot.querySelector('#modal-layer')?.remove();
    const layer = document.createElement('div');
    layer.id = 'modal-layer';
    layer.innerHTML = `<div class="modal-backdrop" role="presentation"><section class="modal" role="dialog" aria-modal="true">${html}</section></div>`;
    modalRoot.appendChild(layer);
    layer.querySelector('.modal-backdrop').addEventListener('click', event => { if (event.target === event.currentTarget) closeLayer(); });
    layer.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', closeLayer));
  }
  function closeLayer() { const hook = layerCloseHook; layerCloseHook = null; modalRoot.querySelector('#modal-layer')?.remove(); if (hook) hook(); }
  function closeModal() { const hook = modalCloseHook; modalCloseHook = null; modalRoot.innerHTML = ''; root.querySelector('.app-shell')?.classList.remove('is-creating-flow'); if (hook) hook(); if (root.querySelector('.applicants-page') && (resumeMatchesChanged() || referralsDirty)) renderApplicantBoard(); }

  // ---- Workspaces: a person can own up to 5 and belong to others. The header shows a selector; Settings lists them all. ----
  const MAX_OWNED_WORKSPACES = 5;
  const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
  // Only on screen, worked out from the person's own list: equal names (ignoring capitals and spaces at the ends) get I, II, III by creation date.
  function workspaceLabels(list = myWorkspaces) {
    const groups = new Map();
    [...list].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.id).localeCompare(String(b.id))).forEach(item => {
      const key = String(item.name || '').trim().toLowerCase();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    });
    const labels = new Map();
    groups.forEach(items => items.forEach((item, index) => {
      labels.set(item.id, items.length > 1 ? `${item.name} ${ROMAN_NUMERALS[index] || index + 1}` : item.name);
    }));
    return labels;
  }
  const workspaceLabel = item => (item && workspaceLabels().get(item.id)) || (item ? item.name : '');
  const workspaceMark = name => initials(String(name || '').trim()) || '?';
  const OWNED_COUNT = () => myWorkspaces.filter(item => item.isOwner).length;
  const CHEVRON = '<svg class="ws-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const CHECK_MARK = '<svg class="ws-check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';

  // The workspace selector in the header (custom, not a native select).
  function workspaceSwitcherHtml() {
    if (!workspace) {
      return `<div class="ws-switch"><button type="button" class="ws-switch-btn" disabled aria-disabled="true"><span class="ws-switch-mark" aria-hidden="true">–</span><span class="ws-switch-name">${t('No workspace')}</span></button></div>`;
    }
    const labels = workspaceLabels();
    const options = myWorkspaces.map(item => {
      const current = item.id === workspace.id;
      return `<button type="button" class="ws-option${current ? ' is-current' : ''}" role="menuitemradio" aria-checked="${current}" data-ws-id="${esc(item.id)}"><span class="ws-switch-mark" aria-hidden="true">${esc(workspaceMark(item.name))}</span><span class="ws-option-name">${esc(labels.get(item.id) || item.name)}</span><span class="ws-badge">${item.isOwner ? t('Owner') : t('Member')}</span>${item.deletionAt ? `<span class="ws-badge ws-badge-deleting">${t('Scheduled for deletion')}</span>` : item.premiumActive ? `<span class="ws-badge ws-badge-premium">${esc(planName(item.plan))}</span>` : ''}${current ? CHECK_MARK : ''}</button>`;
    }).join('');
    const label = labels.get(workspace.id) || workspace.name;
    return `<div class="ws-switch" id="ws-switch"><button type="button" class="ws-switch-btn" id="ws-switch-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="ws-switch-panel" title="${esc(label)}"><span class="ws-switch-mark" aria-hidden="true">${esc(workspaceMark(workspace.name))}</span><span class="ws-switch-name">${esc(label)}</span>${CHEVRON}</button><div class="ws-switch-panel" id="ws-switch-panel" role="menu" aria-label="${t('Your workspaces')}" hidden><div class="ws-switch-caption">${t('Your workspaces')}</div>${options}<div class="ws-switch-sep" role="separator"></div><button type="button" class="ws-new" id="ws-new" role="menuitem"><span class="ws-new-plus" aria-hidden="true">+</span>${t('New workspace')}</button></div></div>`;
  }

  // The user's name in the header opens a small menu: Settings and Sign out.
  function headerUserHtml() {
    const name = personName(myProfile);
    return `<div class="user-menu" id="user-menu"><button type="button" class="user-menu-btn" id="user-menu-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="user-menu-panel" title="${esc(user.email || '')}"><span class="user-menu-avatar" aria-hidden="true">${esc(workspaceMark(name || user.email || '?'))}</span><span class="auth-user">${esc(name || user.email || '—')}</span>${CHEVRON}</button><div class="user-menu-panel" id="user-menu-panel" role="menu" hidden><div class="user-menu-email">${esc(user.email || '')}</div><button type="button" class="user-menu-item" role="menuitem" data-user-menu="settings">${t('Settings')}</button><button type="button" class="user-menu-item" role="menuitem" data-user-menu="signout">${t('Sign out')}</button></div></div>`;
  }

  function closeHeaderMenus(except = null) {
    root.querySelectorAll('.ws-switch-panel, .user-menu-panel').forEach(panel => {
      if (panel === except || panel.hidden) return;
      panel.hidden = true;
      panel.parentElement?.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', 'false');
    });
  }
  function toggleHeaderMenu(panel, focusFirst = false) {
    if (!panel) return;
    const button = panel.parentElement.querySelector('[aria-haspopup]');
    const open = panel.hidden;
    closeHeaderMenus(open ? panel : null);
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open && focusFirst) (panel.querySelector('.is-current') || panel.querySelector('[role^="menuitem"]'))?.focus();
  }
  let headerMenusBound = false;
  // One set of listeners for every header (they are rebuilt on each page), so a page never has to bind them itself.
  function bindHeaderMenus() {
    if (headerMenusBound) return;
    headerMenusBound = true;
    root.addEventListener('click', event => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const switchButton = target.closest('#ws-switch-btn');
      if (switchButton) { toggleHeaderMenu(root.querySelector('#ws-switch-panel')); return; }
      const userButton = target.closest('#user-menu-btn');
      if (userButton) { toggleHeaderMenu(root.querySelector('#user-menu-panel')); return; }
      const option = target.closest('[data-ws-id]');
      if (option && option.closest('#ws-switch-panel')) { closeHeaderMenus(); void switchWorkspace(option.dataset.wsId); return; }
      if (target.closest('#ws-new, [data-new-workspace]')) { closeHeaderMenus(); showNewWorkspace(); return; }
      const userItem = target.closest('[data-user-menu]');
      if (userItem) {
        closeHeaderMenus();
        if (userItem.dataset.userMenu === 'settings') renderSettings(); else void doSignOut();
        return;
      }
      const rename = target.closest('[data-ws-rename]');
      if (rename) { const item = myWorkspaces.find(row => row.id === rename.dataset.wsRename); if (item) showRenameWorkspace(item); return; }
      const leave = target.closest('[data-ws-leave]');
      if (leave) { const item = myWorkspaces.find(row => row.id === leave.dataset.wsLeave); if (item) showLeaveTeamConfirmation(item); return; }
      const restore = target.closest('[data-ws-restore]');
      if (restore) { const item = deletedWorkspaces.find(row => row.id === restore.dataset.wsRestore); if (item) void restoreDeletedWorkspace(item, restore); return; }
      const remove = target.closest('[data-ws-delete]');
      if (remove) { const item = myWorkspaces.find(row => row.id === remove.dataset.wsDelete); if (item) showDeleteWorkspaceConfirmation(item); return; }
    });
    document.addEventListener('pointerdown', event => {
      if (event.target instanceof Element && event.target.closest('.ws-switch, .user-menu')) return;
      closeHeaderMenus();
    }, true);
    // Tabbing out of an open menu closes it (a click elsewhere is handled by the pointerdown listener above).
    root.addEventListener('focusout', event => {
      const host = event.target instanceof Element ? event.target.closest('.ws-switch, .user-menu') : null;
      if (host && event.relatedTarget instanceof Element && !host.contains(event.relatedTarget)) closeHeaderMenus();
    });
    root.addEventListener('keydown', event => {
      const panel = event.target instanceof Element ? event.target.closest('.ws-switch-panel, .user-menu-panel') : null;
      const host = event.target instanceof Element ? event.target.closest('.ws-switch, .user-menu') : null;
      if (!host) return;
      const button = host.querySelector('[aria-haspopup]');
      const menu = host.querySelector('.ws-switch-panel, .user-menu-panel');
      if (event.key === 'Escape' && !menu.hidden) { event.preventDefault(); closeHeaderMenus(); button.focus(); return; }
      if (event.target === button && (event.key === 'ArrowDown' || event.key === 'ArrowUp') && menu.hidden) { event.preventDefault(); toggleHeaderMenu(menu, true); return; }
      if (!panel || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const items = [...panel.querySelectorAll('[role^="menuitem"]')];
      const at = items.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    });
  }

  // Wait for an unsaved edit and for a publish in progress, so nothing is lost when the page reloads into another workspace.
  async function flushPendingWork() {
    clearTimeout(cloudSaveTimer);
    const run = pendingCloudSave; pendingCloudSave = null;
    if (run) await run();
    for (let waited = 0; publishingCount > 0 && waited < 60; waited += 1) await new Promise(resolve => setTimeout(resolve, 250));
  }
  // Switching is "save the choice, then reload": nothing from the previous workspace can stay in memory. It always lands on the Dashboard.
  async function openWorkspaceDashboard(workspaceId) {
    await flushPendingWork();
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#dashboard`);
    window.location.reload();
  }
  async function switchWorkspace(workspaceId) {
    if (!workspace || workspaceId === workspace.id) return;
    try {
      await flushPendingWork();
      await window.PathwayBackend.selectWorkspace(workspaceId);
      await openWorkspaceDashboard(workspaceId);
    } catch (error) {
      showToast(error.message || t('Could not switch workspace. Please try again.'));
      try { setWorkspaceList(await window.PathwayBackend.listMyWorkspaces()); refreshHeaderSwitcher(); } catch (_) { /* the next page load refreshes the list */ }
    }
  }
  function refreshHeaderSwitcher() {
    const host = root.querySelector('.ws-switch');
    if (host) host.outerHTML = workspaceSwitcherHtml();
  }

  function showNewWorkspace() {
    const atLimit = OWNED_COUNT() >= MAX_OWNED_WORKSPACES;
    // At the limit there is nothing to fill in: only the explanation (in red) and a Close button.
    setModal(atLimit
      ? `<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('New workspace')}</div><h2>${t('Workspace limit reached')}</h2></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><p class="workspace-limit-note" role="alert">${t('You can own up to {max} workspaces. Delete one you no longer need to create another.', { max: MAX_OWNED_WORKSPACES })}</p><div class="modal-actions"><button class="btn" type="button" data-close>${t('Close')}</button></div>`
      : `<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('New workspace')}</div><h2>${t('Create a workspace')}</h2><p>${t('Each workspace has its own jobs, candidates, team and plan. You can switch between them at any time.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><form id="new-workspace-form" novalidate><div class="field-group"><label for="new-workspace-name">${t('Workspace name')}</label><input class="text-input" id="new-workspace-name" name="name" maxlength="120" autocomplete="organization" placeholder="${t('e.g. Northstar Studio')}" required></div><p class="settings-delete-error" id="new-workspace-error" role="alert" hidden></p><div class="modal-actions"><button class="btn" type="button" data-close>${t('Cancel')}</button><button class="btn btn-primary" id="create-workspace" type="submit">${t('Create workspace')}</button></div></form>`);
    if (atLimit) return;
    const form = modalRoot.querySelector('#new-workspace-form');
    const input = form.querySelector('#new-workspace-name');
    const errorBox = form.querySelector('#new-workspace-error');
    const button = form.querySelector('#create-workspace');
    input.focus();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name || button.disabled) { errorBox.textContent = t('Enter a name for your workspace.'); errorBox.hidden = false; return; }
      button.disabled = true; input.disabled = true; button.textContent = t('Creating…'); errorBox.hidden = true;
      try {
        await window.PathwayBackend.createWorkspace(name);
        closeModal();
        await openWorkspaceDashboard();
      } catch (error) {
        errorBox.textContent = error.message || t('The workspace could not be created. Please try again.');
        errorBox.hidden = false; button.disabled = false; input.disabled = false; button.textContent = t('Create workspace');
      }
    });
  }

  function showRenameWorkspace(item) {
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Rename workspace')}</div><h2>${t('Rename {name}', { name: esc(workspaceLabel(item)) })}</h2><p>${t('Only you, as the owner, can rename it. The new name appears for everyone on the team.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><form id="rename-workspace-form" novalidate><div class="field-group"><label for="rename-workspace-name">${t('Workspace name')}</label><input class="text-input" id="rename-workspace-name" maxlength="120" autocomplete="organization" required value="${esc(item.name)}"></div><p class="settings-delete-error" id="rename-workspace-error" role="alert" hidden></p><div class="modal-actions"><button class="btn" type="button" data-close>${t('Cancel')}</button><button class="btn btn-primary" id="save-workspace-name" type="submit">${t('Save name')}</button></div></form>`);
    const input = modalRoot.querySelector('#rename-workspace-name');
    const errorBox = modalRoot.querySelector('#rename-workspace-error');
    const button = modalRoot.querySelector('#save-workspace-name');
    input.focus(); input.select();
    modalRoot.querySelector('#rename-workspace-form').addEventListener('submit', async event => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name) { errorBox.textContent = t('Enter a name for your workspace.'); errorBox.hidden = false; return; }
      button.disabled = true; button.textContent = t('Saving…'); errorBox.hidden = true;
      try {
        const saved = await window.PathwayBackend.renameWorkspace(item.id, name);
        const newName = saved?.name || name;
        myWorkspaces = myWorkspaces.map(row => row.id === item.id ? { ...row, name: newName } : row);
        if (workspace && workspace.id === item.id) workspace = { ...workspace, name: newName };
        closeModal(); refreshHeaderSwitcher();
        if (root.querySelector('.settings-page')) renderSettings();
        else if (root.querySelector('.my-team-page')) void renderMyTeam();
        showToast(t('Workspace renamed.'));
      } catch (error) {
        errorBox.textContent = error.message || t('The workspace could not be renamed.');
        errorBox.hidden = false; button.disabled = false; button.textContent = t('Save name');
      }
    });
  }

  // Shown when the person belongs to no workspace (they left or deleted every one): only Settings is available.
  // After "Continue with Google" or "Continue with Microsoft" (plano-login-google.md, plano-login-microsoft.md): (1) the provider was just
  // connected to an account that already existed: say so once (auth.js leaves the provider's name); (2) an account created with Google
  // or Microsoft has no workspace (the provider gives no company name, decision D3):
  // the first time, the "Create a workspace" window opens by itself. An invited person already has the invited workspace.
  function afterGoogleSignIn() {
    try {
      // The message of a workspace restored from Settings when no workspace was open (the page reloaded into it).
      const restoreNotice = sessionStorage.getItem('nellio-restore-notice');
      if (restoreNotice) {
        sessionStorage.removeItem('nellio-restore-notice');
        const parsed = JSON.parse(restoreNotice);
        if (parsed && typeof parsed.text === 'string' && parsed.text) showToast(parsed.text, Math.min(Number(parsed.ms) || 3000, 9000));
      }
      const linkedProvider = sessionStorage.getItem('nellio-google-linked');
      if (linkedProvider) {
        sessionStorage.removeItem('nellio-google-linked');
        showToast(t('This email already had a Nellio account. We connected {provider} to it: now you can sign in either way.', { provider: linkedProvider === 'Microsoft' ? 'Microsoft' : 'Google' }), 7000);
      }
      const providers = Array.isArray(user?.app_metadata?.providers) ? user.app_metadata.providers : [];
      const askedKey = 'nellio-workspace-asked-' + (user?.id || '');
      if (!workspace && !myWorkspaces.length && ['google', 'azure'].includes(user?.app_metadata?.provider) && !providers.includes('email') && !localStorage.getItem(askedKey)) {
        localStorage.setItem(askedKey, '1');
        showNewWorkspace();
      }
    } catch (_) { /* storage blocked: the empty screen still has the button */ }
  }

  function renderNoWorkspace() {
    currentId = null; selectedId = null;
    setRoute('dashboard');
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('')}<main class="my-team-page"><section class="team-empty-state no-workspace-state"><h1>${t('You are not in a workspace')}</h1><p>${t('Create a workspace for your company, or open an invitation link from a team to join theirs. Your account stays yours either way.')}</p><button class="btn btn-primary" id="empty-create-workspace" type="button" data-new-workspace>${t('Create a workspace')}</button></section></main></div></div>`;
    bindSidebar();
    root.querySelector('#brand-home')?.addEventListener('click', event => { event.preventDefault(); renderNoWorkspace(); });
  }

  // A workspace the person is a MEMBER of, scheduled for deletion by its owner (plano-exclusao-agendada.md): nobody works in it until it is
  // restored or deleted. The person can leave it now, or switch to another workspace from the header.
  function renderFrozenWorkspace() {
    currentId = null; selectedId = null;
    setRoute('dashboard');
    const date = window.PathwayI18n.formatDate(frozenAt, { year: 'numeric', month: 'long', day: 'numeric' });
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('')}<main class="my-team-page"><section class="team-empty-state no-workspace-state"><h1>${t('This workspace is scheduled for deletion')}</h1><p>${t('The owner of {workspace} asked to delete it. It will be permanently deleted on {date}. Until then nobody can work in it; if the owner restores it before that date, your access comes back as it was.', { workspace: '<strong>' + esc(workspaceLabel(workspace)) + '</strong>', date: esc(date) })}</p><button class="btn btn-danger" id="frozen-leave" type="button">${t('Leave workspace')}</button></section></main></div></div>`;
    bindSidebar();
    root.querySelector('#brand-home')?.addEventListener('click', event => { event.preventDefault(); renderFrozenWorkspace(); });
    root.querySelector('#frozen-leave')?.addEventListener('click', () => { const item = myWorkspaces.find(row => row.id === workspace.id) || workspace; showLeaveTeamConfirmation(item); });
  }

  // Light / dark button at the bottom of the side menu; theme.js draws it and handles the click (it keeps the choice in this browser).
  function themeToggleHtml() {
    return window.NellioTheme ? window.NellioTheme.buttonHtml(t('Switch to light mode'), t('Switch to dark mode')) : '';
  }

  function renderSidebar(active) {
    if (!workspace || frozenAt) return `<aside class="app-sidebar" aria-label="${t('Account navigation')}"><div class="sidebar-caption">${t('Account')}</div><button class="sidebar-link ${active === 'settings' ? 'active' : ''}" data-route="settings"><span class="sidebar-icon" aria-hidden="true">${ICONS.settings}</span>${t('Settings')}</button>${themeToggleHtml()}</aside>`;
    return `<aside class="app-sidebar" aria-label="${t('Workspace navigation')}"><div class="sidebar-caption">${t('Workspace')}</div><button class="sidebar-link ${active === 'dashboard' ? 'active' : ''}" data-route="dashboard"><span class="sidebar-icon" aria-hidden="true">${ICONS.dashboard}</span>${t('Dashboard')}</button><button class="sidebar-link ${active === 'applicants' ? 'active' : ''}" data-route="applicants"><span class="sidebar-icon" aria-hidden="true">${ICONS.applicants}</span>${t('Applicants')}</button>${hasPermission('applicants') ? `<button class="sidebar-link ${active === 'interviews' ? 'active' : ''}" data-route="interviews"><span class="sidebar-icon" aria-hidden="true">${ICONS.interviews}</span>${t('Interviews')}</button>` : ''}${canUseWorkflows() ? `<button class="sidebar-link ${active === 'workflows' ? 'active' : ''}" data-route="workflows"><span class="sidebar-icon" aria-hidden="true">${ICONS.workflows}</span>${t('Workflows')}</button>` : ''}${hasPermission('view_reports') ? `<button class="sidebar-link ${active === 'reports' ? 'active' : ''}" data-route="reports"><span class="sidebar-icon" aria-hidden="true">${ICONS.reports}</span>${t('Reports')}</button>` : ''}${hasPermission('diversity') ? `<button class="sidebar-link ${active === 'diversity' ? 'active' : ''}" data-route="diversity"><span class="sidebar-icon" aria-hidden="true">${ICONS.diversity}</span>${t('Diversity')}</button>` : ''}${isOwner || teamMember ? `<button class="sidebar-link ${active === 'my-team' ? 'active' : ''}" data-route="my-team"><span class="sidebar-icon" aria-hidden="true">${ICONS.workspace}</span>${t('Workspace')}</button>` : ''}${hasPermission('manage_companies') ? `<button class="sidebar-link ${active === 'my-companies' ? 'active' : ''}" data-route="my-companies"><span class="sidebar-icon" aria-hidden="true">${ICONS.companies}</span>${t('Companies')}</button>` : ''}${isOwner ? `<button class="sidebar-link ${active === 'my-plan' ? 'active' : ''}" data-route="my-plan"><span class="sidebar-icon" aria-hidden="true">${ICONS.plan}</span>${t('My Plan')}</button>` : ''}${themeToggleHtml()}</aside>`;
  }

  function bindSidebar() {
    root.querySelector('[data-route="dashboard"]')?.addEventListener('click', () => renderDashboard());
    root.querySelector('[data-route="my-companies"]')?.addEventListener('click', renderMyCompanies);
    root.querySelector('[data-route="applicants"]')?.addEventListener('click', () => { void renderApplicants(); });
    root.querySelector('[data-route="interviews"]')?.addEventListener('click', () => { void renderInterviews(); });
    root.querySelector('[data-route="workflows"]')?.addEventListener('click', () => { void renderWorkflows(); });
    root.querySelector('[data-route="reports"]')?.addEventListener('click', () => { void renderReports(); });
    root.querySelector('[data-route="diversity"]')?.addEventListener('click', () => { void renderDiversity(); });
    root.querySelector('[data-route="my-plan"]')?.addEventListener('click', renderMyPlan);
    root.querySelector('[data-route="my-team"]')?.addEventListener('click', () => { void renderMyTeam(); });
    root.querySelector('[data-route="settings"]')?.addEventListener('click', renderSettings);
  }

  // ---- The culture of each company (plano-fit-cultural.md, section 4.1): one person describes it, in the app or through an e-mailed link
  // (no account needed). A newer answer replaces the older one; tests already sent keep the culture they were sent with.
  let cultureProfiles = new Map();
  let cultureRaters = new Map();
  // ---- Automatic rejection e-mail of each company (owner decisions 2026-12-17): off by default; sent 24 hours after a candidate of one of
  // its jobs enters Failed. Until the text is edited, each candidate gets the default text in the job's language; an edited text goes to
  // every job (one text). The default text is also the translation key, kept equal to supabase/functions/rejection-email/email.ts by a test.
  let rejectionSettings = new Map();
  const REJECTION_DEFAULT_BODY = `Hi {name},

Thank you for your interest in the {job} position at {company} and for the time you put into your application.

At this time, we have decided not to move forward with your application to the next steps of this process.

You are very welcome to apply for other {company} jobs in the future. We hope to hear from you again.

We wish you all the best in your search.

The {company} team`;
  async function loadCompanyRejectionSettings() {
    if (!workspace) return;
    const rows = await window.PathwayBackend.listCompanyRejectionSettings(workspace.id).catch(() => null);
    if (rows) rejectionSettings = new Map(rows.map(item => [item.companyId, item]));
  }
  function companyRejectionLine(company) {
    const setting = rejectionSettings.get(company.id);
    return setting && setting.enabled
      ? '<span class="company-culture-dot is-done"></span>' + esc(t('Rejection e-mail: on'))
      : '<span class="company-culture-dot"></span>' + esc(t('Rejection e-mail: off'));
  }
  function paintCompanyRejectionLines() {
    root.querySelectorAll('[data-company-rejection-line]').forEach(node => {
      const company = companies.find(item => item.id === node.dataset.companyRejectionLine);
      if (company) node.innerHTML = companyRejectionLine(company);
    });
  }
  function showCompanyRejection(company) {
    const setting = rejectionSettings.get(company.id) || { enabled: false, customBody: null };
    const defaultText = t(REJECTION_DEFAULT_BODY);
    let usesDefault = !setting.customBody;
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${esc(company.name)}</div><h2>${t('Rejection e-mail')}</h2><p>${t('Sent automatically to candidates of this company\'s jobs 24 hours after they enter Failed.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div>`
      + `<form id="rejection-form" class="company-form" novalidate><div class="company-culture-error auth-error" id="rejection-error" role="alert"></div>`
      + `<div class="field-group"><label class="iv-switch"><input type="checkbox" id="rejection-enabled" role="switch"${setting.enabled ? ' checked' : ''}><span class="iv-switch-track" aria-hidden="true"></span><span class="iv-switch-text">${t('Send the rejection e-mail')}</span></label></div>`
      + `<div class="field-group"><label for="rejection-body">${t('E-mail text')}</label><textarea class="text-area rejection-body" id="rejection-body" maxlength="5000">${esc(setting.customBody || defaultText)}</textarea>`
      + `<p class="field-help">${t('You can use {name}, {job} and {company}: they are replaced by the candidate\'s first name, the job title and the company name.')}</p>`
      + `<p class="field-help" id="rejection-default-note"${usesDefault ? '' : ' hidden'}>${t('While you do not change this text, each candidate gets it in the language of the job.')}</p>`
      + `<button type="button" class="applicant-export-link" id="rejection-reset"${usesDefault ? ' hidden' : ''}>${t('Use the default text again')}</button></div>`
      + `<div class="ai-note">${t('It goes out 24 hours after the candidate enters Failed, from an address that does not accept replies. Candidates who are already in Failed when you turn it on do not get it. Moving a candidate out of Failed or deleting them before that cancels it, and the team can cancel it in the candidate details.')}</div>`
      + `<div class="modal-actions"><button class="btn" type="button" data-close>${t('Cancel')}</button><button class="btn btn-primary" type="submit" id="rejection-save">${t('Save')}</button></div></form>`);
    const form = modalRoot.querySelector('#rejection-form');
    const textBox = form.querySelector('#rejection-body'), resetButton = form.querySelector('#rejection-reset'), note = form.querySelector('#rejection-default-note');
    resetButton.addEventListener('click', () => { textBox.value = defaultText; usesDefault = true; resetButton.hidden = true; note.hidden = false; });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('#rejection-save'), errorBox = form.querySelector('#rejection-error');
      button.disabled = true; errorBox.classList.remove('show');
      const text = textBox.value.trim();
      // The untouched default text is not saved: each job keeps getting it in its own language.
      const keepsDefault = !text || text === defaultText.trim();
      try {
        const saved = await window.PathwayBackend.setCompanyRejectionEmail(company.id, form.querySelector('#rejection-enabled').checked, keepsDefault ? null : text, keepsDefault);
        rejectionSettings.set(company.id, saved);
        paintCompanyRejectionLines(); closeModal();
        showToast(saved.enabled ? t('Rejection e-mail turned on for {company}.', { company: company.name }) : t('Rejection e-mail saved. It is off for {company}.', { company: company.name }));
      } catch (error) { button.disabled = false; errorBox.textContent = error.message || t('Please try again.'); errorBox.classList.add('show'); }
    });
  }
  async function loadCompanyCultures() {
    if (!workspace) return;
    const [profiles, raters] = await Promise.all([
      window.PathwayBackend.listCultureProfiles(workspace.id).catch(() => null),
      window.PathwayBackend.listCultureRaters(workspace.id).catch(() => null)
    ]);
    if (profiles) cultureProfiles = new Map(profiles.map(item => [item.companyId, item]));
    if (raters) cultureRaters = new Map(raters.map(item => [item.companyId, item]));
  }
  function companyCultureLine(company) {
    const profile = cultureProfiles.get(company.id), rater = cultureRaters.get(company.id);
    const date = value => window.PathwayI18n.formatDate(value, { dateStyle: 'medium' });
    if (rater) return '<span class="company-culture-dot is-wait"></span>' + esc(t('Culture: waiting for {name}', { name: rater.name }));
    if (profile) return '<span class="company-culture-dot is-done"></span>' + esc(t('Culture described on {date}', { date: date(profile.answeredAt) }));
    return '<span class="company-culture-dot"></span>' + esc(t('Culture not described yet'));
  }
  function paintCompanyCultureLines() {
    root.querySelectorAll('[data-company-culture]').forEach(node => {
      const company = companies.find(item => item.id === node.dataset.companyCulture);
      if (company) node.innerHTML = companyCultureLine(company);
    });
  }
  function companyCultureSummaryHtml(profile) {
    const C = window.NellioCulture;
    const scores = profile.scores || {};
    const top = C.STATEMENTS.filter(item => scores[item.id] === 3).map(item => item.id);
    const least = C.STATEMENTS.filter(item => scores[item.id] === -3).map(item => item.id);
    const width = value => Math.max(4, Math.round(((Number(value) || 0) + 3) / 6 * 100));
    const who = [profile.answeredByName, profile.answeredByRole].filter(Boolean).join(' · ');
    return '<p class="muted">' + esc(t('Described on {date}', { date: window.PathwayI18n.formatDate(profile.answeredAt, { dateStyle: 'medium', timeStyle: 'short' }) })) + (who ? ' · ' + esc(t('By {name}', { name: who })) : '') + '</p>'
      + '<ul class="culture-dims is-single">' + C.DIMENSIONS.map(item => '<li><span class="culture-dim-name">' + esc(t(item.label)) + '</span><span class="culture-bar is-company"><span style="width:' + width((profile.dimensions || {})[item.key]) + '%"></span></span></li>').join('') + '</ul>'
      + (top.length ? '<h4 class="match-section-title">' + t('Describes it best') + '</h4><ul class="culture-list">' + top.map(id => '<li>' + esc(cultureText(id)) + '</li>').join('') + '</ul>' : '')
      + (least.length ? '<h4 class="match-section-title">' + t('Describes it least') + '</h4><ul class="culture-list">' + least.map(id => '<li>' + esc(cultureText(id)) + '</li>').join('') + '</ul>' : '');
  }
  function showCompanyCulture(company, notice = '') {
    const profile = cultureProfiles.get(company.id), rater = cultureRaters.get(company.id);
    const paid = !workspaceIsFree();
    const date = value => window.PathwayI18n.formatDate(value, { dateStyle: 'medium' });
    const body = (profile ? companyCultureSummaryHtml(profile) : '<p class="muted">' + t('No culture described yet. Candidates moved to the Culture Fit column of this company\'s jobs get the test only after it is described.') + '</p>')
      + (rater ? '<div class="ai-note">' + esc(t('Waiting for {name} ({email}) to answer. Invited on {date}; the link works until {until}.', { name: rater.name, email: rater.email, date: date(rater.invitedAt), until: date(rater.expiresAt) })) + '<div class="ai-actions"><button type="button" class="btn btn-sm" data-culture-rater="resend">' + t('Re-send e-mail') + '</button><button type="button" class="btn btn-sm" data-culture-rater="cancel">' + t('Cancel invitation') + '</button></div></div>' : '')
      + (profile ? '<p class="field-help culture-replace-note">' + t('A new answer replaces the current culture. Tests already sent keep the culture they were sent with.') + '</p>' : '')
      + (paid ? '' : '<div class="ai-note is-warn">' + t('Culture fit needs a paid plan.') + '</div>');
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${esc(company.name)}</div><h2>${t('Company culture')}</h2><p>${t('How the company works today. Candidates in the Culture Fit column are compared with it.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="company-culture-body">${notice ? `<div class="ai-note" role="status">${esc(notice)}</div>` : ''}<div class="company-culture-error auth-error" id="culture-error" role="alert"></div>${body}</div><div class="modal-actions"><button class="btn" type="button" data-close>${t('Close')}</button><button class="btn" type="button" id="culture-invite"${paid ? '' : ' disabled'}>${t('Invite someone by e-mail')}</button><button class="btn btn-primary" type="button" id="culture-answer"${paid ? '' : ' disabled'}>${profile ? t('Answer again') : t('Answer now')}</button></div>`);
    const errorBox = modalRoot.querySelector('#culture-error');
    const fail = error => { errorBox.textContent = error.message || t('Please try again.'); errorBox.classList.add('show'); };
    modalRoot.querySelector('#culture-answer')?.addEventListener('click', () => showCompanyCultureAnswer(company));
    modalRoot.querySelector('#culture-invite')?.addEventListener('click', () => showCompanyCultureInvite(company));
    modalRoot.querySelectorAll('[data-culture-rater]').forEach(button => button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        if (button.dataset.cultureRater === 'resend') { await window.PathwayBackend.resendCultureRater(rater.id); showToast(t('The invitation was sent again.')); button.disabled = false; return; }
        await window.PathwayBackend.cancelCultureRater(rater.id);
        cultureRaters.delete(company.id); paintCompanyCultureLines(); showCompanyCulture(company);
      } catch (error) { button.disabled = false; fail(error); }
    }));
  }
  function showCompanyCultureInvite(company) {
    const replacing = cultureRaters.get(company.id);
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${esc(company.name)}</div><h2>${t('Invite someone to describe the culture')}</h2><p>${t('They get an e-mail with a link (no account needed). It works for 14 days.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><form id="culture-invite-form" class="company-form" novalidate><div class="field-group"><label for="culture-invite-name">${t('Name')}</label><input class="text-input" id="culture-invite-name" name="name" maxlength="120" required></div><div class="field-group"><label for="culture-invite-email">${t('Email address')}</label><input class="text-input" id="culture-invite-email" name="email" type="email" maxlength="254" required></div><div class="field-group"><label for="culture-invite-message">${t('Message (optional)')}</label><textarea class="text-area" id="culture-invite-message" name="message" rows="3" maxlength="1000"></textarea></div>${replacing ? `<p class="field-help">${esc(t('The invitation sent to {name} stops working.', { name: replacing.name }))}</p>` : ''}${cultureProfiles.get(company.id) ? `<p class="field-help">${t('Their answer will replace the current culture.')}</p>` : ''}<div class="company-form-error auth-error" id="culture-error" role="alert"></div><div class="modal-actions"><button class="btn" type="button" id="culture-back">${t('Back')}</button><button class="btn btn-primary" type="submit" id="culture-invite-submit">${t('Send invitation')}</button></div></form>`);
    modalRoot.querySelector('#culture-back').addEventListener('click', () => showCompanyCulture(company));
    modalRoot.querySelector('#culture-invite-form').addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget, button = form.querySelector('#culture-invite-submit'), errorBox = form.querySelector('#culture-error');
      button.disabled = true; errorBox.classList.remove('show');
      try {
        const result = await window.PathwayBackend.inviteCultureRater(company.id, { name: form.elements.name.value, email: form.elements.email.value, message: form.elements.message.value });
        cultureRaters.set(company.id, result.rater); paintCompanyCultureLines();
        showCompanyCulture(company, result.warning || t('Invitation sent to {email}.', { email: result.rater.email }));
      } catch (error) { button.disabled = false; errorBox.textContent = error.message || t('Please try again.'); errorBox.classList.add('show'); }
    });
  }
  function showCompanyCultureAnswer(company) {
    let role = '';
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${esc(company.name)}</div><h2>${t('Describe the culture of {company}', { company: esc(company.name) })}</h2><p>${t('You will sort 36 short statements in five quick steps. It takes about 5 minutes.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="company-culture-body" id="culture-answer-box"><div class="field-group"><label for="culture-role">${t('Your role at {company} (optional)', { company: esc(company.name) })}</label><input class="text-input" id="culture-role" maxlength="120"></div>${cultureProfiles.get(company.id) ? `<p class="field-help">${t('A new answer replaces the current culture. Tests already sent keep the culture they were sent with.')}</p>` : ''}<div class="modal-actions"><button class="btn" type="button" id="culture-back">${t('Back')}</button><button class="btn btn-primary" type="button" id="culture-start">${t('Start')}</button></div></div>`);
    modalRoot.querySelector('#culture-back').addEventListener('click', () => showCompanyCulture(company));
    modalRoot.querySelector('#culture-start').addEventListener('click', () => {
      role = modalRoot.querySelector('#culture-role').value.trim();
      window.NellioCultureFunnel.mount(modalRoot.querySelector('#culture-answer-box'), {
        t, mode: 'company', companyName: company.name,
        onSubmit: async answers => {
          const profile = await window.PathwayBackend.answerCompanyCulture(company.id, answers, role);
          if (profile) cultureProfiles.set(company.id, profile);
          paintCompanyCultureLines();
          showCompanyCulture(company, t('The culture of {company} was saved.', { company: company.name }));
        }
      });
    });
  }
  // ---- Career page of each company (2026-12-18, plano-pagina-carreira.md): off by default, paid plans only. The link comes from the
  // company name and changes when the company is renamed (old links keep leading to it).
  function companyCareerLine(company) {
    return company.careerEnabled && subscription?.active
      ? '<span class="company-culture-dot is-done"></span>' + esc(t('Career page: on'))
      : '<span class="company-culture-dot"></span>' + esc(t('Career page: off'));
  }
  function showCompanyCareer(company) {
    const paid = Boolean(subscription?.active);
    const link = window.PathwayBackend.careerPageUrl(company.careerSlug);
    const listed = flows.filter(flow => flow.companyId === company.id && flow.publicationStatus === 'published' && flow.careerPage && !flowIsClosed(flow)).length;
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${esc(company.name)}</div><h2>${t('Career page')}</h2><p>${t('One public page with the open jobs of this company that you choose to list there.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div>`
      + `<form id="career-form" class="company-form" novalidate><div class="company-culture-error auth-error" id="career-error" role="alert"></div>`
      + `<div class="field-group"><label class="iv-switch"><input type="checkbox" id="career-enabled" role="switch"${company.careerEnabled && paid ? ' checked' : ''}${paid ? '' : ' disabled'}><span class="iv-switch-track" aria-hidden="true"></span><span class="iv-switch-text">${t('Show the career page')}</span></label>${paid ? '' : `<p class="field-help">${t('The career page is part of the paid plans.')}</p>`}</div>`
      + `<div class="field-group"><label>${t('Page link')}</label><div class="link-copy-row"><div class="publish-link" id="career-link">${esc(link)}</div><button class="link-copy-btn" type="button" id="career-copy" aria-label="${esc(t('Copy link'))}" title="${esc(t('Copy link'))}">${ICONS.copy}</button></div></div>`
      + `<p class="field-help">${tn('{count} open job is listed on this page now.', '{count} open jobs are listed on this page now.', listed)} ${t('To list a job, open Publication in the job and turn on Company career page.')}</p>`
      + `<div class="modal-actions"><a class="btn modal-action-start" id="career-open" href="${esc(link)}" target="_blank" rel="noopener">${t('Open page')}</a><button class="btn" type="button" data-close>${t('Cancel')}</button><button class="btn btn-primary" type="submit" id="career-save"${paid ? '' : ' disabled'}>${t('Save')}</button></div></form>`);
    const form = modalRoot.querySelector('#career-form');
    form.querySelector('#career-copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(link); showToast(company.careerEnabled ? t('Career page link copied.') : t('Link copied. The page shows your jobs once you turn it on.')); }
      catch (_) { showToast(t('Copy this link: {link}', { link })); }
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('#career-save'), errorBox = form.querySelector('#career-error');
      button.disabled = true; errorBox.classList.remove('show');
      try {
        const saved = await window.PathwayBackend.setCompanyCareerPage(company.id, form.querySelector('#career-enabled').checked);
        companies = companies.map(item => item.id === company.id ? { ...item, ...saved } : item);
        closeModal(); renderMyCompanies();
        showToast(saved.careerEnabled ? t('Career page turned on for {company}.', { company: company.name }) : t('Career page turned off for {company}.', { company: company.name }));
      } catch (error) {
        errorBox.textContent = t(error.message || 'The career page could not be saved.'); errorBox.classList.add('show');
        button.disabled = false;
      }
    });
  }
  function companyCardHtml(company) {
    const menuId = 'company-menu-' + company.id;
    const item = (attr, label, extra = '') => `<button type="button" role="menuitem" class="iv-menu-item${extra}" ${attr}="${esc(company.id)}">${esc(label)}</button>`;
    const menu = `<div class="iv-menu company-card-menu"><button type="button" class="iv-menu-btn" data-company-menu aria-haspopup="menu" aria-expanded="false" aria-controls="${esc(menuId)}" aria-label="${esc(t('More actions'))}" title="${esc(t('More actions'))}">⋯</button><div class="iv-menu-panel" id="${esc(menuId)}" role="menu" hidden>${item('data-edit-company', t('Edit'))}${item('data-culture-company', t('Culture'))}${item('data-rejection-company', t('Rejection e-mail'))}${item('data-career-company', t('Career page'))}<div class="iv-menu-sep" role="separator"></div>${item('data-delete-company', t('Delete'), ' is-danger')}</div></div>`;
    return `<article class="company-card" data-open-company="${esc(company.id)}" tabindex="0" role="button" aria-label="${esc(t('Edit {title}', { title: company.name }))}"><div class="company-card-heading">${company.logoUrl ? `<img class="company-card-logo" src="${esc(company.logoUrl)}" alt="${t('{company} logo', { company: esc(company.name) })}">` : `<span class="company-card-logo company-card-logo-fallback" aria-hidden="true">${esc(initials(company.name))}</span>`}<div><h2>${esc(company.name)}</h2><span>${t('Company profile')}</span></div>${menu}</div><p title="${esc(company.description)}">${esc(company.description)}</p><div class="company-card-status"><div class="company-culture-line is-link" role="button" tabindex="0" data-culture-company="${esc(company.id)}" data-company-culture="${esc(company.id)}">${companyCultureLine(company)}</div><div class="company-culture-line company-rejection-line is-link" role="button" tabindex="0" data-rejection-company="${esc(company.id)}" data-company-rejection-line="${esc(company.id)}">${companyRejectionLine(company)}</div><div class="company-culture-line company-career-line is-link" role="button" tabindex="0" data-career-company="${esc(company.id)}">${companyCareerLine(company)}</div></div></article>`;
  }

  function renderMyCompanies() {
    if (!hasPermission('manage_companies')) return renderAccessMessage('manage_companies');
    setRoute('my-companies');
    currentId = null; selectedId = null;
    const atLimit = companies.length >= companyLimit();
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('my-companies')}<main class="companies-page"><div class="companies-heading"><div><h1>${t('Companies')}</h1><p>${t('Choose a company to represent a job on its public application page.')}</p></div><div class="companies-heading-actions"><span class="companies-count">${t('{count} / {max} companies', { count: companies.length, max: companyLimit() })}</span><button class="btn btn-primary" id="new-company" ${atLimit ? `disabled title="${t(companyLimitNote())}"` : ''}>＋ &nbsp;${t('New company')}</button></div></div>${companies.length ? `<section class="companies-grid" aria-label="${t('Your companies')}">${companies.map(companyCardHtml).join('')}</section>` : `<section class="companies-empty"><h2>${t('No companies yet')}</h2><p>${t('New flows will use {workspace} until you add a company profile.', { workspace: esc(workspace.name) })}</p><button class="btn btn-primary" id="empty-new-company">＋ &nbsp;${t('New company')}</button></section>`}</main></div></div>`;
    bindSidebar(); bindPlanControl();
    root.querySelector('#brand-home')?.addEventListener('click', event => { event.preventDefault(); renderDashboard(); });
    
    root.querySelector('#new-company')?.addEventListener('click', showNewCompany);
    root.querySelector('#empty-new-company')?.addEventListener('click', showNewCompany);
    root.querySelectorAll('[data-edit-company]').forEach(button => button.addEventListener('click', () => {
      const company = companies.find(item => item.id === button.dataset.editCompany);
      if (company) showEditCompany(company);
    }));
    root.querySelectorAll('[data-delete-company]').forEach(button => button.addEventListener('click', () => {
      const company = companies.find(item => item.id === button.dataset.deleteCompany);
      if (company) showDeleteCompany(company);
    }));
    root.querySelectorAll('[data-culture-company]').forEach(button => button.addEventListener('click', () => {
      const company = companies.find(item => item.id === button.dataset.cultureCompany);
      if (company) showCompanyCulture(company);
    }));
    root.querySelectorAll('[data-rejection-company]').forEach(button => button.addEventListener('click', () => {
      const company = companies.find(item => item.id === button.dataset.rejectionCompany);
      if (company) showCompanyRejection(company);
    }));
    root.querySelectorAll('[data-career-company]').forEach(button => button.addEventListener('click', () => {
      const company = companies.find(item => item.id === button.dataset.careerCompany);
      if (company) showCompanyCareer(company);
    }));
    // The whole card opens "Edit"; the "⋯" menu holds the other actions; the status lines open their own settings.
    const closeCompanyMenus = () => root.querySelectorAll('.company-card-menu .iv-menu-btn[aria-expanded="true"]').forEach(button => { button.setAttribute('aria-expanded', 'false'); button.nextElementSibling.hidden = true; });
    root.querySelectorAll('.company-card').forEach(card => {
      const inner = target => target.closest('.company-card-menu, .company-culture-line');
      card.addEventListener('click', event => {
        const toggle = event.target.closest('[data-company-menu]');
        if (toggle) {
          const open = toggle.getAttribute('aria-expanded') !== 'true';
          closeCompanyMenus();
          toggle.setAttribute('aria-expanded', String(open)); toggle.nextElementSibling.hidden = !open;
          if (open) toggle.nextElementSibling.querySelector('.iv-menu-item')?.focus();
          return;
        }
        if (event.target.closest('.iv-menu-item')) { closeCompanyMenus(); return; }
        if (inner(event.target)) return;
        const company = companies.find(item => item.id === card.dataset.openCompany);
        if (company) showEditCompany(company);
      });
      card.addEventListener('keydown', event => {
        const toggle = card.querySelector('[data-company-menu]');
        if (event.key === 'Escape' && toggle?.getAttribute('aria-expanded') === 'true') { event.stopPropagation(); closeCompanyMenus(); toggle.focus(); return; }
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const line = event.target.closest('.company-culture-line.is-link');
        if (line) { event.preventDefault(); line.click(); return; }
        if (event.target === card) { event.preventDefault(); card.click(); }
      });
    });
    root.querySelector('.companies-page')?.addEventListener('click', event => { if (!event.target.closest('.company-card-menu')) closeCompanyMenus(); });
    void loadCompanyCultures().then(paintCompanyCultureLines);
    void loadCompanyRejectionSettings().then(paintCompanyRejectionLines);
  }

  // Primary colour of a company (optional): painted on the AI interview page and its invitation e-mail. Empty = Witcher's default.
  const COMPANY_DEFAULT_COLOR = '#315f4a';
  function wireCompanyColor(form) {
    const picker = form.querySelector('#company-color');
    const label = form.querySelector('#company-color-hex');
    const reset = form.querySelector('#company-color-reset');
    const field = form.elements.primaryColor;
    if (!picker || !field) return;
    picker.addEventListener('input', () => { field.value = picker.value.toLowerCase(); label.textContent = picker.value.toUpperCase(); reset.hidden = false; });
    reset.addEventListener('click', () => { field.value = ''; picker.value = COMPANY_DEFAULT_COLOR; label.textContent = t('Default'); reset.hidden = true; });
  }

  const TRASH_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg>';

  // The fields of the company form (new and edit look the same): name, a "Branding" panel (logo and primary colour), description.
  // An existing logo is shown with a remove button only; a new file can be chosen once there is no logo (none yet, or removal pending).
  function companyFieldsHtml(company, editing) {
    const hasLogo = Boolean(editing && company.logoUrl);
    const logoControl = hasLogo
      ? `<div class="company-logo-current" id="company-logo-current"><img src="${esc(company.logoUrl)}" alt="${t('Current {company} logo', { company: esc(company.name) })}"><button class="icon-btn company-logo-remove" id="remove-company-logo" type="button" aria-label="${t('Remove current logo')}" title="${t('Remove current logo')}">${TRASH_ICON}</button></div><div class="company-logo-removal-pending" id="company-logo-removal-pending" hidden><span id="company-logo-removal-message">${t('Logo will be removed when you save.')}</span><button class="company-link-btn" id="restore-company-logo" type="button">${t('Undo')}</button></div><input type="hidden" name="removeLogo" value="false">`
      : '';
    const picker = `<div class="company-logo-picker" id="company-logo-picker"${hasLogo ? ' hidden' : ''}><input class="company-file-input" id="company-logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp"><label class="btn btn-sm company-file-btn" for="company-logo">${t('Choose file')}</label><div class="company-logo-chosen" id="company-logo-chosen" hidden><img id="company-logo-preview" alt="${t('Preview of the selected logo')}"><button class="icon-btn company-logo-remove" id="clear-company-logo" type="button" aria-label="${t('Remove selected logo')}" title="${t('Remove selected logo')}">${TRASH_ICON}</button></div></div>`;
    const color = /^#[0-9a-f]{6}$/i.test(editing ? company.primaryColor : '') ? String(company.primaryColor).toLowerCase() : '';
    return `<div class="field-group"><label for="company-name">${t('Company name')}</label><input class="text-input" id="company-name" name="name" maxlength="120" required value="${editing ? esc(company.name) : ''}" placeholder="${t('e.g. Northstar Studio')}"></div>
<div class="company-brand-title">${t('Branding')} <span class="muted">${t('(optional)')}</span></div>
<div class="company-brand">
<div class="company-brand-row"><div class="company-brand-label"><strong>${t('Logo')}</strong><small>${t('PNG, JPG, or WebP · Maximum 2 MB')}</small></div><div class="company-brand-control">${logoControl}${picker}</div></div>
<div class="company-brand-row"><div class="company-brand-label"><strong>${t('Primary color')}</strong><small>${t('Used on your job page, interviews and e-mails.')}</small></div><div class="company-brand-control"><div class="company-color-row"><input class="company-color-input" id="company-color" type="color" value="${color || COMPANY_DEFAULT_COLOR}" aria-label="${t('Choose the primary color')}"><span class="company-color-hex" id="company-color-hex">${color ? color.toUpperCase() : t('Default')}</span><button class="company-link-btn" type="button" id="company-color-reset" ${color ? '' : 'hidden'}>${t('Use default')}</button></div><input type="hidden" name="primaryColor" value="${color}"></div></div>
</div>
<div class="field-group company-description-field"><label for="company-description">${t('Company description')}</label><textarea class="text-area" id="company-description" name="description" maxlength="3000" rows="6" required placeholder="${t('Tell candidates about the company: what it does, its culture, what it is like to work there…')}">${editing ? esc(company.description) : ''}</textarea><small class="field-help">${t('Shown to candidates on the job page · up to 3,000 characters')}</small></div>`;
  }

  // A chosen logo file is shown as a preview in place of the "Choose file" button, with a remove button; another file can be chosen only after removing it.
  function wireCompanyLogoPicker(form) {
    const input = form.elements.logo;
    const picker = form.querySelector('#company-logo-picker');
    const chosen = form.querySelector('#company-logo-chosen');
    const preview = form.querySelector('#company-logo-preview');
    const errorBox = form.querySelector('#company-form-error');
    if (!input || !picker || !chosen || !preview) return;
    let previewUrl = '';
    const clearPreview = () => { if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = ''; preview.removeAttribute('src'); };
    input.addEventListener('change', () => {
      clearPreview();
      const file = input.files && input.files[0];
      if (file && !validateCompanyLogo(file, errorBox)) { input.value = ''; return; } // wrong type or too big: say so and keep the chooser
      if (errorBox) errorBox.classList.remove('show');
      if (file) previewUrl = URL.createObjectURL(file);
      if (file) preview.src = previewUrl;
      chosen.hidden = !file;
      picker.classList.toggle('has-file', Boolean(file));
    });
    form.querySelector('#clear-company-logo')?.addEventListener('click', () => {
      input.value = '';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.focus();
    });
  }

  function showNewCompany() {
    if (!hasPermission('manage_companies')) return renderAccessMessage('manage_companies');
    if (companies.length >= companyLimit()) { showToast(t(companyLimitNote())); return; }
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Company profile')}</div><h2>${t('New company')}</h2><p>${t('Details are shown to candidates when this company is selected for a job.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><form id="new-company-form" class="company-form">${companyFieldsHtml(null, false)}<div class="company-form-error auth-error" id="company-form-error" role="alert"></div><div class="modal-actions"><button class="btn" type="button" data-close>${t('Cancel')}</button><button class="btn btn-primary" type="submit" id="create-company-submit">${t('Save company')}</button></div></form>`);
    wireCompanyColor(modalRoot.querySelector('#new-company-form'));
    wireCompanyLogoPicker(modalRoot.querySelector('#new-company-form'));
    modalRoot.querySelector('#new-company-form').addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget; const button = form.querySelector('#create-company-submit'); const errorBox = form.querySelector('#company-form-error');
      const file = form.elements.logo.files?.[0] || null;
      if (file && (file.size > 2 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))) {
        errorBox.textContent = t('Choose a PNG, JPG, or WebP logo that is 2 MB or smaller.'); errorBox.classList.add('show'); return;
      }
      button.disabled = true; button.textContent = t('Saving…'); errorBox.classList.remove('show');
      try {
        const company = await window.PathwayBackend.createCompany({ name: form.elements.name.value, description: form.elements.description.value, logoFile: file, primaryColor: form.elements.primaryColor.value }, workspace);
        companies.push(company); closeModal(); renderMyCompanies(); showToast(t('Company added.'));
      } catch (error) {
        errorBox.textContent = error.message || t('The company could not be saved.'); errorBox.classList.add('show'); button.disabled = false; button.textContent = t('Save company');
      }
    });
  }

  function companyFormHtml(company, editing) {
    const title = editing ? t('Edit company') : t('New company');
    const action = editing ? t('Save changes') : t('Save company');
    const deleteButton = editing ? '<button class="btn btn-danger company-delete-from-edit" id="delete-company-from-edit" type="button">' + t('Delete') + '</button>' : '';
    return `<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Company profile')}</div><h2>${title}</h2><p>${t('Details are shown to candidates when this company is selected for a job.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><form id="company-profile-form" class="company-form">${companyFieldsHtml(company, editing)}<div class="company-form-error auth-error" id="company-form-error" role="alert"></div><div class="modal-actions company-edit-actions">${deleteButton}<button class="btn" type="button" data-close>${t('Cancel')}</button><button class="btn btn-primary" type="submit" id="company-profile-submit">${action}</button></div></form>`;
  }

  function validateCompanyLogo(file, errorBox) {
    if (file && (file.size > 2 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))) {
      errorBox.textContent = t('Choose a PNG, JPG, or WebP logo that is 2 MB or smaller.');
      errorBox.classList.add('show');
      return false;
    }
    return true;
  }

  function showEditCompany(company) {
    if (!hasPermission('manage_companies')) return renderAccessMessage('manage_companies');
    setModal(companyFormHtml(company, true));
    const form = modalRoot.querySelector('#company-profile-form');
    const logoPreview = form.querySelector('#company-logo-current');
    const removalPending = form.querySelector('#company-logo-removal-pending');
    const removalMessage = form.querySelector('#company-logo-removal-message');
    const removeLogoInput = form.elements.removeLogo;
    const logoPicker = form.querySelector('#company-logo-picker');
    wireCompanyColor(form);
    wireCompanyLogoPicker(form);
    form.querySelector('#remove-company-logo')?.addEventListener('click', () => {
      logoPreview.hidden = true;
      removalPending.hidden = false;
      logoPicker.hidden = false;
      removeLogoInput.value = 'true';
      removalMessage.textContent = form.elements.logo.files?.length ? t('Logo will be changed when you save.') : t('Logo will be removed when you save.');
    });
    form.elements.logo.addEventListener('change', () => {
      if (!logoPreview?.hidden || !removalPending) return;
      removalMessage.textContent = form.elements.logo.files?.length ? t('Logo will be changed when you save.') : t('Logo will be removed when you save.');
    });
    form.querySelector('#restore-company-logo')?.addEventListener('click', () => {
      form.elements.logo.value = '';
      form.elements.logo.dispatchEvent(new Event('change', { bubbles: true }));
      removalMessage.textContent = t('Logo will be removed when you save.');
      logoPicker.hidden = true;
      logoPreview.hidden = false;
      removalPending.hidden = true;
      removeLogoInput.value = 'false';
    });
    form.querySelector('#delete-company-from-edit')?.addEventListener('click', () => showDeleteCompany(company));
    // Renaming a company with its career page on changes the page link (the old link keeps leading to it).
    if (company.careerEnabled) {
      const note = document.createElement('p');
      note.className = 'field-help company-career-rename';
      note.hidden = true;
      note.textContent = t('The career page link will change with the new name. The old link keeps leading to the page.');
      form.elements.name.insertAdjacentElement('afterend', note);
      form.elements.name.addEventListener('input', () => { note.hidden = form.elements.name.value.trim() === company.name; });
    }
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('#company-profile-submit');
      const errorBox = form.querySelector('#company-form-error');
      const file = form.elements.logo.files?.[0] || null;
      if (!validateCompanyLogo(file, errorBox)) return;
      button.disabled = true; button.textContent = t('Saving…'); errorBox.classList.remove('show');
      try {
        const result = await window.PathwayBackend.updateCompany({
          name: form.elements.name.value,
          description: form.elements.description.value,
          logoFile: file,
          primaryColor: form.elements.primaryColor.value,
          removeLogo: form.elements.removeLogo?.value === 'true'
        }, company, workspace);
        companies = companies.map(item => item.id === result.company.id ? result.company : item);
        const updatedAt = new Date().toISOString();
        flows.filter(flow => flow.companyId === result.company.id).forEach(flow => {
          flow.companyName = result.company.name;
          flow.companyProfile = companySnapshot(result.company);
          flow.updatedAt = updatedAt;
          if (flow.publicationStatus === 'published' && flow.activePublishedFlowId) flow.publishedAt = updatedAt;
        });
        closeModal(); renderMyCompanies();
        showToast(result.cleanupWarning ? t('Company updated. The previous logo could not be removed.') : t('Company updated in its linked flows.'));
      } catch (error) {
        errorBox.textContent = error.message || t('The company could not be updated.'); errorBox.classList.add('show');
        button.disabled = false; button.textContent = t('Save changes');
      }
    });
  }

  function showDeleteCompany(company) {
    if (!hasPermission('manage_companies')) return renderAccessMessage('manage_companies');
    const linkedFlows = flows.filter(flow => flow.companyId === company.id);
    const flowList = linkedFlows.length
      ? `<ul class="company-delete-flow-list">${linkedFlows.slice(0, 8).map(flow => `<li>${esc(flow.jobTitle || t('Untitled role'))}</li>`).join('')}${linkedFlows.length > 8 ? `<li>${t('and {count} more', { count: linkedFlows.length - 8 })}</li>` : ''}</ul>`
      : '';
    const consequences = linkedFlows.length
      ? tn('This also permanently deletes {count} linked job, all candidate applications and answers, uploaded resumes, and their public job links. This cannot be undone.', 'This also permanently deletes {count} linked jobs, all candidate applications and answers, uploaded resumes, and their public job links. This cannot be undone.', linkedFlows.length)
      : t('This permanently deletes this company profile. This cannot be undone.');
    const deleteLabel = linkedFlows.length ? t('Delete company and jobs') : t('Delete company');
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Delete company')}</div><h2>${t('Delete {company}?', { company: esc(company.name) })}</h2><p>${esc(consequences)}</p>${flowList}</div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><form id="delete-company-form"><div class="field-group"><label for="confirm-company-name">${t('Type {name} to confirm', { name: '<strong>' + esc(company.name) + '</strong>' })}</label><input class="text-input" id="confirm-company-name" name="confirmation" autocomplete="off" required></div><div class="company-form-error auth-error" id="company-form-error" role="alert"></div><div class="modal-actions"><button class="btn" type="button" data-close>${t('Cancel')}</button><button class="btn btn-danger" type="submit" id="delete-company-submit" disabled>${deleteLabel}</button></div></form>`);
    const form = modalRoot.querySelector('#delete-company-form');
    const confirmation = form.elements.confirmation;
    const button = form.querySelector('#delete-company-submit');
    confirmation.addEventListener('input', () => { button.disabled = confirmation.value !== company.name; });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (confirmation.value !== company.name) return;
      const errorBox = form.querySelector('#company-form-error');
      button.disabled = true; button.textContent = t('Deleting…'); errorBox.classList.remove('show');
      try {
        const result = await window.PathwayBackend.deleteCompany(company, workspace, linkedFlows, deletedFlow => {
          flows = flows.filter(flow => flow.id !== deletedFlow.id);
        });
        flows = flows.filter(flow => !result.deletedFlowIds.includes(flow.id));
        companies = companies.filter(item => item.id !== company.id);
        closeModal(); renderMyCompanies(); showToast(linkedFlows.length ? t('Company and linked jobs deleted.') : t('Company deleted.'));
      } catch (error) {
        const deleted = Array.isArray(error.deletedFlowIds) ? new Set(error.deletedFlowIds) : new Set();
        if (deleted.size) flows = flows.filter(flow => !deleted.has(flow.id));
        const message = `${deleted.size ? tn('{count} linked job was deleted.', '{count} linked jobs were deleted.', deleted.size) + ' ' : ''}${error.message || t('The company could not be deleted.')}`;
        if (deleted.size) { closeModal(); renderMyCompanies(); showToast(message); return; }
        errorBox.textContent = message;
        errorBox.classList.add('show'); button.disabled = false; button.textContent = deleteLabel;
      }
    });
  }

  function renderPlanControl() {
    const premiumPill = `<span class="status-pill" title="${t('Your workspace can publish job flows')}"><span class="status-dot"></span>${esc(planName(workspacePlan()))}</span>`;
    // Members see the tag too (but never the upgrade button, which belongs to the owner).
    if (!isOwner) return subscription?.active ? premiumPill : '';
    return subscription?.active
      ? premiumPill
      : `<button class="btn btn-sm btn-lime" id="upgrade-to-publish" aria-label="${t('Upgrade to publish')}"><span class="upgrade-long">${t('Upgrade to publish')}</span><span class="upgrade-short">${t('Upgrade')}</span></button>`;
  }

  function bindPlanControl() {
    root.querySelector('#upgrade-to-publish')?.addEventListener('click', showPlanChoice);
  }

  function openSubscriptionPage(plan) {
    chosenPlan = plan === 'agency' ? 'agency' : 'business'; // the Stripe phase sends it to the billing function
    if (root.querySelector('.editor-main')) {
      subscriptionReturnPage = 'editor';
      subscriptionReturnFlowId = currentId;
    } else if (root.querySelector('.applicants-page')) {
      subscriptionReturnPage = 'applicants';
      subscriptionReturnFlowId = null;
    } else if (root.querySelector('.my-plan-page')) {
      subscriptionReturnPage = 'my-plan';
      subscriptionReturnFlowId = null;
    } else if (root.querySelector('.companies-page')) {
      subscriptionReturnPage = 'my-companies';
      subscriptionReturnFlowId = null;
    } else {
      subscriptionReturnPage = 'dashboard';
      subscriptionReturnFlowId = null;
    }
    renderSubscriptionPage();
  }

  // The general upgrade buttons (header, My Plan, team, publish) never go straight to a checkout: with two paid plans the
  // person first sees the plans. On My Plan the comparison is already on the page, so it scrolls there; elsewhere a modal
  // shows the three plans and the chosen one opens the checkout from the page below (so "Back" returns to it).
  function showPlanChoice() {
    const compare = root.querySelector('.my-plan-page .my-plan-compare');
    if (compare) {
      closeModal();
      compare.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const heading = compare.querySelector('#compare-plans-title');
      if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
      return;
    }
    const choose = id => `<button class="btn btn-primary plan-card-action" type="button" data-plan-choice="${id}">${t('Choose {plan}', { plan: C.PLANS[id].name })}</button>`;
    setModal(`<div class="modal-head" id="plan-choice-modal"><div><div class="eyebrow" style="margin-bottom:8px">${t('Plans')}</div><h2>${t('Choose a plan')}</h2><p>${t('Business is for one company hiring for itself. Agency is for agencies and recruiters hiring for several companies.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div>${C.planCardsHtml({ t, tn, esc }, { business: choose('business'), agency: choose('agency') }, workspacePlan())}`);
    modalRoot.querySelectorAll('[data-plan-choice]').forEach(button => button.addEventListener('click', () => { const plan = button.dataset.planChoice; closeModal(); openSubscriptionPage(plan); }));
  }

  function returnFromSubscriptionPage() {
    if (subscriptionReturnPage === 'editor' && flows.some(flow => flow.id === subscriptionReturnFlowId)) {
      openFlow(subscriptionReturnFlowId);
    } else if (subscriptionReturnPage === 'applicants') {
      void renderApplicants();
    } else if (subscriptionReturnPage === 'my-plan') {
      renderMyPlan();
    } else if (subscriptionReturnPage === 'my-companies') {
      renderMyCompanies();
    } else {
      renderDashboard();
    }
  }

  async function refreshSubscriptionAfterCheckout() {
    showToast(t('Checkout received. Activating your plan…'));
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        subscription = await window.PathwayBackend.getSubscriptionState(workspace.id);
        if (subscription.active) {
          // The plan shown in the header, the company limit and the free-plan locks come from the list of workspaces, so it is read again too.
          try { setWorkspaceList(await window.PathwayBackend.listMyWorkspaces()); } catch (_) { /* the next screen load reads it again */ }
          if (subscriptionReturnPage === 'my-plan') renderMyPlan();
          else renderDashboard();
          showToast(t('Your plan is active. You can now publish job flows.'));
          return;
        }
      } catch (_) {
        // A transient network or webhook delay is handled by the next bounded refresh.
      }
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
    showToast(t('Payment received, but plan activation is still syncing. Refresh this page in a moment.'));
  }

  function renderSubscriptionPage() {
    const stripeConfig = window.PATHWAY_STRIPE_CONFIG || {};
    const configuredKey = typeof stripeConfig.publishableKey === 'string' && /^pk_(test|live)_/.test(stripeConfig.publishableKey) && !stripeConfig.publishableKey.includes('REPLACE_');
    const isTestMode = stripeConfig.publishableKey?.startsWith('pk_test_');
    root.innerHTML = `<main class="subscription-page"><header class="subscription-topbar"><div class="subscription-topbar-left"><button class="subscription-back" id="subscription-back">← <span>${t('Back to workspace')}</span></button><a class="brand" href="#" id="subscription-brand"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a></div><div class="subscription-identity"><span>${esc(user.email)}</span><button class="btn btn-sm" id="subscription-signout">${t('Sign out')}</button></div></header><div class="subscription-layout"><section class="subscription-story"><div class="subscription-eyebrow"><span class="subscription-eyebrow-dot"></span>${t('Nellio for hiring teams')}</div><h1>${t('Make every application feel like the start of a good conversation.')}</h1><p class="subscription-lead">${t('Create thoughtful job journeys, collect complete applications, and keep every candidate moving through one clear hiring workspace.')}</p><div class="subscription-benefits"><div class="subscription-benefit"><span>01</span><div><strong>${t('Build better application journeys')}</strong><p>${t('Use clear, branching flows that fit each role and respect candidates’ time.')}</p></div></div><div class="subscription-benefit"><span>02</span><div><strong>${t('Keep applicants organized')}</strong><p>${t('Review answers and resumes together, then move candidates through your pipeline.')}</p></div></div><div class="subscription-benefit"><span>03</span><div><strong>${t('Publish when you’re ready')}</strong><p>${t('Share a dedicated job link and receive applications directly in Nellio.')}</p></div></div></div><div class="subscription-price-card"><div><span class="subscription-price-label">${t('Nellio {plan} subscription', { plan: planName(chosenPlan) })}</span><div class="subscription-price"><strong>${esc(planPrice(chosenPlan))}</strong><span>${t('/ month')}</span></div></div><span class="subscription-recurring">${t('Recurring billing')}</span><p>${t('The final amount and billing details are shown by Stripe before you confirm.')}</p></div>${isTestMode ? `<div class="subscription-test-note"><span>${t('TEST MODE')}</span> ${t('Payments are simulated; no real charge will be made.')}</div>` : ''}<p class="subscription-trust">${t('Secure payment processing by Stripe. Your card details are handled by Stripe and are not stored by Nellio.')}</p></section><section class="subscription-checkout-panel" aria-label="${t('Stripe subscription checkout')}"><div class="checkout-panel-heading"><span class="checkout-panel-kicker">${t('Secure checkout')}</span><h2>${t('Subscribe to Nellio')}</h2><p>${t('Enter your payment details below to unlock job publishing.')}</p></div>${configuredKey ? `<div class="checkout-wait" id="checkout-wait"><div class="checkout-loader" aria-hidden="true"><i></i><i></i><i></i></div><div class="checkout-status" id="checkout-status" aria-live="polite">${t('Connecting securely to Stripe…')}</div></div><div class="subscription-checkout-form" id="subscription-checkout-form"></div>` : '<div class="subscription-setup-note">Checkout is not configured yet. Add the Stripe publishable key and server-side Stripe secrets listed in <strong>STRIPE_INTEGRATION_TODO.md</strong> before using this page.</div>'}<div class="subscription-error" id="checkout-error" role="alert" hidden></div><div class="checkout-panel-footer"><span>${t('Encrypted, secure checkout')}</span><button class="btn btn-primary" id="retry-checkout" hidden>${t('Try again')}</button></div></section></div></main>`;
    root.querySelector('#subscription-back')?.addEventListener('click', returnFromSubscriptionPage);
    root.querySelector('#subscription-brand')?.addEventListener('click', event => { event.preventDefault(); renderDashboard(); });
    root.querySelector('#subscription-signout')?.addEventListener('click', doSignOut);
    root.querySelector('#retry-checkout')?.addEventListener('click', renderSubscriptionPage);
    if (!configuredKey) return;

    const showError = message => {
      const errorBox = root.querySelector('#checkout-error');
      if (!errorBox) return;
      errorBox.textContent = message;
      errorBox.hidden = false;
      const status = root.querySelector('#checkout-wait');
      if (status) status.hidden = true;
      const retryButton = root.querySelector('#retry-checkout');
      if (retryButton) retryButton.hidden = false;
    };

    void (async () => {
      try {
        if (!window.Stripe) throw new Error(t('Stripe.js did not load. Refresh the page and try again.'));
        const clientSecret = await window.PathwayBackend.createCheckoutSession(chosenPlan);
        if (!root.querySelector('#subscription-checkout-form')) return;
        // The Stripe form speaks the interface language too ('auto' would follow the browser instead).
        const darkTheme = !!(window.NellioTheme && window.NellioTheme.resolved() === 'dark');
        const stripe = window.Stripe(stripeConfig.publishableKey, { betas: ['custom_checkout_payment_form_1'], locale: window.PathwayI18n.language === 'pt-BR' ? 'pt-BR' : window.PathwayI18n.language });
        const checkout = stripe.initCheckoutFormSdk({
          clientSecret,
          appearance: {
            theme: darkTheme ? 'night' : 'stripe', labels: 'auto', inputs: 'spaced',
            variables: {
              // Stripe renders in an iframe and cannot read our CSS variables, so brand colours come from the tokens;
              // danger, success and text keep Stripe's own defaults.
              borderRadius: '4px', colorBackground: cssToken('surface', '#ffffff'), colorDanger: '#df1b41', colorPrimary: cssToken('green', '#315f4a'),
              colorSuccess: '#00c853', colorText: darkTheme ? cssToken('text-body', '#c3cfc7') : '#30313d', fontFamily: 'default', fontSizeBase: '16px', spacingUnit: '4px'
            }
          }
        });
        const form = checkout.createForm({ layout: 'expanded' });
        form.mount('#subscription-checkout-form');
        const loadActionsResult = await checkout.loadActions();
        if (loadActionsResult.type !== 'success') {
          throw new Error(loadActionsResult.error?.message || t('The secure checkout form could not be loaded.'));
        }
        const status = root.querySelector('#checkout-wait');
        if (status) status.hidden = true;
        form.on('confirm', async event => {
          const errorBox = root.querySelector('#checkout-error');
          if (errorBox) errorBox.hidden = true;
          try { await loadActionsResult.actions.confirm({ formConfirmEvent: event }); }
          catch (error) { showError(error.message || t('Payment could not be confirmed. Please try again.')); }
        });
      } catch (error) {
        showError(error.message || t('The subscription checkout could not be started.'));
      }
    })();
  }

  // Dashboard filters: search text, company and responsible person. They only narrow what is shown.
  let flowFilters = { search: '', company: '', responsible: '' };
  const WORKSPACE_FILTER = '__workspace';
  function filteredFlows() {
    const term = flowFilters.search.trim().toLowerCase();
    return flows.filter(flow => {
      if (term && !((flow.jobTitle || '') + ' ' + (flow.companyName || '')).toLowerCase().includes(term)) return false;
      if (flowFilters.company === WORKSPACE_FILTER) { if (flow.companyId) return false; }
      else if (flowFilters.company && flow.companyId !== flowFilters.company) return false;
      if (flowFilters.responsible) {
        const ids = currentResponsibleIds(flow.responsibleIds);
        if (ids.length && !ids.includes(flowFilters.responsible)) return false; // an empty list means "All": everyone is responsible
      }
      return true;
    });
  }
  function flowCompanyFilterOptionsHtml() {
    const ids = [...new Set(flows.map(flow => flow.companyId).filter(Boolean))];
    const named = ids.map(id => ({ id, name: companies.find(item => item.id === id)?.name || flows.find(flow => flow.companyId === id)?.companyName || t('Company') })).sort((a, b) => a.name.localeCompare(b.name));
    const options = [['', t('All companies')], ...named.map(item => [item.id, item.name])];
    if (flows.some(flow => !flow.companyId)) options.push([WORKSPACE_FILTER, workspace.name]);
    if (!options.some(([value]) => value === flowFilters.company)) flowFilters.company = '';
    return options.map(([value, label]) => '<option value="' + esc(value) + '"' + (flowFilters.company === value ? ' selected' : '') + '>' + esc(label) + '</option>').join('');
  }
  function flowResponsibleFilterOptionsHtml() {
    if (people.length && flowFilters.responsible && !people.some(person => person.userId === flowFilters.responsible)) flowFilters.responsible = '';
    return `<option value="">${t('All responsibles')}</option>` + people.map(person => '<option value="' + esc(person.userId) + '"' + (flowFilters.responsible === person.userId ? ' selected' : '') + '>' + esc(personLabel(person)) + (person.isOwner ? ' ' + t('(owner)') : '') + '</option>').join('');
  }
  function flowFiltersHtml() {
    if (!flows.length) return '';
    return '<div class="flow-filters"><input class="text-input" type="search" id="flow-search" placeholder="' + t('Search jobs') + '" aria-label="' + t('Search jobs') + '" value="' + esc(flowFilters.search) + '"><select class="select-input" id="flow-company-filter" aria-label="' + t('Filter by company') + '">' + flowCompanyFilterOptionsHtml() + '</select><select class="select-input" id="flow-responsible-filter" aria-label="' + t('Filter by responsible') + '">' + flowResponsibleFilterOptionsHtml() + '</select></div>';
  }
  function damagedFlowCardHtml(flow) {
    const title = esc(flow.jobTitle || t('Untitled role'));
    return `<article class="flow-card is-damaged" data-flow="${esc(flow.id)}" tabindex="0" role="button" aria-label="${t('{title} has incomplete data and is locked', { title })}"><div class="flow-card-body"><div class="flow-card-top"><span class="damaged-tag"><span class="status-dot"></span>${t('Incomplete')}</span><button class="icon-btn flow-menu" data-menu="${esc(flow.id)}" aria-label="${t('Flow actions')}">···</button></div><h3>${title}</h3><div class="flow-company">${esc(flow.companyName || t('Your company'))}</div><p class="flow-damaged-note">${t('This job has incomplete data and is locked. It is not accepting applications. Contact support.')}</p><div class="flow-card-foot"><span>${ago(flow.updatedAt)}</span></div></div></article>`;
  }
  function flowCardHtml(flow) {
    if (flowIsDamaged(flow)) return damagedFlowCardHtml(flow);
    return `<article class="flow-card" data-flow="${esc(flow.id)}" tabindex="0" role="button" aria-label="${t('Edit {title}', { title: esc(flow.jobTitle) })}"><div class="flow-card-preview"><svg class="mini-svg" viewBox="0 0 400 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path class="mw" d="M117 73C142.5 73 142.5 60 168 60"/><path class="mw" d="M270 60C285 60 285 44 300 44"/><path class="mw" d="M270 60C285 60 285 94 300 94"/><rect class="mn" x="24" y="56" width="93" height="36" rx="8"/><rect class="mb" x="36" y="65" width="46" height="4" rx="2"/><rect class="ms" x="36" y="74" width="62" height="3" rx="1.5"/><circle class="mp" cx="24" cy="73" r="3.5"/><circle class="mp" cx="117" cy="73" r="3.5"/><rect class="mn" x="168" y="43" width="102" height="36" rx="8"/><rect class="mb" x="180" y="52" width="49" height="4" rx="2"/><rect class="ms" x="180" y="61" width="62" height="3" rx="1.5"/><circle class="mp" cx="168" cy="60" r="3.5"/><circle class="mp" cx="270" cy="60" r="3.5"/><rect class="mn" x="300" y="27" width="77" height="36" rx="8"/><rect class="mb" x="312" y="36" width="35" height="4" rx="2"/><rect class="ms" x="312" y="45" width="49" height="3" rx="1.5"/><circle class="mp" cx="300" cy="44" r="3.5"/><circle class="mp" cx="377" cy="44" r="3.5"/><rect class="mn" x="300" y="77" width="77" height="36" rx="8"/><rect class="mb" x="312" y="86" width="35" height="4" rx="2"/><rect class="ms" x="312" y="95" width="49" height="3" rx="1.5"/><circle class="mp" cx="300" cy="94" r="3.5"/><circle class="mp" cx="377" cy="94" r="3.5"/></svg></div><div class="flow-card-body"><div class="flow-card-top"><span class="${flow.publicationStatus === 'published' ? 'published-tag' : 'draft-tag'}"><span class="status-dot"></span>${flow.publicationStatus === 'published' ? t('Published') : t('Draft')}</span>${publicationTagsHtml(flow)}<button class="icon-btn flow-menu" data-menu="${esc(flow.id)}" aria-label="${t('Flow actions')}">···</button></div><h3>${esc(flow.jobTitle || t('Untitled role'))}</h3><div class="flow-company">${esc(flow.companyName || t('Your company'))}</div><div class="flow-card-foot"><span class="flow-count">${ICONS.node}${nodeSummary(flow)}</span><span>${ago(flow.updatedAt)}</span></div></div></article>`;
  }
  function flowCardsHtml() {
    const visible = filteredFlows();
    return visible.length ? visible.map(flowCardHtml).join('') : `<div class="flow-grid-empty"><p>${t('No flows match these filters.')}</p><button class="btn btn-sm" type="button" id="flow-clear-filters">${t('Clear filters')}</button></div>`;
  }
  function bindFlowCards() {
    root.querySelectorAll('.flow-card').forEach(card => {
      card.addEventListener('click', event => { if (!event.target.closest('.flow-menu')) openFlow(card.dataset.flow); });
      card.addEventListener('keydown', event => { if (event.key === 'Enter') openFlow(card.dataset.flow); });
    });
    root.querySelectorAll('.flow-menu').forEach(button => button.addEventListener('click', event => { event.stopPropagation(); showFlowMenu(button.dataset.menu); }));
    root.querySelector('#flow-clear-filters')?.addEventListener('click', () => { flowFilters = { search: '', company: '', responsible: '' }; renderDashboard(); });
  }
  function paintFlowGrid() {
    const grid = root.querySelector('#flow-grid'); if (!grid) return;
    grid.innerHTML = flowCardsHtml();
    bindFlowCards();
  }
  function bindFlowFilters() {
    root.querySelectorAll('.flow-filters select').forEach(select => upgradeSelect(select, { filter: true }));
    root.querySelector('#flow-search')?.addEventListener('input', event => { flowFilters.search = event.target.value; paintFlowGrid(); });
    root.querySelector('#flow-company-filter')?.addEventListener('change', event => { flowFilters.company = event.target.value; paintFlowGrid(); });
    root.querySelector('#flow-responsible-filter')?.addEventListener('change', event => { flowFilters.responsible = event.target.value; paintFlowGrid(); });
    if (root.querySelector('#flow-responsible-filter')) {
      void refreshPeople().then(() => {
        const select = root.querySelector('#flow-responsible-filter'); if (!select) return;
        select.innerHTML = flowResponsibleFilterOptionsHtml(); paintFlowGrid();
      });
    }
  }
  function renderDashboard() {
    if (frozenAt) return renderFrozenWorkspace();
    if (!hasPermission('flows')) return renderAccessMessage('flows');
    setRoute('dashboard');
    currentId = null; selectedId = null;
    const metricsRequestId = ++dashboardApplicantCountRequestId;
    const count = flows.length;
    const drafts = flows.filter(flow => flow.publicationStatus !== 'published').length;
    const published = count - drafts;
    const nodes = flows.reduce((sum, flow) => sum + (flowIsDamaged(flow) ? 0 : flow.nodes.length), 0);
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('dashboard')}<main class="dashboard"><div class="dash-greeting"><div><h1>${t('Hiring made organized')}</h1><p>${t('Build application flows, share role links and review every candidate in one place.')}</p></div><div class="dash-action"><button class="btn btn-primary" id="new-flow">＋ &nbsp;${t('New job')}</button></div></div><section class="dash-stats"><div class="stat"><span class="stat-icon">${ICONS.flows}</span><div><strong>${count}</strong><span>${count === 1 ? t('Job') : t('Jobs')}</span></div></div><div class="stat"><span class="stat-icon">${ICONS.applicants}</span><div><strong id="dashboard-new-applicant-count" title="${hasPermission('applicants') ? t('Loading new applicants') : t('Candidates access required')}">—</strong><span>${t('New applicants')}</span></div></div><div class="stat"><span class="stat-icon">${ICONS.published}</span><div><strong>${published}</strong><span>${t('Published jobs')}</span></div></div></section><div class="section-heading"><h2>${t('All jobs')}</h2><span class="muted" style="font-size:12px">${tn('{count} draft', '{count} drafts', drafts)} · ${tn('{count} published', '{count} published', published)}</span></div>${flows.length ? `${flowFiltersHtml()}<section class="flow-grid" id="flow-grid">${flowCardsHtml()}</section>` : `<section class="empty-state"><h3>${t('Your next great flow starts here.')}</h3><p>${t('Create a role page and shape a thoughtful path for applicants.')}</p><button class="btn btn-primary" id="empty-new-flow">＋ &nbsp;${t('Create your first flow')}</button></section>`}</main></div></div>`;
    bindSidebar();
    bindPlanControl();
    root.querySelector('#empty-new-flow')?.addEventListener('click', showNewFlow);
    root.querySelector('#new-flow').addEventListener('click', showNewFlow);
    
    bindFlowCards();
    bindFlowFilters();
    if (hasPermission('applicants')) void loadDashboardNewApplicantCount(metricsRequestId);
    // A damaged job must not keep collecting candidate data: turn its public link off as soon as it is seen here
    // (the server also does it when a candidate tries to apply).
    flows.filter(flow => flowIsDamaged(flow) && flow.publicationStatus === 'published').forEach(flow => {
      void window.PathwayBackend.unpublishFlow(flow, workspace).then(() => {
        if (root.querySelector('#flow-grid')) renderDashboard();
        showToast(t('“{title}” was unpublished because its data is incomplete.', { title: flow.jobTitle || t('Untitled role') }), 6000);
      }).catch(() => { /* the server turns it off on the next application attempt */ });
    });
  }

  async function loadDashboardNewApplicantCount(requestId) {
    const countNode = root.querySelector('#dashboard-new-applicant-count');
    if (!countNode) return;
    try {
      const count = await window.PathwayBackend.countNewApplicants(workspace.id);
      if (requestId !== dashboardApplicantCountRequestId || !countNode.isConnected) return;
      countNode.textContent = String(count);
      countNode.title = tn('{count} new applicant', '{count} new applicants', count);
    } catch (_) {
      if (requestId === dashboardApplicantCountRequestId && countNode.isConnected) {
        countNode.textContent = '—';
        countNode.title = t('New applicants could not be loaded');
      }
    }
  }

  // Responsible filter of the Applicants page: keeps the candidates of the jobs that person is responsible for (a job set to "All" counts for everyone,
  // as on the Dashboard). It needs the jobs' responsible lists, which only people who can see the job flows have.
  function applicantResponsibleOptions() {
    if (people.length && applicantResponsible && !people.some(person => person.userId === applicantResponsible)) applicantResponsible = '';
    return [{ value: '', label: t('All responsibles') }, ...people.map(person => ({ value: person.userId, label: personLabel(person) + (person.isOwner ? ' ' + t('(owner)') : '') }))];
  }
  function applicantResponsibleLabel() {
    const found = applicantResponsibleOptions().find(option => option.value === applicantResponsible);
    return found ? found.label : t('All responsibles');
  }
  function applicantFlowHasResponsible(flowId, userId = applicantResponsible) {
    if (!userId) return true;
    const flow = flows.find(item => item.cloudId === flowId);
    if (!flow) return false;
    const ids = currentResponsibleIds(flow.responsibleIds);
    return !ids.length || ids.includes(userId);
  }

  // ---- Advanced filter of the Applicants page ------------------------------------------------------------------------------
  // A list of rows, each "type + values". The values of one row are alternatives (any of them); different rows must all hold. It only narrows what the
  // board shows (the candidates already loaded), it never changes data. Kept in memory like the search box.
  let applicantAdvanced = [];
  const FILTER_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/></svg>';
  const advTypeLabels = () => ({ job: t('Job'), responsible: t('Responsible'), stage: t('Stage'), ai: t('AI interview'), interview: t('Interview'), date: t('Application date'), applications: t('Applications'), country: t('Country of birth'), rejection: t('Rejection') });
  function advTypes() {
    const types = ['job'];
    if (hasPermission('flows')) types.push('responsible'); // the responsible people of each job are only known to people who see the job flows
    return types.concat(['stage', 'ai', 'interview', 'date', 'applications', 'country', 'rejection']);
  }
  function advOptions(type) {
    switch (type) {
      case 'job': return applicantFlowLabels.filter(flow => flow.cloudId).map(flow => ({ value: flow.cloudId, label: flow.jobTitle || t('Untitled role') }));
      case 'responsible': return people.map(person => ({ value: person.userId, label: personLabel(person) + (person.isOwner ? ' ' + t('(owner)') : '') }));
      case 'stage': return visibleApplicantStages().map(stage => ({ value: stage.key, label: stage.label }));
      case 'ai': return [
        { value: 'completed', label: t('Completed') }, { value: 'incomplete', label: t('Not completed') }, { value: 'none', label: t('No AI interview') },
        { value: 'positive', label: t('Positive impression') }, { value: 'mixed', label: t('Mixed impression') }, { value: 'negative', label: t('Negative impression') }
      ];
      case 'interview': return [
        { value: 'awaiting_schedule', label: t('Waiting to be scheduled') }, { value: 'invited', label: t('Interview invite sent') }, { value: 'confirmed', label: t('Interview confirmed') },
        { value: 'reschedule_requested', label: t('Asked for another time') }, { value: 'declined', label: t('Denied the interview') }, { value: 'waiting_results', label: t('Waiting for results') },
        { value: 'held', label: t('Interview held') }, { value: 'no_show', label: t('Candidate did not show up') }, { value: 'other', label: t('Interview finished') }, { value: 'cancelled', label: t('Interview cancelled') },
        { value: 'positive', label: t('Positive impression') }, { value: 'mixed', label: t('Mixed impression') }, { value: 'negative', label: t('Negative impression') },
        { value: 'recommended', label: t('Recommended') }, { value: 'none', label: t('No interview') }
      ];
      case 'applications': return [{ value: 'once', label: t('Applied once') }, { value: 'repeat', label: t('Applied more than once') }];
      case 'country': {
        const G = window.PathwayGeo;
        const seen = [...new Set(applicants.map(item => (item.candidate_info || {}).country).filter(value => typeof value === 'string' && value))];
        return seen.map(value => ({ value, label: G && G.countryLabel ? G.countryLabel(value) : value })).sort((a, b) => a.label.localeCompare(b.label));
      }
      case 'rejection': return [{ value: 'auto', label: t('Failed automatically (Auto-fail)') }, { value: 'manual', label: t('Moved to Failed by hand') }];
      default: return [];
    }
  }
  const advRowActive = row => (row.type === 'date' ? Boolean(row.from || row.to) : row.values.length > 0);
  // Does this candidate (a group of applications) pass one row of the filter?
  function advMatchGroup(group, row) {
    switch (row.type) {
      case 'job': return group.items.some(item => row.values.includes(item.flow_id));
      case 'responsible': return group.items.some(item => row.values.some(userId => applicantFlowHasResponsible(item.flow_id, userId)));
      case 'stage': return row.values.includes(group.status);
      case 'ai': return group.items.some(item => {
        const interview = aiInterviewFor(item.flow_id, item.candidate_email);
        return row.values.some(value => {
          if (value === 'none') return !interview;
          if (!interview) return false;
          if (value === 'completed') return interview.state === 'completed';
          if (value === 'incomplete') return interview.state !== 'completed';
          return interview.impression === value;
        });
      });
      // the interview shown for the candidate (the same one as on the card): its stage, result, impression and recommendation
      case 'interview': return group.items.some(item => { const keys = interviewFilterKeys(interviewFor(item.flow_id, item.candidate_email)); return row.values.some(value => keys.has(value)); });
      case 'date': {
        const start = row.from ? new Date(row.from + 'T00:00:00').getTime() : -Infinity;
        const end = row.to ? new Date(row.to + 'T23:59:59.999').getTime() : Infinity;
        return group.items.some(item => { const time = Date.parse(item.submitted_at); return !Number.isNaN(time) && time >= start && time <= end; });
      }
      case 'applications': return row.values.some(value => (value === 'repeat' ? group.count > 1 : group.count === 1));
      case 'country': return group.items.some(item => row.values.includes((item.candidate_info || {}).country));
      case 'rejection': {
        if (group.status !== 'failed') return false;
        const automatic = group.items.some(item => item.auto_fail_reason);
        return row.values.some(value => (value === 'auto' ? automatic : !automatic));
      }
      default: return true;
    }
  }
  const advancedMatch = group => applicantAdvanced.every(row => advMatchGroup(group, row));
  function advancedButtonHtml() {
    const count = applicantAdvanced.length;
    const label = count ? tn('{count} filter applied', '{count} filters applied', count) : t('Advanced filters');
    return `<span class="adv-filter${count ? ' is-active' : ''}"><button class="adv-filter-btn" type="button" id="applicant-advanced-open" aria-label="${label}" title="${label}">${FILTER_ICON}${count ? `<span class="adv-count">${count}</span>` : ''}</button>${count ? `<button class="adv-filter-clear" type="button" id="applicant-advanced-clear" aria-label="${t('Clear all filters')}" title="${t('Clear all filters')}">×</button>` : ''}</span>`;
  }
  function bindAdvancedFilter() {
    const slot = root.querySelector('#adv-filter-slot');
    if (!slot) return;
    slot.innerHTML = advancedButtonHtml();
    slot.querySelector('#applicant-advanced-open').addEventListener('click', () => { void openAdvancedFilter(); });
    slot.querySelector('#applicant-advanced-clear')?.addEventListener('click', () => { applicantAdvanced = []; bindAdvancedFilter(); renderApplicantBoard({ resetScroll: true }); });
  }
  async function openAdvancedFilter() {
    await refreshPeople();
    const types = advTypes();
    const labels = advTypeLabels();
    const emptyRow = type => ({ type, values: [], from: '', to: '' });
    let draft = applicantAdvanced.map(row => ({ type: row.type, values: [...row.values], from: row.from || '', to: row.to || '' }));
    const rowHtml = (row, index) => {
      const taken = new Set(draft.filter((other, position) => position !== index).map(other => other.type));
      const typeOptions = types.filter(type => type === row.type || !taken.has(type)).map(type => `<option value="${type}"${type === row.type ? ' selected' : ''}>${esc(labels[type])}</option>`).join('');
      let editor;
      if (row.type === 'date') {
        editor = `<div class="adv-dates"><label><span>${t('From')}</span><input class="text-input" type="date" data-adv-from value="${esc(row.from)}"></label><label><span>${t('To')}</span><input class="text-input" type="date" data-adv-to value="${esc(row.to)}"></label></div>`;
      } else {
        const options = advOptions(row.type);
        editor = options.length
          ? `<div class="adv-options">${options.map(option => `<label class="adv-option"><input type="checkbox" data-adv-value value="${esc(option.value)}"${row.values.includes(option.value) ? ' checked' : ''}><span>${esc(option.label)}</span></label>`).join('')}</div>`
          : `<p class="adv-empty">${t('Nothing to choose from yet.')}</p>`;
      }
      return `<div class="adv-row" data-adv-row="${index}"><div class="adv-row-head"><select class="select-input" data-adv-type aria-label="${t('Filter type')}">${typeOptions}</select><button class="adv-remove" type="button" data-adv-remove aria-label="${t('Remove filter')}" title="${t('Remove filter')}">×</button></div>${editor}</div>`;
    };
    setModal(`<div id="adv-filter-modal"><div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Applicants')}</div><h2>${t('Advanced filters')}</h2><p>${t('Combine filters to narrow the board. Several values inside one filter are alternatives; different filters must all match.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div id="adv-rows"></div><button class="btn btn-sm adv-add" type="button" id="adv-add">＋ ${t('Add filter')}</button><div class="auth-error" id="adv-error" role="alert"></div><div class="modal-actions adv-actions"><button class="btn btn-sm adv-clear-all" type="button" id="adv-clear-all">${t('Clear all')}</button><button class="btn btn-sm" type="button" data-close>${t('Cancel')}</button><button class="btn btn-sm btn-primary" type="button" id="adv-apply">${t('Apply filters')}</button></div></div>`);
    const showError = text => { const box = modalRoot.querySelector('#adv-error'); if (box) { box.textContent = text || ''; box.classList.toggle('show', Boolean(text)); } };
    const paint = () => {
      showError('');
      modalRoot.querySelector('#adv-rows').innerHTML = draft.length ? draft.map(rowHtml).join('') : `<p class="adv-hint">${t('Add a filter by clicking the button below. You can combine more than one filter.')}</p>`;
      modalRoot.querySelector('#adv-add').disabled = draft.length >= types.length;
      modalRoot.querySelectorAll('[data-adv-row]').forEach(node => {
        const index = Number(node.dataset.advRow);
        const row = draft[index];
        node.querySelector('[data-adv-type]').addEventListener('change', event => { row.type = event.target.value; row.values = []; row.from = ''; row.to = ''; paint(); });
        node.querySelector('[data-adv-remove]').addEventListener('click', () => { draft.splice(index, 1); paint(); });
        node.querySelectorAll('[data-adv-value]').forEach(box => box.addEventListener('change', () => { row.values = [...node.querySelectorAll('[data-adv-value]:checked')].map(item => item.value); }));
        node.querySelector('[data-adv-from]')?.addEventListener('input', event => { row.from = event.target.value; });
        node.querySelector('[data-adv-to]')?.addEventListener('input', event => { row.to = event.target.value; });
      });
    };
    modalRoot.querySelector('#adv-add').addEventListener('click', () => {
      const used = new Set(draft.map(row => row.type));
      const next = types.find(type => !used.has(type));
      if (next) { draft.push(emptyRow(next)); paint(); }
    });
    modalRoot.querySelector('#adv-clear-all').addEventListener('click', () => { draft = []; paint(); });
    modalRoot.querySelector('#adv-apply').addEventListener('click', () => {
      const next = draft.filter(advRowActive);
      if (next.some(row => row.type === 'date' && row.from && row.to && row.from > row.to)) { showError(t('The start date must be before the end date.')); return; }
      applicantAdvanced = next;
      closeModal();
      bindAdvancedFilter();
      renderApplicantBoard({ resetScroll: true });
    });
    paint();
  }

  // Job filter of the Applicants page: a select you can type in (the list narrows as you type; arrows + Enter also work).
  function applicantJobOptions() {
    return [{ value: '', label: t('All jobs') }, ...applicantFlowLabels.filter(flow => flow.cloudId).map(flow => ({ value: flow.cloudId, label: flow.jobTitle || t('Untitled role') }))];
  }
  function applicantJobLabel() {
    const found = applicantJobOptions().find(option => option.value === applicantFilter);
    return found ? found.label : (applicantFilter ? t('Untitled role') : t('All jobs'));
  }
  // The list of the filters of the Applicants page (jobs and responsible): a text field that narrows the list as you type, with keyboard support.
  // cfg: { inputId, listId, idPrefix, options(), value(), label(), empty, filter }. filter: true = a filter of a page, whose border takes the main
  // colour while it filters something (any value but '' = "All jobs", "All responsibles"…), so the person sees at once that the list is narrowed.
  function mountApplicantCombobox(scope, cfg, onPick) {
    const input = scope.querySelector('#' + cfg.inputId);
    const list = scope.querySelector('#' + cfg.listId);
    if (!input || !list) return { sync() {} };
    const markFilter = () => { if (cfg.filter) markFiltering(input, cfg.value()); };
    markFilter();
    let shown = [];
    let active = -1;
    const isOpen = () => !list.hidden;
    const highlight = () => {
      list.querySelectorAll('.job-combobox-option').forEach((node, index) => node.classList.toggle('is-active', index === active));
      const node = list.querySelector('.job-combobox-option.is-active');
      if (node) { input.setAttribute('aria-activedescendant', node.id); node.scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
    };
    const paint = query => {
      const needle = query.trim().toLowerCase();
      shown = cfg.options().filter(option => !needle || option.label.toLowerCase().includes(needle));
      active = needle ? (shown.length ? 0 : -1) : shown.findIndex(option => option.value === cfg.value());
      list.innerHTML = shown.length
        ? shown.map((option, index) => `<li role="option" id="${cfg.idPrefix}-${index}" class="job-combobox-option" data-index="${index}" aria-selected="${option.value === cfg.value()}">${esc(option.label)}</li>`).join('')
        : '<li class="job-combobox-empty">' + cfg.empty + '</li>';
      highlight();
    };
    const show = () => { list.hidden = false; input.setAttribute('aria-expanded', 'true'); };
    const open = () => { if (isOpen()) return; show(); input.select(); paint(''); };
    const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); input.value = cfg.label(); };
    const choose = index => { const option = shown[index]; if (!option) return; const changed = option.value !== cfg.value(); close(); if (changed) onPick(option.value); };
    const move = step => { if (!shown.length) return; active = (active + step + shown.length) % shown.length; highlight(); };
    input.addEventListener('focus', open);
    input.addEventListener('click', open);
    input.addEventListener('input', () => { if (!isOpen()) show(); paint(input.value); });
    input.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') { event.preventDefault(); if (isOpen()) move(1); else open(); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); if (isOpen()) move(-1); else open(); }
      else if (event.key === 'Enter') { if (isOpen()) { event.preventDefault(); choose(active >= 0 ? active : 0); } }
      else if (event.key === 'Escape') { if (isOpen()) { event.preventDefault(); close(); } }
      else if (event.key === 'Tab') { if (isOpen()) close(); }
    });
    input.addEventListener('blur', close);
    // mousedown (not click) so the input keeps focus and does not close the list before the choice is made
    list.addEventListener('mousedown', event => { event.preventDefault(); const node = event.target.closest('[data-index]'); if (node) choose(Number(node.dataset.index)); });
    // sync: refresh the text unless the person is typing in the field; refresh: always (right after a choice, while the field still has the focus)
    return { sync() { markFilter(); if (document.activeElement !== input) input.value = cfg.label(); }, refresh() { markFilter(); input.value = cfg.label(); } };
  }
  /** A page filter that is not on its "all" value ('') gets the class is-filtering (primary border, styles.css). */
  function markFiltering(field, value) { if (field) field.classList.toggle('is-filtering', String(value ?? '') !== ''); }
  function mountApplicantJobCombobox(scope, onPick) {
    return mountApplicantCombobox(scope, { inputId: 'applicant-flow-filter', listId: 'applicant-job-list', idPrefix: 'applicant-job-opt', options: applicantJobOptions, value: () => applicantFilter, label: applicantJobLabel, empty: t('No jobs match'), filter: true }, onPick);
  }
  function mountApplicantResponsibleCombobox(scope, onPick) {
    return mountApplicantCombobox(scope, { inputId: 'applicant-responsible-filter', listId: 'applicant-responsible-list', idPrefix: 'applicant-responsible-opt', options: applicantResponsibleOptions, value: () => applicantResponsible, label: applicantResponsibleLabel, empty: t('No people match'), filter: true }, onPick);
  }

  // Puts our list (the one of the job filter) in place of a native select. The select is only hidden: its options, value, hidden, disabled and title are
  // mirrored, and choosing an item sets the select and fires its `change` event, so the code that already used the select keeps working as it was.
  let upgradedSelectCount = 0;
  // options.search: the person can type to narrow a long list (the time zones); options.empty is the text when nothing matches;
  // options.filter: it is a filter of a page (primary border while it is not on its "all" option, whose value is '').
  function upgradeSelect(select, options = {}) {
    if (!select || select.dataset.upgraded) return null;
    select.dataset.upgraded = '1';
    select.classList.add('is-upgraded');
    const id = 'select-combobox-' + (++upgradedSelectCount);
    const wrap = document.createElement('div');
    wrap.className = 'job-combobox select-combobox';
    wrap.innerHTML = `<input id="${id}" class="applicants-filter" type="text" readonly role="combobox" aria-expanded="false" aria-controls="${id}-list" aria-autocomplete="list" autocomplete="off" spellcheck="false"><span class="job-combobox-chevron" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7.5 10 13l5.5-5.5"/></svg></span><ul class="job-combobox-list" id="${id}-list" role="listbox" hidden></ul>`;
    select.insertAdjacentElement('afterend', wrap);
    const input = wrap.querySelector('input');
    const list = wrap.querySelector('ul');
    input.setAttribute('aria-label', select.getAttribute('aria-label') || '');
    if (options.search) input.readOnly = false;
    const choices = () => [...select.options].map(option => ({ value: option.value, label: option.textContent }));
    const current = () => { const option = select.options[select.selectedIndex]; return option ? option.textContent : ''; };
    const box = mountApplicantCombobox(wrap, { inputId: id, listId: id + '-list', idPrefix: id + '-opt', options: choices, value: () => select.value, label: current, empty: options.empty || '', filter: Boolean(options.filter) },
      value => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); box.refresh(); });
    const sync = () => {
      wrap.hidden = select.hidden;
      input.disabled = select.disabled;
      input.title = select.title || '';
      box.sync();
    };
    new MutationObserver(sync).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'title'] });
    select.addEventListener('change', sync);
    wrap.addEventListener('pointerenter', sync);
    sync();
    return { sync };
  }

  // The open board follows what happened meanwhile (workflow rules, teammates, new candidates): it reloads when the person comes back to the
  // browser tab. Never while a card is being dragged or saved, a window is open or candidates are being selected.
  const BOARD_REFRESH_MS = 15000;
  let boardLoadedAt = 0;
  let boardSaves = 0;
  let boardSaveCount = 0; // a move saved while the list was on its way makes that list old
  async function savingBoard(request) { boardSaves++; boardSaveCount++; try { return await request; } finally { boardSaves--; } }
  const boardIsBusy = () => Boolean(boardSaves || selectMode || modalRoot.innerHTML || root.querySelector('.applicant-card.dragging'));
  async function refreshOpenBoard() {
    if (document.visibilityState !== 'visible' || !workspace || !root.querySelector('.applicants-page .kanban-board') || boardIsBusy() || Date.now() - boardLoadedAt < BOARD_REFRESH_MS) return;
    boardLoadedAt = Date.now();
    const asked = { workspace: workspace.id, filter: applicantFilter, saves: boardSaveCount, list: applicants };
    try {
      const loaded = await loadBoardData();
      if (!workspace || workspace.id !== asked.workspace || applicantFilter !== asked.filter || applicants !== asked.list || boardSaveCount !== asked.saves || !root.querySelector('.applicants-page') || boardIsBusy()) { boardLoadedAt = 0; return; }
      applyBoardData(loaded);
      renderApplicantBoard();
    } catch (error) { /* the board on screen stays; Refresh is still there */ }
  }
  document.addEventListener('visibilitychange', () => { void refreshOpenBoard(); });
  const loadBoardData = () => Promise.all([
    window.PathwayBackend.listApplicants(workspace.id, applicantFilter),
    window.PathwayBackend.getBoardConfig(workspace.id).catch(() => null),
    window.PathwayBackend.listAiInterviews(workspace.id, applicantFilter).catch(() => null),
    window.PathwayBackend.listCandidateInterviews(workspace.id, applicantFilter).catch(() => null),
    window.PathwayBackend.listResumeMatches(workspace.id, applicantFilter).catch(() => null),
    window.PathwayBackend.listCultureTests(workspace.id, applicantFilter).catch(() => null),
    window.PathwayBackend.listBehaviorTests(workspace.id, applicantFilter).catch(() => null),
    window.PathwayBackend.listReferredCandidates(workspace.id, applicantFilter).catch(() => null)
  ]);
  function applyBoardData([loadedApplicants, loadedBoardConfig, loadedInterviews, loadedHumanInterviews, loadedMatches, loadedCulture, loadedBehavior, loadedReferrals]) {
    boardLoadedAt = Date.now();
    applicants = loadedApplicants;
    if (loadedMatches) setResumeMatches(loadedMatches);
    if (loadedCulture) setCultureTests(loadedCulture);
    if (loadedBehavior) setBehaviorTests(loadedBehavior);
    if (loadedReferrals) referredSet = new Set(loadedReferrals.map(row => referralKey(row.flowId, row.email)));
    if (loadedBoardConfig) boardConfig = loadedBoardConfig;
    if (loadedInterviews) setAiInterviews(loadedInterviews);
    if (loadedHumanInterviews) setInterviews(loadedHumanInterviews);
  }

  async function renderApplicants() {
    if (!hasPermission('applicants')) return renderAccessMessage('applicants');
    setRoute('applicants');
    currentId = null; selectedId = null;
    applicantFlowLabels = flows;
    flowResponsiblesCache.clear();
    if (!root.querySelector('.applicants-page')) { selectMode = false; selectedCandidates.clear(); } // coming from another page: start in the normal view
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body is-board">${renderSidebar('applicants')}<main class="applicants-page"><div class="applicants-heading"><div><h1>${t('Applicants')}</h1><p>${t('Review applications and move candidates through your hiring stages.')}</p></div><div class="applicants-tools"><input id="applicant-search" class="applicants-search" type="search" placeholder="${t('Search applicants')}" value="${esc(applicantSearch)}" aria-label="${t('Search applicants')}">${hasPermission('flows') ? `<div class="job-combobox"><input id="applicant-responsible-filter" class="applicants-filter" type="text" role="combobox" aria-expanded="false" aria-controls="applicant-responsible-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" aria-label="${t('Filter by responsible')}" placeholder="${t('Search people')}" value="${esc(applicantResponsibleLabel())}"><span class="job-combobox-chevron" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7.5 10 13l5.5-5.5"/></svg></span><ul class="job-combobox-list" id="applicant-responsible-list" role="listbox" aria-label="${t('People')}" hidden></ul></div>` : ''}<div class="job-combobox"><input id="applicant-flow-filter" class="applicants-filter" type="text" role="combobox" aria-expanded="false" aria-controls="applicant-job-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" aria-label="${t('Filter applicants by job')}" placeholder="${t('Search jobs')}" value="${esc(applicantJobLabel())}"><span class="job-combobox-chevron" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7.5 10 13l5.5-5.5"/></svg></span><ul class="job-combobox-list" id="applicant-job-list" role="listbox" aria-label="${t('Jobs')}" hidden></ul></div><button class="btn btn-sm" id="refresh-applicants" title="${t('Refresh applicants')}">↻ ${t('Refresh')}</button><button class="btn btn-sm select-toggle${selectMode ? ' is-active' : ''}" type="button" id="applicant-select-toggle" aria-pressed="${selectMode}">${selectMode ? t('Cancel selection') : t('Select')}</button>${hasPermission('customize_stages') ? `<button class="btn btn-sm" type="button" id="customize-stages">${t('Customize')}</button>` : ''}<span id="adv-filter-slot" class="adv-filter-slot"></span></div></div><div id="applicants-content"><div class="loading-card"><span>${t('Loading applicants…')}</span></div></div></main></div></div>`;
    bindSidebar();
    bindPlanControl();
    
    bindAdvancedFilter();
    root.querySelector('#applicant-select-toggle').addEventListener('click', () => setSelectMode(!selectMode));
    const jobCombobox = mountApplicantJobCombobox(root, value => { applicantFilter = value; void renderApplicants(); });
    root.querySelector('#applicant-search').addEventListener('input', event => {
      applicantSearch = event.target.value;
      renderApplicantBoard({ resetScroll: true });
    });
    const responsibleCombobox = mountApplicantResponsibleCombobox(root, value => { applicantResponsible = value; responsibleCombobox.refresh(); renderApplicantBoard({ resetScroll: true }); });
    void refreshPeople().then(() => responsibleCombobox.sync());
    root.querySelector('#refresh-applicants').addEventListener('click', () => { void renderApplicants(); });
    try {
      if (!hasPermission('flows')) {
        applicantFlowLabels = await window.PathwayBackend.listApplicantFlowLabels();
        if (!root.querySelector('.applicants-page')) return;
        jobCombobox.sync();
      }
      applyBoardData(await loadBoardData());
      if (!root.querySelector('.applicants-page')) return;
      renderApplicantBoard();
      if (pendingCandidateOpen) {
        const target = pendingCandidateOpen; pendingCandidateOpen = null;
        const match = applicants.find(item => item.flow_id === target.flowId && String(item.candidate_email || '').trim().toLowerCase() === target.email);
        if (match) showApplicantDetails(match.id);
      }
      if (applicantFilter) markFlowSeen(applicantFilter);
      else if (!applicantSearch.trim() && applicants.length < APPLICANT_LIST_LIMIT) markAllFlowsSeen();
    } catch (error) {
      const content = root.querySelector('#applicants-content');
      if (content) content.innerHTML = `<div class="auth-error show" role="alert">${esc(t('Could not load applicants: {reason}', { reason: error.message || t('check your connection and try again') }))}</div>`;
    }
  }

  // ---- Interviews page: every scheduled human interview of the workspace (not the Interview column of the board) ----------------------
  // A list with search, job / responsible / status filters and an Upcoming-Past-All switch. The windows to edit, finalize and the cancel
  // flow are the same ones the candidate's Interview tab uses; after any change the page only reloads itself. The calendar views come on top of this list.
  let ivRows = [];
  let ivScope = 'upcoming';
  let ivSearch = '';
  let ivJob = '';
  let ivResponsible = '';
  let ivStatus = '';
  let ivShown = 50;
  let ivConfirmId = '';
  let ivRequestId = 0;
  const IV_PAGE_SIZE = 50;
  const IV_CHEVRON = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7.5 10 13l5.5-5.5"/></svg>';
  const ivComboboxHtml = (id, label, placeholder) => '<div class="job-combobox"><input id="' + id + '" class="applicants-filter" type="text" role="combobox" aria-expanded="false" aria-controls="' + id + '-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" aria-label="' + esc(label) + '" placeholder="' + esc(placeholder) + '"><span class="job-combobox-chevron" aria-hidden="true">' + IV_CHEVRON + '</span><ul class="job-combobox-list" id="' + id + '-list" role="listbox" aria-label="' + esc(label) + '" hidden></ul></div>';
  const ivStatusOptions = () => [
    { value: '', label: t('All statuses') }, { value: 'invited', label: t('Interview invite sent') }, { value: 'confirmed', label: t('Interview confirmed') },
    { value: 'reschedule_requested', label: t('Asked for another time') }, { value: 'declined', label: t('Denied the interview') }, { value: 'waiting_results', label: t('Waiting for results') },
    { value: 'held', label: t('Interview held') }, { value: 'no_show', label: t('Candidate did not show up') }, { value: 'other', label: t('Interview finished') }, { value: 'cancelled', label: t('Interview cancelled') }
  ];
  const ivJobOptions = () => [{ value: '', label: t('All jobs') }, ...applicantFlowLabels.filter(flow => flow.cloudId).map(flow => ({ value: flow.cloudId, label: flow.jobTitle || t('Untitled role') }))];
  const ivResponsibleOptions = () => [{ value: '', label: t('All responsibles') }, ...people.map(person => ({ value: person.userId, label: personLabel(person) + (person.isOwner ? ' ' + t('(owner)') : '') }))];
  const ivLabelOf = (options, value, fallback) => { const found = options().find(option => option.value === value); return found ? found.label : fallback; };
  const ivJobTitle = flowId => { const flow = flows.find(item => item.cloudId === flowId) || applicantFlowLabels.find(item => item.cloudId === flowId); return (flow && flow.jobTitle) || t('Untitled role'); };
  const ivName = row => interviewNames.get(row.flowId + '|' + row.email) || row.email;
  // Who is responsible: the people chosen for the interview; when none, the job's people; when none either, everybody on the team.
  function ivResponsibleIds(row) {
    if (row.responsibleIds && row.responsibleIds.length) return row.responsibleIds;
    const flow = flows.find(item => item.cloudId === row.flowId);
    return flow ? currentResponsibleIds(flow.responsibleIds) : [];
  }
  function ivResponsibleText(row) {
    const ids = ivResponsibleIds(row);
    if (!ids.length) return t('All team members');
    return ids.map(id => { const person = people.find(item => item.userId === id); return person ? personLabel(person) : t('A teammate'); }).join(', ');
  }
  // The rows this page lists: scheduled ones only (an interview still waiting to be scheduled has no date; it lives in the Interview column).
  const ivScheduled = () => ivRows.filter(row => row.state !== 'awaiting_schedule' && row.startsAt);
  function ivMatches(row) {
    if (ivJob && row.flowId !== ivJob) return false;
    if (ivResponsible && !(row.responsibleIds && row.responsibleIds.length ? row.responsibleIds.includes(ivResponsible) : applicantFlowHasResponsible(row.flowId, ivResponsible))) return false;
    if (ivStatus && !interviewFilterKeys(row).has(ivStatus)) return false;
    const needle = ivSearch.trim().toLowerCase();
    if (needle && !(ivName(row) + ' ' + row.email + ' ' + ivJobTitle(row.flowId) + ' ' + ivResponsibleText(row)).toLowerCase().includes(needle)) return false;
    return true;
  }
  // Upcoming: still to happen, or started less than 5 minutes ago (owner, 2026-11-26: people are often a few minutes late, so the interview
  // stays in Upcoming for 5 minutes after its start). Past: everything that started 5 minutes ago or more, including what waits for a result.
  const IV_UPCOMING_GRACE_MS = 5 * 60000;
  const ivIsPast = row => Boolean(row && row.startsAt && new Date(row.startsAt).getTime() + IV_UPCOMING_GRACE_MS <= Date.now());
  const ivInScope = row => ivScope === 'all' || (ivScope === 'upcoming' ? !ivIsPast(row) : ivIsPast(row));
  function ivVisibleRows() {
    const rows = ivScheduled().filter(row => ivInScope(row) && ivMatches(row));
    return rows.sort((a, b) => (ivScope === 'upcoming' ? 1 : -1) * (new Date(a.startsAt) - new Date(b.startsAt)));
  }
  /** The three-dots menu of a row: every action of the interview inside a popover (the green "Finalize" button, when it applies, stays outside). */
  function ivMenuHtml(row, items) {
    const id = 'iv-menu-' + row.id;
    return '<div class="iv-menu"><button type="button" class="iv-menu-btn" data-ivp-menu="' + esc(row.id) + '" aria-haspopup="menu" aria-expanded="false" aria-controls="' + esc(id) + '" aria-label="' + esc(t('More actions')) + '" title="' + esc(t('More actions')) + '">⋯</button>'
      + '<div class="iv-menu-panel" id="' + esc(id) + '" role="menu" hidden>' + items.map(([action, label, extra, off]) => '<button type="button" role="menuitem" class="iv-menu-item' + extra + '" data-ivp-action="' + action + '" data-ivp-id="' + esc(row.id) + '"' + off + '>' + esc(label) + '</button>').join('') + '</div></div>';
  }
  const ivCloseMenus = host => (host || root).querySelectorAll('.iv-menu-btn[aria-expanded="true"]').forEach(button => { button.setAttribute('aria-expanded', 'false'); const panel = button.nextElementSibling; if (panel) panel.hidden = true; });
  function ivRowHtml(row) {
    const tag = interviewTag(row) || ['Interview', 'wait'];
    const year = new Date(row.startsAt).getFullYear() !== new Date().getFullYear();
    const day = interviewWhen(row, { weekday: 'short', month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });
    const time = interviewWhen(row, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) + (row.durationMinutes ? ' · ' + tn('{count} minute', '{count} minutes', row.durationMinutes) : '');
    const started = interviewStarted(row);
    const waiting = interviewAwaitingResult(row);
    const on = INTERVIEW_ON.includes(row.state);
    const locked = workspaceIsFree() ? ' disabled' : '';
    const btn = (action, label, extra = '', off = '') => '<button type="button" class="btn btn-sm' + (extra ? ' ' + extra : '') + '" data-ivp-action="' + action + '" data-ivp-id="' + esc(row.id) + '"' + off + '>' + esc(label) + '</button>';
    const actions = ivConfirmId === row.id
      ? '<span class="ai-confirm">' + t('Cancel this interview?') + ' ' + btn('cancel-yes', t('Yes, cancel'), 'btn-danger') + btn('cancel-no', t('Keep it')) + '</span>'
      : (waiting ? btn('finalize', t('Finalize interview'), 'btn-primary', locked) : '') + ivMenuHtml(row, [
        interviewJoinable(row) ? ['join', t('Join meeting'), '', ''] : null,
        interviewResendable(row) ? ['resend', interviewResendLabel(row), '', locked] : null,
        on && !interviewRoomOpened(row) ? ['edit', t('Edit interview'), '', locked] : null,
        on ? ['responsibles', t('Change responsible'), '', locked] : null,
        on && !started && !waiting && !interviewRoomOpened(row) ? ['cancel', t('Cancel interview'), ' is-danger', locked] : null,
        ['open', t('Open candidate'), '', '']
      ].filter(Boolean));
    return '<article class="iv-row" data-ivp-row="' + esc(row.id) + '">'
      + '<div class="iv-when"><strong>' + esc(day) + '</strong><span>' + esc(time) + '</span>' + (row.kind ? '<span class="iv-format">' + (row.kind === 'online' ? t('Online') : t('In person')) + '</span>' : '') + '</div>'
      + '<div class="iv-who"><strong>' + esc(ivName(row)) + '</strong><span>' + esc(ivJobTitle(row.flowId)) + '</span></div>'
      + '<div class="iv-status"><span class="iv-chip ai-tone-' + tag[1] + '"><span class="iv-chip-icon">' + INTERVIEW_ICON + '</span>' + esc(t(tag[0])) + '</span>' + interviewBadges(row) + '</div>'
      + '<div class="iv-resp"><span class="iv-label">' + t('Responsible') + '</span><span>' + esc(ivResponsibleText(row)) + '</span></div>'
      + '<div class="iv-actions">' + actions + '</div></article>';
  }
  function renderInterviewsList() {
    const host = root.querySelector('#interviews-content');
    if (!host) return;
    const rows = ivVisibleRows();
    const shown = rows.slice(0, ivShown);
    const none = !ivScheduled().length ? t('No interviews are scheduled yet. Schedule one from the Interview column of the Applicants board.') : t('No interviews match your filters.');
    host.innerHTML = (workspaceIsFree() ? '<p class="iv-note">' + t('You can see the interviews, but scheduling, editing and finalizing need an active plan.') + '</p>' : '')
      + '<div class="iv-count">' + tn('{count} interview', '{count} interviews', rows.length) + '</div>'
      + (rows.length ? '<div class="iv-list">' + shown.map(ivRowHtml).join('') + '</div>' + (rows.length > shown.length ? '<div class="iv-more"><button type="button" class="btn btn-sm" data-ivp-action="more">' + t('Show more') + '</button></div>' : '') : '<div class="iv-empty">' + none + '</div>');
  }
  // ---- the calendar views (Day, Week, Month) of the same filtered interviews; the clock is the viewer's own (see interviews-calendar.js) ----
  let ivView = 'list';
  let ivAnchor = new Date();
  const IV_HOUR_PX = 52;
  const ivCal = () => window.PathwayInterviewsCalendar;
  const ivFmt = (date, options) => window.PathwayI18n.formatDate(date, options);
  const ivClock = date => ivFmt(date, { hour: 'numeric', minute: '2-digit' });
  const ivCalEvents = () => ivScheduled().filter(ivMatches).map(row => { const start = new Date(row.startsAt); return { id: row.id, row, start, end: new Date(start.getTime() + (row.durationMinutes || 30) * 60000) }; });
  const ivTagOf = row => interviewTag(row) || ['Interview', 'wait'];
  function ivNavTitle(events) {
    if (ivView === 'day') return ivFmt(ivAnchor, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    if (ivView === 'week') { const days = ivCal().weekDays(ivAnchor, events); return ivFmt(days[0], { month: 'short', day: 'numeric' }) + ' – ' + ivFmt(days[days.length - 1], { month: 'short', day: 'numeric', year: 'numeric' }); }
    return ivFmt(ivAnchor, { month: 'long', year: 'numeric' });
  }
  function ivNavigate(kind) {
    if (kind === 'today') { ivAnchor = new Date(); return; }
    const step = kind === 'next' ? 1 : -1;
    if (ivView === 'day') ivAnchor = ivCal().stepDay(ivAnchor, step, ivCalEvents());
    else if (ivView === 'week') ivAnchor = ivCal().addDays(ivAnchor, 7 * step);
    else ivAnchor = new Date(ivAnchor.getFullYear(), ivAnchor.getMonth() + step, 1);
  }
  function renderInterviewsScope() {
    const host = root.querySelector('#iv-toolbar');
    if (!host) return;
    const group = (label, items, attr, current) => '<div class="iv-scope" role="group" aria-label="' + esc(label) + '">' + items.map(([key, text]) => '<button type="button" class="iv-scope-btn' + (current === key ? ' is-active' : '') + '" ' + attr + '="' + key + '" aria-pressed="' + (current === key) + '">' + esc(text) + '</button>').join('') + '</div>';
    const views = group(t('Calendar view'), [['list', t('List')], ['day', t('Day')], ['week', t('Week')], ['month', t('Month')]], 'data-ivp-view', ivView);
    const second = ivView === 'list'
      ? group(t('Which interviews'), [['upcoming', t('Upcoming')], ['past', t('Past')], ['all', t('All')]], 'data-ivp-scope', ivScope)
      : '<div class="iv-nav"><button type="button" class="btn btn-sm" data-ivp-nav="today">' + t('Today') + '</button><button type="button" class="iv-nav-btn" data-ivp-nav="prev" aria-label="' + t('Previous') + '">‹</button><button type="button" class="iv-nav-btn" data-ivp-nav="next" aria-label="' + t('Next') + '">›</button><strong class="iv-nav-title">' + esc(ivNavTitle(ivCalEvents())) + '</strong></div>';
    const waitingCount = ivScheduled().filter(row => interviewAwaitingResult(row) && ivIsPast(row)).length; // the same rows the alert opens in Past
    const alert = waitingCount ? '<button type="button" class="iv-alert" data-ivp-waiting="1" title="' + esc(t('Show them')) + '"><span aria-hidden="true">!</span>' + esc(tn('{count} interview waiting for results', '{count} interviews waiting for results', waitingCount)) + '</button>' : '';
    host.innerHTML = views + second + alert;
  }
  function ivEventButton(ev, style, wide, tall) {
    const tag = ivTagOf(ev.row);
    const title = ivClock(ev.start) + ' · ' + ivName(ev.row) + ' · ' + ivJobTitle(ev.row.flowId) + ' · ' + t(tag[0]);
    return '<button type="button" class="iv-ev ai-tone-' + tag[1] + (wide ? ' is-wide' : '') + (wide && tall ? ' is-tall' : '') + (ev.row.state === 'cancelled' ? ' is-cancelled' : '') + '" data-ivp-ev="' + esc(ev.id) + '" style="' + style + '" title="' + esc(title) + '"><span>' + esc(ivName(ev.row)) + '</span><strong>' + esc(ivClock(ev.start)) + '</strong><em>' + esc(ivJobTitle(ev.row.flowId)) + '</em></button>';
  }
  function ivTimeGrid(days, events) {
    const Cal = ivCal();
    const byDay = Cal.eventsByDay(events);
    const range = Cal.hourRange(events.filter(ev => days.some(day => Cal.sameDay(day, ev.start))));
    const now = new Date();
    const hours = [];
    for (let hour = range.from; hour < range.to; hour++) hours.push(hour);
    const height = (range.to - range.from) * IV_HOUR_PX;
    const gridColumns = 'grid-template-columns:' + (window.matchMedia('(max-width:760px)').matches ? 40 : 54) + 'px repeat(' + days.length + ',minmax(0,1fr))';
    const head = '<div class="iv-cal-head" style="' + gridColumns + '"><div></div>' + days.map(day => '<button type="button" class="iv-cal-dayhead' + (Cal.sameDay(day, now) ? ' is-today' : '') + '" data-ivp-day="' + Cal.dayKey(day) + '"><span>' + esc(ivFmt(day, { weekday: 'short' })) + '</span><strong>' + day.getDate() + '</strong></button>').join('') + '</div>';
    const labels = '<div class="iv-cal-hours">' + hours.map(hour => '<span style="height:' + IV_HOUR_PX + 'px">' + esc(ivFmt(new Date(2000, 0, 1, hour), { hour: 'numeric' })) + '</span>').join('') + '</div>';
    const columns = days.map(day => {
      // In the week many interviews at the same time would be too narrow to read: three lanes at most, and a "+N" that opens the day.
      const maxLanes = days.length > 1 ? 2 : 6;
      const hidden = new Map();
      const items = Cal.layoutDay(byDay.get(Cal.dayKey(day)) || []).map(item => {
        // a crowded group keeps one lane's width free for the "+N" button
        const crowded = item.lanes > maxLanes;
        if (item.lane >= (crowded ? maxLanes - 1 : item.lanes)) { const entry = hidden.get(item.group) || { count: 0, from: item.from }; entry.count++; entry.from = Math.min(entry.from, item.from); hidden.set(item.group, entry); return ''; }
        const width = 100 / (crowded ? maxLanes : item.lanes);
        return ivEventButton(item.event, 'top:' + ((item.from - range.from * 60) / 60 * IV_HOUR_PX) + 'px;height:' + Math.max(24, (item.to - item.from) / 60 * IV_HOUR_PX - 2) + 'px;left:' + (item.lane * width) + '%;width:calc(' + width + '% - 3px)', days.length === 1, (item.to - item.from) / 60 * IV_HOUR_PX - 2 >= 38);
      }).join('') + [...hidden.values()].map(entry => '<button type="button" class="iv-ev-more" data-ivp-day="' + Cal.dayKey(day) + '" style="top:' + ((entry.from - range.from * 60) / 60 * IV_HOUR_PX) + 'px;width:calc(' + (100 / maxLanes) + '% - 6px)">' + esc(tn('+{count} more', '+{count} more', entry.count)) + '</button>').join('');
      const minute = now.getHours() * 60 + now.getMinutes();
      const line = Cal.sameDay(day, now) && minute >= range.from * 60 && minute <= range.to * 60 ? '<div class="iv-cal-now" style="top:' + ((minute - range.from * 60) / 60 * IV_HOUR_PX) + 'px"></div>' : '';
      return '<div class="iv-cal-col' + (Cal.sameDay(day, now) ? ' is-today' : '') + '" style="height:' + height + 'px">' + items + line + '</div>';
    }).join('');
    const any = days.some(day => (byDay.get(Cal.dayKey(day)) || []).length);
    return '<div class="iv-cal">' + head + '<div class="iv-cal-body" style="' + gridColumns + '">' + labels + columns + '</div>' + (any ? '' : '<p class="iv-cal-empty">' + t('No interviews in this period.') + '</p>') + '</div>';
  }
  function ivMonthGrid(events) {
    const Cal = ivCal();
    const grid = Cal.monthGrid(ivAnchor, events);
    const byDay = Cal.eventsByDay(events);
    const now = new Date();
    const head = grid.columns.map(index => '<div class="iv-month-head">' + esc(ivFmt(new Date(2024, 0, 1 + index), { weekday: 'short' })) + '</div>').join('');
    const cells = grid.weeks.map(week => week.map(day => {
      const key = Cal.dayKey(day);
      const list = byDay.get(key) || [];
      const more = list.length - 3;
      const chips = list.slice(0, 3).map(ev => '<button type="button" class="iv-chip-ev ai-tone-' + ivTagOf(ev.row)[1] + (ev.row.state === 'cancelled' ? ' is-cancelled' : '') + '" data-ivp-ev="' + esc(ev.id) + '" title="' + esc(ivClock(ev.start) + ' · ' + ivName(ev.row) + ' · ' + ivJobTitle(ev.row.flowId) + ' · ' + t(ivTagOf(ev.row)[0])) + '"><time>' + esc(ivClock(ev.start)) + '</time> ' + esc(ivName(ev.row)) + '</button>').join('');
      return '<div class="iv-month-cell' + (day.getMonth() !== grid.month ? ' is-other' : '') + (Cal.sameDay(day, now) ? ' is-today' : '') + '"><button type="button" class="iv-month-num" data-ivp-day="' + key + '">' + day.getDate() + '</button>' + chips + (more > 0 ? '<button type="button" class="iv-month-more" data-ivp-day="' + key + '">' + esc(tn('+{count} more', '+{count} more', more)) + '</button>' : '') + '</div>';
    }).join('')).join('');
    return '<div class="iv-month" style="grid-template-columns:repeat(' + grid.columns.length + ',minmax(0,1fr))">' + head + cells + '</div>';
  }
  // The body under the toolbar: the list, or one of the calendar views.
  function renderInterviewsBody() {
    renderInterviewsScope();
    if (ivView === 'list') { renderInterviewsList(); return; }
    const host = root.querySelector('#interviews-content');
    if (!host) return;
    const events = ivCalEvents();
    const grid = ivView === 'month' ? ivMonthGrid(events) : ivTimeGrid(ivView === 'day' ? [ivCal().startOfDay(ivAnchor)] : ivCal().weekDays(ivAnchor, events), events);
    host.innerHTML = (workspaceIsFree() ? '<p class="iv-note">' + t('You can see the interviews, but scheduling, editing and finalizing need an active plan.') + '</p>' : '') + grid;
  }
  // What the list buttons and the details window both do.
  function ivOpenCandidate(row) { pendingCandidateOpen = { flowId: row.flowId, email: row.email }; pendingOpenInterviewTab = true; applicantFilter = row.flowId; applicantSearch = ''; void renderApplicants(); }
  async function ivResendInterview(row) {
    try { interviewResendToast(await window.PathwayBackend.resendInterview(row.id)); }
    catch (failure) { showToast(failure.message || t('Something went wrong. Try again.')); }
  }
  async function ivCancelInterview(row) {
    try {
      const result = await window.PathwayBackend.cancelInterview(row.id);
      showToast(result.emailSent === false ? t(result.warning || 'The interview was cancelled, but the e-mail could not be sent.') : t('Interview cancelled.'));
    } catch (failure) { showToast(failure.message || t('Something went wrong. Try again.')); }
  }
  // The window of one interview (opened from the calendar): everything about it and the same actions as the list.
  /** A small window to change who is responsible for ONE interview (the same field and the same server action as the Interview tab); nothing is sent to the candidate. */
  function openInterviewResponsiblesModal(row) {
    let chosen = ivResponsibleIds(row).slice();
    setLayer('<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">' + t('Interview') + '</div><h2>' + t('Change responsible') + '</h2><p>' + esc(ivName(row)) + ' · ' + esc(ivJobTitle(row.flowId)) + '</p></div><button class="modal-x" data-close aria-label="' + t('Close') + '">×</button></div>'
      + '<div class="field-group"><span class="form-label" id="iv-resp-modal-label">' + t('Responsible for the interview') + '</span><div id="iv-resp-modal"></div><p class="team-permission-hint">' + t('They are told when the candidate answers.') + '</p></div>'
      + '<div class="auth-error" id="iv-resp-modal-error" role="alert" hidden></div>'
      + '<div class="modal-actions"><button class="btn" type="button" data-close>' + t('Cancel') + '</button><button class="btn btn-primary" type="button" id="iv-resp-modal-save">' + t('Save') + '</button></div>');
    const layer = modalRoot.querySelector('#modal-layer');
    mountResponsibleField(layer.querySelector('#iv-resp-modal'), 'iv-resp-modal-label', () => chosen, ids => { chosen = ids; });
    const save = layer.querySelector('#iv-resp-modal-save');
    const error = layer.querySelector('#iv-resp-modal-error');
    save.addEventListener('click', async () => {
      error.hidden = true;
      save.disabled = true; save.textContent = t('Saving…');
      try {
        await window.PathwayBackend.setInterviewResponsibles(row.id, currentResponsibleIds(chosen));
        showToast(t('Responsible people updated.'));
        closeLayer();
        void loadInterviewsPage();
      } catch (failure) {
        save.disabled = false; save.textContent = t('Save');
        error.textContent = failure.message || t('Something went wrong. Please try again.'); error.hidden = false;
      }
    });
  }
  function openInterviewDetails(row) {
    const tag = ivTagOf(row);
    const info = (label, value, extra = '') => value ? '<div class="applicant-info-item' + extra + '"><span>' + esc(label) + '</span><strong>' + value + '</strong></div>' : '';
    const reasons = { held: t('The interview was held'), no_show: t('The candidate did not show up'), other: t('Other') };
    const started = interviewStarted(row);
    const waiting = interviewAwaitingResult(row);
    const on = INTERVIEW_ON.includes(row.state);
    const locked = workspaceIsFree() ? ' disabled' : '';
    const btn = (action, label, extra = '', off = '') => '<button type="button" class="btn' + (extra ? ' ' + extra : '') + '" data-ivd="' + action + '"' + off + '>' + esc(label) + '</button>';
    // One row of buttons (owner, 2026-11-27: seven buttons were too many, and the first redesign broke into two rows): a Close button on
    // the left, the main actions on the right (Join meeting; Finalize, green, once the time has passed). The secondary actions are in a
    // vertical three-dots menu at the top right, where the × usually is (Cancel last, red, after a line). "Open candidate" is a link next to the job under the name; the team link is one short line with a
    // Copy link button instead of the whole address.
    const menuItem = (action, label, extra = '', off = '') => '<button type="button" role="menuitem" class="iv-menu-item' + extra + '" data-ivd="' + action + '"' + off + '>' + esc(label) + '</button>';
    const menuItems = (interviewResendable(row) ? menuItem('resend', interviewResendLabel(row), '', locked) : '') + (on && !interviewRoomOpened(row) ? menuItem('edit', t('Edit interview'), '', locked) : '') + (on ? menuItem('responsibles', t('Change responsible'), '', locked) : '')
      + (on && !started && !interviewRoomOpened(row) ? '<div class="iv-menu-sep" role="separator"></div>' + menuItem('cancel', t('Cancel interview'), ' is-danger', locked) : '');
    const menu = menuItems ? '<div class="iv-menu iv-detail-menu"><button type="button" class="iv-menu-btn" data-ivd-menu aria-haspopup="menu" aria-expanded="false" aria-controls="iv-detail-menu" aria-label="' + esc(t('More actions')) + '" title="' + esc(t('More actions')) + '">⋮</button><div class="iv-menu-panel" id="iv-detail-menu" role="menu" hidden>' + menuItems + '</div></div>' : '';
    const actions = btn('close', t('Close'), 'iv-detail-close') + (interviewJoinable(row) ? btn('join', t('Join meeting'), waiting ? '' : 'btn-primary') : '') + (waiting ? btn('finalize', t('Finalize interview'), 'btn-primary', locked) : '');
    const result = row.state === 'finished' && row.resultAt
      ? '<div class="applicant-info-grid">' + info(t('What happened'), esc(reasons[row.resultReason] || '')) + (row.resultImpression ? info(t('Impression'), aiImpressionLabelled(row.resultImpression)) : '') + (row.resultRecommended === null ? '' : info(t('Recommended'), row.resultRecommended ? t('Yes') : t('No'))) + '</div>' + (row.resultNotes ? '<div class="ai-note"><strong>' + t('Notes') + '</strong> ' + esc(row.resultNotes).replace(/\n/g, '<br>') + '</div>' : '')
      : '';
    setLayer('<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">' + t('Interview') + '</div><h2>' + esc(ivName(row)) + '</h2><p>' + esc(ivJobTitle(row.flowId)) + ' · <button type="button" class="company-link-btn iv-detail-open" data-ivd="open">' + esc(t('Open candidate')) + '</button></p></div>' + menu + '</div>'
      + '<div class="iv-detail"><div class="iv-status"><span class="iv-chip ai-tone-' + tag[1] + '"><span class="iv-chip-icon">' + INTERVIEW_ICON + '</span>' + esc(t(tag[0])) + '</span>' + interviewBadges(row) + '</div>'
      + '<div class="applicant-info-grid">' + info(t('When'), esc(interviewWhen(row, { dateStyle: 'full', timeStyle: 'short' })) + ' <small>(' + esc(row.timeZone || '') + ')</small>') + info(t('Format'), row.kind === 'online' ? t('Online') : t('In person')) + info(t('Duration'), row.durationMinutes ? esc(tn('{count} minute', '{count} minutes', row.durationMinutes)) : '')
      + (row.kind === 'online' ? info(meetingLinkLabel(row), teamJoinLink(row) ? '<span class="iv-link-line"><a href="' + esc(teamJoinLink(row)) + '" target="_blank" rel="noopener noreferrer" title="' + esc(teamJoinLink(row)) + '">' + esc(teamJoinLink(row).replace('https://', '')) + '</a><button type="button" class="btn btn-sm" data-ivd="copy">' + esc(t('Copy link')) + '</button></span>' + candidateLinkNote(row, true) : '<span class="iv-nolink">' + esc(t('No link yet')) + '</span>', ' iv-link-item') : info(t('Address'), esc(row.address || ''))) + info(t('Responsible'), esc(ivResponsibleText(row))) + info(t('Notes'), esc(row.notes || '').replace(/\n/g, '<br>')) + info(t('Sent to'), esc(row.email)) + '</div>'
      + result + '</div><div class="modal-actions iv-detail-actions">' + actions + '</div>');
    const layer = modalRoot.querySelector('#modal-layer');
    const actionBox = layer.querySelector('.iv-detail-actions');
    const reload = () => { void loadInterviewsPage(); };
    const menuButton = () => layer.querySelector('[data-ivd-menu]');
    const closeMenu = () => { const button = menuButton(); if (!button) return; button.setAttribute('aria-expanded', 'false'); button.nextElementSibling.hidden = true; };
    layer.addEventListener('keydown', event => { if (event.key === 'Escape' && menuButton() && menuButton().getAttribute('aria-expanded') === 'true') { event.stopPropagation(); closeMenu(); menuButton().focus(); } });
    layer.addEventListener('click', async event => {
      const toggle = event.target.closest('[data-ivd-menu]');
      if (toggle) { const open = toggle.getAttribute('aria-expanded') !== 'true'; toggle.setAttribute('aria-expanded', String(open)); toggle.nextElementSibling.hidden = !open; if (open) toggle.nextElementSibling.querySelector('.iv-menu-item:not(:disabled)')?.focus(); return; }
      if (!event.target.closest('.iv-menu-panel')) closeMenu();
      const control = event.target.closest('[data-ivd]');
      if (!control) return;
      closeMenu();
      const action = control.dataset.ivd;
      if (action === 'join') { openInterviewMeeting(row); }
      else if (action === 'close') { closeLayer(); }
      else if (action === 'copy') { try { await copyText(teamJoinLink(row)); showToast(t('Link copied!')); } catch (_) { showToast(t('Could not copy')); } }
      else if (action === 'resend') { control.disabled = true; await ivResendInterview(row); control.disabled = false; }
      else if (action === 'edit') { closeLayer(); openScheduleInterviewModal(row, { afterClose: reload }); }
      else if (action === 'finalize') { closeLayer(); openFinalizeInterviewModal(row, { afterClose: reload }); }
      else if (action === 'responsibles') { closeLayer(); openInterviewResponsiblesModal(row); }
      else if (action === 'open') { closeLayer(); ivOpenCandidate(row); }
      else if (action === 'cancel') { actionBox.innerHTML = '<span class="ai-confirm">' + t('Cancel this interview?') + ' ' + btn('cancel-yes', t('Yes, cancel'), 'btn-danger') + btn('cancel-no', t('Keep it')) + '</span>'; }
      else if (action === 'cancel-no') { actionBox.innerHTML = actions; }
      else if (action === 'cancel-yes') { control.disabled = true; await ivCancelInterview(row); closeLayer(); reload(); }
    });
  }
  async function loadInterviewsPage() {
    const requestId = ++ivRequestId;
    const B = window.PathwayBackend;
    const content = root.querySelector('#interviews-content');
    try {
      const [rows] = await Promise.all([
        B.listCandidateInterviews(workspace.id),
        hasPermission('flows') ? Promise.resolve() : B.listApplicantFlowLabels().then(labels => { applicantFlowLabels = labels; }),
        refreshPeople()
      ]);
      const names = await B.listInterviewCandidateNames(workspace.id, rows.map(row => row.applicantId)).catch(() => ({}));
      if (requestId !== ivRequestId || !root.querySelector('.interviews-page')) return;
      for (const row of rows) { const name = row.applicantId && names[row.applicantId]; if (name) interviewNames.set(row.flowId + '|' + row.email, name); }
      ivRows = rows;
      ivConfirmId = '';
      for (const box of ivBoxes) box.refresh();
      renderInterviewsBody(); // the list or the calendar, whichever is chosen (a refresh after an action keeps the calendar)
    } catch (error) {
      if (content) content.innerHTML = '<div class="auth-error show" role="alert">' + esc(t('Could not load interviews: {reason}', { reason: error.message || t('check your connection and try again') })) + '</div>';
    }
  }
  let ivBoxes = [];
  async function renderInterviews() {
    if (!hasPermission('applicants')) return renderAccessMessage('applicants');
    setRoute('interviews');
    currentId = null; selectedId = null;
    applicantFlowLabels = flows;
    ivRows = []; ivConfirmId = ''; ivShown = IV_PAGE_SIZE;
    ivView = 'list'; // coming back to the page always opens the list (owner, 2026-11-27: the switch showed Week over a list)
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('interviews')}<main class="interviews-page"><div class="applicants-heading"><div><h1>${t('Interviews')}</h1><p>${t('Interviews scheduled with your candidates: when, the status and who is responsible.')}</p></div><div class="iv-tools"><input id="iv-search" class="applicants-search" type="search" placeholder="${t('Search interviews')}" value="${esc(ivSearch)}" aria-label="${t('Search interviews')}">${hasPermission('flows') ? ivComboboxHtml('iv-responsible-filter', t('Filter by responsible'), t('Search people')) : ''}${ivComboboxHtml('iv-job-filter', t('Filter interviews by job'), t('Search jobs'))}${ivComboboxHtml('iv-status-filter', t('Filter by status'), t('Search statuses'))}<button class="btn btn-sm" id="iv-refresh" type="button" title="${t('Refresh interviews')}">↻ ${t('Refresh')}</button></div></div><div class="iv-toolbar" id="iv-toolbar"></div><div id="interviews-content" aria-live="polite"><div class="loading-card"><span>${t('Loading interviews…')}</span></div></div></main></div></div>`;
    bindSidebar();
    bindPlanControl();
    ivBoxes = [];
    if (hasPermission('flows')) ivBoxes.push(mountApplicantCombobox(root, { inputId: 'iv-responsible-filter', listId: 'iv-responsible-filter-list', idPrefix: 'iv-responsible-opt', options: ivResponsibleOptions, value: () => ivResponsible, label: () => ivLabelOf(ivResponsibleOptions, ivResponsible, t('All responsibles')), empty: t('No people match'), filter: true }, value => { ivResponsible = value; ivShown = IV_PAGE_SIZE; ivBoxes.forEach(box => box.refresh()); renderInterviewsBody(); }));
    ivBoxes.push(mountApplicantCombobox(root, { inputId: 'iv-job-filter', listId: 'iv-job-filter-list', idPrefix: 'iv-job-opt', options: ivJobOptions, value: () => ivJob, label: () => ivLabelOf(ivJobOptions, ivJob, ivJob ? t('Untitled role') : t('All jobs')), empty: t('No jobs match'), filter: true }, value => { ivJob = value; ivShown = IV_PAGE_SIZE; ivBoxes.forEach(box => box.refresh()); renderInterviewsBody(); }));
    ivBoxes.push(mountApplicantCombobox(root, { inputId: 'iv-status-filter', listId: 'iv-status-filter-list', idPrefix: 'iv-status-opt', options: ivStatusOptions, value: () => ivStatus, label: () => ivLabelOf(ivStatusOptions, ivStatus, t('All statuses')), empty: t('No statuses match'), filter: true }, value => { ivStatus = value; ivShown = IV_PAGE_SIZE; ivBoxes.forEach(box => box.refresh()); renderInterviewsBody(); }));
    ivBoxes.forEach(box => box.refresh());
    renderInterviewsScope();
    root.querySelector('#iv-search').addEventListener('input', event => { ivSearch = event.target.value; ivShown = IV_PAGE_SIZE; renderInterviewsBody(); });
    root.querySelector('#iv-refresh').addEventListener('click', () => { void loadInterviewsPage(); });
    root.querySelector('.interviews-page').addEventListener('keydown', event => { if (event.key === 'Escape') ivCloseMenus(); });
    root.querySelector('.interviews-page').addEventListener('click', async event => {
      if (event.target.closest('[data-ivp-waiting]')) { ivView = 'list'; ivScope = 'all'; ivStatus = 'waiting_results'; ivShown = IV_PAGE_SIZE; ivBoxes.forEach(box => box.refresh()); renderInterviewsScope(); renderInterviewsBody(); return; }
      const menuButton = event.target.closest('[data-ivp-menu]');
      const wasOpen = menuButton && menuButton.getAttribute('aria-expanded') === 'true';
      ivCloseMenus();
      if (menuButton) { if (!wasOpen) { menuButton.setAttribute('aria-expanded', 'true'); menuButton.nextElementSibling.hidden = false; } return; }
      const viewButton = event.target.closest('[data-ivp-view]');
      if (viewButton) { ivView = viewButton.dataset.ivpView; ivShown = IV_PAGE_SIZE; renderInterviewsBody(); return; }
      const nav = event.target.closest('[data-ivp-nav]');
      if (nav) { ivNavigate(nav.dataset.ivpNav); renderInterviewsBody(); return; }
      const dayButton = event.target.closest('[data-ivp-day]');
      if (dayButton) { const [year, month, day] = dayButton.dataset.ivpDay.split('-').map(Number); ivAnchor = new Date(year, month - 1, day); ivView = 'day'; renderInterviewsBody(); return; }
      const eventButton = event.target.closest('[data-ivp-ev]');
      if (eventButton) { const found = ivRows.find(item => item.id === eventButton.dataset.ivpEv); if (found) openInterviewDetails(found); return; }
      const scope = event.target.closest('[data-ivp-scope]');
      if (scope) { ivScope = scope.dataset.ivpScope; ivShown = IV_PAGE_SIZE; renderInterviewsScope(); renderInterviewsBody(); return; }
      const control = event.target.closest('[data-ivp-action]');
      if (!control) return;
      const action = control.dataset.ivpAction;
      if (action === 'more') { ivShown += IV_PAGE_SIZE; renderInterviewsBody(); return; }
      const row = ivRows.find(item => item.id === control.dataset.ivpId);
      if (!row) return;
      if (action === 'join') { openInterviewMeeting(row); return; }
      if (action === 'resend') { await ivResendInterview(row); return; }
      if (action === 'edit') { openScheduleInterviewModal(row, { afterClose: () => { void loadInterviewsPage(); } }); return; }
      if (action === 'finalize') { openFinalizeInterviewModal(row, { afterClose: () => { void loadInterviewsPage(); } }); return; }
      if (action === 'responsibles') { openInterviewResponsiblesModal(row); return; }
      if (action === 'open') { ivOpenCandidate(row); return; }
      if (action === 'cancel') { ivConfirmId = row.id; renderInterviewsBody(); return; }
      if (action === 'cancel-no') { ivConfirmId = ''; renderInterviewsBody(); return; }
      if (action === 'cancel-yes') {
        control.disabled = true;
        await ivCancelInterview(row);
        ivConfirmId = '';
        void loadInterviewsPage();
      }
    });
    await loadInterviewsPage();
  }

  // ---- Workflows (plano-workflows.md): rules that move NEW candidates between stages by themselves ---------------------------------------
  // Two views: Rules (create, turn on/off, edit, delete) and Executions (what the rules did). The database decides and checks everything
  // (permission, plan, conflicts, stages); this page only asks. A rule only acts on people who apply after it was turned on.
  const WF_SIGNALS = () => ({ new_candidate: t('New candidate'), resume_level: t('Resume level'), ai_impression: t('AI interview impression'), culture_fit: t('Culture fit'), human_impression: t('Team interview impression') });
  const WF_VALUES = () => ({ high: t('High'), medium: t('Medium'), low: t('Low'), positive: t('Positive'), mixed: t('Mixed'), negative: t('Negative') });
  const WF_LEVELS = ['high', 'medium', 'low'];
  const WF_IMPRESSIONS = ['positive', 'mixed', 'negative'];
  const WF_SIGNAL_VALUES = { new_candidate: [], resume_level: WF_LEVELS, ai_impression: WF_IMPRESSIONS, culture_fit: WF_LEVELS, human_impression: WF_IMPRESSIONS };
  // The stage a rule starts from is fixed by its condition: a candidate somebody already moved is never touched.
  const WF_ORIGIN = { new_candidate: 'new', resume_level: 'new', ai_impression: 'ai_interview', culture_fit: 'team_fit', human_impression: 'interview' };
  const WF_NEVER = ['failed', 'new', 'offer', 'withdrawn', 'hired'];
  const WF_TEMPLATES = [
    { signal: 'new_candidate', values: [], target: 'screening' },
    { signal: 'resume_level', values: ['high'], target: 'ai_interview' },
    { signal: 'ai_impression', values: ['positive'], target: 'interview' }
  ];
  const WF_PAGE_SIZE = 50;
  const canUseWorkflows = () => hasPermission('workflows') && hasPermission('applicants');
  let wfView = 'rules';
  let wfRules = [];
  let wfOptions = { jobs: [], companies: [], people: [] };
  let wfRequestId = 0;
  let wfRunsRequestId = 0;
  let wfRuns = { items: [], more: false };
  let wfFilters = { job: '', responsible: '', company: '', search: '', rule: '' };
  let wfBoxes = [];
  const wfSortedValues = (signal, values) => (WF_SIGNAL_VALUES[signal] || []).filter(value => (values || []).includes(value));
  const wfConditionText = (signal, values) => {
    const list = wfSortedValues(signal, values).map(value => WF_VALUES()[value]);
    return (WF_SIGNALS()[signal] || signal) + (list.length ? ': ' + list.join(', ') : '');
  };
  /** The sentence that identifies a rule (rules have no name). A run keeps the name its custom stage had at the time, in `targetName`. */
  const wfStageText = (key, name) => (String(key).startsWith('custom:') && !allApplicantStages().some(stage => stage.key === key) && name ? name : reportStageLabel(key));
  const wfRuleText = rule => wfConditionText(rule.signal, rule.values) + ' → ' + wfStageText(rule.target, rule.targetName);
  const wfJob = id => wfOptions.jobs.find(job => job.id === id);
  const wfJobTitle = id => { const job = wfJob(id); return (job && job.title) || t('Untitled role'); };
  function wfJobsText(allJobs, flowIds) {
    if (allJobs) return t('All jobs');
    if (!flowIds.length) return t('No job');
    return flowIds.length === 1 ? wfJobTitle(flowIds[0]) : tn('{count} job', '{count} jobs', flowIds.length);
  }
  function wfNames(names) {
    const list = [...new Set(names)];
    return list.length > 6 ? list.slice(0, 6).join(', ') + ' +' + (list.length - 6) : list.join(', ');
  }
  /** Where a rule may send people: the stages that are on the board, never the one it starts from. Failed only for a negative team impression. */
  function wfTargets(signal, values) {
    const list = orderedApplicantStages().filter(stage => applicantStageEnabled(stage) && !WF_NEVER.includes(stage.key) && stage.key !== WF_ORIGIN[signal]);
    if (signal === 'human_impression' && values.length === 1 && values[0] === 'negative') list.push(allApplicantStages().find(stage => stage.key === 'failed'));
    return list;
  }
  const wfTemplates = () => WF_TEMPLATES.filter(item => wfTargets(item.signal, item.values).some(stage => stage.key === item.target));
  const wfTemplatesHtml = () => {
    const list = wfTemplates();
    return list.length ? '<div class="wf-templates"><span class="form-label">' + t('Start from a ready-made rule') + '</span>' + list.map(item => '<button type="button" class="btn btn-sm" data-wf-template="' + item.signal + '">' + esc(wfRuleText(item)) + '</button>').join('') + '</div>' : '';
  };

  async function renderWorkflows() {
    if (!hasPermission('workflows')) return renderAccessMessage('workflows');
    if (!hasPermission('applicants')) return renderAccessMessage('applicants');
    setRoute('workflows');
    currentId = null; selectedId = null;
    wfView = 'rules'; wfRules = []; wfBoxes = [];
    wfFilters = { job: '', responsible: '', company: '', search: '', rule: '' };
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('workflows')}<main class="workflows-page"><div class="companies-heading"><div><h1>${t('Workflows')}</h1><p>${t('Rules that move new candidates between stages by themselves.')}</p></div><button class="btn btn-primary" id="wf-new" type="button" disabled>${t('New rule')}</button></div><div class="iv-toolbar"><div class="iv-scope" role="group" aria-label="${t('Workflows')}"><button type="button" class="iv-scope-btn" data-wf-view="rules">${t('Rules')}</button><button type="button" class="iv-scope-btn" data-wf-view="runs">${t('Executions')}</button></div></div><div id="wf-content" aria-live="polite" aria-busy="true"></div></main></div></div>`;
    bindSidebar(); bindPlanControl();
    root.querySelector('#brand-home')?.addEventListener('click', event => { event.preventDefault(); hasPermission('flows') ? renderDashboard() : renderAccessMessage('flows'); });
    root.querySelector('#wf-new').addEventListener('click', () => openWorkflowEditor());
    const page = root.querySelector('.workflows-page');
    page.addEventListener('keydown', event => { if (event.key === 'Escape') ivCloseMenus(page); });
    page.addEventListener('click', onWorkflowsClick);
    page.addEventListener('change', event => {
      const input = event.target.closest('[data-wf-switch]');
      if (input) void switchWorkflow(input);
    });
    paintWorkflowTabs();
    await loadWorkflows();
  }
  function paintWorkflowTabs() {
    root.querySelectorAll('[data-wf-view]').forEach(button => { const on = button.dataset.wfView === wfView; button.classList.toggle('is-active', on); button.setAttribute('aria-pressed', String(on)); });
  }
  function wfLoadError(message, retry) {
    const content = root.querySelector('#wf-content');
    content.setAttribute('aria-busy', 'false');
    content.innerHTML = '<div class="auth-error show" role="alert">' + esc(t('Could not load the workflows: {reason}', { reason: message || t('check your connection and try again') })) + '</div><button class="btn" id="wf-retry" style="margin-top:12px">' + t('Try again') + '</button>';
    content.querySelector('#wf-retry').addEventListener('click', retry);
  }
  async function loadWorkflows() {
    const requestId = ++wfRequestId;
    const current = () => requestId === wfRequestId && root.querySelector('.workflows-page');
    try {
      const [rules, options] = await Promise.all([window.PathwayBackend.listWorkflows(workspace.id), window.PathwayBackend.getWorkflowOptions(workspace.id), reloadBoardConfig()]);
      if (!current()) return;
      wfRules = rules; wfOptions = options;
    } catch (error) {
      if (current()) wfLoadError(error.message, () => { void loadWorkflows(); });
      return;
    }
    root.querySelector('#wf-new').disabled = workspaceIsFree();
    if (wfView === 'rules') renderWorkflowRules();
  }

  // ---- Rules ----
  function wfRuleRowHtml(rule) {
    const locked = workspaceIsFree();
    const menuId = 'wf-menu-' + rule.id;
    const item = (action, label, extra = '', off = '') => '<button type="button" role="menuitem" class="iv-menu-item' + extra + '" data-wf-action="' + action + '" data-wf-id="' + esc(rule.id) + '"' + off + '>' + esc(label) + '</button>';
    const jobs = wfJobsText(rule.allJobs, rule.flowIds);
    const note = !rule.allJobs && !rule.flowIds.length ? t('The jobs of this rule were deleted, so it does nothing. Edit it to choose others.')
      : !rule.stagesAvailable ? t('A stage of this rule is off on the board, so it does nothing.') : '';
    return '<article class="iv-row wf-row"><div class="iv-who"><strong>' + esc(wfRuleText(rule)) + '</strong><span' + (rule.flowIds.length > 1 ? ' title="' + esc(rule.flowIds.map(wfJobTitle).join(', ')) + '"' : '') + '>' + esc(jobs) + '</span>' + (note ? '<span class="wf-row-note">' + esc(note) + '</span>' : '') + '</div>'
      + '<div class="iv-actions"><label class="iv-switch"><input type="checkbox" role="switch" data-wf-switch="' + esc(rule.id) + '" aria-label="' + esc(wfRuleText(rule)) + '"' + (rule.enabled ? ' checked' : '') + (locked && !rule.enabled ? ' disabled' : '') + '><span class="iv-switch-track" aria-hidden="true"></span><span class="iv-switch-text">' + (rule.enabled ? t('On') : t('Off')) + '</span></label>'
      + '<div class="iv-menu"><button type="button" class="iv-menu-btn" data-wf-menu aria-haspopup="menu" aria-expanded="false" aria-controls="' + esc(menuId) + '" aria-label="' + esc(t('More actions')) + '" title="' + esc(t('More actions')) + '">⋯</button><div class="iv-menu-panel" id="' + esc(menuId) + '" role="menu" hidden>'
      + item('edit', t('Edit'), '', locked ? ' disabled' : '') + item('runs', t('See executions')) + '<div class="iv-menu-sep" role="separator"></div>' + item('delete', t('Delete'), ' is-danger') + '</div></div></div></article>';
  }
  function renderWorkflowRules() {
    const content = root.querySelector('#wf-content');
    if (!content) return;
    content.setAttribute('aria-busy', 'false');
    const free = workspaceIsFree();
    content.innerHTML = (free ? '<p class="iv-note">' + t('You can see the rules, but none of them acts without an active plan.') + '</p>' : '')
      + (wfRules.length ? '<div class="iv-list">' + wfRules.map(wfRuleRowHtml).join('') + '</div>'
        : '<div class="iv-empty"><p>' + t('No rules yet. A rule moves each new candidate to the next stage when something happens, for example when the resume level is high.') + '</p>' + (free ? '' : wfTemplatesHtml()) + '</div>');
  }
  async function onWorkflowsClick(event) {
    const page = root.querySelector('.workflows-page');
    const menuButton = event.target.closest('[data-wf-menu]');
    const wasOpen = menuButton && menuButton.getAttribute('aria-expanded') === 'true';
    ivCloseMenus(page);
    if (menuButton) { if (!wasOpen) { menuButton.setAttribute('aria-expanded', 'true'); menuButton.nextElementSibling.hidden = false; } return; }
    const view = event.target.closest('[data-wf-view]');
    if (view) { wfFilters.rule = ''; showWorkflowView(view.dataset.wfView); return; }
    const template = event.target.closest('[data-wf-template]');
    if (template) { openWorkflowEditor(null, WF_TEMPLATES.find(item => item.signal === template.dataset.wfTemplate)); return; }
    const candidate = event.target.closest('[data-wf-candidate]');
    if (candidate) {
      const run = wfRuns.items.find(item => item.id === candidate.dataset.wfCandidate);
      if (!run) return;
      pendingCandidateOpen = { flowId: run.flowId, email: String(run.candidateEmail || '').trim().toLowerCase() };
      applicantFilter = run.flowId; applicantSearch = '';
      void renderApplicants();
      return;
    }
    if (event.target.closest('#wf-clear-rule')) { wfFilters.rule = ''; void loadWorkflowRuns(); return; }
    if (event.target.closest('#wf-more')) { void loadWorkflowRuns(true); return; }
    const control = event.target.closest('[data-wf-action]');
    const rule = control && wfRules.find(item => item.id === control.dataset.wfId);
    if (!rule) return;
    if (control.dataset.wfAction === 'edit') openWorkflowEditor(rule);
    else if (control.dataset.wfAction === 'runs') { wfFilters = { job: '', responsible: '', company: '', search: '', rule: rule.id }; showWorkflowView('runs'); }
    else if (control.dataset.wfAction === 'delete') confirmDeleteWorkflow(rule);
  }
  function showWorkflowView(view) {
    wfView = view === 'runs' ? 'runs' : 'rules';
    wfRunsRequestId++; // an answer still on its way belongs to the view that was left
    paintWorkflowTabs();
    if (wfView === 'rules') renderWorkflowRules(); else renderWorkflowRunsView();
  }
  async function switchWorkflow(input) {
    const rule = wfRules.find(item => item.id === input.dataset.wfSwitch);
    if (!rule) return;
    const enabled = input.checked;
    input.disabled = true;
    try {
      const result = await window.PathwayBackend.setWorkflowEnabled(workspace.id, rule.id, enabled);
      if (!result.saved) { renderWorkflowRules(); openWorkflowConflict({ ...rule, enabled: true }, result.conflicts, disableIds => window.PathwayBackend.setWorkflowEnabled(workspace.id, rule.id, true, disableIds)); return; }
      showToast(enabled ? t('Rule on. It applies to whoever applies from now on.') : t('Rule off.'), enabled ? 4000 : 2400);
    } catch (error) { showToast(error.message || t('Something went wrong. Try again.'), 6000, 'error'); }
    await loadWorkflows();
  }
  function confirmDeleteWorkflow(rule) {
    setModal('<div class="modal-head"><div><h2>' + t('Delete this rule?') + '</h2><p>' + esc(wfRuleText(rule)) + ' · ' + esc(wfJobsText(rule.allJobs, rule.flowIds)) + '</p></div><button class="modal-x" data-close aria-label="' + t('Close') + '">×</button></div><p class="wf-text">' + t('Candidates it already moved stay where they are, and what it did stays in Executions.') + '</p><p class="settings-delete-error" id="wf-delete-error" role="alert" hidden></p><div class="modal-actions"><button class="btn" data-close>' + t('Cancel') + '</button><button class="btn btn-danger" id="wf-delete">' + t('Delete') + '</button></div>');
    const button = modalRoot.querySelector('#wf-delete');
    button.addEventListener('click', async () => {
      button.disabled = true; button.textContent = t('Deleting…');
      try {
        await window.PathwayBackend.deleteWorkflow(workspace.id, rule.id);
        closeModal(); showToast(t('Rule deleted.')); void loadWorkflows();
      } catch (error) {
        const box = modalRoot.querySelector('#wf-delete-error');
        if (box) { box.textContent = error.message || t('Something went wrong. Try again.'); box.hidden = false; }
        button.disabled = false; button.textContent = t('Delete');
      }
    });
  }

  /** The window of one rule: In (jobs) + When (condition and values) + Move to (stage). `start` fills a new rule from a ready-made one. */
  function openWorkflowEditor(rule = null, start = null) {
    const known = rule ? rule.flowIds.filter(wfJob) : [];
    const state = { allJobs: rule ? rule.allJobs : true, flowIds: new Set(known), signal: 'new_candidate', values: [], target: '', search: '' };
    if (rule || start) { const from = rule || start; state.signal = from.signal; state.values = from.values.slice(); state.target = from.target; }
    const enabled = rule ? rule.enabled : true;
    setModal('<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">' + t('Workflows') + '</div><h2>' + (rule ? t('Edit rule') : t('New rule')) + '</h2></div><button class="modal-x" data-close aria-label="' + t('Close') + '">×</button></div>'
      + '<form id="wf-form" novalidate>' + (rule ? '' : wfTemplatesHtml())
      + '<div class="field-group"><span class="form-label" id="wf-jobs-label">' + t('In') + '</span><div class="iv-scope" role="group" aria-labelledby="wf-jobs-label"><button type="button" class="iv-scope-btn" data-wf-all="1">' + t('All jobs') + '</button><button type="button" class="iv-scope-btn" data-wf-all="0">' + t('Chosen jobs') + '</button></div><p class="team-permission-hint" id="wf-all-hint">' + t('Includes the jobs you create later.') + '</p>'
      + '<div id="wf-jobs" hidden><input class="text-input" id="wf-job-search" type="search" autocomplete="off" placeholder="' + t('Search jobs') + '" aria-label="' + t('Search jobs') + '"><div class="multi-select wf-job-list" id="wf-job-list" role="group" aria-labelledby="wf-jobs-label"></div></div></div>'
      + '<div class="field-group"><label for="wf-signal">' + t('When') + '</label><select class="select-input" id="wf-signal">' + Object.entries(WF_SIGNALS()).map(([key, label]) => '<option value="' + key + '">' + esc(label) + '</option>').join('') + '</select><div class="wf-values" id="wf-values" role="group" aria-label="' + t('Results') + '"></div><p class="team-permission-hint" id="wf-origin"></p></div>'
      + '<div class="field-group"><label for="wf-target">' + t('Move to') + '</label><select class="select-input" id="wf-target"></select></div>'
      + '<div class="wf-notes" id="wf-notes" aria-live="polite"></div>'
      + '<p class="settings-delete-error" id="wf-error" role="alert" hidden></p>'
      + '<div class="modal-actions"><button class="btn" type="button" data-close>' + t('Cancel') + '</button><button class="btn btn-primary" id="wf-save" type="submit">' + t('Save') + '</button></div></form>');
    const form = modalRoot.querySelector('#wf-form');
    const field = id => form.querySelector('#' + id);
    const refuse = text => { field('wf-error').textContent = text; field('wf-error').hidden = !text; };
    const paintJobs = () => {
      const needle = state.search.trim().toLowerCase();
      const jobs = wfOptions.jobs.filter(job => !needle || ((job.title || '') + ' ' + (job.companyName || '')).toLowerCase().includes(needle));
      field('wf-job-list').innerHTML = jobs.length ? jobs.map(job => '<label class="multi-select-option"><input type="checkbox" class="check" value="' + esc(job.id) + '"' + (state.flowIds.has(job.id) ? ' checked' : '') + '><span class="multi-select-person"><span class="multi-select-name">' + esc(job.title || t('Untitled role')) + '</span>' + (job.companyName ? '<small class="multi-select-email">' + esc(job.companyName) + '</small>' : '') + '</span></label>').join('') : '<p class="team-permission-hint">' + t('No jobs match') + '</p>';
    };
    const notes = () => {
      const list = [t('It applies to whoever applies from now on. What the rule does cannot be undone here.')];
      if (rule && rule.enabled && (rule.signal !== state.signal || rule.target !== state.target || rule.allJobs !== state.allJobs || wfSortedValues(rule.signal, rule.values).join() !== wfSortedValues(state.signal, state.values).join())) list.push(t('With this change the rule starts again: candidates who already applied stay as they are.'));
      const jobs = state.allJobs ? wfOptions.jobs.filter(job => job.status === 'published') : wfOptions.jobs.filter(job => state.flowIds.has(job.id));
      const title = job => job.title || t('Untitled role');
      if (state.target === 'ai_interview') {
        list.push(t('The candidate receives an AI interview invitation by e-mail.'));
        const missing = jobs.filter(job => !job.hasQuestions || !job.hasLanguage);
        if (missing.length) list.push(t('These jobs have no interview questions or no interview language. The candidate is moved, but the invitation only goes out after the job is completed: {jobs}', { jobs: wfNames(missing.map(title)) }));
      } else if (state.target === 'team_fit') {
        list.push(t('The candidate receives the culture fit test by e-mail.'));
        const companiesWithout = jobs.filter(job => job.companyId && !job.hasCulture).map(job => job.companyName);
        if (companiesWithout.length) list.push(t('These companies have not described their culture yet, so the test waits until they do: {companies}', { companies: wfNames(companiesWithout) }));
        const noCompany = jobs.filter(job => !job.companyId);
        if (noCompany.length) list.push(t('These jobs have no company, so there is no culture to compare with: {jobs}', { jobs: wfNames(noCompany.map(title)) }));
      } else if (state.target === 'behavioral') list.push(t('The candidate receives the behavioral profile test by e-mail.'));
      else if (state.target === 'interview') list.push(t('Your team still needs to schedule the interview.'));
      else if (state.target === 'failed') list.push(t('Whoever finalizes the interview sees a notice before saving. If the company’s rejection e-mail is on, it goes out 24 hours later. Correcting the result later does not bring the candidate back.'));
      field('wf-notes').innerHTML = list.map((text, index) => '<p class="' + (index ? 'iv-note' : 'team-permission-hint') + '">' + esc(text) + '</p>').join('');
    };
    const paintTarget = () => {
      const targets = wfTargets(state.signal, state.values);
      if (!targets.some(stage => stage.key === state.target)) state.target = '';
      field('wf-target').innerHTML = '<option value="">' + t('Choose a stage') + '</option>' + targets.map(stage => '<option value="' + esc(stage.key) + '">' + esc(stage.label) + '</option>').join('');
      field('wf-target').value = state.target;
    };
    const paint = () => {
      form.querySelectorAll('[data-wf-all]').forEach(button => { const on = (button.dataset.wfAll === '1') === state.allJobs; button.classList.toggle('is-active', on); button.setAttribute('aria-pressed', String(on)); });
      field('wf-jobs').hidden = state.allJobs; field('wf-all-hint').hidden = !state.allJobs;
      field('wf-signal').value = state.signal;
      field('wf-values').innerHTML = WF_SIGNAL_VALUES[state.signal].map(value => '<label><input type="checkbox" class="check" value="' + value + '"' + (state.values.includes(value) ? ' checked' : '') + '><span>' + esc(WF_VALUES()[value]) + '</span></label>').join('');
      field('wf-origin').textContent = t('Only acts while the candidate is in {stage}.', { stage: reportStageLabel(WF_ORIGIN[state.signal]) });
      paintTarget(); notes();
    };
    paintJobs(); paint();
    form.addEventListener('click', event => {
      const all = event.target.closest('[data-wf-all]');
      if (all) { state.allJobs = all.dataset.wfAll === '1'; refuse(''); paint(); return; }
      const template = event.target.closest('[data-wf-template]');
      if (template) { const item = WF_TEMPLATES.find(entry => entry.signal === template.dataset.wfTemplate); state.signal = item.signal; state.values = item.values.slice(); state.target = item.target; refuse(''); paint(); }
    });
    field('wf-job-search').addEventListener('input', event => { state.search = event.target.value; paintJobs(); });
    field('wf-job-search').addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); });
    form.addEventListener('change', event => {
      const input = event.target;
      refuse('');
      if (input.id === 'wf-signal') { state.signal = input.value; state.values = []; paint(); }
      else if (input.id === 'wf-target') { state.target = input.value; notes(); }
      else if (input.closest('#wf-values')) { state.values = input.checked ? [...state.values, input.value] : state.values.filter(value => value !== input.value); paintTarget(); notes(); }
      else if (input.closest('#wf-job-list')) { if (input.checked) state.flowIds.add(input.value); else state.flowIds.delete(input.value); notes(); }
    });
    const saveButton = field('wf-save');
    const setBusy = busy => { saveButton.disabled = busy; saveButton.textContent = busy ? t('Saving…') : t('Save'); };
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (saveButton.disabled) return;
      refuse('');
      if (!state.allJobs && !state.flowIds.size) { refuse(t('Choose at least one job.')); return; }
      if (WF_SIGNAL_VALUES[state.signal].length && !state.values.length) { refuse(t('Choose at least one result.')); return; }
      if (!state.target) { refuse(t('Choose the stage the candidate moves to.')); return; }
      const draft = { id: rule ? rule.id : null, allJobs: state.allJobs, flowIds: state.allJobs ? [] : [...state.flowIds], signal: state.signal, values: wfSortedValues(state.signal, state.values), target: state.target, enabled };
      setBusy(true);
      try {
        const result = await window.PathwayBackend.saveWorkflow(workspace.id, draft);
        if (!result.saved) { setBusy(false); openWorkflowConflict(draft, result.conflicts, disableIds => window.PathwayBackend.saveWorkflow(workspace.id, draft, disableIds)); return; }
        closeModal(); showToast(t('Rule saved.')); void loadWorkflows();
      } catch (error) { setBusy(false); refuse(error.message || t('Something went wrong. Try again.')); }
    });
  }

  /** Two rules that would act on the same candidate in the same stage: nothing was saved, and the person chooses the way out (section 3.4). */
  function openWorkflowConflict(draft, conflicts, turnOffOthers) {
    const shared = new Set(conflicts.flatMap(item => item.sharedFlowIds));
    const left = draft.allJobs ? [] : draft.flowIds.filter(id => !shared.has(id));
    const reason = item => item.reason === 'same_result' ? t('Both act on the same candidates.')
      : draft.signal === 'new_candidate' ? t('With “New candidate”, everyone would leave New before the resume is analyzed, and the other rule would never act.')
        : t('The other rule takes everyone out of New before the resume is analyzed, so this one would never act.');
    const items = conflicts.map(item => '<li><strong>' + esc(wfRuleText(item)) + '</strong><span>' + esc(t('Jobs in conflict: {jobs}', { jobs: item.sharedAllJobs ? t('All jobs') : wfNames(item.sharedFlowIds.map(wfJobTitle)) })) + '</span><span>' + esc(reason(item)) + '</span><span>' + esc(t('If you turn it off, it stops in: {jobs}', { jobs: item.allJobs ? t('All jobs') : wfNames(item.otherFlowIds.map(wfJobTitle)) })) + '</span></li>').join('');
    setLayer('<div class="modal-head"><div><h2>' + t('This rule conflicts with another one') + '</h2><p>' + esc(wfRuleText(draft)) + '</p></div><button class="modal-x" data-close aria-label="' + t('Close') + '">×</button></div><ul class="wf-conflicts">' + items + '</ul><p class="settings-delete-error" id="wf-conflict-error" role="alert" hidden></p>'
      + '<div class="wf-conflict-actions"><button class="btn btn-primary" type="button" id="wf-conflict-off">' + tn('Turn off the other rule and turn this one on', 'Turn off the other rules and turn this one on', conflicts.length) + '</button>'
      + (left.length ? '<button class="btn" type="button" id="wf-conflict-remove">' + t('Remove the jobs in conflict from this rule') + '</button>' : '')
      + '<button class="btn" type="button" data-close>' + t('Go back') + '</button></div>');
    const layer = modalRoot.querySelector('#modal-layer');
    const run = async (request, nextDraft, nextTurnOff) => {
      const buttons = layer.querySelectorAll('button');
      buttons.forEach(button => { button.disabled = true; });
      try {
        const result = await request();
        if (!result.saved) { openWorkflowConflict(nextDraft, result.conflicts, nextTurnOff); return; } // somebody changed a rule meanwhile
        closeLayer(); closeModal(); showToast(t('Rule saved.')); void loadWorkflows();
      } catch (error) {
        buttons.forEach(button => { button.disabled = false; });
        const box = layer.querySelector('#wf-conflict-error');
        box.textContent = error.message || t('Something went wrong. Try again.'); box.hidden = false;
      }
    };
    layer.querySelector('#wf-conflict-off').addEventListener('click', () => { void run(() => turnOffOthers(conflicts.map(item => item.workflowId)), draft, turnOffOthers); });
    layer.querySelector('#wf-conflict-remove')?.addEventListener('click', () => {
      const smaller = { ...draft, flowIds: left };
      const save = disableIds => window.PathwayBackend.saveWorkflow(workspace.id, smaller, disableIds);
      void run(() => save([]), smaller, save);
    });
  }

  // ---- Executions ----
  const wfJobOptions = () => [{ value: '', label: t('All jobs') }, ...wfOptions.jobs.map(job => ({ value: job.id, label: (job.title || t('Untitled role')) + (job.companyName ? ' · ' + job.companyName : '') }))];
  const wfCompanyOptions = () => [{ value: '', label: t('All companies') }, ...wfOptions.companies.map(company => ({ value: company.id, label: company.name }))];
  const wfPeopleOptions = () => [{ value: '', label: t('All responsibles') }, ...wfOptions.people.map(person => ({ value: person.userId, label: personLabel(person, wfOptions.people) }))];
  const WF_ERRORS = () => ({ rules_in_conflict: t('rules in conflict'), stage_not_available: t('the stage is off or was deleted') });
  function renderWorkflowRunsView() {
    const content = root.querySelector('#wf-content');
    content.innerHTML = '<div class="iv-tools wf-filters"><input id="wf-search" class="applicants-search" type="search" placeholder="' + t('Search candidates') + '" aria-label="' + t('Search candidates') + '" value="' + esc(wfFilters.search) + '">' + ivComboboxHtml('wf-job-filter', t('Filter by job'), t('Search jobs')) + ivComboboxHtml('wf-responsible-filter', t('Filter by responsible'), t('All responsibles')) + ivComboboxHtml('wf-company-filter', t('Filter by company'), t('All companies')) + '</div><p class="team-permission-hint wf-help">' + t('To correct a mistake, open the candidate and move the card yourself. Moving the card does not cancel an AI interview invitation that was already sent: cancel the interview too.') + '</p><div id="wf-runs"></div>';
    const box = (name, key, options, all, empty) => mountApplicantCombobox(root, { inputId: 'wf-' + name + '-filter', listId: 'wf-' + name + '-filter-list', idPrefix: 'wf-' + name + '-opt', options, value: () => wfFilters[key], label: () => ivLabelOf(options, wfFilters[key], all), empty, filter: true }, value => { wfFilters[key] = value; wfBoxes.forEach(item => item.refresh()); void loadWorkflowRuns(); });
    wfBoxes = [box('job', 'job', wfJobOptions, t('All jobs'), t('No jobs match')), box('responsible', 'responsible', wfPeopleOptions, t('All responsibles'), t('No people match')), box('company', 'company', wfCompanyOptions, t('All companies'), t('No companies match'))];
    wfBoxes.forEach(item => item.refresh());
    let timer = null;
    root.querySelector('#wf-search').addEventListener('input', event => { wfFilters.search = event.target.value; clearTimeout(timer); timer = setTimeout(() => { if (root.querySelector('#wf-runs')) void loadWorkflowRuns(); }, 300); });
    void loadWorkflowRuns();
  }
  async function loadWorkflowRuns(more = false) {
    const requestId = ++wfRunsRequestId;
    const host = root.querySelector('#wf-runs');
    if (!host) return;
    if (!more) wfRuns = { items: [], more: false };
    root.querySelector('#wf-content').setAttribute('aria-busy', 'true');
    const button = host.querySelector('#wf-more');
    if (more && button) { button.disabled = true; button.textContent = t('Loading…'); }
    const last = more ? wfRuns.items[wfRuns.items.length - 1] : null;
    try {
      const page = await window.PathwayBackend.getWorkflowRuns(workspace.id, { ...wfFilters, before: last, limit: WF_PAGE_SIZE });
      if (requestId !== wfRunsRequestId || !host.isConnected) return;
      wfRuns = { items: more ? [...wfRuns.items, ...page.items] : page.items, more: page.more };
      renderWorkflowRuns();
    } catch (error) {
      if (requestId !== wfRunsRequestId || !host.isConnected) return;
      if (more) { renderWorkflowRuns(); showToast(error.message || t('Something went wrong. Try again.'), 6000, 'error'); return; }
      host.innerHTML = '<div class="auth-error show" role="alert">' + esc(t('Could not load the executions: {reason}', { reason: error.message || t('check your connection and try again') })) + '</div>';
      root.querySelector('#wf-content').setAttribute('aria-busy', 'false');
    }
  }
  function wfRunRowHtml(run) {
    const cell = (label, value) => '<td data-label="' + esc(label) + '">' + value + '</td>';
    const failed = run.state !== 'moved';
    const values = run.value ? [run.value] : [];
    return '<tr><th scope="row" class="rpt-job-name"><button type="button" class="settings-link-button" data-wf-candidate="' + esc(run.id) + '">' + esc(run.candidateName || run.candidateEmail) + '</button></th>'
      + cell(t('Job'), esc(run.jobTitle || t('Untitled role')) + (run.companyName ? '<small>' + esc(run.companyName) + '</small>' : ''))
      + cell(t('Reason'), esc(wfConditionText(run.rule.signal, values)))
      + cell(t('Move'), esc(wfStageText(run.from)) + ' → ' + esc(wfStageText(run.to, run.rule.targetName)))
      + cell(t('When'), esc(window.PathwayI18n.formatDate(run.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })))
      + cell(t('Status'), '<span class="wf-state' + (failed ? ' is-failed' : '') + '">' + (failed ? t('Not moved') : t('Moved')) + '</span>' + (failed ? '<small>' + esc(WF_ERRORS()[run.error] || t('unexpected error')) + '</small>' : '')) + '</tr>';
  }
  function renderWorkflowRuns() {
    const host = root.querySelector('#wf-runs');
    if (!host) return;
    root.querySelector('#wf-content').setAttribute('aria-busy', 'false');
    const rule = wfFilters.rule && wfRules.find(item => item.id === wfFilters.rule);
    const filtered = Object.values(wfFilters).some(value => String(value).trim());
    host.innerHTML = (rule ? '<p class="wf-one-rule"><span>' + esc(t('Only this rule: {rule}', { rule: wfRuleText(rule) })) + '</span> <button type="button" class="btn btn-sm" id="wf-clear-rule">' + t('See all rules') + '</button></p>' : '')
      + (wfRuns.items.length ? '<section class="rpt-card"><div class="rpt-table-wrap"><table class="rpt-table wf-table"><thead><tr>' + [t('Candidate'), t('Job'), t('Reason'), t('Move'), t('When'), t('Status')].map(label => '<th scope="col">' + esc(label) + '</th>').join('') + '</tr></thead><tbody>' + wfRuns.items.map(wfRunRowHtml).join('') + '</tbody></table></div></section>' + (wfRuns.more ? '<div class="iv-more"><button type="button" class="btn btn-sm" id="wf-more">' + t('Show more') + '</button></div>' : '')
        : '<div class="iv-empty">' + (filtered ? t('No executions match your filters.') : t('Nothing here yet. Each time a rule moves a candidate, it shows here.')) + '</div>');
  }

  // ---- Reports ------------------------------------------------------------------------------------------------------------
  // Aggregated numbers only (never a name or an e-mail). The database function checks the "Reports" permission; days are UTC days.
  const REPORT_RANGES = [{ key: '7', label: '7 days', days: 7 }, { key: '30', label: '30 days', days: 30 }, { key: '90', label: '90 days', days: 90 }, { key: 'all', label: 'All time', days: 0 }];
  let reportRange = '30';
  let reportFlow = '';
  let reportCompany = '';
  let reportData = null;
  let reportRangeResolved = null;
  let reportRequestId = 0;
  let reportBoardTried = false;
  let reportJobs = { rows: [], total: 0, loading: false, error: '' };
  let reportJobsSearch = '';
  let reportJobsSort = 'candidates';
  let reportJobsRequestId = 0;
  let reportJobsSearchTimer = null;
  let reportSteps = null;
  let reportStepsRequestId = 0;
  let reportStepsVersion = '';
  let reportStepsVersionFlow = '';
  const reportNumber = value => window.PathwayI18n.formatNumber(Number(value || 0));
  const reportDayLabel = (day, withYear = false) => window.PathwayI18n.formatDate(new Date(day + 'T00:00:00Z'), { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
  const reportPercent = (part, whole) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : null);
  const reportPercentText = (part, whole) => { const value = reportPercent(part, whole); return value === null ? '—' : value + '%'; };
  const reportStageLabel = key => (String(key).startsWith('custom:') ? (allApplicantStages().find(stage => stage.key === key)?.label || t('Custom column')) : applicantStageLabel(key));
  const reportStageColor = key => allApplicantStages().find(stage => stage.key === key)?.color || 'stage-custom';
  function reportDates() {
    const range = REPORT_RANGES.find(item => item.key === reportRange) || REPORT_RANGES[1];
    if (!range.days) return { from: null, to: null };
    const now = new Date();
    const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const from = new Date(to.getTime() - (range.days - 1) * 86400000);
    return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
  }
  // One bar per day; over about three months one bar per week, so the chart stays readable.
  function reportBuckets(daily) {
    const step = daily.length > 100 ? 7 : 1;
    const buckets = [];
    for (let index = 0; index < daily.length; index += step) {
      const slice = daily.slice(index, index + step);
      const candidates = slice.reduce((total, item) => total + Number(item.candidates || 0), 0);
      const applications = slice.reduce((total, item) => total + Number(item.applications || 0), 0);
      buckets.push({ from: slice[0].day, to: slice[slice.length - 1].day, candidates, repeats: Math.max(0, applications - candidates) });
    }
    return buckets;
  }
  function reportChartHtml(daily) {
    const buckets = reportBuckets(daily);
    const max = Math.max(1, ...buckets.map(bucket => bucket.candidates + bucket.repeats));
    const total = buckets.reduce((sum, bucket) => sum + bucket.candidates + bucket.repeats, 0);
    const bars = buckets.map(bucket => {
      const label = bucket.from === bucket.to ? reportDayLabel(bucket.from) : reportDayLabel(bucket.from) + ' – ' + reportDayLabel(bucket.to);
      const tip = label + ': ' + tn('{count} new candidate', '{count} new candidates', bucket.candidates) + (bucket.repeats ? ', ' + tn('{count} repeat application', '{count} repeat applications', bucket.repeats) : '');
      return '<div class="rpt-bar" title="' + esc(tip) + '"><span class="rpt-part rpt-part-repeat" style="height:' + (bucket.repeats / max * 100) + '%"></span><span class="rpt-part rpt-part-new" style="height:' + (bucket.candidates / max * 100) + '%"></span></div>';
    }).join('');
    const mid = buckets[Math.floor((buckets.length - 1) / 2)];
    const first = buckets[0], last = buckets[buckets.length - 1];
    const busiest = buckets.reduce((best, bucket) => (bucket.candidates > best.candidates ? bucket : best), buckets[0]);
    const busiestText = busiest.candidates > 0 && daily.length > 1 && busiest.from === busiest.to
      ? tn('Busiest day: {day} with {count} new candidate.', 'Busiest day: {day} with {count} new candidates.', busiest.candidates, { day: reportDayLabel(busiest.from) })
      : '';
    return (busiestText ? '<p class="rpt-note">' + esc(busiestText) + '</p>' : '')
      + '<div class="rpt-chart"><div class="rpt-y" aria-hidden="true"><span>' + max + '</span><span>' + (max > 1 ? Math.round(max / 2) : '') + '</span><span>0</span></div><div class="rpt-plot">' + (total ? '' : '<div class="rpt-plot-empty">' + t('No applications in this period') + '</div>') + '<div class="rpt-bars">' + bars + '</div></div></div>'
      + '<div class="rpt-x" aria-hidden="true"><span>' + esc(reportDayLabel(first.from)) + '</span><span>' + esc(reportDayLabel(mid.from)) + '</span><span>' + esc(reportDayLabel(last.to)) + '</span></div>'
      + '<div class="rpt-legend"><span><i class="rpt-swatch rpt-part-new"></i>' + t('New candidates') + '</span><span><i class="rpt-swatch rpt-part-repeat"></i>' + t('Repeat applications') + '</span>' + (daily.length > 100 ? '<span>' + t('Each bar is one week') + '</span>' : '') + '</div>';
  }
  function reportFunnelHtml(totals) {
    const steps = [
      { label: t('Opened the job page'), value: Number(totals.views || 0), hint: t('Anonymous page counter') },
      { label: t('Started the form'), value: Number(totals.starts || 0), hint: t('Typed in the first field') },
      { label: t('Submitted an application'), value: Number(totals.funnelApplications || 0), hint: t('Sent on days that visits were counted') }
    ];
    const top = Math.max(1, ...steps.map(step => step.value));
    if (!steps[0].value && !steps[1].value) return '<p class="rpt-empty">' + t('No page visits were counted in this period.') + '</p>';
    return '<ol class="rpt-funnel">' + steps.map((step, index) => '<li class="rpt-funnel-row"><div class="rpt-funnel-head"><span>' + esc(step.label) + '</span><strong>' + reportNumber(step.value) + '</strong></div><div class="rpt-track" aria-hidden="true"><span class="rpt-fill" style="width:' + (step.value / top * 100) + '%"></span></div><small>' + (index ? esc(t('{percent} of the previous step', { percent: reportPercentText(step.value, steps[index - 1].value) })) : esc(step.hint)) + '</small></li>').join('') + '</ol>';
  }
  function reportStagesHtml(stages) {
    const order = orderedApplicantStages().map(stage => stage.key);
    const rank = key => { const index = order.indexOf(key); return index < 0 ? order.length : index; };
    const list = [...stages].sort((a, b) => rank(a.status) - rank(b.status));
    const total = list.reduce((sum, item) => sum + Number(item.n || 0), 0);
    if (!total) return '<p class="rpt-empty">' + t('No candidates applied in this period.') + '</p>';
    return '<ul class="rpt-stages">' + list.map(item => '<li class="rpt-stage"><span class="stage-dot ' + esc(reportStageColor(item.status)) + '"></span><span class="rpt-stage-name">' + esc(reportStageLabel(item.status)) + '</span><span class="rpt-track" aria-hidden="true"><span class="rpt-fill" style="width:' + (Number(item.n) / total * 100) + '%"></span></span><strong>' + reportNumber(item.n) + '</strong></li>').join('') + '</ul>';
  }
  function reportCompanyLabel(data) {
    if (!reportCompany) return '';
    if (reportCompany === 'none') return workspace.name;
    return (data.companies || []).find(item => item.id === reportCompany)?.name || t('Company');
  }
  // What the numbers on screen are about: one job, one company, or everything.
  function reportScopeLabel(data) {
    if (data.selectedJob) return data.selectedJob.title || t('Untitled role');
    return reportCompany ? reportCompanyLabel(data) : t('All jobs');
  }
  function reportAutoFailHtml(data) {
    const failed = Number(data.totals.autoFailed || 0);
    const candidates = Number(data.totals.candidates || 0);
    if (!candidates) return '<p class="rpt-empty">' + t('No candidates applied in this period.') + '</p>';
    if (!failed) return '<p class="rpt-empty">' + t('No candidates were moved to Failed automatically in this period.') + '</p>';
    const lead = '<p class="rpt-lead-number">' + t('{failed} of {total} candidates ({percent}) were screened out by your auto-fail rules.', { failed: '<strong>' + reportNumber(failed) + '</strong>', total: reportNumber(candidates), percent: reportPercentText(failed, candidates) }) + '</p>';
    // The rules belong to one job's form, so the questions are listed only when a single job is chosen.
    if (!data.selectedJob) return lead + '<p class="rpt-note">' + t('Every job has its own form and its own rules. The Auto-fail column in the table below shows the rate of each job; choose a job to see which questions screened people out.') + '</p>';
    return lead + (data.autoFailGroups || []).map(group => {
      const top = Math.max(1, ...group.reasons.map(item => Number(item.n || 0)));
      return '<div class="rpt-af-group"><div class="rpt-af-head"><strong>' + esc(group.question) + '</strong><span>' + tn('{count} candidate', '{count} candidates', Number(group.n), { count: reportNumber(group.n) }) + '</span></div><ul class="rpt-reasons">' + group.reasons.map(item => '<li><span class="rpt-reason-text">' + esc(autoFailReasonText(item.reason)) + '</span><span class="rpt-track" aria-hidden="true"><span class="rpt-fill" style="width:' + (Number(item.n) / top * 100) + '%"></span></span><strong>' + reportNumber(item.n) + '</strong></li>').join('') + '</ul></div>';
    }).join('');
  }
  const REPORT_JOB_SORTS = [['candidates', 'Most candidates'], ['visits', 'Most visits'], ['completion', 'Best completion rate'], ['autofail', 'Highest auto-fail rate']];
  const REPORT_JOBS_PAGE = 10;
  function reportJobRowsHtml(jobs) {
    const rows = jobs.map(job => {
      const rate = reportPercentText(Number(job.funnelApplications || 0), Number(job.starts || 0));
      const autoFail = Number(job.candidates || 0) ? reportNumber(job.autoFailed) + ' (' + reportPercentText(Number(job.autoFailed || 0), Number(job.candidates || 0)) + ')' : '—';
      return '<tr data-report-job="' + esc(job.id) + '" tabindex="0" role="button" aria-label="' + t('Show only {job}', { job: esc(job.title || t('Untitled role')) }) + '"><th scope="row" class="rpt-job-name"><span class="' + (job.status === 'published' ? 'published-tag' : 'draft-tag') + '"><span class="status-dot"></span>' + (job.status === 'published' ? t('Published') : t('Draft')) + '</span><strong>' + esc(job.title || t('Untitled role')) + '</strong><small>' + esc(job.company || '') + '</small></th><td data-label="' + t('Visits') + '">' + reportNumber(job.views) + '</td><td data-label="' + t('Form starts') + '">' + reportNumber(job.starts) + '</td><td data-label="' + t('New candidates') + '">' + reportNumber(job.candidates) + '</td><td data-label="' + t('Completion') + '">' + rate + '</td><td data-label="' + t('Auto-fail rate') + '">' + autoFail + '</td></tr>';
    }).join('');
    return '<div class="rpt-table-wrap"><table class="rpt-table"><thead><tr><th scope="col">' + t('Job') + '</th><th scope="col">' + t('Visits') + '</th><th scope="col">' + t('Form starts') + '</th><th scope="col">' + t('Candidates') + '</th><th scope="col">' + t('Completion') + '</th><th scope="col">' + t('Auto-fail rate') + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  function reportJobsBodyHtml() {
    const { rows, total, loading, error } = reportJobs;
    if (error) return '<div class="auth-error show" role="alert">' + esc(t('Could not load the jobs: {reason}', { reason: error })) + '</div><button class="btn btn-sm" id="rpt-jobs-retry" type="button" style="margin-top:10px">' + t('Try again') + '</button>';
    if (!rows.length && loading) return '<div class="loading-card" style="margin-top:16px"><span>' + t('Loading the jobs…') + '</span></div>';
    if (!rows.length) return '<p class="rpt-empty">' + (reportJobsSearch.trim() ? t('No jobs match “{search}”.', { search: esc(reportJobsSearch.trim()) }) : t('There are no jobs to show.')) + '</p>';
    const remaining = total - rows.length;
    return reportJobRowsHtml(rows) + '<div class="rpt-more"><span class="rpt-note">' + tn('Showing {shown} of {count} job. Select a job to see only its numbers.', 'Showing {shown} of {count} jobs. Select a job to see only its numbers.', total, { shown: reportNumber(rows.length), count: reportNumber(total) }) + '</span>' + (remaining > 0 ? '<button class="btn btn-sm" id="rpt-jobs-more" type="button"' + (loading ? ' disabled' : '') + '>' + (loading ? t('Loading…') : t('Show {count} more', { count: Math.min(REPORT_JOBS_PAGE, remaining) })) + '</button>' : '') + '</div>';
  }
  function paintReportJobs() {
    const body = root.querySelector('#rpt-jobs-body');
    if (!body) return;
    body.innerHTML = reportJobsBodyHtml();
    body.querySelector('#rpt-jobs-more')?.addEventListener('click', () => { void loadReportJobs(true); });
    body.querySelector('#rpt-jobs-retry')?.addEventListener('click', () => { void loadReportJobs(false); });
    body.querySelectorAll('[data-report-job]').forEach(row => {
      const open = () => { reportFlow = row.dataset.reportJob; void loadReport(); };
      row.addEventListener('click', open);
      row.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
    });
  }
  // The jobs table is fetched ten at a time; searching, sorting and counting are done by the database, so there is no cap.
  async function loadReportJobs(append = false) {
    const requestId = ++reportJobsRequestId;
    if (!append) reportJobs = { rows: [], total: 0, loading: true, error: '' }; else reportJobs = { ...reportJobs, loading: true, error: '' };
    paintReportJobs();
    try {
      const range = reportRangeResolved || {};
      const page = await window.PathwayBackend.getReportJobs(workspace.id, { from: range.from, to: range.to, company: reportCompany, search: reportJobsSearch, sort: reportJobsSort, limit: REPORT_JOBS_PAGE, offset: append ? reportJobs.rows.length : 0 });
      if (requestId !== reportJobsRequestId || !root.querySelector('#rpt-jobs-body')) return;
      reportJobs = { rows: append ? [...reportJobs.rows, ...page.jobs] : page.jobs, total: page.total, loading: false, error: '' };
    } catch (error) {
      if (requestId !== reportJobsRequestId || !root.querySelector('#rpt-jobs-body')) return;
      reportJobs = { ...reportJobs, loading: false, error: error.message || t('check your connection and try again') };
    }
    paintReportJobs();
  }
  // ---- Where candidates drop off (one job) ----------------------------------------------------------------------------
  // The database returns the steps of the published form and how many visits reached each one; here the order of the
  // questions is worked out (the form can branch) and, for every step, how many people got there and how many stopped.
  // The server writes why a candidate was moved to Failed in English, and that text is stored as is. The screen translates
  // its fixed words; the question and the answer stay as the employer and the candidate wrote them.
  function autoFailReasonText(reason) {
    return String(reason || '').split('; ').map(part => {
      let match = part.match(/^Answered (.*) to "(.*)" \(minimum (.*)\)$/);
      if (match && !match[1].startsWith('"')) return t('Answered {answer} to “{question}” (minimum {minimum})', { answer: match[1], question: match[2], minimum: match[3] });
      match = part.match(/^Answered (.*) to "(.*)" \(maximum (.*)\)$/);
      if (match && !match[1].startsWith('"')) return t('Answered {answer} to “{question}” (maximum {maximum})', { answer: match[1], question: match[2], maximum: match[3] });
      match = part.match(/^Answered "(.*)" to "(.*)"$/);
      if (match) return t('Answered “{answer}” to “{question}”', { answer: match[1], question: match[2] });
      match = part.match(/^Selected (.*) for "(.*)"$/);
      if (match) return t('Selected {answers} for “{question}”', { answers: match[1].replace(/"([^"]*)"/g, '“$1”'), question: match[2] });
      if (part === 'Reached the "Not a match this time" result') return t('Reached the “Not a match this time” result');
      return part;
    }).join('; ');
  }
  const REPORT_STEP_MIN_SAMPLE = 20;
  function reportStepsModel(raw) {
    const nodes = new Map((raw.nodes || []).map(node => [node.id, node]));
    const edges = raw.edges || [];
    const done = raw.completions || {};
    // transitions["from>to"] = visits that moved from one step to the next; "start>details" is the first page being completed.
    const arrivals = {};
    const departures = {};
    Object.entries(raw.transitions || {}).forEach(([key, count]) => {
      const cut = key.indexOf('>');
      const from = key.slice(0, cut), to = key.slice(cut + 1);
      arrivals[to] = (arrivals[to] || 0) + Number(count || 0);
      departures[from] = (departures[from] || 0) + Number(count || 0);
    });
    const reached = id => arrivals[id] || 0;
    const moved = id => departures[id] || 0;
    const isQuestion = id => ['shortText', 'singleChoice', 'multiChoice'].includes(nodes.get(id)?.type);
    const info = [...nodes.values()].find(node => node.type === 'candidateInfo');
    const outgoing = id => edges.filter(edge => edge.from === id);
    const incoming = id => edges.filter(edge => edge.to === id && (edge.from === info?.id || isQuestion(edge.from)));
    // Questions in reading order: every path stays together and a question where paths meet comes after all of them
    // (reverse post-order of a depth-first walk, visiting the connections in reverse).
    const order = [];
    const visited = new Set();
    const visit = id => {
      if (visited.has(id) || !nodes.has(id)) return;
      visited.add(id);
      [...outgoing(id)].reverse().forEach(edge => visit(edge.to));
      if (isQuestion(id)) order.push(id);
    };
    if (info) [...outgoing(info.id)].reverse().forEach(edge => visit(edge.to));
    order.reverse();
    const number = new Map(order.map((id, index) => [id, index + 1]));
    const views = Number(raw.views || 0), starts = Number(raw.starts || 0);
    const rows = [
      { kind: 'views', label: t('Opened the job page'), reached: views, left: Math.max(0, views - starts), leftHere: t('{count} did not start the form') },
      { kind: 'start', label: t('Started the first page'), reached: starts, left: Math.max(0, starts - reached('details')), leftHere: t('{count} left the first page') },
      { kind: 'details', label: t('Completed the first page'), reached: reached('details'), left: Math.max(0, reached('details') - moved('details') - Number(done.details || 0)), leftHere: t('{count} stopped here') }
    ];
    order.forEach(id => {
      rows.push({ kind: 'question', number: number.get(id), label: nodes.get(id).label || t('Question'), reached: reached(id), left: Math.max(0, reached(id) - moved(id) - Number(done[id] || 0)), leftHere: t('{count} stopped here') });
    });
    Object.keys(arrivals).filter(id => id !== 'details' && !nodes.has(id) && reached(id) > 0).forEach(id => rows.push({ kind: 'removed', label: t('A step that was removed from the form'), reached: reached(id), left: null, leftHere: '' }));
    rows.push({ kind: 'submitted', label: t('Submitted an application'), reached: Number(raw.submitted || 0), left: null, leftHere: '' });
    rows.forEach(row => { row.share = row.left !== null && row.reached > 0 ? row.left / row.reached : null; });
    // The biggest drop inside the form (visitors who never start are normal and would hide it), with enough people to mean something.
    const candidates = rows.filter(row => ['start', 'details', 'question'].includes(row.kind) && row.reached >= REPORT_STEP_MIN_SAMPLE && row.left > 0);
    const top = candidates.reduce((best, row) => (!best || row.share > best.share || (row.share === best.share && row.left > best.left) ? row : best), null);
    return { rows, top };
  }
  function reportStepsHtml(raw) {
    if (!raw.hasData) return '<p class="rpt-empty">' + (raw.versions && raw.versions.length > 1 ? t('No steps were counted for this version in the chosen period. Try a wider period or another version.') : t('No steps have been counted for this job yet. They are counted when candidates open its form.')) + '</p>';
    const model = reportStepsModel(raw);
    const maxReached = Math.max(1, ...model.rows.map(row => row.reached));
    const since = raw.since && reportData && reportData.range && raw.range.from > reportData.range.from
      ? '<p class="rpt-note">' + esc(t('Steps are counted from {since}, so the numbers above cover {from} – {to}.', { since: reportDayLabel(raw.since, true), from: reportDayLabel(raw.range.from), to: reportDayLabel(raw.range.to, true) })) + '</p>' : '';
    return '<div class="rpt-steps-head" aria-hidden="true"><span>' + t('Step') + '</span><span></span><span>' + t('Reached') + '</span><span>' + t('Stopped') + '</span></div>'
      + '<ol class="rpt-steps">' + model.rows.map(row => {
        const isTop = model.top === row;
        const name = (row.kind === 'question' ? '<span class="rpt-step-num">' + t('Q{number}', { number: row.number }) + '</span>' : '') + '<span class="rpt-step-label">' + esc(row.label) + '</span>';
        const stopped = row.left === null ? '<span class="rpt-left"></span>' : (row.left > 0
          ? '<span class="rpt-left' + (isTop ? ' is-top' : '') + '" title="' + esc(row.leftHere.replace('{count}', reportNumber(row.left))) + '">−' + reportNumber(row.left) + ' · ' + Math.round(row.share * 100) + '%</span>'
          : '<span class="rpt-left is-none">—</span>');
        return '<li class="rpt-step rpt-step-' + row.kind + (isTop ? ' is-top' : '') + '"><span class="rpt-step-name">' + name + '</span><span class="rpt-track" aria-hidden="true"><span class="rpt-fill" style="width:' + (row.reached / maxReached * 100) + '%"></span></span><strong class="rpt-step-count">' + reportNumber(row.reached) + '</strong>' + stopped + '</li>';
      }).join('') + '</ol>' + since;
  }
  // The form changes over time; the picker only exists once a job has more than one version.
  function reportVersionLabel(version) {
    const started = reportDayLabel(String(version.startedAt).slice(0, 10), true);
    if (version.current) return t('Version {number} · current (since {date})', { number: version.number, date: started });
    return t('Version {number} · {from} – {to}', { number: version.number, from: reportDayLabel(String(version.startedAt).slice(0, 10)), to: reportDayLabel(String(version.endedAt).slice(0, 10), true) });
  }
  function reportVersionPickerHtml(raw) {
    const versions = Array.isArray(raw.versions) ? raw.versions : [];
    if (versions.length < 2) return '';
    const selected = raw.version ? raw.version.id : '';
    return '<label class="rpt-version"><span>' + t('Form version') + '</span><select id="rpt-steps-version" class="applicants-filter" aria-label="' + t('Form version') + '">'
      + versions.map(version => '<option value="' + esc(version.id) + '"' + (version.id === selected ? ' selected' : '') + '>' + esc(reportVersionLabel(version)) + '</option>').join('') + '</select></label>';
  }
  async function loadReportSteps() {
    const body = root.querySelector('#rpt-steps-body');
    const slot = root.querySelector('#rpt-steps-version-slot');
    const job = reportData && reportData.selectedJob;
    if (!body || !job) return;
    if (reportStepsVersionFlow !== job.id) { reportStepsVersionFlow = job.id; reportStepsVersion = ''; }
    const requestId = ++reportStepsRequestId;
    reportSteps = null;
    body.innerHTML = '<div class="loading-card" style="margin-top:16px"><span>' + t('Loading the steps…') + '</span></div>';
    try {
      const range = reportRangeResolved || {};
      const raw = await window.PathwayBackend.getReportSteps(workspace.id, job.id, { from: range.from, to: range.to, versionId: reportStepsVersion });
      if (requestId !== reportStepsRequestId || !root.querySelector('#rpt-steps-body')) return;
      reportSteps = raw;
      if (slot) {
        slot.innerHTML = reportVersionPickerHtml(raw);
        slot.querySelector('#rpt-steps-version')?.addEventListener('change', event => { reportStepsVersion = event.target.value; void loadReportSteps(); });
        upgradeSelect(slot.querySelector('#rpt-steps-version'));
      }
      body.innerHTML = reportStepsHtml(raw);
    } catch (error) {
      if (requestId !== reportStepsRequestId || !root.querySelector('#rpt-steps-body')) return;
      body.innerHTML = '<div class="auth-error show" role="alert">' + esc(t('Could not load the steps: {reason}', { reason: error.message || t('check your connection and try again') })) + '</div><button class="btn btn-sm" id="rpt-steps-retry" type="button" style="margin-top:10px">' + t('Try again') + '</button>';
      body.querySelector('#rpt-steps-retry')?.addEventListener('click', () => { void loadReportSteps(); });
    }
  }
  function reportToCsv(data, scopeLabel, jobRows) {
    const rows = [];
    const block = (title, header, lines) => { if (rows.length) rows.push([]); rows.push([title]); rows.push(header); lines.forEach(line => rows.push(line)); };
    // Titles and column names follow the interface language; the numbers, the dates (YYYY-MM-DD) and what people wrote do not.
    const totals = data.totals;
    block(t('Nellio report'), [t('field'), t('value')], [
      [t('period from'), data.range.from], [t('period to'), data.range.to], [t('scope'), scopeLabel], [t('exported at'), new Date().toISOString()],
      [t('note'), t('Days are UTC days. Visits and form starts are anonymous page counters and can be inflated by anyone who knows the job link. A candidate is one person per job and e-mail address; a repeat application is not counted as a new candidate.')]
    ]);
    block(t('Summary'), [t('metric'), t('value')], [
      [t('visits'), totals.views], [t('form starts'), totals.starts], [t('candidates'), totals.candidates], [t('applications'), totals.applications],
      [t('repeat applications'), Math.max(0, Number(totals.applications || 0) - Number(totals.candidates || 0))], [t('moved to Failed automatically'), totals.autoFailed],
      [t('completion rate'), reportPercentText(Number(totals.funnelApplications || 0), Number(totals.starts || 0))]
    ]);
    block(t('Per day'), [t('day'), t('visits'), t('form starts'), t('new candidates'), t('repeat applications')], data.daily.map(d => [d.day, d.views, d.starts, d.candidates, Math.max(0, Number(d.applications || 0) - Number(d.candidates || 0))]));
    block(t('Where candidates are now'), [t('stage'), t('candidates')], data.stages.map(s => [reportStageLabel(s.status), s.n]));
    if (data.selectedJob) {
      if (reportSteps && reportSteps.hasData) block(t('Where candidates drop off') + (reportSteps.version && reportSteps.versions.length > 1 ? ' (' + t('form version {number}', { number: reportSteps.version.number }) + ')' : ''), [t('step'), t('people who reached it'), t('stopped here'), t('share who stopped')], reportStepsModel(reportSteps).rows.map(row => [(row.kind === 'question' ? t('Question {number}', { number: row.number }) + ': ' : '') + row.label, row.reached, row.left === null ? '' : row.left, row.share === null ? '' : Math.round(row.share * 100) + '%']));
      block(t('Auto-fail reasons'), [t('question'), t('reason'), t('candidates')], (data.autoFailGroups || []).flatMap(group => group.reasons.map(item => [group.question, autoFailReasonText(item.reason), item.n])));
    } else block(t('Jobs'), [t('job'), t('company'), t('status'), t('visits'), t('form starts'), t('candidates'), t('applications'), t('completion rate'), t('moved to Failed automatically')], jobRows.map(j => [j.title, j.company, j.status === 'published' ? t('Published') : j.status === 'draft' ? t('Draft') : j.status, j.views, j.starts, j.candidates, j.applications, reportPercentText(Number(j.funnelApplications || 0), Number(j.starts || 0)), j.autoFailed]));
    return rowsToCsv(rows);
  }
  function paintReport() {
    const content = root.querySelector('#reports-content');
    const data = reportData;
    if (!content || !data) return;
    const pickerInput = root.querySelector('#report-picker-input');
    if (pickerInput) {
      pickerInput.dataset.label = data.selectedJob ? (data.selectedJob.title || t('Untitled role')) : t('All jobs');
      markFiltering(pickerInput, reportFlow);
      if (document.activeElement !== pickerInput) pickerInput.value = pickerInput.dataset.label;
    }
    const companySelect = root.querySelector('#report-company');
    if (companySelect) {
      const companies = data.companies || [];
      companySelect.hidden = !companies.length;
      if (companies.length) {
        companySelect.innerHTML = '<option value="">' + t('All companies') + '</option>' + (data.hasJobsWithoutCompany ? '<option value="none">' + esc(workspace.name) + '</option>' : '') + companies.map(item => '<option value="' + esc(item.id) + '">' + esc(item.name) + '</option>').join('');
        companySelect.value = reportCompany;
        companySelect.disabled = Boolean(reportFlow);
        companySelect.title = reportFlow ? t('Choose “All jobs” to filter by company') : '';
      }
    }
    const exportButton = root.querySelector('#report-export');
    exportButton?.removeAttribute('disabled');
    content.setAttribute('aria-busy', 'false');
    if (!Number(data.jobCount)) {
      content.innerHTML = '<section class="applicants-empty"><span class="applicant-empty-icon" aria-hidden="true">' + ICONS.reports + '</span><h2>' + t('No data yet') + '</h2><p>' + t('Reports fill in as soon as you publish a job and people start to visit and apply.') + '</p>' + (hasPermission('flows') ? '<button class="btn btn-primary" id="reports-go-dashboard">' + t('Go to dashboard') + '</button>' : '') + '</section>';
      content.querySelector('#reports-go-dashboard')?.addEventListener('click', renderDashboard);
      exportButton?.setAttribute('disabled', '');
      return;
    }
    const totals = data.totals;
    const repeats = Math.max(0, Number(totals.applications || 0) - Number(totals.candidates || 0));
    const rate = reportPercentText(Number(totals.funnelApplications || 0), Number(totals.starts || 0));
    const sameDay = data.range.from === data.range.to;
    const card = (label, value, caption) => '<div class="rpt-stat"><span class="rpt-stat-label">' + esc(label) + '</span><strong class="rpt-stat-value">' + value + '</strong><span class="rpt-stat-caption">' + caption + '</span></div>';
    content.innerHTML = '<p class="rpt-summary"><strong>' + esc(reportScopeLabel(data)) + '</strong> · ' + esc(sameDay ? reportDayLabel(data.range.from, true) : reportDayLabel(data.range.from) + ' – ' + reportDayLabel(data.range.to, true)) + '</p>'
      + '<section class="rpt-stats" aria-label="' + t('Summary') + '">'
      + card(t('Page visits'), reportNumber(totals.views), t('Times the job page was opened'))
      + card(t('Started applying'), reportNumber(totals.starts), t('People who began the form'))
      + card(t('Candidates'), reportNumber(totals.candidates), repeats ? '+ ' + tn('{count} repeat application', '{count} repeat applications', repeats, { count: reportNumber(repeats) }) : t('First application of each person'))
      + card(t('Completion rate'), rate, t('Of those who started, how many sent the application'))
      + '</section>'
      + '<section class="rpt-card"><div class="rpt-card-head"><div><h2>' + t('Applications over time') + '</h2><p>' + (data.daily.length > 100 ? t('New candidates per week.') : t('New candidates per day.')) + '</p></div></div>' + reportChartHtml(data.daily) + '</section>'
      + '<div class="rpt-grid"><section class="rpt-card"><div class="rpt-card-head"><div><h2>' + t('Application funnel') + '</h2><p>' + t('How many visitors become applicants.') + '</p></div></div>' + reportFunnelHtml(totals) + '</section>'
      + '<section class="rpt-card"><div class="rpt-card-head"><div><h2>' + t('Where candidates are now') + '</h2><p>' + t('Current stage of the people who applied in this period.') + '</p></div></div>' + reportStagesHtml(data.stages) + '</section></div>'
      + '<section class="rpt-card"><div class="rpt-card-head"><div><h2>' + t('Automatic screening') + '</h2><p>' + t('Candidates moved to Failed by your auto-fail rules.') + '</p></div></div>' + reportAutoFailHtml(data) + '</section>'
      + (data.selectedJob ? '<section class="rpt-card"><div class="rpt-card-head"><div><h2>' + t('Where candidates drop off') + '</h2><p>' + t('How many people reached each step of this job’s form, and how many stopped there.') + '</p></div><div id="rpt-steps-version-slot"></div></div><div id="rpt-steps-body"></div></section>' : '')
      + (data.selectedJob ? '' : '<section class="rpt-card"><div class="rpt-card-head"><div><h2>' + t('Jobs') + '</h2><p>' + t('Compare your jobs in this period.') + '</p></div></div><div class="rpt-jobs-tools"><input type="search" id="rpt-jobs-search" class="applicants-search" placeholder="' + t('Search jobs') + '" aria-label="' + t('Search jobs') + '" maxlength="100" value="' + esc(reportJobsSearch) + '"><select id="rpt-jobs-sort" class="applicants-filter" aria-label="' + t('Sort jobs') + '">' + REPORT_JOB_SORTS.map(([value, text]) => '<option value="' + value + '"' + (reportJobsSort === value ? ' selected' : '') + '>' + t(text) + '</option>').join('') + '</select></div><div id="rpt-jobs-body" aria-live="polite"></div></section>')
      + '<p class="rpt-foot">' + t('Visits and form starts are anonymous page counters and can be inflated by anyone who knows the job link. Candidates are counted once per job and e-mail address. Days are UTC days.') + '</p>';
    if (data.selectedJob) void loadReportSteps();
    if (!data.selectedJob) {
      content.querySelector('#rpt-jobs-search')?.addEventListener('input', event => {
        clearTimeout(reportJobsSearchTimer);
        const value = event.target.value;
        reportJobsSearchTimer = setTimeout(() => { reportJobsSearch = value; void loadReportJobs(false); }, 300);
      });
      content.querySelector('#rpt-jobs-sort')?.addEventListener('change', event => { reportJobsSort = event.target.value; void loadReportJobs(false); });
      upgradeSelect(content.querySelector('#rpt-jobs-sort'));
      void loadReportJobs(false);
    }
  }
  async function loadReport() {
    const content = root.querySelector('#reports-content');
    if (!content) return;
    const requestId = ++reportRequestId;
    reportSteps = null; reportStepsRequestId += 1;
    content.setAttribute('aria-busy', 'true');
    content.innerHTML = '<div class="loading-card"><span>' + t('Loading the report…') + '</span></div>';
    try {
      const { from, to } = reportDates();
      const data = await window.PathwayBackend.getWorkspaceReport(workspace.id, { from, to, flowId: reportFlow, company: reportCompany });
      if (requestId !== reportRequestId || !root.querySelector('.reports-page')) return;
      reportData = data;
      reportRangeResolved = data.range;
      paintReport();
    } catch (error) {
      if (requestId !== reportRequestId || !root.querySelector('.reports-page')) return;
      if (reportFlow && /could not be found/i.test(error.englishMessage || error.message || '')) { reportFlow = ''; void loadReport(); return; }
      content.setAttribute('aria-busy', 'false');
      content.innerHTML = '<div class="auth-error show" role="alert">' + esc(t('Could not load the report: {reason}', { reason: error.message || t('check your connection and try again') })) + '</div><button class="btn" id="report-retry" style="margin-top:12px">' + t('Try again') + '</button>';
      content.querySelector('#report-retry')?.addEventListener('click', () => { void loadReport(); });
    }
  }
  // The job chooser in the header: you type in the field itself and the list follows. The search runs on the server and the list loads 8 more jobs each time you scroll to the end, so it works with hundreds of jobs.
  const REPORT_PICKER_PAGE = 8;
  function mountReportPicker() {
    const host = root.querySelector('#report-picker');
    if (!host) return;
    const input = host.querySelector('#report-picker-input'), list = host.querySelector('#report-picker-list');
    let timer = null, requestId = 0, active = -1, jobs = [], total = 0, query = '', loadingMore = false, failed = false;
    const isOpen = () => !list.hidden;
    const currentLabel = () => input.dataset.label || t('All jobs');
    const entries = () => [...(query ? [] : [{ value: '', label: t('All jobs'), company: '' }]), ...jobs.map(job => ({ value: job.id, label: job.title || t('Untitled role'), company: job.company || '' }))];
    const highlight = () => {
      list.querySelectorAll('.job-combobox-option').forEach((node, index) => node.classList.toggle('is-active', index === active));
      const node = list.querySelector('.job-combobox-option.is-active');
      if (node) { input.setAttribute('aria-activedescendant', node.id); node.scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
    };
    // Draws what is loaded so far, keeping the scroll position (the next page is added at the end).
    const render = (loading) => {
      const top = list.scrollTop;
      const items = entries();
      const more = jobs.length < total;
      list.innerHTML = (loading ? '<li class="job-combobox-note">' + t('Searching…') + '</li>'
        : items.map((item, index) => '<li role="option" id="report-job-opt-' + index + '" class="job-combobox-option" data-index="' + index + '" aria-selected="' + (item.value === reportFlow) + '"><span>' + esc(item.label) + '</span>' + (item.company ? '<small>' + esc(item.company) + '</small>' : '') + '</li>').join('')
          + (failed ? '<li class="job-combobox-note">' + t('Could not load the jobs.') + '</li>' : more ? '<li class="job-combobox-note">' + t('Loading more…') + '</li>' : (!jobs.length ? '<li class="job-combobox-note">' + t('No jobs match.') + '</li>' : '')));
      list.scrollTop = top;
      highlight();
    };
    const fetchPage = offset => window.PathwayBackend.getReportJobs(workspace.id, { from: (reportRangeResolved || {}).from, to: (reportRangeResolved || {}).to, company: reportCompany, search: query, sort: 'candidates', limit: REPORT_PICKER_PAGE, offset });
    const load = async () => {
      const id = ++requestId;
      jobs = []; total = 0; failed = false; loadingMore = false; active = -1;
      render(true);
      try {
        const page = await fetchPage(0);
        if (id !== requestId || !isOpen()) return;
        jobs = page.jobs; total = page.total;
        active = query ? (entries().length ? 0 : -1) : entries().findIndex(item => item.value === reportFlow);
        render(false);
        fillIfShort();
      } catch (error) { if (id === requestId) { failed = true; render(false); } }
    };
    const loadMore = async () => {
      if (loadingMore || failed || jobs.length >= total) return;
      loadingMore = true;
      const id = requestId;
      try {
        const page = await fetchPage(jobs.length);
        if (id !== requestId || !isOpen()) return;
        if (!page.jobs.length) total = jobs.length; else { jobs = jobs.concat(page.jobs); total = page.total; }
        render(false);
      } catch (error) { if (id === requestId) { failed = true; render(false); } }
      finally { loadingMore = false; }
      fillIfShort();
    };
    // If the first page does not fill the list (so there is nothing to scroll), keep loading.
    const fillIfShort = () => { if (isOpen() && !failed && jobs.length < total && list.scrollHeight <= list.clientHeight + 4) void loadMore(); };
    const show = () => { list.hidden = false; input.setAttribute('aria-expanded', 'true'); };
    const open = () => { if (isOpen()) return; show(); input.select(); query = ''; void load(); };
    const close = () => { clearTimeout(timer); requestId++; list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); input.value = currentLabel(); markFiltering(input, reportFlow); };
    const choose = index => {
      const item = entries()[index];
      if (!item) return;
      const changed = item.value !== reportFlow;
      if (changed) { reportFlow = item.value; input.dataset.label = item.label; }
      close();
      if (changed) void loadReport();
    };
    const move = step => { const count = entries().length; if (!count) return; active = (active + step + count) % count; highlight(); };
    input.addEventListener('focus', open);
    input.addEventListener('click', open);
    input.addEventListener('input', () => { if (!isOpen()) show(); clearTimeout(timer); timer = setTimeout(() => { query = input.value.trim(); void load(); }, 250); });
    input.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') { event.preventDefault(); if (isOpen()) { move(1); if (active >= entries().length - 2) void loadMore(); } else open(); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); if (isOpen()) move(-1); else open(); }
      else if (event.key === 'Enter') { if (isOpen()) { event.preventDefault(); if (active >= 0) choose(active); } }
      else if (event.key === 'Escape') { if (isOpen()) { event.preventDefault(); event.stopPropagation(); close(); } }
      else if (event.key === 'Tab') { if (isOpen()) close(); }
    });
    input.addEventListener('blur', close);
    list.addEventListener('scroll', () => { if (list.scrollTop + list.clientHeight >= list.scrollHeight - 48) void loadMore(); });
    // mousedown (not click) so the field keeps focus and the list does not close before the choice is made
    list.addEventListener('mousedown', event => { event.preventDefault(); const node = event.target.closest('[data-index]'); if (node) choose(Number(node.dataset.index)); });
  }
  async function exportReportCsv(button) {
    if (!reportData) return;
    const data = reportData;
    const original = button.textContent;
    button.disabled = true; button.textContent = t('Preparing…');
    try {
      const jobRows = [];
      if (!data.selectedJob) {
        // Every job, 50 at a time (not only the ten shown on screen).
        for (let offset = 0; offset < 2000; offset += 50) {
          const page = await window.PathwayBackend.getReportJobs(workspace.id, { from: data.range.from, to: data.range.to, company: reportCompany, search: '', sort: 'candidates', limit: 50, offset });
          jobRows.push(...page.jobs);
          if (!page.jobs.length || offset + 50 >= page.total) break;
        }
      }
      downloadTextFile('nellio-report-' + new Date().toISOString().slice(0, 10) + '.csv', reportToCsv(data, reportScopeLabel(data), jobRows));
      showToast(t('Report downloaded.'));
    } catch (error) {
      showToast(t('Could not prepare the report. Please try again.'));
    } finally { button.disabled = false; button.textContent = original; }
  }
  async function renderReports() {
    if (!hasPermission('view_reports')) return renderAccessMessage('view_reports');
    setRoute('reports');
    currentId = null; selectedId = null;
    reportData = null; reportRangeResolved = null;
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('reports')}<main class="reports-page"><div class="reports-heading"><div><h1>${t('Reports')}</h1><p>${t('See how your jobs are doing: who visits, who applies and where candidates end up.')}</p></div><div class="reports-tools"><div class="rpt-seg-control" role="group" aria-label="${t('Period')}">${REPORT_RANGES.map(item => `<button type="button" class="rpt-seg-btn${item.key === reportRange ? ' is-active' : ''}" data-report-range="${item.key}" aria-pressed="${item.key === reportRange}">${t(item.label)}</button>`).join('')}</div><select id="report-company" class="applicants-filter" aria-label="${t('Filter by company')}" hidden><option value="">${t('All companies')}</option></select><div class="rpt-picker" id="report-picker"><div class="rpt-picker-field"><input type="text" class="applicants-filter rpt-picker-input" id="report-picker-input" role="combobox" aria-expanded="false" aria-controls="report-picker-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" aria-label="${t('Filter by job')}" placeholder="${t('Search jobs')}" maxlength="100" value="${t('All jobs')}"><span class="job-combobox-chevron" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7.5 10 13l5.5-5.5"/></svg></span></div><ul class="job-combobox-list" id="report-picker-list" role="listbox" aria-label="${t('Jobs')}" hidden></ul></div><button class="btn btn-sm" id="report-export" type="button" disabled>↓ ${t('Export CSV')}</button></div></div><div id="reports-content" aria-live="polite" aria-busy="true"></div></main></div></div>`;
    bindSidebar(); bindPlanControl();
    root.querySelector('#brand-home')?.addEventListener('click', event => { event.preventDefault(); hasPermission('flows') ? renderDashboard() : renderAccessMessage('flows'); });
    
    root.querySelectorAll('[data-report-range]').forEach(button => button.addEventListener('click', () => {
      if (reportRange === button.dataset.reportRange) return;
      reportRange = button.dataset.reportRange;
      root.querySelectorAll('[data-report-range]').forEach(item => { const on = item.dataset.reportRange === reportRange; item.classList.toggle('is-active', on); item.setAttribute('aria-pressed', String(on)); });
      void loadReport();
    }));
    root.querySelector('#report-company')?.addEventListener('change', event => { reportCompany = event.target.value; reportFlow = ''; void loadReport(); });
    upgradeSelect(root.querySelector('#report-company'), { filter: true });
    mountReportPicker();
    root.querySelector('#report-export')?.addEventListener('click', event => { void exportReportCsv(event.currentTarget); });
    // Custom column names live in the board setup, which people with the Candidates permission can read; without it a generic name is shown.
    if (!reportBoardTried && !boardConfig.customStages.length) {
      reportBoardTried = true;
      window.PathwayBackend.getBoardConfig(workspace.id).then(config => { boardConfig = config; if (reportData && root.querySelector('.reports-page')) paintReport(); }).catch(() => { /* generic names are shown */ });
    }
    await loadReport();
  }

  // Diversity page (permission "Diversity"): combined percentages of the candidates' voluntary answers, one job at a time.
  // The database does all the counting, the rounding and the hiding of small groups; this page only draws what it is given
  // (it never receives a head count, a name or an e-mail address).
  const DIVERSITY_TITLES = { genderIdentity: 'Gender identity', transgender: 'Transgender', sexualOrientation: 'Sexual orientation', raceEthnicity: 'Race and ethnicity', disability: 'Disability or chronic condition', disabilityType: 'Type of disability or condition' };
  let diversityFlow = '';
  let diversityRequestId = 0;
  let diversityData = null; // the report on screen (only whole percentages); null while loading or when there is nothing to show

  function setDiversityExport(data) {
    diversityData = data && data.enough ? data : null;
    const button = root.querySelector('#diversity-export');
    if (button) button.disabled = !diversityData;
  }

  // "Export CSV": the same whole percentages the page shows, nothing more (no head counts, names or e-mail addresses).
  // The band for the number of answers (the database never sends the exact number), in the interface language.
  const DIVERSITY_SIZES = { '10-29': [10, 29], '30-99': [30, 99], '100-199': [100, 199], '200-399': [200, 399], '400-999': [400, 999] };
  function diversitySizeLabel(size) {
    if (size === '1000+') return t('{number} or more', { number: window.PathwayI18n.formatNumber(1000) });
    const band = DIVERSITY_SIZES[size];
    return band ? t('{from} to {to}', { from: band[0], to: band[1] }) : '';
  }
  // Answers are stored in English (the report adds them up); only the screen and the export translate them.
  const diversityAnswerLabel = answer => t(String(answer));
  function diversityToCsv(data, jobLabel) {
    const PNTS = 'Prefer not to say';
    const coverage = Number.isFinite(Number(data.coverage)) && data.coverage !== null ? Math.round(Number(data.coverage)) : '';
    // The table comes first (percentage right after the question); the long note goes last, in the third column, so it never widens the percentage column.
    const rows = [[t('question'), t('percentage'), t('answer')]];
    (data.questions || []).forEach(question => {
      const title = DIVERSITY_TITLES[question.key] ? t(DIVERSITY_TITLES[question.key]) : String(question.key);
      if (!question.enough) { rows.push([title, '', t('Not enough answers to show this question privately')]); return; }
      const items = [...(question.items || [])].sort((a, b) => (a.answer === PNTS) - (b.answer === PNTS) || b.pct - a.pct);
      if (question.other) items.push({ answer: 'Other groups (small groups combined)', pct: question.other.pct });
      items.forEach(item => rows.push([title, Math.max(0, Math.min(100, Math.round(Number(item.pct) || 0))), diversityAnswerLabel(item.answer)]));
    });
    rows.push([], [t('Nellio diversity report')], [t('job'), '', jobLabel], [t('based on'), '', diversitySizeLabel(data.size)], [t('answer rate (%)'), '', coverage], [t('report updated at'), '', data.generatedAt || ''], [t('exported at'), '', new Date().toISOString()],
      [t('note'), '', t('Percentages are rounded to whole numbers, so they may not add up to exactly 100%. Groups of fewer than 5 people are combined under “Other groups”. Candidates count once their application is at least 7 days old and the numbers refresh once a day. Use these numbers to understand your hiring process, not to make decisions about individual people.')]);
    return rowsToCsv(rows);
  }

  function exportDiversityCsv() {
    if (!diversityData) return;
    const select = root.querySelector('#diversity-job');
    const label = select && select.selectedOptions[0] ? select.selectedOptions[0].textContent : '';
    try {
      downloadTextFile('nellio-diversity-' + new Date().toISOString().slice(0, 10) + '.csv', diversityToCsv(diversityData, label));
      showToast(t('Diversity report downloaded.'));
    } catch (error) {
      showToast(t('Could not prepare the report. Please try again.'));
    }
  }

  function diversityQuestionHtml(question) {
    const title = DIVERSITY_TITLES[question.key] ? t(DIVERSITY_TITLES[question.key]) : String(question.key);
    if (!question.enough) return `<section class="rpt-card"><div class="rpt-card-head"><h2>${esc(title)}</h2></div><p class="rpt-empty">${t('Not enough answers to show this question privately.')}</p></section>`;
    const PNTS = 'Prefer not to say';
    const items = [...(question.items || [])].sort((a, b) => (a.answer === PNTS) - (b.answer === PNTS) || b.pct - a.pct);
    if (question.other) items.push({ answer: 'Other groups (small groups combined)', pct: question.other.pct, muted: true });
    const rows = items.map(item => {
      const pct = Math.max(0, Math.min(100, Math.round(Number(item.pct) || 0)));
      return `<li class="rpt-funnel-row"><div class="rpt-funnel-head"><span>${esc(diversityAnswerLabel(item.answer))}</span><strong>${pct}%</strong></div><span class="rpt-track" aria-hidden="true"><span class="rpt-fill${item.muted ? ' is-muted' : ''}" style="width:${pct}%"></span></span></li>`;
    }).join('');
    return `<section class="rpt-card"><div class="rpt-card-head"><h2>${esc(title)}</h2></div><ul class="rpt-funnel">${rows}</ul></section>`;
  }

  function paintDiversityReport(data) {
    const content = root.querySelector('#diversity-content');
    if (!content) return;
    content.setAttribute('aria-busy', 'false');
    setDiversityExport(data);
    if (!data.enough) {
      content.innerHTML = '<section class="rpt-card"><p class="rpt-empty">' + t('There are not enough answers for this job to show results privately yet. Candidates count once their application is at least 7 days old, and results appear once at least 10 candidates have answered.') + '</p></section>';
      return;
    }
    const updated = data.generatedAt && !Number.isNaN(new Date(data.generatedAt).getTime()) ? window.PathwayI18n.formatDate(new Date(data.generatedAt), { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    const coverage = Number.isFinite(Number(data.coverage)) && data.coverage !== null ? Math.round(Number(data.coverage)) : null;
    // The database only sends a band for the number of answers (never the exact number).
    const size = diversitySizeLabel(data.size);
    const summary = [size ? t('Based on {size} answers', { size: `<strong>${esc(size)}</strong>` }) : '', coverage === null ? '' : t('{percent} of the candidates answered the voluntary questions', { percent: `<strong>${coverage}%</strong>` }), updated ? t('updated {date}', { date: esc(updated) }) : ''].filter(Boolean).join(' · ');
    content.innerHTML = `<p class="rpt-summary">${summary}</p><div class="rpt-grid">${(data.questions || []).map(diversityQuestionHtml).join('')}</div><p class="rpt-note">${t('Use these numbers to understand your hiring process, not to make decisions about individual people. Candidates count once their application is at least 7 days old and the numbers refresh once a day. Percentages are rounded to whole numbers, so they may not add up to exactly 100%. Groups of fewer than 5 people are never shown on their own: they are combined under “Other groups”.')}</p>`;
  }

  async function loadDiversityReport() {
    const content = root.querySelector('#diversity-content');
    if (!content || !diversityFlow) return;
    const requestId = ++diversityRequestId;
    setDiversityExport(null);
    content.setAttribute('aria-busy', 'true');
    content.innerHTML = '<p class="rpt-empty">' + t('Loading…') + '</p>';
    try {
      const data = await window.PathwayBackend.getDiversityReport(workspace.id, diversityFlow);
      if (requestId !== diversityRequestId || !root.querySelector('.diversity-page')) return;
      paintDiversityReport(data);
    } catch (error) {
      if (requestId !== diversityRequestId || !root.querySelector('.diversity-page')) return;
      content.setAttribute('aria-busy', 'false');
      content.innerHTML = '<div class="auth-error show" role="alert">' + esc(t('Could not load the report: {reason}', { reason: error.message || t('check your connection and try again') })) + '</div><button class="btn" id="diversity-retry" style="margin-top:12px">' + t('Try again') + '</button>';
      content.querySelector('#diversity-retry')?.addEventListener('click', () => { void loadDiversityReport(); });
    }
  }

  async function renderDiversity() {
    if (!hasPermission('diversity')) return renderAccessMessage('diversity');
    setRoute('diversity');
    currentId = null; selectedId = null;
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('diversity')}<main class="diversity-page"><div class="reports-heading"><div><h1>${t('Diversity')}</h1><p>${t('Combined percentages from candidates’ voluntary self-identification answers, one job at a time.')}</p></div><div class="reports-tools"><select id="diversity-job" class="applicants-filter" aria-label="${t('Choose a job')}" hidden></select><button class="btn btn-sm" id="diversity-export" type="button" disabled>↓ ${t('Export CSV')}</button></div></div><div id="diversity-content" aria-live="polite" aria-busy="true"></div></main></div></div>`;
    bindSidebar(); bindPlanControl();
    root.querySelector('#brand-home')?.addEventListener('click', event => { event.preventDefault(); hasPermission('flows') ? renderDashboard() : renderAccessMessage('flows'); });
    
    const content = root.querySelector('#diversity-content');
    const select = root.querySelector('#diversity-job');
    upgradeSelect(select);
    diversityData = null;
    root.querySelector('#diversity-export')?.addEventListener('click', exportDiversityCsv);
    const requestId = ++diversityRequestId;
    let jobs = [];
    try {
      jobs = await window.PathwayBackend.getDiversityJobs(workspace.id);
    } catch (error) {
      if (requestId !== diversityRequestId || !root.querySelector('.diversity-page')) return;
      content.setAttribute('aria-busy', 'false');
      content.innerHTML = '<div class="auth-error show" role="alert">' + esc(t('Could not load the jobs: {reason}', { reason: error.message || t('check your connection and try again') })) + '</div><button class="btn" id="diversity-retry" style="margin-top:12px">' + t('Try again') + '</button>';
      content.querySelector('#diversity-retry')?.addEventListener('click', () => { void renderDiversity(); });
      return;
    }
    if (requestId !== diversityRequestId || !root.querySelector('.diversity-page')) return;
    if (!jobs.length) {
      content.setAttribute('aria-busy', 'false');
      content.innerHTML = '<section class="rpt-card"><p class="rpt-empty">' + t('None of your jobs has collected diversity answers yet.') + '</p></section>';
      return;
    }
    if (!jobs.some(job => job.id === diversityFlow)) diversityFlow = jobs[0].id;
    select.innerHTML = jobs.map(job => `<option value="${esc(job.id)}">${esc(job.title)}${job.company ? ' · ' + esc(job.company) : ''}</option>`).join('');
    select.value = diversityFlow;
    select.hidden = false;
    select.addEventListener('change', () => { diversityFlow = select.value; void loadDiversityReport(); });
    await loadDiversityReport();
  }

  function formatPlanDate(value) {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : window.PathwayI18n.formatDate(date, { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function paymentHistoryPanelMarkup() {
    return `<section class="payment-history-panel" id="payment-history-panel" ${paymentHistoryOpen ? '' : 'hidden'} aria-live="polite"><p class="payment-history-message" id="payment-history-message">${t('Your invoices will appear here.')}</p><div class="payment-history-list" id="payment-history-list"></div><div class="payment-history-more-wrap" id="payment-history-more-wrap" hidden><button class="btn" id="load-more-payment-history">${t('Load older invoices')}</button></div></section>`;
  }

  function renderAccessMessage(section) {
    currentId = null; selectedId = null;
    const area = section === 'flows' ? t('Jobs') : section === 'manage_companies' ? t('Companies') : section === 'view_reports' ? t('Reports') : section === 'diversity' ? t('Diversity') : section === 'workflows' ? t('Workflows') : t('Applicants');
    const permitted = Boolean(teamMember?.[`can_${section}`]);
    const message = !subscription?.active
      ? t('The workspace plan is inactive. Access to shared workspace data is paused until the owner restores it.')
      : permitted ? t('This area is unavailable for this account.') : t('The workspace owner has not enabled {area} access for your account.', { area });
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('')}<main class="my-team-page"><section class="team-empty-state"><h1>${t('{area} access is unavailable', { area })}</h1><p>${esc(message)}</p>${teamMember ? `<button class="btn" id="open-my-team">${t('Open My Team')}</button>` : ''}</section></main></div></div>`;
    bindSidebar();
    root.querySelector('#brand-home')?.addEventListener('click', event => { event.preventDefault(); if (hasPermission('flows')) renderDashboard(); });
    
    root.querySelector('#open-my-team')?.addEventListener('click', () => { void renderMyTeam(); });
  }

  // The access options of a person or an invitation are a multiselect: the checkboxes (unchanged) live in a dropdown, the chosen ones show as chips.
  function paintPermissionMulti(multi) {
    const chosen = [...multi.querySelectorAll('.perm-multi-panel label')].filter(label => label.querySelector('input').checked).map(label => label.querySelector('span').textContent);
    multi.querySelector('.perm-multi-summary').innerHTML = chosen.length ? chosen.map(name => '<span class="perm-chip">' + esc(name) + '</span>').join('') : '<span class="perm-none">' + t('No access') + '</span>';
    multi.dataset.painted = '1';
  }
  function closePermissionMultis(except = null) {
    root.querySelectorAll('.perm-multi').forEach(multi => {
      if (multi === except) return;
      const panel = multi.querySelector('.perm-multi-panel');
      if (panel.hidden) return;
      panel.hidden = true; multi.querySelector('.perm-multi-btn').setAttribute('aria-expanded', 'false');
    });
  }
  // While a change is being saved the options are locked: say so, above them.
  function setPermissionBusy(card, busy) {
    card.querySelectorAll('.perm-multi').forEach(multi => {
      const notice = multi.querySelector('.perm-multi-busy');
      if (notice) notice.hidden = !busy;
      multi.classList.toggle('is-busy', busy);
    });
  }
  function bindPermissionMultis() {
    const paintNew = () => root.querySelectorAll('.perm-multi:not([data-painted])').forEach(paintPermissionMulti);
    new MutationObserver(paintNew).observe(root, { childList: true, subtree: true });
    root.addEventListener('click', event => {
      const button = event.target instanceof Element ? event.target.closest('.perm-multi-btn') : null;
      if (!button) return;
      const multi = button.closest('.perm-multi'), panel = multi.querySelector('.perm-multi-panel');
      const open = panel.hidden;
      closePermissionMultis(open ? multi : null);
      panel.hidden = !open; button.setAttribute('aria-expanded', String(open));
    });
    root.addEventListener('change', event => {
      const multi = event.target instanceof Element ? event.target.closest('.perm-multi') : null;
      if (multi) paintPermissionMulti(multi);
    });
    root.addEventListener('keydown', event => {
      const multi = event.target instanceof Element ? event.target.closest('.perm-multi') : null;
      if (multi && event.key === 'Escape' && !multi.querySelector('.perm-multi-panel').hidden) { event.preventDefault(); closePermissionMultis(); multi.querySelector('.perm-multi-btn').focus(); }
    });
    root.addEventListener('focusout', event => {
      const multi = event.target instanceof Element ? event.target.closest('.perm-multi') : null;
      if (multi && event.relatedTarget instanceof Element && !multi.contains(event.relatedTarget)) closePermissionMultis();
    });
    document.addEventListener('pointerdown', event => {
      if (!(event.target instanceof Element) || !event.target.closest('.perm-multi')) closePermissionMultis();
    }, true);
    paintNew();
  }

  // The team page (sidebar "Workspace") is titled with the workspace name, numbered I, II like the header when names repeat (owner, 2026-11-17).
  function teamPageTitle() {
    if (!workspace) return t('My Team');
    return esc(workspaceLabels().get(workspace.id) || workspace.name || t('My Team'));
  }

  // Dates in My Team follow the interface language.
  const teamDate = value => window.PathwayI18n.formatDate(value, { year: 'numeric', month: 'short', day: 'numeric' });
  function teamPermissionControls(permissions = {}, disabled = false) {
    return `<div class="perm-multi"><button type="button" class="perm-multi-btn" aria-haspopup="true" aria-expanded="false" aria-label="${t('Choose what this person can access')}"><span class="perm-multi-summary"></span>${CHEVRON}</button><div class="perm-multi-panel" role="group" aria-label="${t('Access')}" hidden><div class="perm-multi-busy" role="status" aria-live="polite" hidden>${t('Applying changes, please wait.')}</div><label><input type="checkbox" data-permission="flows" ${permissions.can_flows !== false ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${t('Jobs')}</span></label><label><input type="checkbox" data-permission="companies" ${permissions.can_manage_companies !== false ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${t('Companies')}</span></label><label><input type="checkbox" data-permission="applicants" ${permissions.can_applicants !== false ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${t('Candidates')}</span></label><label><input type="checkbox" data-permission="team" ${permissions.can_manage_team !== false ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${t('Workspace')}</span></label><label><input type="checkbox" data-permission="stages" ${permissions.can_customize_stages !== false ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${t('Customize stages')}</span></label><label><input type="checkbox" data-permission="reports" ${permissions.can_view_reports !== false ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${t('Reports')}</span></label><label><input type="checkbox" data-permission="diversity" ${permissions.can_diversity === true ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${t('Diversity')}</span></label><label><input type="checkbox" data-permission="workflows" ${permissions.can_workflows === true ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${t('Workflows')}</span></label></div></div>`;
  }

  // Name on top and e-mail below it (the e-mail always stays visible in My Team). Without a known name only the e-mail shows.
  function teamPersonLines(userId, email) {
    const known = teamDirectory.find(person => person.userId === userId) || (userId === user.id ? myProfile : null);
    const name = personName(known);
    return name ? '<strong>' + esc(name) + '</strong><span class="team-person-email">' + esc(email) + '</span>' : '<strong>' + esc(email) + '</strong>';
  }
  // AI credits (plano-creditos-ia.md, phase 4): the usage bar. Everybody on the team sees it (Workspace); the owner also sees the switches (My Plan).
  // The numbers come from get_ai_credit_summary (the database decides what is left); nothing on this screen is a security boundary.
  const AI_FEATURE_SWITCHES = [['aiEnabled', 'All AI features'], ['questionsEnabled', 'Writing interview questions'], ['interviewsEnabled', 'AI interviews'], ['meetingsEnabled', 'Meeting transcription and minutes'], ['resumeMatchEnabled', 'Resume analysis']];
  const aiCreditsNumber = value => window.PathwayI18n.formatNumber(Number(value || 0), { notation: 'compact', maximumFractionDigits: 1 });
  // Pay as you go (plano-creditos-ia.md, phase 6): money is always shown in US dollars, from cents.
  const aiMoneyShort = cents => { try { const whole = (Number(cents) || 0) % 100 === 0; return new Intl.NumberFormat(window.PathwayI18n.language, { style: 'currency', currency: 'USD', minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format((Number(cents) || 0) / 100); } catch (_) { return 'US$ ' + ((Number(cents) || 0) / 100); } };
  const aiMoney = cents => { try { return new Intl.NumberFormat(window.PathwayI18n.language, { style: 'currency', currency: 'USD' }).format((Number(cents) || 0) / 100); } catch (_) { return 'US$ ' + ((Number(cents) || 0) / 100).toFixed(2); } };
  // The last "extra" block read from get_ai_credit_summary: it decides which sentence a blocked AI feature shows (the extra may be off, paused or at its limit).
  let aiExtraSeen = null;
  const aiExtraSentence = () => {
    const extra = aiExtraSeen;
    if (extra && extra.enabled) return extra.block === 'paused' ? t('Extra AI usage is paused until a payment is settled.') : extra.block === 'cap' ? t('The extra usage limit for this period was reached.') : '';
    return t('The workspace owner can allow extra AI usage (pay as you go) in My Plan.');
  };
  async function refreshAiExtra() {
    try { const summary = await window.PathwayBackend.getAiCreditSummary(workspace.id); aiExtraSeen = (summary && summary.extra) || null; } catch (_) { /* keeps the last one */ }
  }
  let aiMoreOpen = false; // the owner's "More options" fold of the credits card; kept while the card is redrawn
  function aiCreditsHtml(summary, owner) {
    const percent = Math.max(0, Math.min(100, Number(summary.percent) || 0));
    const reservedPercent = Math.max(0, Math.min(100 - percent, Number(summary.reservedPercent) || 0));
    const usedShown = Number(summary.used) > 0 ? Math.max(percent, 1) : percent; // a little spent is still shown: at least a thin purple bar
    const full = Number(summary.remaining) <= 0;
    const warn = !full && percent + reservedPercent >= 80;
    const renews = summary.periodEnd ? teamDate(summary.periodEnd) : '';
    const settings = summary.settings || {};
    const off = AI_FEATURE_SWITCHES.filter(([key]) => settings[key] === false).map(([, label]) => t(label));
    const extra = summary.extra || {};
    const extraOn = extra.enabled === true;
    const pausedUntil = renews ? ' ' + t('AI features are paused until {date}.', { date: esc(renews) }) : '';
    const note = full
      ? (extraOn && extra.block === 'paused'
        ? '<p class="ai-credits-note is-full" role="status">' + t('Extra AI usage is paused until a payment is settled.') + '</p>'
        : extraOn && extra.block === 'cap'
          ? '<p class="ai-credits-note is-full" role="status">' + t('You have used all your AI credits and the extra usage limit for this period.') + pausedUntil + (owner ? ' ' + t('Raise the limit below to keep going.') : '') + '</p>'
          : extraOn
            ? '<p class="ai-credits-note is-warn" role="status">' + t('Your plan credits are used. AI keeps working as extra usage, charged separately.') + '</p>'
            : '<p class="ai-credits-note is-full" role="status">' + t('You have used all your AI credits for this period.') + pausedUntil + (owner ? ' ' + t('You can allow extra usage (pay as you go) below.') : ' ' + t('The workspace owner can allow extra AI usage (pay as you go) in My Plan.')) + '</p>')
      : warn ? '<p class="ai-credits-note is-warn" role="status">' + t('You have used {percent}% of your AI credits for this period.', { percent }) + '</p>' : '';
    // the extra, in dollars (owner only: members only learn that it is on)
    const pricePerMillion = Number(extra.pricePerMillionCents) || 1000;
    let extraLine = '';
    // The extra stays on the screen while there is extra usage in the period, even after the owner turned it off (small tag with the date).
    // It is shown in CREDITS, like the plan bar (what the person is buying and what every use takes off). Everybody on the team sees the credits and the bar;
    // only the owner also sees the dollars (a quieter line below). Without a limit there is no bar: the team is told so, plainly.
    // While it is ON the bar is used / limit with the reserve in grey inside it. Once it is OFF the room is closed, so the total is used + reserved:
    // the grey part turns purple as the reserved interviews run (or disappears if they are cancelled) and the bar ends at 100%.
    const usedCredits = Number(extra.usedCredits) || 0;
    if (extraOn || usedCredits > 0) {
      const capCents = extraOn && !extra.noCap && extra.capUsd != null ? Math.round(Number(extra.capUsd) * 100) : 0;
      const usedCents = Number(extra.usedCents) || 0;
      const reservedCredits = Number(extra.reservedCredits) || 0;
      const totalCredits = extraOn ? (Number(extra.capCredits) || 0) : usedCredits + reservedCredits;
      const reservedShown = Math.max(0, Math.min(reservedCredits, totalCredits - usedCredits));
      const extraPercent = totalCredits ? Math.max(usedCredits > 0 ? 1 : 0, Math.min(100, Math.floor(usedCredits * 100 / totalCredits))) : 0;
      const extraReservedPercent = totalCredits ? Math.max(0, Math.min(100 - extraPercent, Math.ceil(reservedShown * 100 / totalCredits))) : 0;
      const dollars = capCents ? t('{used} of {limit}', { used: aiMoney(usedCents), limit: aiMoney(capCents) }) : aiMoney(usedCents);
      const notChargedCents = Math.max(0, usedCents - (Number(extra.chargedCents) || 0));
      const charged = Number(extra.chargedCents) > 0 || notChargedCents > 0 ? ' · ' + t('Charged so far: {charged}. Not charged yet: {owed}.', { charged: aiMoney(extra.chargedCents), owed: aiMoney(notChargedCents) }) : '';
      const extraNote = owner ? '<p class="ai-credits-note">' + esc(dollars + charged) + '</p>' : (extraOn && !totalCredits ? '<p class="ai-credits-note is-extra" role="status">' + t('Extra AI usage is on for this workspace, without limit.') + '</p>' : '');
      const offTag = !extraOn && extra.disabledAt ? '<small class="ai-extra-tag">' + t('Turned off on {date}', { date: esc(teamDate(extra.disabledAt)) }) + '</small>' : '';
      extraLine = '<div class="ai-extra-usage"><div class="ai-credits-figure"><div class="ai-extra-title"><strong>' + (totalCredits ? t('Extra usage: {used} of {limit}', { used: aiCreditsNumber(usedCredits), limit: aiCreditsNumber(totalCredits) }) : t('Extra usage: {used}', { used: aiCreditsNumber(usedCredits) })) + '</strong>' + offTag + '</div>' + (totalCredits ? '<span>' + extraPercent + '%</span>' : '') + '</div>'
        + (totalCredits ? '<div class="ai-credits-bar ai-extra-bar' + (extra.block ? ' is-full' : '') + '" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + extraPercent + '" aria-label="' + t('Extra usage') + '"><span class="ai-credits-used" style="width:' + extraPercent + '%"></span><span class="ai-credits-reserved" style="width:' + extraReservedPercent + '%"></span></div>' : '')
        + extraNote
        + '</div>';
    }
    // Pay as you go (owner): the switch is always there. Turning it ON opens a window to choose the limit (or no limit); turning it OFF opens a window that
    // explains the consequences. When it is on, one quiet line shows the limit with a small Change button.
    const limitLabel = extra.noCap ? t('No limit') : t('{amount} limit', { amount: aiMoneyShort(Math.round(Number(extra.capUsd || 0) * 100)) });
    const payg = owner
      ? '<div class="ai-credits-switches ai-extra-settings"><h3>' + t('Pay as you go') + '</h3><p class="field-help">' + t('Keep using AI after your plan credits are used. Extra usage costs {price} per 1 million credits and is charged separately from your plan.', { price: aiMoney(pricePerMillion) }) + '</p>'
        + '<label class="iv-switch"><input type="checkbox" role="switch" data-extra-enabled' + (extraOn ? ' checked' : '') + '><span class="iv-switch-track" aria-hidden="true"></span><span class="iv-switch-text">' + t('Allow extra AI usage') + '</span></label>'
        + (extraOn ? '<div class="ai-extra-summary"><span class="ai-extra-limit">' + esc(limitLabel) + '</span><button class="btn btn-sm" type="button" data-extra-change>' + t('Change') + '</button></div>' : '')
        + '</div>'
      : '';
    const reservedNote = Number(summary.reserved) > 0 ? '<p class="ai-credits-note" role="status"><span class="ai-credits-key" aria-hidden="true"></span>' + t('{reserved} reserved for interviews already created. They are released when the interviews are over or cancelled.', { reserved: aiCreditsNumber(summary.reserved) }) + '</p>' : '';
    const switches = owner
      ? '<div class="ai-credits-switches"><h3>' + t('AI features') + '</h3><p class="field-help">' + t('Turning a feature off stops new uses. What already started finishes.') + '</p>' + AI_FEATURE_SWITCHES.map(([key, label], index) => '<label class="iv-switch' + (index > 0 && settings.aiEnabled === false ? ' is-dim' : '') + '"><input type="checkbox" role="switch" data-ai-setting="' + key + '"' + (settings[key] !== false ? ' checked' : '') + '><span class="iv-switch-track" aria-hidden="true"></span><span class="iv-switch-text">' + t(label) + '</span></label>').join('') + '</div>'
      : (off.length ? '<p class="ai-credits-note">' + t('Turned off by the owner: {features}.', { features: esc(off.join(', ')) }) + '</p>' : '');
    const icon = '<span class="ai-credits-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 6.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9 1.9-5.1z"/><path d="M19 3v4M17 5h4" fill="none"/></svg></span>';
    return icon + '<div class="plan-section-heading"><h2>' + t('AI credits') + '</h2><p>' + t('Used for AI interviews, writing interview questions, meeting transcripts and resume analysis. Renews on {date}.', { date: esc(renews) }) + '</p></div>'
      + '<div class="ai-credits-figure"><strong>' + t('{used} of {limit}', { used: aiCreditsNumber(summary.used), limit: aiCreditsNumber(summary.limit) }) + '</strong><span>' + percent + '%</span></div>'
      + '<div class="ai-credits-bar' + (full ? ' is-full' : warn ? ' is-warn' : '') + '" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + percent + '" aria-label="' + t('AI credits used') + '"><span class="ai-credits-used" style="width:' + usedShown + '%"></span><span class="ai-credits-reserved" style="width:' + reservedPercent + '%"></span></div>'
      + reservedNote + note + extraLine + (owner ? '<div class="ai-credits-usage-link"><button class="btn btn-sm" type="button" data-ai-usage>' + t('View usage') + '</button><button class="ai-more-toggle" type="button" data-ai-more aria-expanded="' + aiMoreOpen + '">' + t('More options') + '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button></div><div class="ai-more-panel" data-ai-more-panel' + (aiMoreOpen ? '' : ' hidden') + '>' + payg + switches + '</div>' : payg + switches);
  }
  // AI credits usage history (owner only, My Plan): what used AI in the running period, newest first, and the same table as a CSV file.
  const AI_USAGE_KIND = { question: 'Interview question written with AI', interview: 'AI interview', meeting_transcript: 'Meeting transcription', meeting_minutes: 'Meeting minutes', resume_match: 'Resume analysis' };
  const AI_EXTRA_CHARGE_KIND = { threshold: 'Charged during the period', period_end: 'End of the period', final: 'Final charge' };
  const AI_EXTRA_CHARGE_STATUS = { paid: 'Paid', pending: 'Processing', failed: 'Failed', waived: 'Not charged' };
  const aiUsageWhen = value => window.PathwayI18n.formatDate(value, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  async function openAiUsage() {
    setModal('<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">' + t('Usage') + '</div><h2>' + t('AI credits usage') + '</h2><p class="field-help" id="ai-usage-period"></p></div><button class="modal-x" data-close aria-label="' + t('Close') + '">×</button></div><div id="ai-usage-modal"><p class="field-help">' + t('Loading…') + '</p></div><div class="modal-actions"><button class="btn" data-close type="button">' + t('Close') + '</button><button class="btn btn-primary" id="ai-usage-download" type="button" disabled>' + t('Download CSV') + '</button></div>');
    const body = modalRoot.querySelector('#ai-usage-modal'), download = modalRoot.querySelector('#ai-usage-download');
    let history;
    try { history = await window.PathwayBackend.getAiUsageHistory(workspace.id); }
    catch (_) { if (body.isConnected) body.innerHTML = '<p class="field-help">' + t('Could not load the usage. Try again.') + '</p>'; return; }
    if (!body.isConnected) return;
    const rows = Array.isArray(history && history.rows) ? history.rows : [];
    if (history && history.periodStart) modalRoot.querySelector('#ai-usage-period').textContent = t('Period: {from} to {to}', { from: teamDate(history.periodStart), to: teamDate(history.periodEnd) });
    if (!rows.length) { body.innerHTML = '<p class="field-help">' + t('No AI usage in this period yet.') + '</p>'; return; }
    // Pay as you go: a column with the part of each use that went past the plan credits (only when there is any), and the charges of the period below the table.
    const num = value => window.PathwayI18n.formatNumber(Number(value) || 0);
    const extra = history && history.extra && typeof history.extra === 'object' ? history.extra : null;
    const hasExtra = rows.some(row => Number(row.extraCredits) > 0);
    const charges = extra && Array.isArray(extra.charges) ? extra.charges : [];
    const waivedCredits = extra ? Number(extra.waivedCredits) || 0 : 0;
    let extraHtml = '';
    if (charges.length || hasExtra) {
      const rowsHtml = charges.filter(item => item.status !== 'waived').map(item => '<tr><td>' + esc(aiUsageWhen(item.at)) + '</td><td>' + esc(t(AI_EXTRA_CHARGE_KIND[item.kind] || item.kind)) + '</td><td>' + esc(num(item.credits)) + '</td><td>' + esc(aiMoney(item.cents)) + '</td><td>' + esc(t(AI_EXTRA_CHARGE_STATUS[item.status] || item.status)) + '</td></tr>').join('');
      extraHtml = '<h3 class="ai-usage-extra-title">' + t('Extra usage charges') + '</h3>'
        + (rowsHtml ? '<div class="rpt-table-wrap ai-usage-wrap"><table class="rpt-table ai-usage-table"><thead><tr><th scope="col">' + t('Date') + '</th><th scope="col">' + t('What') + '</th><th scope="col">' + t('Credits') + '</th><th scope="col">' + t('Amount') + '</th><th scope="col">' + t('Status') + '</th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div>' : '')
        + '<p class="field-help">' + t('Charged so far: {charged}. Not charged yet: {owed}.', { charged: aiMoney(extra ? extra.chargedCents : 0), owed: aiMoney(extra ? extra.toChargeCents : 0) }) + '</p>'
        + (waivedCredits > 0 ? '<p class="field-help">' + t('Not charged, under the minimum of {min}: {credits} credits.', { min: aiMoney(50), credits: esc(num(waivedCredits)) }) + '</p>' : '');
    }
    body.innerHTML = '<div class="rpt-table-wrap ai-usage-wrap"><table class="rpt-table ai-usage-table"><thead><tr><th scope="col">' + t('Date') + '</th><th scope="col">' + t('What') + '</th><th scope="col">' + t('Job') + '</th><th scope="col">' + t('Candidate') + '</th><th scope="col">' + t('Credits') + '</th>' + (hasExtra ? '<th scope="col">' + t('Extra credits') + '</th>' : '') + '</tr></thead><tbody>'
      + rows.map(row => '<tr><td>' + esc(aiUsageWhen(row.at)) + '</td><td>' + esc(t(AI_USAGE_KIND[row.kind] || row.kind)) + '</td><td>' + esc(row.jobTitle || '—') + '</td><td>' + esc(row.candidate || '—') + '</td><td>' + esc(num(row.credits)) + '</td>' + (hasExtra ? '<td>' + (Number(row.extraCredits) > 0 ? esc(num(row.extraCredits)) : '—') + '</td>' : '') + '</tr>').join('')
      + '</tbody></table></div><p class="field-help">' + t('Each line is rounded to whole credits.') + '</p>' + extraHtml;
    download.disabled = false;
    download.addEventListener('click', () => {
      const head = [t('Date'), t('What'), t('Job'), t('Candidate'), t('Credits')].concat(hasExtra ? [t('Extra credits')] : []);
      const csv = rowsToCsv([head].concat(rows.map(row => [row.at, t(AI_USAGE_KIND[row.kind] || row.kind), row.jobTitle || '', row.candidate || '', Number(row.credits) || 0].concat(hasExtra ? [Number(row.extraCredits) || 0] : []))));
      downloadTextFile('nellio-ai-credits-' + String(history.periodStart || '').slice(0, 10) + '.csv', csv);
    });
  }
  async function mountAiCredits(anchor, options) {
    const owner = Boolean(options && options.owner);
    if (!anchor || !window.PathwayBackend.getAiCreditSummary) return;
    let summary;
    try { summary = await window.PathwayBackend.getAiCreditSummary(workspace.id); } catch (_) { return; }
    if (!summary || !summary.hasCredits || !anchor.isConnected) return;
    aiExtraSeen = summary.extra || null;
    let card = root.querySelector('#ai-credits-card');
    if (!card) { card = document.createElement('section'); card.id = 'ai-credits-card'; card.className = 'plan-management-card ai-credits-card'; anchor.insertAdjacentElement('afterend', card); }
    const paint = () => {
      card.innerHTML = aiCreditsHtml(summary, owner);
      // A failed extra charge gets a card of its own, between the plan card and this one (owner only): the explanation and the Pay now button.
      let payCard = root.querySelector('#ai-extra-pay-card');
      if (owner && summary.extra && summary.extra.paused) {
        if (!payCard) { payCard = document.createElement('section'); payCard.id = 'ai-extra-pay-card'; payCard.className = 'plan-management-card ai-extra-pay-card'; anchor.insertAdjacentElement('afterend', payCard); }
        payCard.innerHTML = '<div class="plan-section-heading"><div class="eyebrow">' + t('Extra usage') + '</div><h2>' + t('Payment needed') + '</h2><p>' + t('An extra usage charge could not be paid, so extra usage is paused. Update your card if needed, then pay now.') + '</p></div><button class="btn btn-primary" type="button" data-extra-pay>' + t('Pay now') + '</button>';
      } else if (payCard) { payCard.remove(); payCard = null; }
      card.querySelector('[data-ai-usage]')?.addEventListener('click', openAiUsage);
      card.querySelector('[data-ai-more]')?.addEventListener('click', event => {
        aiMoreOpen = !aiMoreOpen;
        event.currentTarget.setAttribute('aria-expanded', String(aiMoreOpen));
        card.querySelector('[data-ai-more-panel]').hidden = !aiMoreOpen;
      });
      card.querySelectorAll('[data-ai-setting]').forEach(input => input.addEventListener('change', async () => {
        const patch = { [input.dataset.aiSetting]: input.checked };
        card.querySelectorAll('[data-ai-setting]').forEach(item => { item.disabled = true; });
        try {
          const saved = await window.PathwayBackend.setAiSettings(workspace.id, patch);
          summary = { ...summary, settings: { aiEnabled: saved.aiEnabled, questionsEnabled: saved.questionsEnabled, interviewsEnabled: saved.interviewsEnabled, meetingsEnabled: saved.meetingsEnabled, resumeMatchEnabled: saved.resumeMatchEnabled } };
          showToast(t('AI settings saved.'));
        } catch (error) { input.checked = !input.checked; showToast(t('Could not save the AI settings. Try again.'), 5000, 'error'); }
        paint();
      }));
      payCard?.querySelector('[data-extra-pay]')?.addEventListener('click', async event => {
        const button = event.currentTarget;
        button.disabled = true; button.textContent = t('Paying…');
        try {
          const result = await window.PathwayBackend.payExtraCharge();
          showToast(Number(result.failed) > 0 && !Number(result.paid) ? t('The payment did not go through. Check your card and try again.') : t('Payment received.'), 5000, Number(result.failed) > 0 && !Number(result.paid) ? 'error' : undefined);
        } catch (error) { showToast((error && error.message) || t('The payment could not be completed.'), 6000, 'error'); }
        try { summary = await window.PathwayBackend.getAiCreditSummary(workspace.id) || summary; aiExtraSeen = summary.extra || null; } catch (_) { /* the card keeps what it had */ }
        paint();
      });
      // Pay as you go (owner). The database checks every rule; the windows only keep Save off until the choice is valid (and, when changing, different).
      const enabledSwitch = card.querySelector('[data-extra-enabled]');
      if (enabledSwitch) {
        const saved = summary.extra || {};
        const savedOn = saved.enabled === true;
        const savedMode = saved.noCap ? 'none' : 'limit';
        const savedCap = saved.noCap || saved.capUsd == null ? '' : Number(saved.capUsd);
        const price = Number(saved.pricePerMillionCents) || 1000;
        const saveExtra = async (patch, doneText) => {
          card.dataset.extraBusy = '1';
          card.querySelectorAll('input, button').forEach(item => { item.disabled = true; });
          try {
            await window.PathwayBackend.setAiSettings(workspace.id, patch);
            showToast(doneText);
          } catch (error) { showToast((error && error.message) || t('Could not save the AI settings. Try again.'), 6000, 'error'); }
          try { summary = await window.PathwayBackend.getAiCreditSummary(workspace.id) || summary; aiExtraSeen = summary.extra || null; } catch (_) { /* the card keeps what it had */ }
          delete card.dataset.extraBusy;
          paint();
        };
        // the window to turn it on (editing = false) or to change the limit (editing = true)
        const openLimitWindow = editing => {
          setModal('<div class="modal-head"><div><h2>' + (editing ? t('Pay as you go limit') : t('Turn on pay as you go?')) + '</h2><p>' + t('When your plan credits run out, AI keeps working. Extra usage costs {price} per 1 million credits and is billed separately from your plan, each time it reaches about US$ 20 or at the end of the period.', { price: aiMoney(price) }) + '</p></div><button class="modal-x" data-close aria-label="' + t('Close') + '">×</button></div>'
            + '<div class="ai-extra-form"><div class="field-group"><label for="ai-extra-mode">' + t('Monthly spending limit') + '</label><select class="select-input" id="ai-extra-mode"><option value="limit"' + (savedMode === 'none' ? '' : ' selected') + '>' + t('Set a limit') + '</option><option value="none"' + (savedMode === 'none' ? ' selected' : '') + '>' + t('No limit') + '</option></select></div>'
            + '<div class="field-group" id="ai-extra-cap-group"' + (savedMode === 'none' ? ' hidden' : '') + '><label for="ai-extra-cap">' + t('Limit per month (US$)') + '</label><input class="text-input" id="ai-extra-cap" type="number" inputmode="decimal" min="1" max="100000" step="1" value="' + savedCap + '"><p class="field-help" id="ai-extra-cap-credits" aria-live="polite"></p></div>'
            + '<p class="field-help" id="ai-extra-none-note"' + (savedMode === 'none' ? '' : ' hidden') + '>' + t('No limit: extra usage is charged as it is used.') + '</p>'
            + '</div>'
            + '<div class="modal-actions ai-extra-actions"><button class="btn" type="button" data-close>' + t('Cancel') + '</button><button class="btn btn-primary" type="button" id="ai-extra-save" disabled>' + t('Save') + '</button></div>');
          const modeSelect = modalRoot.querySelector('#ai-extra-mode'), capInput = modalRoot.querySelector('#ai-extra-cap'), capGroup = modalRoot.querySelector('#ai-extra-cap-group'), noneNote = modalRoot.querySelector('#ai-extra-none-note'), hint = modalRoot.querySelector('#ai-extra-cap-credits'), saveButton = modalRoot.querySelector('#ai-extra-save');
          const capNumber = () => Number(capInput.value);
          const capCredits = () => Math.round(capNumber() * 100 * 1000000 / price);
          const valid = () => modeSelect.value === 'none' || (capNumber() >= 1 && capNumber() <= 100000);
          const changed = () => !editing || modeSelect.value !== savedMode || (modeSelect.value === 'limit' && capNumber() !== Number(savedCap));
          const refresh = () => {
            capGroup.hidden = modeSelect.value === 'none';
            noneNote.hidden = modeSelect.value !== 'none';
            hint.textContent = modeSelect.value === 'limit' && capNumber() > 0 ? t('= {credits} credits at {price} per 1 million credits', { credits: window.PathwayI18n.formatNumber(capCredits()), price: aiMoney(price) }) : '';
            saveButton.disabled = !(valid() && changed());
          };
          refresh();
          modeSelect.addEventListener('change', refresh);
          capInput.addEventListener('input', refresh);
          // closing the window without saving puts the switch back where it was
          modalCloseHook = () => { if (!editing && !card.dataset.extraBusy && enabledSwitch.isConnected) enabledSwitch.checked = false; };
          saveButton.addEventListener('click', () => {
            if (!valid()) { showToast(t('Choose a monthly spending limit, or choose no limit.'), 5000, 'error'); return; }
            const limitPatch = modeSelect.value === 'none' ? { overageNoCap: true, overageCapUsd: null } : { overageNoCap: false, overageCapUsd: capNumber() };
            card.dataset.extraBusy = '1';
            closeModal();
            delete card.dataset.extraBusy;
            saveExtra(editing ? limitPatch : { overageEnabled: true, ...limitPatch }, editing ? t('Spending limit saved.') : t('Pay as you go is on.'));
          });
        };
        // the window that explains what turning it off means
        const openOffWindow = () => {
          setModal('<div class="modal-head"><div><h2>' + t('Turn off pay as you go?') + '</h2><p>' + t('New extra usage stops right away. What was already used is still charged. When your plan credits run out, AI features pause until the period renews.') + '</p></div><button class="modal-x" data-close aria-label="' + t('Close') + '">×</button></div><div class="modal-actions"><button class="btn" type="button" data-close>' + t('Cancel') + '</button><button class="btn btn-primary" type="button" id="ai-extra-off">' + t('Turn off') + '</button></div>');
          modalCloseHook = () => { if (!card.dataset.extraBusy && enabledSwitch.isConnected) enabledSwitch.checked = true; };
          modalRoot.querySelector('#ai-extra-off').addEventListener('click', () => {
            card.dataset.extraBusy = '1';
            closeModal();
            delete card.dataset.extraBusy;
            saveExtra({ overageEnabled: false }, t('Pay as you go is off.'));
          });
        };
        enabledSwitch.addEventListener('change', () => {
          if (enabledSwitch.checked && !savedOn) openLimitWindow(false);
          else if (!enabledSwitch.checked && savedOn) openOffWindow();
        });
        card.querySelector('[data-extra-change]')?.addEventListener('click', () => openLimitWindow(true));
      }
    };
    paint();
  }

  function renderMyTeamMarkup(data) {
    const manager = Boolean(data.canManage);
    const describe = p => [p.can_flows && t('Jobs'), p.can_manage_companies && t('Companies'), p.can_applicants && t('Candidates'), p.can_manage_team && t('Workspace'), p.can_customize_stages && t('Customize stages'), p.can_view_reports && t('Reports'), p.can_diversity && t('Diversity'), p.can_workflows && t('Workflows')].filter(Boolean).join(' · ') || t('No access');
    const since = value => t('Member since {date}', { date: esc(teamDate(value)) });
    const members = manager ? (data.members || []).map(member => `<article class="team-person" data-member-id="${esc(member.user_id)}"><div class="team-person-heading"><div>${teamPersonLines(member.user_id, member.member_email)}<span>${since(member.created_at)}</span></div><button class="btn btn-danger btn-sm" data-remove-member="${esc(member.user_id)}">${t('Remove')}</button></div>${teamPermissionControls(member)}<span class="team-save-status" aria-live="polite"></span></article>`).join('') : data.readOnlyTeam ? data.readOnlyTeam.filter(person => !person.isOwner).map(person => `<article class="team-person${person.userId === user.id ? ' team-self' : ''}"><div class="team-person-heading"><div>${teamPersonLines(person.userId, person.email)}<span>${person.userId === user.id ? t('You') + ' · ' : ''}${since(person.memberSince)}</span></div></div><div class="team-permission-summary">${esc(describe(person))}</div></article>`).join('') : teamMember ? `<article class="team-person team-self"><div class="team-person-heading"><div>${teamPersonLines(user.id, teamMember.email || user.email)}<span>${t('You')} · ${data.premiumActive ? t('Team member') : t('Workspace access paused')}</span></div></div><div class="team-permission-summary">${esc(describe(teamMember))}</div></article>` : '';
    const pending = manager ? (data.invitations || []).map(invite => `<article class="team-invite-item" data-invitation-id="${esc(invite.id)}"><div class="team-person-heading"><div><strong>${esc(invite.invited_email)}</strong><span>${t('Expires {date}', { date: esc(teamDate(invite.expires_at)) })}</span></div><div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">${data.premiumActive ? `<button class="btn btn-sm" data-resend-invitation="${esc(invite.id)}">${t('Re-send e-mail')}</button>` : ''}<button class="btn btn-sm" data-revoke-invitation="${esc(invite.id)}">${t('Revoke')}</button></div></div>${teamPermissionControls(invite)}<span class="team-save-status" aria-live="polite"></span></article>`).join('') : '';
    const paused = !subscription?.active;
    // Everyone on the team can see who owns the workspace (managers get it with the team data, members from the team overview).
    const ownerEmail = data.owner?.email || teamDirectory.find(person => person.isOwner)?.email || data.readOnlyTeam?.find(person => person.isOwner)?.email || (isOwner ? user.email : '');
    return `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('my-team')}<main class="my-team-page"><div class="my-team-heading"><div><h1>${teamPageTitle()}</h1><p>${manager ? t('Manage access to {workspace}. Your plan includes up to {count} additional members at no extra seat charge.', { count: data.seatLimit || 3, workspace: esc(workspaceLabel(workspace)) }) : t('See who has access to {workspace}.', { workspace: esc(workspaceLabel(workspace)) })}</p>${isOwner ? `<button class="btn btn-sm team-rename" type="button" data-ws-rename="${esc(workspace.id)}">${t('Rename workspace')}</button>` : ''}</div>${manager ? `<div class="team-seat-count"><strong>${data.seatsUsed || 0}<span> / ${data.seatLimit || 3}</span></strong><small>${t('member seats in use')}</small></div>` : ''}</div>${paused ? `<section class="team-notice is-paused"><strong>${t('No team access')}</strong><p>${t('The workspace needs an active plan to restore member access to flows and candidates. Members can still leave, and the owner can remove members.')}</p>${isOwner ? `<button class="btn btn-primary" id="team-upgrade">${t('Choose a plan')}</button>` : ''}</section>` : ''}${!manager && !paused ? `<section class="team-notice"><strong>${t('View only')}</strong><p>${t('You can see who is on the team and what each person can access. Inviting, removing and changing permissions needs the Workspace permission: ask a team manager.')}</p></section>` : ''}${manager ? `<section class="team-card"><div class="team-card-heading"><div><h2>${t('Invite a teammate')}</h2><p>${t('Nellio e-mails a private invitation to this address. It works only for that e-mail, can be used once and expires in 7 days.')}</p></div></div>${paused ? `<div class="team-inline-notice">${t('An active plan is required to invite additional members.')}</div>` : data.seatsUsed >= (data.seatLimit || 3) ? `<div class="team-inline-notice">${t('All {count} member seats are in use. Remove a member or revoke an invitation to free a seat.', { count: data.seatLimit || 3 })}</div>` : `<form id="team-invite-form"><div class="field-group"><label for="team-invite-email">${t('Work email')}</label><input class="text-input" id="team-invite-email" type="email" autocomplete="email" maxlength="254" required placeholder="${t('teammate@company.com')}"></div><div class="team-permission-label">${t('Access for this teammate')} <small>${t('All are enabled by default, except Diversity and Workflows.')}</small></div><div class="perm-multi"><button type="button" class="perm-multi-btn" aria-haspopup="true" aria-expanded="false" aria-label="${t('Choose what this person can access')}"><span class="perm-multi-summary"></span>${CHEVRON}</button><div class="perm-multi-panel" role="group" aria-label="${t('Access')}" hidden><div class="perm-multi-busy" role="status" aria-live="polite" hidden>${t('Applying changes, please wait.')}</div><label><input type="checkbox" data-invite-permission="flows" checked><span>${t('Jobs')}</span></label><label><input type="checkbox" data-invite-permission="companies" checked><span>${t('Companies')}</span></label><label><input type="checkbox" data-invite-permission="applicants" checked><span>${t('Candidates')}</span></label><label><input type="checkbox" data-invite-permission="team" checked><span>${t('Workspace')}</span></label><label><input type="checkbox" data-invite-permission="stages" checked><span>${t('Customize stages')}</span></label><label><input type="checkbox" data-invite-permission="reports" checked><span>${t('Reports')}</span></label><label><input type="checkbox" data-invite-permission="diversity"><span>${t('Diversity')}</span></label><label><input type="checkbox" data-invite-permission="workflows"><span>${t('Workflows')}</span></label></div></div><p class="team-permission-hint">${t('Diversity shows combined percentages from candidates’ voluntary self-identification answers. It is off by default; give it to someone who does not move candidates between stages.')}</p><p class="team-permission-hint">${t('Workflows lets the person create rules that move candidates by themselves. It also needs the Candidates access.')}</p><button class="btn btn-primary" id="create-team-invite" type="submit">${t('Send invitation')}</button><p class="team-form-error" id="team-form-error" role="alert" hidden></p></form>`}</section>` : ''}<section class="team-card"><div class="team-card-heading"><div><h2>${t('People')}</h2><p>${manager ? t('The workspace owner cannot be removed. Members keep their own accounts when they leave.') : t('Your account stays yours if you leave this workspace.')}</p></div></div>${ownerEmail ? `<article class="team-person team-owner"><div class="team-person-heading"><div>${teamPersonLines(teamDirectory.find(person => person.isOwner)?.userId || (isOwner ? user.id : ''), ownerEmail)}<span>${t('Workspace owner · cannot be removed')}</span></div><span class="team-owner-badge">${t('Owner')}</span></div><div class="team-permission-summary">${t('Full workspace access · Billing owner')}</div></article>` : ''}${members || `<p class="team-empty-copy">${t('No other team members to show here.')}</p>`}</section>${manager && data.invitations?.length ? `<section class="team-card"><div class="team-card-heading"><div><h2>${t('Pending invitations')}</h2><p>${t('Invitation links expire after 7 days and can be revoked at any time.')}</p></div></div><div class="team-invitation-list">${pending}</div></section>` : ''}<div class="team-leave-wrap">${!data.isOwner ? `<button class="btn btn-danger" id="leave-team">${t('Leave this team')}</button>` : ''}</div></main></div></div>`;
  }

  function renderMyTeamLoadingMarkup() {
    return `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('my-team')}<main class="my-team-page" aria-busy="true"><div class="my-team-heading"><div><h1>${teamPageTitle()}</h1><p>${t('Loading team members and invitations…')}</p></div><div class="team-skeleton team-skeleton-seat" aria-hidden="true"></div></div><section class="team-card team-loading-card" aria-hidden="true"><div class="team-skeleton team-skeleton-title"></div><div class="team-skeleton team-skeleton-copy"></div><div class="team-skeleton team-skeleton-field"></div><div class="team-skeleton team-skeleton-button"></div></section><section class="team-card team-loading-card" aria-hidden="true"><div class="team-skeleton team-skeleton-title"></div><div class="team-skeleton team-skeleton-person"></div><div class="team-skeleton team-skeleton-person short"></div></section><p class="team-loading-status" role="status">${t('Loading your team…')}</p></main></div></div>`;
  }

  function renderMyTeamLoading() {
    root.innerHTML = renderMyTeamLoadingMarkup();
    bindSidebar(); bindPlanControl();
    root.querySelector('#brand-home')?.addEventListener('click', event => { event.preventDefault(); hasPermission('flows') ? renderDashboard() : renderAccessMessage('flows'); });
    
  }

  async function renderMyTeam() {
    currentId = null; selectedId = null;
    if (!isOwner && !teamMember) return renderDashboard();
    setRoute('my-team');
    const requestId = ++teamRenderRequestId;
    renderMyTeamLoading();
    try {
      let data = await window.PathwayBackend.listTeam();
      teamDirectory = [];
      try { teamDirectory = await window.PathwayBackend.listTeamOverview(workspace.id); }
      catch (error) { /* names are optional: fall back to e-mail addresses only */ }
      if (!data.canManage && !isOwner && teamMember && teamDirectory.length) data = { ...data, readOnlyTeam: teamDirectory };
      if (requestId !== teamRenderRequestId || !root.querySelector('[data-route="my-team"].active')) return;
      root.innerHTML = renderMyTeamMarkup(data);
      bindSidebar(); bindPlanControl();
      void mountAiCredits(root.querySelector('.my-team-heading'), { owner: false });
      void mountSessionCard(root.querySelector('.my-team-heading'));
      root.querySelector('#brand-home')?.addEventListener('click', event => { event.preventDefault(); hasPermission('flows') ? renderDashboard() : renderAccessMessage('flows'); });
      
      root.querySelector('#team-upgrade')?.addEventListener('click', showPlanChoice);
      root.querySelector('#team-invite-form')?.addEventListener('submit', event => { void createTeamInvite(event); });
      root.querySelectorAll('[data-remove-member]').forEach(button => button.addEventListener('click', () => confirmRemoveTeamMember(button.dataset.removeMember)));
      root.querySelectorAll('[data-revoke-invitation]').forEach(button => button.addEventListener('click', () => { void revokeTeamInvite(button.dataset.revokeInvitation); }));
      root.querySelectorAll('[data-resend-invitation]').forEach(button => button.addEventListener('click', () => { void resendTeamInvite(button); }));
      root.querySelectorAll('[data-member-id] [data-permission]').forEach(input => input.addEventListener('change', () => { void saveMemberPermissions(input.closest('[data-member-id]')); }));
      root.querySelectorAll('[data-invitation-id] [data-permission]').forEach(input => input.addEventListener('change', () => { void saveInvitationPermissions(input.closest('[data-invitation-id]')); }));
      root.querySelector('#leave-team')?.addEventListener('click', showLeaveTeamConfirmation);
    } catch (error) {
      if (requestId !== teamRenderRequestId || !root.querySelector('[data-route="my-team"].active')) return;
      root.innerHTML = `<div class="app-shell"><header class="topbar"><span class="brand"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></span><div class="top-actions">${workspaceSwitcherHtml()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('my-team')}<main class="my-team-page"><section class="team-notice is-paused"><h1>${t('Team data unavailable')}</h1><p>${esc(error.message || t('Please try again.'))}</p><button class="btn" id="retry-team">${t('Retry')}</button></section></main></div></div>`;
      bindSidebar(); root.querySelector('#retry-team')?.addEventListener('click', () => { void renderMyTeam(); }); 
    }
  }

  async function createTeamInvite(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('#create-team-invite');
    const errorBox = form.querySelector('#team-form-error');
    submit.disabled = true; submit.textContent = t('Sending invitation…'); errorBox.hidden = true;
    try {
      const permissions = Object.fromEntries([...form.querySelectorAll('[data-invite-permission]')].map(input => [input.dataset.invitePermission, input.checked]));
      const email = form.querySelector('#team-invite-email').value.trim();
      const result = await window.PathwayBackend.createTeamInvitation(email, permissions);
      showToast(result.emailSent === false
        ? t('The invitation was created, but the e-mail could not be sent. Use “Re-send e-mail” to try again.')
        : t('Invitation sent to {email}.', { email }), result.emailSent === false ? 7000 : 4000);
      void renderMyTeam();
    } catch (error) {
      // Already invited: point to the pending invitation (further down this page), where it can be e-mailed again or revoked.
      const pendingCard = root.querySelector('.team-invitation-list') ? [...root.querySelectorAll('[data-invitation-id]')].find(card => (card.querySelector('.team-person-heading strong')?.textContent || '').trim().toLowerCase() === form.querySelector('#team-invite-email').value.trim().toLowerCase()) : null;
      errorBox.textContent = pendingCard ? t('This email already has a pending invitation, shown below under Pending invitations. Use “Re-send e-mail” there, or revoke it to invite again.') : (error.message || t('The invitation could not be created.'));
      errorBox.hidden = false;
      if (pendingCard) { pendingCard.scrollIntoView({ behavior: 'smooth', block: 'center' }); pendingCard.classList.add('is-highlighted'); setTimeout(() => pendingCard.classList.remove('is-highlighted'), 2400); }
      submit.disabled = false; submit.textContent = t('Send invitation');
    }
  }

  async function saveMemberPermissions(card) {
    const inputs = [...card.querySelectorAll('[data-permission]')];
    const status = card.querySelector('.team-save-status');
    inputs.forEach(input => { input.disabled = true; });
    setPermissionBusy(card, true);
    if (status) status.textContent = t('Saving…');
    try {
      const permissions = Object.fromEntries(inputs.map(input => [input.dataset.permission, input.checked]));
      await window.PathwayBackend.updateTeamMemberPermissions(card.dataset.memberId, permissions);
      if (card.dataset.memberId === user.id) { await renderMyTeam(); return; }
      if (status) status.textContent = t('Permissions saved');
    } catch (error) { if (status) status.textContent = error.message || t('Could not save'); }
    finally { inputs.forEach(input => { input.disabled = false; }); setPermissionBusy(card, false); }
  }

  async function saveInvitationPermissions(card) {
    const inputs = [...card.querySelectorAll('[data-permission]')];
    const status = card.querySelector('.team-save-status');
    inputs.forEach(input => { input.disabled = true; });
    setPermissionBusy(card, true);
    if (status) status.textContent = t('Saving…');
    try {
      const permissions = Object.fromEntries(inputs.map(input => [input.dataset.permission, input.checked]));
      await window.PathwayBackend.updateTeamInvitationPermissions(card.dataset.invitationId, permissions);
      if (status) status.textContent = t('Invitation permissions saved');
    } catch (error) { if (status) status.textContent = error.message || t('Could not save'); }
    finally { inputs.forEach(input => { input.disabled = false; }); setPermissionBusy(card, false); }
  }

  async function revokeTeamInvite(id) {
    try { await window.PathwayBackend.revokeTeamInvitation(id); showToast(t('Invitation revoked.')); await renderMyTeam(); }
    catch (error) { showToast(error.message || t('Invitation could not be revoked.')); }
  }

  async function resendTeamInvite(button) {
    const id = button.dataset.resendInvitation;
    const card = button.closest('[data-invitation-id]');
    const email = card?.querySelector('.team-person-heading strong')?.textContent || '';
    button.disabled = true; button.textContent = t('Sending…');
    try {
      await window.PathwayBackend.resendTeamInvitation(id);
      showToast(t('Invitation sent to {email}.', { email }));
    } catch (error) {
      showToast(error.message || t('The invitation e-mail could not be sent. Try again in a few minutes.'));
    } finally {
      if (button.isConnected) { button.disabled = false; button.textContent = t('Re-send e-mail'); }
    }
  }

  function confirmRemoveTeamMember(id) {
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Remove team member')}</div><h2>${t('Revoke this person’s workspace access?')}</h2><p>${t('Their Nellio account and email remain intact. They can create their own workspace or join another team.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="modal-actions"><button class="btn" data-close>${t('Keep member')}</button><button class="btn btn-danger" id="confirm-remove-member">${t('Remove member')}</button></div>`);
    modalRoot.querySelector('#confirm-remove-member').addEventListener('click', async event => {
      event.currentTarget.disabled = true; event.currentTarget.textContent = t('Removing…');
      try { await window.PathwayBackend.removeTeamMember(id); closeModal(); if (id === user.id) { await openWorkspaceDashboard(); return; } showToast(t('Team access removed.')); await renderMyTeam(); }
      catch (error) { closeModal(); showToast(error.message || t('Member could not be removed.')); }
    });
  }

  function showLeaveTeamConfirmation(item = workspace) {
    const name = String(item?.name || '');
    const label = item && item.id ? workspaceLabel(item) : name;
    // English stays word for word ("immediately lose access to this workspace and its data" is checked by a test).
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Leave workspace')}</div><h2>${t('Leave {workspace}?', { workspace: esc(label) })}</h2><p>${t('Your account will remain active, but you will immediately lose access to this workspace and its data. You can create a personal workspace or accept another team’s invitation later.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="modal-actions"><button class="btn" data-close>${t('Stay on team')}</button><button class="btn btn-danger" id="confirm-leave-team">${t('Leave team')}</button></div>`);
    modalRoot.querySelector('#confirm-leave-team').addEventListener('click', async event => {
      event.currentTarget.disabled = true; event.currentTarget.textContent = t('Leaving…');
      try { await window.PathwayBackend.leaveTeam(item.id); closeModal(); await afterWorkspaceRemoved(item); }
      catch (error) { closeModal(); showToast(error.message || t('Could not leave the workspace.')); }
    });
  }

  // "Download my data": one flat CSV (section, record, field, value) that opens in any spreadsheet.
  function csvCell(value) {
    let text = value === null || value === undefined ? '' : String(value);
    // A cell that starts like a formula could run in a spreadsheet; a leading apostrophe keeps it plain text.
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }
  function rowsToCsv(rows) { return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'; }
  // Personal-data exports: the column titles and the notes follow the interface language; the section and field names stay
  // as they are (they name the data, like a database column) and so do the values.
  const exportHeader = () => [t('section'), t('record'), t('field'), t('value')];
  function myDataToCsv(data) {
    const rows = [exportHeader()];
    // The database returns keys sorted by length; this puts the fields in a natural reading order.
    const ORDER = ['exportedAt', 'note', 'userId', 'email', 'firstName', 'lastName', 'name', 'workspaceName', 'title', 'company', 'job', 'status', 'text', 'writtenAt', 'canManageFlows', 'canReviewCandidates', 'canManageTeam', 'canCustomizeStages', 'canViewReports', 'canDiversity', 'canWorkflows', 'memberSince', 'planStatus', 'planCurrentPeriodEnd', 'planCancelAtPeriodEnd', 'createdAt', 'updatedAt', 'emailConfirmedAt', 'lastSignInAt'];
    const rank = field => { const i = ORDER.indexOf(field); return i < 0 ? ORDER.length : i; };
    const add = (section, record, object) => Object.entries(object || {}).sort((x, y) => rank(x[0]) - rank(y[0])).forEach(([field, value]) => rows.push([section, record, field, value]));
    add('export', '', { exportedAt: data?.exportedAt, note: t('Your account, profile, workspace and plan details and the jobs you created. Candidate details belong to the employer and are not included. A leading apostrophe on a value (for example a phone number starting with +) is added so spreadsheets do not treat it as a formula.') });
    add('account', '', data?.account);
    add('profile', '', data?.profile);
    if (data?.ownedWorkspace) add('ownedWorkspace', '', data.ownedWorkspace);
    if (data?.membership) add('membership', '', data.membership);
    (data?.jobsCreated || []).forEach((job, index) => add('jobsCreated', String(index + 1), job));
    return rowsToCsv(rows);
  }
  // "Export data" for one candidate: everything Pathway holds about them for this job, as the same flat CSV.
  function candidateDataToCsv({ person, items, jobTitle, stage, exportedAt, interview = null, resumeMatches = {}, ruleMoves = [] }) {
    const rows = [exportHeader()];
    const add = (section, record, object) => Object.entries(object || {}).forEach(([field, value]) => { if (value !== null && value !== undefined && value !== '') rows.push([section, record, field, value]); });
    add('export', '', { exportedAt, note: t('The application data Nellio holds about this candidate for this job. The resume file is not inside this CSV: download it from the candidate panel. A leading apostrophe on a value (for example a phone number starting with +) is added so spreadsheets do not treat it as a formula.') });
    add('candidate', '', { name: person.candidate_name, email: person.candidate_email, job: jobTitle, currentStage: stage, applications: items.length });
    [...items].reverse().forEach((item, index) => {
      const record = String(index + 1);
      add('application', record, { submittedAt: item.submitted_at, stage: item.status, whyMovedToFailed: item.auto_fail_reason, resumeFile: item.resume_filename, privacyNoticeVersion: item.privacy_notice_version, privacyAcknowledgedAt: item.privacy_acknowledged_at });
      add('details', record, item.candidate_info);
      (item.responses || []).forEach(response => add('answer', record + '.' + (response.order ?? ''), { question: response.question, answer: Array.isArray(response.answer) ? response.answer.join('; ') : response.answer }));
      // The AI resume analysis of this application: the level (never a number), the summary and what was found for each criterion.
      const match = resumeMatches[item.id];
      if (match) {
        add('resumeAnalysis', record, { state: match.state, level: match.level, notAnalyzedBecause: match.skipReason, summary: match.result && match.result.summary, analyzedAt: match.evaluatedAt, note: t('AI analysis. It may contain errors and it is not a decision.') });
        const result = match.result || {};
        (result.requirements || []).forEach((line, position) => add('resumeAnalysisRequirement', record + '.' + (position + 1), { requirement: line.text, weightPercent: line.weight, verdict: line.verdict, evidence: line.evidence }));
        ((result.description && result.description.points) || []).forEach((line, position) => add('resumeAnalysisDescriptionPoint', record + '.' + (position + 1), { point: line.text, verdict: line.verdict, evidence: line.evidence }));
      }
    });
    // The moves a workflow rule made by itself, with the rule as it was at that moment.
    ruleMoves.forEach((move, index) => add('automaticMove', String(index + 1), { movedAt: move.at, from: reportStageLabel(move.from), to: wfStageText(move.to, move.rule.targetName), rule: wfRuleText(move.rule), result: WF_VALUES()[move.value] || '' }));
    // The AI interview (kept by Witcher, Pathway's interview provider): every interview of this candidate for this job (state and dates),
    // and for the latest finished one the impression, the evaluation and the transcript. The audio is never stored anywhere.
    if (interview && interview.rows.length) {
      add('aiInterviewNote', '', { note: t('AI interview data comes from Witcher, the interview service Nellio uses. Only the transcript is kept: the audio of the answers is never stored. The impression and the evaluation are written by an AI to help the hiring team; the AI does not decide who moves forward.') });
      [...interview.rows].reverse().forEach((row, index) => add('aiInterview', String(index + 1), { state: row.state, createdAt: row.createdAt, completedAt: row.completedAt, impression: row.impression }));
      const live = interview.live;
      if (aiInterviewPurged(interview.rows[0])) add('aiInterviewResult', '', { impression: interview.rows[0].impression, note: aiPurgedText(interview.rows[0].impression) });
      else if (live && live.status === 'completed') {
        add('aiInterviewResult', '', { impression: live.impression, evaluation: live.evaluation, answeredInJobLanguage: live.languageFlag ? t('no (an answer in another language than the one of the job sets the impression to negative)') : t('yes') });
        (live.messages || []).filter(message => message.kind !== 'closing').forEach(message => add('aiInterviewTranscript', String(message.seq), {
          speaker: message.role === 'ai' ? t('AI interviewer') : t('Candidate'),
          type: message.kind,
          text: message.role === 'candidate' && message.answer_status === 'skipped' ? t('(skipped)') : message.body,
          answerSeconds: message.role === 'candidate' ? message.audio_seconds : ''
        }));
      } else if (live && live.status) add('aiInterviewResult', '', { note: t('The latest interview has no result to export (status: {status}).', { status: live.status }) });
    }
    return rowsToCsv(rows);
  }
  function downloadTextFile(filename, text, type = 'text/csv;charset=utf-8') {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement('a');
    link.href = url; link.download = filename; link.hidden = true;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function settingsWorkspaceRowHtml(item, labels) {
    const label = labels.get(item.id) || item.name;
    const current = workspace && item.id === workspace.id;
    const actions = item.isOwner
      ? `<button class="btn btn-sm" type="button" data-ws-rename="${esc(item.id)}">${t('Rename')}</button><button class="btn btn-sm btn-danger" type="button" data-ws-delete="${esc(item.id)}">${t('Delete')}</button>`
      : `<button class="btn btn-sm btn-danger" type="button" data-ws-leave="${esc(item.id)}">${t('Leave')}</button>`;
    return `<li class="settings-workspace-row"><span class="ws-switch-mark" aria-hidden="true">${esc(workspaceMark(item.name))}</span><div class="settings-workspace-main"><strong>${esc(label)}</strong>${label !== item.name ? `<small>${t('Real name: {name}', { name: esc(item.name) })}</small>` : ''}<span class="settings-workspace-tags"><span class="ws-badge">${item.isOwner ? t('Owner') : t('Member')}</span><span class="ws-badge${item.premiumActive ? ' ws-badge-premium' : ''}">${esc(planName(item.plan))}</span>${current ? `<span class="ws-badge ws-badge-current">${t('Current')}</span>` : ''}${item.deletionAt ? `<span class="ws-badge ws-badge-deleting">${t('Deleted on {date}', { date: esc(window.PathwayI18n.formatDate(item.deletionAt, { year: 'numeric', month: 'short', day: 'numeric' })) })}</span>` : ''}</span></div><div class="settings-workspace-actions">${actions}</div></li>`;
  }
  // The owner's workspaces scheduled for deletion, with the date and "Restore" (like a deleted GitHub repository).
  function settingsDeletedWorkspacesHtml() {
    if (!deletedWorkspaces.length) return '';
    const rows = deletedWorkspaces.map(item => {
      const date = window.PathwayI18n.formatDate(item.deletionAt, { year: 'numeric', month: 'long', day: 'numeric' });
      return `<li class="settings-workspace-row"><span class="ws-switch-mark" aria-hidden="true">${esc(workspaceMark(item.name))}</span><div class="settings-workspace-main"><strong>${esc(item.name)}</strong><small>${t('Permanently deleted on {date}.', { date: esc(date) })}</small></div><div class="settings-workspace-actions"><button class="btn btn-sm" type="button" data-ws-restore="${esc(item.id)}">${t('Restore')}</button></div></li>`;
    }).join('');
    return `<section class="settings-card settings-deleted-workspaces-card" aria-labelledby="settings-deleted-heading"><div class="settings-card-heading"><div><h2 id="settings-deleted-heading">${t('Deleted workspaces')}</h2><p>${t('Each one is kept for 30 days and can be restored until its date. A restored workspace counts again in your limit of {max}.', { max: MAX_OWNED_WORKSPACES })}</p></div></div><ul class="settings-workspace-list">${rows}</ul></section>`;
  }
  async function restoreDeletedWorkspace(item, button) {
    if (button) { button.disabled = true; button.textContent = t('Restoring…'); }
    let notice;
    try {
      const result = await window.PathwayBackend.restoreWorkspace(item.id);
      // The toast shows plain text, so the name goes in as it is. A paid plan that ended during the 30 days, or a scheduled change to Business
      // that the deletion cancelled, is said in words (the restore never changes a plan by itself).
      const notes = [result.warning ? t(result.warning) : t('{workspace} was restored.', { workspace: item.name })];
      if (result.planEnded) notes.push(t('Its paid plan ended during the deletion period: your team cannot work there until you subscribe again in My Plan.'));
      if (result.planChangeCancelled) notes.push(t('Its scheduled change to the Business plan was cancelled with the deletion: the renewal stays on the current plan; schedule it again in My Plan if you still want it.'));
      notice = { text: notes.join(' '), ms: notes.length > 1 || result.warning ? 9000 : 3000 };
    } catch (error) {
      notice = { text: error.message || t('The workspace could not be changed. Try again.'), ms: 6000 };
    }
    try { setWorkspaceList(await window.PathwayBackend.listMyWorkspaces()); } catch (_) { /* the next page load reads it again */ }
    if (!workspace) {
      // With no open workspace the page reloads into the restored one: the message is shown after the reload, or it would be lost (a failed renewal included).
      try { sessionStorage.setItem('nellio-restore-notice', JSON.stringify(notice)); } catch (_) { /* storage blocked: the message is lost, the restore is not */ }
      window.location.reload();
      return;
    }
    showToast(notice.text, notice.ms);
    refreshHeaderSwitcher();
    renderSettings();
  }
  function renderSettings() {
    currentId = null; selectedId = null;
    setRoute('settings');
    const labels = workspaceLabels();
    const ownedNames = myWorkspaces.filter(item => item.isOwner).map(item => item.name);
    const memberOnly = myWorkspaces.filter(item => !item.isOwner);
    const atLimit = ownedNames.length >= MAX_OWNED_WORKSPACES;
    const deleteAccountNote = ownedNames.length
      ? tn('Your workspace is deleted with it, 30 days after the request. Until then you can restore both.', 'Your {count} workspaces are deleted with it, 30 days after the request. Until then you can restore everything.', ownedNames.length)
      : t('It is deleted 30 days after the request; until then you can restore it. Workspaces where you are only a member stay with their owners and teams.');
    const workspacesSummary = memberOnly.length
      ? t('{owned} of {max} owned · member of {count}. Switch between them from the header.', { owned: ownedNames.length, max: MAX_OWNED_WORKSPACES, count: memberOnly.length })
      : t('{owned} of {max} owned. Switch between them from the header.', { owned: ownedNames.length, max: MAX_OWNED_WORKSPACES });
    const I18N = window.PathwayI18n;
    const languageOptions = I18N.SUPPORTED.map(code => `<option value="${code}" lang="${code}">${I18N.NAMES[code]}</option>`).join('');
    const legalNote = t('Legal questions? Check our {terms} and {privacy}.', {
      terms: `<a href="legal.html#terms" target="_blank" rel="noopener">${t('Terms of Use')}</a>`,
      privacy: `<a href="legal.html#privacy" target="_blank" rel="noopener">${t('Privacy Policy')}</a>`
    });
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('settings')}<main class="settings-page"><div class="settings-heading"><div><h1>${t('Settings')}</h1><p>${t('Your details and every workspace you belong to.')}</p></div></div><section class="settings-card" aria-labelledby="settings-profile-heading"><div class="settings-card-heading"><div><h2 id="settings-profile-heading">${t('Name')}</h2></div><button class="btn" id="settings-profile-edit" type="button">${t('Edit')}</button></div><div id="settings-profile-body"></div></section><section class="settings-card settings-language-card" aria-labelledby="settings-language-heading"><div class="settings-card-heading"><div><h2 id="settings-language-heading">${t('Language')}</h2><p>${t('The language Nellio uses for you. Candidates see each job in the job’s own language.')}</p></div><select class="select-input settings-language-select" id="settings-language" aria-labelledby="settings-language-heading">${languageOptions}</select></div><p class="settings-profile-status" id="settings-language-status" role="status" aria-live="polite"></p></section><section class="settings-card settings-security-card" aria-labelledby="settings-account-heading"><div class="settings-card-heading"><div><h2 id="settings-account-heading">${t('Sign-in and security')}</h2><p>${t('How you sign in to Nellio.')}</p></div><button class="btn" id="settings-password" type="button" hidden></button></div><div class="settings-info-grid"><div class="settings-info-item"><span>${t('Email address')}</span><strong>${esc(user.email || '—')}</strong></div><div class="settings-info-item"><span>${t('Password')}</span><strong id="settings-has-password">${t('Checking…')}</strong></div><div class="settings-info-item"><span>Google</span><strong id="settings-has-google">${t('Checking…')}</strong></div>${window.PATHWAY_MICROSOFT_AUTH && window.PATHWAY_MICROSOFT_AUTH.clientId ? `<div class="settings-info-item"><span>Microsoft</span><strong id="settings-has-microsoft">${t('Checking…')}</strong></div>` : ''}</div><p class="settings-profile-status" id="settings-security-status" role="status" aria-live="polite"></p></section><section class="settings-card settings-workspaces-card" aria-labelledby="settings-workspaces-heading"><div class="settings-card-heading"><div><h2 id="settings-workspaces-heading">${t('Workspaces')}</h2><p>${workspacesSummary}</p></div><button class="btn" type="button" data-new-workspace ${atLimit ? `disabled title="${t('You can own up to {max} workspaces.', { max: MAX_OWNED_WORKSPACES })}"` : ''}>+ ${t('New workspace')}</button></div>${myWorkspaces.length ? `<ul class="settings-workspace-list">${myWorkspaces.map(item => settingsWorkspaceRowHtml(item, labels)).join('')}</ul>` : `<p class="settings-workspace-empty">${t('You are not in any workspace yet.')}</p>`}</section>${settingsDeletedWorkspacesHtml()}<section class="settings-card settings-session-card"><div class="settings-card-heading"><div><h2>${t('Sign out')}</h2><p>${t('End your current Nellio session on this device.')}</p></div><button class="btn" id="settings-signout" type="button">${t('Sign out')}</button></div></section><section class="settings-card settings-account-delete-card"><div class="settings-card-heading"><div><h2>${t('Delete account')}</h2><p>${esc(deleteAccountNote)}</p></div><button class="btn btn-danger" id="settings-delete-account" type="button">${t('Delete account')}</button></div></section><div class="settings-footer-row"><p class="settings-legal-note">${legalNote}</p><button type="button" class="settings-link-button" id="settings-download-data">${t('Download my data')}</button></div></main></div></div>`;
    bindSidebar(); bindPlanControl();
    root.querySelector('#brand-home')?.addEventListener('click', event => { event.preventDefault(); if (!workspace) renderNoWorkspace(); else hasPermission('flows') ? renderDashboard() : renderAccessMessage('flows'); });
    root.querySelector('#settings-signout')?.addEventListener('click', doSignOut);
    // Language: saved in the person's profile, then the page reloads so every screen is drawn in the new language.
    const languageSelect = root.querySelector('#settings-language');
    const languageStatus = root.querySelector('#settings-language-status');
    languageSelect.value = I18N.preference || I18N.language;
    languageSelect.addEventListener('change', async () => {
      const chosen = languageSelect.value;
      languageSelect.disabled = true;
      languageStatus.className = 'settings-profile-status'; languageStatus.textContent = t('Saving…');
      try {
        const saved = await window.PathwayBackend.updateMyLanguage(chosen);
        if (myProfile) myProfile = { ...myProfile, uiLanguage: saved };
        I18N.setPreference(saved);
        await window.PathwayBackend.syncAuthLanguage(I18N.language);
        await flushPendingWork();
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#settings`);
        window.location.reload();
      } catch (error) {
        languageSelect.value = I18N.preference || I18N.language;
        languageSelect.disabled = false;
        languageStatus.className = 'settings-profile-status is-error';
        languageStatus.textContent = error.message || t('Could not save your language. Please try again.');
      }
    });
    root.querySelector('#settings-download-data')?.addEventListener('click', async event => {
      const button = event.currentTarget;
      if (button.disabled) return;
      const label = button.textContent;
      button.disabled = true; button.textContent = t('Preparing…');
      try {
        const data = await window.PathwayBackend.exportMyData();
        downloadTextFile('nellio-my-data-' + new Date().toISOString().slice(0, 10) + '.csv', myDataToCsv(data));
        showToast(t('Your data was downloaded.'));
      } catch (error) {
        showToast(t('Could not prepare your data. Please try again.'));
      } finally { button.disabled = false; button.textContent = label; }
    });
    const profileBody = root.querySelector('#settings-profile-body'), profileEdit = root.querySelector('#settings-profile-edit');
    const showProfileView = (message = '') => {
      profileEdit.hidden = false;
      profileBody.innerHTML = '<p class="settings-profile-name">' + esc(personName(myProfile) || '—') + '</p>' + (message ? '<p class="settings-profile-status is-ok" role="status">' + esc(message) + '</p>' : '');
    };
    const showProfileForm = () => {
      profileEdit.hidden = true;
      profileBody.innerHTML = '<form id="settings-profile-form" class="settings-profile-form" novalidate><div class="field-row"><div class="field-group"><label for="settings-first-name">' + t('First name') + '</label><input class="text-input" id="settings-first-name" name="firstName" maxlength="60" autocomplete="given-name" required value="' + esc(myProfile?.firstName || '') + '"></div><div class="field-group"><label for="settings-last-name">' + t('Last name') + '</label><input class="text-input" id="settings-last-name" name="lastName" maxlength="60" autocomplete="family-name" required value="' + esc(myProfile?.lastName || '') + '"></div></div><div class="settings-profile-actions"><button class="btn btn-primary" type="submit" id="settings-profile-save">' + t('Save name') + '</button><button class="btn" type="button" id="settings-profile-cancel">' + t('Cancel') + '</button><span class="settings-profile-status" id="settings-profile-status" role="status" aria-live="polite"></span></div></form>';
      root.querySelector('#settings-first-name').focus();
      root.querySelector('#settings-profile-cancel').addEventListener('click', () => showProfileView());
      root.querySelector('#settings-profile-form').addEventListener('submit', async event => {
        event.preventDefault();
        const status = root.querySelector('#settings-profile-status'), button = root.querySelector('#settings-profile-save');
        const first = root.querySelector('#settings-first-name').value, last = root.querySelector('#settings-last-name').value;
        status.className = 'settings-profile-status'; status.textContent = '';
        if (!first.trim() || !last.trim()) { status.className = 'settings-profile-status is-error'; status.textContent = t('Enter your first and last name.'); return; }
        button.disabled = true;
        try {
          myProfile = await window.PathwayBackend.updateMyProfile(first, last);
          peopleLoadedAt = 0; flowResponsiblesCache.clear();
          const headerUser = root.querySelector('.topbar .auth-user'); if (headerUser) headerUser.textContent = personName(myProfile) || user.email;
          showProfileView(t('Name saved.'));
        } catch (error) {
          status.className = 'settings-profile-status is-error'; status.textContent = error.message || t('Could not save your name. Please try again.');
          button.disabled = false;
        }
      });
    };
    profileEdit.addEventListener('click', showProfileForm);
    showProfileView();
    // Sign-in and security: password set or not, Google (and Microsoft, where offered) connected or not; "Change password" or "Create a password".
    const loadSignInMethods = async (message = '') => {
      const passwordLabel = root.querySelector('#settings-has-password'), googleLabel = root.querySelector('#settings-has-google'), microsoftLabel = root.querySelector('#settings-has-microsoft');
      const passwordButton = root.querySelector('#settings-password'), securityStatus = root.querySelector('#settings-security-status');
      if (!passwordLabel) return;
      securityStatus.className = 'settings-profile-status' + (message ? ' is-ok' : ''); securityStatus.textContent = message;
      try {
        const methods = await window.PathwayBackend.getMySignInMethods();
        if (!passwordLabel.isConnected) return;
        passwordLabel.textContent = methods.hasPassword ? t('Set') : t('Not set');
        googleLabel.textContent = methods.hasGoogle ? t('Connected') : t('Not connected');
        if (microsoftLabel) microsoftLabel.textContent = methods.hasMicrosoft ? t('Connected') : t('Not connected');
        passwordButton.textContent = methods.hasPassword ? t('Change password') : t('Create a password');
        passwordButton.hidden = false;
        passwordButton.onclick = () => window.PathwayAuth.showPasswordDialog({ hasPassword: methods.hasPassword, email: user.email, onDone: done => { void loadSignInMethods(done); } });
      } catch (_) {
        if (!passwordLabel.isConnected) return;
        passwordLabel.textContent = '—'; googleLabel.textContent = '—'; if (microsoftLabel) microsoftLabel.textContent = '—';
        securityStatus.className = 'settings-profile-status is-error'; securityStatus.textContent = t('Could not load your sign-in methods. Reload the page to try again.');
      }
    };
    void loadSignInMethods();
    root.querySelector('#settings-delete-account')?.addEventListener('click', () => window.PathwayAuth.showAccountDeletionConfirmation({
      ownedWorkspaceNames: ownedNames, workspaceName: memberOnly.length === 1 && !ownedNames.length ? memberOnly[0].name : '', email: user.email
    }));
  }

  // After leaving or deleting a workspace: if it was the one open, start over on another (or the empty screen); otherwise just refresh the list.
  async function afterWorkspaceRemoved(item) {
    if (workspace && item.id === workspace.id) { await openWorkspaceDashboard(); return; }
    try { setWorkspaceList(await window.PathwayBackend.listMyWorkspaces()); } catch (_) { myWorkspaces = myWorkspaces.filter(row => row.id !== item.id); }
    refreshHeaderSwitcher();
    renderSettings();
  }

  function showDeleteWorkspaceConfirmation(item = workspace) {
    const name = String(item?.name || '');
    const label = item && item.id ? workspaceLabel(item) : name;
    const shown = label !== name ? t('{label} (real name: {name})', { label, name }) : name;
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Delete workspace')}</div><h2>${t('Delete {workspace}?', { workspace: esc(shown) })}</h2><p>${t('The workspace stops at once: nobody can work in it, its job pages stop taking applications, scheduled interviews are cancelled (candidates get an e-mail) and the members lose access. Its subscription will not renew.')}</p><p>${t('For 30 days you can restore it from Settings and everything comes back as it was. After that it is permanently deleted with its jobs, candidates, resumes and interviews, and any paid time left is not refunded.')}</p><p>${t('It stops counting in your limit of workspaces right away. Your own Nellio account stays.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="field-group settings-delete-confirmation"><label for="delete-workspace-name">${t('Type {name} to enable deletion.', { name: '<strong>' + esc(name) + '</strong>' })}</label><input class="text-input" id="delete-workspace-name" autocomplete="off" autocapitalize="off" spellcheck="false"></div><p class="settings-delete-error" id="delete-workspace-error" role="alert" hidden></p><div class="modal-actions"><button class="btn" data-close>${t('Keep workspace')}</button><button class="btn btn-danger" id="confirm-delete-workspace" type="button" disabled>${t('Delete workspace')}</button></div>`);
    const input = modalRoot.querySelector('#delete-workspace-name');
    const button = modalRoot.querySelector('#confirm-delete-workspace');
    const errorBox = modalRoot.querySelector('#delete-workspace-error');
    input.addEventListener('input', () => { button.disabled = input.value.trim() !== name; });
    button.addEventListener('click', async () => {
      if (input.value.trim() !== name || button.disabled) return;
      input.disabled = true; button.disabled = true; button.textContent = t('Deleting workspace…'); errorBox.hidden = true;
      try {
        const result = await window.PathwayBackend.scheduleWorkspaceDeletion(item.id);
        closeModal();
        showToast(t('{workspace} will be deleted on {date}. You can restore it in Settings until then.', { workspace: item.name, date: window.PathwayI18n.formatDate(result.deletion_at, { year: 'numeric', month: 'long', day: 'numeric' }) }), 6000);
        await afterWorkspaceRemoved(item);
      } catch (error) {
        errorBox.textContent = error.message || t('Workspace deletion could not be completed. Refresh the page or retry.');
        errorBox.hidden = false; input.disabled = false; button.disabled = input.value.trim() !== name; button.textContent = t('Delete workspace');
      }
    });
    input.focus();
  }

  function formatInvoiceAmount(invoice) {
    try {
      const formatter = new Intl.NumberFormat(window.PathwayI18n.language, { style: 'currency', currency: invoice.currency.toUpperCase() });
      const divisor = 10 ** formatter.resolvedOptions().maximumFractionDigits;
      return formatter.format(invoice.amountMinor / divisor);
    } catch (_) { return `${invoice.currency.toUpperCase()} ${(invoice.amountMinor / 100).toFixed(2)}`; }
  }

  function paymentHistoryRowsMarkup() {
    const labels = { draft: t('Draft'), open: t('Payment due'), paid: t('Paid'), uncollectible: t('Uncollectible'), void: t('Voided') };
    const reasons = { subscription_create: t('Subscription started'), subscription_cycle: t('Subscription renewal'), subscription_update: t('Subscription updated'), manual: t('Invoice') };
    return paymentHistoryInvoices.map(invoice => {
      const timestamp = invoice.paidAt || invoice.createdAt;
      const date = timestamp ? window.PathwayI18n.formatDate(timestamp * 1000, { year: 'numeric', month: 'short', day: 'numeric' }) : t('Date unavailable');
      const links = [
        invoice.hostedInvoiceUrl ? `<a href="${esc(invoice.hostedInvoiceUrl)}" target="_blank" rel="noopener noreferrer">${t('View invoice')}</a>` : '',
        invoice.invoicePdf ? `<a href="${esc(invoice.invoicePdf)}" target="_blank" rel="noopener noreferrer">PDF</a>` : ''
      ].filter(Boolean).join('');
      return `<article class="payment-history-item"><div class="payment-history-main"><strong>${esc(invoice.number || reasons[invoice.billingReason] || t('Invoice'))}</strong><span>${esc(date)}</span></div><div class="payment-history-total"><strong>${esc(formatInvoiceAmount(invoice))}</strong><span class="payment-status is-${esc(invoice.status)}">${esc(labels[invoice.status] || t('Invoice'))}</span></div><div class="payment-history-links">${links || `<span class="payment-history-no-link">${t('No invoice link available')}</span>`}</div></article>`;
    }).join('');
  }

  function renderMyPlan() {
    if (!isOwner) return hasPermission('flows') ? renderDashboard() : renderAccessMessage('flows');
    setRoute('my-plan');
    currentId = null; selectedId = null;
    paymentHistoryRequestId += 1;
    paymentHistoryOpen = false; paymentHistoryLoaded = false; paymentHistoryLoading = false;
    paymentHistoryInvoices = []; paymentHistoryNextAfter = null; paymentHistoryHasMore = false;
    const premium = Boolean(subscription?.active);
    const periodEnd = formatPlanDate(subscription?.currentPeriodEnd);
    const statusText = premium
      ? subscription.cancelAtPeriodEnd && periodEnd ? t('Scheduled to end on {date}', { date: periodEnd }) : periodEnd ? t('Renews on {date}', { date: periodEnd }) : t('Your {plan} subscription is active.', { plan: planName(currentPlan()) })
      : t('You are currently on the Free plan.');
    // The rows are found by data-plan-row (never by their text, which changes with the language).
    const management = premium
      ? `<section class="plan-management-card"><div class="plan-section-heading"><div><div class="eyebrow">${t('Subscription management')}</div><h2>${t('Billing details')}</h2><p>${t('Manage the payment method and history for this workspace.')}</p></div></div><div class="plan-action-list"><div class="plan-action-row" data-plan-row="history"><div class="plan-action-copy"><strong>${t('Payment history')}</strong><span>${t('View invoices and previous payments.')}</span></div><button class="btn plan-placeholder" disabled>${t('Loading history')}</button></div><div class="plan-action-row" data-plan-row="method"><div class="plan-action-copy"><strong>${t('Payment method')}</strong><span>${t('Change the card used for your subscription.')}</span></div><button class="btn plan-placeholder" disabled>${t('Coming soon')}</button></div><div class="plan-action-row plan-cancel-row"><div class="plan-action-copy"><strong>${t('Cancel subscription')}</strong><span>${subscription.cancelAtPeriodEnd && periodEnd ? t('Your {plan} plan will remain active until {date}.', { plan: planName(currentPlan()), date: esc(periodEnd) }) : periodEnd ? t('Schedule cancellation for the end of your paid period ({date}).', { date: esc(periodEnd) }) : t('Schedule cancellation for the end of your paid period.')}</span></div><button class="btn btn-danger" id="cancel-subscription" ${subscription.cancelAtPeriodEnd || planChange ? 'disabled' : ''} ${planChange ? `title="${t('Only one scheduled change at a time.')}"` : ''}>${subscription.cancelAtPeriodEnd ? t('Cancellation scheduled') : t('Cancel subscription')}</button></div></div><p class="plan-placeholder-note">${t('Invoices and receipts are retrieved securely from Stripe. Card details are managed there; Nellio never stores your card number. If you cancel, your plan and published jobs remain active through the date shown above.')}</p></section>`
      : `<section class="plan-free-note"><div class="plan-free-mark" aria-hidden="true">↗</div><div><strong>${t('Build and preview for free')}</strong><p>${t('Create and refine application flows at no cost. Upgrade when you are ready to publish a job.')}</p></div></section>`;
    const freeBenefits = !premium
      ? `<section class="premium-benefits-card"><div class="premium-benefits-heading"><span class="premium-benefits-mark" aria-hidden="true">✦</span><div><div class="eyebrow">${t('Plans')}</div><h2>${t('Everything you need to move from job post to decision')}</h2><p>${t('Publish a role and manage the full applicant journey in Nellio.')}</p></div></div><ul class="premium-benefits-list"><li><span aria-hidden="true">↗</span><div><strong>${t('Publish your job flow')}</strong><p>${t('Turn your application journey into a live job posting.')}</p></div></li><li><span aria-hidden="true">⤴</span><div><strong>${t('Share a public job link')}</strong><p>${t('Send one simple link to candidates wherever you recruit.')}</p></div></li><li><span aria-hidden="true">＋</span><div><strong>${t('Receive applications in Nellio')}</strong><p>${t('Collect candidate details and answers in your workspace.')}</p></div></li><li><span aria-hidden="true">▤</span><div><strong>${t('Review candidates and resumes')}</strong><p>${t('See application responses and preview or download resumes.')}</p></div></li><li><span aria-hidden="true">✓</span><div><strong>${t('Approve or reject candidates')}</strong><p>${t('Organize your pipeline and make hiring decisions as applications come in.')}</p></div></li></ul><button class="btn btn-primary" id="my-plan-benefits-upgrade">${t('Choose a plan')}</button></section>`
      : '';
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body">${renderSidebar('my-plan')}<main class="my-plan-page"><div class="my-plan-heading"><h1>${t('My Plan')}</h1><p>${t('View your plan and manage billing for {workspace}.', { workspace: esc(workspace.name) })}</p></div><section class="plan-overview-card ${premium ? 'is-premium' : 'is-free'}"><div class="plan-overview-copy"><h2>${premium ? esc(planName(currentPlan())) : t('Free')}</h2><p>${statusText}</p></div>${premium ? `<div class="plan-overview-price"><strong>${esc(planPrice(currentPlan()))}</strong><span>${t('per month')}</span></div>` : `<button class="btn btn-primary" id="my-plan-upgrade">${t('Choose a plan')}</button>`}</section>${freeBenefits}${management}</main></div></div>`;
    if (premium) {
      const historyRow = root.querySelector('[data-plan-row="history"]');
      const historyButton = historyRow?.querySelector('button');
      if (historyRow && historyButton) {
        historyButton.className = 'btn'; historyButton.disabled = false; historyButton.id = 'payment-history-toggle';
        historyButton.textContent = t('View history'); historyButton.setAttribute('aria-expanded', 'false');
        historyRow.insertAdjacentHTML('afterend', paymentHistoryPanelMarkup());
      }
      const note = root.querySelector('.plan-placeholder-note');
      if (note) note.textContent = t('Invoices and receipts are retrieved securely from Stripe. Card details are managed there; Nellio never stores your card number.');
    } else if (subscription?.hasBillingHistory) {
      root.querySelector('.my-plan-page')?.insertAdjacentHTML('beforeend', `<section class="plan-management-card payment-history-standalone"><div class="plan-section-heading"><div class="eyebrow">${t('Billing records')}</div><h2>${t('Payment history')}</h2><p>${t('Invoices for this workspace’s previous subscription.')}</p></div><button class="btn payment-history-free-toggle" id="payment-history-toggle-free" data-closed-label="${t('View history')}" aria-expanded="false">${t('View history')}</button>${paymentHistoryPanelMarkup()}</section>`);
    }
    bindSidebar();
    bindPlanControl();
    if (premium) void mountAiCredits(root.querySelector('.plan-overview-card'), { owner: true });
    root.querySelector('#brand-home')?.addEventListener('click', event => { event.preventDefault(); renderDashboard(); });
    
    root.querySelector('#my-plan-upgrade')?.addEventListener('click', showPlanChoice);
    root.querySelector('#my-plan-benefits-upgrade')?.addEventListener('click', showPlanChoice);
    root.querySelector('#cancel-subscription')?.addEventListener('click', showCancelSubscriptionConfirmation);
    root.querySelector('.my-plan-page')?.insertAdjacentHTML('beforeend', planCompareHtml());
    root.querySelectorAll('[data-choose-plan]').forEach(button => button.addEventListener('click', () => openSubscriptionPage(button.dataset.choosePlan)));
    root.querySelector('[data-downgrade]')?.addEventListener('click', showDowngradeModal);
    root.querySelectorAll('[data-change-plan]').forEach(button => button.addEventListener('click', () => showChangePlanConfirmation(button.dataset.changePlan)));
    bindPaymentHistory();
    const paymentMethodRow = root.querySelector('[data-plan-row="method"]');
    const paymentMethodButton = paymentMethodRow?.querySelector('button');
    if (premium && paymentMethodButton) {
      paymentMethodButton.disabled = false;
      paymentMethodButton.className = 'btn';
      paymentMethodButton.id = 'update-payment-method';
      paymentMethodButton.textContent = t('Update payment method');
      paymentMethodRow.querySelector('.plan-action-copy span').textContent = t('Update your card securely through Stripe. Nellio never stores your card details.');
      paymentMethodRow.querySelector('.plan-action-copy').insertAdjacentHTML('beforeend', `<small class="plan-card-summary" id="current-payment-method" aria-live="polite">${t('Loading current card…')}</small>`);
      paymentMethodButton.addEventListener('click', openPaymentMethodPortal);
      void loadCurrentCardSummary();
    }
    if (premium && subscription.cancelAtPeriodEnd) {
      root.querySelector('.plan-action-list')?.insertAdjacentHTML('beforeend', `<div class="plan-action-row plan-keep-row"><div class="plan-action-copy"><strong>${t('Keep {plan}', { plan: planName(currentPlan()) })}</strong><span>${t('Remove the scheduled cancellation and restore automatic renewal at {price} per month.', { price: planPrice(currentPlan()) })}</span></div><button class="btn" id="keep-premium">${t('Keep {plan}', { plan: planName(currentPlan()) })}</button></div>`);
      root.querySelector('#keep-premium')?.addEventListener('click', showKeepPremiumConfirmation);
    }
  }

  // Business to Agency on an active subscription (the server charges the prorated difference at once; a refused card changes nothing).
  function showChangePlanConfirmation(plan) {
    const target = C.PLANS[plan];
    if (!target) return;
    setModal(`<div class="modal-head"><div><h2>${t('Move to {plan}?', { plan: target.name })}</h2><p>${t('Your plan changes now. Stripe charges the difference for the rest of this billing period right away, and renewals are then {price} per month.', { price: target.price })}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="auth-error" id="change-plan-error" role="alert"></div><div class="modal-actions"><button class="btn" data-close>${t('Cancel')}</button><button class="btn btn-primary" id="confirm-change-plan">${t('Move to {plan}', { plan: target.name })}</button></div>`);
    const confirm = modalRoot.querySelector('#confirm-change-plan');
    confirm.addEventListener('click', async () => {
      confirm.disabled = true; confirm.textContent = t('Changing plan…');
      try {
        await window.PathwayBackend.changePlan(plan);
        subscription = await window.PathwayBackend.getSubscriptionState(workspace.id);
        setWorkspaceList(await window.PathwayBackend.listMyWorkspaces());
        closeModal();
        renderMyPlan();
        showToast(t('Plan changed to {plan}.', { plan: target.name }));
      } catch (error) {
        const box = modalRoot.querySelector('#change-plan-error');
        if (box) { box.textContent = error.message || t('The plan could not be changed.'); box.classList.add('show'); }
        confirm.disabled = false; confirm.textContent = t('Move to {plan}', { plan: target.name });
      }
    });
  }

  // ---- Scheduled downgrade Agency → Business and the "choose one company" screen (plano-planos.md, phase 4a) ----
  // `planChange` is the pending change of the workspace (owner only), read from workspace_plan_changes. The banner is painted again after every
  // screen because the screens replace the whole page (see the observer before PathwayAuth.start).
  let planChange = null;
  const overCompanyLimit = () => Boolean(isOwner && workspace && !planChange && subscription?.active && workspacePlan() === 'business' && companies.length > 1);
  const daysUntil = value => Math.max(0, Math.ceil((Date.parse(value) - Date.now()) / 86400000));

  function planChangeBannerHtml() {
    if (!isOwner || !workspace) return '';
    if (planChange) {
      const keep = companies.find(item => item.id === planChange.keepCompanyId);
      const date = esc(formatPlanDate(planChange.effectiveAt));
      const days = tn('{count} day left', '{count} days left', daysUntil(planChange.effectiveAt));
      const text = keep
        ? t('Your plan changes to Business on {date} ({days}). Only {company} will be kept: the other companies, with their jobs and candidates, will be deleted.', { date, days, company: '<strong>' + esc(keep.name) + '</strong>' })
        : t('Your plan changes to Business on {date} ({days}), but no company is chosen to keep. Cancel the change and schedule it again to choose one.', { date, days });
      return `<div class="plan-change-banner" role="status"><span class="plan-change-text">${text}</span><span class="plan-change-actions"><button class="btn btn-sm" type="button" data-plan-banner="plan">${t('My Plan')}</button><button class="btn btn-sm btn-danger" type="button" data-plan-banner="cancel">${t('Cancel change')}</button></span></div>`;
    }
    if (overCompanyLimit()) {
      return `<div class="plan-change-banner" role="status"><span class="plan-change-text">${t('Your Business plan includes one company, but this workspace has {count}. Choose the one to keep: the others will be deleted with their jobs and candidates.', { count: companies.length })}</span><span class="plan-change-actions"><button class="btn btn-sm btn-primary" type="button" data-plan-banner="choose">${t('Choose company')}</button></span></div>`;
    }
    return '';
  }

  function paintPlanChangeBanner() {
    root.querySelector('.plan-change-banner')?.remove();
    const html = planChangeBannerHtml();
    const bar = root.querySelector('.topbar');
    if (!html || !bar) return;
    bar.insertAdjacentHTML('afterend', html);
    root.querySelector('[data-plan-banner="plan"]')?.addEventListener('click', renderMyPlan);
    root.querySelector('[data-plan-banner="cancel"]')?.addEventListener('click', showCancelDowngradeConfirmation);
    root.querySelector('[data-plan-banner="choose"]')?.addEventListener('click', showChooseCompanyModal);
  }

  async function refreshPlanChange() {
    planChange = null;
    if (isOwner && workspace) { try { planChange = await window.PathwayBackend.getPlanChange(workspace.id); } catch (_) { planChange = null; } }
    paintPlanChangeBanner();
  }

  function showCancelDowngradeConfirmation() {
    if (!planChange) return;
    setModal(`<div class="modal-head"><div><h2>${t('Cancel the change to Business?')}</h2><p>${t('Your workspace stays on the Agency plan and nothing will be deleted.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="auth-error" id="cancel-downgrade-error" role="alert"></div><div class="modal-actions"><button class="btn" data-close>${t('Not now')}</button><button class="btn btn-primary" id="confirm-cancel-downgrade">${t('Cancel the change')}</button></div>`);
    const button = modalRoot.querySelector('#confirm-cancel-downgrade');
    button.addEventListener('click', async () => {
      button.disabled = true; button.textContent = t('Cancelling…');
      try {
        await window.PathwayBackend.cancelDowngrade();
        planChange = null;
        closeModal();
        paintPlanChangeBanner();
        if (root.querySelector('.my-plan-page')) renderMyPlan();
        showToast(t('The change was cancelled. Your workspace stays on Agency.'));
      } catch (error) {
        const box = modalRoot.querySelector('#cancel-downgrade-error');
        if (box) { box.textContent = error.message || t('The scheduled change could not be cancelled.'); box.classList.add('show'); }
        button.disabled = false; button.textContent = t('Cancel the change');
      }
    });
  }

  // What would go with each company: its jobs (known here) and their applications (counted by the server rules of the owner).
  const flowsOfCompany = id => flows.filter(flow => flow.companyId === id && flow.cloudId);
  const impactText = (jobs, applications) => `${tn('{count} job', '{count} jobs', jobs)} · ${tn('{count} candidate', '{count} candidates', applications)}`;
  async function fillCompanyImpact(scope) {
    for (const company of companies) {
      const target = scope.querySelector(`[data-impact="${company.id}"]`);
      if (!target) continue;
      const mine = flowsOfCompany(company.id);
      try { const counts = await window.PathwayBackend.countCompanyData(mine.map(flow => flow.cloudId)); target.textContent = impactText(mine.length, counts.applications); }
      catch (_) { target.textContent = tn('{count} job', '{count} jobs', mine.length); }
    }
  }
  const keepOptionsHtml = () => companies.map(company => `<label class="downgrade-option"><input type="radio" name="keep-company" value="${esc(company.id)}"><span><strong>${esc(company.name)}</strong><small data-impact="${esc(company.id)}">${t('Counting…')}</small></span></label>`).join('');

  // Agency → Business, scheduled for the end of the paid period. Nothing is deleted now.
  function showDowngradeModal() {
    if (!subscription?.active || workspacePlan() !== 'agency' || planChange) return;
    const date = formatPlanDate(subscription.currentPeriodEnd);
    const several = companies.length > 1;
    const choice = several
      ? `<p class="downgrade-lead"><strong>${t('Business includes one company. Choose the one to keep:')}</strong></p><div class="downgrade-options" id="downgrade-options">${keepOptionsHtml()}</div><button class="btn btn-sm" type="button" id="downgrade-export" disabled>${t('Download the candidates that will be deleted (CSV)')}</button>`
      : '';
    setModal(`<div class="modal-head"><div><h2>${t('Move to Business?')}</h2><p>${t('The change happens on {date}, the end of the period you already paid. Until then you keep everything in Agency.', { date: esc(date || t('the end of your current billing period')) })}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div>${choice}<div class="danger-confirm"><strong>${t('Before you confirm:')}</strong> ${several ? t('On that date, every company except the one you chose is permanently deleted, with its jobs, public links, candidates, resumes and AI interviews. This cannot be undone. Companies you create before then are deleted too.') : t('Business includes one company, which is the one you have. Nothing is deleted. Your plan price changes to {price} per month.', { price: C.PLANS.business.price })}</div>${several ? `<div class="field-group"><label for="downgrade-word">${t('Type {word} to confirm.', { word: '<strong>DELETE</strong>' })}</label><input class="text-input" id="downgrade-word" autocomplete="off" autocapitalize="off" spellcheck="false"></div>` : ''}<div class="auth-error" id="downgrade-error" role="alert"></div><div class="modal-actions"><button class="btn" data-close>${t('Keep Agency')}</button><button class="btn btn-danger" id="confirm-downgrade" type="button" ${several ? 'disabled' : ''}>${t('Schedule the change')}</button></div>`);
    const confirm = modalRoot.querySelector('#confirm-downgrade');
    const word = modalRoot.querySelector('#downgrade-word');
    const exportButton = modalRoot.querySelector('#downgrade-export');
    const chosen = () => modalRoot.querySelector('input[name="keep-company"]:checked')?.value || '';
    const refresh = () => {
      if (!several) return;
      confirm.disabled = !(chosen() && word.value.trim() === 'DELETE');
      exportButton.disabled = !chosen();
    };
    if (several) {
      void fillCompanyImpact(modalRoot);
      modalRoot.querySelectorAll('input[name="keep-company"]').forEach(input => input.addEventListener('change', refresh));
      word.addEventListener('input', refresh);
      exportButton.addEventListener('click', async () => {
        const ids = flows.filter(flow => flow.companyId && flow.companyId !== chosen() && flow.cloudId).map(flow => flow.cloudId);
        exportButton.disabled = true;
        try {
          const rows = await window.PathwayBackend.listApplicationsOfFlows(ids);
          const titleOf = id => flows.find(flow => flow.cloudId === id);
          const table = [[t('company'), t('job'), t('candidate'), t('email'), t('stage'), t('applied at')]];
          rows.forEach(row => { const flow = titleOf(row.flow_id); table.push([companies.find(item => item.id === flow?.companyId)?.name || '', flow?.jobTitle || '', row.candidate_name, row.candidate_email, row.status, row.submitted_at]); });
          downloadTextFile('candidates-to-be-deleted.csv', rowsToCsv(table));
        } catch (error) { showToast(error.message || t('The file could not be created.')); }
        exportButton.disabled = !chosen();
      });
    }
    confirm.addEventListener('click', async () => {
      confirm.disabled = true; confirm.textContent = t('Scheduling…');
      try {
        await window.PathwayBackend.scheduleDowngrade(several ? chosen() : (companies[0]?.id || ''));
        await refreshPlanChange();
        closeModal();
        if (root.querySelector('.my-plan-page')) renderMyPlan();
        showToast(t('Change scheduled for {date}.', { date: formatPlanDate(planChange?.effectiveAt) || date }));
      } catch (error) {
        const box = modalRoot.querySelector('#downgrade-error');
        if (box) { box.textContent = error.message || t('The change to Business could not be scheduled.'); box.classList.add('show'); }
        confirm.disabled = false; confirm.textContent = t('Schedule the change');
      }
    });
  }

  // A Business workspace that still has more than one company (for example after the scheduled date, or companies created in between).
  function showChooseCompanyModal() {
    if (!overCompanyLimit()) return;
    setModal(`<div class="modal-head"><div><h2>${t('Choose the company to keep')}</h2><p>${t('Your Business plan includes one company. The others are permanently deleted, with their jobs, public links, candidates, resumes and AI interviews. This cannot be undone.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="downgrade-options" id="downgrade-options">${keepOptionsHtml()}</div><div class="field-group"><label for="downgrade-word">${t('Type {word} to confirm.', { word: '<strong>DELETE</strong>' })}</label><input class="text-input" id="downgrade-word" autocomplete="off" autocapitalize="off" spellcheck="false"></div><div class="auth-error" id="downgrade-error" role="alert"></div><div class="modal-actions"><button class="btn" data-close>${t('Not now')}</button><button class="btn btn-danger" id="confirm-downgrade" type="button" disabled>${t('Delete the other companies')}</button></div>`);
    const confirm = modalRoot.querySelector('#confirm-downgrade');
    const word = modalRoot.querySelector('#downgrade-word');
    const chosen = () => modalRoot.querySelector('input[name="keep-company"]:checked')?.value || '';
    const refresh = () => { confirm.disabled = !(chosen() && word.value.trim() === 'DELETE'); };
    void fillCompanyImpact(modalRoot);
    modalRoot.querySelectorAll('input[name="keep-company"]').forEach(input => input.addEventListener('change', refresh));
    word.addEventListener('input', refresh);
    confirm.addEventListener('click', async () => {
      const keepId = chosen();
      confirm.disabled = true; confirm.textContent = t('Deleting…');
      try {
        // The server works in batches: call again until it says it finished.
        for (let round = 0; round < 60; round += 1) {
          const result = await window.PathwayBackend.resolveCompanyLimit(keepId);
          if (result && result.finished) break;
        }
        const context = await window.PathwayBackend.listCompanies(workspace.id);
        companies = context || [];
        flows = flows.filter(flow => !flow.companyId || flow.companyId === keepId);
        closeModal();
        paintPlanChangeBanner();
        if (root.querySelector('.my-plan-page')) renderMyPlan(); else renderDashboard();
        showToast(t('Done. Only the chosen company was kept.'));
      } catch (error) {
        const box = modalRoot.querySelector('#downgrade-error');
        if (box) { box.textContent = error.message || t('The companies could not be deleted.'); box.classList.add('show'); }
        confirm.disabled = false; confirm.textContent = t('Delete the other companies');
      }
    });
  }

  // The three plans on My Plan. A workspace without a subscription can choose one; changing between Business and Agency arrives with the Stripe phase.
  function planCompareHtml() {
    const current = workspacePlan();
    const active = Boolean(subscription && subscription.active);
    const action = id => {
      const label = t('Choose {plan}', { plan: C.PLANS[id].name });
      if (current === id) return `<button class="btn plan-card-action" type="button" disabled>${t('Current plan')}</button>`;
      if (!active) return `<button class="btn btn-primary plan-card-action" type="button" data-choose-plan="${id}">${label}</button>`;
      if (current === 'business' && id === 'agency' && !subscription.cancelAtPeriodEnd) return `<button class="btn btn-primary plan-card-action" type="button" data-change-plan="${id}">${label}</button>`;
      if (current === 'agency' && id === 'business' && !subscription.cancelAtPeriodEnd && !planChange) return `<button class="btn plan-card-action" type="button" data-downgrade="1">${label}</button>`;
      return `<button class="btn plan-card-action" type="button" disabled title="${t('Only one scheduled change at a time.')}">${label}</button>`;
    };
    return `<section class="my-plan-compare" aria-labelledby="compare-plans-title"><div class="eyebrow">${t('Plans')}</div><h2 id="compare-plans-title">${t('Compare plans')}</h2><p class="muted">${t('Business is for one company hiring for itself. Agency is for agencies and recruiters hiring for several companies.')}</p>${C.planCardsHtml({ t, tn, esc }, { business: action('business'), agency: action('agency') }, current)}</section>`;
  }

  function bindPaymentHistory() {
    const toggle = root.querySelector('#payment-history-toggle, #payment-history-toggle-free');
    const panel = root.querySelector('#payment-history-panel');
    toggle?.addEventListener('click', () => {
      paymentHistoryOpen = !paymentHistoryOpen;
      panel.hidden = !paymentHistoryOpen;
      toggle.setAttribute('aria-expanded', String(paymentHistoryOpen));
      toggle.textContent = paymentHistoryOpen ? t('Hide history') : (toggle.dataset.closedLabel || t('View history'));
      if (paymentHistoryOpen && !paymentHistoryLoaded) void loadPaymentHistory(false);
    });
    root.querySelector('#load-more-payment-history')?.addEventListener('click', () => void loadPaymentHistory(true));
  }

  async function loadPaymentHistory(append) {
    if (paymentHistoryLoading) return;
    const requestId = paymentHistoryRequestId;
    paymentHistoryLoading = true;
    const message = root.querySelector('#payment-history-message');
    const list = root.querySelector('#payment-history-list');
    const moreWrap = root.querySelector('#payment-history-more-wrap');
    const moreButton = root.querySelector('#load-more-payment-history');
    if (!message || !list) { paymentHistoryLoading = false; return; }
    if (!append) {
      paymentHistoryInvoices = []; paymentHistoryNextAfter = null; paymentHistoryHasMore = false;
      list.innerHTML = ''; message.hidden = false; message.textContent = t('Loading invoices…');
    }
    if (moreButton) { moreButton.disabled = true; moreButton.textContent = t('Loading…'); }
    try {
      const page = await window.PathwayBackend.listPaymentHistory(append ? paymentHistoryNextAfter : null);
      if (requestId !== paymentHistoryRequestId) return;
      paymentHistoryInvoices = append ? [...paymentHistoryInvoices, ...page.invoices] : page.invoices;
      paymentHistoryLoaded = true; paymentHistoryHasMore = page.hasMore; paymentHistoryNextAfter = page.nextAfter;
      list.innerHTML = paymentHistoryRowsMarkup();
      message.hidden = paymentHistoryInvoices.length > 0;
      message.textContent = paymentHistoryHasMore
        ? t('No invoices on this page belong to Nellio. Load older invoices to continue.')
        : t('No invoices have been created for this subscription yet.');
      if (moreWrap) moreWrap.hidden = !paymentHistoryHasMore;
      if (moreButton) { moreButton.disabled = false; moreButton.textContent = t('Load older invoices'); }
    } catch (error) {
      if (requestId !== paymentHistoryRequestId) return;
      message.hidden = false;
      message.textContent = t(error.message || 'Payment history could not be loaded. Please try again.'); // known server messages are translated
      if (moreButton) { moreButton.disabled = false; moreButton.textContent = t('Retry'); }
      if (moreWrap) moreWrap.hidden = false;
    } finally {
      if (requestId === paymentHistoryRequestId) paymentHistoryLoading = false;
    }
  }

  async function loadCurrentCardSummary() {
    const summary = root.querySelector('#current-payment-method');
    if (!summary) return;
    const requestId = ++currentCardSummaryRequest;
    try {
      const card = await window.PathwayBackend.getCurrentPaymentMethodSummary();
      if (!summary.isConnected || requestId !== currentCardSummaryRequest) return;
      summary.textContent = card
        ? t('{brand} ending in {last4} · Expires {month}/{year}', { brand: card.brand, last4: card.last4, month: String(card.expMonth).padStart(2, '0'), year: card.expYear })
        : t('Stripe does not report a default card for this subscription.');
      summary.classList.toggle('is-unavailable', !card);
    } catch (_) {
      if (summary.isConnected && requestId === currentCardSummaryRequest) {
        summary.textContent = t('Card details could not be loaded. You can still update your payment method.');
        summary.classList.add('is-unavailable');
      }
    }
  }

  async function openPaymentMethodPortal(event) {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = t('Opening Stripe…');
    try {
      const portalUrl = await window.PathwayBackend.createPaymentMethodUpdateSession();
      window.location.assign(portalUrl);
    } catch (error) {
      button.disabled = false;
      button.textContent = t('Update payment method');
      showToast(error.message || t('Could not open Stripe. Please try again.'));
    }
  }

  function showCancelSubscriptionConfirmation() {
    if (!subscription?.active || subscription.cancelAtPeriodEnd) return;
    const periodEnd = formatPlanDate(subscription.currentPeriodEnd);
    setModal(`<div class="modal-head"><div><h2>${t('Schedule subscription cancellation?')}</h2><p>${t('Your {plan} plan will remain active through the end of the paid period.', { plan: planName(currentPlan()) })}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="danger-confirm"><strong>${t('What happens next:')}</strong> ${t('Nellio will turn off renewal with Stripe. You will keep your plan and published job links until {date}. After that date, the subscription ends and published jobs are automatically unpublished.', { date: esc(periodEnd || t('the end of your current billing period')) })}</div><div class="modal-actions"><button class="btn" data-close>${t('Keep {plan}', { plan: planName(currentPlan()) })}</button><button class="btn btn-danger" id="confirm-subscription-cancel">${t('Schedule cancellation')}</button></div>`);
    const confirmButton = modalRoot.querySelector('#confirm-subscription-cancel');
    confirmButton.addEventListener('click', async () => {
      confirmButton.disabled = true;
      confirmButton.textContent = t('Scheduling…');
      try {
        const result = await window.PathwayBackend.cancelSubscriptionAtPeriodEnd();
        subscription = {
          ...subscription,
          status: result.status || 'active',
          currentPeriodEnd: result.current_period_end || subscription.currentPeriodEnd,
          cancelAtPeriodEnd: true,
          active: true
        };
        closeModal();
        renderMyPlan();
        showToast(t('Cancellation scheduled. Your {plan} plan remains active until {date}.', { plan: planName(currentPlan()), date: formatPlanDate(subscription.currentPeriodEnd) }));
      } catch (error) {
        confirmButton.disabled = false;
        confirmButton.textContent = t('Schedule cancellation');
        const message = modalRoot.querySelector('.cancellation-error');
        if (message) message.textContent = error.message || t('Could not schedule cancellation. Try again.');
        else confirmButton.closest('.modal').insertAdjacentHTML('beforeend', `<div class="auth-error show cancellation-error" role="alert">${esc(error.message || t('Could not schedule cancellation. Try again.'))}</div>`);
      }
    });
  }

  function showKeepPremiumConfirmation() {
    if (!subscription?.active || !subscription.cancelAtPeriodEnd) return;
    const periodEnd = formatPlanDate(subscription.currentPeriodEnd);
    setModal(`<div class="modal-head"><div><h2>${t('Keep your {plan} plan?', { plan: planName(currentPlan()) })}</h2><p>${periodEnd ? t('Your cancellation is scheduled for {date}.', { date: esc(periodEnd) }) : t('Your cancellation is scheduled for the end of your paid period.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="renewal-confirm"><strong>${t('Automatic renewal will resume:')}</strong> ${t('The cancellation will be removed, your plan will continue, and your subscription will renew at {price} per month. There is no immediate charge.', { price: planPrice(currentPlan()) })}</div><div class="modal-actions"><button class="btn" data-close>${t('Not now')}</button><button class="btn btn-primary" id="confirm-keep-premium">${t('Keep {plan}', { plan: planName(currentPlan()) })}</button></div>`);
    const confirmButton = modalRoot.querySelector('#confirm-keep-premium');
    confirmButton.addEventListener('click', async () => {
      confirmButton.disabled = true;
      confirmButton.textContent = t('Updating…');
      try {
        const result = await window.PathwayBackend.keepPremiumSubscription();
        subscription = {
          ...subscription,
          status: result.status || 'active',
          currentPeriodEnd: result.current_period_end || subscription.currentPeriodEnd,
          cancelAtPeriodEnd: false,
          active: true
        };
        closeModal();
        renderMyPlan();
        showToast(t('Cancellation removed. Your {plan} plan will renew at {price} per month.', { plan: planName(currentPlan()), price: planPrice(currentPlan()) }));
      } catch (error) {
        confirmButton.disabled = false;
        confirmButton.textContent = t('Keep {plan}', { plan: planName(currentPlan()) });
        const message = modalRoot.querySelector('.renewal-error');
        if (message) message.textContent = error.message || t('Could not restore automatic renewal. Try again.');
        else confirmButton.closest('.modal').insertAdjacentHTML('beforeend', `<div class="auth-error show renewal-error" role="alert">${esc(error.message || t('Could not restore automatic renewal. Try again.'))}</div>`);
      }
    });
  }

  // Saves the board setup for the whole workspace. Returns an error message (and puts the previous setup back) when the server refuses.
  async function persistBoardSettings(previous) {
    const enabled = {};
    allApplicantStages().forEach(stage => { if (!stage.locked) enabled[stage.key] = applicantStageEnabled(stage) || applicantHasStage(stage.key); });
    try {
      const saved = await window.PathwayBackend.saveBoardSettings(workspace.id, orderedApplicantStages().filter(stage => !stage.locked && !stage.pinnedLast).map(stage => stage.key), enabled);
      boardConfig = { ...boardConfig, order: saved.order, enabled: saved.enabled };
      return null;
    } catch (error) {
      boardConfig = previous;
      return error.message || 'The change could not be saved. Try again.';
    }
  }
  async function reloadBoardConfig() {
    try { boardConfig = await window.PathwayBackend.getBoardConfig(workspace.id); } catch (_) { /* keep the board that is already on screen */ }
  }

  // Columns that do something when a candidate is moved to them; the Customize window marks them with a bolt (texts shown as a tooltip).
  const stageAutomationText = key => ({
    ai_interview: t('The candidate receives an AI interview invitation by e-mail.'),
    interview: t('An interview is created for the candidate, waiting to be scheduled.'),
    team_fit: t('The candidate receives the culture fit test by e-mail.'),
    behavioral: t('The candidate receives the behavioral profile test by e-mail.')
  })[key] || '';
  const AUTOMATION_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/></svg>';

  function openCustomizeStages(message = '', creating = false) {
    const customCount = boardConfig.customStages.length;
    const rows = orderedApplicantStages().map(stage => {
      const occupied = applicantHasStage(stage.key);
      const locked = stage.locked || occupied;
      const reason = stage.locked ? t('This column is always on.') : (occupied ? t('This column contains applicants. Move them to another stage before disabling it.') : '');
      const movable = !stage.locked && !stage.pinnedLast;
      const automation = stageAutomationText(stage.key);
      const handle = movable ? `<button class="stage-drag" type="button" data-drag-handle aria-label="${t('Reorder {stage}. Use the up and down arrow keys.', { stage: esc(stage.label) })}" title="${t('Drag to reorder')}">${'⠿'}</button>` : '<span class="stage-drag is-fixed" aria-hidden="true"></span>';
      const tools = stage.custom ? `<span class="stage-tools"><button class="stage-tool" type="button" data-rename-stage="${esc(stage.customId)}" aria-label="${t('Rename {stage}', { stage: esc(stage.label) })}" title="${t('Rename')}">✎</button><button class="stage-tool" type="button" data-delete-stage="${esc(stage.customId)}" aria-label="${t('Delete {stage}', { stage: esc(stage.label) })}" title="${occupied ? t('Move its applicants before deleting this column.') : t('Delete column')}" ${occupied ? 'disabled' : ''}>${'🗑'}</button></span>` : '';
      return `<label class="stage-option${locked ? ' is-locked' : ''}${movable ? ' is-movable' : ''}" data-stage-row="${esc(stage.key)}" ${movable ? 'draggable="true"' : ''} ${reason ? `title="${reason}"` : ''}><span class="stage-option-name">${handle}<span class="stage-dot ${stage.color}"></span><span class="stage-name">${esc(stage.label)}</span>${automation ? `<span class="stage-auto" role="img" aria-label="${esc(automation)}" title="${esc(automation)}">${AUTOMATION_ICON}</span>` : ''}</span>${tools}<input type="checkbox" data-stage-key="${esc(stage.key)}" ${applicantStageEnabled(stage) || occupied ? 'checked' : ''} ${locked ? 'disabled' : ''}></label>`;
    }).join('');
    const currentOrder = orderedApplicantStages().filter(stage => !stage.locked && !stage.pinnedLast).map(stage => stage.key);
    const isDefaultOrder = currentOrder.every((key, index) => key === movableApplicantStageKeys()[index]);
    const atLimit = customCount >= MAX_CUSTOM_STAGES;
    const customHint = t('{count} of {max} custom columns', { count: customCount, max: MAX_CUSTOM_STAGES });
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Applicant board')}</div><h2>${t('Customize stages')}</h2><p>${t('Choose which columns appear and drag the handles to reorder them.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="stage-options">${rows}</div><p class="stage-legend"><span class="stage-auto" aria-hidden="true">${AUTOMATION_ICON}</span> ${t('Columns with this icon start an action when a candidate is moved to them.')}</p>${atLimit ? '' : creating ? `<form class="stage-create" id="stage-create-form" autocomplete="off"><input class="text-input" id="stage-create-name" maxlength="30" placeholder="${t('New column name')}" aria-label="${t('New column name')}"><button class="btn btn-sm btn-primary" type="submit">${t('Create')}</button><button class="btn btn-sm" type="button" id="stage-create-close">${t('Close')}</button></form>` : `<div class="stage-create-row"><button class="stage-new-link" type="button" id="stage-new-open">+ ${t('New Column')}</button><span class="stage-create-hint">${customHint}</span></div>`}${atLimit || creating ? `<div class="stage-create-hint">${customHint}${atLimit ? ' · ' + t('limit reached') : ''}</div>` : ''}<div class="stage-error" id="stage-error" role="alert">${esc(message)}</div><div class="modal-actions stage-modal-actions"><button class="stage-reset" type="button" id="reset-stage-order" ${isDefaultOrder ? 'disabled' : ''}>${t('Reset to default order')}</button><button class="btn btn-primary" data-close>${t('Done')}</button></div>`);
    const showError = text => { const box = modalRoot.querySelector('#stage-error'); if (box) box.textContent = text || ''; };
    const applyChange = async change => {
      const previous = boardConfig;
      boardConfig = change(previous);
      renderApplicantBoard();
      const failure = await persistBoardSettings(previous);
      if (failure) renderApplicantBoard();
      openCustomizeStages(failure || '');
    };
    modalRoot.querySelectorAll('.stage-option input').forEach(toggle => toggle.addEventListener('change', event => {
      const stageKey = event.target.dataset.stageKey;
      if (!event.target.checked && applicantHasStage(stageKey)) { event.target.checked = true; return; }
      const checked = event.target.checked;
      void applyChange(previous => ({ ...previous, enabled: { ...previous.enabled, [stageKey]: checked } }));
    }));
    const moveStage = (key, targetKey, after) => {
      if (key === targetKey) return;
      const next = orderedApplicantStages().filter(stage => !stage.locked && !stage.pinnedLast).map(stage => stage.key).filter(item => item !== key);
      next.splice(next.indexOf(targetKey) + (after ? 1 : 0), 0, key);
      void applyChange(previous => ({ ...previous, order: next }));
    };
    let dragKey = '';
    const clearDropMarks = () => modalRoot.querySelectorAll('.drop-before, .drop-after').forEach(item => item.classList.remove('drop-before', 'drop-after'));
    modalRoot.querySelectorAll('.stage-option.is-movable').forEach(row => {
      const key = row.dataset.stageRow;
      row.addEventListener('dragstart', event => { dragKey = key; row.classList.add('is-dragging'); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', key); });
      row.addEventListener('dragend', () => { dragKey = ''; row.classList.remove('is-dragging'); clearDropMarks(); });
      row.addEventListener('dragover', event => {
        if (!dragKey || dragKey === key) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const rect = row.getBoundingClientRect();
        const after = event.clientY > rect.top + rect.height / 2;
        clearDropMarks();
        row.classList.add(after ? 'drop-after' : 'drop-before');
      });
      row.addEventListener('dragleave', event => { if (!row.contains(event.relatedTarget)) row.classList.remove('drop-before', 'drop-after'); });
      row.addEventListener('drop', event => {
        if (!dragKey || dragKey === key) return;
        event.preventDefault();
        const rect = row.getBoundingClientRect();
        clearDropMarks();
        moveStage(dragKey, key, event.clientY > rect.top + rect.height / 2);
      });
      row.querySelector('[data-drag-handle]')?.addEventListener('keydown', event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        const order = orderedApplicantStages().filter(stage => !stage.locked && !stage.pinnedLast).map(stage => stage.key);
        const target = order[order.indexOf(key) + (event.key === 'ArrowUp' ? -1 : 1)];
        if (!target) return;
        moveStage(key, target, event.key === 'ArrowDown');
      });
    });
    modalRoot.querySelector('#reset-stage-order')?.addEventListener('click', () => {
      void applyChange(previous => ({ ...previous, order: movableApplicantStageKeys() }));
    });
    modalRoot.querySelector('#stage-new-open')?.addEventListener('click', () => openCustomizeStages('', true));
    modalRoot.querySelector('#stage-create-close')?.addEventListener('click', () => openCustomizeStages());
    modalRoot.querySelector('#stage-create-form')?.addEventListener('submit', async event => {
      event.preventDefault();
      const input = modalRoot.querySelector('#stage-create-name');
      const name = input.value.trim();
      if (!name) { showError(t('Name the new column first.')); input.focus(); return; }
      event.target.querySelector('button').disabled = true;
      try {
        await window.PathwayBackend.createCustomStage(workspace.id, name);
        await reloadBoardConfig();
        renderApplicantBoard();
        openCustomizeStages();
      } catch (error) {
        openCustomizeStages(error.message || t('The column could not be created.'), true);
        const again = modalRoot.querySelector('#stage-create-name');
        if (again) again.value = name;
      }
    });
    modalRoot.querySelectorAll('[data-rename-stage]').forEach(button => button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      const stageId = button.dataset.renameStage;
      const row = button.closest('.stage-option');
      const label = row.querySelector('.stage-name');
      const current = boardConfig.customStages.find(stage => stage.id === stageId)?.name || '';
      label.innerHTML = '<input class="text-input stage-rename-input" maxlength="30" aria-label="' + t('Column name') + '">';
      row.querySelector('.stage-tools').innerHTML = '<button class="btn btn-sm btn-primary" type="button" data-save-rename>' + t('Save') + '</button><button class="btn btn-sm" type="button" data-cancel-rename>' + t('Cancel') + '</button>';
      row.classList.add('is-renaming');
      row.removeAttribute('draggable');
      const input = label.querySelector('input');
      input.value = current;
      input.focus();
      input.select();
      // The new name is shown on the board behind the window while it is typed; nothing is saved until Save.
      const boardTitle = () => root.querySelector(`.kanban-column[data-stage="custom:${stageId}"] .kanban-column-title`);
      input.addEventListener('input', () => { const title = boardTitle(); if (title?.lastChild) title.lastChild.textContent = input.value.trim() || current; });
      const stop = () => { input.disabled = true; row.querySelectorAll('button').forEach(item => { item.disabled = true; }); };
      const cancel = () => { stop(); renderApplicantBoard(); openCustomizeStages(); };
      const save = async () => {
        const name = input.value.trim();
        if (!name) { renderApplicantBoard(); openCustomizeStages(t('Name the column first.')); return; }
        if (name === current) { cancel(); return; }
        stop();
        try {
          await window.PathwayBackend.renameCustomStage(workspace.id, stageId, name);
          await reloadBoardConfig();
          renderApplicantBoard();
          openCustomizeStages();
        } catch (error) {
          renderApplicantBoard();
          openCustomizeStages(error.message || t('The column could not be renamed.'));
        }
      };
      row.querySelector('[data-save-rename]').addEventListener('click', clickEvent => { clickEvent.preventDefault(); clickEvent.stopPropagation(); void save(); });
      row.querySelector('[data-cancel-rename]').addEventListener('click', clickEvent => { clickEvent.preventDefault(); clickEvent.stopPropagation(); cancel(); });
      input.addEventListener('keydown', keyEvent => { if (keyEvent.key === 'Enter') { keyEvent.preventDefault(); void save(); } else if (keyEvent.key === 'Escape') { keyEvent.preventDefault(); keyEvent.stopPropagation(); cancel(); } });
      input.addEventListener('click', clickEvent => clickEvent.preventDefault());
    }));
    modalRoot.querySelectorAll('[data-delete-stage]').forEach(button => button.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();
      try {
        await window.PathwayBackend.deleteCustomStage(workspace.id, button.dataset.deleteStage);
        await reloadBoardConfig();
        renderApplicantBoard();
        openCustomizeStages();
      } catch (error) { openCustomizeStages(error.message || t('The column could not be deleted.')); }
    }));
    if (creating) modalRoot.querySelector('#stage-create-name')?.focus();
  }

  // Redraws the board. The board is rebuilt every time, so where the person was (the board's own scroll, the page scroll) is saved and put back:
  // moving a card, opening or closing Failed or a background update must not send them back to the top left. Only a new search starts from the top.
  function renderApplicantBoard({ resetScroll = false } = {}) {
    drawnMatchSignature = resumeMatchSignatureOf(resumeMatchMap.values());
    referralsDirty = false;
    const content = root.querySelector('#applicants-content');
    if (!content) return;
    const oldBoard = content.querySelector('.kanban-board');
    const oldPage = root.querySelector('.applicants-page');
    const saved = resetScroll ? null : { top: oldBoard ? oldBoard.scrollTop : 0, left: oldBoard ? oldBoard.scrollLeft : 0, pageTop: oldPage ? oldPage.scrollTop : 0, windowTop: window.scrollY };
    root.querySelector('#customize-stages')?.addEventListener('click', () => openCustomizeStages());
    const term = applicantSearch.trim().toLowerCase();
    const allGroups = C.groupApplicants(applicants);
    const visible = allGroups.filter(group => advancedMatch(group) && (!applicantResponsible || group.items.some(applicant => applicantFlowHasResponsible(applicant.flow_id))) && (!term || group.items.some(applicant => {
      const flow = flows.find(item => item.cloudId === applicant.flow_id) || applicantFlowLabels.find(item => item.cloudId === applicant.flow_id);
      return `${applicant.candidate_name} ${applicant.candidate_email} ${flow?.jobTitle || ''} ${flow?.companyName || ''}`.toLowerCase().includes(term);
    })));
    const scope = selectionScopeKey();
    if (scope !== selectionScope) { selectionScope = scope; selectedCandidates.clear(); lastPickedKey = ''; } // another job, search or filter: the selection starts again
    const visibleKeys = new Set(visible.map(group => group.key));
    [...selectedCandidates].forEach(key => { if (!visibleKeys.has(key)) selectedCandidates.delete(key); });
    boardVisibleGroups = visible;
    const filterName = applicantFilter ? applicantFlowLabels.find(flow => flow.cloudId === applicantFilter)?.jobTitle : '';
    if (!applicants.length && !applicantFilter && !term) {
      const published = flows.filter(flow => flow.publicationStatus === 'published' && flow.activePublishedFlowId);
      content.innerHTML = `<section class="applicants-empty"><span class="applicant-empty-icon" aria-hidden="true">${ICONS.applicants}</span><h2>${t('No applicants yet')}</h2><p>${hasPermission('flows') ? t('Applications for published jobs will appear here as candidates submit them. Review a test application before sharing your job links widely.') : t('Applications will appear here as candidates submit them. Ask a team manager if you need access to the job flows.')}</p>${hasPermission('flows') ? (published.length ? `<button class="btn btn-primary" id="open-published-flow">${t('View published jobs')}</button>` : `<button class="btn btn-primary" id="open-flows">${t('Go to dashboard')}</button>`) : ''}</section>`;
      content.querySelector('#open-published-flow')?.addEventListener('click', renderDashboard);
      content.querySelector('#open-flows')?.addEventListener('click', renderDashboard);
      return;
    }
    const stages = visibleApplicantStages();
    const otherStageCount = stages.length - 1;
    const applicationTotal = visible.reduce((total, group) => total + group.count, 0);
    const freeNote = isOwner && workspaceIsFree() ? `<div class="ai-note is-warn applicants-free-note" role="note"><span><strong>${t('This workspace is on the free plan.')}</strong> ${t('Upgrade your plan to move candidates between stages.')}</span><button type="button" class="btn btn-sm btn-primary" data-open-plan>${t('See plans')}</button></div>` : '';
    // "12 applicants · 14 applications for Cook" (or "across all jobs"); the count goes in bold.
    const summaryCount = tn('{count} applicant', '{count} applicants', visible.length).replace(String(visible.length), `<strong>${visible.length}</strong>`);
    const summaryScope = filterName ? ' ' + t('for {job}', { job: `<strong>${esc(filterName)}</strong>` }) : ' ' + t('across all jobs');
    content.innerHTML = `${freeNote}<div class="kanban-summary">${summaryCount}${applicationTotal > visible.length ? ` <span class="kanban-summary-extra">· ${tn('{count} application', '{count} applications', applicationTotal)}</span>` : ''}${summaryScope}${selectMode ? ' · <span class="kanban-summary-extra">' + t('Selection mode is on: click candidates to select them, or tick a column to select all of it.') + '</span>' : ''}${applicants.length >= 1000 ? ' · ' + t('Showing the latest 1,000; filter by job to narrow the list.') : ''}</div><section class="kanban-board failed-board${failedColumnOpen ? ' failed-open' : ''}" style="--other-stages:${otherStageCount}" aria-label="${t('Applicant pipeline')}">${stages.map(stage => {
      const cards = visible.filter(group => group.status === stage.key);
      // In select mode each open column has a checkbox that picks (or drops) every card it lists.
      const columnBox = () => (selectMode ? `<input type="checkbox" class="column-select" data-select-column="${esc(stage.key)}" aria-label="${esc(t('Select all in {stage}', { stage: stage.label }))}"${cards.length ? '' : ' disabled'}>` : '');
      const cardHtml = group => {
        const applicant = group.latest;
        // A candidate who applied more than once shows a small count in the corner of the card (the full wording is its tooltip).
        const repeat = group.count > 1 ? `<span class="repeat-badge" role="img" aria-label="${t('Applied {count} times', { count: group.count })}" title="${t('This candidate applied {count} times', { count: group.count })}">${group.count}x</span>` : '';
        const picked = selectMode && selectedCandidates.has(group.key);
        return `<article class="applicant-card${group.count > 1 ? ' has-repeat' : ''}${selectMode ? ' is-selectable' : ''}${picked ? ' is-selected' : ''}" data-applicant="${esc(applicant.id)}" data-ckey="${esc(group.key)}" draggable="${workspaceIsFree() || selectMode ? 'false' : 'true'}" tabindex="0" role="${selectMode ? 'checkbox' : 'button'}"${selectMode ? ` aria-checked="${picked}"` : ''} aria-label="${selectMode ? t('Select {name}', { name: esc(applicant.candidate_name) }) : t('Review {name}', { name: esc(applicant.candidate_name) })}${group.count > 1 ? ', ' + tn('{count} application', '{count} applications', group.count) : ''}">${selectMode ? '<span class="select-box" aria-hidden="true"></span>' : ''}${repeat}<h3 class="applicant-card-name">${esc(applicant.candidate_name)}</h3><div class="applicant-card-email">${esc(applicant.candidate_email)}</div><div class="applicant-card-meta"><span class="applicant-card-tags"><span class="resume-chip">↧ ${esc((applicant.resume_filename || 'Resume').split('.').pop().toUpperCase())}</span></span><span>${esc(formatApplicantDate(applicant.submitted_at))}</span></div>${cardChecksHtml(applicant)}${aiInterviewCardHtml(aiInterviewFor(applicant.flow_id, applicant.candidate_email))}${interviewCardHtml(interviewFor(applicant.flow_id, applicant.candidate_email))}</article>`;
      };
      if (stage.key === 'failed') {
        const openHead = `<div class="kanban-column-head"><div class="kanban-column-title">${columnBox()}<span class="stage-dot ${stage.color}"></span>${esc(stage.label)}</div><span class="kanban-count">${cards.length}</span></div>`;
        const head = `<div class="kanban-column-head"><div class="kanban-column-title"><span class="stage-dot ${stage.color}"></span>${esc(stage.label)}</div><span class="kanban-count">${cards.length}</span></div>`;
        if (!failedColumnOpen) return `<section class="kanban-column failed-column is-collapsed" data-stage="failed" aria-label="${esc(stage.label)}">${head}<div class="kanban-column-body"><button class="btn btn-sm failed-toggle" type="button" data-failed-toggle aria-expanded="false">${t('Open')} &gt;</button><div class="failed-drop">${t('Drag here')}</div></div></section>`;
        const hasFailed = allGroups.some(group => group.status === 'failed');
        return `<section class="kanban-column failed-column is-open" data-stage="failed" aria-label="${esc(stage.label)}">${openHead}<div class="kanban-column-body"><div class="failed-actions"><button class="btn btn-sm failed-toggle" type="button" data-failed-toggle aria-expanded="true">&lt; ${t('Collapse')}</button>${hasFailed ? `<button class="btn btn-sm failed-clear" type="button" data-failed-clear>${t('Clear all failed')}</button>` : ''}</div><div class="applicant-list">${cards.length ? cards.map(cardHtml).join('') : `<div class="board-empty">${t('No applicants here')}</div>`}</div></div></section>`;
      }
      return `<section class="kanban-column" data-stage="${esc(stage.key)}" aria-label="${esc(stage.label)}"><div class="kanban-column-head"><div class="kanban-column-title">${columnBox()}<span class="stage-dot ${stage.color}"></span>${esc(stage.label)}</div><span class="kanban-count">${cards.length}</span></div><div class="kanban-column-body"><div class="applicant-list">${cards.length ? cards.map(cardHtml).join('') : `<div class="board-empty">${t('No applicants here')}</div>`}</div></div></section>`;
    }).join('')}</section>`;
    if (saved) {
      const board = content.querySelector('.kanban-board');
      if (board) { board.scrollTop = saved.top; board.scrollLeft = saved.left; }
      const page = root.querySelector('.applicants-page');
      if (page && saved.pageTop) page.scrollTop = saved.pageTop;
      if (saved.windowTop && Math.abs(window.scrollY - saved.windowTop) > 1) window.scrollTo(window.scrollX, saved.windowTop);
    }
    content.querySelector('[data-open-plan]')?.addEventListener('click', renderMyPlan);
    content.querySelectorAll('[data-failed-toggle]').forEach(button => button.addEventListener('click', () => { failedColumnOpen = !failedColumnOpen; renderApplicantBoard(); }));
    content.querySelector('[data-failed-clear]')?.addEventListener('click', confirmClearFailedApplicants);
    bindSelection(content);
    // Dragging: a green line shows where the card will land among the cards of the column under the pointer.
    let draggedId = '';
    const clearDropMarker = () => content.querySelectorAll('.drop-before, .drop-after').forEach(card => card.classList.remove('drop-before', 'drop-after'));
    const dropIndex = (column, clientY) => {
      const cards = [...column.querySelectorAll('.applicant-card')].filter(card => card.dataset.applicant !== draggedId);
      let index = cards.length;
      for (let position = 0; position < cards.length; position++) {
        const rect = cards[position].getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) { index = position; break; }
      }
      return { cards, index };
    };
    const showDropMarker = (column, clientY) => {
      clearDropMarker();
      const { cards, index } = dropIndex(column, clientY);
      if (!cards.length) return;
      cards[Math.min(index, cards.length - 1)].classList.add(index < cards.length ? 'drop-before' : 'drop-after');
    };
    content.querySelectorAll('.applicant-card').forEach(card => {
      card.addEventListener('click', event => { if (selectMode) toggleCandidate(card, event, content); else showApplicantDetails(card.dataset.applicant); });
      card.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (selectMode) toggleCandidate(card, event, content); else showApplicantDetails(card.dataset.applicant); } });
      card.addEventListener('dragstart', event => {
        if (selectMode) { event.preventDefault(); return; }
        card.classList.add('dragging');
        draggedId = card.dataset.applicant;
        event.dataTransfer.setData('text/plain', card.dataset.applicant);
        event.dataTransfer.effectAllowed = 'move';
      });
      card.addEventListener('dragend', () => { card.classList.remove('dragging'); draggedId = ''; clearDropMarker(); });
    });
    // Every column is as tall as the board so its title can stay at the top; once the box of its cards has scrolled away, only the title is left (a standalone title box).
    const kanbanBoard = content.querySelector('.kanban-board');
    if (kanbanBoard) {
      const markTitleOnly = () => kanbanBoard.querySelectorAll('.kanban-column').forEach(column => {
        const head = column.querySelector('.kanban-column-head');
        const body = column.querySelector('.kanban-column-body');
        if (head && body) column.classList.toggle('is-title-only', body.getBoundingClientRect().bottom <= head.getBoundingClientRect().bottom);
      });
      let titleFrame = 0;
      kanbanBoard.addEventListener('scroll', () => { if (!titleFrame) titleFrame = requestAnimationFrame(() => { titleFrame = 0; markTitleOnly(); }); }, { passive: true });
      markTitleOnly();
    }
    content.querySelectorAll('.kanban-column').forEach(column => {
      column.addEventListener('dragover', event => { event.preventDefault(); column.classList.add('drag-over'); event.dataTransfer.dropEffect = 'move'; showDropMarker(column, event.clientY); });
      column.addEventListener('dragleave', event => { if (!column.contains(event.relatedTarget)) { column.classList.remove('drag-over'); clearDropMarker(); } });
      column.addEventListener('drop', event => {
        event.preventDefault(); column.classList.remove('drag-over');
        const applicantId = event.dataTransfer.getData('text/plain');
        const { cards, index } = dropIndex(column, event.clientY);
        clearDropMarker();
        if (!applicantId) return;
        // A column that lists cards also gets their new order (the collapsed Failed column only receives the card).
        const hasList = Boolean(column.querySelector('.applicant-list'));
        const order = cards.map(card => card.dataset.applicant);
        order.splice(index, 0, applicantId);
        const current = [...column.querySelectorAll('.applicant-card')].map(card => card.dataset.applicant);
        if (current.includes(applicantId) && current.join() === order.join()) return; // dropped where it already was
        void moveApplicant(applicantId, column.dataset.stage, hasList ? order : null);
      });
    });
  }

  // ---- Select mode of the Applicants board: pick several candidates (or whole columns) and move or delete them together --------------------
  // In select mode a card is picked instead of opened and cannot be dragged. A card is a candidate (all of their applications to that job), so
  // moving or deleting acts on every application. The selection only ever covers cards that are on the board right now: changing the job, the
  // search or a filter clears it, so nobody deletes something they cannot see.
  let selectMode = false;
  const selectedCandidates = new Set();
  let selectionScope = '';
  let boardVisibleGroups = [];
  let lastPickedKey = '';
  let undoMoveTimer = null;
  const BULK_REQUEST_IDS = 100; // applications per request when moving (the backend accepts up to 200)
  const BULK_DELETE_WORKERS = 3; // candidates deleted at the same time
  const BULK_TYPE_TO_CONFIRM = 10; // deleting more candidates than this asks to type their number
  // The AI interview worker sends 10 invitations every 10 seconds, one after another (see the ai-interview-webhook function).
  const AI_INVITES_PER_MINUTE = 60;

  const selectionScopeKey = () => JSON.stringify([applicantFilter, applicantResponsible, applicantSearch.trim(), applicantAdvanced]);
  function setSelectMode(on) {
    selectMode = Boolean(on);
    selectedCandidates.clear();
    lastPickedKey = '';
    const button = root.querySelector('#applicant-select-toggle');
    if (button) { button.classList.toggle('is-active', selectMode); button.setAttribute('aria-pressed', String(selectMode)); button.textContent = selectMode ? t('Cancel selection') : t('Select'); }
    renderApplicantBoard();
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && selectMode && !modalRoot.innerHTML && root.querySelector('.applicants-page')) setSelectMode(false);
  });

  function toggleCandidate(card, event, content) {
    const key = card.dataset.ckey;
    const cards = [...card.closest('.kanban-column').querySelectorAll('.applicant-card')];
    let targets = [card];
    if (event && event.shiftKey && lastPickedKey) { // Shift+click picks the range from the last card picked in this column
      const from = cards.findIndex(item => item.dataset.ckey === lastPickedKey);
      const to = cards.indexOf(card);
      if (from >= 0) targets = cards.slice(Math.min(from, to), Math.max(from, to) + 1);
    }
    const on = !selectedCandidates.has(key);
    targets.forEach(item => { if (on) selectedCandidates.add(item.dataset.ckey); else selectedCandidates.delete(item.dataset.ckey); });
    lastPickedKey = key;
    syncSelectionUi(content);
  }
  function syncSelectionUi(content) {
    content.querySelectorAll('.applicant-card').forEach(card => {
      const on = selectedCandidates.has(card.dataset.ckey);
      card.classList.toggle('is-selected', on);
      card.setAttribute('aria-checked', String(on));
    });
    content.querySelectorAll('[data-select-column]').forEach(box => {
      const cards = [...box.closest('.kanban-column').querySelectorAll('.applicant-card')];
      const picked = cards.filter(card => selectedCandidates.has(card.dataset.ckey)).length;
      box.checked = cards.length > 0 && picked === cards.length;
      box.indeterminate = picked > 0 && picked < cards.length;
    });
    paintSelectionBar();
  }
  function bindSelection(content) {
    if (!selectMode) { paintSelectionBar(); return; }
    content.querySelectorAll('[data-select-column]').forEach(box => box.addEventListener('change', () => {
      const cards = [...box.closest('.kanban-column').querySelectorAll('.applicant-card')];
      cards.forEach(card => { if (box.checked) selectedCandidates.add(card.dataset.ckey); else selectedCandidates.delete(card.dataset.ckey); });
      syncSelectionUi(content);
    }));
    syncSelectionUi(content);
  }
  const selectedGroups = () => boardVisibleGroups.filter(group => selectedCandidates.has(group.key));
  function paintSelectionBar() {
    const page = root.querySelector('.applicants-page');
    if (!page) return;
    let bar = page.querySelector('#select-bar');
    const groups = selectedGroups();
    if (!selectMode || !groups.length) { bar?.remove(); return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'select-bar'; bar.className = 'select-bar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', t('Selected candidates'));
      page.appendChild(bar);
    }
    const locked = workspaceIsFree();
    const options = visibleApplicantStages().map(stage => `<option value="${esc(stage.key)}">${esc(stage.label)}</option>`).join('');
    bar.innerHTML = `<span class="select-bar-count" aria-live="polite">${tn('{count} candidate selected', '{count} candidates selected', groups.length)}</span>`
      + `<select class="select-input select-bar-move" id="select-move" aria-label="${t('Move selected candidates to')}"${locked ? ` disabled title="${t('Upgrade your plan to move candidates between stages.')}"` : ''}><option value="">${t('Move to…')}</option>${options}</select>`
      + `<button class="btn btn-sm btn-danger" type="button" id="select-delete">${t('Delete')}</button>`
      + (groups.some(group => group.status === 'failed') ? `<button class="btn btn-sm" type="button" id="select-cancel-rejection">${t('Cancel rejection e-mail')}</button>` : '')
      + `<button class="btn btn-sm" type="button" id="select-clear">${t('Clear selection')}</button>`;
    bar.querySelector('#select-move').addEventListener('change', event => { const stage = event.target.value; event.target.value = ''; if (stage) void bulkMove(selectedGroups(), stage); });
    bar.querySelector('#select-delete').addEventListener('click', () => confirmBulkDelete(selectedGroups()));
    bar.querySelector('#select-cancel-rejection')?.addEventListener('click', () => { void cancelSelectedRejections(selectedGroups()); });
    bar.querySelector('#select-clear').addEventListener('click', () => setSelectMode(false)); // clearing the selection also leaves select mode
  }
  const setSelectionBarBusy = busy => root.querySelectorAll('#select-bar button, #select-bar select').forEach(item => { item.disabled = busy; });

  // Cancels the rejection e-mails still waiting for the selected candidates (read fresh: the database schedules them, not the browser).
  async function cancelSelectedRejections(groups) {
    const wanted = new Set(groups.filter(group => group.status === 'failed').map(group => group.latest.flow_id + '|' + String(group.latest.candidate_email || '').trim().toLowerCase()));
    if (!wanted.size) return;
    setSelectionBarBusy(true);
    try {
      const rows = await window.PathwayBackend.listRejectionEmails(workspace.id, applicantFilter);
      const ids = rows.filter(row => row.state === 'pending' && wanted.has(row.flowId + '|' + row.email)).map(row => row.id);
      const count = ids.length ? await window.PathwayBackend.cancelRejectionEmails(ids) : 0;
      showToast(count ? tn('{count} rejection e-mail cancelled.', '{count} rejection e-mails cancelled.', count) : t('None of them has a rejection e-mail waiting.'));
    } catch (error) { showToast(error.message || t('Please try again.')); }
    finally { setSelectionBarBusy(false); }
  }

  // ---- Moving several candidates ----
  async function bulkMove(groups, status) {
    if (workspaceIsFree()) { showToast(t(FREE_MOVE_NOTE), 6000); return; }
    if (!allApplicantStages().some(stage => stage.key === status)) return;
    const stageName = reportStageLabel(status);
    const movers = groups.filter(group => group.status !== status);
    if (!movers.length) { showToast(t('They are already in {stage}.', { stage: stageName })); return; }
    if ((status === 'failed' || status === 'ai_interview') && !(await confirmBulkMove(movers.length, status, stageName))) return;
    await runBulkMove(movers, status, stageName);
  }
  // Moving into Failed or AI Interview asks first. AI Interview e-mails each candidate an invitation; the worker sends them in a queue.
  function confirmBulkMove(count, status, stageName) {
    return new Promise(resolve => {
      let answered = false;
      const finish = value => { if (answered) return; answered = true; modalCloseHook = null; resolve(value); };
      let note;
      if (status === 'ai_interview') {
        const minutes = Math.ceil(count / AI_INVITES_PER_MINUTE);
        note = t('Each of them will receive an e-mail inviting them to an AI interview. The invitations go out one after another in a queue (about 60 per minute).')
          + ' ' + (minutes <= 1 ? t('This takes less than a minute.') : tn('This takes about {count} minute.', 'This takes about {count} minutes.', minutes))
          + ' ' + t('Candidates whose job is not ready for AI interviews (no questions or no language chosen) wait until it is.');
      } else note = t('They leave the active pipeline. You can move them back later.');
      setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Move candidates')}</div><h2>${esc(tn('Move {count} candidate to {stage}?', 'Move {count} candidates to {stage}?', count, { stage: stageName }))}</h2><p>${esc(note)}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="modal-actions"><button class="btn btn-sm" type="button" data-close>${t('Cancel')}</button><button class="btn btn-sm btn-primary" type="button" id="bulk-move-confirm">${tn('Move {count} candidate', 'Move {count} candidates', count)}</button></div>`);
      modalCloseHook = () => finish(false);
      modalRoot.querySelector('#bulk-move-confirm').addEventListener('click', () => { finish(true); closeModal(); });
    });
  }
  // Applies a stage to many applications, a hundred per request. Returns the ids the database really updated.
  async function applyStageInChunks(members, status) {
    const updatedRows = new Map();
    for (let index = 0; index < members.length; index += BULK_REQUEST_IDS) {
      const slice = members.slice(index, index + BULK_REQUEST_IDS);
      try {
        const rows = await savingBoard(window.PathwayBackend.updateApplicantStatuses(slice.map(member => member.id), status));
        rows.forEach(row => updatedRows.set(row.id, row));
      } catch (error) { /* the ones of this request stay where they were; they are reported as not moved */ }
    }
    members.forEach(member => {
      const row = updatedRows.get(member.id);
      if (row) { member.status = row.status; member.board_position = null; member.updated_at = row.updated_at; }
    });
    return updatedRows;
  }
  async function runBulkMove(movers, status, stageName) {
    setSelectionBarBusy(true);
    showToast(t('Moving…'), 60000);
    const before = new Map(movers.flatMap(group => group.items).map(member => [member.id, { status: member.status, position: member.board_position ?? null }]));
    const members = movers.flatMap(group => group.items);
    const updated = await applyStageInChunks(members, status);
    const moved = movers.filter(group => group.items.every(member => updated.has(member.id)));
    const failedCount = movers.length - moved.length;
    if (status === 'team_fit') expectCultureTests(moved);
    if (status === 'team_fit' || moved.some(group => before.get(group.items[0].id)?.status === 'team_fit')) watchCultureTests();
    if (status === 'behavioral') expectBehaviorTests(moved);
    if (status === 'behavioral' || moved.some(group => before.get(group.items[0].id)?.status === 'behavioral')) watchBehaviorTests();
    moved.forEach(group => selectedCandidates.delete(group.key));
    renderApplicantBoard();
    const parts = [];
    if (moved.length) parts.push(tn('{count} candidate moved to {stage}.', '{count} candidates moved to {stage}.', moved.length, { stage: stageName }));
    if (failedCount) parts.push(tn('{count} candidate could not be moved. Press Refresh to update the board.', '{count} candidates could not be moved. Press Refresh to update the board.', failedCount));
    showToast(parts.join(' '), failedCount ? 7000 : 3000);
    if (moved.some(group => before.get(group.items[0].id)?.status === 'ai_interview') || status === 'ai_interview') watchAiInterviewTags();
    // Undo is offered for every move except into AI Interview: its invitations may already have been sent by then.
    if (moved.length && status !== 'ai_interview') offerUndoMove(moved, before, stageName);
  }
  function offerUndoMove(moved, before, stageName) {
    clearTimeout(undoMoveTimer);
    document.getElementById('undo-move-bar')?.remove();
    const bar = document.createElement('div');
    bar.id = 'undo-move-bar'; bar.className = 'undo-bar'; bar.setAttribute('role', 'status');
    const text = document.createElement('span');
    text.textContent = tn('{count} candidate moved to {stage}.', '{count} candidates moved to {stage}.', moved.length, { stage: stageName });
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = t('Undo');
    bar.append(text, button);
    document.body.appendChild(bar);
    const remove = () => { clearTimeout(undoMoveTimer); bar.remove(); };
    undoMoveTimer = setTimeout(remove, 15000);
    button.addEventListener('click', async () => {
      button.disabled = true;
      const byStage = new Map();
      moved.forEach(group => group.items.forEach(member => { const was = before.get(member.id); if (was) byStage.set(was.status, [...(byStage.get(was.status) || []), member]); }));
      let failed = 0;
      for (const [stage, list] of byStage) {
        const rows = await applyStageInChunks(list, stage);
        failed += list.length - rows.size;
      }
      remove();
      renderApplicantBoard();
      showToast(failed ? t('Could not undo the move for some candidates. Press Refresh to update the board.') : t('Move undone.'), failed ? 6000 : 2400);
      if (byStage.has('ai_interview')) watchAiInterviewTags();
    });
  }

  // ---- Deleting several candidates ----
  function confirmBulkDelete(groups) {
    if (!groups.length) return;
    const count = groups.length;
    const applications = groups.reduce((total, group) => total + group.count, 0);
    const interviews = groups.filter(group => aiInterviewFor(group.latest.flow_id, group.latest.candidate_email)).length;
    const what = tn('{count} application, its resume file and the team comments about it', '{count} applications, their resume files and the team comments about them', applications)
      + (interviews ? tn(', plus {count} AI interview (answers, evaluation and impression)', ', plus {count} AI interviews (answers, evaluation and impression)', interviews) : '');
    const typing = count > BULK_TYPE_TO_CONFIRM;
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Delete candidates')}</div><h2>${tn('Permanently delete {count} candidate?', 'Permanently delete {count} candidates?', count)}</h2><p>${esc(t('This removes {what}. This cannot be undone.', { what }))}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div>${typing ? `<label class="bulk-confirm-type"><span>${t('Type {count} to confirm.', { count })}</span><input class="text-input" id="bulk-delete-type" inputmode="numeric" autocomplete="off"></label>` : ''}<div class="auth-error" id="bulk-delete-status" role="status"></div><div class="modal-actions"><button class="btn btn-sm" type="button" data-close id="bulk-delete-cancel">${t('Cancel')}</button><button class="btn btn-sm btn-danger" type="button" id="bulk-delete-confirm"${typing ? ' disabled' : ''}>${tn('Delete {count} candidate', 'Delete {count} candidates', count)}</button></div>`);
    const confirm = modalRoot.querySelector('#bulk-delete-confirm');
    const status = modalRoot.querySelector('#bulk-delete-status');
    const typed = modalRoot.querySelector('#bulk-delete-type');
    if (typed) typed.addEventListener('input', () => { confirm.disabled = typed.value.trim() !== String(count); });
    confirm.addEventListener('click', async () => {
      confirm.disabled = true;
      modalRoot.querySelector('#bulk-delete-cancel').disabled = true;
      if (typed) typed.disabled = true;
      status.classList.add('show');
      const queue = [...groups];
      const deleted = [];
      let finished = 0;
      status.textContent = t('Deleting… {done} of {total}', { done: 0, total: count });
      const worker = async () => {
        while (queue.length) {
          const group = queue.shift();
          try { await window.PathwayBackend.deleteCandidate(group.latest.flow_id, group.latest.candidate_email); deleted.push(group); } catch (error) { /* counted below */ }
          finished++;
          if (status.isConnected) status.textContent = t('Deleting… {done} of {total}', { done: finished, total: count });
        }
      };
      await Promise.all(Array.from({ length: BULK_DELETE_WORKERS }, worker));
      const gone = new Set(deleted.map(group => group.key));
      applicants = applicants.filter(applicant => !gone.has(C.candidateKey(applicant)));
      gone.forEach(key => selectedCandidates.delete(key));
      if (modalRoot.querySelector('#bulk-delete-confirm')) closeModal();
      renderApplicantBoard();
      const failedCount = count - deleted.length;
      const parts = [];
      if (deleted.length) parts.push(tn('{count} candidate deleted.', '{count} candidates deleted.', deleted.length));
      if (failedCount) parts.push(tn('{count} candidate could not be deleted. Press Refresh to update the board.', '{count} candidates could not be deleted. Press Refresh to update the board.', failedCount));
      showToast(parts.join(' '), failedCount ? 7000 : 3000);
    });
  }

  function confirmClearFailedApplicants() {
    const failed = C.groupApplicants(applicants).filter(group => group.status === 'failed');
    if (!failed.length) return;
    const applicationCount = failed.reduce((total, group) => total + group.count, 0);
    const jobCount = new Set(failed.map(group => group.latest.flow_id)).size;
    const filterName = applicantFilter ? applicantFlowLabels.find(flow => flow.cloudId === applicantFilter)?.jobTitle : '';
    const scope = filterName ? t('for {job}', { job: esc(filterName) }) : tn('across {count} job', 'across {count} jobs', jobCount);
    const what = applicationCount > failed.length ? t('all {count} applications and their uploaded resumes', { count: applicationCount }) : failed.length === 1 ? t('the application and its resume') : t('their applications and uploaded resumes');
    const deleteLabel = tn('Delete {count} failed applicant', 'Delete {count} failed applicants', failed.length);
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Clear failed applicants')}</div><h2>${tn('Permanently delete {count} failed applicant?', 'Permanently delete {count} failed applicants?', failed.length)}</h2><p>${t('This removes {what} {scope}. This can’t be undone.', { what, scope })}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="modal-actions"><button class="btn" type="button" data-close>${t('Cancel')}</button><button class="btn btn-danger" type="button" id="confirm-clear-failed">${deleteLabel}</button></div>`);
    const button = modalRoot.querySelector('#confirm-clear-failed');
    button.addEventListener('click', async () => {
      button.disabled = true; button.textContent = t('Deleting…');
      try {
        const result = await window.PathwayBackend.deleteFailedApplicants(applicantFilter);
        applicants = applicants.filter(applicant => applicant.status !== 'failed');
        closeModal(); renderApplicantBoard();
        showToast(result && result.resumesRemoved === false ? t('Failed applicants deleted. Some resume files may need cleanup.') : t('Failed applicants deleted.'));
      } catch (error) { button.disabled = false; button.textContent = deleteLabel; showToast(t('Could not delete failed applicants: {reason}', { reason: error.message || t('try again') })); }
    });
  }

  function formatApplicantDate(value) {
    if (!value) return t('Just now');
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? t('Just now') : window.PathwayI18n.formatDate(date, { month: 'short', day: 'numeric' });
  }

  // Moves a candidate to a stage and/or puts the cards of that column in a new order.
  // `orderIds` (optional) lists the cards of the target column in their new order, as the id of each candidate's latest application.
  async function moveApplicant(id, status, orderIds = null) {
    const groups = C.groupApplicants(applicants);
    const group = groups.find(item => item.items.some(member => member.id === id));
    if (!group || !allApplicantStages().some(stage => stage.key === status)) return;
    const sameColumn = group.status === status;
    if (sameColumn && !orderIds) return;
    if (workspaceIsFree()) { showToast(t(FREE_MOVE_NOTE), 6000); return; }
    // The stage belongs to the candidate: every application from the same address to the same job moves together.
    const members = group.items;
    const ordered = orderIds ? orderIds.map(latestId => groups.find(item => item.latest.id === latestId)).filter(Boolean) : null;
    const positionOf = new Map((ordered || []).map((item, index) => [item, (index + 1) * 1000]));
    const touched = [...new Set([...members, ...(ordered || []).flatMap(item => item.items)])];
    const before = new Map(touched.map(member => [member, { status: member.status, position: member.board_position ?? null }]));
    const previous = members.map(member => member.status);
    members.forEach(member => { member.status = status; member.board_position = null; });
    positionOf.forEach((position, item) => item.items.forEach(member => { member.board_position = position; }));
    renderApplicantBoard();
    let boardOutOfDate = false;
    let orderError = null;
    try {
      if (!sameColumn) {
        const updated = await savingBoard(window.PathwayBackend.updateApplicantStatuses(members.map(member => member.id), status));
        if (updated.length !== members.length) { boardOutOfDate = true; throw new Error(t('some applications could not be updated')); }
        updated.forEach(row => {
          const member = members.find(item => item.id === row.id);
          if (member) { member.status = row.status; member.updated_at = row.updated_at; }
        });
        if (status === 'team_fit') expectCultureTests([group]);
        if (status === 'team_fit' || previous.includes('team_fit')) watchCultureTests();
        if (status === 'behavioral') expectBehaviorTests([group]);
        if (status === 'behavioral' || previous.includes('behavioral')) watchBehaviorTests();
      }
      if (positionOf.size) {
        // The stage is already saved here; if only the order fails, the card stays in its new stage and the order goes back to what it was.
        try {
          await savingBoard(window.PathwayBackend.setApplicantOrder([...positionOf].flatMap(([item, position]) => item.items.map(member => ({ id: member.id, position })))));
        } catch (error) {
          orderError = error;
          touched.forEach(member => { member.board_position = !sameColumn && members.includes(member) ? null : before.get(member).position; });
        }
      }
      renderApplicantBoard();
      const open = modalRoot.querySelector('[data-detail-applicant]');
      if (open && members.some(member => member.id === open.dataset.detailApplicant)) showApplicantDetails(open.dataset.detailApplicant, Number(open.dataset.detailTab) || 0);
      if (orderError) showToast(sameColumn ? t('Could not save the new order: {reason}', { reason: orderError.message || t('please retry') }) : t('Applicant moved to {stage}, but its place in the column could not be saved.', { stage: applicantStageLabel(status) }), 6000);
      else if (!sameColumn) showToast(t('Applicant moved to {stage}.', { stage: applicantStageLabel(status) }));
      if (!sameColumn && (status === 'ai_interview' || previous.includes('ai_interview'))) watchAiInterviewTags();
      if (!sameColumn && status === 'interview' && !orderError) void offerInterviewScheduling(id, Boolean(open && members.some(member => member.id === open.dataset.detailApplicant)));
    } catch (error) {
      before.forEach((state, member) => { member.status = state.status; member.board_position = state.position; });
      renderApplicantBoard();
      // The board is not refreshed for the person: they press Refresh when they are ready.
      if (boardOutOfDate) showToast(t('This candidate was removed or changed by someone else, so the stage was not updated. Press Refresh to update the board.'), 7000);
      else showToast(t('Could not update applicant stage: {reason}', { reason: error.message || t('please retry') }));
    }
  }

  // Phones (for example Chrome on Android) cannot show a PDF inside a page. There the pages are drawn by pdf.js, which is
  // hosted in this repository (vendor/pdfjs) and loaded only when needed.
  const PDFJS_VERSION = '3.11.174';
  let pdfJsLoading = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfJsLoading) {
      pdfJsLoading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'vendor/pdfjs/pdf.min.js?v=' + PDFJS_VERSION;
        script.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js?v=' + PDFJS_VERSION; resolve(window.pdfjsLib); };
        script.onerror = () => { pdfJsLoading = null; reject(new Error('The PDF viewer could not be loaded.')); };
        document.head.appendChild(script);
      });
    }
    return pdfJsLoading;
  }
  function needsDrawnPdf() {
    return window.matchMedia('(max-width: 760px), (pointer: coarse)').matches || navigator.pdfViewerEnabled === false;
  }
  async function drawPdfPages(container, blob) {
    const pdfjs = await loadPdfJs();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    const width = Math.max(container.clientWidth - 24, 200);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    container.textContent = '';
    for (let number = 1; number <= Math.min(doc.numPages, 30); number++) {
      if (!container.isConnected || container.hidden) return;
      const page = await doc.getPage(number);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (width / base.width) * ratio });
      const canvas = document.createElement('canvas');
      canvas.className = 'applicant-pdf-page';
      canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
      canvas.style.width = width + 'px'; canvas.style.height = Math.floor(viewport.height / ratio) + 'px';
      container.appendChild(canvas);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    }
  }
  // Open parameters for the browser's own PDF viewer: start without the page-thumbnails column, so it looks the same in every browser. Browsers that do not know them ignore them; the part after # never reaches the server.
  const PDF_VIEWER_PARAMS = '#navpanes=0&pagemode=none';
  // Small explanation next to a value: shown while the mouse is over it, or for 5 seconds after a click / tap; Escape or leaving closes it.
  function bindInfoTooltip(trigger, tip) {
    let hideTimer = null;
    const hide = () => { clearTimeout(hideTimer); tip.hidden = true; };
    trigger.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') tip.hidden = false; });
    trigger.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') hide(); });
    trigger.addEventListener('click', () => { tip.hidden = false; clearTimeout(hideTimer); hideTimer = setTimeout(hide, 5000); });
    trigger.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
    trigger.addEventListener('blur', hide);
  }
  // Who is responsible for each job, as shown (read only) in the applicant panel.
  const flowResponsiblesCache = new Map();
  function flowResponsiblesText(result) {
    if (!result || result.everyone) return t('All team members');
    return (result.people || []).map(person => personLabel(person, result.people) + (person.isOwner ? ' ' + t('(owner)') : '')).join(', ') || t('All team members');
  }
  // Internal comments on a candidate: who wrote them and when is stored with each one. Add-only.
  const applicantCommentsCache = new Map();
  const commentTimeFormat = { format: date => window.PathwayI18n.formatDate(date, { dateStyle: 'medium', timeStyle: 'short' }) };
  const canDeleteComment = comment => Boolean(isOwner || (comment.authorId && user && comment.authorId === user.id));
  function commentBodyHtml(comment) {
    let html = esc(comment.body);
    // Longer names first, so "@Ana Souza" wins over "@Ana".
    [...(comment.mentions || [])].filter(item => item.name).sort((a, b) => b.name.length - a.name.length).forEach(item => {
      html = html.split('@' + esc(item.name)).join('<span class="comment-mention">@' + esc(item.name) + '</span>');
    });
    return html;
  }
  // The referrer's name and e-mail stand out in the primary colour (escaped: t() does not escape).
  const referralValue = value => '<span class="referral-value">' + esc(value) + '</span>';
  function commentHtml(comment) {
    const referral = comment.kind === 'referral';
    const body = referral
      ? (comment.referrerEmail ? t('Referred by {name}, e-mail {email}', { name: referralValue(comment.referrerName), email: referralValue(comment.referrerEmail) }) : t('Referred by {name}', { name: referralValue(comment.referrerName) }))
      : commentBodyHtml(comment);
    return '<article class="comment' + (referral ? ' is-referral' : '') + '" data-comment-id="' + esc(comment.id) + '"><p class="comment-meta">' + esc(comment.authorName) + ' · <time datetime="' + esc(comment.createdAt) + '">' + esc(commentTimeFormat.format(new Date(comment.createdAt))) + '</time>' + (canDeleteComment(comment) ? ' · <button type="button" class="comment-delete" data-delete-comment="' + esc(comment.id) + '">' + t('Delete') + '</button>' : '') + '</p><p class="comment-body">' + body + '</p></article>';
  }
  function mountApplicantComments(host, flowId, email) {
    const list = host.querySelector('#applicant-comment-list'), form = host.querySelector('#applicant-comment-form');
    const input = host.querySelector('#applicant-comment-input'), status = host.querySelector('#applicant-comment-status'), submit = host.querySelector('#applicant-comment-submit');
    const heading = host.querySelector('#applicant-comments-heading');
    if (!list || !form) return;
    // Opening a candidate counts as reading the mentions of this person on it.
    const mentionKey = String(email || '').trim().toLowerCase();
    if (mentionNotifs.some(item => item.flowId === flowId && item.candidateEmail === mentionKey)) { mentionNotifs = mentionNotifs.filter(item => !(item.flowId === flowId && item.candidateEmail === mentionKey)); paintNotifications(); }
    window.PathwayBackend.markCommentMentionsSeen(flowId, email).catch(() => {});
    // @mentions: typing "@" opens a list of teammates who can open applicants; the chosen name is written after the "@".
    const mentionMenu = host.querySelector('#applicant-mention-menu');
    const chosen = new Map();
    let mentionPeople = [], mentionMatches = [], mentionActive = 0, mentionStart = -1;
    window.PathwayBackend.listTeamOverview(workspace.id)
      .then(rows => { mentionPeople = rows.filter(row => (row.isOwner || row.can_applicants) && row.userId !== user.id).map(row => ({ userId: row.userId, name: personName(row) || row.email, email: row.email })); })
      .catch(() => { /* without the team list the "@" menu simply stays closed */ });
    const closeMentionMenu = () => { mentionMenu.hidden = true; mentionMatches = []; mentionStart = -1; };
    const paintMentionMenu = () => {
      mentionMenu.innerHTML = mentionMatches.map((person, index) => '<button type="button" role="option" class="mention-option' + (index === mentionActive ? ' is-active' : '') + '" aria-selected="' + (index === mentionActive) + '" data-mention-index="' + index + '"><span>' + esc(person.name) + '</span>' + (person.name !== person.email ? '<small>' + esc(person.email) + '</small>' : '') + '</button>').join('');
      mentionMenu.hidden = !mentionMatches.length;
    };
    const updateMentionMenu = () => {
      const before = input.value.slice(0, input.selectionStart);
      const found = /(^|\s)@([^\s@]*)$/.exec(before);
      if (!found) { closeMentionMenu(); return; }
      const query = found[2].toLowerCase();
      mentionStart = before.length - found[2].length - 1;
      mentionMatches = mentionPeople.filter(person => !query || person.name.toLowerCase().includes(query) || person.email.toLowerCase().includes(query)).slice(0, 6);
      mentionActive = 0;
      paintMentionMenu();
    };
    const pickMention = index => {
      const person = mentionMatches[index];
      if (!person || mentionStart < 0) return;
      const after = input.value.slice(input.selectionStart);
      const text = input.value.slice(0, mentionStart) + '@' + person.name + ' ';
      input.value = text + after;
      input.setSelectionRange(text.length, text.length);
      chosen.set(person.userId, person.name);
      closeMentionMenu();
      input.focus();
    };
    input.addEventListener('input', updateMentionMenu);
    input.addEventListener('click', updateMentionMenu);
    input.addEventListener('blur', () => setTimeout(closeMentionMenu, 150));
    mentionMenu.addEventListener('pointerdown', event => event.preventDefault());
    mentionMenu.addEventListener('click', event => { const option = event.target.closest('[data-mention-index]'); if (option) pickMention(Number(option.dataset.mentionIndex)); });
    input.addEventListener('keydown', event => {
      if (mentionMenu.hidden || !mentionMatches.length) return;
      if (event.key === 'ArrowDown') { event.preventDefault(); mentionActive = (mentionActive + 1) % mentionMatches.length; paintMentionMenu(); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); mentionActive = (mentionActive - 1 + mentionMatches.length) % mentionMatches.length; paintMentionMenu(); }
      else if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); event.stopImmediatePropagation(); pickMention(mentionActive); }
      else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMentionMenu(); }
    }, true);
    const key = flowId + '|' + String(email || '').trim().toLowerCase();
    const referralButton = host.querySelector('#applicant-referral-add');
    const paint = comments => {
      const hasReferral = comments.some(item => item.kind === 'referral');
      if (referralButton) referralButton.hidden = hasReferral;
      if (hasReferral !== isReferred(flowId, email)) { if (hasReferral) referredSet.add(key); else referredSet.delete(key); referralsDirty = true; }
      heading.textContent = comments.length ? t('Team comments') + ' · ' + comments.length : t('Team comments');
      list.innerHTML = comments.length ? comments.map(commentHtml).join('') : '<p class="comment-empty">' + t('No comments yet.') + '</p>';
    };
    if (applicantCommentsCache.has(key)) paint(applicantCommentsCache.get(key));
    window.PathwayBackend.listApplicantComments(flowId, email)
      .then(comments => { applicantCommentsCache.set(key, comments); if (list.isConnected) paint(comments); })
      .catch(() => { if (list.isConnected && !applicantCommentsCache.has(key)) list.innerHTML = '<p class="comment-empty is-error">' + t('Comments could not be loaded. Refresh the page and try again.') + '</p>'; });
    const send = async () => {
      status.className = 'comment-status'; status.textContent = '';
      if (!input.value.trim()) { status.className = 'comment-status is-error'; status.textContent = t('Write a comment first.'); return; }
      submit.disabled = true;
      try {
        const mentionedIds = [...chosen].filter(([, name]) => input.value.includes('@' + name)).map(([id]) => id);
        const comment = await window.PathwayBackend.addApplicantComment(flowId, email, input.value, mentionedIds);
        chosen.clear();
        const comments = [...(applicantCommentsCache.get(key) || []), comment];
        applicantCommentsCache.set(key, comments);
        input.value = '';
        if (list.isConnected) { paint(comments); list.lastElementChild?.scrollIntoView({ block: 'nearest' }); }
      } catch (error) {
        status.className = 'comment-status is-error'; status.textContent = error.message || t('Could not add the comment. Please try again.');
      } finally { submit.disabled = false; }
    };
    // Deleting asks for a second click right on the comment (the candidate panel is already a dialog).
    list.addEventListener('click', async event => {
      const askButton = event.target.closest('[data-delete-comment]');
      const confirmButton = event.target.closest('[data-confirm-delete-comment]');
      const cancelButton = event.target.closest('[data-cancel-delete-comment]');
      if (askButton) {
        askButton.outerHTML = '<span class="comment-delete-confirm">' + t('Delete?') + ' <button type="button" class="comment-delete is-danger" data-confirm-delete-comment="' + esc(askButton.dataset.deleteComment) + '">' + t('Yes') + '</button> <button type="button" class="comment-delete" data-cancel-delete-comment>' + t('Cancel') + '</button></span>';
      } else if (cancelButton) {
        paint(applicantCommentsCache.get(key) || []);
      } else if (confirmButton) {
        confirmButton.disabled = true;
        try {
          await window.PathwayBackend.deleteApplicantComment(confirmButton.dataset.confirmDeleteComment);
          const comments = (applicantCommentsCache.get(key) || []).filter(item => item.id !== confirmButton.dataset.confirmDeleteComment);
          applicantCommentsCache.set(key, comments);
          if (list.isConnected) paint(comments);
        } catch (error) {
          confirmButton.disabled = false;
          status.className = 'comment-status is-error'; status.textContent = t('Could not delete the comment. Refresh the page and try again.');
        }
      }
    });
    form.addEventListener('submit', event => { event.preventDefault(); void send(); });
    input.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void send(); } });
    referralButton?.addEventListener('click', () => showReferralWindow(flowId, email, comment => {
      const comments = [...(applicantCommentsCache.get(key) || []), comment];
      applicantCommentsCache.set(key, comments);
      if (list.isConnected) { paint(comments); list.lastElementChild?.scrollIntoView({ block: 'nearest' }); }
    }));
  }
  // "Add referral": a small window on top of the candidate's panel with the referrer's name (required) and e-mail (optional).
  function showReferralWindow(flowId, email, onAdded) {
    setLayer('<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">' + t('Referral') + '</div><h2>' + t('Add referral') + '</h2><p>' + t('Who referred this candidate? It shows in the team comments and on the card.') + '</p></div><button type="button" class="modal-x" data-close aria-label="' + t('Close') + '">×</button></div>'
      + '<form id="referral-form" novalidate><div class="field-group"><label for="referral-name">' + t('Name') + '</label><input class="text-input" id="referral-name" type="text" maxlength="200" autocomplete="off"></div>'
      + '<div class="field-group"><label for="referral-email">' + t('E-mail (optional)') + '</label><input class="text-input" id="referral-email" type="text" inputmode="email" maxlength="254" autocomplete="off" spellcheck="false"></div>'
      + '<div class="auth-error" id="referral-error" role="alert" hidden></div>'
      + '<div class="modal-actions"><button class="btn modal-action-start" type="button" data-close>' + t('Cancel') + '</button><button class="btn btn-primary" type="submit" id="referral-save">' + t('Add referral') + '</button></div></form>');
    const layer = modalRoot.querySelector('#modal-layer');
    const nameInput = layer.querySelector('#referral-name'), emailInput = layer.querySelector('#referral-email');
    const error = layer.querySelector('#referral-error'), save = layer.querySelector('#referral-save');
    nameInput.focus();
    layer.querySelector('#referral-form').addEventListener('submit', async event => {
      event.preventDefault();
      error.hidden = true;
      save.disabled = true; save.textContent = t('Saving…');
      try {
        const comment = await window.PathwayBackend.addApplicantReferral(flowId, email, nameInput.value, emailInput.value);
        closeLayer();
        onAdded(comment);
      } catch (failure) {
        error.textContent = failure.message || t('Could not add the referral. Please try again.');
        error.hidden = false;
        save.disabled = false; save.textContent = t('Add referral');
      }
    });
  }
  // The candidate's data tools: export everything about them (CSV), or delete them for good (needs a second click).
  function mountCandidateDeletion(host, flowId, person, group, jobTitle) {
    const row = host.querySelector('#applicant-delete-row');
    if (!row) return;
    const applicationCount = group.count;
    const email = String(person.candidate_email || '').trim().toLowerCase();
    const showButtons = () => {
      row.innerHTML = '<div class="applicant-row-actions"><button type="button" class="applicant-export-link" id="export-candidate">' + t('Export data') + '</button><button type="button" class="applicant-delete-link" id="delete-candidate">' + t('Delete candidate') + '</button><span class="applicant-rejection-slot" id="rejection-slot"></span></div>';
      row.querySelector('#delete-candidate').addEventListener('click', showConfirm);
      void paintRejection();
      row.querySelector('#export-candidate').addEventListener('click', async event => {
        const button = event.currentTarget;
        if (button.disabled) return;
        button.disabled = true; button.textContent = t('Preparing…');
        try {
          // The AI interview is read live (it is kept by Witcher). If it cannot be read, the export still downloads but says so,
          // so nobody takes an export without the interview for a complete one.
          let interview = null;
          let interviewMissing = false;
          try {
            const [rows, status] = await Promise.all([
              window.PathwayBackend.listAiInterviews(workspace.id, flowId),
              window.PathwayBackend.getAiInterviewStatus(flowId, email, 'export').catch(() => ({ failed: true }))
            ]);
            const mine = rows.filter(item => String(item.email || '').trim().toLowerCase() === email);
            if (mine.length) {
              interviewMissing = Boolean(status.failed) || Boolean(status.liveError);
              interview = { rows: mine, live: status.live || null };
            }
          } catch (interviewError) { interviewMissing = true; }
          const resumeMatches = {};
          try { (await window.PathwayBackend.listResumeMatches(workspace.id, flowId)).forEach(match => { resumeMatches[match.applicantId] = match; }); } catch (_) { group.items.forEach(item => { const known = resumeMatchFor(item.id); if (known) resumeMatches[item.id] = known; }); }
          const ruleMoves = await window.PathwayBackend.getCandidateWorkflowMoves(group.latest.id);
          const csv = candidateDataToCsv({ person, items: group.items.map(item => ({ ...item, status: applicantStageLabel(item.status) })), jobTitle, stage: applicantStageLabel(group.status), exportedAt: new Date().toISOString(), interview, resumeMatches, ruleMoves });
          downloadTextFile('nellio-candidate-data-' + new Date().toISOString().slice(0, 10) + '.csv', csv);
          showToast(interviewMissing ? t('Candidate data downloaded, but the AI interview part could not be loaded. Try the export again to include it.') : t('Candidate data downloaded.'), interviewMissing ? 7000 : 2400);
        } catch (error) {
          showToast(t('Could not prepare the candidate data. Please try again.'));
        } finally { button.disabled = false; button.textContent = t('Export data'); }
      });
    };
    // The rejection e-mail waiting for this candidate (automatic, 24 hours after entering Failed), with a way to cancel it.
    const paintRejection = async () => {
      let pending = null;
      try { pending = (await window.PathwayBackend.listRejectionEmails(workspace.id, flowId)).find(item => item.email === email && item.state === 'pending') || null; } catch (_) { return; }
      const slot = row.querySelector('#rejection-slot');
      if (!slot || !pending) return;
      const when = window.PathwayI18n.formatDate(pending.sendAt, { dateStyle: 'medium', timeStyle: 'short' });
      slot.innerHTML = '<button type="button" class="applicant-delete-link" id="cancel-rejection" title="' + esc(t('The rejection e-mail goes out on {date}.', { date: when })) + '">' + t('Cancel rejection e-mail') + '</button>';
      slot.querySelector('#cancel-rejection').addEventListener('click', async event => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          await window.PathwayBackend.cancelRejectionEmails([pending.id]);
          slot.innerHTML = '<span class="applicant-rejection-done">' + t('Rejection e-mail cancelled.') + '</span>';
        } catch (error) { button.disabled = false; showToast(error.message || t('Please try again.')); }
      });
    };
    const showConfirm = () => {
      const removes = (applicationCount > 1 ? t('all {count} of their applications', { count: applicationCount }) : t('their application'))
        + (aiInterviewFor(flowId, email) ? t(', the resume file, their AI interview (answers, evaluation and impression) and the team comments about them') : t(', the resume file and the team comments about them'));
      row.innerHTML = '<div class="applicant-delete-confirm" role="alertdialog" aria-label="' + t('Delete this candidate') + '"><p><strong>' + t('Delete {name} permanently?', { name: esc(person.candidate_name) }) + '</strong> ' + t('This removes {what}. This cannot be undone.', { what: removes }) + '</p><div class="applicant-delete-actions"><button type="button" class="btn btn-sm btn-danger" id="confirm-delete-candidate">' + t('Yes, delete') + '</button><button type="button" class="btn btn-sm" id="cancel-delete-candidate">' + t('Cancel') + '</button><span class="applicant-delete-status" id="delete-candidate-status" role="status" aria-live="polite"></span></div></div>';
      row.querySelector('#cancel-delete-candidate').addEventListener('click', showButtons);
      row.querySelector('#confirm-delete-candidate').addEventListener('click', async event => {
        const button = event.currentTarget, status = row.querySelector('#delete-candidate-status');
        button.disabled = true; row.querySelector('#cancel-delete-candidate').disabled = true; status.textContent = t('Deleting…');
        try {
          await window.PathwayBackend.deleteCandidate(flowId, email);
          applicants = applicants.filter(item => !(item.flow_id === flowId && String(item.candidate_email || '').trim().toLowerCase() === email));
          applicantCommentsCache.delete(flowId + '|' + email);
          closeModal(); renderApplicantBoard(); showToast(t('Candidate deleted.'));
        } catch (error) {
          status.textContent = error.message || t('Could not delete the candidate. Please try again.');
          button.disabled = false; row.querySelector('#cancel-delete-candidate').disabled = false;
        }
      });
    };
    showButtons();
  }
  // Logs tab of the candidate panel: everything that happened to the candidate, newest first (applications, moves between stages with who made
  // them, and the AI interview). Moves made before the "who" was recorded show no name.
  async function mountApplicantLogs(host, group) {
    if (!host) return;
    const I18N = window.PathwayI18n;
    host.innerHTML = `<p class="applicant-logs-empty">${t('Loading the history…')}</p>`;
    try {
      const [history, , ruleMoves] = await Promise.all([window.PathwayBackend.listApplicantHistory(group.items.map(item => item.id)), refreshPeople(), window.PathwayBackend.getCandidateWorkflowMoves(group.latest.id).catch(() => [])]);
      if (!host.isConnected) return;
      const events = [];
      group.items.forEach(item => events.push({ at: item.submitted_at, tone: 'start', title: t('Application submitted'), detail: '' }));
      const seen = new Set(); // moving a candidate writes one entry per application: show it once
      history.forEach(entry => {
        const key = [entry.changedAt, entry.kind, entry.from, entry.to].join('|');
        if (seen.has(key)) return;
        seen.add(key);
        if (entry.kind === 'moved') {
          const parts = [];
          if (entry.from) parts.push(t('From {stage}', { stage: esc(reportStageLabel(entry.from)) }));
          if (entry.changedBy) {
            const person = people.find(item => item.userId === entry.changedBy);
            parts.push(t('By {name}', { name: esc(person ? personLabel(person) : t('a former team member')) }));
          }
          // A rule and the move it made are written together, so they carry the same time.
          const byRule = ruleMoves.find(move => move.from === entry.from && move.to === entry.to && Math.abs(new Date(move.at) - new Date(entry.changedAt)) < 2000);
          if (byRule) parts.push(t('By the workflow rule: {rule}', { rule: esc(wfRuleText(byRule.rule)) }));
          events.push({ at: entry.changedAt, tone: 'move', title: t('Moved to {stage}', { stage: esc(reportStageLabel(entry.to)) }), detail: parts.join(' · ') });
        } else if (entry.kind === 'submitted' && entry.to === 'failed') {
          const reason = (group.items.find(item => item.id === entry.applicantId) || {}).auto_fail_reason || '';
          events.push({ at: entry.changedAt, tone: 'fail', title: t('Failed automatically when applying'), detail: reason ? esc(autoFailReasonText(reason)) : '' });
        }
      });
      // The human interviews of this candidate: every line of their history, with who did it when it was a team member (owner decision, 2026-11-24).
      try {
        const wanted = String(group.latest.candidate_email || '').trim().toLowerCase();
        const rounds = (await window.PathwayBackend.listCandidateInterviews(workspace.id, group.latest.flow_id)).filter(row => row.email === wanted);
        const lists = await Promise.all(rounds.map(row => window.PathwayBackend.listCandidateInterviewEvents(row.id).catch(() => [])));
        const labels = INTERVIEW_EVENT_LABEL();
        lists.flat().forEach(item => {
          const person = item.actorUserId ? people.find(entry => entry.userId === item.actorUserId) : null;
          const by = item.actorUserId ? t('By {name}', { name: esc(person ? personLabel(person) : t('a former team member')) }) : '';
          events.push({ at: item.createdAt, tone: 'interview', title: esc(labels[item.kind] || item.kind), detail: by });
        });
      } catch (error) { /* the rest of the history is still shown */ }
      // The culture fit test: every line of its history (a resend says who did it).
      try {
        const wanted = String(group.latest.candidate_email || '').trim().toLowerCase();
        const tests = (await window.PathwayBackend.listCultureTests(workspace.id, group.latest.flow_id)).filter(row => row.email === wanted);
        const lines = tests.length ? await window.PathwayBackend.listCultureTestEvents(tests.map(row => row.id)) : [];
        const labels = CULTURE_EVENT_LABEL();
        lines.forEach(item => {
          const person = item.actorUserId ? people.find(entry => entry.userId === item.actorUserId) : null;
          const by = item.actorUserId ? t('By {name}', { name: esc(person ? personLabel(person) : t('a former team member')) }) : '';
          const test = tests.find(row => row.id === item.testId);
          const level = (item.kind === 'completed' || item.kind === 'reused') && test && CULTURE_LEVEL()[test.fitLevel] ? esc(CULTURE_LEVEL()[test.fitLevel][0]) : '';
          const reason = item.kind === 'blocked' && item.data && CULTURE_BLOCKED_TEXT()[item.data.reason] ? esc(CULTURE_BLOCKED_TEXT()[item.data.reason]) : '';
          events.push({ at: item.createdAt, tone: 'interview', title: esc(labels[item.kind] || item.kind), detail: [level, reason, by].filter(Boolean).join(' · ') });
        });
      } catch (error) { /* the rest of the history is still shown */ }
      // The behavioral profile test: every line of its history (a resend says who did it).
      try {
        const wanted = String(group.latest.candidate_email || '').trim().toLowerCase();
        const tests = (await window.PathwayBackend.listBehaviorTests(workspace.id, group.latest.flow_id)).filter(row => row.email === wanted);
        const lines = tests.length ? await window.PathwayBackend.listBehaviorTestEvents(tests.map(row => row.id)) : [];
        const labels = BEHAVIOR_EVENT_LABEL();
        lines.forEach(item => {
          const person = item.actorUserId ? people.find(entry => entry.userId === item.actorUserId) : null;
          const by = item.actorUserId ? t('By {name}', { name: esc(person ? personLabel(person) : t('a former team member')) }) : '';
          const reason = item.kind === 'blocked' && item.data && BEHAVIOR_BLOCKED_TEXT()[item.data.reason] ? esc(BEHAVIOR_BLOCKED_TEXT()[item.data.reason]) : '';
          events.push({ at: item.createdAt, tone: 'interview', title: esc(labels[item.kind] || item.kind), detail: [reason, by].filter(Boolean).join(' · ') });
        });
      } catch (error) { /* the rest of the history is still shown */ }
      // The automatic rejection e-mail: scheduled, sent, cancelled (why, and by whom) or not sent.
      try {
        const wanted = String(group.latest.candidate_email || '').trim().toLowerCase();
        const rows = (await window.PathwayBackend.listRejectionEmails(workspace.id, group.latest.flow_id)).filter(row => row.email === wanted);
        const reasons = { team: t('Cancelled by the team'), left_failed: t('The candidate left Failed'), turned_off: t('The company turned the rejection e-mail off'), not_failed: t('The candidate was no longer in Failed') };
        rows.forEach(row => {
          events.push({ at: row.createdAt, tone: 'fail', title: t('Rejection e-mail scheduled'), detail: esc(t('Goes out on {date}', { date: I18N.formatDate(row.sendAt, { dateStyle: 'medium', timeStyle: 'short' }) })) });
          if (row.state === 'sent') events.push({ at: row.sentAt, tone: 'fail', title: t('Rejection e-mail sent'), detail: '' });
          if (row.state === 'failed') events.push({ at: row.sendAt, tone: 'fail', title: t('Rejection e-mail could not be sent'), detail: '' });
          if (row.state === 'cancelled') {
            const person = row.cancelledBy ? people.find(entry => entry.userId === row.cancelledBy) : null;
            const by = row.cancelledBy && row.cancelReason === 'team' ? t('By {name}', { name: esc(person ? personLabel(person) : t('a former team member')) }) : '';
            events.push({ at: row.cancelledAt || row.sendAt, tone: 'fail', title: t('Rejection e-mail cancelled'), detail: [esc(reasons[row.cancelReason] || ''), by].filter(Boolean).join(' · ') });
          }
        });
      } catch (error) { /* the rest of the history is still shown */ }
      if (!host.isConnected) return;
      const ai = aiInterviewFor(group.latest.flow_id, group.latest.candidate_email);
      if (ai) {
        const label = state => t(aiInterviewTag({ state })[0]);
        if (['invited', 'in_progress', 'completed', 'abandoned', 'expired'].includes(ai.state) && ai.sendAt) events.push({ at: ai.sendAt, tone: 'ai', title: label('invited'), detail: '' });
        if (ai.state === 'completed') events.push({ at: ai.completedAt || ai.updatedAt, tone: 'ai', title: label('completed'), detail: AI_IMPRESSION_LABELS[ai.impression] ? esc(t(AI_IMPRESSION_LABELS[ai.impression])) : '' });
        else if (['in_progress', 'abandoned', 'expired', 'cancelled', 'failed'].includes(ai.state)) events.push({ at: ai.updatedAt, tone: 'ai', title: label(ai.state), detail: '' });
      }
      // The AI resume analysis: when it was done and, for one asked again by a person, by whom (only the latest analysis is kept).
      group.items.forEach(item => {
        const match = resumeMatchFor(item.id);
        if (!match || !match.evaluatedAt || match.state === 'pending') return;
        const look = resumeMatchLook(match, false);
        const by = match.requestedBy ? t('By {name}', { name: esc((people.find(person => person.userId === match.requestedBy) && personLabel(people.find(person => person.userId === match.requestedBy))) || t('a former team member')) }) : '';
        events.push({ at: match.evaluatedAt, tone: 'ai', title: match.requestedBy ? t('Resume analyzed again') : t('Resume analyzed'), detail: [look ? esc(look[0]) : '', by].filter(Boolean).join(' · ') });
      });
      const time = event => { const value = Date.parse(event.at); return Number.isNaN(value) ? 0 : value; };
      events.sort((a, b) => time(b) - time(a));
      host.innerHTML = `<p class="applicant-logs-intro">${t('Everything that happened to this candidate, newest first.')}</p><ol class="log-timeline">${events.map(event => `<li class="log-item is-${event.tone}"><span class="log-dot" aria-hidden="true"></span><div class="log-body"><strong>${event.title}</strong>${event.detail ? `<span class="log-detail">${event.detail}</span>` : ''}<time datetime="${esc(event.at || '')}">${event.at ? esc(I18N.formatDate(event.at, { dateStyle: 'medium', timeStyle: 'short' })) : ''}</time></div></li>`).join('')}</ol>`;
    } catch (error) {
      if (host.isConnected) host.innerHTML = `<p class="applicant-logs-empty">${t('The history could not be loaded.')}</p>`;
    }
  }
  function showApplicantDetails(id, tabIndex = 0) {
    const group = C.groupApplicants(applicants).find(item => item.items.some(member => member.id === id));
    if (!group) return;
    const tab = Math.min(Math.max(Number(tabIndex) || 0, 0), group.count - 1);
    const applicant = group.items[tab];
    const person = group.latest;
    const I18N = window.PathwayI18n;
    const tabLabel = (member, index) => `${index === 0 ? t('Latest') + ' · ' : ''}${I18N.formatDate(member.submitted_at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
    // Stored in English (country, pronouns); shown in the interface language.
    const G = window.PathwayGeo;
    const infoValue = (key, value) => key === 'country' && G ? G.countryLabel(value, I18N.language) : key === 'pronouns' ? t(String(value)) : value;
    const tabs = group.count > 1
      ? `<div class="applicant-tabs" role="tablist" aria-label="${t('Applications from this candidate')}">${group.items.map((member, index) => `<button class="applicant-tab" type="button" role="tab" aria-selected="${index === tab}" data-tab="${index}">${esc(tabLabel(member, index))}</button>`).join('')}</div>`
      : '';
    const flow = flows.find(item => item.cloudId === applicant.flow_id) || applicantFlowLabels.find(item => item.cloudId === applicant.flow_id);
    const applicantSubtitle = [flow?.companyName ? t('applying for {company}', { company: flow.companyName }) : '', group.count > 1 ? t('Applied {count} times', { count: group.count }) : ''].filter(Boolean).join(' · ');
    const detailFields = Object.entries(applicant.candidate_info || {}).filter(([, value]) => value !== null && value !== '' && value !== undefined);
    const answers = Array.isArray(applicant.responses) ? applicant.responses : [];
    const isPdf = applicant.resume_content_type === 'application/pdf';
    const filename = applicant.resume_filename || 'resume';
    // Why the system moved this candidate to Failed (only while the candidate is still in Failed).
    const autoFailReason = group.status === 'failed' ? (group.items.find(item => item.auto_fail_reason) || {}).auto_fail_reason || '' : '';
    const statusOptions = visibleApplicantStages().map(stage => `<option value="${esc(stage.key)}" ${group.status === stage.key ? 'selected' : ''}>${esc(stage.label)}</option>`).join('');
    // The AI Interview tab (next to Resume) exists only for a candidate who has an interview.
    const aiRow = aiInterviewFor(applicant.flow_id, person.candidate_email);
    // The Interview tab (human interview) exists for a candidate who has one: waiting to be scheduled, in play, or from an earlier round.
    const interviewRow = interviewFor(applicant.flow_id, person.candidate_email);
    // The Resume analysis tab: for an application that has an analysis, or when the workspace may ask for one.
    const matchRow = resumeMatchFor(applicant.id);
    const matchTab = Boolean(matchRow) || !workspaceIsFree();
    // The Culture fit tab: for a candidate who has a culture fit test (sent, blocked, done or from before).
    const cultureRow = cultureFor(applicant.flow_id, person.candidate_email) || (group.status === 'team_fit' ? { state: 'pending' } : null);
    // The Behavioral tab: same rule.
    const behaviorRow = behaviorFor(applicant.flow_id, person.candidate_email) || (group.status === 'behavioral' ? { state: 'pending' } : null);
    // The tab bar is always there (just "Resume" when there is no AI interview), because it also holds the close button of the panel on wide screens.
    const rightTabs = `<div class="applicant-right-bar${aiRow || matchTab ? ' has-ai' : ''}"><div class="applicant-right-tabs" role="tablist" aria-label="${aiRow ? t('Resume and AI interview') : t('Resume')}"><button class="applicant-tab" type="button" role="tab" aria-selected="true" data-right-tab="resume">${t('Resume')}</button>${matchTab ? `<button class="applicant-tab" type="button" role="tab" aria-selected="false" data-right-tab="match">${t('Resume analysis')}</button>` : ''}${aiRow ? `<button class="applicant-tab" type="button" role="tab" aria-selected="false" data-right-tab="ai">${t('AI Interview')}</button>` : ''}${interviewRow ? `<button class="applicant-tab" type="button" role="tab" aria-selected="false" data-right-tab="interview">${t('Interview')}</button>` : ''}${cultureRow ? `<button class="applicant-tab" type="button" role="tab" aria-selected="false" data-right-tab="culture">${t('Culture fit')}</button>` : ''}${behaviorRow ? `<button class="applicant-tab" type="button" role="tab" aria-selected="false" data-right-tab="behavior">${t('Behavioral')}</button>` : ''}<button class="applicant-tab" type="button" role="tab" aria-selected="false" data-right-tab="logs">${t('Logs')}</button></div><button class="modal-x applicant-right-close" data-close aria-label="${t('Close applicant details')}">×</button></div>`;
    const aiPane = aiRow ? `<div class="applicant-right-pane is-hidden" data-right-pane="ai"><section class="applicant-ai-panel" id="applicant-ai-panel" aria-label="${t('AI interview')}"><div class="applicant-ai-loading">${t('Loading the interview…')}</div></section></div>` : '';
    const interviewPane = interviewRow ? `<div class="applicant-right-pane is-hidden" data-right-pane="interview"><section class="applicant-ai-panel" id="applicant-interview-panel" aria-label="${t('Interview')}"><div class="applicant-ai-loading">${t('Loading the interview…')}</div></section></div>` : '';
    const matchPane = matchTab ? `<div class="applicant-right-pane is-hidden" data-right-pane="match"><section class="applicant-ai-panel" id="applicant-match-panel" aria-label="${t('Resume analysis')}"></section></div>` : '';
    const culturePane = cultureRow ? `<div class="applicant-right-pane is-hidden" data-right-pane="culture"><section class="applicant-ai-panel" id="applicant-culture-panel" aria-label="${t('Culture fit')}"></section></div>` : '';
    const behaviorPane = behaviorRow ? `<div class="applicant-right-pane is-hidden" data-right-pane="behavior"><section class="applicant-ai-panel" id="applicant-behavior-panel" aria-label="${t('Behavioral profile')}"></section></div>` : '';
    const logsPane = `<div class="applicant-right-pane is-hidden" data-right-pane="logs"><section class="applicant-logs-panel" id="applicant-logs-panel" aria-label="${t('Logs')}"></section></div>`;

    setModal(`<div class="applicant-review-layout" data-detail-applicant="${esc(person.id)}" data-detail-tab="${tab}">
      <section class="applicant-review-left" aria-label="${t('Applicant details')}">
        <header class="modal-head applicant-detail-head">
          <div class="applicant-detail-title"><div class="applicant-avatar" aria-hidden="true">${esc(initials(person.candidate_name))}</div><div><div class="eyebrow" style="margin-bottom:5px">${esc(flow?.jobTitle || t('Application'))}</div><h2>${esc(person.candidate_name)}</h2>${applicantSubtitle ? `<div class="muted">${esc(applicantSubtitle)}</div>` : ''}</div></div>
          <button class="modal-x" data-close aria-label="${t('Close applicant details')}">×</button>
        </header>
        ${tabs}
        <div class="applicant-review-content">
          <section class="applicant-detail-section applicant-detail-actions-section"><div class="applicant-detail-actions">
            <label class="applicant-info-item"><span>${t('Hiring stage')}</span><select class="applicant-status-select" id="applicant-status-select"${workspaceIsFree() ? ` disabled title="${t('Upgrade your plan to move candidates between stages.')}"` : ''}>${statusOptions}</select>${group.count > 1 ? `<small class="applicant-stage-note">${t('Applies to all {count} applications', { count: group.count })}</small>` : ''}</label>${interviewRecommended(interviewRow) ? recommendSeal(true) : ''}${resumeMatchLook(matchRow, false) ? `<button type="button" class="match-chip-button" id="open-match-tab" aria-label="${t('Open the resume analysis')}">${resumeMatchChip(matchRow, false)}</button>` : ''}${autoFailReason ? `<p class="applicant-autofail-note"><strong>${t('Moved to Failed automatically:')}</strong> ${esc(autoFailReasonText(autoFailReason))}</p>` : ''}
          </div></section>
          <section class="applicant-detail-section"><h3>${t('Candidate details')}</h3><div class="applicant-info-grid"><div class="applicant-info-item"><span>${t('Full name')}</span><strong>${esc(applicant.candidate_name)}</strong></div><div class="applicant-info-item"><span>${t('Email address')}</span><a href="mailto:${esc(applicant.candidate_email)}">${esc(applicant.candidate_email)}</a></div>${detailFields.map(([key, value]) => `<div class="applicant-info-item"><span>${esc(t(C.infoFieldLabel(key)))}</span><strong>${esc(infoValue(key, value))}</strong></div>`).join('')}</div></section>
          <section class="applicant-detail-section"><h3>${t('Application answers')} · ${answers.length}</h3>${answers.length ? answers.map((answer, index) => `<div class="applicant-answer"><strong>${index + 1}. ${esc(answer.question || t('Application question'))}</strong><p>${esc(Array.isArray(answer.answer) ? answer.answer.join(', ') : answer.answer)}</p></div>`).join('') : `<div class="board-empty">${t('No written answers were submitted for this flow.')}</div>`}</section>
          <section class="applicant-detail-section"><h3>${t('Application record')}</h3><div class="applicant-info-grid"><div class="applicant-info-item"><span>${t('Submitted')}</span><strong>${esc(I18N.formatDate(applicant.submitted_at, { dateStyle: 'medium', timeStyle: 'short' }))}</strong></div><div class="applicant-info-item"><span>${t('Privacy notice')}</span><strong>${esc(applicant.privacy_notice_version || t('Recorded'))}</strong></div><div class="applicant-info-item applicant-responsible-item"><span>${t('Responsible')}</span><button type="button" class="applicant-responsible-trigger" id="applicant-responsible" aria-describedby="applicant-responsible-tip">${esc(flowResponsiblesCache.has(applicant.flow_id) ? flowResponsiblesText(flowResponsiblesCache.get(applicant.flow_id)) : t('Loading…'))}</button><div class="applicant-tooltip" id="applicant-responsible-tip" role="tooltip" hidden>${t('These are the people responsible for this job. To change them, edit the job details.')}</div></div></div></section>
          <section class="applicant-detail-section applicant-comments" aria-labelledby="applicant-comments-heading"><h3 id="applicant-comments-heading">${t('Team comments')}</h3><div class="comment-list" id="applicant-comment-list" aria-live="polite"><p class="comment-empty">${t('Loading comments…')}</p></div><form class="comment-form" id="applicant-comment-form" novalidate><label class="visually-hidden" for="applicant-comment-input">${t('Add a comment')}</label><textarea class="text-area" id="applicant-comment-input" maxlength="2000" rows="3" placeholder="${t('Write a comment for your team… Type @ to mention someone.')}"></textarea><div class="mention-menu" id="applicant-mention-menu" role="listbox" aria-label="${t('Mention a teammate')}" hidden></div><div class="comment-form-actions"><span class="comment-form-start"><button type="button" class="applicant-export-link" id="applicant-referral-add" hidden>${t('Add referral')}</button><span class="comment-status" id="applicant-comment-status" role="status" aria-live="polite"></span></span><button class="btn btn-primary btn-sm" type="submit" id="applicant-comment-submit">${t('Add comment')}</button></div></form></section>
          <section class="applicant-delete-row" id="applicant-delete-row"></section>
        </div>
        <div class="applicant-mobile-bar"><button class="btn" id="mobile-open-logs" type="button">${t('Logs')}</button>${isPdf ? `<button class="btn" id="mobile-preview-resume" type="button">▧ &nbsp;${t('Preview resume')}</button>` : ''}${matchTab ? `<button class="btn" id="mobile-open-match" type="button">${t('Resume analysis')}</button>` : ''}${aiRow ? `<button class="btn" id="mobile-open-ai" type="button">${t('AI Interview')}</button>` : ''}${interviewRow ? `<button class="btn" id="mobile-open-interview" type="button">${t('Interview')}</button>` : ''}${cultureRow ? `<button class="btn" id="mobile-open-culture" type="button">${t('Culture fit')}</button>` : ''}${behaviorRow ? `<button class="btn" id="mobile-open-behavior" type="button">${t('Behavioral')}</button>` : ''}<button class="btn js-download-resume" type="button">↓ &nbsp;${t('Download resume')}</button></div>
      </section>
      <aside class="applicant-review-right" aria-label="${aiRow ? t('Resume preview and AI interview') : t('Resume preview')}">
        ${rightTabs}
        <div class="applicant-right-body"><div class="applicant-right-pane" data-right-pane="resume">
        <div class="applicant-preview-empty" id="applicant-preview-empty"><span class="applicant-preview-icon">▧</span><h3>${isPdf ? t('Resume preview') : t('Preview unavailable')}</h3>${isPdf ? `<button class="btn applicant-resume-button" id="preview-applicant-resume" type="button">▧ &nbsp;${t('Preview resume')}</button>` : `<p>${t('This file type cannot be previewed in the browser. Download the resume to open it.')}</p><button class="btn applicant-resume-button js-download-resume" type="button">↓ &nbsp;${t('Download resume')}</button>`}</div>
        <section class="applicant-resume-preview is-hidden" id="applicant-resume-preview" aria-label="${t('PDF resume preview')}">
          <div class="applicant-resume-preview-head"><div><span class="eyebrow">${t('Private document')}</span><strong title="${esc(filename)}">${esc(filename)}</strong></div><div class="applicant-resume-preview-actions"><button class="btn btn-sm js-download-resume" type="button">↓ &nbsp;${t('Download resume')}</button><button class="btn btn-sm" id="close-applicant-resume-preview" type="button">${t('Close preview')}</button></div></div>
          <iframe id="applicant-resume-frame" title="${t('PDF preview of {file}', { file: esc(filename) })}" loading="lazy" referrerpolicy="no-referrer"></iframe>
          <div class="applicant-pdf-pages" id="applicant-pdf-pages" role="document" aria-label="${t('PDF preview of {file}', { file: esc(filename) })}" hidden></div>
        </section>
        </div>${matchPane}${aiPane}${interviewPane}${culturePane}${behaviorPane}${logsPane}</div>
      </aside>
    </div>`);

    mountApplicantComments(modalRoot, applicant.flow_id, person.candidate_email);
    mountCandidateDeletion(modalRoot, applicant.flow_id, person, group, flow?.jobTitle || '');
    const responsibleNode = modalRoot.querySelector('#applicant-responsible');
    if (responsibleNode) bindInfoTooltip(responsibleNode, modalRoot.querySelector('#applicant-responsible-tip'));
    if (responsibleNode && !flowResponsiblesCache.has(applicant.flow_id)) {
      window.PathwayBackend.getFlowResponsibles(applicant.flow_id)
        .then(result => { flowResponsiblesCache.set(applicant.flow_id, result); if (responsibleNode.isConnected) responsibleNode.textContent = flowResponsiblesText(result); })
        .catch(() => { responsibleNode.closest('.applicant-responsible-item')?.remove(); });
    }
    modalRoot.querySelector('#applicant-status-select').addEventListener('change', event => { void moveApplicant(applicant.id, event.target.value); });
    // Right-hand tabs (only when the candidate has an AI interview): Resume or AI Interview. The interview is loaded the first time its tab opens.
    const showRightPane = name => {
      modalRoot.querySelectorAll('[data-right-pane]').forEach(pane => pane.classList.toggle('is-hidden', pane.dataset.rightPane !== name));
      modalRoot.querySelectorAll('[data-right-tab]').forEach(button => button.setAttribute('aria-selected', String(button.dataset.rightTab === name)));
    };
    let aiPanelMounted = false;
    const openAiTab = () => {
      showRightPane('ai');
      modalRoot.querySelector('.applicant-review-layout')?.classList.add('is-previewing'); // on phones the right side is only shown when asked for
      if (aiPanelMounted) return;
      aiPanelMounted = true;
      const notice = aiNotifs.find(item => item.flowId === applicant.flow_id && String(item.candidateEmail || '').trim().toLowerCase() === String(person.candidate_email || '').trim().toLowerCase());
      if (notice) { aiNotifs = aiNotifs.filter(item => item !== notice); paintNotifications(); window.PathwayBackend.markAiInterviewNoticeSeen(notice.id).catch(() => {}); }
      mountAiInterviewPanel(modalRoot.querySelector('#applicant-ai-panel'), applicant.flow_id, person.candidate_email, {
        getStage: () => (C.groupApplicants(applicants).find(item => item.items.some(member => member.id === applicant.id)) || {}).status,
        canMove: () => visibleApplicantStages().some(item => item.key === 'ai_interview'),
        moveTo: () => moveApplicant(applicant.id, 'ai_interview')
      });
    };
    let interviewPanelMounted = false;
    const openInterviewTab = () => {
      showRightPane('interview');
      modalRoot.querySelector('.applicant-review-layout')?.classList.add('is-previewing');
      if (interviewPanelMounted) return;
      interviewPanelMounted = true;
      const notice = interviewNotifs.find(item => item.flowId === applicant.flow_id && String(item.candidateEmail || '').trim().toLowerCase() === String(person.candidate_email || '').trim().toLowerCase());
      if (notice) { interviewNotifs = interviewNotifs.filter(item => item !== notice); paintNotifications(); window.PathwayBackend.markCandidateInterviewNoticeSeen(notice.id).catch(() => {}); }
      mountInterviewPanel(modalRoot.querySelector('#applicant-interview-panel'), applicant.flow_id, person.candidate_email, {
        getStage: () => (C.groupApplicants(applicants).find(item => item.items.some(member => member.id === applicant.id)) || {}).status,
        close: () => showRightPane('resume')
      });
    };
    let matchMounted = false;
    const openMatchTab = () => {
      showRightPane('match');
      modalRoot.querySelector('.applicant-review-layout')?.classList.add('is-previewing');
      if (matchMounted) return;
      matchMounted = true;
      // The chip next to the hiring stage follows what the tab shows (a new analysis appears there at once).
      mountResumeMatchPanel(modalRoot.querySelector('#applicant-match-panel'), applicant, match => {
        const holder = modalRoot.querySelector('.applicant-detail-actions');
        if (!holder) return;
        let chip = holder.querySelector('#open-match-tab');
        const html = resumeMatchLook(match, false) ? resumeMatchChip(match, false) : '';
        if (!html) { chip?.remove(); return; }
        if (!chip) {
          chip = document.createElement('button');
          chip.type = 'button'; chip.className = 'match-chip-button'; chip.id = 'open-match-tab'; chip.setAttribute('aria-label', t('Open the resume analysis'));
          chip.addEventListener('click', openMatchTab);
          holder.insertBefore(chip, holder.querySelector('.applicant-autofail-note'));
        }
        chip.innerHTML = html;
      });
    };
    let cultureMounted = false;
    const openCultureTab = () => {
      showRightPane('culture');
      modalRoot.querySelector('.applicant-review-layout')?.classList.add('is-previewing');
      if (cultureMounted) return;
      cultureMounted = true;
      const notice = cultureNotifs.find(item => item.flowId === applicant.flow_id && String(item.candidateEmail || '').trim().toLowerCase() === String(person.candidate_email || '').trim().toLowerCase());
      if (notice) { cultureNotifs = cultureNotifs.filter(item => item !== notice); paintNotifications(); window.PathwayBackend.markCultureTestNoticeSeen(notice.id).catch(() => {}); }
      mountCulturePanel(modalRoot.querySelector('#applicant-culture-panel'), applicant.flow_id, person.candidate_email, group.status === 'team_fit');
    };
    let behaviorMounted = false;
    const openBehaviorTab = () => {
      showRightPane('behavior');
      modalRoot.querySelector('.applicant-review-layout')?.classList.add('is-previewing');
      if (behaviorMounted) return;
      behaviorMounted = true;
      const notice = behaviorNotifs.find(item => item.flowId === applicant.flow_id && String(item.candidateEmail || '').trim().toLowerCase() === String(person.candidate_email || '').trim().toLowerCase());
      if (notice) { behaviorNotifs = behaviorNotifs.filter(item => item !== notice); paintNotifications(); window.PathwayBackend.markBehaviorTestNoticeSeen(notice.id).catch(() => {}); }
      mountBehaviorPanel(modalRoot.querySelector('#applicant-behavior-panel'), applicant.flow_id, person.candidate_email, group.status === 'behavioral');
    };
    let logsMounted = false;
    const openLogsTab = () => {
      showRightPane('logs');
      modalRoot.querySelector('.applicant-review-layout')?.classList.add('is-previewing');
      if (logsMounted) return;
      logsMounted = true;
      void mountApplicantLogs(modalRoot.querySelector('#applicant-logs-panel'), group);
    };
    modalRoot.querySelectorAll('[data-right-tab]').forEach(button => button.addEventListener('click', () => { if (button.dataset.rightTab === 'match') openMatchTab(); else if (button.dataset.rightTab === 'ai') openAiTab(); else if (button.dataset.rightTab === 'interview') openInterviewTab(); else if (button.dataset.rightTab === 'culture') openCultureTab(); else if (button.dataset.rightTab === 'behavior') openBehaviorTab(); else if (button.dataset.rightTab === 'logs') openLogsTab(); else showRightPane('resume'); }));
    modalRoot.querySelector('#mobile-open-logs')?.addEventListener('click', openLogsTab);
    modalRoot.querySelector('#mobile-open-ai')?.addEventListener('click', openAiTab);
    modalRoot.querySelector('#mobile-open-match')?.addEventListener('click', openMatchTab);
    modalRoot.querySelector('#open-match-tab')?.addEventListener('click', openMatchTab);
    modalRoot.querySelector('#mobile-open-interview')?.addEventListener('click', openInterviewTab);
    modalRoot.querySelector('#mobile-open-culture')?.addEventListener('click', openCultureTab);
    modalRoot.querySelector('#mobile-open-behavior')?.addEventListener('click', openBehaviorTab);
    if (cultureRow && pendingOpenCultureTab) { pendingOpenCultureTab = false; openCultureTab(); }
    if (behaviorRow && pendingOpenBehaviorTab) { pendingOpenBehaviorTab = false; openBehaviorTab(); }
    if (interviewRow && pendingOpenInterviewTab) { pendingOpenInterviewTab = false; openInterviewTab(); }
    if (aiRow && pendingOpenAiTab) { pendingOpenAiTab = false; openAiTab(); }
    modalRoot.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => showApplicantDetails(person.id, Number(button.dataset.tab))));
    const previewButton = modalRoot.querySelector('#preview-applicant-resume');
    const previewPanel = modalRoot.querySelector('#applicant-resume-preview');
    const previewFrame = modalRoot.querySelector('#applicant-resume-frame');
    const pdfPages = modalRoot.querySelector('#applicant-pdf-pages');
    const previewPlaceholder = modalRoot.querySelector('#applicant-preview-empty');
    const reviewLayout = modalRoot.querySelector('.applicant-review-layout');
    const mobilePreviewButton = modalRoot.querySelector('#mobile-preview-resume');
    const phoneLayout = window.matchMedia('(max-width: 760px)').matches;
    const closePreview = () => {
      previewPanel.classList.add('is-hidden');
      previewPlaceholder.classList.remove('is-hidden');
      reviewLayout.classList.remove('is-previewing');
      previewFrame.removeAttribute('src');
      pdfPages.hidden = true; pdfPages.textContent = '';
    };
    const loadPreview = async (trigger = previewButton) => {
      if (!trigger) return;
      // The resume may already be open (it stays open while the person looks at the AI interview): just bring it back to the front, on phones too.
      if (!previewPanel.classList.contains('is-hidden')) { reviewLayout.classList.add('is-previewing'); return; }
      trigger.disabled = true; trigger.textContent = t('Preparing preview…');
      try {
        if (needsDrawnPdf()) {
          const blob = await window.PathwayBackend.downloadApplicantResume(applicant.resume_path);
          previewFrame.hidden = true; pdfPages.hidden = false; pdfPages.textContent = t('Loading the resume…');
          previewPlaceholder.classList.add('is-hidden');
          previewPanel.classList.remove('is-hidden');
          reviewLayout.classList.add('is-previewing');
          try { await drawPdfPages(pdfPages, blob); }
          catch (drawError) { pdfPages.textContent = t('This resume could not be displayed here. Use Download resume to open it.'); }
        } else {
          const url = await window.PathwayBackend.getApplicantResumeUrl(applicant.resume_path);
          previewFrame.hidden = false; pdfPages.hidden = true;
          previewFrame.src = url.split('#')[0] + PDF_VIEWER_PARAMS;
          previewPlaceholder.classList.add('is-hidden');
          previewPanel.classList.remove('is-hidden');
          reviewLayout.classList.add('is-previewing');
        }
      } catch (error) { showToast(t('Could not preview resume: {reason}', { reason: error.message || t('please retry') })); }
      finally { if (trigger.isConnected) { trigger.disabled = false; trigger.innerHTML = '▧ &nbsp;' + t('Preview resume'); } }
    };
    // The resume loads by itself on wide screens, which must not pull the person away from the AI Interview tab they asked for.
    previewButton?.addEventListener('click', () => { showRightPane('resume'); void loadPreview(previewButton); });
    mobilePreviewButton?.addEventListener('click', () => { showRightPane('resume'); void loadPreview(mobilePreviewButton); });
    if (previewButton && !phoneLayout) void loadPreview(previewButton);
    modalRoot.querySelector('#close-applicant-resume-preview')?.addEventListener('click', closePreview);
    modalRoot.querySelectorAll('.js-download-resume').forEach(downloadButton => downloadButton.addEventListener('click', async event => {
      const button = event.currentTarget;
      const tab = window.open('about:blank', '_blank');
      if (tab) tab.opener = null;
      button.disabled = true; button.textContent = t('Preparing download…');
      try {
        const url = await window.PathwayBackend.getApplicantResumeUrl(applicant.resume_path, true, filename);
        if (tab) tab.location.replace(url);
        else { await navigator.clipboard.writeText(url); showToast(t('Secure download link copied. It expires in two minutes.')); }
      } catch (error) {
        if (tab) tab.close();
        showToast(t('Could not download resume: {reason}', { reason: error.message || t('please retry') }));
      } finally { if (button.isConnected) { button.disabled = false; button.innerHTML = '↓ &nbsp;' + t('Download resume'); } }
    }));
  }
  // ---- Session timeout (2026-12-03; rules and limits in session-timeout.js) ---------------------------------------------------------
  // The owner of the workspace chooses the idle time (card on the Workspace page); the fixed rule of 24 hours is for everyone.
  let sessionTimer = null;
  let sessionIdleMinutes = window.NellioSessionTimeout ? window.NellioSessionTimeout.DEFAULT_IDLE_MINUTES : 240;
  let sessionSettingsAt = 0;
  const sessionChoices = () => [[30, t('30 minutes')], [60, t('1 hour')], [120, t('2 hours')], [240, t('4 hours')], [480, t('8 hours')], [720, t('12 hours')]];
  function sessionTimeLabel(minutes) { const found = sessionChoices().find(item => item[0] === minutes); return found ? found[1] : ''; }
  async function refreshSessionSettings(force = false) {
    if (!workspace || !window.PathwayBackend.getSessionSettings) return;
    if (!force && Date.now() - sessionSettingsAt < 60000) return;
    sessionSettingsAt = Date.now();
    try { const saved = await window.PathwayBackend.getSessionSettings(workspace.id); sessionIdleMinutes = saved && saved.idleTimeoutMinutes ? saved.idleTimeoutMinutes : null; }
    catch (_) { /* keep the last known value; the next look tries again */ }
  }
  function startSessionTimeout() {
    if (!window.NellioSessionTimeout) return;
    if (sessionTimer) sessionTimer.stop();
    const signInAt = Date.parse((user && user.last_sign_in_at) || '') || 0;
    sessionSettingsAt = 0; sessionIdleMinutes = window.NellioSessionTimeout.DEFAULT_IDLE_MINUTES;
    void refreshSessionSettings(true);
    sessionTimer = window.NellioSessionTimeout.start({
      getSignInAt: () => signInAt,
      getIdleMinutes: () => sessionIdleMinutes,
      onWarn: showSessionWarning,
      onWarnEnd: hideSessionWarning,
      onExpire: reason => { void endSessionByInactivity(reason); }
    });
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void refreshSessionSettings(); });
  function showSessionWarning(msLeft) {
    const seconds = Math.max(0, Math.ceil(msLeft / 1000));
    const time = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    let box = document.getElementById('session-warning');
    if (!box) {
      box = document.createElement('div');
      box.id = 'session-warning'; box.className = 'modal-backdrop'; box.setAttribute('role', 'alertdialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'session-warning-title');
      box.innerHTML = '<div class="modal"><div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">' + t('Security') + '</div><h2 id="session-warning-title">' + t('Are you still there?') + '</h2></div></div><p class="session-warning-text"></p><div class="modal-actions"><button class="btn btn-primary" id="session-stay" type="button">' + t('Stay signed in') + '</button></div></div>';
      document.body.appendChild(box);
      box.querySelector('#session-stay').addEventListener('click', () => { if (sessionTimer) sessionTimer.touch(); hideSessionWarning(); });
      box.querySelector('#session-stay').focus();
    }
    box.querySelector('.session-warning-text').textContent = t('You will be signed out in {time} because of inactivity.', { time });
  }
  function hideSessionWarning() { document.getElementById('session-warning')?.remove(); }
  // The session ended for inactivity: nothing is saved on the way out (an unfinished edit must not be written by a person who is gone).
  // The address stays as it is, so after signing in again the person lands on the same screen.
  async function endSessionByInactivity(reason) {
    hideSessionWarning();
    clearTimeout(cloudSaveTimer); clearTimeout(saveTimer); pendingCloudSave = null;
    try { await window.PathwayBackend.signOutLocal(); } catch (_) { /* the session is gone from this browser anyway */ }
    const email = user && user.email;
    flows = []; companies = []; applicants = []; workspace = null; myWorkspaces = []; user = null; modalRoot.innerHTML = '';
    window.PathwayAuth.showSignIn(reason === 'daily'
      ? t('For your security, you were signed out after more than 24 hours. Sign in again to continue.')
      : t('You were signed out because of inactivity. Sign in again to continue.'), email);
  }
  // The card of the Workspace page: the owner chooses, everyone else just reads what applies to them.
  async function mountSessionCard(anchor) {
    if (!anchor || !workspace || !window.PathwayBackend.getSessionSettings) return;
    await refreshSessionSettings(true);
    if (!anchor.isConnected || root.querySelector('#session-card')) return;
    const card = document.createElement('section');
    card.id = 'session-card'; card.className = 'plan-management-card session-card';
    // Last card of the page: after the invitation and people cards (the team cards are already drawn when this runs).
    const teamCards = root.querySelectorAll('.team-card');
    (teamCards[teamCards.length - 1] || anchor).insertAdjacentElement('afterend', card);
    const paint = () => {
      const never = !sessionIdleMinutes;
      if (!isOwner) {
        card.innerHTML = '<div class="plan-section-heading"><p>' + (never ? t('This workspace does not sign you out because of inactivity.') : t('This workspace signs you out after {time} of inactivity.', { time: sessionTimeLabel(sessionIdleMinutes) })) + '</p></div>';
        return;
      }
      const options = sessionChoices().map(item => '<option value="' + item[0] + '"' + (item[0] === sessionIdleMinutes ? ' selected' : '') + '>' + item[1] + '</option>').join('') + '<option value="off"' + (never ? ' selected' : '') + '>' + t('Never') + '</option>';
      card.innerHTML = '<div class="plan-section-heading"><h2>' + t('Session timeout') + '</h2><p>' + t('Sign people out of this workspace after a period of inactivity.') + '</p></div>'
        + '<div class="field-group session-field"><label for="session-timeout-select">' + t('Sign out after') + '</label><select class="select-input" id="session-timeout-select">' + options + '</select></div>'
        + (never ? '<p class="session-note">' + t('With the timeout turned off, the people of this workspace stay signed in on any computer until they sign out.') + '</p>' : '')
        + '<p class="session-note">' + t('For everyone, once 24 hours have passed since signing in, a pause of 10 minutes also signs the person out.') + '</p>';
      card.querySelector('#session-timeout-select').addEventListener('change', async event => {
        const select = event.currentTarget; const value = select.value === 'off' ? null : Number(select.value);
        select.disabled = true;
        try {
          await window.PathwayBackend.setSessionSettings(workspace.id, value);
          sessionIdleMinutes = value; showToast(t('Session timeout saved.'));
        } catch (error) { showToast(error.message || t('Could not save the session timeout. Please try again.')); }
        paint();
      });
    };
    paint();
  }

  async function doSignOut() {
    try { await window.PathwayBackend.signOut(); flows = []; companies = []; applicants = []; workspace = null; myWorkspaces = []; user = null; setRoute('login'); window.PathwayAuth.renderAuth(); }
    catch (error) { showToast(t('Could not sign out: {reason}', { reason: error.message || t('please retry') })); }
  }

  // New job (2026-12-22): from scratch or from a ready-made template (job-templates.js). Both end in the same small form and in a draft.
  // Small drawings of the editor: steps already filled in and connected, or one empty step. Colours come from the theme (styles.css, .new-job-art).
  const NEW_JOB_ART = {
    template: '<svg class="new-job-art" viewBox="0 0 180 84" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="wire" d="M58 42h12M112 32c10 0 6-12 16-12M112 52c10 0 6 12 16 12"/><rect class="step" x="10" y="27" width="48" height="30" rx="6"/><circle class="dot" cx="21" cy="38" r="4"/><path class="text" d="M30 38h19M18 48h26"/><rect class="step" x="70" y="20" width="42" height="44" rx="6"/><path class="text" d="M78 29h22"/><path class="text" d="M88 42h16M88 53h12"/><path class="check" d="m77 42 2 2 4-4M77 53l2 2 4-4"/><rect class="step" x="128" y="8" width="42" height="24" rx="6"/><path class="text" d="M136 17h26M136 24h16"/><rect class="step" x="128" y="52" width="42" height="24" rx="6"/><path class="text" d="M136 61h20M136 68h26"/></svg>',
    blank: '<svg class="new-job-art" viewBox="0 0 180 84" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect class="empty" x="58" y="20" width="64" height="44" rx="8"/><circle class="dot" cx="90" cy="42" r="11"/><path class="check" d="M90 37v10M85 42h10"/></svg>'
  };
  function showNewFlow() {
    root.querySelector('.app-shell')?.classList.add('is-creating-flow');
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('New job')}</div><h2>${t('How do you want to start?')}</h2><p>${t('You can change everything later in the editor.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="type-picker new-job-choice"><button class="type-choice" type="button" id="new-job-template">${NEW_JOB_ART.template}<strong>${t('From a template')}</strong><span>${t('Pick a profession and get its questions ready.')}</span></button><button class="type-choice" type="button" id="new-job-blank">${NEW_JOB_ART.blank}<strong>${t('From scratch')}</strong><span>${t('Build your own questions, step by step.')}</span></button></div>`);
    modalRoot.querySelector('#new-job-template').addEventListener('click', () => showJobTemplates());
    modalRoot.querySelector('#new-job-blank').addEventListener('click', () => showNewFlowForm());
    modalRoot.querySelector('#new-job-template').focus();
  }

  // The country decides the questions (OAB is not a bar admission), so each template belongs to one country and is in its language.
  const TEMPLATE_COUNTRY_KEY = 'pathway_template_country';
  const templateAreaLabel = area => ({ health: t('Health'), office: t('Office, legal and finance'), sales: t('Sales, support and marketing'), services: t('Restaurants, cleaning and security'), operations: t('Logistics, construction and maintenance'), technology: t('Technology and engineering') })[area] || area;
  const templateCountryLabel = code => (code === 'BR' ? t('Brazil') : t('United States'));
  function templateCountry() {
    let saved = '';
    try { saved = localStorage.getItem(TEMPLATE_COUNTRY_KEY) || ''; } catch { /* a convenience only */ }
    if (window.PathwayJobTemplates.COUNTRIES.some(item => item.code === saved)) return saved;
    return window.PathwayI18n.language === 'pt-BR' ? 'BR' : 'US';
  }
  function showJobTemplates(state = {}) {
    const T = window.PathwayJobTemplates;
    const view = { country: templateCountry(), area: '', query: '', ...state };
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('New job')}</div><h2>${t('Choose a template')}</h2><p>${t('Each template is written in the language of its country.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div id="job-templates-modal"><div class="job-template-filters"><input class="text-input" type="search" id="job-template-search" autocomplete="off" placeholder="${t('Search professions')}" aria-label="${t('Search professions')}" value="${esc(view.query)}"><select class="select-input" id="job-template-country" aria-label="${t('Country')}">${T.COUNTRIES.map(item => `<option value="${item.code}"${item.code === view.country ? ' selected' : ''}>${templateCountryLabel(item.code)}</option>`).join('')}</select><select class="select-input" id="job-template-area" aria-label="${t('Area')}"><option value="">${t('All areas')}</option>${T.AREAS.map(area => `<option value="${area}"${area === view.area ? ' selected' : ''}>${templateAreaLabel(area)}</option>`).join('')}</select></div><div class="type-picker job-template-list" id="job-template-list" aria-live="polite"></div></div><div class="modal-actions"><button class="btn" type="button" id="job-template-back">${t('Back')}</button></div>`);
    const list = modalRoot.querySelector('#job-template-list');
    const paint = () => {
      const found = T.search(view.country, view.area, view.query);
      list.innerHTML = found.length
        ? found.map(item => `<button class="type-choice" type="button" data-template="${item.id}"><strong lang="${item.language}">${esc(item.name)}</strong><span>${templateAreaLabel(item.area)} · ${tn('{count} question', '{count} questions', T.questions(item).length)}</span></button>`).join('')
        : `<div class="job-template-empty"><p>${t('No template matches your search.')}</p><button class="btn" type="button" id="job-template-blank">${t('Start from scratch')}</button></div>`;
      list.querySelectorAll('[data-template]').forEach(button => button.addEventListener('click', () => showJobTemplate(T.find(button.dataset.template), view)));
      list.querySelector('#job-template-blank')?.addEventListener('click', () => showNewFlowForm(null, view.query.trim()));
    };
    const search = modalRoot.querySelector('#job-template-search');
    search.addEventListener('input', () => { view.query = search.value; paint(); });
    modalRoot.querySelector('#job-template-country').addEventListener('change', event => { view.country = event.target.value; try { localStorage.setItem(TEMPLATE_COUNTRY_KEY, view.country); } catch { /* a convenience only */ } paint(); });
    modalRoot.querySelector('#job-template-area').addEventListener('change', event => { view.area = event.target.value; paint(); });
    modalRoot.querySelector('#job-template-back').addEventListener('click', showNewFlow);
    paint();
    search.focus();
  }
  // The questions of one template, before deciding.
  function showJobTemplate(template, view) {
    const T = window.PathwayJobTemplates;
    const kind = step => (step.type === 'singleChoice' ? t('Choose one') : step.type === 'multiChoice' ? t('Choose many') : step.numericOnly ? t('Numbers only') : t('Short answer'));
    const questions = T.questions(template).map(({ step, answer }) => `<li${answer ? ' class="is-extra"' : ''}>${answer ? `<small>${t('Only for the answer “{answer}”', { answer: esc(answer) })}</small>` : ''}<strong lang="${template.language}">${esc(step.label)}</strong><span>${kind(step)}${step.options ? `: <span lang="${template.language}">${esc(step.options.join(', '))}</span>` : ''}</span></li>`).join('');
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${templateCountryLabel(template.country)} · ${templateAreaLabel(template.area)}</div><h2 lang="${template.language}">${esc(template.name)}</h2><p>${t('The candidate also sends name, email, resume and: {fields}.', { fields: template.fields.map(key => t(C.infoFieldLabel(key))).join(', ') })}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div id="job-template-modal"><h3>${t('Questions for the candidate')}</h3><ol class="job-template-questions">${questions}</ol><h3>${t('AI interview questions')}</h3><ul class="job-template-questions">${template.interviewQuestions.map(text => `<li lang="${template.language}">${esc(text)}</li>`).join('')}</ul><p class="field-help">${t('Review the questions before you publish. You are responsible for what you ask, and Nellio does not check license numbers.')}</p></div><div class="modal-actions"><button class="btn" type="button" id="job-template-back">${t('Back')}</button><button class="btn btn-primary" type="button" id="job-template-use">${t('Use this template')}</button></div>`);
    modalRoot.querySelector('#job-template-back').addEventListener('click', () => showJobTemplates(view));
    modalRoot.querySelector('#job-template-use').addEventListener('click', () => showNewFlowForm(template));
    modalRoot.querySelector('#job-template-use').focus({ preventScroll: true });
  }

  function showNewFlowForm(template = null, title = '') {
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Start with the role')}</div><h2>${t('Create a new application flow')}</h2><p>${template ? t('The questions are ready. Add the job description in the editor.') : t('Add the job description and the AI interview questions inside the flow.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><form id="new-flow-form">${companies.length ? `<div class="field-group"><label for="new-company-id">${t('Company')}</label><select class="select-input" id="new-company-id" name="companyId">${companyOptionsHtml()}</select></div>` : `<p class="field-help">${t('This job will use your workspace name: {name}. Add a company profile from Companies to choose another.', { name: esc(workspace.name) })}</p>`}<div class="field-group"><label for="new-title">${t('Job title')}</label><input class="text-input" id="new-title" name="jobTitle" placeholder="${t('e.g. Senior Product Designer')}" value="${esc(template ? template.name : title)}" required></div><div class="field-group"><span class="form-label" id="new-responsible-label">${t('Responsible')}</span><div id="new-responsible"></div></div><div class="modal-actions"><button class="btn" type="button" data-close>${t('Cancel')}</button><button class="btn btn-primary" type="submit">${t('Create flow')}</button></div></form>`);
    let newResponsible = [];
    mountResponsibleField(modalRoot.querySelector('#new-responsible'), 'new-responsible-label', () => newResponsible, ids => { newResponsible = ids; });
    modalRoot.querySelector('#new-flow-form').addEventListener('submit', event => {
      event.preventDefault(); const data = new FormData(event.currentTarget);
      const company = companies.find(item => item.id === data.get('companyId')) || null;
      const flow = C.createFlow(company?.name || workspace.name, data.get('jobTitle').trim(), '');
      if (template) window.PathwayJobTemplates.applyTo(flow, template);
      flow.companyId = company?.id || null; flow.companyProfile = companySnapshot(company);
      flow.responsibleIds = currentResponsibleIds(newResponsible);
      flows.unshift(flow); closeModal(); openFlow(flow.id); save();
    });
  }
  function showFlowMenu(id) {
    const flow = flows.find(item => item.id === id); if (!flow) return;
    const isPublished = flow.publicationStatus === 'published' && Boolean(flow.activePublishedFlowId);
    const damaged = flowIsDamaged(flow);
    if (damaged) setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Incomplete job')}</div><h2>${esc(flow.jobTitle || t('Untitled role'))}</h2><p>${esc(flow.companyName || '')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="danger-confirm"><strong>${t('This job has incomplete data and is locked.')}</strong> ${t('It cannot be opened or edited, and its public link is turned off so no new applications arrive. Contact support, or delete it. Deleting also removes every application and private resume submitted to it. This cannot be undone.')}</div><div class="modal-actions" style="justify-content:space-between;gap:10px;flex-wrap:wrap"><button class="btn btn-danger" id="delete-flow">${t('Delete flow')}</button><button class="btn" data-close>${t('Close')}</button></div>`);
    else setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${isPublished ? t('Published flow') : t('Draft flow')}</div><h2>${esc(flow.jobTitle)}</h2><p>${esc(flow.companyName)}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="danger-confirm"><strong>${t('Permanent deletion.')}</strong> ${t('Removing this job also deletes every application and private resume submitted to it. This cannot be undone.')}</div><div class="modal-actions" style="justify-content:space-between;gap:10px;flex-wrap:wrap"><button class="btn btn-danger" id="delete-flow">${t('Delete flow')}</button><div style="display:flex;gap:8px;flex-wrap:wrap">${isPublished ? `<button class="btn" id="flow-publication">${t('Publication')}</button><button class="btn" id="copy-flow-url">${t('Copy job link')}</button>` : ''}<button class="btn ${isPublished || !subscription?.active ? '' : 'btn-primary'}" id="toggle-flow-status">${isPublished ? t('Unpublish') : subscription?.active ? t('Publish') : t('Upgrade to publish')}</button></div></div>`);
    modalRoot.querySelector('#copy-flow-url')?.addEventListener('click', () => copyFlowUrl(flow, true));
    modalRoot.querySelector('#flow-publication')?.addEventListener('click', () => showPublicationWindow(flow, 'edit', () => renderDashboard()));
    modalRoot.querySelector('#toggle-flow-status')?.addEventListener('click', async event => {
      const button = event.currentTarget;
      button.disabled = true; button.textContent = isPublished ? t('Unpublishing…') : t('Opening editor…');
      if (!isPublished) {
        if (!subscription?.active) { closeModal(); showPlanChoice(); return; }
        closeModal(); openFlow(id); await publishFlow(); return;
      }
      try {
        await window.PathwayBackend.unpublishFlow(flow, workspace);
        flow.updatedAt = new Date().toISOString();
        closeModal(); renderDashboard(); showToast(t('Flow returned to draft. Existing public links are now inactive.'));
      } catch (error) {
        button.disabled = false; button.textContent = t('Unpublish');
        showToast(error.message || t('This flow could not be unpublished.'));
      }
    });
    modalRoot.querySelector('#delete-flow').addEventListener('click', async () => {
      const button = modalRoot.querySelector('#delete-flow'); button.disabled = true; button.textContent = t('Deleting…');
      try {
        const result = await window.PathwayBackend.deleteFlow(flow, workspace);
        flows = flows.filter(item => item.id !== id);
        applicants = applicants.filter(item => item.flow_id !== flow.cloudId);
        closeModal(); renderDashboard();
        showToast(result && result.resumesRemoved === false ? t('Flow and applications deleted. Some resume files may need cleanup.') : t('Flow, applications, and resumes deleted.'));
      } catch (error) { button.disabled = false; button.textContent = t('Delete flow'); showToast(t('Could not delete this flow: {reason}', { reason: error.message || t('try again') })); }
    });
  }

  function openFlow(id) {
    if (!hasPermission('flows')) return renderAccessMessage('flows');
    const flow = flows.find(item => item.id === id);
    if (flow && flowIsDamaged(flow)) return showFlowMenu(id);
    clearUndoDelete(); currentId = id; C.lockEndSteps(currentFlow()); selectedId = currentFlow().nodes.find(node => node.type === 'candidateInfo').id; renderEditor();
  }

  // "Add a step" and the zoom controls sit together, centred in the canvas area (not in the whole window: the settings panel is on the right).
  // On a phone the canvas is the whole width; if both do not fit side by side, the zoom controls go above "Add a step".
  function placeCanvasControls() {
    const view = document.getElementById('workspace'), add = document.getElementById('add-node'), zoom = document.getElementById('canvas-zoom-controls'), status = document.getElementById('canvas-status');
    if (!view || !add || !zoom || !add.offsetWidth) return; // hidden (the node details are showing on a phone): placed again when the board comes back
    const phone = !window.matchMedia('(min-width: 761px)').matches;
    const center = view.getBoundingClientRect().left + view.clientWidth / 2;
    const gap = 12, total = add.offsetWidth + gap + zoom.offsetWidth;
    add.style.translate = 'none'; add.style.right = 'auto'; zoom.style.right = 'auto';
    if (phone && total > view.clientWidth - 24) {
      add.style.left = (center - add.offsetWidth / 2) + 'px';
      zoom.style.left = (center - zoom.offsetWidth / 2) + 'px';
      zoom.style.bottom = (16 + add.offsetHeight + 10) + 'px';
    } else {
      add.style.left = (center - total / 2) + 'px';
      zoom.style.left = (center - total / 2 + add.offsetWidth + gap) + 'px';
      zoom.style.bottom = '';
    }
    if (status) { if (phone) status.style.left = ''; else status.style.left = center + 'px'; }
  }
  window.addEventListener('resize', placeCanvasControls);

  // On a phone the editor shows EITHER the board OR the details of one step (never both): opening a step replaces the board, and "Back to board" returns to it.
  let mobileEditorView = 'board';
  let boardScroll = null;
  const isPhoneEditor = () => window.matchMedia('(max-width: 760px)').matches;
  function applyMobileEditorView() {
    const layout = document.querySelector('.editor-layout'), main = document.querySelector('.editor-main'), view = document.getElementById('workspace');
    if (!layout || !main) return;
    const details = mobileEditorView === 'details';
    if (details && view && !layout.classList.contains('is-mobile-details')) boardScroll = { left: view.scrollLeft, top: view.scrollTop };
    layout.classList.toggle('is-mobile-details', details); layout.classList.toggle('is-mobile-board', !details);
    main.classList.toggle('is-mobile-details', details);
    document.querySelector('.app-shell')?.classList.toggle('is-mobile-details', details); // inside a step only "Back to board" is left at the top
    if (!details) {
      if (view && boardScroll) { view.scrollLeft = boardScroll.left; view.scrollTop = boardScroll.top; }
      placeCanvasControls(); requestAnimationFrame(placeCanvasControls);
    }
  }
  function openNodeDetailsOnPhone() {
    if (!isPhoneEditor()) return;
    mobileEditorView = 'details'; applyMobileEditorView();
    const panel = document.getElementById('inspector'); if (panel) panel.scrollTop = 0;
    window.scrollTo(0, 0);
  }
  function closeNodeDetailsOnPhone() { mobileEditorView = 'board'; applyMobileEditorView(); }

  let lastEditorFlowId = null;
  function renderEditor() {
    const flow = currentFlow(); if (!flow) return renderDashboard();
    // Drawing the SAME job again (after deleting a step, undoing it, publishing...) must not throw the person back to the start of the canvas.
    const oldView = document.getElementById('workspace');
    const keepView = oldView && lastEditorFlowId === currentId ? { left: oldView.scrollLeft, top: oldView.scrollTop } : null;
    if (lastEditorFlowId !== currentId) mobileEditorView = 'board'; // opening a job on a phone starts on the board
    lastEditorFlowId = currentId;
    if (flow.cloudId) setRoute(`flow=${flow.cloudId}`);
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#" id="brand-home"><img class="brand-logo logo-light" src="brand/nellio-logo.svg" alt="Nellio"><img class="brand-logo logo-dark" src="brand/nellio-logo-white.svg" alt="" aria-hidden="true"></a><div class="top-actions">${workspaceSwitcherHtml()}${renderPlanControl()}${headerUserHtml()}</div></header><div class="workspace-body"><main class="editor-main"><div class="editor-top"><div class="crumbs"><button class="btn btn-sm crumb-back" id="dashboard-back" type="button" aria-label="${t('Back to the dashboard')}">← ${t('Back')}</button><span class="crumb-title">${esc(flow.jobTitle)}</span>${flow.publicationStatus === 'published' && flow.activePublishedFlowId ? `<span class="crumb-publication${flowIsClosed(flow) ? ' is-closed' : ''}" id="publication-summary">${esc(publicationSummary(flow))}</span>` : ''}</div><div class="editor-actions"><span class="save-indicator"><span class="status-dot"></span>${flow.cloudId ? t('Saved to workspace') : t('Not saved yet')}</span><button class="btn" id="preview-btn">▷ &nbsp;${t('Preview as candidate')}</button>${flow.publicationStatus === 'published' && flow.activePublishedFlowId ? `<button class="btn" id="publication-btn">${t('Publication')}</button>` : ''}<button class="btn ${flow.publicationStatus === 'published' || !subscription?.active ? '' : 'btn-primary'}" id="publish-btn">${flow.publicationStatus === 'published' ? t('Unpublish') : subscription?.active ? t('Publish') : t('Upgrade to publish')} &nbsp;${flow.publicationStatus === 'published' ? '↘' : '↗'}</button></div></div><div class="editor-layout"><section class="workspace" id="workspace"><div class="canvas-toolbar"><div class="canvas-label">${t('Application journey')} <span class="canvas-hint"> · ${t('Drag background to pan, nodes to arrange, ports to connect')}</span></div><span></span></div><div class="canvas-zoom" id="canvas-zoom"><div class="canvas-stage" id="canvas-stage"><svg class="wires" id="wires" aria-label="${t('Flow connections')}"></svg><div id="nodes-layer"></div></div></div></section><aside class="inspector" id="inspector"></aside></div><button class="btn btn-primary canvas-add" id="add-node">＋ &nbsp;${t('Add a step')}</button><div class="canvas-zoom-controls" id="canvas-zoom-controls" role="group" aria-label="${t('Zoom')}"><button type="button" class="zoom-btn" id="zoom-out" aria-label="${t('Zoom out')}" title="${t('Zoom out')}">−</button><button type="button" class="zoom-level" id="zoom-reset" title="${t('Back to 100%')}">100%</button><button type="button" class="zoom-btn" id="zoom-in" aria-label="${t('Zoom in')}" title="${t('Zoom in')}">+</button></div><div class="canvas-status" id="canvas-status"></div></main></div></div>`;
    bindPlanControl();
    root.querySelector('.save-indicator')?.insertAdjacentHTML('afterend', '<div id="publish-changes-slot"></div>');
    updatePublicationNotice();
    root.querySelector('#brand-home').addEventListener('click', event => { event.preventDefault(); renderDashboard(); });
    
    root.querySelector('#dashboard-back').addEventListener('click', renderDashboard);
    root.querySelector('#preview-btn').addEventListener('click', openPreview);
    root.querySelector('#publication-btn')?.addEventListener('click', () => showPublicationWindow(currentFlow(), 'edit', () => renderEditor()));
    root.querySelector('#publish-btn').addEventListener('click', () => currentFlow()?.publicationStatus === 'published' ? unpublishFlow() : subscription?.active ? publishFlow() : showPlanChoice());
    root.querySelector('#add-node').addEventListener('click', showNodePicker);
    const workspaceElement = document.getElementById('workspace');
    bindCanvasPan(workspaceElement);
    bindCanvasZoom(workspaceElement);
    placeCanvasControls(); requestAnimationFrame(placeCanvasControls); if (document.fonts && document.fonts.ready) document.fonts.ready.then(placeCanvasControls);
    drawCanvas(); drawInspector();
    applyMobileEditorView();
    if (keepView) {
      const restoreView = () => { workspaceElement.scrollLeft = keepView.left; workspaceElement.scrollTop = keepView.top; };
      restoreView(); requestAnimationFrame(restoreView);
    }
  }

  // Zoom of the flow canvas: 100% is the closest view (the original size) and cannot be exceeded; it can be zoomed out to 40% in steps of 20%.
  const ZOOM_MIN = 0.4, ZOOM_MAX = 1, ZOOM_STEP = 0.2, ZOOM_KEY = 'pathway.canvasZoom';
  let canvasZoom = (() => { try { const saved = Number(localStorage.getItem(ZOOM_KEY)); return saved >= ZOOM_MIN && saved <= ZOOM_MAX ? saved : 1; } catch { return 1; } })();
  function applyZoom(next, anchor) {
    const view = document.getElementById('workspace'), holder = document.getElementById('canvas-zoom'), stage = document.getElementById('canvas-stage');
    if (!view || !holder || !stage) return;
    const old = canvasZoom, zoom = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next)) * 100) / 100;
    const box = view.getBoundingClientRect();
    const ax = anchor ? anchor.x - box.left : view.clientWidth / 2, ay = anchor ? anchor.y - box.top : view.clientHeight / 2;
    const sx = (view.scrollLeft + ax) / old, sy = (view.scrollTop + ay) / old; // the point under the anchor, in canvas units
    canvasZoom = zoom;
    holder.style.width = stage.offsetWidth * zoom + 'px'; holder.style.height = stage.offsetHeight * zoom + 'px';
    stage.style.transform = zoom === 1 ? '' : 'scale(' + zoom + ')';
    view.scrollLeft = sx * zoom - ax; view.scrollTop = sy * zoom - ay;
    const label = document.getElementById('zoom-reset'); if (label) label.textContent = Math.round(zoom * 100) + '%';
    const out = document.getElementById('zoom-out'), zin = document.getElementById('zoom-in');
    if (out) out.disabled = zoom <= ZOOM_MIN; if (zin) zin.disabled = zoom >= ZOOM_MAX;
    try { localStorage.setItem(ZOOM_KEY, String(zoom)); } catch { /* the zoom is a convenience only */ }
  }
  function bindCanvasZoom(workspace) {
    document.getElementById('zoom-out')?.addEventListener('click', () => applyZoom(canvasZoom - ZOOM_STEP));
    document.getElementById('zoom-in')?.addEventListener('click', () => applyZoom(canvasZoom + ZOOM_STEP));
    document.getElementById('zoom-reset')?.addEventListener('click', () => applyZoom(1));
    // Ctrl/Cmd + wheel (also a trackpad pinch) zooms around the pointer
    workspace?.addEventListener('wheel', event => { if (!event.ctrlKey && !event.metaKey) return; event.preventDefault(); applyZoom(canvasZoom * Math.exp(-event.deltaY * 0.01), { x: event.clientX, y: event.clientY }); }, { passive: false });
    applyZoom(canvasZoom);
  }

  function bindCanvasPan(workspace) {
    if (!workspace) return;
    let pan = null;
    const beginPan = event => {
      if (event.button !== 0 || event.target.closest('.node, .port, .target-port, .edge-path, .edge-hit, .canvas-toolbar, button, input, textarea, select')) return;
      event.preventDefault();
      pan = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: workspace.scrollLeft, top: workspace.scrollTop };
      workspace.classList.add('is-panning');
      workspace.setPointerCapture(event.pointerId);
    };
    const movePan = event => {
      if (!pan || event.pointerId !== pan.pointerId) return;
      workspace.scrollLeft = pan.left - (event.clientX - pan.x);
      workspace.scrollTop = pan.top - (event.clientY - pan.y);
    };
    const endPan = event => {
      if (!pan || (event.pointerId != null && event.pointerId !== pan.pointerId)) return;
      const pointerId = pan.pointerId;
      pan = null;
      workspace.classList.remove('is-panning');
      if (workspace.hasPointerCapture(pointerId)) workspace.releasePointerCapture(pointerId);
    };
    workspace.addEventListener('pointerdown', beginPan);
    workspace.addEventListener('pointermove', movePan);
    workspace.addEventListener('pointerup', endPan);
    workspace.addEventListener('pointercancel', endPan);
    workspace.addEventListener('lostpointercapture', endPan);
  }

  // The fixed steps keep their English title in the saved job; the screen shows it in the interface language.
  function nodeTitle(node) { return node.type === 'candidateInfo' || node.type === 'end' ? t(node.label) : node.label; }
  function typeInfo(node) {
    return ({ candidateInfo: [t('Candidate details'), 'C'], shortText: [t('Short answer'), 'T'], singleChoice: [t('Choose one'), '◉'], multiChoice: [t('Choose many'), '☷'], end: [t('End of journey'), '✓'] })[node.type] || [t('Step'), '•'];
  }
  function outgoingPorts(node) {
    if (node.type === 'end') return [];
    if (node.type === 'singleChoice') return (node.options || []).map(option => ({ optionValue: option, label: option }));
    return [{ optionValue: null, label: '' }];
  }
  function drawCanvas() {
    const flow = currentFlow(); if (!flow) return;
    const layer = document.getElementById('nodes-layer'); if (!layer) return;
    layer.innerHTML = flow.nodes.map(node => {
      const [title, icon] = typeInfo(node); const selected = selectedId === node.id;
      const nodeClass = `node ${esc(node.type)}${node.type === 'end' ? ' end-node' : ''}${node.type === 'candidateInfo' ? ' fixed' : ''}${selected ? ' selected' : ''}`;
      let detail = '';
      if (node.type === 'candidateInfo') {
        const enabled = C.OPTIONAL_FIELDS.filter(field => flow.candidateInfoFields[field.key]).length;
        detail = `<div class="node-detail">${t('Name · Email · Resume')}${enabled ? ' · ' + t('+{count} more', { count: enabled }) : ''}</div>`;
      } else if (node.type === 'singleChoice' || node.type === 'multiChoice') {
        const ports = outgoingPorts(node); detail = `<div class="node-rows">${ports.map(port => {
          const edge = flow.edges.find(item => item.fromNodeId === node.id && item.optionValue === port.optionValue);
          const target = edge && flow.nodes.find(item => item.id === edge.toNodeId);
          return `<div class="node-option">${esc(port.label || t('Option'))}${node.type === 'singleChoice' && (node.autoFailOptions || []).includes(port.optionValue) ? `<span class="node-autofail" title="${t('Auto-fail')}">${t('Auto-fail')}</span>` : ''}<span class="node-detail" style="margin-left:auto;margin-right:5px;font-size:8px">${target ? esc(nodeTitle(target).slice(0, 16)) : t('Connect')}</span><span class="port" data-from="${esc(node.id)}" data-option="${esc(port.optionValue)}" title="${t('Drag to branch: {option}', { option: esc(port.label) })}"></span></div>`;
        }).join('')}</div>${node.type === 'multiChoice' && (node.autoFailOptions || []).length ? `<div class="node-detail">${tn('{count} auto-fail option', '{count} auto-fail options', node.autoFailOptions.length)}</div>` : ''}`;
      } else if (node.type === 'end') {
        detail = `<div class="node-detail">${t('Application confirmation')}</div>`;
      } else {
        const edge = flow.edges.find(item => item.fromNodeId === node.id); const target = edge && flow.nodes.find(item => item.id === edge.toNodeId);
        detail = `<div class="node-detail">${node.type === 'shortText' ? (node.numericOnly ? t('Number response') + (Number.isInteger(node.autoFailBelow) ? ' · ' + t('auto-fail below {number}', { number: node.autoFailBelow }) : '') + (Number.isInteger(node.autoFailAbove) ? ' · ' + t('auto-fail above {number}', { number: node.autoFailAbove }) : '') : t('Open-ended response')) : tn('{count} choice', '{count} choices', (node.options || []).length)}${target ? ` · → ${esc(nodeTitle(target).slice(0, 19))}` : ' · ' + t('Not connected')}</div>`;
      }
      return `<article class="${nodeClass}" data-node="${esc(node.id)}" style="left:${Math.max(24, node.x)}px;top:${Math.max(24, node.y)}px">${node.type === 'candidateInfo' ? '' : `<span class="target-port" data-target="${esc(node.id)}" title="${t('Drop a connection here')}"></span>`}<header class="node-head" data-drag-handle="${esc(node.id)}"><span class="type-icon">${icon}</span><span class="node-type">${title}</span>${node.type === 'candidateInfo' ? `<span class="node-badge">${t('Fixed')}</span>` : node.type !== 'end' ? `<button class="node-remove" data-delete="${esc(node.id)}" aria-label="${t('Delete step')}">×</button>` : `<span class="node-badge">${t('Finish')}</span>`}</header><div class="node-body"><div class="node-title">${esc(nodeTitle(node))}</div>${detail}${node.type !== 'singleChoice' && node.type !== 'multiChoice' && node.type !== 'end' ? `<div class="node-ports"><span class="port" data-from="${esc(node.id)}" data-option="" title="${t('Drag to connect')}"></span></div>` : ''}</div></article>`;
    }).join('');
    layer.querySelectorAll('.node').forEach(element => {
      element.addEventListener('click', event => {
        if (event.target.closest('.port') || event.target.closest('.node-remove') || dragState) return;
        selectedId = element.dataset.node; drawCanvas(); drawInspector();
        openNodeDetailsOnPhone();
      });
      const head = element.querySelector('.node-head');
      if (!element.classList.contains('fixed')) head.addEventListener('pointerdown', event => startDrag(event, element));
    });
    layer.querySelectorAll('.node-remove').forEach(button => button.addEventListener('click', event => { event.stopPropagation(); deleteNode(button.dataset.delete); }));
    layer.querySelectorAll('.port').forEach(port => {
      port.addEventListener('pointerdown', event => startConnect(event, port));
    });
    layer.querySelectorAll('.target-port').forEach(port => port.addEventListener('pointerup', event => finishConnect(event, port.dataset.target)));
    drawWires();
  }

  function drawWires() {
    const flow = currentFlow(); const stage = document.getElementById('canvas-stage'); const svg = document.getElementById('wires'); if (!flow || !stage || !svg) return;
    svg.setAttribute('width', stage.offsetWidth); svg.setAttribute('height', stage.offsetHeight); svg.innerHTML = '';
    flow.edges.forEach(edge => {
      if (edge.id === reconnectingEdgeId) return;
      const source = stage.querySelector(`.port[data-from="${CSS.escape(edge.fromNodeId)}"][data-option="${CSS.escape(edge.optionValue || '')}"]`);
      const target = stage.querySelector(`.target-port[data-target="${CSS.escape(edge.toNodeId)}"]`);
      if (!source || !target) return;
      const a = center(source, stage); const b = center(target, stage);
      const bend = Math.max(42, (b.x - a.x) * .46); const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', `M ${a.x} ${a.y} C ${a.x + bend} ${a.y}, ${b.x - bend} ${b.y}, ${b.x} ${b.y}`); path.setAttribute('class', 'edge-path'); path.setAttribute('data-edge', edge.id); path.setAttribute('aria-label', `${edge.optionValue ? `${edge.optionValue}: ` : ''}${t('connection')}`);
      svg.appendChild(path);
      // The visible line is thin; a wide invisible copy on top of it is what the mouse hits, so a connection is easy to point at and remove.
      const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path'); hit.setAttribute('d', path.getAttribute('d')); hit.setAttribute('class', 'edge-hit'); hit.setAttribute('data-edge', edge.id);
      const hint = document.createElementNS('http://www.w3.org/2000/svg', 'title'); hint.textContent = t('Click to remove · drag onto another step to move it'); hit.appendChild(hint);
      hit.addEventListener('pointerenter', () => path.classList.add('is-hover')); hit.addEventListener('pointerleave', () => path.classList.remove('is-hover'));
      // Press on a line: a click removes it, dragging it onto another step moves its end there.
      hit.addEventListener('pointerdown', event => startEdgeGesture(event, edge)); svg.appendChild(hit);
    });
    if (connectFrom && window.pendingPointer) {
      const source = stage.querySelector(`.port[data-from="${CSS.escape(connectFrom.id)}"][data-option="${CSS.escape(connectFrom.optionValue || '')}"]`);
      if (source) { const a = center(source, stage); /* the box already moves when the canvas is panned: adding the pan offset again threw the dashed line off */ const stageBox = stage.getBoundingClientRect(); const b = { x: (window.pendingPointer.x - stageBox.left) / canvasZoom, y: (window.pendingPointer.y - stageBox.top) / canvasZoom }; const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', `M ${a.x} ${a.y} C ${a.x + 70} ${a.y}, ${b.x - 70} ${b.y}, ${b.x} ${b.y}`); path.setAttribute('class', 'edge-path edge-dash'); svg.appendChild(path); }
    }
  }
  let reconnectingEdgeId = null;
  function removeEdge(flow, edge) {
    if (flow.nodes.find(node => node.id === edge.fromNodeId)?.type === 'candidateInfo') { showToast(t('The candidate-details step must always connect to the journey.')); return; }
    flow.edges = flow.edges.filter(item => item.id !== edge.id); save(); drawCanvas(); drawInspector(); showToast(t('Connection removed.'));
  }
  function startEdgeGesture(event, edge) {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    const flow = currentFlow(); const startX = event.clientX, startY = event.clientY; let moved = false;
    const targetAt = (x, y) => document.elementFromPoint(x, y)?.closest('.node');
    const markTarget = element => { document.querySelectorAll('.node.connect-target').forEach(node => { if (node !== element) node.classList.remove('connect-target'); }); if (element) element.classList.add('connect-target'); };
    const onMove = move => {
      if (!moved && Math.abs(move.clientX - startX) + Math.abs(move.clientY - startY) <= 5) return;
      if (!moved) { moved = true; connectFrom = { id: edge.fromNodeId, optionValue: edge.optionValue ?? null }; reconnectingEdgeId = edge.id; }
      window.pendingPointer = { x: move.clientX, y: move.clientY }; drawWires();
      const over = targetAt(move.clientX, move.clientY); markTarget(over && over.dataset.node !== edge.fromNodeId && flow.nodes.find(node => node.id === over.dataset.node)?.type !== 'candidateInfo' ? over : null);
    };
    const finish = (up, cancelled) => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onCancel);
      markTarget(null);
      if (!moved) { if (!cancelled) removeEdge(flow, edge); return; }
      const targetId = cancelled ? null : targetAt(up.clientX, up.clientY)?.dataset.node;
      const target = flow.nodes.find(node => node.id === targetId);
      connectFrom = null; window.pendingPointer = null; reconnectingEdgeId = null;
      if (target && target.id !== edge.fromNodeId && target.type !== 'candidateInfo' && target.id !== edge.toNodeId) {
        edge.toNodeId = target.id; save(); drawCanvas(); drawInspector(); showToast(t('Connection moved.'));
      } else drawCanvas();
    };
    const onUp = up => finish(up, false);
    const onCancel = () => finish(null, true);
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onCancel);
  }
  function center(element, relativeTo) { const a = element.getBoundingClientRect(), b = relativeTo.getBoundingClientRect(); return { x: (a.left - b.left + a.width / 2) / canvasZoom, y: (a.top - b.top + a.height / 2) / canvasZoom }; }
  function setStatus(text) { const status = document.getElementById('canvas-status'); if (status) status.textContent = text; }

  function startDrag(event, element) {
    if (event.button !== 0 || event.target.closest('button')) return;
    const flow = currentFlow(), node = flow.nodes.find(item => item.id === element.dataset.node); if (!node) return;
    event.preventDefault(); dragState = { type: 'move', node, element, x: event.clientX, y: event.clientY, left: node.x, top: node.y, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.addEventListener('pointermove', moveDrag); element.addEventListener('pointerup', endDrag, { once: true });
  }
  function moveDrag(event) {
    if (!dragState || dragState.type !== 'move') return;
    const dx = (event.clientX - dragState.x) / canvasZoom, dy = (event.clientY - dragState.y) / canvasZoom;
    if (Math.abs(dx) + Math.abs(dy) > 3) dragState.moved = true;
    dragState.node.x = Math.max(24, dragState.left + dx); dragState.node.y = Math.max(24, dragState.top + dy);
    dragState.element.style.left = `${dragState.node.x}px`; dragState.element.style.top = `${dragState.node.y}px`; drawWires();
  }
  function endDrag() {
    if (!dragState || dragState.type !== 'move') return;
    const moved = dragState.moved; dragState = null;
    // Where a step sits on the canvas is not something candidates see: saved, but never an "unpublished change".
    if (moved) { save({ internal: true }); drawWires(); }
  }
  function startConnect(event, port) {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); connectFrom = { id: port.dataset.from, optionValue: port.dataset.option || null };
    port.setPointerCapture(event.pointerId); port.classList.add('connecting'); window.pendingPointer = { x: event.clientX, y: event.clientY }; drawWires();
    port.addEventListener('pointermove', moveConnect); port.addEventListener('pointerup', event => {
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.node')?.dataset.node;
      if (target) finishConnect(event, target);
      else { connectFrom = null; window.pendingPointer = null; drawCanvas(); }
    }, { once: true });
  }
  function moveConnect(event) { if (!connectFrom) return; window.pendingPointer = { x: event.clientX, y: event.clientY }; drawWires(); }
  function finishConnect(event, targetId) {
    if (!connectFrom || !targetId) return;
    event.stopPropagation(); const flow = currentFlow(); const source = flow.nodes.find(node => node.id === connectFrom.id); const target = flow.nodes.find(node => node.id === targetId);
    if (!source || !target || source.id === target.id || target.type === 'candidateInfo') { connectFrom = null; window.pendingPointer = null; drawCanvas(); showToast(t('Choose a different destination.')); return; }
    const optionValue = source.type === 'singleChoice' ? connectFrom.optionValue : null;
    flow.edges = flow.edges.filter(edge => !(edge.fromNodeId === source.id && (source.type !== 'singleChoice' || edge.optionValue === optionValue)));
    flow.edges.push({ id: C.uid('edge'), fromNodeId: source.id, toNodeId: target.id, ...(source.type === 'singleChoice' ? { optionValue } : {}) });
    connectFrom = null; window.pendingPointer = null; save(); selectedId = source.id; drawCanvas(); drawInspector();
  }

  // Job description in a larger window (desktop only: the button is hidden on phones). It edits the SAME text: every key updates the job like the small field does.
  function openJobDescriptionEditor(initial, onChange) {
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Job details')}</div><h2>${t('Job description')}</h2></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div id="job-description-modal"><textarea class="text-area job-description-large" id="job-description-large" aria-label="${t('Job description')}">${esc(initial)}</textarea></div><div class="modal-actions"><button class="btn btn-primary" data-close type="button">${t('Done')}</button></div>`);
    const area = modalRoot.querySelector('#job-description-large');
    if (!area) return;
    area.addEventListener('input', event => onChange(event.target.value));
    area.addEventListener('keydown', event => { if (event.key === 'Escape') closeModal(); });
    area.focus(); area.setSelectionRange(area.value.length, area.value.length);
  }

  // The AI interview questions in a larger window (desktop only), with everything the field in the panel does: write with AI, add, remove, Revert and
  // Save questions. It starts from the draft in the panel; what is still unsaved when it closes goes back to the panel, so nothing typed here is lost.
  // The requirements in a larger window, like the AI interview questions: it starts from the panel's draft and gives its draft back when it closes.
    // Footer of the larger editing windows (requirements, AI interview questions): "Close" quiet on the left, "Save" as the main button on the right.
  // The field's own save row is hidden in these windows; "Save" clicks the field's save button (same checks), then closes the window.
  function editorModalFooter() {
    return '<div class="modal-actions editor-modal-actions"><button class="btn editor-modal-close" data-close type="button">' + t('Close') + '</button><span class="ai-questions-status editor-modal-status" role="status"></span><button class="btn btn-primary editor-modal-save" type="button" disabled>' + t('Save') + '</button></div>';
  }
  function wireEditorModalFooter(host, saveSelector, statusSelector) {
    const footer = modalRoot.querySelector('.editor-modal-actions');
    if (!footer) return;
    const saveButton = footer.querySelector('.editor-modal-save'), status = footer.querySelector('.editor-modal-status');
    const sync = () => { const inner = host.querySelector(saveSelector), innerStatus = host.querySelector(statusSelector); saveButton.disabled = !inner || inner.disabled; status.textContent = innerStatus ? innerStatus.textContent : ''; };
    new MutationObserver(sync).observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'], characterData: true });
    saveButton.addEventListener('click', () => { const inner = host.querySelector(saveSelector); if (!inner || inner.disabled) return; inner.click(); closeModal(); });
    sync();
  }

  function openResumeRequirementsEditor(panelField, flow, saveFlow, getDescription) {
    setModal('<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">' + t('Job details') + '</div><h2>' + t('Requirements') + '</h2></div><button class="modal-x" data-close aria-label="' + t('Close') + '">×</button></div><div id="resume-req-modal"><div id="resume-req-modal-field"></div></div>' + editorModalFooter() + '');
    const host = modalRoot.querySelector('#resume-req-modal-field');
    if (!host) return;
    const bigField = mountResumeRequirementsField(host, flow, saveFlow, getDescription, { large: true, initialDraft: panelField ? panelField.getDraft() : null });
    modalCloseHook = () => { if (panelField && bigField) panelField.setDraft(bigField.getDraft()); };
    wireEditorModalFooter(host, '#resume-req-save', '#resume-req-status');
    host.addEventListener('keydown', event => { if (event.key === 'Escape') closeModal(); });
    host.querySelector('.resume-req-text')?.focus();
  }

  function openInterviewQuestionsEditor(panelField, getList, setList, options) {
    setModal('<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">' + t('Job details') + '</div><h2>' + t('AI interview questions') + '</h2></div><button class="modal-x" data-close aria-label="' + t('Close') + '">×</button></div><div id="ai-questions-modal"><div id="ai-questions-modal-field"></div></div>' + editorModalFooter() + '');
    const host = modalRoot.querySelector('#ai-questions-modal-field');
    if (!host) return;
    const bigField = mountInterviewQuestionsField(host, getList, setList, { ...options, large: true, initialDraft: panelField ? panelField.getDraft() : null });
    modalCloseHook = () => { if (panelField && bigField) panelField.setDraft(bigField.getDraft()); };
    wireEditorModalFooter(host, '#ai-questions-save', '#ai-questions-status');
    host.addEventListener('keydown', event => { if (event.key === 'Escape') closeModal(); });
    host.querySelector('.ai-question-input')?.focus();
  }

  function drawInspector() {
    const flow = currentFlow(), panel = document.getElementById('inspector'); if (!flow || !panel) return;
    const selected = flow.nodes.find(node => node.id === selectedId) || flow.nodes[0];
    const [title] = typeInfo(selected);
    const roleSettings = selected.type === 'candidateInfo'
      ? `<section class="inspector-section"><h2 class="inspector-section-title">${t('Job details')}</h2><div class="field-group"><label for="role-company-profile">${t('Company')}</label><select class="select-input" id="role-company-profile">${companyOptionsHtml(flow.companyId || '')}</select></div><div class="field-group"><label for="role-title">${t('Job title')}</label><input class="text-input" id="role-title" value="${esc(flow.jobTitle)}"></div><div class="field-group"><div class="field-label-row"><label for="role-description">${t('Job description')}</label><button type="button" class="icon-btn expand-btn" id="expand-description" aria-label="${t('Open the job description in a larger window')}" title="${t('Larger window')}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg></button></div><textarea class="text-area" id="role-description">${esc(flow.jobDescription)}</textarea></div><div class="field-group"><label for="role-work-mode">${t('Work model')}</label><select class="select-input" id="role-work-mode"><option value="">${t('Not specified')}</option><option value="remote">${t('Remote')}</option><option value="hybrid">${t('Hybrid')}</option><option value="onsite">${t('On-site')}</option></select></div><div class="field-group" id="role-work-location-group" hidden><label for="role-work-location">${t('Current location')}</label><input class="text-input" id="role-work-location" type="text" data-geo="city" maxlength="150" autocomplete="off" placeholder="${t('Type or select')}" value="${esc(flow.workLocation || '')}"><small class="field-error" id="role-work-location-error" hidden>${t('Required: say where the job is.')}</small></div><div class="field-group" id="role-remote-countries-group" hidden><label for="role-remote-country">${t('Candidates from')}</label><div class="remote-country-chips" id="role-remote-chips"></div><div class="remote-country-input"><input class="text-input" id="role-remote-country" type="text" maxlength="80" placeholder="${t('Type a country')}"></div><label class="iv-switch remote-global-switch"><input type="checkbox" id="role-remote-global" role="switch"><span class="iv-switch-track" aria-hidden="true"></span><span class="iv-switch-text">${t('Global (any country)')}</span></label><small class="field-error" id="role-remote-error" hidden>${t('Required: choose at least one country, or Global.')}</small></div></section><section class="inspector-section"><div class="field-label-row inspector-section-head"><h2 class="inspector-section-title" id="role-requirements-label">${t('Requirements')}</h2><button type="button" class="icon-btn expand-btn" id="expand-requirements" aria-label="${t('Open the requirements in a larger window')}" title="${t('Larger window')}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg></button></div><div class="field-group" id="role-requirements-group"><div id="role-requirements" role="group" aria-labelledby="role-requirements-label"></div></div></section><section class="inspector-section"><h2 class="inspector-section-title" id="role-responsible-label">${t('Responsible')}</h2><div class="field-group"><div id="role-responsible"></div></div></section>`
      : '';
    // The AI interview questions are part of the job details but come LAST, below the candidate-details step.
    const aiSection = selected.type === 'candidateInfo' ? '<section class="inspector-section"><h2 class="inspector-section-title"><label for="role-interview-language">' + t('Job language') + '</label></h2><div class="field-group" id="role-language-group"><select class="select-input" id="role-interview-language"></select><small class="field-help" id="role-language-help"></small></div></section><section class="inspector-section"><div class="field-label-row inspector-section-head"><h2 class="inspector-section-title" id="role-ai-questions-label">' + t('AI interview questions') + '</h2><button type="button" class="icon-btn expand-btn" id="expand-ai-questions" aria-label="' + t('Open the AI interview questions in a larger window') + '" title="' + t('Larger window') + '"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg></button></div><div class="field-group"><div id="role-ai-questions"></div></div></section>' : '';
    panel.innerHTML = `<div class="mobile-details-bar"><button type="button" class="btn btn-sm" id="close-node-details">← ${t('Back to board')}</button></div>${roleSettings}<section class="inspector-section"><h2 class="inspector-section-title">${esc(title)}</h2><div id="node-editor"></div></section>${aiSection}`;
    panel.querySelector('#close-node-details')?.addEventListener('click', closeNodeDetailsOnPhone);
    let refreshLanguage = () => {}; // set below, once the language field exists; the larger description window calls it too
    const syncRole = (key, value) => { flow[key] = value; const crumb = document.querySelector('.crumb-title'); if (crumb && key === 'jobTitle') crumb.textContent = value || t('Untitled role'); save(); };
    panel.querySelector('#role-company-profile')?.addEventListener('change', event => { const company = companies.find(item => item.id === event.target.value) || null; flow.companyId = company?.id || null; flow.companyProfile = companySnapshot(company); flow.companyName = company?.name || workspace.name; save(); });
    panel.querySelector('#role-title')?.addEventListener('input', event => syncRole('jobTitle', event.target.value));
    panel.querySelector('#role-description')?.addEventListener('input', event => syncRole('jobDescription', event.target.value));
    // Work model: remote, hybrid or on-site (or not informed). Hybrid and on-site also ask where, with the same city list as the candidate form.
    const workModeSelect = panel.querySelector('#role-work-mode'), workLocationGroup = panel.querySelector('#role-work-location-group'), workLocationInput = panel.querySelector('#role-work-location');
    const remoteGroup = panel.querySelector('#role-remote-countries-group');
    if (workModeSelect && workLocationGroup && workLocationInput && remoteGroup) {
      // Where the job is (owner rule, 2026-12-18): on-site and hybrid ask for the city ("Current location"), remote asks for the countries
      // candidates may live in ("Candidates from", several or Global). Both are required to publish once a work model is chosen.
      const chips = remoteGroup.querySelector('#role-remote-chips'), countryInput = remoteGroup.querySelector('#role-remote-country'), globalSwitch = remoteGroup.querySelector('#role-remote-global');
      const language = window.PathwayI18n.language;
      const countryName = code => window.PathwayGeo ? window.PathwayGeo.countryDisplayName(code, language) : code;
      const paintWhere = () => {
        const mode = workModeSelect.value;
        workLocationGroup.hidden = !(mode === 'hybrid' || mode === 'onsite');
        remoteGroup.hidden = mode !== 'remote';
        const codes = C.remoteCountriesOf(flow.remoteCountries);
        const isGlobal = codes[0] === C.REMOTE_GLOBAL;
        globalSwitch.checked = isGlobal;
        countryInput.disabled = isGlobal;
        chips.innerHTML = isGlobal ? '' : codes.map(code => '<span class="perm-chip remote-country-chip">' + esc(countryName(code)) + '<button type="button" class="remote-country-remove" data-remove-country="' + esc(code) + '" aria-label="' + esc(t('Remove {country}', { country: countryName(code) })) + '">×</button></span>').join('');
        panel.querySelector('#role-work-location-error').hidden = workLocationGroup.hidden || Boolean(workLocationInput.value.trim());
        panel.querySelector('#role-remote-error').hidden = remoteGroup.hidden || codes.length > 0;
      };
      const setCountries = codes => { flow.remoteCountries = C.remoteCountriesOf(codes); paintWhere(); save(); };
      workModeSelect.value = C.WORK_MODES.includes(flow.workMode) ? flow.workMode : '';
      if (window.PathwayGeo) {
        window.PathwayGeo.enhanceForm(workLocationGroup, window.PathwayI18n.forLanguage(language));
        window.PathwayGeo.attachCombobox(countryInput, { items: window.PathwayGeo.countryItems(language), strict: true, maxResults: 300 });
      }
      paintWhere();
      workModeSelect.addEventListener('change', () => {
        // Switching the work model clears the "where" that no longer applies.
        if (workModeSelect.value !== 'hybrid' && workModeSelect.value !== 'onsite') { workLocationInput.value = ''; flow.workLocation = ''; }
        if (workModeSelect.value !== 'remote') flow.remoteCountries = [];
        flow.workMode = workModeSelect.value; paintWhere(); save();
      });
      // A suggestion picked from the list fires 'change', typing fires 'input': both save.
      ['input', 'change'].forEach(name => workLocationInput.addEventListener(name, () => { syncRole('workLocation', workLocationInput.value.trim()); paintWhere(); }));
      // A country picked from the list becomes a chip and the field is emptied for the next one.
      countryInput.addEventListener('change', () => {
        const value = window.PathwayGeo ? window.PathwayGeo.countryValue(countryInput.value, language) : '';
        const entry = window.PathwayGeo && window.PathwayGeo.COUNTRIES.find(country => country[1] === value);
        if (!entry) return;
        countryInput.value = '';
        setCountries([...C.remoteCountriesOf(flow.remoteCountries), entry[0]]);
      });
      chips.addEventListener('click', event => {
        const button = event.target instanceof Element ? event.target.closest('[data-remove-country]') : null;
        if (button) setCountries(C.remoteCountriesOf(flow.remoteCountries).filter(code => code !== button.dataset.removeCountry));
      });
      globalSwitch.addEventListener('change', () => setCountries(globalSwitch.checked ? [C.REMOTE_GLOBAL] : []));
    }
    panel.querySelector('#expand-description')?.addEventListener('click', () => openJobDescriptionEditor(flow.jobDescription || '', value => { syncRole('jobDescription', value); const small = panel.querySelector('#role-description'); if (small) small.value = value; refreshLanguage(); requirementsField?.refresh(); }));
    const responsibleHost = panel.querySelector('#role-responsible');
    if (responsibleHost) mountResponsibleField(responsibleHost, 'role-responsible-label', () => flow.responsibleIds || [], ids => { flow.responsibleIds = ids; save({ internal: true }); });
    // Like the responsible people, the questions are never shown to candidates, so editing them does not count as an unpublished change.
    const questionsOptions = {
      saveButtons: true,
      generate: others => window.PathwayBackend.generateInterviewQuestion({ workspaceId: workspace.id, flowId: flow.cloudId, jobTitle: flow.jobTitle, description: panel.querySelector('#role-description')?.value ?? flow.jobDescription, existing: others })
    };
    const questionsGet = () => flow.interviewQuestions || [], questionsSet = list => { flow.interviewQuestions = list; save({ internal: true }); };
    const questionsField = mountInterviewQuestionsField(panel.querySelector('#role-ai-questions'), questionsGet, questionsSet, questionsOptions);
    panel.querySelector('#expand-ai-questions')?.addEventListener('click', () => openInterviewQuestionsEditor(questionsField, questionsGet, questionsSet, questionsOptions));
    refreshLanguage = mountInterviewLanguageField(panel, flow, save);
    // The requirements editor follows the description: its line is shown or noted as left out while the description is too short.
    const requirementsField = mountResumeRequirementsField(panel.querySelector('#role-requirements'), flow, save, () => panel.querySelector('#role-description')?.value ?? flow.jobDescription);
    const requirementsDescription = () => panel.querySelector('#role-description')?.value ?? flow.jobDescription;
    panel.querySelector('#expand-requirements')?.addEventListener('click', () => openResumeRequirementsEditor(requirementsField, flow, save, requirementsDescription));
    if (requirementsField) { let reqTimer = 0; panel.querySelector('#role-description')?.addEventListener('input', () => { clearTimeout(reqTimer); reqTimer = setTimeout(requirementsField.refresh, 500); }); }
    const editor = panel.querySelector('#node-editor');
    if (selected.type === 'candidateInfo') {
      editor.innerHTML = `<div class="section-small">${t('Always included')}</div>${[['name', t('Full name')], ['email', t('Email address')], ['resume', t('Resume link')]].map(([key, label]) => `<label class="locked-field"><input type="checkbox" class="check" checked disabled><span>${label}</span><small>${t('Required')}</small></label>`).join('')}<div class="section-small">${t('Additional details')}</div>${C.OPTIONAL_FIELDS.map(field => `<label class="toggle-field"><span>${esc(t(field.label))}${field.hint ? `<small>${esc(t(field.hint))}</small>` : ''}</span><input type="checkbox" class="check optional-field" data-field="${esc(field.key)}" ${flow.candidateInfoFields[field.key] ? 'checked' : ''}></label>`).join('')}`;
      editor.querySelectorAll('.optional-field').forEach(input => input.addEventListener('change', event => { flow.candidateInfoFields[event.target.dataset.field] = event.target.checked; save(); drawCanvas(); }));
    } else if (selected.type === 'end') {
      editor.innerHTML = `<div class="field-group"><label for="end-title">${t('Completion title')}</label><input class="text-input locked-input" id="end-title" value="${esc(t(C.END_LABEL))}" disabled readonly aria-describedby="end-title-help"><small class="field-help" id="end-title-help">${t('Fixed text. Every candidate sees the standard confirmation screen.')}</small></div><div class="inspector-note">${t('This is the last step of the journey. Candidates who reach it are saved in New, unless an Auto-fail answer on the way sends them to Failed. You can create more than one ending.')}</div><button class="btn btn-sm btn-danger" id="remove-step" style="margin-top:14px">${t('Delete end step')}</button>`;
      editor.querySelector('#remove-step').addEventListener('click', () => deleteNode(selected.id));
    } else {
      editor.innerHTML = `<div class="field-group"><label for="node-label">${t('Question')}</label><textarea class="text-area" id="node-label" style="min-height:76px">${esc(selected.label)}</textarea></div>${selected.type === 'shortText' ? `<label class="numeric-only-toggle"><span>${t('Numbers only')}</span><span class="numeric-only-switch"><input id="numeric-only" type="checkbox" role="switch" ${selected.numericOnly ? 'checked' : ''}><span class="numeric-only-track" aria-hidden="true"></span></span></label>` : ''}${selected.type === 'singleChoice' || selected.type === 'multiChoice' ? `<div class="section-small">${t('Answer options')}</div><div id="options-editor">${selected.options.map((option, index) => `<div class="option-edit has-autofail"><input class="text-input option-value" data-index="${index}" value="${esc(option)}" aria-label="${t('Answer option {number}', { number: index + 1 })}"><label class="option-autofail" title="${t('Candidates who give this answer still finish the questions, then land in Failed.')}"><input type="checkbox" class="check option-autofail-check" data-index="${index}" ${(selected.autoFailOptions || []).includes(option) ? 'checked' : ''}><span>${t('Auto-fail')}</span></label><button class="icon-btn delete-option" data-index="${index}" aria-label="${t('Remove option')}"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`).join('')}</div><button class="add-option" id="add-option">＋ ${t('Add an option')}</button><p class="connection-help autofail-help">${t('Auto-fail: candidates who give that answer still finish all the questions, then land in Failed. The option does not need to connect to an ending.')}</p>` : ''}${selected.type === 'shortText' && selected.numericOnly ? `<div class="field-group autofail-below"><label for="autofail-mode">${t('Auto-fail (optional)')}</label><select class="select-input" id="autofail-mode" style="font-size:12px"><option value="below" ${autoFailMode(selected) === 'below' ? 'selected' : ''}>${t('Auto-fail if below')}</option><option value="above" ${autoFailMode(selected) === 'above' ? 'selected' : ''}>${t('Auto-fail if above')}</option></select><input class="text-input" id="autofail-value" type="number" inputmode="numeric" min="0" step="1" style="margin-top:8px" aria-label="${autoFailMode(selected) === 'above' ? t('Auto-fail if above') : t('Auto-fail if below')}" placeholder="${autoFailMode(selected) === 'above' ? t('e.g. 6000') : t('e.g. 4')}" value="${(autoFailMode(selected) === 'above' ? selected.autoFailAbove : selected.autoFailBelow) ?? ''}"><p class="connection-help">${autoFailMode(selected) === 'above' ? t('Candidates who enter a larger number still finish the questions, then land in Failed.') : t('Candidates who enter a smaller number still finish the questions, then land in Failed.')}</p></div>` : ''}<div class="inspector-note">${selected.type === 'singleChoice' ? t('Each option needs its own connection. Drag a port from an answer row to the step that should follow it.') : selected.type === 'multiChoice' ? t('Candidates can select multiple answers. Connect this question to one next step.') : selected.numericOnly ? t('Candidates must enter a number. Connect this question to its next step.') : t('Candidates can enter a free-text answer. Connect this question to its next step.')}</div><button class="btn btn-sm btn-danger" id="remove-step" style="margin-top:14px">${t('Delete step')}</button>`;
      editor.querySelector('#node-label').addEventListener('input', event => { selected.label = event.target.value; save(); updateNodeLabel(selected); });
      const numericToggle = editor.querySelector('#numeric-only');
      numericToggle?.addEventListener('change', event => { selected.numericOnly = event.target.checked; if (!selected.numericOnly) { delete selected.autoFailBelow; delete selected.autoFailAbove; autoFailDraft.delete(selected.id); } save(); drawCanvas(); drawInspector(); });
      // One rule per number question: fail below a minimum OR above a maximum. Changing the choice moves the typed number to the other rule.
      editor.querySelector('#autofail-value')?.addEventListener('input', event => {
        const raw = event.target.value.trim(), value = Math.floor(Number(raw));
        const key = autoFailMode(selected) === 'above' ? 'autoFailAbove' : 'autoFailBelow';
        delete selected.autoFailBelow; delete selected.autoFailAbove;
        if (raw !== '' && Number.isFinite(value) && value >= 0) selected[key] = value;
        save(); drawCanvas();
      });
      editor.querySelector('#autofail-mode')?.addEventListener('change', event => {
        const current = Number.isInteger(selected.autoFailAbove) ? selected.autoFailAbove : selected.autoFailBelow;
        delete selected.autoFailBelow; delete selected.autoFailAbove;
        if (Number.isInteger(current)) selected[event.target.value === 'above' ? 'autoFailAbove' : 'autoFailBelow'] = current;
        autoFailDraft.set(selected.id, event.target.value);
        save(); drawCanvas(); drawInspector();
      });
      editor.querySelectorAll('.option-autofail-check').forEach(box => box.addEventListener('change', event => {
        const option = selected.options[Number(event.target.dataset.index)];
        const flagged = new Set(selected.autoFailOptions || []);
        if (event.target.checked) flagged.add(option); else flagged.delete(option);
        if (flagged.size) selected.autoFailOptions = [...flagged]; else delete selected.autoFailOptions;
        save(); drawCanvas();
      }));
      editor.querySelectorAll('.option-value').forEach(input => input.addEventListener('change', event => changeOption(selected, Number(event.target.dataset.index), event.target.value)));
      editor.querySelectorAll('.delete-option').forEach(button => button.addEventListener('click', () => removeOption(selected, Number(button.dataset.index))));
      const addOption = editor.querySelector('#add-option'); if (addOption) addOption.addEventListener('click', () => { selected.options.push(t('Option {number}', { number: selected.options.length + 1 })); save(); drawCanvas(); drawInspector(); });
      editor.querySelector('#remove-step').addEventListener('click', () => deleteNode(selected.id));
    }
  }
  // Which rule a number question has: "above" when a maximum is set (or was just chosen and is still empty), otherwise "below" (the original rule).
  const autoFailDraft = new Map(); // the choice made on a number question that has no number yet (on screen only, never saved)
  function autoFailMode(node) {
    if (Number.isInteger(node.autoFailAbove)) return 'above';
    if (Number.isInteger(node.autoFailBelow)) return 'below';
    return autoFailDraft.get(node.id) === 'above' ? 'above' : 'below';
  }

  function updateNodeLabel(node) { const element = document.querySelector(`.node[data-node="${CSS.escape(node.id)}"] .node-title`); if (element) element.textContent = node.label; }
  function changeOption(node, index, rawValue) {
    const value = rawValue.trim() || t('Option {number}', { number: index + 1 }); const old = node.options[index];
    if (node.options.some((option, i) => i !== index && option.toLowerCase() === value.toLowerCase())) { showToast(t('Each answer option needs a unique label.')); drawInspector(); return; }
    node.options[index] = value;
    if (Array.isArray(node.autoFailOptions)) node.autoFailOptions = node.autoFailOptions.map(option => option === old ? value : option);
    currentFlow().edges.forEach(edge => { if (edge.fromNodeId === node.id && edge.optionValue === old) edge.optionValue = value; });
    save(); drawCanvas(); drawInspector();
  }
  function removeOption(node, index) {
    if (node.options.length <= 2) { showToast(t('Keep at least two answer options.')); return; }
    const [removed] = node.options.splice(index, 1);
    if (Array.isArray(node.autoFailOptions)) { node.autoFailOptions = node.autoFailOptions.filter(option => option !== removed); if (!node.autoFailOptions.length) delete node.autoFailOptions; }
    currentFlow().edges = currentFlow().edges.filter(edge => !(edge.fromNodeId === node.id && edge.optionValue === removed)); save(); drawCanvas(); drawInspector();
  }

  function showNodePicker() {
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Build your journey')}</div><h2>${t('Add a step')}</h2><p>${t('Pick the kind of answer you need from candidates.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="type-picker"><button class="type-choice" data-type="shortText"><strong>${t('Short answer')}</strong><span>${t('An open-ended written response.')}</span></button><button class="type-choice" data-type="singleChoice"><strong>${t('Choose one')}</strong><span>${t('Route each answer down its own path.')}</span></button><button class="type-choice" data-type="multiChoice"><strong>${t('Choose many')}</strong><span>${t('Let candidates select all that apply.')}</span></button><button class="type-choice" data-type="end"><strong>${t('Ending')}</strong><span>${t('Show a final message and finish the flow.')}</span></button></div><div class="modal-actions"><button class="btn" data-close>${t('Cancel')}</button></div>`);
    modalRoot.querySelectorAll('.type-choice').forEach(button => button.addEventListener('click', () => { addNode(button.dataset.type); closeModal(); }));
  }
  // A new step appears loose, in the part of the canvas the person is looking at; nothing is reconnected, they decide where it goes.
  function newNodeSpot(flow) {
    const view = document.getElementById('workspace'), stage = document.getElementById('canvas-stage');
    const width = stage ? stage.offsetWidth : 1840, height = stage ? stage.offsetHeight : 1080;
    let x = (view ? (view.scrollLeft + view.clientWidth / 2) / canvasZoom : 600) - 122, y = (view ? (view.scrollTop + view.clientHeight / 2) / canvasZoom : 340) - 70;
    const taken = (px, py) => flow.nodes.some(node => Math.abs(node.x - px) < 270 && Math.abs(node.y - py) < 180);
    for (let attempt = 0; attempt < 14 && taken(x, y); attempt += 1) { x += 40; y += 40; }
    return { x: Math.min(Math.max(24, x), Math.max(24, width - 270)), y: Math.min(Math.max(24, y), Math.max(24, height - 190)) };
  }
  function addNode(type) {
    const flow = currentFlow(); const spot = newNodeSpot(flow); const newNode = C.createNode(type, spot.x, spot.y, {
      shortText: t('A question for your candidate'), singleChoice: t('Choose one option'), multiChoice: t('Select all that apply'),
      options: [t('Option one'), t('Option two')]
    });
    flow.nodes.push(newNode);
    selectedId = newNode.id; save(); drawCanvas(); drawInspector();
  }
  function deleteNode(id) {
    const flow = currentFlow(); const doomed = flow.nodes.find(node => node.id === id); if (!doomed || doomed.type === 'candidateInfo') return;
    if (doomed.type === 'end' && flow.nodes.filter(node => node.type === 'end').length === 1) { showToast(t('Keep at least one ending in the journey.')); return; }
    const snapshot = JSON.parse(JSON.stringify({ nodes: flow.nodes, edges: flow.edges })); const selectedBefore = selectedId;
    const incoming = flow.edges.filter(edge => edge.toNodeId === id);
    const outgoing = flow.edges.filter(edge => edge.fromNodeId === id);
    let bypass = null;
    if (doomed.type === 'end') bypass = flow.nodes.find(node => node.type === 'end' && node.id !== id);
    else if (outgoing.length === 1 && outgoing[0].optionValue == null) bypass = flow.nodes.find(node => node.id === outgoing[0].toNodeId);
    flow.nodes = flow.nodes.filter(node => node.id !== id);
    flow.edges = flow.edges.filter(edge => edge.fromNodeId !== id && edge.toNodeId !== id);
    if (bypass) incoming.forEach(edge => flow.edges.push({ ...edge, id: C.uid('edge'), toNodeId: bypass.id }));
    const info = flow.nodes.find(node => node.type === 'candidateInfo');
    if (!flow.edges.some(edge => edge.fromNodeId === info.id)) {
      const end = flow.nodes.find(node => node.type === 'end'); if (end) flow.edges.push({ id: C.uid('edge'), fromNodeId: info.id, toNodeId: end.id });
    }
    selectedId = info.id; mobileEditorView = 'board'; save(); renderEditor(); offerUndoDelete(currentId, snapshot, selectedBefore);
  }

  function openPreview() {
    const flow = currentFlow();
    modalRoot.innerHTML = `<div class="preview-overlay"><div class="preview-window" id="preview-window"><div id="candidate-preview"></div></div><button class="preview-close" id="close-preview">✕ &nbsp;${t('Exit preview')}</button></div>`;
    const finish = () => { if (previewController) previewController.destroy(); modalRoot.innerHTML = ''; previewController = null; };
    modalRoot.querySelector('#close-preview').addEventListener('click', finish);
    // The preview is in the job's language, exactly as candidates will see it (the button above follows the recruiter's language).
    previewController = window.PathwayCandidate.mountCandidate(modalRoot.querySelector('#candidate-preview'), flow, { preview: true, onFinish: finish, language: flow.interviewLanguage || null, brandColor: companies.find(item => item.id === flow.companyId)?.primaryColor || '' });
  }

  async function copyJobUrl() { return copyFlowUrl(currentFlow()); }

  // ---- Publication settings (2026-12-18, plano-pagina-carreira.md section 5): where the job is published and until when.
  // The Nellio job page is always on; the company career page needs the page of the job's company turned on (Companies) and a paid plan;
  // the closing date is optional: applications stop at the end of that day (the person's own time zone) and the link stays, so a new or
  // cleared date reopens the job there. The same window publishes (mode 'publish') and changes a published job (mode 'edit').
  // Google Jobs (plano-google-vagas.md): on by default for a job never published before; a job on the career page is always on Google
  // (the switch is then checked and locked). Google needs a description, a work model and a place it can read (a country).
  const dayValue = iso => { const date = iso ? new Date(iso) : null; return date && Number.isFinite(date.getTime()) ? date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0') : ''; };
  const endOfDay = value => { const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || ''); return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59, 999).toISOString() : null; };
  const shortDay = iso => new Date(iso).toLocaleDateString(window.PathwayI18n.language, { day: '2-digit', month: '2-digit' });
  const flowIsClosed = flow => Boolean(flow && flow.closesAt && Date.parse(flow.closesAt) <= Date.now());
  function careerPageAvailable(flow) {
    const company = companies.find(item => item.id === flow.companyId);
    return Boolean(subscription?.active && company && company.careerEnabled);
  }
  function publicationSummary(flow) {
    const parts = [t('Nellio')];
    if (flow.careerPage) parts.push(t('Career page'));
    if (flow.googleJobs) parts.push(t('Google'));
    if (flowIsClosed(flow)) parts.push(t('Closed on {date}', { date: shortDay(flow.closesAt) }));
    else if (flow.closesAt) parts.push(t('Applications until {date}', { date: shortDay(flow.closesAt) }));
    return parts.join(' · ');
  }
  // The card shows the publication settings as one quiet line of small icons next to the status (owner, 2026-12-19: pills wrapped and
  // looked broken): the closing date (calendar + day), the career page (building) and Google Jobs ("G"); the full text is the tooltip.
  const PUB_ICONS = {
    date: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>',
    career: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21V5.5A1.5 1.5 0 0 1 5.5 4h8A1.5 1.5 0 0 1 15 5.5V21M15 10h3.5a1.5 1.5 0 0 1 1.5 1.5V21M2.5 21h19M8 8h3M8 12h3M8 16h3"/></svg>',
    google: '<span class="flow-pub-g" aria-hidden="true">G</span>'
  };
  function publicationTagsHtml(flow) {
    if (flow.publicationStatus !== 'published') return '';
    const item = (icon, label, text, extra = '') => '<span class="flow-pub-item' + extra + '" title="' + esc(label) + '" aria-label="' + esc(label) + '" role="img">' + icon + (text ? '<span aria-hidden="true">' + esc(text) + '</span>' : '') + '</span>';
    const items = [];
    if (flowIsClosed(flow)) items.push(item(PUB_ICONS.date, t('Applications closed'), t('Closed'), ' is-closed'));
    else if (flow.closesAt) items.push(item(PUB_ICONS.date, t('Applications until {date}', { date: shortDay(flow.closesAt) }), shortDay(flow.closesAt)));
    if (flow.careerPage) items.push(item(PUB_ICONS.career, t('Listed on the career page'), ''));
    if (flow.googleJobs) items.push(item(PUB_ICONS.google, t('Listed on Google Jobs'), ''));
    return items.length ? '<span class="flow-pub-info">' + items.join('') + '</span>' : '';
  }
  // What Google Jobs still needs from this job ('' when nothing): a description, a work model and, on site, a place with a country.
  function googleJobsProblem(flow) {
    if (!String(flow.jobDescription || '').trim()) return t('Add a job description to list the job on Google.');
    if (!flow.workMode) return t('Choose the work model (remote, hybrid or on-site) to list the job on Google.');
    if ((flow.workMode === 'onsite' || flow.workMode === 'hybrid') && window.PathwayJobSeo && !window.PathwayJobSeo.placeAddress(flow.workLocation)) return t('Choose the job location from the list, so Google knows the country.');
    return '';
  }
  function showPublicationWindow(flow, mode, onDone) {
    if (!flow) return;
    const editing = mode === 'edit';
    const canCareer = careerPageAvailable(flow);
    const company = companies.find(item => item.id === flow.companyId);
    // First publication: the career page starts on when the company has one (the reason to turn it on); afterwards, what was chosen.
    const careerOn = canCareer && (editing || flow.publishedAt ? flow.careerPage : true);
    let link = '';
    if (editing) { try { link = window.PathwayBackend.getPublishedJobUrl(flow); } catch (_) { link = ''; } }
    const savedDay = dayValue(flow.closesAt);
    const canGoogle = Boolean(subscription?.active);
    const googleOn = canGoogle && (careerOn || (editing || flow.publishedAt ? flow.googleJobs === true : true));
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${editing ? t('Publication') : t('Before you publish')}</div><h2>${t('Where to publish')}</h2><p>${esc(flow.jobTitle || t('Untitled role'))}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div>`
      + (link ? `<div class="publish-link" id="share-url">${esc(link)}</div>` : '')
      + `<div class="publication-options"><div class="field-group"><label class="iv-switch"><input type="checkbox" role="switch" checked disabled><span class="iv-switch-track" aria-hidden="true"></span><span class="iv-switch-text">${t('Nellio job page')}</span></label><small class="field-help">${t('Always on: the job link you share.')}</small></div>`
      + `<div class="field-group"><label class="iv-switch"><input type="checkbox" id="pub-career" role="switch"${careerOn ? ' checked' : ''}${canCareer ? '' : ' disabled'}><span class="iv-switch-track" aria-hidden="true"></span><span class="iv-switch-text">${t('Company career page')}</span></label><small class="field-help">${canCareer ? t('The job is listed on the career page of {company}.', { company: esc(company.name) }) : !subscription?.active ? t('The career page is part of the paid plans.') : !company ? t('Choose a company for this job to list it on a career page.') : t('Turn on the career page of the job’s company in Companies to list it there.')}</small></div>`
      + `<div class="field-group"><label class="iv-switch"><input type="checkbox" id="pub-google" role="switch"${googleOn ? ' checked' : ''}${canGoogle && !careerOn ? '' : ' disabled'}><span class="iv-switch-track" aria-hidden="true"></span><span class="iv-switch-text">${t('Google Jobs')}</span></label><small class="field-help" id="pub-google-help"></small><small class="field-error" id="pub-google-error" role="alert" hidden></small></div>`
      + `<div class="field-group"><label for="pub-closes">${t('Applications close on')}</label><div class="publication-date-row"><input class="text-input" type="date" id="pub-closes" value="${esc(savedDay)}" min="${esc(dayValue(new Date().toISOString()))}"><button type="button" class="btn btn-sm" id="pub-closes-clear">${t('No date')}</button></div><small class="field-help">${t('Optional. Applications stop at the end of this day. Changing or clearing the date reopens the job on the same link.')}</small><small class="field-error" id="pub-error" role="alert" hidden></small></div></div>`
      + `<div class="modal-actions"><button class="btn modal-action-start" data-close>${t('Cancel')}</button>${link ? `<button class="btn" id="copy-job-url">${ICONS.copy} &nbsp;${t('Copy link')}</button>` : ''}<button class="btn btn-primary" id="pub-confirm">${editing ? t('Save') : t('Publish') + ' ↗'}</button></div>`);
    const dateInput = modalRoot.querySelector('#pub-closes'), error = modalRoot.querySelector('#pub-error');
    const careerBox = modalRoot.querySelector('#pub-career'), googleBox = modalRoot.querySelector('#pub-google');
    const googleHelp = modalRoot.querySelector('#pub-google-help'), googleError = modalRoot.querySelector('#pub-google-error');
    // The career page turns Google on and locks it; turning the career page off gives the choice back.
    const paintGoogle = () => {
      if (canGoogle && careerBox.checked) { googleBox.checked = true; googleBox.disabled = true; }
      else googleBox.disabled = !canGoogle;
      googleHelp.textContent = !canGoogle ? t('Google Jobs is part of the paid plans.')
        : careerBox.checked ? t('Jobs on the career page always appear on Google.')
        : t('The job can show up in Google’s job search. It leaves Google when it closes or is unpublished.');
      const problem = googleBox.checked ? googleJobsProblem(flow) : '';
      googleError.textContent = problem; googleError.hidden = !problem;
    };
    paintGoogle();
    careerBox.addEventListener('change', paintGoogle);
    googleBox.addEventListener('change', paintGoogle);
    modalRoot.querySelector('#pub-closes-clear').addEventListener('click', () => { dateInput.value = ''; error.hidden = true; });
    modalRoot.querySelector('#copy-job-url')?.addEventListener('click', () => copyFlowUrl(flow));
    modalRoot.querySelector('#pub-confirm').addEventListener('click', async event => {
      const button = event.currentTarget;
      const options = {};
      if (canCareer) options.careerPage = careerBox.checked;
      if (canGoogle) options.googleJobs = googleBox.checked;
      if (options.googleJobs && googleJobsProblem(flow)) { paintGoogle(); googleError.scrollIntoView({ block: 'nearest' }); return; }
      // The same day as before keeps the saved moment (a closed job keeps its past date); a new day must still be ahead.
      options.closesAt = dateInput.value === savedDay ? (flow.closesAt || null) : endOfDay(dateInput.value);
      if (dateInput.value && dateInput.value !== savedDay && !(Date.parse(options.closesAt) > Date.now())) { error.textContent = t('Choose a closing date in the future.'); error.hidden = false; return; }
      if (!editing) { onDone(options); return; }
      button.disabled = true;
      try {
        await window.PathwayBackend.setFlowPublication(flow, workspace, options);
        closeModal(); showToast(t('Publication settings saved.'));
        if (onDone) onDone(options);
      } catch (failure) { button.disabled = false; error.textContent = t(failure.message || 'The publication settings could not be saved.'); error.hidden = false; }
    });
  }
  async function copyFlowUrl(flow, closeOnSuccess = false) {
    let link;
    try { link = window.PathwayBackend.getPublishedJobUrl(flow); }
    catch (error) { showToast(t(error.message || 'This flow has no active public link.')); return; }
    try {
      await copyText(link);
      if (closeOnSuccess) closeModal();
      showToast(t('Public job link copied.'));
    } catch (_) {
      setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Public job link')}</div><h2>${t('Copy this link to share the role.')}</h2><p>${t('This URL opens the published candidate experience.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><input class="text-input" id="job-link-fallback" aria-label="${t('Public job link')}" readonly value="${esc(link)}"><div class="modal-actions"><button class="btn btn-primary" id="copy-job-link-fallback">${t('Copy job link')}</button></div>`);
      const input = modalRoot.querySelector('#job-link-fallback'); input.focus(); input.select();
      modalRoot.querySelector('#copy-job-link-fallback').addEventListener('click', async () => {
        try { await copyText(link); closeModal(); showToast(t('Public job link copied.')); }
        catch (_) { input.focus(); input.select(); showToast(t('Link selected. Copy it to your clipboard.')); }
      });
    }
  }

  async function unpublishFlow() {
    const flow = currentFlow();
    const button = root.querySelector('#publish-btn');
    if (!flow || !button) return;
    button.disabled = true; button.textContent = t('Unpublishing…');
    try {
      await window.PathwayBackend.unpublishFlow(flow, workspace);
      renderEditor();
      showToast(t('Flow returned to draft. Existing public links are now inactive.'));
    } catch (error) {
      button.disabled = false; button.textContent = t('Unpublish') + ' ↘';
      showToast(error.message || t('This flow could not be unpublished.'));
    }
  }

  async function publishFlow() {
    if (!subscription?.active) { showPlanChoice(); return; }
    if (overCompanyLimit()) { showChooseCompanyModal(); return; } // a Business workspace with several companies must keep one first
    const flow = currentFlow();
    C.lockEndSteps(flow);
    try { C.normalizeFlow(flow); const where = C.jobLocationProblem(flow); if (where) throw new Error(where); }
    catch (error) {
      // The checks of pathway.js write English sentences; the known ones are translated here.
      setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Before you publish')}</div><h2>${t('Your journey needs one more pass.')}</h2><p>${esc(t(error.message))}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="modal-actions"><button class="btn btn-primary" data-close>${t('Back to the builder')}</button></div>`); return;
    }
    showPublicationWindow(flow, 'publish', options => publishWithOptions(flow, options));
  }

  async function publishWithOptions(flow, options) {
    closeModal();
    const publishButton = root.querySelector('#publish-btn');
    if (publishButton) { publishButton.disabled = true; publishButton.textContent = t('Publishing…'); }
    let link;
    try { const token = await window.PathwayBackend.publishFlow(flow, workspace, options); renderEditor(); link = window.PathwayBackend.publishedJobUrl(token); }
    catch (error) { if (publishButton) { publishButton.disabled = false; publishButton.textContent = t('Publish') + ' ↗'; } showToast(error.message || t('This application could not be published.')); return; }
    setModal(`<div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Published snapshot')}</div><h2>${t('Your job page is ready to share.')}</h2><p>${t('Candidates see the currently published version. Use Publish changes to update this same job link after editing.')}</p></div><button class="modal-x" data-close aria-label="${t('Close')}">×</button></div><div class="publish-link" id="share-url">${esc(link)}</div><div class="modal-actions"><button class="btn" id="open-link">${t('Open candidate page')}</button><button class="btn btn-primary" id="copy-link">${ICONS.copy} &nbsp;${t('Copy link')}</button></div>`);
    modalRoot.querySelector('#copy-link').addEventListener('click', async () => {
      try { await copyText(link); showToast(t('Application link copied.')); closeModal(); }
      catch (_) { const selection = window.getSelection(); const range = document.createRange(); range.selectNodeContents(modalRoot.querySelector('#share-url')); selection.removeAllRanges(); selection.addRange(range); showToast(t('Select and copy the highlighted link.')); }
    });
    modalRoot.querySelector('#open-link').addEventListener('click', () => window.open(link, '_blank', 'noopener'));
  }

  async function publishFlowChanges(event) {
    const flow = currentFlow();
    if (!flow || !event?.currentTarget || publishingFlows.has(flow)) return;
    C.lockEndSteps(flow);
    try { C.normalizeFlow(flow); const where = C.jobLocationProblem(flow); if (where) throw new Error(where); }
    catch (error) { showToast(t(error.message || 'This flow needs a fix before it can be published.')); return; }
    const editRevision = flowEditRevisions.get(flow) || 0;
    publishingFlows.add(flow); publishingCount += 1;
    clearTimeout(cloudSaveTimer);
    clearTimeout(saveTimer);
    updatePublicationNotice();
    const indicator = root.querySelector('.save-indicator');
    if (indicator) indicator.innerHTML = '<span class="status-dot"></span> ' + t('Saving & publishing…');
    let savedToWorkspace = false;
    try {
      await window.PathwayBackend.saveFlow(flow, workspace);
      savedToWorkspace = true;
      if (indicator?.isConnected) indicator.innerHTML = '<span class="status-dot"></span> ' + t('Saved to workspace');
      const publishedAt = await window.PathwayBackend.updatePublishedFlow(flow, workspace);
      flow.publishedAt = publishedAt;
      if ((flowEditRevisions.get(flow) || 0) === editRevision) {
        flow.updatedAt = publishedAt;
        locallyUnpublishedFlows.delete(flow);
      }
      updatePublicationNotice();
      showToast((flowEditRevisions.get(flow) || 0) === editRevision
        ? t('Changes published to your existing job link.')
        : t('Changes published. Newer edits still need to be published.'));
    } catch (error) {
      if (indicator?.isConnected) indicator.innerHTML = savedToWorkspace
        ? '<span class="status-dot"></span> ' + t('Saved to workspace')
        : '<span class="save-failed">' + t('Save failed') + '</span>';
      showToast(t('Could not publish changes: {reason}', { reason: error.message || t('please try again') }));
    } finally {
      publishingFlows.delete(flow); publishingCount -= 1;
      updatePublicationNotice();
    }
  }

  window.addEventListener('pointerup', () => { if (connectFrom && window.pendingPointer) { connectFrom = null; window.pendingPointer = null; drawCanvas(); } });
  bindHeaderMenus();
  bindPermissionMultis();
  // Removed from the workspace that is open (for example by its owner): say so and open another one.
  window.addEventListener('pathway:workspace-lost', () => {
    showToast(t('You no longer have access to this workspace. Opening another one…'), 4500);
    setTimeout(() => { void openWorkspaceDashboard(); }, 2200);
  });
  new MutationObserver(() => { if (!root.querySelector('.plan-change-banner')) paintPlanChangeBanner(); }).observe(root, { childList: true });
  window.PathwayAuth.start(context => {
    workspace = context.workspace;
    setWorkspaceList(context.workspaces || []);
    frozenAt = context.frozenAt || null;
    user = context.user;
    myProfile = context.profile || null;
    // The language saved in the profile wins (empty = browser language); it is applied before the first screen is drawn.
    // A language chosen on the sign-in screen (kept in the browser), or else the one the browser is showing, is copied to a profile that has none yet:
    // the server (e-mails to the hiring team) cannot see the browser, so an empty profile would get English.
    if (myProfile && !myProfile.uiLanguage) {
      const chosen = window.PathwayI18n.preference || window.PathwayI18n.language;
      myProfile = { ...myProfile, uiLanguage: chosen };
      window.PathwayBackend.updateMyLanguage(chosen).catch(() => { /* kept in the browser; Settings can save it later */ });
    }
    if (myProfile) window.PathwayI18n.setPreference(myProfile.uiLanguage || null);
    window.PathwayBackend.syncAuthLanguage(window.PathwayI18n.language); // for the language of the account e-mails (password reset); fire and forget
    isOwner = Boolean(context.isOwner);
    teamMember = context.teamMember || null;
    subscription = context.subscription || { status: 'free', active: false, currentPeriodEnd: null, cancelAtPeriodEnd: false };
    flows = context.flows;
    companies = context.companies || [];
    applicants = []; applicantFilter = ''; applicantSearch = ''; applicantResponsible = ''; applicantAdvanced = [];
    flowFilters = { search: '', company: '', responsible: '' };
    if (!frozenAt) startNotifications();
    startSessionTimeout();
    planChange = null;
    if (isOwner && workspace) void refreshPlanChange();
    const requestedPage = window.location.hash.replace(/^#/, '');
    const query = new URLSearchParams(window.location.search);
    const checkoutComplete = query.get('checkout') === 'complete';
    const paymentMethodUpdated = query.get('billing') === 'payment-method-updated';
    if (checkoutComplete || paymentMethodUpdated) {
      window.history.replaceState({}, '', window.location.pathname + window.location.hash);
    }
    if (!workspace) { if (requestedPage === 'settings') renderSettings(); else renderNoWorkspace(); }
    else if (frozenAt) { if (requestedPage === 'settings') renderSettings(); else renderFrozenWorkspace(); }
    else if (requestedPage === 'my-companies') renderMyCompanies();
    else if (requestedPage === 'applicants') void renderApplicants();
    else if (requestedPage.startsWith('applicants=')) { // the link of the new-candidate e-mail
      const jobId = new URLSearchParams(requestedPage).get('applicants') || '';
      applicantFilter = /^[0-9a-f-]{36}$/i.test(jobId) ? jobId : ''; void renderApplicants();
    }
    else if (requestedPage === 'interviews') void renderInterviews();
    else if (requestedPage === 'workflows') void renderWorkflows();
    else if (requestedPage === 'reports') void renderReports();
    else if (requestedPage === 'diversity') void renderDiversity();
    else if (requestedPage === 'notifications') void renderNotifications();
    else if (requestedPage === 'my-plan') renderMyPlan();
    else if (requestedPage === 'my-team') void renderMyTeam();
    else if (requestedPage === 'settings') renderSettings();
    else if (requestedPage.startsWith('flow=')) {
      const savedFlow = flows.find(item => item.cloudId === requestedPage.slice(5));
      if (savedFlow && hasPermission('flows')) openFlow(savedFlow.id); else renderDashboard();
    }
    else if (requestedPage === 'dashboard' && !hasPermission('flows')) renderAccessMessage('flows');
    else renderDashboard();
    afterGoogleSignIn();
    if (checkoutComplete) void refreshSubscriptionAfterCheckout();
    if (paymentMethodUpdated) void syncPaymentMethodAfterPortal();
  });

  async function syncPaymentMethodAfterPortal() {
    try {
      await window.PathwayBackend.syncPaymentMethodFromCustomer();
      await loadCurrentCardSummary();
      showToast(t('Payment method updated for this subscription.'));
    } catch (error) {
      showToast(error.message || t('The updated card could not be applied. Please try again.'));
    }
  }
})();
