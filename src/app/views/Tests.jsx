import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { cn } from 'cn';
import {
  ArrowLeftIcon, ArrowRightIcon, ClockIcon, FlagIcon, PlayIcon, Trash2Icon, TrophyIcon, TargetIcon, TimerIcon,
  GaugeIcon, CheckIcon, XIcon, MinusIcon, ChevronDownIcon, ClipboardListIcon, HistoryIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { buildTest, finishTest, timeUp } from '@/engine/tests.js';
import { questionSets } from '@/engine/practiceSets.js';
import { boosterIds } from '@/engine/boosters.js';
import { db } from '@/storage/db.js';
import { useApp } from '../store.jsx';
import { t, formatDuration, getLocale } from '../lib/i18n.js';
import { pct, focusId } from '../lib/text.js';
import { PageHeader, SectionTitle, StatTile, StatRow, useLimit, Board, BoardTitle, BoardButton, Rich, Figure, ChoiceGroup, ConfidenceGroup, ConfirmDialog, EmptyState } from '../components/common.jsx';

// Which screen is showing survives navigation away and back (per session).
let screen = { mode: 'list', testId: null };
// The running test lives in memory so navigation never races a database read.
let active = null;
let draft = { count: 10, difficulty: 'mixed', skills: null, includeTransfer: false, minutes: null };

const save = (test) => db.put('tests', test.id, test);

export function Tests() {
  const { packId } = useApp();
  const [, rerender] = useReducer((x) => x + 1, 0);
  const [all, setAll] = useState(null);

  const open = (mode, testId) => {
    screen = { mode, testId };
    rerender();
    focusId(mode === 'running' ? 'tq-heading' : mode === 'result' ? 'result-h' : 'tests-h');
  };

  const runningNow = screen.mode === 'running' && active?.id === screen.testId && active.packId === packId && !active.finishedAt;

  useEffect(() => {
    if (runningNow) return undefined;
    let live = true;
    db.getAll('tests').then((list) => {
      if (live) setAll((list ?? []).filter((x) => x.packId === packId));
    });
    return () => { live = false; };
  }, [packId, runningNow, screen.mode, screen.testId]);

  if (runningNow) return <Running test={active} onFinished={(test) => { setAll(null); open('result', test.id); }} />;
  if (!all) return null;

  const ongoing = all.find((x) => !x.finishedAt);
  if (screen.mode === 'running') {
    if (ongoing && ongoing.id === screen.testId) {
      active = ongoing;
      return <Running test={active} onFinished={(test) => { setAll(null); open('result', test.id); }} />;
    }
    screen = { mode: 'list', testId: null };
  }
  if (screen.mode === 'result') {
    const test = all.find((x) => x.id === screen.testId);
    if (test?.result) return <Result test={test} onBack={() => open('list', null)} />;
    screen = { mode: 'list', testId: null };
  }
  return (
    <List
      key={packId}
      all={all}
      ongoing={ongoing}
      onOpen={open}
      onChanged={async () => setAll(((await db.getAll('tests')) ?? []).filter((x) => x.packId === packId))}
    />
  );
}

// ---------------------------------------------------------------- list + setup

function List({ all, ongoing, onOpen, onChanged }) {
  const { pack, state, now } = useApp();
  const [form, setForm] = useState(() => ({ ...draft, skills: draft.skills ?? pack.skills.map((s) => s.id) }));
  const [error, setError] = useState('');
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const done = all.filter((x) => x.finishedAt).sort((a, b) => b.finishedAt - a.finishedAt);
  const fmt = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });

  const sources = useMemo(() => {
    const q = questionSets(pack, state);
    return { all: null, mistakes: q.mistakes, bookmarked: q.bookmarked, booster: boosterIds(pack, state, now()) };
  }, [pack, state, now]);
  const source = sources[form.source ?? 'all'] === undefined ? 'all' : form.source ?? 'all';

  const start = async (e) => {
    e.preventDefault();
    draft = { ...form };
    const only = sources[source];
    if (!only && !form.skills.length) return setError(t('test.noQuestions'));
    const settings = only ? { ...form, only, skills: null, difficulty: 'mixed' } : { ...form, only: null };
    const test = buildTest(pack, state, settings, Math.random, now());
    if (!test.questionIds.length) return setError(t('test.noQuestions'));
    if (ongoing) await db.delete('tests', ongoing.id);
    test.timeMs = {};
    test.flags = {};
    await save(test);
    active = test;
    onOpen('running', test.id);
  };

  const ratioOf = (x) => (x.result.total ? x.result.correct / x.result.total : 0);
  const last = done[0];
  const recent = done.slice(0, 12).reverse();
  const best = done.reduce((m, x) => Math.max(m, ratioOf(x)), 0);
  const [shownDone, moreDone] = useLimit(done, 10, 'history-more');
  const answeredOngoing = ongoing ? Object.values(ongoing.answers).filter((x) => x?.response).length : 0;

  return (
    <div className="tests">
      <Board className={cn(ongoing && 'ongoing')}>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-end">
          <div className="space-y-5">
            <p className="text-sm text-chalk/70">{t('test.title')} · {pack.subject}: {pack.topic}</p>
            <BoardTitle id="tests-h">
              {ongoing ? t('test.headOngoing', { a: answeredOngoing, n: ongoing.questionIds.length })
                : last ? t('test.headLast', { p: pct(ratioOf(last)) }) : t('test.headNone')}
            </BoardTitle>
            <div className="flex flex-wrap gap-3">
              {ongoing ? (
                <>
                  <BoardButton type="button" onClick={() => { active = ongoing; onOpen('running', ongoing.id); }}><PlayIcon />{t('test.resume')}</BoardButton>
                  <BoardButton quiet type="button" onClick={async () => {
                    await db.delete('tests', ongoing.id);
                    active = null;
                    await onChanged();
                    focusId('tests-h');
                  }}><Trash2Icon />{t('test.discard')}</BoardButton>
                </>
              ) : <BoardButton type="submit" form="test-form"><PlayIcon />{t('test.startN', { n: form.count })}</BoardButton>}
            </div>
          </div>

          {ongoing ? (
            <div className="space-y-3">
              <p className="text-sm text-chalk/70">{t('test.timeSoFar')}</p>
              <p className="font-serif text-7xl font-semibold leading-none tabular-nums">{formatDuration(ongoing.elapsedMs)}</p>
              <ol className="flex flex-wrap gap-1.5" aria-label={t('test.answeredOf', { a: answeredOngoing, n: ongoing.questionIds.length })}>
                {ongoing.questionIds.map((qid) => (
                  <li key={qid} className={cn('h-2 w-5 rounded-full', ongoing.answers[qid]?.response ? 'bg-[#f2d57e]' : 'bg-chalk/15')} />
                ))}
              </ol>
            </div>
          ) : last ? (
            <div className="space-y-3">
              <p className="text-sm text-chalk/70">{t(recent.length === 1 ? 'test.lastOne' : 'test.lastN', { n: recent.length })} · {t('test.best', { p: pct(best) })}</p>
              <ol className="flex h-28 items-end gap-1.5" aria-label={recent.map((x) => pct(ratioOf(x))).join(', ')}>
                {recent.map((x, k) => (
                  <li key={x.id} className="flex h-full max-w-10 flex-1 items-end">
                    <span className={cn('w-full rounded-t-sm', k === recent.length - 1 ? 'bg-[#f2d57e]' : 'bg-chalk/30')}
                      style={{ height: `${Math.max(4, ratioOf(x) * 100)}%` }} title={pct(ratioOf(x))} />
                  </li>
                ))}
              </ol>
              <p className="font-serif text-chalk">
                <span className="text-5xl font-semibold leading-none tabular-nums">{last.result.correct}</span>
                <span className="ml-2 text-xl text-chalk/60 tabular-nums">/ {last.result.total}</span>
              </p>
            </div>
          ) : (
            <p className="font-serif text-chalk">
              <span className="block text-7xl font-semibold leading-none tabular-nums">{form.count}</span>
              <span className="mt-2 block text-lg text-chalk/70">{t('test.noHints')}</span>
            </p>
          )}
        </div>
      </Board>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-14 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section className="test-setup" aria-labelledby="new-h">
          <SectionTitle id="new-h" className="mt-0">{t('test.new')}</SectionTitle>
          <p className="-mt-2 mb-6 max-w-prose text-muted-foreground">{t('test.limitHelp')}</p>
          <form id="test-form" aria-labelledby="new-h" onSubmit={start} className="space-y-6">
            <Field id="source" label={t('test.source')} value={source} onChange={(v) => set({ source: v })}
              options={[['all', t('test.source.all')], ...['mistakes', 'bookmarked', 'booster'].map((k) => [k, `${t(`set.${k}`)} (${sources[k].length})`, !sources[k].length])]} />
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="count" label={t('test.count')} value={String(form.count)} onChange={(v) => set({ count: Number(v) })}
                options={[5, 10, 15, 20].map((n) => [String(n), String(n)])} />
              <Field id="difficulty" label={t('test.difficulty')} value={String(form.difficulty)} onChange={(v) => set({ difficulty: v === 'mixed' ? 'mixed' : Number(v) })}
                options={['mixed', 1, 2, 3].map((d) => [String(d), t(`test.diff.${d}`)])} disabled={source !== 'all'} />
              <Field id="minutes" label={t('test.limit')} value={form.minutes ? String(form.minutes) : 'none'} onChange={(v) => set({ minutes: v === 'none' ? null : Number(v) })}
                options={[['none', t('test.limit.none')], ...[10, 20, 30, 45].map((n) => [String(n), t('test.limit.min', { n })])]} />
            </div>
            <fieldset className="skill-checks disabled:opacity-50" disabled={source !== 'all'}>
              <legend className="mb-2 text-sm font-semibold">{t('test.skills')}</legend>
              <div className="divide-y border-y">
                {pack.skills.map((s) => (
                  <Label key={s.id} htmlFor={`skill-${s.id}`} className="flex min-h-11 cursor-pointer items-center gap-3 py-2.5 text-base font-normal">
                    <Checkbox id={`skill-${s.id}`} name="skill" value={s.id} checked={form.skills.includes(s.id)}
                      onCheckedChange={(on) => set({ skills: on ? [...form.skills, s.id] : form.skills.filter((x) => x !== s.id) })} />
                    {s.name}
                  </Label>
                ))}
              </div>
            </fieldset>
            <Label htmlFor="includeTransfer" className="flex min-h-11 cursor-pointer items-center gap-3 text-base font-normal">
              <Checkbox id="includeTransfer" checked={form.includeTransfer} onCheckedChange={(on) => set({ includeTransfer: !!on })} />
              {t('test.includeTransfer')}
            </Label>
            <p className="form-error text-sm font-semibold text-destructive" role="alert">{error}</p>
            <Button type="submit" size="lg"><PlayIcon />{t('test.start')}</Button>
          </form>
        </section>

        <section aria-labelledby="hist-h">
          <SectionTitle id="hist-h" className="xl:mt-0">{t('test.history')}</SectionTitle>
          {done.length ? (
            <Table className="history">
              <TableHeader>
                <TableRow>{[t('test.date'), t('test.scoreCol'), t('test.timeCol'), ''].map((x, i) => <TableHead key={i} scope="col">{x}</TableHead>)}</TableRow>
              </TableHeader>
              <TableBody>
                {shownDone.map((x) => {
                  const ratio = ratioOf(x);
                  return (
                    <TableRow key={x.id}>
                      <TableHead scope="row" className="font-normal text-foreground">{fmt.format(x.finishedAt)}</TableHead>
                      <TableCell className="tabular-nums">
                        <span className="font-serif text-lg font-semibold">{x.result.correct}/{x.result.total}</span>
                        <span className={cn('ml-2 text-sm', ratio >= 0.8 ? 'text-success' : ratio >= 0.5 ? 'text-warning' : 'text-destructive')}>{pct(ratio)}</span>
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">{formatDuration(x.result.totalMs)}</TableCell>
                      <TableCell className="text-right">
                        <Button type="button" variant="ghost" size="sm" onClick={() => onOpen('result', x.id)}>{t('test.open')}</Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : <p className="border-y py-6 text-muted-foreground">{t('test.historyNone')}</p>}
          {moreDone}
        </section>
      </div>
    </div>
  );
}

function Field({ id, label, value, onChange, options, disabled }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map(([v, text, disabled]) => <SelectItem key={v} value={v} disabled={disabled}>{text}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

// ---------------------------------------------------------------- running

function Running({ test, onFinished }) {
  const { pack, state, now, commit } = useApp();
  const [, rerender] = useReducer((x) => x + 1, 0);
  const [announce, setAnnounce] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const finishing = useRef(false);
  const byId = useMemo(() => new Map([...pack.questions, ...pack.transferQuestions].map((q) => [q.id, q])), [pack]);
  test.timeMs ??= {};
  test.flags ??= {};
  const n = test.questionIds.length;
  const i = Math.min(test.current ?? 0, n - 1);
  const id = test.questionIds[i];
  const q = byId.get(id);
  const ans = test.answers[id] ?? {};
  const limitMs = test.settings.minutes ? test.settings.minutes * 60_000 : null;

  const finish = async (timedOut) => {
    if (finishing.current) return;
    finishing.current = true;
    for (const qid of test.questionIds) {
      if (test.answers[qid]) test.answers[qid].ms = test.timeMs?.[qid] ?? null;
    }
    finishTest(pack, state, test, now());
    test.timedOut = timedOut;
    active = null;
    await save(test);
    await commit();
    onFinished(test);
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  // One clock for the whole test; time is also charged to the question on screen.
  useEffect(() => {
    let ticks = 0;
    const interval = setInterval(() => {
      if (document.hidden || finishing.current) return;
      const cur = test.questionIds[Math.min(test.current ?? 0, test.questionIds.length - 1)];
      test.elapsedMs += 1000;
      test.timeMs[cur] = (test.timeMs[cur] ?? 0) + 1000;
      if (limitMs && limitMs - test.elapsedMs === 60_000) setAnnounce(t('test.oneMinute'));
      if (timeUp(test)) {
        clearInterval(interval);
        finishRef.current(true);
        return;
      }
      if (++ticks % 5 === 0) save(test);
      rerender();
    }, 1000);
    return () => {
      clearInterval(interval);
      if (!finishing.current) save(test);
    };
  }, [test, limitMs]);

  const go = (to) => {
    test.current = to;
    save(test);
    rerender();
    focusId('tq-heading');
  };
  const setAnswer = (patch) => {
    test.answers[id] = { ...(test.answers[id] ?? {}), ...patch };
    rerender();
  };
  const missing = test.questionIds.filter((x) => !test.answers[x]?.response).length;
  const left = limitMs ? Math.max(0, limitMs - test.elapsedMs) : null;
  const answeredCount = n - missing;

  return (
    <div className="space-y-5">
      <h2 className="sr-only">{t('mode.test')}</h2>
      <div className="test-head flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-48 flex-1">
          <p className="test-pos text-sm font-medium">{t('test.qOf', { i: i + 1, n })}</p>
          <Progress value={(answeredCount / n) * 100} className="mt-2 h-1.5" aria-label={t('test.answeredOf', { a: answeredCount, n })} />
        </div>
        <p id="test-timer" className={cn(
          'timer flex items-center gap-2 rounded-md border px-4 py-2 font-serif text-lg font-semibold tabular-nums',
          left != null && left <= 60_000 && 'border-destructive/60 bg-destructive/10 text-destructive',
        )}>
          <TimerIcon className="size-4" aria-hidden="true" />
          {limitMs ? t('test.timeLeft', { t: formatDuration(left) }) : t('test.elapsed', { t: formatDuration(test.elapsedMs) })}
        </p>
        <p className="sr-only" aria-live="assertive">{announce}</p>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <Card className="question order-2 lg:order-1" aria-labelledby="tq-heading">
          <CardHeader>
            <CardTitle id="tq-heading" tabIndex={-1} className="prompt font-serif text-2xl leading-snug outline-none"><Rich text={q.prompt} /></CardTitle>
            {q.context ? <CardDescription><strong>{t('q.context')}</strong> {q.context}</CardDescription> : null}
          </CardHeader>
          <CardContent>
            <Figure figure={q.figure} />
            <form id="test-answer" className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (i < n - 1) go(i + 1); }}>
              {q.kind === 'choice'
                ? <ChoiceGroup key={id} question={q} value={ans.response} idPrefix="tc" onChange={(v) => setAnswer({ response: v })} />
                : (
                  <div className="space-y-2">
                    <Label htmlFor="tanswer-text">{t('q.yourAnswer')}</Label>
                    <Input key={id} id="tanswer-text" autoComplete="off" spellCheck={false} defaultValue={ans.response ?? ''}
                      className="h-11 text-base" onChange={(e) => setAnswer({ response: e.target.value.trim() })} />
                  </div>
                )}
              <ConfidenceGroup key={`c-${id}`} value={ans.confidence} idPrefix="tconf" onChange={(v) => setAnswer({ confidence: v })} />
              <Label htmlFor="flag" className="flex w-fit cursor-pointer items-center gap-3 font-normal">
                <Checkbox id="flag" checked={!!test.flags[id]} onCheckedChange={(on) => { test.flags[id] = !!on; rerender(); }} />
                <FlagIcon className={cn('size-4', test.flags[id] ? 'fill-warning text-warning' : 'text-muted-foreground')} aria-hidden="true" />
                {t('test.flag')}
              </Label>
            </form>
          </CardContent>
          <CardFooter className="flex flex-wrap gap-2 border-t">
            <Button type="button" variant="outline" disabled={i === 0} onClick={() => go(i - 1)}><ArrowLeftIcon />{t('test.prev')}</Button>
            {i < n - 1 ? <Button type="submit" form="test-answer">{t('test.next')}<ArrowRightIcon /></Button> : null}
            <Button type="button" variant={i === n - 1 ? 'default' : 'secondary'} className="ml-auto"
              onClick={() => (missing ? setConfirmOpen(true) : finish(false))}>
              {t('test.finish')}
            </Button>
          </CardFooter>
        </Card>

        <nav aria-label={t('test.palette')} className="palette order-1 lg:order-2">
          <Card className="gap-3 py-4 lg:sticky lg:top-20">
            <CardHeader className="px-4"><CardTitle className="text-sm">{t('test.palette')}</CardTitle></CardHeader>
            <CardContent className="px-4">
              <ol className="grid grid-cols-8 gap-1.5 sm:grid-cols-10 lg:grid-cols-5">
                {test.questionIds.map((qid, k) => {
                  const answered = !!test.answers[qid]?.response;
                  const flagged = !!test.flags?.[qid];
                  return (
                    <li key={qid}>
                      <button
                        type="button"
                        id={`pal-${k}`}
                        onClick={() => go(k)}
                        aria-current={k === i ? 'step' : undefined}
                        aria-label={`${k + 1}: ${answered ? t('test.pal.answered') : t('test.pal.unanswered')}${flagged ? `, ${t('test.pal.flagged')}` : ''}`}
                        className={cn(
                          'pal relative flex aspect-square w-full items-center justify-center rounded-md border text-xs font-medium tabular-nums transition-colors',
                          'hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                          answered && 'answered border-primary/60 bg-primary/20 text-primary',
                          flagged && 'flagged',
                          k === i && 'ring-2 ring-primary ring-offset-2 ring-offset-card',
                        )}
                      >
                        {k + 1}
                        {flagged ? <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-warning" /> : null}
                      </button>
                    </li>
                  );
                })}
              </ol>
              <ul className="mt-3 space-y-1 text-xs text-muted-foreground" aria-hidden="true">
                <li className="flex items-center gap-2"><span className="size-3 rounded-sm border border-primary/60 bg-primary/20" />{t('test.pal.answered')}</li>
                <li className="flex items-center gap-2"><span className="size-3 rounded-sm border" />{t('test.pal.unanswered')}</li>
                <li className="flex items-center gap-2"><span className="size-2 rounded-full bg-warning" />{t('test.pal.flagged')}</li>
              </ul>
            </CardContent>
          </Card>
        </nav>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('test.finish')}
        description={t('test.finishConfirm', { n: missing })}
        actionLabel={t('test.finish')}
        destructive={false}
        onConfirm={() => finish(false)}
      />
    </div>
  );
}

// ---------------------------------------------------------------- result

function Result({ test, onBack }) {
  const { pack, setFocus, go } = useApp();
  const r = test.result;
  const byId = useMemo(() => new Map([...pack.questions, ...pack.transferQuestions].map((q) => [q.id, q])), [pack]);
  const skillName = (id) => pack.skills.find((s) => s.id === id)?.name ?? id;
  const wrongIds = r.results.filter((x) => x.answered && !x.correct).map((x) => x.id);
  const mis = Object.entries(r.misconceptions);
  const skills = Object.entries(r.bySkill).map(([id, v]) => ({ id, ...v, ratio: v.total ? v.correct / v.total : 0 }));
  const weakest = skills.filter((x) => x.total && x.ratio < 1).sort((a, b) => a.ratio - b.ratio)[0];
  const insights = [
    r.confidentWrong ? t('test.confidentWrong', { n: r.confidentWrong }) : null,
    r.unsureRight ? t('test.unsureRight', { n: r.unsureRight }) : null,
    r.repeats ? t('test.repeats', { n: r.repeats }) : null,
  ].filter(Boolean);
  const when = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long', timeStyle: 'short' }).format(test.finishedAt);
  const barTone = (ratio) => (ratio >= 0.8 ? 'bg-success' : ratio >= 0.5 ? 'bg-warning' : 'bg-destructive');

  return (
    <div>
      <Board>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-end">
          <div className="space-y-5">
            <p className="text-sm text-chalk/70">{t('test.result')} · {when}</p>
            <BoardTitle id="result-h">{weakest ? t('test.headWeak', { skill: weakest && skillName(weakest.id) }) : t('test.headPerfect')}</BoardTitle>
            {test.timedOut ? <p className="msg flex items-center gap-2 text-[#f0b27a]"><TimerIcon className="size-4" aria-hidden="true" />{t('test.timeUpMsg')}</p> : null}
            <div className="flex flex-wrap gap-3">
              {wrongIds.length ? (
                <BoardButton type="button" onClick={() => { setFocus({ label: t('test.practiseWrong'), ids: new Set(wrongIds) }); go('learn'); }}>
                  {t('test.practiseWrong')}<ArrowRightIcon />
                </BoardButton>
              ) : null}
              <BoardButton quiet type="button" onClick={onBack}><ArrowLeftIcon />{t('test.back')}</BoardButton>
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-sm text-chalk/70">{t('test.scoreCol')}</p>
            <p className="font-serif">
              <span className="text-8xl font-semibold leading-none tabular-nums">{r.correct}</span>
              <span className="ml-2 text-3xl text-chalk/60 tabular-nums">/ {r.total}</span>
            </p>
            <p className="text-chalk/80">{t('test.score', { c: r.correct, n: r.total })} · {pct(r.accuracy)}</p>
          </div>
        </div>
      </Board>

      <StatRow>
        <StatTile label={t('test.answered')} value={`${r.answered} / ${r.total}`} />
        <StatTile label={t('test.totalTime')} value={formatDuration(r.totalMs)} />
        <StatTile label={t('test.perQ')} value={formatDuration(r.avgMs)} />
        <StatTile label={t('test.certainWrong')} value={r.confidentWrong ?? 0} tone={r.confidentWrong ? 'warning' : 'default'} />
      </StatRow>

      {insights.length ? (
        <ul className="insights mt-6 space-y-2">
          {insights.map((x, k) => <li key={k} className="max-w-prose">{x}</li>)}
        </ul>
      ) : null}

      <section aria-labelledby="rs-h">
        <SectionTitle id="rs-h">{t('test.bySkill')}</SectionTitle>
        <ul className="divide-y border-y">
          {skills.map((x) => (
            <li key={x.id} className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-6 gap-y-2 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_4rem]">
              <span className="font-semibold">{skillName(x.id)}</span>
              <span className="h-2 rounded-full bg-muted" role="img" aria-label={`${skillName(x.id)}: ${x.correct} / ${x.total}`}>
                <span className={cn('block h-full rounded-full', barTone(x.ratio))} style={{ width: `${x.ratio * 100}%` }} />
              </span>
              <span className="font-serif text-lg font-semibold tabular-nums md:text-right">{x.correct}/{x.total}</span>
            </li>
          ))}
        </ul>
      </section>

      {mis.length ? (
        <section aria-labelledby="rm-h">
          <SectionTitle id="rm-h">{t('test.misconceptions')}</SectionTitle>
          <div className="divide-y border-y">
            {mis.map(([mid, count]) => {
              const m = pack.misconceptions.find((x) => x.id === mid);
              const iv = pack.interventions.find((x) => x.id === m?.intervention);
              return (
                <Collapsible key={mid} className="mis-detail">
                  <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between gap-3 py-4 text-left font-semibold">
                    <span>{m?.label ?? mid} <span className="font-normal text-muted-foreground">· {count}×</span></span>
                    <ChevronDownIcon className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="max-w-prose space-y-3 pb-5">
                    <p>{m?.description}</p>
                    {iv ? (
                      <>
                        <h4 className="text-lg">{iv.title}</h4>
                        <ol className="list-decimal space-y-1 pl-5">{iv.steps.map((st, k) => <Rich as="li" key={k} text={st} />)}</ol>
                        {iv.workedExample ? <Rich as="p" text={iv.workedExample} className="example text-muted-foreground" /> : null}
                      </>
                    ) : null}
                  </CollapsibleContent>
                </Collapsible>
              );
            })}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="rv-h">
        <SectionTitle id="rv-h">{t('test.review')}</SectionTitle>
        <ol className="review-list divide-y border-y">
          {r.results.map((x, k) => {
            const q = byId.get(x.id);
            if (!q) return null;
            const a = test.answers[x.id];
            const shown = (resp) => (q.kind === 'choice' ? q.choices.find((c) => c.id === resp)?.text ?? resp : resp);
            const correctText = q.kind === 'choice' ? q.choices.find((c) => c.id === q.answer).text : q.accept[0];
            const kind = !x.answered ? 'skipped' : x.correct ? 'is-correct' : 'is-wrong';
            const Mark = !x.answered ? MinusIcon : x.correct ? CheckIcon : XIcon;
            return (
              <li key={x.id} className={cn('review', kind)}>
                <Collapsible>
                  <CollapsibleTrigger className="group grid w-full grid-cols-[2rem_1.25rem_minmax(0,1fr)_1rem] items-start gap-3 py-4 text-left">
                    <span className="font-serif text-lg font-semibold tabular-nums text-muted-foreground">{k + 1}</span>
                    <Mark aria-hidden="true" className={cn('mt-1 size-5',
                      kind === 'is-correct' && 'text-success', kind === 'is-wrong' && 'text-destructive', kind === 'skipped' && 'text-muted-foreground')} />
                    <span><Rich text={q.prompt} /></span>
                    <span className="sr-only"> ({!x.answered ? t('test.notAnswered') : x.correct ? t('fb.correct') : t('fb.incorrect')})</span>
                    <ChevronDownIcon className="mt-1.5 size-4 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="max-w-prose space-y-2 pb-5 pl-[4.5rem]">
                    <Figure figure={q.figure} />
                    <p>
                      <strong>{t('test.yourAnswer')}</strong> {x.answered ? <Rich text={shown(a.response)} /> : t('test.notAnswered')}
                      <span className="text-muted-foreground">
                        {a?.confidence ? ` · ${t(`conf.${a.confidence}`)}` : ''}
                        {Number.isFinite(x.ms) ? ` · ${formatDuration(x.ms)}` : ''}
                      </span>
                    </p>
                    {!x.correct ? <p><strong className="text-success">{t('fb.correctAnswer')}</strong> <Rich text={correctText} /></p> : null}
                    <Rich as="p" text={q.explanation} className="text-muted-foreground" />
                  </CollapsibleContent>
                </Collapsible>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
