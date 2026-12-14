# Memora: Subject-Agnostic Implementation Plan

## Product direction

Memora is an **offline-first adaptive learning engine for any subject**. It uses one reusable learning loop:

1. Ask a question.
2. Capture an answer and confidence level.
3. Identify a likely misconception or missing prerequisite.
4. Give a small corrective activity.
5. Schedule delayed recall.
6. Require a transfer task before calling the knowledge durable.

Each subject supplies a content pack; the learning engine stays the same.

## Current prototype

The prototype includes four demonstration packs:

- Science: food-web energy flow
- Mathematics: adding unlike fractions
- Language: infer word meaning from context
- History: distinguish claim from evidence

It currently provides a learner question flow, confidence input, explainable feedback, estimated-mastery trace, resettable state, subject switching, and a synthetic anonymous teacher-insight view.

## Implementation plan

### 1. Formalize subject content packs

Create a JSON schema for each pack:

```ts
type ContentPack = {
  subject: string;
  topic: string;
  skills: Skill[];
  prerequisites: Prerequisite[];
  questions: Question[];
  misconceptions: Misconception[];
  interventions: Intervention[];
  transferQuestions: Question[];
  accessibilityNotes: string[];
};
```

Every question maps to one or more skills, a difficulty band, likely error patterns, and an accessible explanation.

### 2. Build a reusable learning engine

Replace the prototype response logic with reusable modules:

- `knowledgeTracing`: estimate mastery per skill.
- `misconceptionClassifier`: match answers to subject-pack error patterns.
- `adaptiveSelector`: choose remedial, practice, review, or transfer questions.
- `reviewScheduler`: set delayed-recall intervals.
- `masteryRules`: require delayed recall and transfer, not streaks.
- `confidenceCalibration`: alter follow-up when confidence and performance disagree.

For the MVP, use explainable authored rules and difficulty bands. Do not present estimates as clinical, diagnostic, or validated learning-outcome predictions.

### 3. Build complete content packs

Create one complete unit for each:

- Science: ecosystems or forces
- Mathematics: fractions or algebraic signs
- Reading: vocabulary-in-context and claim/evidence
- History/social studies: source reliability and evidence
- Language learning: vocabulary, grammar, or reading comprehension

Each unit should have 20–30 authored questions, 3–5 misconception patterns, corrective micro-activities, and at least four transfer questions.

### 4. Make offline support real

- Add a web-app manifest and service worker.
- Cache the application shell and installed content packs.
- Store learner progress in IndexedDB.
- Support compact teacher export/import of content-pack JSON.
- Keep all learner data local by default.

### 5. Expand teacher insight safely

- Aggregate anonymous skill and misconception counts.
- Show prerequisite gaps, recall-ready learners, and common reteach needs.
- Generate a short suggested reteach activity from the pack’s intervention content.
- Do not show individual learner answer histories by default.

### 6. Accessibility requirements

- Keyboard-only navigation and visible focus.
- Semantic math notation and text alternatives for every visual.
- Read-aloud support, high contrast, text scaling, and reduced-motion support.
- Equivalent text/keyboard versions of visual activities.
- Pack-level translations that work without a network connection.

## Acceptance criteria

- A new subject pack can be added without changing learning-engine code.
- A wrong response produces a specific, explainable corrective activity.
- A correct but low-confidence response triggers an earlier recall check.
- A learner cannot earn mastery through repeated identical answers alone.
- The installed app works in airplane mode.
- No account, personal identifier, private student record, or required cloud AI is used.
- The teacher view displays only aggregate synthetic or locally authorized data.
