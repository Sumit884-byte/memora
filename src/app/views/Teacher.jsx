import { useEffect, useMemo, useState } from 'react';
import { cn } from 'cn';
import { ShieldCheckIcon, UsersIcon, UploadIcon, Trash2Icon, DownloadIcon, PackageIcon, PackagePlusIcon, LightbulbIcon, CircleAlertIcon, CircleCheckIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { aggregate, MIN_GROUP_SIZE } from '@/engine/insights.js';
import { syntheticCohort } from '@/engine/simulate.js';
import { STATUSES } from '@/engine/masteryRules.js';
import { db } from '@/storage/db.js';
import { exportPackBlob, importPack, readJsonFile, removeImportedPack, localizePack } from '@/packs/registry.js';
import { useApp } from '../store.jsx';
import { t } from '../lib/i18n.js';
import { download, focusId, pct } from '../lib/text.js';
import { SectionTitle, FileButton, Board, BoardTitle, PackOptions, useLimit, SubjectFilter, matchesSubject } from '../components/common.jsx';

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
            await db.put('summaries', undefined, { kind: s.kind, schemaVersion: s.schemaVersion, packId: s.packId, packVersion: s.packVersion, day: s.day, skills: s.skills, misconceptions: s.misconceptions });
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
  let summaries = null;
  let tooFew = false;
  if (pack) {
    if (source === 'synthetic') {
      if (!cohortCache.has(entry.pack.id)) cohortCache.set(entry.pack.id, syntheticCohort(entry.pack));
      summaries = cohortCache.get(entry.pack.id);
    } else if (forPack.length >= MIN_GROUP_SIZE) summaries = forPack;
    else tooFew = true;
  }
  const a = summaries ? aggregate(pack, summaries) : null;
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

      {a ? <Insight a={a} /> : null}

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
                  <p className="text-sm text-muted-foreground">{lp.subject} · {src === 'built-in' ? t('teacher.builtIn') : t('teacher.importedPack')} · v{p.version}</p>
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
      </section>
    </div>
  );
}

function Insight({ a }) {
  const misSorted = a.misconceptions.slice().sort((x, y) => y.learners - x.learners || y.total - x.total);
  return (
    <div className="insight">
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
            {misSorted.map((m) => (
              <li key={m.id ?? m.label} className="grid gap-x-4 gap-y-2 py-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                <span>{m.label}</span>
                <span className="text-sm text-muted-foreground tabular-nums sm:text-right">
                  <span className="font-serif text-lg font-semibold text-foreground">{m.learners}</span> / {a.n} {t('teacher.affected').toLowerCase()} · {m.total}× 
                </span>
                <span className="h-1.5 rounded-full bg-muted sm:col-span-2" aria-hidden="true">
                  <span className="block h-full rounded-full bg-warning" style={{ width: `${a.n ? (m.learners / a.n) * 100 : 0}%` }} />
                </span>
              </li>
            ))}
          </ul>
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
