import { useEffect, useMemo, useState } from 'react';
import { cn } from 'cn';
import {
  ListChecksIcon, TargetIcon, TimerIcon, ShieldCheckIcon, XCircleIcon, BookmarkIcon, SparklesIcon,
  SproutIcon, LayersIcon, ZapIcon, NotebookTextIcon, ArrowRightIcon, MountainIcon, ShuffleIcon, ChevronLeftIcon, ChevronRightIcon, EyeIcon, EyeOffIcon, PlayIcon, XIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Badge } from '@/components/ui/badge';
import { questionSets, packStats, toggleBookmark } from '@/engine/practiceSets.js';
import { buildCards, cardStatus, setCardStatus } from '@/engine/cards.js';
import { useApp } from '../store.jsx';
import { t, formatDuration } from '../lib/i18n.js';
import { pct, plainText, focusId } from '../lib/text.js';
import { PageHeader, SectionTitle, StatTile, StatRow, Rich, EmptyState, Board, BoardTitle, BoardButton } from '../components/common.jsx';
import { dailySet, dailyProgress, boosterIds } from '@/engine/boosters.js';

export function Practice() {
  const { pack, state, version, setFocus, go, now, commit } = useApp();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stats = useMemo(() => packStats(pack, state), [pack, state, version]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sets = useMemo(() => questionSets(pack, state), [pack, state, version]);

  const start = (label, ids) => {
    setFocus({ label, ids: new Set(ids) });
    go('learn');
  };

  // Today's set is fixed for the day; save it the first time it is made.
  const at = now();
  const madeBefore = state.daily?.day;
  const daily = dailySet(pack, state, at);
  const isNew = madeBefore !== daily.day;
  useEffect(() => { if (isNew) commit(); }, [isNew, commit]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const progress = useMemo(() => dailyProgress(state, daily, at), [state, daily, version]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const booster = useMemo(() => boosterIds(pack, state, at), [pack, state, version]);
  const allDone = progress.done.length >= progress.total;

  const main = [
    ['booster', t('set.booster'), booster, ZapIcon],
    ['mistakes', t('set.mistakes'), sets.mistakes, XCircleIcon, 'accent'],
    ['bookmarked', t('set.bookmarked'), sets.bookmarked, BookmarkIcon],
    ['unattempted', t('set.unattempted'), sets.unattempted, SparklesIcon],
    ['beginner', t('set.beginner'), sets.beginner, SproutIcon],
    ['core', t('set.core'), sets.core, LayersIcon],
    ['stretch', t('set.stretch'), sets.stretch, MountainIcon],
    ['transfer', t('set.transfer'), sets.transfer, ShuffleIcon],
  ];

  return (
    <div>
      <Board>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-end">
          <div className="space-y-5">
            <p className="text-sm text-chalk/70">{t('prac.title')} · {pack.subject}: {pack.topic}</p>
            <BoardTitle id="daily-h">
              {allDone ? t('daily.done') : progress.done.length ? t('daily.headSome', { d: progress.done.length, n: progress.total }) : t('daily.head', { n: progress.total })}
            </BoardTitle>
            <p className="max-w-xl text-chalk/75">{t('daily.why')}</p>
            <div className="flex flex-wrap gap-3">
              <BoardButton id="daily-start" type="button" onClick={() => start(t('daily.label'), allDone ? daily.ids : daily.ids.filter((id) => !progress.done.includes(id)))}>
                {allDone ? t('daily.again') : progress.done.length ? t('daily.continue') : t('daily.start')}<ArrowRightIcon />
              </BoardButton>
              <BoardButton quiet type="button" onClick={() => go('notes')}><NotebookTextIcon />{t('notes.open')}</BoardButton>
            </div>
          </div>
          <div className="space-y-3">
            <p className="text-sm text-chalk/70">{t('daily.label')}</p>
            <p className="font-serif">
              <span className="text-7xl font-semibold leading-none tabular-nums">{progress.done.length}</span>
              <span className="ml-2 text-2xl text-chalk/60 tabular-nums">/ {progress.total}</span>
            </p>
            <ol className="daily-dots flex gap-1.5" aria-label={t('daily.headSome', { d: progress.done.length, n: progress.total })}>
              {daily.ids.map((id, k) => <li key={id} className={cn('h-2 flex-1 rounded-full', k < progress.done.length ? 'bg-[#f2d57e]' : 'bg-chalk/15')} />)}
            </ol>
          </div>
        </div>
      </Board>

      <StatRow>
        <StatTile icon={ListChecksIcon} label={t('prac.stats.attempted')} value={`${stats.attempted} / ${stats.total}`} />
        <StatTile icon={TargetIcon} tone="primary" label={t('prac.stats.accuracy')} value={stats.accuracy == null ? '–' : pct(stats.accuracy)} />
        <StatTile icon={TimerIcon} label={t('prac.stats.time')} value={stats.avgMs == null ? '–' : formatDuration(stats.avgMs)} />
        <StatTile icon={ShieldCheckIcon} tone="success" label={t('prac.stats.durable')} value={`${stats.durable} / ${stats.skills}`} />
      </StatRow>

      <section aria-labelledby="sets-h">
        <SectionTitle id="sets-h">{t('prac.sets')}</SectionTitle>
        <p className="-mt-1 mb-4 text-sm text-muted-foreground">{t('prac.setsHelp')}</p>
        <ul className="set-grid grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {main.map(([key, label, ids, Icon, tone]) => (
            <SetCard key={key} id={`set-${key}`} label={label} ids={ids} icon={Icon} accent={tone === 'accent'} onStart={start} />
          ))}
        </ul>
        <h4 className="mb-3 mt-8 text-lg">{t('prac.bySkill')}</h4>
        <ul className="set-grid grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {pack.skills.map((s) => <SetCard key={s.id} id={`set-skill-${s.id}`} label={s.name} ids={sets.bySkill[s.id]} icon={TargetIcon} onStart={start} />)}
        </ul>
      </section>

      <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-2">
        <QuestionList headingId="mistakes-h" title={t('set.mistakes')} ids={sets.mistakes} empty={t('prac.mistakesNone')} onPractise={() => start(t('set.mistakes'), sets.mistakes)} />
        <QuestionList headingId="bookmarks-h" title={t('set.bookmarked')} ids={sets.bookmarked} empty={t('prac.bookmarksNone')} onPractise={() => start(t('set.bookmarked'), sets.bookmarked)} removable />
      </div>

      <Cards />
    </div>
  );
}

function SetCard({ id, label, ids, icon: Icon, accent, onStart }) {
  const n = ids.length;
  return (
    <li>
      <button
        type="button"
        id={id}
        disabled={!n}
        onClick={() => onStart(label, ids)}
        className={cn(
          'set-card group flex w-full items-start gap-3 rounded-lg border bg-card p-4 text-left transition-colors',
          'hover:border-primary hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-border disabled:hover:bg-card',
          accent && n && 'border-destructive/40 bg-destructive/5',
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="set-name line-clamp-2 font-semibold">{label}</span>
          {Icon ? <Icon aria-hidden="true" className={cn('mt-2 size-4 text-muted-foreground', accent && n && 'text-destructive')} /> : null}
        </span>
        <span className="set-count text-right">
          <span aria-hidden="true" className={cn('block font-serif text-3xl font-semibold leading-none tabular-nums', accent && n && 'text-destructive')}>{n}</span>
          <span className="sr-only">{t(n === 1 ? 'prac.countOne' : 'prac.count', { n })}</span>
        </span>
      </button>
    </li>
  );
}

function QuestionList({ headingId, title, ids, empty, onPractise, removable }) {
  const { pack, state, commit } = useApp();
  const byId = useMemo(() => new Map([...pack.questions, ...pack.transferQuestions].map((q) => [q.id, q])), [pack]);
  const lastMis = (id) => {
    for (let i = state.history.length - 1; i >= 0; i--) {
      if (state.history[i].questionId === id) return state.history[i].misconception;
    }
    return null;
  };
  return (
    <section aria-labelledby={headingId}>
      <SectionTitle id={headingId} className="flex items-center gap-2">
        <span tabIndex={-1} className="outline-none">{title}</span>
        <Badge variant="secondary" className="tabular-nums">{ids.length}</Badge>
      </SectionTitle>
      {ids.length ? (
        <Card className="gap-0 py-0">
          <ol className="q-list divide-y">
            {ids.map((id) => {
              const q = byId.get(id);
              if (!q) return null;
              const mis = !removable ? pack.misconceptions.find((m) => m.id === lastMis(id)) : null;
              return (
                <li key={id} className="flex items-start gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <Rich text={q.prompt} className="q-text" />
                    {mis ? <p className="mt-1 text-xs text-warning">{mis.label}</p> : null}
                  </div>
                  {removable ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`${t('prac.remove')}: ${plainText(q.prompt)}`}
                      onClick={async () => {
                        toggleBookmark(state, id);
                        await commit();
                        focusId(headingId);
                      }}
                    >
                      <XIcon />{t('prac.remove')}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <CardFooter className="border-t py-3">
            <Button type="button" onClick={onPractise}><PlayIcon />{t('prac.practiseThese')}</Button>
          </CardFooter>
        </Card>
      ) : (
        <EmptyState icon={removable ? BookmarkIcon : XCircleIcon} title={empty} />
      )}
    </section>
  );
}

function Cards() {
  const { pack, state, commit, version } = useApp();
  const all = useMemo(() => buildCards(pack), [pack]);
  const [filter, setFilter] = useState('all');
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => { setIndex(0); setOpen(false); }, [pack.id]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const counts = useMemo(() => {
    const c = { unseen: 0, revise: 0, got: 0 };
    for (const card of all) c[cardStatus(state, card.id)] += 1;
    return c;
  }, [all, state, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const cards = filter === 'all' ? all : all.filter((c) => cardStatus(state, c.id) === filter);
  const i = index >= cards.length ? 0 : index;
  const card = cards[i];
  const skillName = (id) => pack.skills.find((s) => s.id === id)?.name ?? '';
  const status = card ? cardStatus(state, card.id) : null;

  const move = (d) => {
    setIndex((i + d + cards.length) % cards.length);
    setOpen(false);
    focusId('card-front');
  };
  const mark = async (s) => {
    setCardStatus(state, card.id, s);
    await commit();
    setOpen(false);
    // Advance unless the filter now hides this card (then the same index shows the next one).
    if (filter === 'all' || filter === s) setIndex((i + 1) % Math.max(1, cards.length));
    focusId('card-front');
  };

  return (
    <section aria-labelledby="cards-h" className="cards">
      <SectionTitle id="cards-h">{t('cards.title')}</SectionTitle>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span id="cf-label" className="text-sm font-medium text-muted-foreground">{t('cards.filter')}</span>
        <ToggleGroup
          type="single"
          variant="outline"
          aria-labelledby="cf-label"
          value={filter}
          onValueChange={(v) => {
            if (!v) return;
            setFilter(v);
            setIndex(0);
            setOpen(false);
          }}
        >
          {[['all', all.length], ['unseen', counts.unseen], ['revise', counts.revise], ['got', counts.got]].map(([k, n]) => (
            <ToggleGroupItem key={k} id={`cf-${k}`} value={k} className="px-3">
              {t(`cards.${k}`)} <span className="tabular-nums text-muted-foreground">{n}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {card ? (
        <Card className={cn('flashcard mx-auto max-w-2xl', status === 'got' && 'border-success/50', status === 'revise' && 'border-warning/50')}>
          <CardHeader>
            <CardDescription className="flex flex-wrap items-center gap-2">
              <span>{t('cards.of', { i: i + 1, n: cards.length })}</span>
              <Badge variant="outline">{t(`cards.kind.${card.kind}`)}</Badge>
              {card.skill ? <span>{skillName(card.skill)}</span> : null}
              {status !== 'unseen' ? <Badge variant="outline" className={status === 'got' ? 'border-success/60 text-success' : 'border-warning/60 text-warning'}>{t(`cards.${status}`)}</Badge> : null}
            </CardDescription>
            <CardTitle id="card-front" tabIndex={-1} className="card-front pt-2 font-serif text-2xl leading-snug outline-none">
              <Rich text={card.front} />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Button type="button" variant="secondary" aria-expanded={open} aria-controls="card-back"
              onClick={() => { setOpen(!open); focusId(open ? 'card-front' : 'card-back'); }}>
              {open ? <EyeOffIcon /> : <EyeIcon />}{open ? t('cards.hide') : t('cards.show')}
            </Button>
            <div id="card-back" hidden={!open} tabIndex={-1} className="card-back mt-4 space-y-2 rounded-lg border bg-muted/30 p-4 outline-none">
              {card.back.map((b, k) => <Rich as="p" key={k} text={b} />)}
              {card.example ? <p className="example text-sm text-muted-foreground"><strong className="text-foreground">{t('fb.example')}:</strong> <Rich text={card.example} /></p> : null}
              <div className="flex flex-wrap gap-2 pt-2">
                <Button type="button" variant="outline" className="border-warning/60 text-warning hover:text-warning" onClick={() => mark('revise')}>{t('cards.revise')}</Button>
                <Button type="button" className="bg-success text-background hover:bg-success/90" onClick={() => mark('got')}>{t('cards.got')}</Button>
              </div>
            </div>
          </CardContent>
          <CardFooter className="card-nav justify-between border-t">
            <Button type="button" variant="ghost" disabled={cards.length < 2} onClick={() => move(-1)}><ChevronLeftIcon />{t('cards.prev')}</Button>
            <Button type="button" variant="ghost" disabled={cards.length < 2} onClick={() => move(1)}>{t('cards.next')}<ChevronRightIcon /></Button>
          </CardFooter>
        </Card>
      ) : (
        <EmptyState icon={LayersIcon} title={t('cards.none')} />
      )}
    </section>
  );
}
