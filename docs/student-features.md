# Student and teacher features (Memora V2)

These are the learning-experience features. They read the engine's output (see [engine-contract.md](engine-contract.md)) and never change how the engine scores answers. There is one exception: interactive activities send their results back through `recordActivityResult`. Everything runs on the device and works offline. No feature needs an account or a network connection.

The logic lives in `src/features/` as pure modules, which the tests in `tests/student-features.test.js` check. The screens are in `src/app/views/`.

| Feature | Logic | Screen |
| --- | --- | --- |
| Explain my mistake | `explainMistake.js` | Learn (feedback card) |
| Interactive learning mode | `interactive.js` | Explore (new page) |
| Study planner | `studyPlan.js` | Today ("Today's plan") |
| Student dashboard | `dashboard.js` plus the engine's `learningProfile` and `buildDependencyMap` | Progress |
| Revision experience | the engine's `needsRepeatedPractice` | Notes |
| Teacher Insights 2.0 | `src/engine/insights.js` (`classTrends`, `currentSummaries`, `attentionTopics`) | Teacher |

## Explain my mistake

`explainMistake(pack, state, fb, now)` takes the result of `submit()` plus `{ response }`. It returns `null` for a correct answer. Otherwise it returns an object with these fields:

- `kind`: `misconception`, `prerequisite` or `general`.
- `yourAnswer` and `correctAnswer`.
- `why`: why the answer is wrong. This is the misconception's own description, the shaky prerequisite, or the explanation.
- `label`: the name of the misconception or prerequisite.
- `history`: how often this mistake has happened (`count`), whether it keeps coming back (`recurring`), and its status (`status`), from `mistakePatterns`.
- `simpler`: a simpler way into the idea, made of the hint and the skill description. The corrective activity is shown next to this, so its steps are not repeated here.
- `prerequisite`: a skill to revise first, if there is one.
- `similar`: up to 4 unlocked questions that test the same misconception. If there are not enough, it adds questions on the same skill. Questions not yet answered, and questions answered wrongly before, come first.
- `check`: whether the engine has already queued a question to check understanding (`state.pending`).

## Interactive learning mode

Each activity attaches to a pack through skill ids, not pack ids. A pack that uses `equivalent-fractions`, for example, gets the fraction strips, and a pack with none of the skills shows no activities. The four activities are:

| Activity | Skills | Variables the learner changes |
| --- | --- | --- |
| Fraction strips | fraction-meaning, equivalent-fractions | parts and shaded parts of two strips |
| Same-size pieces | common-denominator, add-subtract-unlike | two denominators and a common cut |
| Energy pyramid | energy-loss | producer energy and the share passed up each level |
| Grass, rabbits and foxes | predict-changes | number of foxes |

The population model is a toy, tuned only to show which way the numbers move, and the screen says so.

`makeChallenge(id, rng, skills)` returns a prompt as `{ key, params }` so the UI can translate it. `checkChallenge` compares fractions by value, so 6/8 counts as 3/4. The result goes to `recordActivityResult`, which only nudges the estimate and never counts towards mastery.

## Study planner

`studyPlan(entries, now, { minutes, currentPackId })` covers every subject the learner has started. A new learner gets a plan for the subject they have open.

- It merges each subject's `recommendations()` by urgency: revise a prerequisite, fix a misconception, recall check, review, strengthen, transfer, then continue. Within one kind, subjects take turns.
- It fits the plan to the minutes available, always keeping at least one item.
- Each item carries `focus`, the question ids to practise. It is `null` for recall checks and transfer questions, because the engine chooses those itself.
- The learner's choice of minutes is saved as `settings.studyMinutes`.
- The plan is a pure function of the saved states, so it updates as the learner works.

## Student dashboard

- **Overall progress:** each step up the mastery ladder counts.
- **Revision coming up:** spaced reviews and recall checks for the next 7 days, grouped by day.
- **Learning profile:** understanding, recall and application, how confidence compares with results, observations, and skills that need practice. Each observation shows how much evidence backs it and appears only when there is enough.
- **Knowledge map:** skills in levels, with the prerequisites that are missing.
- **Streak and milestones:** these are kept secondary. Milestones reward learning steps, such as passing a recall check or fixing a mistake, and only one, `week-streak`, is about practising steadily.

## Teacher Insights 2.0

The summaries are still aggregate-only. Since V2 a summary also carries `resolved`: how many times each misconception was later fixed, as counts only. A misconception is "open" for a learner when its count is greater than its resolved count. Older summaries without `resolved` count as open. The teacher import keeps only the whitelisted fields.

- `classTrends`: summaries grouped by the week of their `day`. For each week it gives the share of skills practised or better, the share durable, and the share of learners with an open misconception. A week with fewer than `MIN_GROUP_SIZE` (5) summaries shows no numbers at all.
- `currentSummaries`: the latest week with enough learners. The headline and tables use this, so weekly hand-ins are not added together.
- `attentionTopics`: up to 3 skills ranked for more class time. Each comes with reasons: not yet secure, an open misconception, or a prerequisite gap.
- The synthetic demo (`syntheticClassHistory`) is the same simulated class handing in a summary each week for 4 weeks.

## Navigation and long lists

These are in `src/app/components/navigation.jsx`.

- **Jump to anything:** Ctrl+K, ⌘K or `/` opens a box listing every page and subject. Type a few letters, use the arrow keys to choose, and press Enter to go. Picking a subject keeps you on the current page if that page belongs to a subject, and otherwise opens Learn. The box shows 12 results and tells you how many more match.
- **On this page:** a bar that stays at the top of Progress and Teacher, with a link to each section. Counts are shown where useful, such as reviews due, and the section you are in is marked. The contents bar on Notes stays at the top in the same way.
- **Back to top:** a button that appears after you scroll down a long page.
- **Long lists are cut short:** each list shows its first few items, with "Show all" to see the rest.
  - Today: plan steps (6) and subjects (6, with a search box).
  - Progress: skills, shown as compact rows once a subject has more than 6 skills (8 shown), patterns (6) and skills that need practice (4). Coming up shows 3 lines per day.
  - Teacher: misconceptions (6), listing only ones learners actually showed, and packs (8, with a search box).
- **Tested with:** 21 subjects, one of them with 16 skills and 20 misconceptions. Every page loads in about a second or less, with no horizontal scrolling at 390 px wide.

## Accessibility

- New strings are in English and Spanish.
- Every chart has a text alternative: a summary line and a table you can open.
- Sliders are native range inputs with visible labels and values.
- Live results use `role="status"`.
- The layouts reflow at 390 px wide with no horizontal scrolling.
