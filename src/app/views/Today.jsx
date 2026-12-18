import { useEffect, useState } from 'react';
import { cn } from 'cn';
import { ArrowRightIcon, CalendarClockIcon, PlayIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { db } from '@/storage/db.js';
import { ensureState, skillStatus } from '@/engine/index.js';
import { dueSummary, activityByDay, weeklyTotals, dayKey } from '@/engine/practiceSets.js';
import { localizePack } from '@/packs/registry.js';
import { studyPlan, TIME_CHOICES, DEFAULT_MINUTES } from '@/features/studyPlan.js';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useApp } from '../store.jsx';
import { t, getLocale, formatDuration } from '../lib/i18n.js';
import { pct } from '../lib/text.js';
import { PageHeader, SectionTitle, StatTile, StatRow, Board, BoardTitle, BoardButton, useLimit, SubjectFilter, matchesSubject } from '../components/common.jsx';

const DAY = 86_400_000;
const CAL_WEEKS = 16;

export function Today() {
  const { packs, packId, state, now, settings, selectPack, go, version } = useApp();
  const [states, setStates] = useState(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let alive = true;
    db.getAll('progress').then((saved) => {
      if (!alive) return;
      const m = new Map((saved ?? []).filter((s) => s?.packId).map((s) => [s.packId, s]));
      if (state) m.set(packId, state);
      setStates(m);
    });
    return () => { alive = false; };
  }, [packId, state, version]);

  function buildRows() {
    const nowTs = now();
    const rows = [];
    for (const { pack: raw } of packs.values()) {
      const st = states.get(raw.id);
      const full = st ? ensureState(raw, st) : null;
      const d = full ? dueSummary(raw, full, nowTs) : null;
      const statuses = raw.skills.map((sk) => (full ? skillStatus(full.skills[sk.id]).status : 'not-started'));
      rows.push({ raw, d, statuses });
    }
    rows.sort((a, b) => (b.d?.total ?? -1) - (a.d?.total ?? -1) || (b.d ? 1 : 0) - (a.d ? 1 : 0));
    return rows;
  }
  const listed = states ? buildRows() : [];
  const visible = listed.filter((r) => matchesSubject(localizePack(r.raw, getLocale()), query));
  const [shownRows, moreRows] = useLimit(visible, 6, 'subjects-more');
  if (!states) return <PageHeader title={t('today.title')} />;
  const nowTs = now();
  const all = [...states.values()];
  const activity = activityByDay(all);
  const todayN = activity.get(dayKey(nowTs))?.n ?? 0;
  const goal = settings.dailyGoal ?? 20;
  const weeks = weeklyTotals(all, nowTs, 8);
  const w0 = weeks[0];

  const rows = listed;
  const activeDays = [...Array(7)].filter((_, i) => activity.get(dayKey(nowTs - i * DAY))?.n).length;

  const lead = rows.find((r) => r.d?.total) ?? rows.find((r) => r.raw.id === packId) ?? rows[0];
  const leadPack = lead ? localizePack(lead.raw, getLocale()) : null;
  const dueTotal = rows.reduce((n, r) => n + (r.d?.total ?? 0), 0);
  const dateText = new Intl.DateTimeFormat(getLocale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(nowTs);
  const goalPct = Math.min(100, (todayN / goal) * 100);

  return (
    <div>
      {/* The board: what today is about, and the one thing to do next. */}
      <Board>
        <div className="relative grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-end">
          <div className="space-y-5">
            <p className="text-sm text-chalk/70">{dateText}</p>
            <BoardTitle className="max-w-xl">
              {dueTotal ? t(dueTotal === 1 ? 'today.headDueOne' : 'today.headDue', { n: dueTotal }) : t('today.headNone')}
            </BoardTitle>
            {leadPack ? (
              <BoardButton
                aria-label={`${t('today.continue')}: ${leadPack.subject}`}
                onClick={async () => { await selectPack(lead.raw.id); go('learn'); }}>
                {t('today.continueWith', { subject: leadPack.subject })}<ArrowRightIcon />
              </BoardButton>
            ) : null}
          </div>
          <div className="space-y-3">
            <p className="text-sm text-chalk/70">{t('today.goal')}</p>
            <p className="font-serif text-chalk">
              <span className="text-7xl font-semibold leading-none tabular-nums">{todayN}</span>
              <span className="ml-2 text-2xl text-chalk/60 tabular-nums">/ {goal}</span>
            </p>
            <div className="h-1.5 w-full max-w-sm rounded-full bg-chalk/15" aria-hidden="true">
              <div className="h-full rounded-full bg-[#f2d57e]" style={{ width: `${goalPct}%` }} />
            </div>
            <p id="goal-text" className="text-sm text-chalk/80">
              {t('today.goalProgress', { n: todayN, goal })}{todayN >= goal ? ` · ${t('today.goalDone')}` : ''}
            </p>
          </div>
        </div>
      </Board>

      <StudyPlan states={states} />

      {/* Last 7 days */}
      <StatRow>
        <StatTile label={`${t('today.questions')} · ${t('today.thisWeek')}`} value={w0.n} />
        <StatTile label={t('today.accuracy')} value={w0.n ? pct(w0.correct / w0.n) : '–'} />
        <StatTile label={t('today.avgTime')} value={w0.timed ? formatDuration(w0.ms / w0.timed) : '–'} />
        <StatTile label={t('today.activeDays')} value={`${activeDays} / 7`} hint={t('today.thisWeek')} />
      </StatRow>

      {/* Subjects, as a register: what each one needs, and how far it has come. */}
      <SectionTitle id="wait-h">{t('today.subjects')}</SectionTitle>
      <SubjectFilter id="subject-filter" value={query} onChange={setQuery} count={rows.length} />
      {query && !visible.length ? <p className="text-muted-foreground">{t('list.noMatch', { q: query })}</p> : null}
      <ol className="divide-y border-y" aria-labelledby="wait-h">
        {shownRows.map(({ raw, d, statuses }) => {
          const p = localizePack(raw, getLocale());
          const chips = d ? [
            d.reviews ? t('today.reviews', { n: d.reviews }) : null,
            d.recall ? t('today.recall', { n: d.recall }) : null,
            d.transfer ? t('today.transfer', { n: d.transfer }) : null,
            !d.total && d.learning ? t('today.learning', { n: d.learning }) : null,
          ].filter(Boolean) : [];
          const durable = statuses.filter((x) => x === 'durable').length;
          return (
            <li key={raw.id} className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-3 py-5 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] md:items-center">
              <div className="min-w-0">
                <p className="text-sm text-muted-foreground">{p.subject}{p.level ? ` · ${p.level}` : ''}</p>
                <p className="font-serif text-xl font-semibold leading-snug">{p.topic}</p>
              </div>
              <div className="min-w-0 space-y-2">
                <div className="flex gap-1" role="img" aria-label={t('today.mastery', { n: durable, total: statuses.length })}>
                  {statuses.map((st, i) => <span key={i} className={cn('h-2 flex-1 rounded-full', STRIP[st])} title={t(`status.${st}`)} />)}
                </div>
                <p className="text-sm">
                  {chips.length ? <span className="font-semibold text-foreground">{chips.join(' · ')}</span>
                    : <span className="text-muted-foreground">{t('today.mastery', { n: durable, total: statuses.length })}</span>}
                </p>
              </div>
              <Button variant={d?.total ? 'default' : 'outline'} className="justify-self-start md:justify-self-end"
                aria-label={`${t('today.continue')}: ${p.subject}`}
                onClick={async () => { await selectPack(raw.id); go('learn'); }}>
                {t('today.continue')}<ArrowRightIcon />
              </Button>
            </li>
          );
        })}
      </ol>
      {moreRows}
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground" aria-hidden="true">
        {['not-started', 'learning', 'practiced', 'recalled', 'durable'].map((st) => (
          <li key={st} className="flex items-center gap-1.5"><span className={cn('h-2 w-4 rounded-full', STRIP[st])} />{t(`status.${st}`)}</li>
        ))}
      </ul>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-12 xl:grid-cols-2">
        <section aria-labelledby="weeks-h">
          <SectionTitle id="weeks-h">{t('today.trend')}</SectionTitle>
          <WeeklyChart weeks={weeks} />
        </section>
        <section aria-labelledby="cal-h">
          <SectionTitle id="cal-h">{t('today.calendar', { n: CAL_WEEKS })}</SectionTitle>
          <ActivityCalendar activity={activity} now={nowTs} />
        </section>
      </div>
    </div>
  );
}

const PLAN_ICON_TONE = {
  'revise-prerequisite': 'border-warning text-warning',
  'fix-misconception': 'border-warning text-warning',
  'recall-check': 'border-status-recalled text-status-recalled',
  review: 'border-primary text-primary',
  strengthen: 'border-primary text-primary',
  transfer: 'border-status-durable text-status-durable',
  continue: 'border-muted-foreground text-muted-foreground',
};

// Today's plan across subjects, sized to the time the learner has. It is
// recomputed from the saved progress on every visit, so it changes as they work.
function StudyPlan({ states }) {
  const { packs, packId, now, settings, updateSettings, selectPack, setFocus, go } = useApp();
  const minutes = settings.studyMinutes ?? DEFAULT_MINUTES;
  const entries = [...packs.values()].map(({ pack }) => ({ pack, state: states.get(pack.id) ? ensureState(pack, states.get(pack.id)) : null }));
  const plan = studyPlan(entries, now(), { minutes, currentPackId: packId });
  // With many subjects and a long session the plan can run to dozens of steps; show the first few.
  const [planShown, planMore] = useLimit(plan.items, 6, 'plan-more');
  const start = async (item) => {
    await selectPack(item.packId);
    if (item.focus) setFocus({ label: `${t(`plan.kind.${item.kind}`)}: ${item.skillName}`, ids: new Set(item.focus) });
    go('learn');
  };
  return (
    <section aria-labelledby="plan-h" className="plan mb-10">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h3 id="plan-h" className="flex items-center gap-2 text-2xl"><CalendarClockIcon className="size-6 text-primary" aria-hidden="true" />{t('plan.title')}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{t('plan.help')}</p>
        </div>
        <div className="space-y-1.5">
          <p id="plan-time-l" className="text-sm font-medium">{t('plan.time')}</p>
          <ToggleGroup type="single" variant="outline" value={String(minutes)} aria-labelledby="plan-time-l"
            onValueChange={(v) => v && updateSettings({ studyMinutes: Number(v) })}>
            {TIME_CHOICES.map((m) => <ToggleGroupItem key={m} value={String(m)} className="min-w-12 px-3" aria-label={t('plan.minutes', { n: m })}>{m}</ToggleGroupItem>)}
          </ToggleGroup>
        </div>
      </div>
      {plan.items.length ? (
        <>
          <ol className="divide-y border-y">
            {planShown.map((it, i) => {
              const raw = packs.get(it.packId)?.pack;
              const lp = raw ? localizePack(raw, getLocale()) : it;
              const skillName = lp.skills?.find((s) => s.id === it.skill)?.name ?? it.skillName;
              return (
                <li key={`${it.packId}:${it.kind}:${it.skill}`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 py-4 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center">
                  <span className={cn('flex size-8 items-center justify-center rounded-full border-2 font-serif text-sm font-semibold', PLAN_ICON_TONE[it.kind])} aria-hidden="true">{i + 1}</span>
                  <div className="min-w-0">
                    <p className="font-semibold">{t(`plan.kind.${it.kind}`)}: {skillName}</p>
                    <p className="text-sm text-muted-foreground">{lp.subject} · {t('plan.about', { n: it.minutes })} · {it.reason}</p>
                  </div>
                  <Button variant={i === 0 ? 'default' : 'outline'} size="sm" className="col-start-2 justify-self-start md:col-start-auto md:justify-self-end"
                    aria-label={`${t('plan.start')}: ${t(`plan.kind.${it.kind}`)}, ${skillName}`} onClick={() => start(it)}>
                    <PlayIcon />{t('plan.start')}
                  </Button>
                </li>
              );
            })}
          </ol>
          {planMore}
          <p className="mt-3 text-sm text-muted-foreground">
            {t('plan.total', { n: plan.planned, of: plan.minutes })}{plan.left ? ` · ${t('plan.more', { n: plan.left })}` : ''}
          </p>
        </>
      ) : <p className="text-muted-foreground">{t('plan.empty')}</p>}
    </section>
  );
}

const STRIP = {
  'not-started': 'bg-status-not-started',
  learning: 'bg-status-learning',
  practiced: 'bg-status-practiced',
  recalled: 'bg-status-recalled',
  durable: 'bg-status-durable',
};

function WeeklyChart({ weeks }) {
  const data = [...weeks].reverse().map((w, i, arr) => ({
    label: i === arr.length - 1 ? t('today.thisWeek') : `−${arr.length - 1 - i}`,
    questions: w.n,
    accuracy: w.n ? Math.round((w.correct / w.n) * 100) : 0,
    time: w.timed ? formatDuration(w.ms / w.timed) : '–',
  }));
  const config = { questions: { label: t('today.questions'), color: 'var(--chart-1)' } };
  return (
    <div>
      <div>
        <ChartContainer config={config} className="aspect-auto h-56 w-full" role="img"
          aria-label={`${t('today.questions')}: ${data.map((d) => `${d.label} ${d.questions}`).join(', ')}`}>
          <BarChart data={data} margin={{ left: -16, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} />
            <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
            <Bar dataKey="questions" fill="var(--color-questions)" radius={[2, 2, 0, 0]} />
          </BarChart>
        </ChartContainer>
        <Collapsible className="mt-3">
          <CollapsibleTrigger className="text-sm font-medium text-primary hover:underline">{t('today.showTable')}</CollapsibleTrigger>
          <CollapsibleContent>
            <Table className="weeks mt-2">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">{t('today.week')}</TableHead>
                  <TableHead scope="col">{t('today.questions')}</TableHead>
                  <TableHead scope="col">{t('today.accuracy')}</TableHead>
                  <TableHead scope="col">{t('today.avgTime')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {weeks.map((w, i) => (
                  <TableRow key={i}>
                    <TableHead scope="row" className="font-medium text-foreground">
                      {i === 0 ? t('today.thisWeek') : t(i === 1 ? 'today.weekAgo' : 'today.weeksAgo', { n: i })}
                    </TableHead>
                    <TableCell>{w.n}</TableCell>
                    <TableCell>{w.n ? pct(w.correct / w.n) : '–'}</TableCell>
                    <TableCell>{w.timed ? formatDuration(w.ms / w.timed) : '–'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </div>
  );
}

function ActivityCalendar({ activity, now }) {
  const end = new Date(now);
  end.setHours(12, 0, 0, 0);
  const dow = (end.getDay() + 6) % 7; // Monday = 0
  const start = end.getTime() - ((CAL_WEEKS - 1) * 7 + dow) * DAY;
  const days = [];
  for (let ts = start; ts <= end.getTime(); ts += DAY) days.push(ts);
  const active = days.filter((ts) => activity.get(dayKey(ts))?.n).length;
  const max = Math.max(1, ...days.map((ts) => activity.get(dayKey(ts))?.n ?? 0));
  const level = (n) => (n ? Math.min(4, Math.ceil((n / max) * 4)) : 0);
  const fmt = new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'short' });
  const shades = ['bg-muted', 'bg-status-durable/30', 'bg-status-durable/55', 'bg-status-durable/80', 'bg-status-durable'];
  return (
    <div>
      <div className="space-y-3">
        <p className="text-sm">{t('today.calendarSummary', { n: active, days: days.length })}</p>
        <div className="calendar grid w-fit grid-flow-col grid-rows-7 gap-1" aria-hidden="true">
          {days.map((ts) => {
            const n = activity.get(dayKey(ts))?.n ?? 0;
            return <span key={ts} title={t('today.dayCell', { date: fmt.format(ts), n })} className={cn('day size-3.5 rounded-[3px]', shades[level(n)])} />;
          })}
        </div>
        <p className="flex items-center gap-1 text-xs text-muted-foreground" aria-hidden="true">
          {t('today.less')} {shades.map((s) => <span key={s} className={cn('size-3 rounded-[3px]', s)} />)} {t('today.more')}
        </p>
      </div>
    </div>
  );
}
