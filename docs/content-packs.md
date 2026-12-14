# Writing a Memora content pack

A content pack is one JSON file. The learning engine never contains
subject-specific code: everything a subject needs (skills, questions,
misconceptions, corrective activities, transfer tasks) lives in the pack.
To add a subject, write a pack, list it in `public/packs/index.json` (or import it
from the Teacher view), and run `npm run validate`.

The machine-readable schema is in `schema/content-pack.schema.json`; the
validator in `src/packs/validate.js` is the source of truth.

## Top level

```jsonc
{
  "schemaVersion": 1,
  "id": "math-fractions",          // kebab-case, unique across packs
  "version": "1.0.0",
  "subject": "Mathematics",
  "topic": "Adding and subtracting fractions",
  "level": "Grades 4–6",           // optional, shown to learners
  "locale": "en",                  // language the pack is written in
  "description": "One or two sentences for the pack picker.",
  "skills": [Skill],               // 3–5 recommended
  "prerequisites": [Prerequisite],
  "questions": [Question],         // 20–30
  "transferQuestions": [Question], // at least 4, at least one per skill
  "misconceptions": [Misconception], // 3–5
  "interventions": [Intervention],   // one per misconception
  "accessibilityNotes": ["..."],
  "translations": { "es": { "...": "..." } }  // optional, see below
}
```

### Skill

```json
{ "id": "equivalent-fractions", "name": "Make equivalent fractions", "description": "Rewrite a fraction with a new denominator without changing its value." }
```

Each skill needs **at least 4 questions** (mastery requires several distinct
items plus a delayed recall on an item not used during first learning) and
**at least one transfer question**.

### Prerequisite

```json
{ "skill": "add-unlike", "requires": ["equivalent-fractions"], "why": "You must rename fractions to a common denominator before adding." }
```

No cycles. When a learner struggles with a skill whose prerequisite is weak,
the engine switches to remedial questions on the prerequisite.

### Question

Two kinds: `choice` (single-answer multiple choice, 2–6 options) and
`short` (typed answer).

```jsonc
{
  "id": "frac-add-03",              // kebab-case, unique within the pack
  "skills": ["add-unlike"],
  "difficulty": 2,                  // 1 introductory · 2 core · 3 stretch
  "kind": "choice",
  "prompt": "What is [[frac 1 2]] + [[frac 1 3]]?",
  "choices": [
    { "id": "a", "text": "[[frac 2 5]]", "misconception": "add-across" },
    { "id": "b", "text": "[[frac 5 6]]" },
    { "id": "c", "text": "[[frac 2 6]]", "misconception": "keep-one-denominator" }
  ],
  "answer": "b",
  "explanation": "Rename both as sixths: 3/6 + 2/6 = 5/6. Add the numerators; the denominator names the size of the parts and stays 6.",
  "hint": "What size of piece can both halves and thirds be cut into?"
}
```

```jsonc
{
  "id": "frac-add-07",
  "skills": ["add-unlike"],
  "difficulty": 2,
  "kind": "short",
  "prompt": "Add [[frac 1 4]] + [[frac 2 3]]. Write your answer as a fraction like 3/5.",
  "accept": ["11/12"],
  "numeric": true,                  // compare by value: 22/24 and 0.91666… also match 11/12
  "errorPatterns": [
    { "answers": ["3/7"], "misconception": "add-across" }
  ],
  "explanation": "..."
}
```

Rules:

- **Every wrong choice should map to a misconception** when there is a
  plausible reason a learner would pick it. A wrong choice with no
  misconception gets general feedback (the explanation) only.
- The correct choice must not carry a misconception.
- `short` answers are matched after normalising case, spacing, surrounding
  punctuation and accents (a missing accent is accepted but pointed out).
  With `"numeric": true`, answers are compared by value; fractions (`3/4`),
  mixed numbers (`1 1/2`), decimals and negative numbers are understood.
- `explanation` must make sense read aloud and without any figure.
- Transfer questions use the same shape. They should put the skill in an
  **unfamiliar context** (a new setting, format, or a combination of skills),
  not reword a practice question. Add `"context": "short note on what is new"`.

### Inline math

Write fractions as `[[frac 3 4]]`. They are rendered as MathML (semantic
notation, readable by screen readers) and read aloud as "3 over 4". Other
math should be written in plain words or plain symbols (`−3 + 5 = 2`).

### Figures

Any visual must have a text alternative in `alt`. Figures are rendered as
semantic HTML, so they also work with a keyboard and a screen reader.

```jsonc
{ "type": "chain",   "items": ["Grass", "Rabbit", "Fox"], "alt": "A food chain: grass is eaten by rabbits, rabbits are eaten by foxes." }
{ "type": "table",   "columns": ["Year", "Population"], "rows": [["2010", "40"], ["2015", "25"]], "alt": "Population fell from 40 in 2010 to 25 in 2015." }
{ "type": "list",    "items": ["Statement A", "Statement B"], "alt": "Two statements." }
{ "type": "passage", "text": "The full passage…", "source": "Diary entry, 1863 (fictional)", "alt": "A short passage; its text follows." }
```

### Misconception

```json
{
  "id": "add-across",
  "label": "Adds the tops and the bottoms",
  "description": "Treats a fraction as two separate whole numbers, so 1/2 + 1/3 becomes 2/5.",
  "skills": ["add-unlike"],
  "intervention": "i-add-across",
  "prerequisiteGap": "equivalent-fractions"
}
```

`prerequisiteGap` (optional) names a skill whose weakness usually causes this
misconception; the engine may route the learner there.

### Intervention (corrective micro-activity)

```json
{
  "id": "i-add-across",
  "title": "Same-size pieces first",
  "steps": [
    "Picture 1/2 of a bar and 1/3 of a bar. Are the pieces the same size?",
    "Cut both bars into sixths: 1/2 = 3/6 and 1/3 = 2/6.",
    "Now count sixths: 3 sixths + 2 sixths = 5 sixths."
  ],
  "workedExample": "1/4 + 1/2 → 1/4 + 2/4 = 3/4",
  "tryIt": { "prompt": "Rename 1/3 as sixths. 1/3 = ?/6", "accept": ["2", "2/6"] },
  "reteach": "Teacher-facing: a 5-minute whole-class activity that addresses this misconception, using only paper and a board."
}
```

`steps` are short, concrete and readable aloud. `tryIt` is an optional
untracked check inside the activity; after the activity the engine asks a
tracked question on the same skill using a different item.

### Revision cards (optional)

Without a `cards` array, every pack gets revision cards generated from its
skills (name → description and a worked example) and misconceptions (label →
why it happens and how to fix it). To write your own:

```json
"cards": [
  { "id": "ten-percent", "skill": "energy-loss", "front": "The 10% rule", "back": ["About 10% of energy passes to the next level.", "The rest is used for life processes or lost as heat."], "example": "1000 kJ in grass → about 100 kJ in rabbits → about 10 kJ in foxes" }
]
```

### Translations (offline, per pack)

```json
"translations": {
  "es": {
    "subject": "Ciencias",
    "topic": "…",
    "skills.energy-flow.name": "…",
    "questions.eco-01.prompt": "…",
    "questions.eco-01.choices.a": "…",
    "questions.eco-01.explanation": "…",
    "misconceptions.arrow-direction.label": "…",
    "interventions.i-arrows.steps.0": "…"
  }
}
```

Keys are paths into the pack (`questions` and `transferQuestions` share the
`questions.<id>` namespace). Any string without a translation falls back to the
pack's own language. Translations ship inside the pack, so they work offline.
