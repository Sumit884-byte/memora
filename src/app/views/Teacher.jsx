import { useEffect, useMemo, useState } from 'react';
import { cn } from 'cn';
import { ShieldCheckIcon, UsersIcon, TrendingUpIcon, MegaphoneIcon, UploadIcon, Trash2Icon, DownloadIcon, PackageIcon, PackagePlusIcon, LightbulbIcon, CircleAlertIcon, CircleCheckIcon, SparklesIcon, LoaderCircleIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { aggregate, MIN_GROUP_SIZE, classTrends, currentSummaries, attentionTopics } from '@/engine/insights.js';
import { syntheticClassHistory } from '@/engine/simulate.js';
import { Line, LineChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { STATUSES } from '@/engine/masteryRules.js';
import { db } from '@/storage/db.js';
import { exportPackBlob, importPack, readJsonFile, removeImportedPack, localizePack, savePack } from '@/packs/registry.js';
import { useApp } from '../store.jsx';
import { t } from '../lib/i18n.js';
import { download, focusId, pct } from '../lib/text.js';
import { SectionNav } from '../components/navigation.jsx';
import { SectionTitle, FileButton, Board, BoardTitle, PackOptions, useLimit, SubjectFilter, matchesSubject } from '../components/common.jsx';
import { TeacherQrPanel } from '../components/QrTransfer.jsx';

const cohortCache = new Map();
let lastSource = 'synthetic';
const SEG = {
  'not-started': 'bg-status-not-started',
  learning: 'bg-status-learning',
  practiced: 'bg-status-practiced',
  recalled: 'bg-status-recalled',
  durable: 'bg-status-durable',
};

export function Teacher() {
  const { packs, packId, locale, reloadPacks, selectPack } = useApp();
  const [chosen, setChosen] = useState(packId);
  const [source, setSourceState] = useState(lastSource);
  const [stored, setSummaries] = useState([]);
  const [message, setMessage] = useState(null);
  const [query, setQuery] = useState('');
  const packRows = [...packs.values()].map(({ pack: p, source: src }) => ({ p, src, lp: localizePack(p, locale) })).filter((x) => matchesSubject(x.lp, query));
  const [shownPacks, morePacks] = useLimit(packRows, 8, 'packs-more');
  const setSource = (s) => { lastSource = s; setSourceState(s); };
  const teacherPackId = packs.has(chosen) ? chosen : packId;
  const entry = packs.get(teacherPackId);
  const pack = useMemo(() => (entry ? localizePack(entry.pack, locale) : null), [entry, locale]);

  const refreshSummaries = async () => setSummaries((await db.getAll('summaries')) ?? []);
  useEffect(() => { refreshSummaries(); }, []);
  const forPack = stored.filter((s) => s.packId === teacherPackId);

  const show = (msg) => {
    setMessage(msg);
    focusId('teacher-msg');
  };

  const importSummaries = async (files) => {
    let added = 0;
    const problems = [];
    for (const f of files) {
      try {
        const data = await readJsonFile(f);
        for (const s of Array.isArray(data) ? data : [data]) {
          if (s?.kind === 'memora-summary' && typeof s.packId === 'string') {
            // Keep only the aggregate fields: never store anything else a file might carry.
            await db.put('summaries', undefined, { kind: s.kind, schemaVersion: s.schemaVersion, packId: s.packId, packVersion: s.packVersion, day: s.day, skills: s.skills, misconceptions: s.misconceptions, ...(s.resolved && typeof s.resolved === 'object' ? { resolved: s.resolved } : {}) });
            added += 1;
          } else problems.push(`${f.name}: not a Memora summary`);
        }
      } catch (e) {
        problems.push(`${f.name}: ${e.message}`);
      }
    }
    setSource('imported');
    await refreshSummaries();
    show({ ok: !problems.length, text: `+${added}`, list: problems.length ? problems : null });
  };

  // The aggregate (or the reason it is withheld) drives the board as well as the tables.
  // `history` is every summary (for trends); `summaries` is the class now (latest week with enough learners).
  let history = null;
  let summaries = null;
  let tooFew = false;
  if (pack) {
    if (source === 'synthetic') {
      if (!cohortCache.has(entry.pack.id)) cohortCache.set(entry.pack.id, syntheticClassHistory(entry.pack));
      history = cohortCache.get(entry.pack.id);
    } else if (forPack.length >= MIN_GROUP_SIZE) history = forPack;
    else tooFew = true;
    if (history) summaries = currentSummaries(entry.pack, history);
  }
  const a = summaries ? aggregate(pack, summaries) : null;
  const trend = history ? classTrends(pack, history) : null;
  const top = a?.misconceptions.slice().sort((x, y) => y.learners - x.learners || y.total - x.total)[0];
  const cells = a ? a.skills.reduce((n, sk) => n + STATUSES.reduce((m, st) => m + sk.counts[st], 0), 0) : 0;
  const durable = a ? a.skills.reduce((n, sk) => n + sk.counts.durable, 0) : 0;

  return (
    <div>
      <Board>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-end">
          <div className="space-y-5">
            <p className="text-sm text-chalk/70">{t('teacher.title')}{pack ? ` · ${t('teacher.biggest', { topic: pack.topic })}` : ''}</p>
            {tooFew ? (
              <BoardTitle className="msg text-3xl md:text-4xl">{t('teacher.tooFew', { min: MIN_GROUP_SIZE })}</BoardTitle>
            ) : (
              <BoardTitle className="text-3xl md:text-4xl">
                {top && top.learners ? t('teacher.headGap', { n: top.learners, total: a.n, m: top.label }) : t('teacher.headNone')}
              </BoardTitle>
            )}
            <p className="note flex max-w-xl items-start gap-2 text-sm text-chalk/75">
              <ShieldCheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{t('teacher.privacy')}
            </p>
          </div>
          <div className="space-y-2">
            <p className="text-sm text-chalk/70">{a && source === 'synthetic' ? t('teacher.synthetic') : t('teacher.imported', { n: forPack.length })}</p>
            <p className="font-serif">
              <span className="text-7xl font-semibold leading-none tabular-nums">{a ? a.n : forPack.length}</span>
              {tooFew ? <span className="ml-2 text-2xl text-chalk/60 tabular-nums">/ {MIN_GROUP_SIZE}</span> : null}
            </p>
            {a && cells ? <p className="text-chalk/80"><span className="font-semibold text-[#f2d57e]">{pct(durable / cells)}</span> {t('teacher.durableShare')}</p> : null}
          </div>
        </div>
      </Board>

      {message ? (
        <Alert id="teacher-msg" tabIndex={-1} role="status" variant={message.ok ? 'default' : 'destructive'} className={cn('msg mb-6', message.ok ? 'ok border-success/40' : 'err')}>
          {message.ok ? <CircleCheckIcon className="text-success" /> : <CircleAlertIcon />}
          <AlertTitle>{message.text}</AlertTitle>
          {message.list ? <AlertDescription><ul className="list-disc pl-4">{message.list.map((x, i) => <li key={i}>{x}</li>)}</ul></AlertDescription> : null}
        </Alert>
      ) : null}

      {pack ? (
        <div className="teacher-controls grid grid-cols-[minmax(0,1fr)] gap-6 border-b pb-6 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)_auto] md:items-end">
          <div className="space-y-2">
            <Label htmlFor="teacher-pack">{t('pack.choose')}</Label>
            <Select value={teacherPackId} onValueChange={setChosen}>
              <SelectTrigger id="teacher-pack" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent position="popper" className="max-h-[min(70vh,32rem)] w-[var(--radix-select-trigger-width)] min-w-72">
                <PackOptions packs={packs} locale={locale} />
              </SelectContent>
            </Select>
          </div>
          <fieldset className="source">
            <legend className="mb-2 text-sm font-semibold">{t('teacher.source')}</legend>
            <RadioGroup value={source} onValueChange={setSource} className="gap-1">
              {['synthetic', 'imported'].map((s) => (
                <Label key={s} htmlFor={`src-${s}`} className="flex min-h-9 cursor-pointer items-center gap-2 text-base font-normal">
                  <RadioGroupItem id={`src-${s}`} value={s} />
                  {s === 'synthetic' ? t('teacher.synthetic') : t('teacher.imported', { n: forPack.length })}
                </Label>
              ))}
            </RadioGroup>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <FileButton id="import-summaries" icon={UploadIcon} label={t('teacher.importSummaries')} accept=".json,application/json" multiple onFiles={importSummaries} />
            <Button type="button" variant="ghost" onClick={async () => { await db.clear('summaries'); await refreshSummaries(); }}>
              <Trash2Icon />{t('teacher.clearSummaries')}
            </Button>
          </div>
        </div>
      ) : null}

      <SectionNav items={[
        { id: 'att-h', label: t('teacher.attention') },
        { id: 'trend-h', label: t('teacher.trend') },
        { id: 'ts-h', label: t('teacher.skills') },
        { id: 'tm-h', label: t('teacher.misconceptions') },
        { id: 'tr-h', label: t('teacher.reteach') },
        { id: 'tp-h', label: t('teacher.packs'), count: packs.size },
      ].filter((i) => a || i.id === 'tp-h')} />

      {a ? <Insight a={a} trend={trend} pack={pack} /> : null}

      <section aria-labelledby="tp-h" className="packs">
        <SectionTitle id="tp-h">{t('teacher.packs')}</SectionTitle>
        <p className="-mt-2 mb-4 text-muted-foreground">{t('teacher.packsHelp')}</p>
        <SubjectFilter id="pack-filter" value={query} onChange={setQuery} count={packs.size} />
        {query && !packRows.length ? <p className="text-muted-foreground">{t('list.noMatch', { q: query })}</p> : null}
        <ul className="pack-list divide-y border-y">
          {shownPacks.map(({ p, src, lp }) => {
            return (
              <li key={p.id} className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-2 py-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] md:items-center">
                <div className="min-w-0">
                  <p className="text-sm text-muted-foreground">{lp.subject} · {src === 'built-in' ? t('teacher.builtIn') : p.generatedBy ? t('teacher.aiPack') : t('teacher.importedPack')} · v{p.version}</p>
                  <h4 className="text-lg leading-snug">{lp.topic}</h4>
                </div>
                <p className="text-sm text-muted-foreground">
                  {t('teacher.packStats', { q: p.questions.length, t: p.transferQuestions.length, m: p.misconceptions.length })}
                  <span className="ml-2 uppercase">{[p.locale, ...Object.keys(p.translations ?? {})].join(' · ')}</span>
                </p>
                <div className="flex gap-2 md:justify-end">
                  <Button type="button" variant="outline" size="sm" aria-label={`${t('teacher.export')}: ${lp.topic}`} onClick={async () => {
                    const { blob, filename } = await exportPackBlob(p);
                    download(blob, filename);
                  }}><DownloadIcon />{t('teacher.export')}</Button>
                  {src === 'imported' ? (
                    <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" aria-label={`${t('teacher.remove')}: ${lp.topic}`} onClick={async () => {
                      await removeImportedPack(p.id);
                      const fresh = await reloadPacks();
                      if (packId === p.id) await selectPack(null, fresh);
                      focusId('tp-h');
                    }}><Trash2Icon />{t('teacher.remove')}</Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
        {morePacks}
        <div className="mt-5">
          <FileButton id="import-pack" icon={PackagePlusIcon} variant="default" label={t('teacher.importPack')} accept=".json,.gz,application/json,application/gzip"
            onFiles={async ([file]) => {
              try {
                const res = await importPack(file);
                if (res.ok) {
                  await reloadPacks();
                  setChosen(res.pack.id);
                  show({ ok: true, text: t('teacher.imported.ok', { topic: res.pack.topic }), list: res.warnings.length ? res.warnings : null });
                } else {
                  show({ ok: false, text: t('teacher.imported.fail'), list: res.errors });
                }
              } catch (e) {
                show({ ok: false, text: t('teacher.imported.fail'), list: [e.message] });
              }
            }} />
        </div>
        <AiPackBuilder onCreated={async (res) => {
          await reloadPacks();
          setChosen(res.pack.id);
          show({ ok: true, text: t('ai.ok', { topic: res.pack.topic }), list: res.warnings.length ? res.warnings : null });
        }} onFailed={(list) => show({ ok: false, text: t('ai.fail'), list })} />
        <TeacherQrPanel
          pack={entry?.pack ?? null}
          onSummaryImported={async () => { setSource('imported'); await refreshSummaries(); }}
          onPackInstalled={async (p) => { setChosen(p.id); show({ ok: true, text: t('teacher.imported.ok', { topic: p.topic }) }); }}
        />
      </section>
    </div>
  );
}

// Drafts a pack on the server (which holds the AI key) and saves it on this
// device, after which it works offline like any imported pack.
function AiPackBuilder({ onCreated, onFailed }) {
  const { locale } = useApp();
  const [available, setAvailable] = useState(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const up = () => setOnline(navigator.onLine);
    window.addEventListener('online', up);
    window.addEventListener('offline', up);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', up); };
  }, []);
  useEffect(() => {
    if (!online || available !== null) return;
    fetch('api/generate-pack').then((r) => (r.ok ? r.json() : { available: false })).then((d) => setAvailable(Boolean(d.available))).catch(() => setAvailable(false));
  }, [online, available]);
  useEffect(() => {
    if (!busy) return undefined;
    const start = Date.now();
    const id = setInterval(() => setElapsed(Math.round((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(id);
  }, [busy]);

  const submit = async (e) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true); setElapsed(0);
    try {
      const r = await fetch('api/generate-pack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, locale }),
      });
      const data = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
      if (!r.ok) { onFailed([data.error, ...(data.errors ?? [])].filter(Boolean)); return; }
      const res = await savePack(data.pack);
      if (res.ok) { e.target.reset?.(); await onCreated({ pack: res.pack, warnings: data.warnings ?? res.warnings }); }
      else onFailed(res.errors);
    } catch (err) {
      onFailed([err.message]);
    } finally {
      setBusy(false);
    }
  };

  const disabled = busy || !online || available === false;
  return (
    <section aria-labelledby="ai-h" className="mt-10 rounded-lg border p-5">
      <h4 id="ai-h" className="flex items-center gap-2 text-lg"><SparklesIcon className="size-5 text-primary" aria-hidden="true" />{t('ai.title')}</h4>
      <p className="mt-1 mb-4 max-w-prose text-sm text-muted-foreground">{t('ai.help')}</p>
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2" aria-busy={busy}>
        <div className="grid gap-1.5"><Label htmlFor="ai-subject">{t('ai.subject')}</Label>
          <Input id="ai-subject" name="subject" required maxLength={60} placeholder={t('ai.subjectPh')} disabled={disabled} className="h-11 text-base" /></div>
        <div className="grid gap-1.5"><Label htmlFor="ai-topic">{t('ai.topic')}</Label>
          <Input id="ai-topic" name="topic" required maxLength={120} placeholder={t('ai.topicPh')} disabled={disabled} className="h-11 text-base" /></div>
        <div className="grid gap-1.5"><Label htmlFor="ai-level">{t('ai.level')}</Label>
          <Input id="ai-level" name="level" maxLength={40} placeholder={t('ai.levelPh')} disabled={disabled} className="h-11 text-base" /></div>
        <div className="grid gap-1.5"><Label htmlFor="ai-notes">{t('ai.notes')}</Label>
          <Input id="ai-notes" name="notes" maxLength={400} placeholder={t('ai.notesPh')} disabled={disabled} className="h-11 text-base" /></div>
        <div className="flex flex-wrap items-center gap-4 md:col-span-2">
          <Button type="submit" id="ai-create" disabled={disabled}>
            {busy ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : <SparklesIcon aria-hidden="true" />}{t('ai.create')}
          </Button>
          {busy ? <span aria-hidden="true" className="tabular-nums text-sm text-muted-foreground">{elapsed}s</span> : null}
          <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
            {busy ? t('ai.working') : !online ? t('ai.offline') : available === false ? t('ai.unavailable') : ''}
          </p>
        </div>
      </form>
    </section>
  );
}

function Insight({ a, trend, pack }) {
  const misSorted = a.misconceptions.slice().sort((x, y) => (y.open ?? y.learners) - (x.open ?? x.learners) || y.learners - x.learners || y.total - x.total);
  const topics = attentionTopics(pack, a);
  // Only misconceptions someone has shown; long lists are cut to the most widespread.
  const seen = misSorted.filter((m) => m.learners > 0);
  const [misShown, misMore] = useLimit(seen, 6, 'mis-more');
  return (
    <div className="insight">
      <section aria-labelledby="att-h">
        <SectionTitle id="att-h" className="flex items-center gap-2"><MegaphoneIcon className="size-6 text-primary" aria-hidden="true" />{t('teacher.attention')}</SectionTitle>
        {topics.length ? (
          <ol className="grid gap-4 md:grid-cols-3">
            {topics.map((tp, i) => (
              <li key={tp.skill} className="rounded-lg border bg-card p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{i + 1}</p>
                <h4 className="text-lg leading-snug">{tp.name}</h4>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-sm">
                  {tp.reasons.map((r) => <li key={r.key}>{t(`teacher.reason.${r.key}`, { n: r.n, total: r.total, m: r.label })}</li>)}
                </ul>
              </li>
            ))}
          </ol>
        ) : <p className="text-muted-foreground">{t('teacher.attentionNone')}</p>}
      </section>

      {trend ? <ClassTrend trend={trend} /> : null}

      <section aria-labelledby="ts-h">
        <SectionTitle id="ts-h">{t('teacher.skills')}</SectionTitle>
        <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground" aria-hidden="true">
          {STATUSES.map((st) => <li key={st} className="flex items-center gap-1.5"><span className={cn('h-2 w-4 rounded-full', SEG[st])} />{t(`status.${st}`)}</li>)}
        </ul>
        <Table className="skills-table">
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="min-w-48">{t('teacher.skill')}</TableHead>
              {STATUSES.map((s) => <TableHead key={s} scope="col" className="whitespace-normal text-right align-bottom leading-tight">{t(`status.${s}`)}</TableHead>)}
              <TableHead scope="col" className="whitespace-normal text-right align-bottom leading-tight">{t('teacher.recallReady')}</TableHead>
              <TableHead scope="col" className="whitespace-normal text-right align-bottom leading-tight">{t('teacher.prereqGap')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {a.skills.map((s) => (
              <TableRow key={s.id ?? s.name}>
                <TableHead scope="row" className="whitespace-normal py-3 font-semibold text-foreground">
                  {s.name}
                  {a.n ? (
                    <div className="stack mt-2 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
                      {STATUSES.map((st) => (s.counts[st] ? <span key={st} className={cn('seg', SEG[st])} style={{ flex: s.counts[st] }} title={`${t(`status.${st}`)}: ${s.counts[st]}`} /> : null))}
                    </div>
                  ) : null}
                </TableHead>
                {STATUSES.map((st) => <TableCell key={st} className="text-right tabular-nums">{s.counts[st]}</TableCell>)}
                <TableCell className="text-right tabular-nums">{s.recallReady}</TableCell>
                <TableCell className={cn('text-right tabular-nums', s.prerequisiteGap && 'font-semibold text-warning')}>{s.prerequisiteGap}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-14 xl:grid-cols-2">
        <section aria-labelledby="tm-h">
          <SectionTitle id="tm-h">{t('teacher.misconceptions')}</SectionTitle>
          <ul className="divide-y border-y">
            {misShown.map((m) => (
              <li key={m.id ?? m.label} className="grid gap-x-4 gap-y-2 py-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                <span>{m.label}</span>
                <span className="text-sm text-muted-foreground tabular-nums sm:text-right">
                  <span className="font-serif text-lg font-semibold text-foreground">{m.learners}</span> / {a.n} {t('teacher.affected').toLowerCase()} · {m.total}×
                  {m.open != null && m.open !== m.learners ? <span className="block">{t('teacher.stillOpen', { n: m.open })}</span> : null}
                </span>
                <span className="h-1.5 rounded-full bg-muted sm:col-span-2" aria-hidden="true">
                  <span className="block h-full rounded-full bg-warning" style={{ width: `${a.n ? (m.learners / a.n) * 100 : 0}%` }} />
                </span>
              </li>
            ))}
          </ul>
          {misMore}
          {misSorted.length > seen.length ? <p className="mt-2 text-sm text-muted-foreground">{t('teacher.misUnseen', { n: misSorted.length - seen.length })}</p> : null}
        </section>

        <section aria-labelledby="tr-h">
          <SectionTitle id="tr-h">{t('teacher.reteach')}</SectionTitle>
          {a.reteach.length ? (
            <ol className="reteach divide-y border-y">
              {a.reteach.map((r, i) => (
                <li key={i} className="space-y-2 py-5">
                  <h4 className="text-xl">{r.title}</h4>
                  <p className="text-sm text-muted-foreground">{t('teacher.reteachFor', { m: r.misconception, n: r.learners, total: a.n })}</p>
                  {r.prerequisite ? <p className="text-sm font-semibold text-warning">{t('teacher.firstCheck', { skill: r.prerequisite })}</p> : null}
                  <p className="max-w-prose">{r.activity}</p>
                  {r.workedExample ? <p className="example max-w-prose border-l-0 text-muted-foreground"><em>{r.workedExample}</em></p> : null}
                </li>
              ))}
            </ol>
          ) : <p className="text-muted-foreground">{t('teacher.reteachNone')}</p>}
        </section>
      </div>
    </div>
  );
}

function ClassTrend({ trend }) {
  const fmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const label = (w) => fmt.format(new Date(`${w}T00:00:00Z`));
  const data = trend.weeks.filter((w) => !w.withheld).map((w) => ({ week: label(w.week), secure: Math.round(w.secure * 100), durable: Math.round(w.durable * 100), open: Math.round(w.anyOpen * 100) }));
  const config = {
    secure: { label: t('teacher.trend.secure'), color: 'var(--chart-1)' },
    durable: { label: t('teacher.trend.durable'), color: 'var(--chart-2)' },
    open: { label: t('teacher.trend.open'), color: 'var(--warning)' },
  };
  const withheld = trend.weeks.filter((w) => w.withheld).length;
  return (
    <section aria-labelledby="trend-h">
      <SectionTitle id="trend-h" className="flex items-center gap-2"><TrendingUpIcon className="size-6 text-primary" aria-hidden="true" />{t('teacher.trend')}</SectionTitle>
      {data.length >= 2 ? (
        <>
          <p className="-mt-2 mb-4 max-w-prose text-sm">
            {trend.change ? t(`teacher.trend.${trend.change}`, { first: pct(trend.first.secure), latest: pct(trend.latest.secure) }) : null}
          </p>
          <ChartContainer config={config} className="aspect-auto h-64 w-full" role="img"
            aria-label={`${t('teacher.trend.secure')}: ${data.map((d) => `${d.week} ${d.secure}%`).join(', ')}`}>
            <LineChart data={data} margin={{ left: -8, right: 12, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="week" tickLine={false} axisLine={false} tickMargin={8} />
              <YAxis domain={[0, 100]} tickLine={false} axisLine={false} width={44} unit="%" />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Line dataKey="secure" stroke="var(--color-secure)" strokeWidth={2.5} dot isAnimationActive={false} />
              <Line dataKey="durable" stroke="var(--color-durable)" strokeWidth={2} strokeDasharray="6 3" dot isAnimationActive={false} />
              <Line dataKey="open" stroke="var(--color-open)" strokeWidth={2} strokeDasharray="2 3" dot isAnimationActive={false} />
            </LineChart>
          </ChartContainer>
          <ul className="mt-2 flex flex-wrap gap-5 text-xs text-muted-foreground" aria-hidden="true">
            <li className="flex items-center gap-1.5"><span className="h-0.5 w-5 bg-[var(--chart-1)]" />{t('teacher.trend.secure')}</li>
            <li className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-[var(--chart-2)]" />{t('teacher.trend.durable')}</li>
            <li className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-dotted border-warning" />{t('teacher.trend.open')}</li>
          </ul>
          <Collapsible className="mt-3">
            <CollapsibleTrigger className="text-sm font-medium text-primary hover:underline">{t('today.showTable')}</CollapsibleTrigger>
            <CollapsibleContent>
              <Table className="mt-2">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">{t('today.week')}</TableHead>
                    <TableHead scope="col" className="text-right">{t('teacher.trend.learners')}</TableHead>
                    <TableHead scope="col" className="text-right">{t('teacher.trend.secure')}</TableHead>
                    <TableHead scope="col" className="text-right">{t('teacher.trend.durable')}</TableHead>
                    <TableHead scope="col" className="text-right">{t('teacher.trend.open')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {trend.weeks.map((w) => (
                    <TableRow key={w.week}>
                      <TableHead scope="row" className="font-medium text-foreground">{label(w.week)}</TableHead>
                      <TableCell className="text-right tabular-nums">{w.n}</TableCell>
                      {w.withheld
                        ? <TableCell colSpan={3} className="text-right text-muted-foreground">{t('teacher.trend.withheld', { min: MIN_GROUP_SIZE })}</TableCell>
                        : (
                          <>
                            <TableCell className="text-right tabular-nums">{pct(w.secure)}</TableCell>
                            <TableCell className="text-right tabular-nums">{pct(w.durable)}</TableCell>
                            <TableCell className="text-right tabular-nums">{pct(w.anyOpen)}</TableCell>
                          </>
                        )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CollapsibleContent>
          </Collapsible>
        </>
      ) : <p className="text-muted-foreground">{t('teacher.trend.one')}</p>}
      {withheld ? <p className="mt-2 text-xs text-muted-foreground">{t('teacher.trend.withheldNote', { n: withheld, min: MIN_GROUP_SIZE })}</p> : null}
    </section>
  );
}
