# Learning engine contract

This is the interface between the learning engine and the student and teacher features.
- **Learning engine:** [src/engine/](../src/engine/), owned by Person 1.
- **Student and teacher features:** the screens in [src/app/](../src/app/), owned by Person 2.

Everything here is plain JavaScript over the per-pack engine `state` that the app already stores in IndexedDB.
- It makes no network calls and has no dependencies, so it works offline.
- It knows nothing about any subject: the same calls work for every content pack.

Import everything from `src/engine/index.js`.

## Rules for both sides

- **Views are read-only.** These functions never change `state`, so they can run on every render:
  - `learningProfile`
  - `learningAnalytics`
  - `mistakePatterns`
  - `needsRepeatedPractice`
  - `buildDependencyMap`
  - `missingPrerequisites`
  - `revisionBeforeAdvancing`
  - `calibrationProfile`
  - `recommendations`
- **Only two functions change state.**
  - `submit` records an answer.
  - `recordActivityResult` records an interactive activity.
  - After calling either, save the state, as the app does today.
- **Time is passed in as `now`** (milliseconds), so results are the same for the same input and tests can control the clock.
- **Text is English.** Reasons and pattern texts are plain English sentences, like the engine's existing reasons.
  - The UI can show them as they are.
  - To translate, use the stable `key` or `kind` fields instead.
- **Old saved state still works.** Fields added in this version (`lastAt`, `lapses`, `activities`) are created when first needed.
  - History that points at questions no longer in the pack is skipped.
- **The teacher view stays aggregate-only.** None of these views go into `summarizeForTeacher`.
  - Learning DNA stays on the learner's device unless a later, reviewed change adds an aggregate field.

## Learning DNA: `learningProfile(pack, state, now)`

```js
{
  asOf, evidence: { answers, days, since },
  overall: { understanding, recall, application },  // each { n, correct, accuracy|null, enough }
  skills: [SkillAnalytics],          // one per pack skill, in pack order
  mistakes: [MistakePattern],        // only misconceptions this learner has shown
  needsPractice: [{ skill, name, p, reasons: string[], priority }],
  calibration: CalibrationProfile,
  growth: { weeks: [{ weekStart, n, correct, accuracy }], change: 'improving'|'declining'|'steady'|null, first, latest },
  patterns: [{ key, text, evidence, strength, windowDays, misconception? }],
}
```

- **Three kinds of evidence are measured separately.** A learner can manage one without the others. Each answer is classified as one of these:
  - **Understanding:** answers while practising.
  - **Recall:** a non-transfer answer given a day or more after the skill was last seen.
  - **Application:** answers to transfer questions.
- **Patterns** are observations, not labels.
  - `key` is one of: `overconfident`, `underconfident`, `calibrated`, `recall-gap`, `application-gap`, `strong-application`, `recurring-mistake`, `improving`.
  - Each pattern carries its evidence count and `strength`: `tentative`, `emerging` or `consistent`.
  - Each uses only the last `windowDays` (30), so a pattern goes away when the behaviour changes.
  - Nothing appears until there is enough evidence: at least 3 answers in the measure, or 8 for calibration.
  - Show the strength next to the text.
- **`SkillAnalytics`** has these fields:
  ```
  { id, name, status, p, attempts, understanding, recall, application,
    retention: { strength 0–1|null, stabilityDays, daysSince, fading }, lapses, activities: { n, correct } }
  ```
- **`retention`** is a planning heuristic.
  - It halves every "stability" days, where stability is the review interval the skill's questions have reached.
  - It is not a validated forgetting model.
- **`MistakePattern`** has these fields:
  ```
  { id, label, skills, intervention, prerequisiteGap, count, recentCount, correctSince, lastAt, recurring, status }
  ```
  - `recurring` means seen twice or more.
  - `status` is one of:
    - `active`: not answered correctly since it last appeared.
    - `improving`: answered correctly twice since.
    - `resolved`: answered correctly three times since, at least once a day or more later.
  - `intervention` is the pack's corrective activity, for "Explain my mistake".

Smaller pieces of the profile can be called on their own: `learningAnalytics`, `mistakePatterns`, `needsRepeatedPractice`, `growth` and `retentionEstimate(pack, state, skillId, now)`.

## Knowledge map

**`buildDependencyMap(pack, state)`** returns:
```js
{
  nodes: [{ id, name, status, p, attempts, unlocked, secure, depth, requires, requiredBy, missing }],
  edges: [{ from, to, why, satisfied }],   // from = prerequisite, to = skill that builds on it
  order: [skillId],                        // foundations first; a valid learning order
}
```
- `depth` is the longest prerequisite chain below a skill; 0 means a foundation. Use it to lay out the map in columns.
- `secure` means the estimate is at least 0.6, or the skill has reached the practised status.
- `missing` lists the direct prerequisites that are not secure.

**`missingPrerequisites(pack, state, skillId)`** returns every unsecured prerequisite below the skill, at any distance, most foundational first:
```
[{ id, name, p, status, distance, via }]
```

**`revisionBeforeAdvancing(pack, state)`** returns the concepts to revise first:
```
[{ skill, name, p, blocks: [skillId], reason }]
```
- A skill appears only with evidence of trouble on a skill that builds on it: that skill is struggling, or was tried while still locked.
- A locked skill the learner has not reached yet is normal progress, so a new learner gets an empty list.

## Calibration over time: `calibrationProfile(history, { now, windowDays = 30, filter, min = 8 })`

```js
{ n, counts: { calibrated, underconfident, overconfident, 'aware-gap' },
  byConfidence: { low|medium|high: { n, correct, accuracy } },
  accuracy, meanConfidence, bias, brier, overconfidenceRate, underconfidenceRate,
  pattern: 'overconfident'|'underconfident'|'calibrated'|'not-enough-evidence', strength,
  trend: [{ weekStart, n, accuracy, bias }], change: 'improving'|'worsening'|'steady'|null }
```

- **Confidence as a probability:** low counts as 0.35, medium as 0.65 and high as 0.9.
- **`bias`** is mean stated confidence minus accuracy. Above +0.15 is overconfident; below −0.15 is underconfident.
- **Window:** the pattern uses only the last `windowDays`; `trend` uses the whole history.
- **Per skill:** pass `filter`, for example `e => skillOf(e.questionId) === id`.
- **Unchanged:** the per-answer feedback from `calibrate(correct, confidence)` is the same as before.

## Recommendations: `recommendations(pack, state, now, { limit = 6, minutes })`

```js
[{ kind, skill, skillName, questions, minutes, reason, misconception?, intervention?, prerequisiteFor? }]
```

Items are ranked by `kind`:

| Rank | `kind` | Meaning |
|---|---|---|
| 1 | `revise-prerequisite` | A weak foundation is blocking a skill |
| 2 | `fix-misconception` | An active, recurring mistake (with the pack's intervention) |
| 3 | `recall-check` | A practised skill is due its delayed check |
| 4 | `review` | Questions due for spaced review, weakest skills first |
| 5 | `strengthen` | Reasons from `needsRepeatedPractice` (fading memory, lapses, low accuracy) |
| 6 | `transfer` | A recalled skill needs a new-context question |
| 7 | `continue` | The next unlocked skill to learn |

- **Time limit:** pass `minutes` (the learner's available time) and items are cut to fit. The first item is always kept.
- **Estimates:** `minutes` per item assumes 1.5 minutes per question (`MINUTES_PER_QUESTION`).
- **Use:** this is the input for the study planner and the dashboard's "what next".

## Activity results (inbound): `recordActivityResult(pack, state, result, now)`

```js
recordActivityResult(pack, state, {
  activityId: 'fraction-strip-explorer',  // required, stable id of the activity
  skill: 'equivalent-fractions',          // required, a skill id in this pack
  correct: true,                          // or score: 0..1 (passed at >= 0.7)
  confidence: 'medium',                   // optional
  ms: 42000,                              // optional time spent
}, now)
// → { skill, correct, before, after, reason }
```

- **Light evidence:** an activity can be solved by trial and error, so it counts for less than a question. One activity raises the estimate by at most about 0.12 and lowers it by at most about 0.15. A four-choice question can raise it by up to about 0.37.
- **Not counted towards mastery:** activities never count towards the distinct questions, recall or transfer that the mastery ladder needs.
- **Storage:** results go in `state.activities` (the last 500) and appear in `SkillAnalytics.activities`.
- **Errors:** it throws if the skill is unknown, `activityId` is missing, or neither `correct` nor `score` is given.

## What changed inside the engine

**Question selection** (`adaptiveSelector.js`). The priority order is the same as before. Within each step:
- A check question after a corrective activity prefers a question that tests the same misconception, so the fix is actually checked.
- Questions that test any misconception the learner still shows come first.
  - A misconception counts as "still shown" when it has been seen more often than it was shown to be fixed (`openMisconceptions`).
- Questions already answered correctly twice or more come last.
- Practice and due reviews go to the weakest skill first.
  - `skillWeakness` combines the mastery estimate, open misconceptions, sure-but-wrong answers in the last 20 attempts, and lapses.
  - Well-learned items on durable skills are reviewed last.

**Mastery** (`index.js`). A lapse is a wrong answer on a skill that had reached recalled or durable, given a day or more after the skill was last seen. A lapse:
- raises `lapses`;
- sends a `lapse` event;
- means delayed recall has to be passed again before the skill is durable again.

A wrong answer on the same day is not a lapse.

## Tests

[tests/learning-intelligence.test.js](../tests/learning-intelligence.test.js) covers each function above. Its edge cases:
- a new learner;
- a single mistake, which is never turned into a pattern;
- old evidence outside the window;
- history from an older pack version;
- a prerequisite cycle;
- old saved state;
- invalid activity results.

It also runs every shipped pack through the engine. Run `npm test`.
