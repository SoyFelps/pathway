/* Behavioral profile (plano-teste-comportamental.md, owner decisions 2026-12-07): the pairs of statements a candidate weighs on a 5-point
 * bar, the 7 spectra and their styles, what the candidate reads in their profile and the interview question the team gets for a strong style.
 *
 * Nellio's own statements (frases-teste-comportamental.md): both sides of a pair are positive, plain work language, three languages, nothing
 * about emotions or health. The English text is the translation key: pt-BR and es live in locales/. Style names agree with the word "style"
 * (shown as "Planned style", never "you are Planned").
 * The ids and spectra are KEPT IDENTICAL in supabase/functions/behavior-test/logic.ts (a test checks), where the server scores the answers.
 * Changing a text changes the key in both dictionaries; changing an id or adding a pair needs a new SET (old tests keep their set).
 * GENERATED from frases-teste-comportamental.md; edit there or here, keeping both equal.
 */
(function () {
  const SET = 'v1';
  // left = the first style (the LEFT side of every pair of the spectrum), right = the second.
  const SPECTRA = [
    { key: 'org', label: 'Organization',
      left: { key: 'planned', label: 'Planned', profile: 'You like to know the way before you start and feel good with clear deadlines and steps.', question: 'Tell me about a time the plan changed halfway through. What did you do?' },
      right: { key: 'flexible', label: 'Flexible', profile: 'You adapt well when plans change and like to adjust your path as things happen.', question: 'Tell me about a job that required following a strict process. How did you handle it?' } },
    { key: 'social', label: 'Social energy',
      left: { key: 'outgoing', label: 'Outgoing', profile: 'You gain energy from talking with people and like to share ideas out loud.', question: 'Tell me about a task that required many hours of focused work with little interaction. How did it go?' },
      right: { key: 'reserved', label: 'Reserved', profile: 'You do your best work with focus and like to think calmly before sharing.', question: 'Tell me about a time you had to present something or convince a group. How did you prepare?' } },
    { key: 'decision', label: 'Decisions',
      left: { key: 'analytical', label: 'Analytical', profile: 'You like to decide based on data, facts and careful comparisons.', question: 'Tell me about a decision you had to make quickly, without all the data. How did you decide?' },
      right: { key: 'intuitive', label: 'Intuitive', profile: 'You trust your experience and quickly see the most promising path.', question: 'Tell me about a time your intuition was wrong. How did you notice and what changed?' } },
    { key: 'collab', label: 'Working with others',
      left: { key: 'collaborative', label: 'Collaborative', profile: 'You like to build things together, listen to colleagues and celebrate team wins.', question: 'Tell me about a time you had to decide something without being able to consult the team.' },
      right: { key: 'independent', label: 'Independent', profile: 'You like autonomy and owning a piece of work from start to finish.', question: 'Tell me about a project where you depended a lot on other people. How did the partnership go?' } },
    { key: 'change', label: 'Approach to change',
      left: { key: 'innovative', label: 'Innovative', profile: 'You like to experiment, question the usual way and start new things.', question: 'Tell me about a time you had to keep a process you would have changed. What did you do?' },
      right: { key: 'consistent', label: 'Consistent', profile: 'You value what works and like to refine it and keep quality high every day.', question: 'Tell me about a big change at work that wasn’t your choice. How did you adapt?' } },
    { key: 'comm', label: 'Communication',
      left: { key: 'direct', label: 'Direct', profile: 'You speak frankly and get straight to the point, making everything clear.', question: 'Tell me about a time your frankness was badly received. What did you learn?' },
      right: { key: 'diplomatic', label: 'Diplomatic', profile: 'You take care in how you say things and look for agreements that work for everyone.', question: 'Tell me about a time you had to give difficult news or disagree with a leader. How did you do it?' } },
    { key: 'risk', label: 'Risk',
      left: { key: 'bold', label: 'Bold', profile: 'You take on ambitious challenges and aren’t afraid to take risks to go further.', question: 'Tell me about a risk you took that didn’t work out. What happened next?' },
      right: { key: 'cautious', label: 'Cautious', profile: 'You think about risks in advance and prefer safe, well-considered steps.', question: 'Tell me about a time you had to act without being sure of the outcome. How did it go?' } }
  ];
  const BALANCED = { key: 'balanced', label: 'Balanced', profile: 'You move easily between both sides, as the situation requires.' };
  // 42 scored pairs (6 per spectrum) and 4 coherence pairs (check: the pair whose idea they repeat; never scored).
  const PAIRS = [
    { id: 'org_1', spectrum: 'org', left: 'I like to plan my day before I start.', right: 'I like to decide what to do as the day unfolds.' },
    { id: 'org_2', spectrum: 'org', left: 'I prefer to finish one task before starting another.', right: 'I prefer to switch between several tasks at once.' },
    { id: 'org_3', spectrum: 'org', left: 'I’m at ease with deadlines set well in advance.', right: 'I’m at ease when deadlines change and I need to adjust.' },
    { id: 'org_4', spectrum: 'org', left: 'I like to follow a clear step-by-step process.', right: 'I like to find my own way to the result.' },
    { id: 'org_5', spectrum: 'org', left: 'I like to write down and track my tasks in lists.', right: 'I like to keep tasks in mind and adjust them as they come up.' },
    { id: 'org_6', spectrum: 'org', left: 'A schedule with set appointments gives me confidence.', right: 'A schedule with free space for the unexpected gives me confidence.' },
    { id: 'social_1', spectrum: 'social', left: 'I feel energized after a day full of meetings and conversations.', right: 'I feel energized after a day of quiet, focused work.' },
    { id: 'social_2', spectrum: 'social', left: 'I like to think out loud, talking with others.', right: 'I like to think things through on my own before sharing my ideas.' },
    { id: 'social_3', spectrum: 'social', left: 'At an event, I start conversations with people I don’t know.', right: 'At an event, I prefer to talk with people I already know.' },
    { id: 'social_4', spectrum: 'social', left: 'I like to present the team’s work to a large group.', right: 'I like to contribute to the team’s work behind the scenes.' },
    { id: 'social_5', spectrum: 'social', left: 'I prefer to sort things out with a quick call or conversation.', right: 'I prefer to sort things out with a written message.' },
    { id: 'social_6', spectrum: 'social', left: 'A lively, busy environment helps me work.', right: 'A quiet environment helps me work.' },
    { id: 'decision_1', spectrum: 'decision', left: 'Before deciding, I like to gather data and numbers.', right: 'Before deciding, I trust my experience and instinct.' },
    { id: 'decision_2', spectrum: 'decision', left: 'I like to compare options one by one, with pros and cons.', right: 'I usually sense right away which option is best.' },
    { id: 'decision_3', spectrum: 'decision', left: 'I trust proven facts more.', right: 'I trust my reading of the situation more.' },
    { id: 'decision_4', spectrum: 'decision', left: 'I like to understand the details before seeing the big picture.', right: 'I like to see the big picture before getting into the details.' },
    { id: 'decision_5', spectrum: 'decision', left: 'To convince someone, I use data and concrete examples.', right: 'To convince someone, I use stories and a picture of what could happen.' },
    { id: 'decision_6', spectrum: 'decision', left: 'I prefer problems with a clear, logical answer.', right: 'I prefer open problems with many possible answers.' },
    { id: 'collab_1', spectrum: 'collab', left: 'I work best when I share tasks with the team.', right: 'I work best when I own a task from start to finish.' },
    { id: 'collab_2', spectrum: 'collab', left: 'I like to ask colleagues for their opinion before deciding.', right: 'I like to decide on my own and then tell the team.' },
    { id: 'collab_3', spectrum: 'collab', left: 'A team achievement gives me more satisfaction.', right: 'An achievement that is all mine gives me more satisfaction.' },
    { id: 'collab_4', spectrum: 'collab', left: 'I like frequent meetings to follow the work together.', right: 'I like freedom to work and show the result at the end.' },
    { id: 'collab_5', spectrum: 'collab', left: 'When I get stuck, I ask for help right away.', right: 'When I get stuck, I first try to solve it on my own.' },
    { id: 'collab_6', spectrum: 'collab', left: 'I like work where I’m always in touch with colleagues.', right: 'I like work where I have a lot of autonomy.' },
    { id: 'change_1', spectrum: 'change', left: 'I like to try new ways of doing the same work.', right: 'I like to refine a way that already works.' },
    { id: 'change_2', spectrum: 'change', left: 'Frequent changes at work motivate me.', right: 'A steady routine at work motivates me.' },
    { id: 'change_3', spectrum: 'change', left: 'I like to be among the first people to use a new tool.', right: 'I like to use tools that have already been tested and proven.' },
    { id: 'change_4', spectrum: 'change', left: 'I like to question “it’s always been done this way”.', right: 'I value what has already been built and learned.' },
    { id: 'change_5', spectrum: 'change', left: 'I prefer new projects that start from scratch.', right: 'I prefer to improve projects that are already running.' },
    { id: 'change_6', spectrum: 'change', left: 'I like to come up with ideas no one has tried yet.', right: 'I like to make things work well, every day.' },
    { id: 'comm_1', spectrum: 'comm', left: 'I give feedback directly, getting straight to the point.', right: 'I give feedback carefully, thinking about how the person will take it.' },
    { id: 'comm_2', spectrum: 'comm', left: 'In a disagreement, I say what I think right away.', right: 'In a disagreement, I look for common ground before giving my opinion.' },
    { id: 'comm_3', spectrum: 'comm', left: 'I prefer short, to-the-point messages.', right: 'I prefer messages with context and a kind tone.' },
    { id: 'comm_4', spectrum: 'comm', left: 'If a plan has a problem, I point it out right away, even in front of everyone.', right: 'If a plan has a problem, I prefer to talk privately with the person who made it.' },
    { id: 'comm_5', spectrum: 'comm', left: 'I value frankness, even when it’s uncomfortable.', right: 'I value group harmony, even when I need to give in.' },
    { id: 'comm_6', spectrum: 'comm', left: 'In a negotiation, I make clear what I want from the start.', right: 'In a negotiation, I first try to understand what the other side wants.' },
    { id: 'risk_1', spectrum: 'risk', left: 'I prefer to act fast and fix things along the way.', right: 'I prefer to wait until I’m sure before acting.' },
    { id: 'risk_2', spectrum: 'risk', left: 'I take on ambitious goals, even if I might not reach them.', right: 'I prefer realistic goals that I know I can meet.' },
    { id: 'risk_3', spectrum: 'risk', left: 'I’ll try a new solution even with no guarantee it will work.', right: 'I prefer a safe solution, even if the gain is smaller.' },
    { id: 'risk_4', spectrum: 'risk', left: 'When taking a big step, I focus on what I can gain.', right: 'When taking a big step, I focus on what could go wrong.' },
    { id: 'risk_5', spectrum: 'risk', left: 'I like to take responsibility for risky decisions.', right: 'I like to prevent risks before they become problems.' },
    { id: 'risk_6', spectrum: 'risk', left: 'On a project, I prefer one big bet that could pay off a lot.', right: 'On a project, I prefer several small, safe steps.' },
    { id: 'check_org', spectrum: 'org', left: 'I start the day knowing what I’ll do at each moment.', right: 'I start the day open to whatever comes up.', check: 'org_1' },
    { id: 'check_social', spectrum: 'social', left: 'Spending the day talking with many people energizes me.', right: 'Spending the day with few interactions energizes me.', check: 'social_1' },
    { id: 'check_decision', spectrum: 'decision', left: 'I decide best with spreadsheets and numbers at hand.', right: 'I decide best by listening to my intuition.', check: 'decision_1' },
    { id: 'check_comm', spectrum: 'comm', left: 'When something is wrong, I say it plainly.', right: 'When something is wrong, I choose my words carefully.', check: 'comm_1' }
  ];
  const byId = new Map(PAIRS.map(item => [item.id, item]));
  window.NellioBehavior = {
    SET,
    SPECTRA,
    BALANCED,
    PAIRS,
    pair: id => byId.get(id) || null,
    spectrum: key => SPECTRA.find(item => item.key === key) || null
  };
}());
