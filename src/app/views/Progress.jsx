import { useMemo } from 'react';
import { cn } from 'cn';
import { DownloadIcon, RotateCcwIcon, CheckIcon, XIcon, ChevronDownIcon, InfoIcon, BrainIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, CardAction } from '@/components/ui/card';
import { Progress as Bar } from '@/components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { skillStatus, summarizeForTeacher, createState, recallAvailableAt } from '@/engine/index.js';
import { useApp } from '../store.jsx';
import { t, formatWhen } from '../lib/i18n.js';
import { download, plainText, focusId } from '../lib/text.js';
import { PageHeader, SectionTitle, StatusBadge, ModeBadge, ConfirmDialog, EmptyState } from '../components/common.jsx';

const LADDER = ['learning', 'practiced', 'recalled', 'durable'];
const BAR = { learning: 'bg-status-learning', practiced: 'bg-status-practiced', recalled: 'bg-status-recalled', durable: 'bg-status-durable', 'not-started': 'bg-muted' };

export function Progress() {
  const { pack, rawPack, state, now, replaceState, version } = useApp();
  const at = now();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const counts = useMemo(() => Object.entries(state.misconceptionCounts).filter(([, n]) => n > 0), [state, version]);
  const recent = state.history.slice(-12).reverse();
  const byId = useMemo(() => new Map([...pack.questions, ...pack.transferQuestions].map((q) => [q.id, q])), [pack]);

  return (
    <div>
      <PageHeader title={t('prog.title')} description={`${pack.subject}: ${pack.topic}`} />
      <Alert className="mb-6"><InfoIcon /><AlertDescription className="note">{t('prog.estimateNote')}</AlertDescription></Alert>

      <ul className="skills grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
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

      <section aria-labelledby="pat-h">
        <SectionTitle id="pat-h">{t('prog.patterns')}</SectionTitle>
        {counts.length ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {counts.map(([id, n]) => {
              const m = pack.misconceptions.find((x) => x.id === id);
              const resolved = state.resolvedMisconceptions[id] ?? 0;
              return (
                <li key={id} className="flex items-center justify-between gap-3 rounded-lg border bg-card p-3 text-sm">
                  <span>{m?.label ?? id}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {n}×{resolved ? <span className="ml-2 text-success">{resolved} ✓</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : <EmptyState icon={BrainIcon} title={t('prog.patternsNone')} />}
      </section>

      {recent.length ? (
        <Collapsible className="history mt-8 rounded-xl border bg-card">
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

      <Card className="share mt-8">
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

function truncate(s, n) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
