import { useEffect, useState } from 'react';
import { cn } from 'cn';
import { CheckCircle2Icon, RotateCcwIcon, LightbulbIcon, ClockIcon, ArrowRightIcon, CircleHelpIcon, SparklesIcon, XIcon, SearchIcon, RepeatIcon, LayersIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { next, submit } from '@/engine/index.js';
import { matchesAny } from '@/engine/answerMatching.js';
import { toggleBookmark } from '@/engine/practiceSets.js';
import { explainMistake } from '@/features/explainMistake.js';
import { useApp } from '../store.jsx';
import { t, formatWhen, getLocale } from '../lib/i18n.js';
import { pct, focusId } from '../lib/text.js';
import { speech } from '../lib/a11y.js';
import { Rich, Figure, ChoiceGroup, ConfidenceGroup, ModeBadge, ReadAloud, BookmarkButton } from '../components/common.jsx';

export function Learn() {
  const { packId, focus, settings } = useApp();
  const [round, setRound] = useState(0);
  // A new round (fresh question) whenever the subject, focus set or demo clock changes.
  return <LearnRound key={`${packId}:${focus?.label ?? ''}:${settings.clockOffsetDays ?? 0}:${round}`} onNext={() => { setRound((r) => r + 1); focusId('q-heading'); }} />;
}

export function langOf(rawPack, locale) {
  return rawPack.translations?.[locale] || rawPack.locale === locale ? locale : rawPack.locale;
}

function LearnRound({ onNext }) {
  const app = useApp();
  const { pack, rawPack, state, focus, settings, now, commit, locale } = app;
  const [cur] = useState(() => ({
    step: next(pack, state, now(), Math.random, focus ? { only: focus.ids } : {}),
    shownAt: performance.now(),
  }));
  const [fb, setFb] = useState(null);
  const step = cur.step;
  const lang = langOf(rawPack, locale);

  useEffect(() => {
    if (!step.done && settings.autoRead) speech.speak(questionSpeech(step.question), { lang, rate: settings.speechRate });
    return () => speech.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-6">
      <h2 className="sr-only" tabIndex={-1}>{t('nav.learn')}</h2>
      {focus ? <FocusBar /> : null}
      {step.done
        ? (focus ? <FocusDone /> : <DoneCard step={step} />)
        : (
          <>
            <QuestionCard step={step} feedback={fb} lang={lang} onSubmit={async ({ response, confidence }) => {
              const ms = performance.now() - cur.shownAt;
              const result = submit(pack, state, { questionId: step.question.id, response, confidence, mode: step.mode, ms }, now());
              setFb({ ...result, response, confidence });
              await commit();
              focusId('feedback-heading');
            }} />
            {fb ? <Feedback fb={fb} lang={lang} onNext={onNext} /> : null}
          </>
        )}
      <DemoClock open={step.done} />
    </div>
  );
}

function questionSpeech(q) {
  const parts = [q.context, q.prompt];
  if (q.figure) parts.push(q.figure.type === 'passage' ? q.figure.text : q.figure.alt);
  if (q.kind === 'choice') q.choices.forEach((c, i) => parts.push(`${String.fromCharCode(65 + i)}: ${c.text}`));
  return parts.filter(Boolean).join('. ');
}

function QuestionCard({ step, feedback, lang, onSubmit }) {
  const { pack, state, settings, commit } = useApp();
  const q = step.question;
  const answered = !!feedback;
  const [response, setResponse] = useState(answered ? feedback.response : '');
  const [confidence, setConfidence] = useState(answered ? feedback.confidence : null);
  const [error, setError] = useState('');
  const [, force] = useState(0);
  const skillNames = q.skills.map((s) => pack.skills.find((x) => x.id === s)?.name).join(' · ');
  const bookmarked = (state.bookmarks ?? []).includes(q.id);

  const submitForm = (e) => {
    e.preventDefault();
    if (!String(response).trim()) {
      setError(t('q.needAnswer'));
      focusId(q.kind === 'choice' ? `choice-${q.choices[0].id}` : 'answer-text');
      return;
    }
    if (!confidence) {
      setError(t('q.needConfidence'));
      focusId('conf-low');
      return;
    }
    setError('');
    onSubmit({ response: String(response).trim(), confidence });
  };

  return (
    <Card aria-labelledby="q-heading" className="gap-4">
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <ModeBadge mode={step.mode} />
          <span className="text-muted-foreground">{skillNames}</span>
        </div>
        <Collapsible>
          <CollapsibleTrigger className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
            <CircleHelpIcon className="size-4" aria-hidden="true" />{t('q.why')}
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2 text-sm text-muted-foreground">{step.reason}</CollapsibleContent>
        </Collapsible>
        {q.context ? (
          <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm"><strong>{t('q.context')}</strong> {q.context}</p>
        ) : null}
        <Rich as="h3" id="q-heading" tabIndex={-1} text={q.prompt} className="text-2xl leading-snug outline-none md:text-[1.75rem]" />
      </CardHeader>
      <CardContent className="space-y-5">
        <Figure figure={q.figure} />
        <form id="answer-form" onSubmit={submitForm} noValidate className="space-y-5">
          {q.kind === 'choice'
            ? <ChoiceGroup question={q} value={response} onChange={setResponse} disabled={answered} result={answered} />
            : (
              <div className="space-y-2">
                <Label htmlFor="answer-text">{t('q.yourAnswer')}</Label>
                <Input id="answer-text" name="answer" autoComplete="off" autoCapitalize="off" spellCheck={false}
                  lang={pack.id.startsWith('spanish') ? 'es' : undefined}
                  value={response} disabled={answered} onChange={(e) => setResponse(e.target.value)}
                  aria-describedby="form-error"
                  className={cn('max-w-sm text-base', answered && (feedback.correct ? 'border-success' : 'border-destructive'))} />
              </div>
            )}
          <ConfidenceGroup value={confidence} onChange={setConfidence} disabled={answered} />
          <p id="form-error" role="alert" className="min-h-5 text-sm font-medium text-destructive">{error}</p>
          {q.hint && !answered ? (
            <Collapsible>
              <CollapsibleTrigger className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                <LightbulbIcon className="size-4" aria-hidden="true" />{t('q.hint')}
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-2 text-sm"><Rich text={q.hint} /></CollapsibleContent>
            </Collapsible>
          ) : null}
        </form>
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        {!answered ? <Button type="submit" form="answer-form" size="lg">{t('q.submit')}</Button> : null}
        <ReadAloud getText={() => questionSpeech(q)} lang={lang} rate={settings.speechRate} />
        <BookmarkButton on={bookmarked} onToggle={async () => { toggleBookmark(state, q.id); force((x) => x + 1); await commit(); }} />
      </CardFooter>
    </Card>
  );
}

function eventText(e, skill) {
  const es = getLocale() === 'es';
  switch (e.type) {
    case 'recall-passed': return es ? `Recordaste «${skill(e.skill)}» después de un tiempo.` : `Delayed recall passed for “${skill(e.skill)}”.`;
    case 'recall-failed': return es ? `«${skill(e.skill)}» necesita más práctica antes de otra comprobación.` : `“${skill(e.skill)}” needs a little more practice before the next recall check.`;
    case 'transfer-passed': return es ? `Usaste «${skill(e.skill)}» en una situación nueva.` : `You used “${skill(e.skill)}” in a new situation.`;
    case 'transfer-failed': return es ? 'Las situaciones nuevas cuestan; habrá otra oportunidad.' : 'New situations are harder; you will get another one.';
    case 'misconception-resolved': return es ? 'La actividad funcionó: respuesta correcta en una pregunta nueva.' : 'The corrective activity worked: correct on a fresh question.';
    default: return '';
  }
}

function Feedback({ fb, lang, onNext }) {
  const { pack, state, settings } = useApp();
  const q = fb.question;
  const skill = (id) => pack.skills.find((s) => s.id === id)?.name ?? id;
  const correctText = q.kind === 'choice' ? q.choices.find((c) => c.id === q.answer).text : q.accept[0];

  const lines = [];
  if (!fb.correct && state.pending) lines.push(t('fb.nextCheck'));
  if (!fb.correct && state.remedial) lines.push(t('fb.nextRemedial', { skill: skill(state.remedial.skill) }));
  if (fb.schedule) lines.push(fb.schedule.reason);
  for (const e of fb.events) lines.push(eventText(e, skill));
  for (const c of fb.statusChanges) lines.push(t('fb.statusChange', { skill: skill(c.skill), from: t(`status.${c.from}`), to: t(`status.${c.to}`) }));

  const speakParts = [t(fb.correct ? 'fb.correct' : 'fb.incorrect'), t(fb.calibration.messageKey), q.explanation];
  if (fb.diagnosis?.type === 'misconception') speakParts.push(fb.diagnosis.misconception.label, fb.diagnosis.misconception.description);
  if (fb.intervention) speakParts.push(fb.intervention.title, ...fb.intervention.steps);

  return (
    <Card aria-labelledby="feedback-heading" aria-live="polite"
      className={cn('gap-5', fb.correct ? 'border-success/50 bg-success/5' : 'border-warning/50 bg-warning/5')}>
      <CardHeader className="gap-2">
        <h3 id="feedback-heading" tabIndex={-1} className={cn('flex items-center gap-2 text-xl font-semibold outline-none', fb.correct ? 'text-success' : 'text-warning')}>
          {fb.correct ? <CheckCircle2Icon aria-hidden="true" /> : <RotateCcwIcon aria-hidden="true" />}
          {t(fb.correct ? 'fb.correct' : 'fb.incorrect')}
        </h3>
        {fb.repeat ? <p className="text-sm text-muted-foreground">{t('fb.repeat')}</p> : null}
        {fb.accentNote ? <p className="text-sm text-muted-foreground">{t('fb.accent')}</p> : null}
        {!fb.correct ? <p><strong>{t('fb.correctAnswer')}</strong> <Rich text={correctText} /></p> : null}
        <p className="font-medium">{t(fb.calibration.messageKey)}</p>
      </CardHeader>
      <CardContent className="space-y-5">
        <section>
          <h4 className="mb-1 font-semibold">{t('fb.explanation')}</h4>
          <Rich as="p" text={q.explanation} className="leading-relaxed" />
        </section>

        {!fb.correct ? <ExplainMistake fb={fb} onNext={onNext} /> : null}

        {fb.intervention ? <Activity iv={fb.intervention} /> : null}

        <section>
          <h4 className="mb-2 font-semibold">{t('fb.nextStep')}</h4>
          <ul className="space-y-1.5">
            {lines.map((l, i) => (
              <li key={i} className="flex gap-2 text-sm"><ClockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />{l}</li>
            ))}
          </ul>
        </section>

        <Collapsible>
          <CollapsibleTrigger className="text-sm font-medium text-primary hover:underline">{t('fb.trace')}</CollapsibleTrigger>
          <CollapsibleContent className="space-y-1 pt-2 text-sm">
            {fb.trace.map((tr, i) => <p key={i}>{skill(tr.skill)}: {pct(tr.before)} → {pct(tr.after)}. {tr.reason}</p>)}
            <p className="text-muted-foreground">{t('prog.estimateNote')}</p>
          </CollapsibleContent>
        </Collapsible>
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        <Button size="lg" onClick={onNext}>{t('fb.next')}<ArrowRightIcon /></Button>
        <ReadAloud getText={() => speakParts.join('. ')} lang={lang} rate={settings.speechRate} />
      </CardFooter>
    </Card>
  );
}

// Explain my mistake: why this answer is wrong, the idea behind it, a simpler
// way in, and similar questions to practise. Built from the engine's diagnosis
// and this device's history only.
function ExplainMistake({ fb, onNext }) {
  const { pack, state, now, setFocus } = useApp();
  const [ex] = useState(() => explainMistake(pack, state, fb, now()));
  if (!ex) return null;
  const practise = (label, ids) => { setFocus({ label, ids: new Set(ids) }); onNext(); };
  // Questions on the building block alone.
  const prereqIds = ex.prerequisite ? pack.questions.filter((q) => q.skills.length === 1 && q.skills[0] === ex.prerequisite.id).map((q) => q.id) : [];
  return (
    <section aria-labelledby="explain-h" className="explain space-y-4 rounded-lg border border-warning/40 bg-warning/10 p-4">
      <h4 id="explain-h" className="flex items-center gap-2 font-semibold"><SearchIcon className="size-4" aria-hidden="true" />{t('ex.title')}</h4>
      {ex.yourAnswer ? (
        <p className="text-sm"><strong>{t('ex.youAnswered')}</strong> <Rich text={ex.yourAnswer} /></p>
      ) : null}
      <div>
        <p className="font-semibold">
          {ex.kind === 'misconception' ? `${t('fb.likelyCause')}: ${ex.label}` : ex.kind === 'prerequisite' ? `${t('fb.prereq')}: ${ex.label}` : t('ex.whyWrong')}
        </p>
        <Rich as="p" text={ex.why} className="mt-1" />
        {ex.history?.count > 1 ? (
          <p className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground">
            <RepeatIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {t(ex.history.status === 'active' ? 'ex.recurring' : 'ex.recurringImproving', { n: ex.history.count })}
          </p>
        ) : null}
      </div>
      {ex.simpler.length ? (
        <Collapsible>
          <CollapsibleTrigger className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
            <LightbulbIcon className="size-4" aria-hidden="true" />{t('ex.simpler')}
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2">
            <ol className="list-decimal space-y-1 pl-5 text-sm">{ex.simpler.map((x, i) => <Rich as="li" key={i} text={x} />)}</ol>
            {ex.example ? <p className="mt-2 text-sm italic"><strong className="not-italic">{t('fb.example')}:</strong> <Rich text={ex.example} /></p> : null}
          </CollapsibleContent>
        </Collapsible>
      ) : null}
      <p className="text-sm">{ex.check ? t('ex.checkNext') : t('ex.checkLater')}</p>
      <div className="flex flex-wrap gap-2">
        {ex.similar.length ? (
          <Button type="button" variant="outline" size="sm" onClick={() => practise(ex.label ?? t('ex.similarLabel'), ex.similar)}>
            <RepeatIcon />{t('ex.similar', { n: ex.similar.length })}
          </Button>
        ) : null}
        {ex.prerequisite && prereqIds.length ? (
          <Button type="button" variant="outline" size="sm" onClick={() => practise(ex.prerequisite.name, prereqIds)}>
            <LayersIcon />{t('ex.revisePrereq', { skill: ex.prerequisite.name })}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

function Activity({ iv }) {
  const [value, setValue] = useState('');
  const [result, setResult] = useState(null);
  return (
    <section aria-labelledby="activity-h" className="rounded-xl border border-primary/40 bg-primary/5 p-4">
      <h4 id="activity-h" className="flex items-center gap-2 font-semibold text-primary"><SparklesIcon className="size-4" aria-hidden="true" />{t('fb.activity')}: {iv.title}</h4>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5">{iv.steps.map((s, i) => <Rich as="li" key={i} text={s} />)}</ol>
      {iv.workedExample ? <p className="mt-3 italic"><strong className="not-italic">{t('fb.example')}:</strong> <Rich text={iv.workedExample} /></p> : null}
      {iv.tryIt ? (
        <form className="mt-4 space-y-2" onSubmit={(e) => {
          e.preventDefault();
          setResult(matchesAny(value, iv.tryIt.accept, { numeric: true }).match);
        }}>
          <Label htmlFor="tryit-input" className="block font-normal"><strong>{t('fb.tryIt')}</strong> <Rich text={iv.tryIt.prompt} /></Label>
          <div className="flex flex-wrap gap-2">
            <Input id="tryit-input" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" className="max-w-xs" />
            <Button type="submit" variant="secondary">{t('fb.tryItCheck')}</Button>
          </div>
          <p role="status" className={cn('text-sm font-medium', result === true && 'text-success', result === false && 'text-warning')}>
            {result == null ? '' : result ? t('fb.tryItRight') : t('fb.tryItWrong', { answer: iv.tryIt.accept[0] })}
          </p>
        </form>
      ) : null}
    </section>
  );
}

function FocusBar() {
  const { focus, setFocus } = useApp();
  return (
    <div role="region" aria-label={t('mode.focus')}
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm font-medium">
      <span>{t('focus.bar', { label: focus.label })}</span>
      <Button variant="outline" size="sm" onClick={() => { setFocus(null); focusId('q-heading'); }}><XIcon />{t('focus.exit')}</Button>
    </div>
  );
}

function FocusDone() {
  const { setFocus, go } = useApp();
  return (
    <Card>
      <CardHeader><h3 id="done-h" tabIndex={-1} className="text-xl font-semibold outline-none">{t('focus.done')}</h3></CardHeader>
      <CardFooter className="flex flex-wrap gap-2">
        <Button onClick={() => go('practice')}>{t('nav.practice')}</Button>
        <Button variant="outline" onClick={() => setFocus(null)}>{t('focus.exit')}</Button>
      </CardFooter>
    </Card>
  );
}

function DoneCard({ step }) {
  const { now } = useApp();
  return (
    <Card>
      <CardHeader className="gap-2">
        <h3 id="done-h" tabIndex={-1} className="text-xl font-semibold outline-none">{t('done.title')}</h3>
        <p className="text-muted-foreground">{step.reason}</p>
      </CardHeader>
      <CardContent>
        <p className="font-semibold">{step.nextDueAt ? t('done.next', { when: formatWhen(step.nextDueAt, now()) }) : t('done.allDurable')}</p>
      </CardContent>
    </Card>
  );
}

function DemoClock({ open }) {
  const { settings, updateSettings } = useApp();
  const days = settings.clockOffsetDays ?? 0;
  const shift = (d) => updateSettings({ clockOffsetDays: d });
  return (
    <Collapsible defaultOpen={open || days > 0} className="rounded-xl border border-dashed p-4 text-sm">
      <CollapsibleTrigger className="font-medium text-primary hover:underline">{t('demo.clock')}</CollapsibleTrigger>
      <CollapsibleContent className="space-y-3 pt-3">
        <p className="text-muted-foreground">{t('demo.skipHelp')}</p>
        {days > 0 ? <p>{t('demo.offset', { days })}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => shift(days + 1)}>{t('demo.skip')}</Button>
          {days > 0 ? <Button variant="ghost" size="sm" onClick={() => shift(0)}>{t('demo.reset')}</Button> : null}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
