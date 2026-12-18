# Memora

An offline-first adaptive learning engine for any subject. One reusable loop:

1. Ask a question.
2. Capture the answer **and** a confidence level.
3. Identify a likely misconception or missing prerequisite.
4. Give a small corrective activity.
5. Schedule delayed recall.
6. Require a transfer task before calling the knowledge durable.

Each subject is a JSON **content pack**; the engine has no subject-specific code.

Live: https://memora-two-cyan.vercel.app

## Run it

```sh
npm install        # once (Node 20+)
npm start          # build, then serve dist/ at http://localhost:5173
npm run dev        # Vite dev server with hot reload (no service worker)
npm test           # build, then engine, packs, offline coverage, translations
npm run validate   # strict check of every shipped pack
```

The UI is React + Tailwind with shadcn/ui components, dark theme by default.
`npm run build` writes a static site to `dist/` that any static host can
serve; it loads nothing from other origins. Open the app once while online;
the service worker then caches everything, and the app works in airplane
mode (offline mode needs `localhost` or https).

## What's in the box

| Path | What it is |
|---|---|
| `src/engine/` | The learning engine: `knowledgeTracing`, `misconceptionClassifier`, `adaptiveSelector`, `reviewScheduler`, `masteryRules`, `confidenceCalibration`, the learning-intelligence views `learningDNA`, `dependencyMap`, `recommendations` and `activities`, plus `insights` (teacher aggregation) and `simulate` (synthetic learners). Pure ES modules, also run in Node. |
| `public/packs/` | Five complete units: science (food-web energy), maths (adding unlike fractions), reading (context clues, claim/evidence), history (source reliability), Spanish (articles, agreement, ser/estar). Each has 28–29 questions, 5 misconceptions with corrective activities, and 6–7 transfer questions. The science pack has a full Spanish translation. |
| `docs/engine-contract.md` | The engine's interface for the app: data shapes for the learner profile, knowledge map, calibration, recommendations and activity results. |
| `src/features/`, `docs/student-features.md` | Student and teacher features: explain my mistake, interactive activities (Explore), the daily study planner, dashboard data, and Teacher Insights 2.0 (class trends, topics that need class time). |
| `docs/content-packs.md` | How to write a pack. `schema/content-pack.schema.json` is the JSON Schema; `src/packs/validate.js` is the source of truth. |
| `src/app/` | The React app: `store.jsx` (state, storage, navigation), `views/` (Today, Learn, Practice, Tests, Progress, Teacher, Settings), `lib/` (translations, accessibility, MathML text). |
| `src/components/ui/` | shadcn/ui components (`components.json` configures the CLI). |
| `scripts/sw-template.js`, `scripts/build-sw.js`, `public/manifest.webmanifest` | Installable, offline app: the build generates `dist/sw.js` with a precache list of every built file. |

## Daily sets, boosters and notes

- **Today's set** (Practice): a fixed set of 8 questions per subject per day,
  built from what is due, recent mistakes, the booster set, then fresh
  questions on unlocked skills. It stays the same all day.
- **Booster**: up to 10 high-yield questions: the weakest unlocked skills
  first, weighted by the misconceptions this learner has actually shown.
- **Revision notes**: one printable sheet per skill, compiled from the pack
  (idea, prerequisites, mistakes with their fix and worked example, a solved
  question). No extra authoring needed.
- **Tests from a set**: a test can draw only from mistakes, bookmarks or the
  booster set.

All of it lives in `src/engine/boosters.js` and works for any pack.

## How the engine decides

- **Estimates** are per-skill Bayesian Knowledge Tracing with fixed, authored
  parameters. They choose what comes next; they are not grades, diagnoses or
  validated predictions, and the UI says so.
- **Mastery** has four rungs: *learning* → *practised* (≥ 3 different
  questions right and estimate ≥ 80%) → *recalled* (right again at least a
  day later) → *durable* (right on a transfer question in a new context).
  Answering a question again before its review is due adds no evidence, so
  repeating answers cannot earn mastery. Forgetting counts too: a wrong answer
  a day or more later on a recalled or durable skill is a *lapse*, and recall
  has to be shown again.
- **Confidence** changes the follow-up: right-but-unsure halves the next
  review interval and brings the skill's recall check forward; wrong-but-certain
  triggers the corrective activity and an immediate fresh check question.
- **Next question priority**: check after a corrective activity → remedial
  prerequisite → due recall check → transfer → due review → new practice on
  the weakest unlocked skill, at a difficulty matched to the estimate.
  Within a step, questions that test a misconception this learner still shows
  come first, and questions already answered correctly twice come last.
  Every pick shows a plain-language "Why this question?".
- **Learning DNA** (`learningProfile`): understanding, recall after a gap and
  application in new contexts are measured separately, alongside recurring
  mistakes, calibration over time and weekly growth. Patterns appear only
  with enough evidence, come from the last 30 days, and show how much evidence
  backs them, so nobody is labelled from a few answers.
- **Knowledge map** (`buildDependencyMap`, `revisionBeforeAdvancing`):
  skills as nodes and prerequisites as edges; weak foundations under a
  struggling skill are found at any depth and suggested before moving on.
- **Recommendations** (`recommendations`): a ranked, time-boxed list of what
  to do next, with a reason for each. See `docs/engine-contract.md`.

## Around the core loop

- **Today**: what is due in every subject, a daily goal (Settings), the last
  four weeks (questions, accuracy, time per question) and an activity calendar.
- **Practice**: per-subject stats; question sets (my mistakes, bookmarked,
  not tried yet, beginner / core / stretch, new situations, by skill) that
  run through the same engine, with honest "practice only" labelling for
  recent repeats; and revision cards generated from every pack's skills and
  misconceptions (or authored in the pack), marked *need revision* / *got it*.
- **Tests**: chapter tests with no feedback until the end, a question
  palette, mark-for-review, optional time limit (off by default), resume after
  closing, then an analysis by skill, misconception, time and confidence, and
  a one-click "practise what I got wrong". Answers count as evidence when the
  test is finished. History stays on the device.

## Privacy

- No accounts, no names, no network calls to any server, no cloud AI.
- Progress lives in IndexedDB on the device.
- A learner can choose to save an anonymous **summary** (skill statuses and
  misconception counts only, dated to the day) and hand it to a teacher.
- The Teacher view shows aggregates only: a synthetic demo class, or imported
  summaries. Groups of fewer than 5 real summaries are not shown at all.

## Accessibility

Keyboard-only use with visible focus and a skip link; native form controls;
feedback announced to screen readers and focused; MathML for fractions; every
figure rendered as semantic HTML with a text description; read-aloud using the
device's offline voices; text size up to 200%; high contrast; reduced motion
(follows the system by default); interface in English and Spanish, with pack
translations shipped inside the pack.

## Demo tip

The **Demo clock** at the bottom of the Learn view skips a day ahead, so you
can see recall checks and transfer questions without waiting.

## Adding a subject

Write a pack following `docs/content-packs.md`, put it in `public/packs/`, list
it in `public/packs/index.json`, and run `npm run check` (the service worker
precaches it automatically).
Or import it at runtime from the Teacher view (`.json` or compressed
`.json.gz`); imported packs are stored on the device and work offline.

## Demo video

Watch it on YouTube: https://youtu.be/ws2kqxZgZ6o

`video/memora-demo.mp4` is a 2:50 narrated, captioned demo built from real
screenshots of the app. To rebuild it (Python with `kokoro-onnx soundfile numpy
matplotlib pillow playwright`, ffmpeg, and the Kokoro voice model in
`~/.cache/kokoro-onnx`):

```sh
npm start                               # in another terminal
python video/capture.py                 # screenshots -> video/shots/
python video/capture.py offline         # offline + phone shots
python video/make_video.py              # -> video/memora-demo.mp4
```

Statistics quoted in the opening:
- Roediger, H. L. & Karpicke, J. D. (2006). Test-enhanced learning. *Psychological Science* 17(3). 61% vs 40% recall after one week, as reported by [Washington University](https://source.washu.edu/2006/03/repeated-testtaking-better-for-retention-than-repeated-studying-research-shows/); [abstract](https://pubmed.ncbi.nlm.nih.gov/16507066/).
- ITU, [Facts and Figures 2025](https://www.itu.int/en/mediacentre/Pages/PR-2025-11-17-facts-and-figures.aspx): 2.2 billion people offline, 96% of them in low- and middle-income countries.
