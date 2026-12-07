/* Culture fit (plano-fit-cultural.md, owner decisions 2026-12-07): the statements a candidate and a company sort, and their dimensions.
 *
 * Inspired by the Organizational Culture Profile (O'Reilly, Chatman & Caldwell, 1991), but the texts are Nellio's own (plain work language,
 * three languages, no statement that favours or penalises a group). The English text is the translation key: pt-BR and es live in locales/.
 * The ids and dimensions are KEPT IDENTICAL in supabase/functions/culture-test/logic.ts (a test checks), where the server scores the answers.
 * Changing a text changes the key in both dictionaries; changing an id or adding a statement needs a new SET (old tests keep their set).
 *
 * How a person answers (the "funnel"): 12 most important, then 6 of those, then 3 of those; then, from the 24 left, the 6 least important,
 * then 3 of those. Points per statement: top 3 = +3, 4th-6th = +2, 7th-12th = +1, not chosen = 0, 4th-6th least = -2, 3 least = -3.
 */
(function () {
  const SET = 'v1';
  const DIMENSIONS = [
    { key: 'innovation', label: 'Innovation' },
    { key: 'stability', label: 'Stability' },
    { key: 'people', label: 'People and respect' },
    { key: 'results', label: 'Results' },
    { key: 'precision', label: 'Precision' },
    { key: 'teamwork', label: 'Teamwork' },
    { key: 'pace', label: 'Pace and initiative' }
  ];
  const STATEMENTS = [
    { id: 'inn_new_ideas', dimension: 'innovation', text: 'Trying out new ideas' },
    { id: 'inn_suggest', dimension: 'innovation', text: 'Freedom to suggest changes' },
    { id: 'inn_mistakes', dimension: 'innovation', text: 'Learning from mistakes without blame' },
    { id: 'inn_opportunities', dimension: 'innovation', text: 'Being quick to seize new opportunities' },
    { id: 'inn_creativity', dimension: 'innovation', text: 'Room for creativity in everyday work' },
    { id: 'sta_processes', dimension: 'stability', text: 'Clear and predictable processes' },
    { id: 'sta_security', dimension: 'stability', text: 'Job security' },
    { id: 'sta_planned', dimension: 'stability', text: 'Changes planned well in advance' },
    { id: 'sta_rules', dimension: 'stability', text: 'Clear rules that everyone follows' },
    { id: 'sta_long_term', dimension: 'stability', text: 'Long-term plans that stay steady' },
    { id: 'peo_differences', dimension: 'people', text: 'Respect for differences' },
    { id: 'peo_balance', dimension: 'people', text: 'Balance between work and personal life' },
    { id: 'peo_feedback', dimension: 'people', text: 'Leaders who support and give feedback' },
    { id: 'peo_fairness', dimension: 'people', text: 'Fair treatment for everyone' },
    { id: 'peo_growth', dimension: 'people', text: 'Opportunities to learn and grow' },
    { id: 'res_goals', dimension: 'results', text: 'Work based on goals' },
    { id: 'res_recognition', dimension: 'results', text: 'Recognition for good performance' },
    { id: 'res_expectations', dimension: 'results', text: 'High expectations for results' },
    { id: 'res_ownership', dimension: 'results', text: 'Taking personal responsibility for results' },
    { id: 'res_pay', dimension: 'results', text: 'Pay linked to performance' },
    { id: 'pre_detail', dimension: 'precision', text: 'Attention to detail' },
    { id: 'pre_quality', dimension: 'precision', text: 'Quality over speed' },
    { id: 'pre_data', dimension: 'precision', text: 'Decisions based on data' },
    { id: 'pre_organized', dimension: 'precision', text: 'Being well organized' },
    { id: 'pre_careful', dimension: 'precision', text: 'Thinking carefully before acting' },
    { id: 'team_communication', dimension: 'teamwork', text: 'Communication between teams' },
    { id: 'team_collaboration', dimension: 'teamwork', text: 'Collaboration over competition' },
    { id: 'team_friends', dimension: 'teamwork', text: 'Making friends at work' },
    { id: 'team_sharing', dimension: 'teamwork', text: 'Sharing information openly' },
    { id: 'team_belonging', dimension: 'teamwork', text: 'A sense of belonging to the group' },
    { id: 'pace_fast', dimension: 'pace', text: 'Making decisions quickly' },
    { id: 'pace_autonomy', dimension: 'pace', text: 'Autonomy to act without waiting for approval' },
    { id: 'pace_dynamic', dimension: 'pace', text: 'A fast-paced, dynamic environment' },
    { id: 'pace_competition', dimension: 'pace', text: 'Healthy competition between people' },
    { id: 'pace_initiative', dimension: 'pace', text: 'Taking initiative' },
    { id: 'pace_challenges', dimension: 'pace', text: 'Taking on bold challenges' }
  ];
  // The five steps of the funnel: which list each one picks from and how many it keeps.
  const STEPS = [
    { key: 'most12', from: 'all', count: 12, side: 'most' },
    { key: 'most6', from: 'most12', count: 6, side: 'most' },
    { key: 'most3', from: 'most6', count: 3, side: 'most' },
    { key: 'least6', from: 'rest', count: 6, side: 'least' },
    { key: 'least3', from: 'least6', count: 3, side: 'least' }
  ];
  const byId = new Map(STATEMENTS.map(item => [item.id, item]));
  window.NellioCulture = {
    SET,
    DIMENSIONS,
    STATEMENTS,
    STEPS,
    statement: id => byId.get(id) || null,
    dimensionLabel: key => (DIMENSIONS.find(item => item.key === key) || {}).label || ''
  };
}());
