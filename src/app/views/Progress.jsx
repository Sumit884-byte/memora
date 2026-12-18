import { useEffect, useMemo, useState } from 'react';
import { cn } from 'cn';
import { DownloadIcon, RotateCcwIcon, CheckIcon, XIcon, ChevronDownIcon, InfoIcon, BrainIcon, CalendarClockIcon, PlayIcon, AwardIcon, LockIcon, NetworkIcon, FingerprintIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, CardAction } from '@/components/ui/card';
import { Progress as Bar } from '@/components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { skillStatus, summarizeForTeacher, createState, recallAvailableAt, learningProfile, buildDependencyMap } from '@/engine/index.js';
import { db } from '@/storage/db.js';
import { SectionNav } from '../components/navigation.jsx';
import { overallProgress, upcomingRevision, streak, achievements } from '@/features/dashboard.js';
import { useApp } from '../store.jsx';
import { t, formatWhen, getLocale } from '../lib/i18n.js';
import { download, plainText, focusId, pct } from '../lib/text.js';
import { PageHeader, SectionTitle, StatusBadge, ModeBadge, ConfirmDialog, EmptyState, StatRow, StatTile, useLimit } from '../components/common.jsx';

const LADDER = ['learning', 'practiced', 'recalled', 'durable'];
const BAR = { learning: 'bg-status-learning', practiced: 'bg-status-practiced', recalled: 'bg-status-recalled', durable: 'bg-status-durable', 'not-started': 'bg-muted' };

export function Progress() {
  const { pack, rawPack, state, now, replaceState, version, packs, setFocus, go } = useApp();
  const at = now();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const profile = useMemo(() => learningProfile(pack, state, at), [pack, state, version]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const map = useMemo(() => buildDependencyMap(pack, state), [pack, state, version]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const overall = useMemo(() => overallProgress(pack, state), [pack, state, version]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const coming = useMemo(() => upcomingRevision(pack, state, at), [pack, state, version]);
  const [others, setOthers] = useState(null);
  useEffect(() => {
    let alive = true;
    db.getAll('progress').then((saved) => { if (alive) setOthers(saved ?? []); });
    return () => { alive = false; };
  }, [version]);
  const allEntries = useMemo(() => {
    const m = new Map((others ?? []).filter((x) => x?.packId).map((x) => [x.packId, x]));
    m.set(rawPack.id, state);
    return [...packs.values()].map(({ pack: p }) => ({ pack: p, state: m.get(p.id) ?? null }));
  }, [others, packs, rawPack, state]);
  const days = streak(allEntries.map((e) => e.state).filter(Boolean), at);
  const badges = achievements(allEntries, at);
  const dueNow = coming.find((g) => g.now);
  const dueCount = dueNow ? dueNow.reviews.reduce((n, r) => n + r.n, 0) + dueNow.recall.length : 0;
  const practise = (label, ids) => { setFocus({ label, ids: new Set(ids) }); go('learn'); };
  const skillIds = (id) => pack.questions.filter((q) => q.skills.includes(id)).map((q) => q.id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const counts = useMemo(() => Object.entries(state.misconceptionCounts).filter(([, n]) => n > 0), [state, version]);
  const recent = state.history.slice(-12).reverse();
  // Still-happening mistakes first, then by how often.
  const statusOrder = { active: 0, improving: 1, resolved: 2 };
  const sortedCounts = [...counts].sort((a, b) => (statusOrder[profile.mistakes.find((x) => x.id === a[0])?.status] ?? 0) - (statusOrder[profile.mistakes.find((x) => x.id === b[0])?.status] ?? 0) || b[1] - a[1]);
  const [shownCounts, moreCounts] = useLimit(sortedCounts, 6, 'patterns-more');
  const byId = useMemo(() => new Map([...pack.questions, ...pack.transferQuestions].map((q) => [q.id, q])), [pack]);

  return (
    <div>
      <PageHeader title={t('prog.title')} description={`${pack.subject}: ${pack.topic}`} />
      <Alert className="mb-6"><InfoIcon /><AlertDescription className="note">{t('prog.estimateNote')}</AlertDescription></Alert>

      <SectionNav items={[
        { id: pack.skills.length > COMPACT_AFTER ? 'skills-h' : 'skills-list', label: t('dash.skillsNav'), count: pack.skills.length },
        { id: 'up-h', label: t('dash.upcoming'), count: dueCount || null },
        { id: 'dna-h', label: t('dna.title') },
        { id: 'map-h', label: t('map.title') },
        { id: 'pat-h', label: t('prog.patterns'), count: counts.length || null },
        { id: 'history-h', label: t('prog.historyNav') },
        { id: 'share-h', label: t('prog.shareNav') },
      ]} />

      <StatRow className="mb-10">
        <StatTile label={t('dash.overall')} value={pct(overall.share)} hint={t('dash.overallHint')} />
        <StatTile label={t('dash.secure')} value={`${overall.counts.practiced + overall.counts.recalled + overall.counts.durable} / ${pack.skills.length}`} hint={t('dash.secureHint')} />
        <StatTile label={t('dash.dueNow')} value={dueCount} tone={dueCount ? 'warning' : 'default'} />
        <StatTile label={t('dash.streak')} value={days.current} hint={t('dash.streakHint', { best: days.best })} />
      </StatRow>

      {pack.skills.length > COMPACT_AFTER ? <SkillRows pack={pack} state={state} at={at} /> : (
      <ul id="skills-list" aria-label={t('dash.skillsNav')} className="skills grid scroll-mt-32 grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
        {pack.skills.map((s) => {
          const st = state.skills[s.id];
          const { status, missing } = skillStatus(st);
          const recallAt = recallAvailableAt(st);
          const p = Math.round(st.p * 100);
          const idx = LADDER.indexOf(status);
          return (
            <li key={s.id}>
              <Card className={cn('skill-card h-full', `status-${status}`)}>
                <CardHeader>
                  <CardTitle><h3>{s.name}</h3></CardTitle>
                  {s.description ? <CardDescription>{s.description}</CardDescription> : null}
                  <CardAction><StatusBadge status={status} /></CardAction>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-sm">
                      <span id={`est-${s.id}-l`} className="text-muted-foreground">{t('prog.estimate')}</span>
                      <span className="font-medium tabular-nums">{p}%</span>
                    </div>
                    <Bar value={p} aria-labelledby={`est-${s.id}-l`} aria-valuetext={`${p}%`} />
                  </div>
                  <ol className="ladder grid grid-cols-4 gap-1.5 text-center text-xs" aria-label={t(`status.${status}`)}>
                    {LADDER.map((x, i) => (
                      <li key={x} aria-current={i === idx ? 'step' : undefined} className={cn('space-y-1.5', i <= idx ? 'reached text-foreground' : 'text-muted-foreground')}>
                        <span aria-hidden="true" className={cn('block h-1.5 rounded-full', i <= idx ? BAR[status] : 'bg-muted')} />
                        {t(`status.${x}`)}
                      </li>
                    ))}
                  </ol>
                  {missing.length ? <p className="text-sm"><strong>{t('prog.needs')}:</strong> <span className="text-muted-foreground">{missing.join(' ')}</span></p> : null}
                  {status === 'practiced' && recallAt ? <p className="text-sm text-status-recalled">{t('prog.recallAt', { when: formatWhen(recallAt, at) })}</p> : null}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
      )}

      <Upcoming groups={coming} now={at} />
      <LearningDNA profile={profile} onPractise={(sk) => practise(sk.name, skillIds(sk.skill))} />
      <KnowledgeMap map={map} onPractise={(n) => practise(n.name, skillIds(n.id))} />

      <section aria-labelledby="pat-h">
        <SectionTitle id="pat-h">{t('prog.patterns')}</SectionTitle>
        {counts.length ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {shownCounts.map(([id, n]) => {
              const m = pack.misconceptions.find((x) => x.id === id);
              const resolved = state.resolvedMisconceptions[id] ?? 0;
              const st = profile.mistakes.find((x) => x.id === id)?.status;
              return (
                <li key={id} className="flex items-center justify-between gap-3 rounded-lg border bg-card p-3 text-sm">
                  <span>{m?.label ?? id}</span>
                  <span className="shrink-0 text-right tabular-nums text-muted-foreground">
                    {n}×{resolved ? <span className="ml-2 text-success">{resolved} ✓</span> : null}
                    {st ? <span className={cn('ml-2 rounded-full border px-2 py-0.5 text-xs', st === 'resolved' ? 'border-success/60 text-success' : st === 'improving' ? 'border-primary/60 text-primary' : 'border-warning/60 text-warning')}>{t(`dna.mistake.${st}`)}</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : <EmptyState icon={BrainIcon} title={t('prog.patternsNone')} />}
        {moreCounts}
      </section>

      {recent.length ? (
        <Collapsible id="history-h" className="history mt-8 scroll-mt-32 rounded-xl border bg-card">
          <CollapsibleTrigger className="group flex w-full items-center justify-between p-4 font-medium">
            {t('prog.history')}
            <ChevronDownIcon className="size-4 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
          </CollapsibleTrigger>
          <CollapsibleContent className="px-4 pb-4">
            <Table>
              <TableHeader>
                <TableRow>{['', t('q.yourAnswer'), t('conf.legend'), ''].map((x, i) => <TableHead key={i} scope="col">{x}</TableHead>)}</TableRow>
              </TableHeader>
              <TableBody>
                {recent.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell><ModeBadge mode={r.mode} /></TableCell>
                    <TableCell className="max-w-md truncate">{truncate(plainText(byId.get(r.questionId)?.prompt ?? r.questionId), 70)}</TableCell>
                    <TableCell>{t(`conf.${r.confidence}`)}</TableCell>
                    <TableCell>{r.correct
                      ? <CheckIcon className="size-4 text-success" aria-label={t('fb.correct')} />
                      : <XIcon className="size-4 text-destructive" aria-label={t('fb.incorrect')} />}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CollapsibleContent>
        </Collapsible>
      ) : null}

      <Achievements list={badges} />

      <Card id="share-h" className="share mt-8 scroll-mt-32">
        <CardContent><p className="text-sm text-muted-foreground">{t('prog.shareHelp')}</p></CardContent>
        <CardFooter className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => {
            const sum = summarizeForTeacher(rawPack, state, at);
            download(new Blob([JSON.stringify(sum)], { type: 'application/json' }), `memora-summary-${pack.id}.json`);
          }}><DownloadIcon />{t('prog.share')}</Button>
          <ConfirmDialog
            trigger={<Button type="button" variant="outline" className="text-destructive hover:text-destructive"><RotateCcwIcon />{t('prog.reset')}</Button>}
            title={t('prog.reset')}
            description={t('prog.resetConfirm')}
            actionLabel={t('prog.reset')}
            onConfirm={async () => {
              await replaceState(createState(rawPack, at));
              focusId('main');
            }}
          />
        </CardFooter>
      </Card>
    </div>
  );
}

// Subjects with many skills get one row per skill instead of a card, weakest first,
// so the page stays scannable; the list is cut to the first rows with "show all".
const COMPACT_AFTER = 6;
// Skills in progress come first (weakest first), then ones not started, then the secure ones.
const ROW_ORDER = ['learning', 'not-started', 'practiced', 'recalled', 'durable'];
function SkillRows({ pack, state, at }) {
  const rows = pack.skills.map((s) => ({ s, st: state.skills[s.id], ...skillStatus(state.skills[s.id]) }))
    .sort((a, b) => ROW_ORDER.indexOf(a.status) - ROW_ORDER.indexOf(b.status) || a.st.p - b.st.p);
  const [shown, more] = useLimit(rows, 8, 'skills-more');
  return (
    <section aria-labelledby="skills-h">
      <h3 id="skills-h" className="mb-3 text-2xl">{t('dash.skills', { n: pack.skills.length })}</h3>
      <p className="mb-3 text-sm text-muted-foreground">{t('dash.skillsOrder')}</p>
      <ul className="skills divide-y border-y">
        {shown.map(({ s, st, status, missing }) => {
          const p = Math.round(st.p * 100);
          const recallAt = recallAvailableAt(st);
          return (
            <li key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1.5 py-3 md:grid-cols-[minmax(0,1.4fr)_minmax(8rem,1fr)_auto]">
              <div className="min-w-0">
                <h4 className="font-semibold leading-snug">{s.name}</h4>
                {missing.length ? <p className="truncate text-xs text-muted-foreground" title={missing.join(' ')}>{missing[0]}</p> : null}
                {status === 'practiced' && recallAt ? <p className="text-xs text-status-recalled">{t('prog.recallAt', { when: formatWhen(recallAt, at) })}</p> : null}
              </div>
              <div className="col-span-2 flex items-center gap-2 md:col-span-1">
                <Bar value={p} className="h-1.5" aria-label={`${t('prog.estimate')}: ${s.name}`} aria-valuetext={`${p}%`} />
                <span className="w-10 text-right text-sm tabular-nums">{p}%</span>
              </div>
              <StatusBadge status={status} className="row-start-1 col-start-2 justify-self-end md:row-auto md:col-auto" />
            </li>
          );
        })}
      </ul>
      {more}
    </section>
  );
}

const UPCOMING_LINES = 3;

function Upcoming({ groups, now }) {
  const fmt = new Intl.DateTimeFormat(getLocale(), { weekday: 'long', day: 'numeric', month: 'short' });
  return (
    <section aria-labelledby="up-h">
      <SectionTitle id="up-h" className="flex items-center gap-2"><CalendarClockIcon className="size-6 text-primary" aria-hidden="true" />{t('dash.upcoming')}</SectionTitle>
      {groups.length ? (
        <ol className="divide-y border-y">
          {groups.map((g) => (
            <li key={g.day} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
              <p className={cn('font-semibold', g.now && 'text-warning')}>{g.now ? t('dash.now') : fmt.format(g.at)}</p>
              <UpcomingDay g={g} />
            </li>
          ))}
        </ol>
      ) : <p className="text-muted-foreground">{t('dash.upcomingNone')}</p>}
      <span className="sr-only">{formatWhen(now, now)}</span>
    </section>
  );
}

const MEASURES = ['understanding', 'recall', 'application'];

function UpcomingDay({ g }) {
  const [open, setOpen] = useState(false);
  const lines = [
    ...g.recall.map((r) => ({ key: `r-${r.skill}`, text: t('dash.recallCheck', { skill: r.name }) })),
    ...g.reviews.slice().sort((a, b) => b.n - a.n).map((r) => ({ key: `v-${r.skill}`, text: t(r.n === 1 ? 'dash.reviewOne' : 'dash.reviews', { n: r.n, skill: r.name }) })),
  ];
  const shown = open ? lines : lines.slice(0, UPCOMING_LINES);
  const hidden = lines.length - shown.length;
  return (
    <ul className="space-y-0.5 text-sm">
      {shown.map((l) => <li key={l.key}>{l.text}</li>)}
      {hidden > 0 || open ? (
        <li>
          <button type="button" className="text-sm font-medium text-primary hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t('list.showFewer') : t('dash.moreSkills', { n: hidden })}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

// Learning DNA: understanding, recall and application measured separately,
// confidence against results, and observations that appear only with enough evidence.
function LearningDNA({ profile, onPractise }) {
  const c = profile.calibration;
  const [needShown, needMore] = useLimit(profile.needsPractice, 4, 'needs-more');
  return (
    <section aria-labelledby="dna-h">
      <SectionTitle id="dna-h" className="flex items-center gap-2"><FingerprintIcon className="size-6 text-primary" aria-hidden="true" />{t('dna.title')}</SectionTitle>
      <p className="-mt-2 mb-5 max-w-prose text-sm text-muted-foreground">{t('dna.help')}</p>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-8 lg:grid-cols-2">
        <div>
          <h4 className="mb-3 font-semibold">{t('dna.measures')}</h4>
          <dl className="space-y-4">
            {MEASURES.map((k) => {
              const m = profile.overall[k];
              const v = m.accuracy == null ? 0 : Math.round(m.accuracy * 100);
              return (
                <div key={k}>
                  <div className="flex justify-between text-sm">
                    <dt id={`dna-${k}`}>{t(`dna.${k}`)} <span className="text-muted-foreground">· {t(`dna.${k}Help`)}</span></dt>
                    <dd className="font-medium tabular-nums">{m.enough ? `${v}%` : t('dna.notEnough')}</dd>
                  </div>
                  <Bar value={m.enough ? v : 0} aria-labelledby={`dna-${k}`} aria-valuetext={m.enough ? `${v}%` : t('dna.notEnough')} className={cn(!m.enough && 'opacity-40')} />
                  <p className="mt-1 text-xs text-muted-foreground">{t('dna.basedOn', { n: m.n })}</p>
                </div>
              );
            })}
          </dl>
          <h4 className="mb-2 mt-6 font-semibold">{t('dna.confidence')}</h4>
          <p className="text-sm">
            {c.strength === 'not-enough-evidence' ? t('dna.calNotEnough', { n: c.n ?? 0 })
              : t(`dna.cal.${c.pattern ?? 'calibrated'}`, { sure: c.byConfidence?.high?.n ? pct(c.byConfidence.high.correct / c.byConfidence.high.n) : '–' })}
            {c.change && c.strength !== 'not-enough-evidence' ? ` ${t(`dna.calChange.${c.change}`)}` : ''}
          </p>
        </div>
        <div>
          <h4 className="mb-3 font-semibold">{t('dna.noticed')}</h4>
          {profile.patterns.length ? (
            <ul className="space-y-3">
              {profile.patterns.map((p, i) => (
                <li key={i} className="rounded-lg border bg-card p-3 text-sm">
                  <p>{p.text}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{t('dna.evidence', { n: p.evidence, days: p.windowDays })} · {t(`dna.strength.${p.strength}`)}</p>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">{t('dna.noPatterns', { n: profile.evidence.answers })}</p>}
          {profile.needsPractice.length ? (
            <>
              <h4 className="mb-3 mt-6 font-semibold">{t('dna.needsPractice')}</h4>
              <ul className="divide-y border-y">
                {needShown.map((n) => (
                  <li key={n.skill} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold">{n.name}</p>
                      <p className="text-muted-foreground">{n.reasons[0]}</p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => onPractise(n)} aria-label={`${t('notes.practise')}: ${n.name}`}><PlayIcon />{t('notes.practise')}</Button>
                  </li>
                ))}
              </ul>
              {needMore}
            </>
          ) : null}
          {profile.growth.change ? <p className="mt-4 text-sm">{t(`dna.growth.${profile.growth.change}`, { first: pct(profile.growth.first), latest: pct(profile.growth.latest) })}</p> : null}
        </div>
      </div>
    </section>
  );
}

// The knowledge map as levels: foundations first, then what builds on them.
function KnowledgeMap({ map, onPractise }) {
  const levels = [];
  for (const n of map.nodes) (levels[n.depth] ??= []).push(n);
  const name = (id) => map.nodes.find((n) => n.id === id)?.name ?? id;
  return (
    <section aria-labelledby="map-h">
      <SectionTitle id="map-h" className="flex items-center gap-2"><NetworkIcon className="size-6 text-primary" aria-hidden="true" />{t('map.title')}</SectionTitle>
      <p className="-mt-2 mb-5 max-w-prose text-sm text-muted-foreground">{t('map.help')}</p>
      <ol className="map grid gap-4" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(14rem, 1fr))` }}>
        {levels.map((nodes, d) => (
          <li key={d} className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{d === 0 ? t('map.foundations') : t('map.level', { n: d + 1 })}</p>
            <ul className="space-y-3">
              {nodes.map((n) => (
                <li key={n.id} className={cn('rounded-lg border bg-card p-3 text-sm', n.missing.length && 'border-warning/60', !n.unlocked && 'border-dashed')}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold leading-snug">{n.name}</p>
                    {n.unlocked ? <StatusBadge status={n.status} className="shrink-0" /> : <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><LockIcon className="size-3.5" aria-hidden="true" />{t('map.locked')}</span>}
                  </div>
                  {n.requires.length ? (
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {t('map.buildsOn')} {n.requires.map((r) => <span key={r} className={cn(n.missing.includes(r) ? 'font-semibold text-warning' : '')}>{name(r)}{n.missing.includes(r) ? ` (${t('map.notYet')})` : ''}</span>).reduce((acc, el, i) => (i ? [...acc, ', ', el] : [el]), [])}
                    </p>
                  ) : null}
                  {n.unlocked && n.status !== 'durable' ? (
                    <Button size="sm" variant="ghost" className="-ml-2 mt-1 h-8" onClick={() => onPractise(n)} aria-label={`${t('notes.practise')}: ${n.name}`}><PlayIcon />{t('notes.practise')}</Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Achievements({ list }) {
  const got = list.filter((a) => a.earned).length;
  return (
    <Collapsible className="mt-8 rounded-xl border bg-card">
      <CollapsibleTrigger className="group flex w-full items-center justify-between p-4 font-medium">
        <span className="flex items-center gap-2"><AwardIcon className="size-4 text-primary" aria-hidden="true" />{t('dash.achievements', { n: got, total: list.length })}</span>
        <ChevronDownIcon className="size-4 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent className="px-4 pb-4">
        <p className="mb-3 text-sm text-muted-foreground">{t('dash.achievementsHelp')}</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {list.map((a) => (
            <li key={a.id} className={cn('flex items-start gap-2 rounded-md border p-3 text-sm', a.earned ? 'border-success/50' : 'text-muted-foreground')}>
              {a.earned ? <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /> : <LockIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
              <span><strong className={a.earned ? 'text-foreground' : ''}>{t(`ach.${a.id}`)}</strong><span className="sr-only">{a.earned ? ` (${t('dash.earned')})` : ` (${t('dash.notYet')})`}</span><br />{t(`ach.${a.id}.help`)}</span>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

function truncate(s, n) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
