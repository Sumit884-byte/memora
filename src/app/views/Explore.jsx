// Interactive learning mode: explore an idea by changing the numbers, then
// take a short challenge. Challenge results go to the engine as activity
// evidence (recordActivityResult), which is lighter than a question.

import { useId, useMemo, useState } from 'react';
import { cn } from 'cn';
import { FlaskConicalIcon, CheckCircle2Icon, RotateCcwIcon, RefreshCwIcon } from 'lucide-react';
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { recordActivityResult } from '@/engine/index.js';
import {
  activitiesFor, makeChallenge, checkChallenge, activityStats, compareFractions, addFractions, energyLevels, populationRun, lcm,
} from '@/features/interactive.js';
import { useApp } from '../store.jsx';
import { t } from '../lib/i18n.js';
import { focusId } from '../lib/text.js';
import { PageHeader, Rich, EmptyState, ConfidenceGroup } from '../components/common.jsx';

const fmt = (n) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(n);

export function Explore() {
  const { pack } = useApp();
  const list = useMemo(() => activitiesFor(pack), [pack]);
  return (
    <div>
      <PageHeader title={t('ia.title')} description={`${pack.subject}: ${pack.topic}`} />
      <p className="-mt-4 mb-8 max-w-prose text-muted-foreground">{t('ia.intro')}</p>
      {list.length ? (
        <div className="space-y-10">
          {list.map((a) => <ActivityCard key={a.id} activity={a} />)}
        </div>
      ) : (
        <EmptyState icon={FlaskConicalIcon} title={t('ia.none')}>{t('ia.noneHelp')}</EmptyState>
      )}
    </div>
  );
}

const WIDGETS = {
  'fraction-strips': FractionStrips,
  'fraction-adder': FractionAdder,
  'energy-pyramid': EnergyPyramid,
  population: Population,
};

function ActivityCard({ activity }) {
  const { state, version } = useApp();
  const Widget = WIDGETS[activity.id];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stats = useMemo(() => activityStats(state, activity.id), [state, version, activity.id]);
  return (
    <Card aria-labelledby={`${activity.id}-h`} className="activity">
      <CardHeader>
        <CardTitle><h3 id={`${activity.id}-h`} className="text-2xl">{t(`ia.${activity.id}.title`)}</h3></CardTitle>
        <CardDescription>{t(`ia.${activity.id}.help`)}</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0"><Widget /></div>
        <div className="min-w-0 border-t pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
          <Challenge activity={activity} />
          {stats.attempts ? <p className="mt-4 text-xs text-muted-foreground">{t('ia.stats', { n: stats.correct, total: stats.attempts })}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}

function Range({ label, value, onChange, min, max, step = 1, suffix = '' }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-sm">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id} className="font-semibold tabular-nums">{fmt(value)}{suffix}</output>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
        className="h-6 w-full cursor-pointer accent-primary" />
    </div>
  );
}

function Strip({ parts, shaded, label, tone = 'primary' }) {
  const w = 100 / parts;
  return (
    <svg viewBox="0 0 100 10" className="h-10 w-full" role="img" aria-label={label} preserveAspectRatio="none">
      {Array.from({ length: parts }, (_, i) => (
        <rect key={i} x={i * w} y="0" width={w} height="10" vectorEffect="non-scaling-stroke"
          className={cn('stroke-foreground/60', i < shaded ? (tone === 'primary' ? 'fill-primary/70' : 'fill-[var(--chart-2)]') : 'fill-muted')} strokeWidth="1" />
      ))}
    </svg>
  );
}

function FractionStrips() {
  const [b, setB] = useState(4);
  const [a, setA] = useState(3);
  const [d, setD] = useState(8);
  const [c, setC] = useState(5);
  const na = Math.min(a, b);
  const nc = Math.min(c, d);
  const cmp = compareFractions(na, b, nc, d);
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Range label={t('ia.parts', { which: 'A' })} value={b} min={1} max={12} onChange={(v) => { setB(v); if (a > v) setA(v); }} />
        <Range label={t('ia.shaded', { which: 'A' })} value={na} min={0} max={b} onChange={setA} />
      </div>
      <Strip parts={b} shaded={na} label={t('ia.stripLabel', { a: na, b })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Range label={t('ia.parts', { which: 'B' })} value={d} min={1} max={12} onChange={(v) => { setD(v); if (c > v) setC(v); }} />
        <Range label={t('ia.shaded', { which: 'B' })} value={nc} min={0} max={d} onChange={setC} />
      </div>
      <Strip parts={d} shaded={nc} tone="second" label={t('ia.stripLabel', { a: nc, b: d })} />
      <Rich as="p" role="status" aria-live="polite" className="font-medium"
        text={t(cmp > 0 ? 'ia.cmp.gt' : cmp < 0 ? 'ia.cmp.lt' : 'ia.cmp.eq', { a: na, b, c: nc, d })} />
    </div>
  );
}

function FractionAdder() {
  const [b, setB] = useState(2);
  const [d, setD] = useState(3);
  const [n, setN] = useState(1);
  const a = 1;
  const c = 1;
  const lines = n % b === 0 && n % d === 0;
  const s = addFractions(a, b, c, d);
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Range label={t('ia.adder.first')} value={b} min={2} max={8} onChange={setB} />
        <Range label={t('ia.adder.second')} value={d} min={2} max={8} onChange={setD} />
      </div>
      <Rich as="p" className="font-serif text-lg" text={`[[frac 1 ${b}]] + [[frac 1 ${d}]]`} />
      <Range label={t('ia.adder.cut')} value={n} min={1} max={24} onChange={setN} />
      <div className="space-y-1">
        <CutStrip parts={b} cut={n} shaded={1} />
        <CutStrip parts={d} cut={n} shaded={1} second />
      </div>
      <Rich as="p" role="status" aria-live="polite" className={cn('font-medium', lines ? 'text-success' : 'text-muted-foreground')}
        text={lines
          ? t('ia.adder.match', { n, x: n / b, y: n / d, sum: n / b + n / d, num: s.num, den: s.den })
          : t('ia.adder.nomatch', { n, lcm: lcm(b, d) })} />
    </div>
  );
}

// A strip cut into `parts`, with an overlay of `cut` thinner lines: the
// pieces line up when `cut` is a multiple of `parts`.
function CutStrip({ parts, cut, shaded, second = false }) {
  return (
    <svg viewBox="0 0 100 10" className="h-10 w-full" aria-hidden="true" preserveAspectRatio="none">
      <rect x="0" y="0" width={(100 / parts) * shaded} height="10" className={second ? 'fill-[var(--chart-2)]' : 'fill-primary/70'} />
      <rect x="0" y="0" width="100" height="10" className="fill-none stroke-foreground/60" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {Array.from({ length: cut - 1 }, (_, i) => (
        <line key={`c${i}`} x1={((i + 1) * 100) / cut} x2={((i + 1) * 100) / cut} y1="0" y2="10" className="stroke-foreground/30" strokeDasharray="1 1" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      ))}
      {Array.from({ length: parts - 1 }, (_, i) => (
        <line key={`p${i}`} x1={((i + 1) * 100) / parts} x2={((i + 1) * 100) / parts} y1="0" y2="10" className="stroke-foreground" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

function EnergyPyramid() {
  const [energy, setEnergy] = useState(10000);
  const [eff, setEff] = useState(10);
  const levels = energyLevels(energy, eff / 100, 4);
  const names = ['producers', 'primary', 'secondary', 'tertiary'].map((k) => t(`ia.level.${k}`));
  const max = Math.log10(levels[0] + 1);
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Range label={t('ia.energy.start')} value={energy} min={1000} max={20000} step={1000} onChange={setEnergy} />
        <Range label={t('ia.energy.eff')} value={eff} min={5} max={25} onChange={setEff} suffix="%" />
      </div>
      <ol className="flex flex-col-reverse items-center gap-1.5" aria-label={t('ia.energy.title')}>
        {levels.map((v, i) => (
          <li key={i} className="w-full text-center">
            <div className="mx-auto rounded-sm bg-status-durable/70 py-1.5 text-sm font-medium text-foreground"
              style={{ width: `${Math.max(18, (Math.log10(v + 1) / max) * 100)}%` }}>
              {names[i]}: {fmt(v)}
            </div>
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">{t('ia.energy.note')}</p>
    </div>
  );
}

function Population() {
  const [foxes, setFoxes] = useState(6);
  const data = useMemo(() => populationRun(foxes), [foxes]);
  const end = data.at(-1);
  const config = { grass: { label: t('ia.pop.grass'), color: 'var(--chart-2)' }, rabbits: { label: t('ia.pop.rabbits'), color: 'var(--chart-1)' } };
  return (
    <div className="space-y-4">
      <Range label={t('ia.pop.foxes')} value={foxes} min={0} max={10} onChange={setFoxes} />
      <ChartContainer config={config} className="aspect-auto h-56 w-full" role="img"
        aria-label={t('ia.pop.summary', { foxes, grass: end.grass, rabbits: end.rabbits, seasons: end.t })}>
        <LineChart data={data} margin={{ left: -8, right: 8, top: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="t" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} width={44} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Line dataKey="grass" stroke="var(--color-grass)" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="rabbits" stroke="var(--color-rabbits)" strokeWidth={2} strokeDasharray="5 3" dot={false} isAnimationActive={false} />
        </LineChart>
      </ChartContainer>
      <ul className="flex gap-5 text-xs text-muted-foreground" aria-hidden="true">
        <li className="flex items-center gap-1.5"><span className="h-0.5 w-5 bg-[var(--chart-2)]" />{t('ia.pop.grass')}</li>
        <li className="flex items-center gap-1.5"><span className="h-0.5 w-5 border-t-2 border-dashed border-[var(--chart-1)]" />{t('ia.pop.rabbits')}</li>
      </ul>
      <p role="status" aria-live="polite" className="text-sm font-medium">{t('ia.pop.summary', { foxes, grass: end.grass, rabbits: end.rabbits, seasons: end.t })}</p>
      <p className="text-xs text-muted-foreground">{t('ia.pop.note')}</p>
    </div>
  );
}

function solution(ch) {
  const p = ch.prompt.params ?? {};
  switch (ch.prompt.key) {
    case 'ia.ch.equiv': return t('ia.sol.equiv', { ...p, k: p.d / p.b, x: ch.answer });
    case 'ia.ch.compare': return t('ia.sol.compare', p);
    case 'ia.ch.common': return t('ia.sol.common', { ...p, x: ch.answer });
    case 'ia.ch.add': {
      const s = addFractions(p.a, p.b, p.c, p.d);
      return t('ia.sol.add', { ...p, l: s.common, x: s.parts[0], y: s.parts[1], sum: s.parts[0] + s.parts[1], ans: ch.answer });
    }
    case 'ia.ch.energy2':
    case 'ia.ch.energy3': return t('ia.sol.energy', { ...p, x: fmt(ch.answer) });
    default: return t(`ia.sol.${ch.prompt.key.split('.').pop()}`);
  }
}

function Challenge({ activity }) {
  const { pack, state, now, commit } = useApp();
  const [ch, setCh] = useState(() => makeChallenge(activity.id, Math.random, activity.skills));
  const [response, setResponse] = useState('');
  const [confidence, setConfidence] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [shownAt, setShownAt] = useState(() => performance.now());
  const base = `${activity.id}-ch`;

  const submit = async (e) => {
    e.preventDefault();
    if (!String(response).trim()) { setError(t('q.needAnswer')); return; }
    if (!confidence) { setError(t('q.needConfidence')); return; }
    setError('');
    const correct = checkChallenge(ch, response);
    recordActivityResult(pack, state, { activityId: activity.id, skill: ch.skill, correct, confidence, ms: performance.now() - shownAt }, now());
    setResult({ correct });
    await commit();
    focusId(`${base}-result`);
  };
  const again = () => {
    setCh(makeChallenge(activity.id, Math.random, activity.skills));
    setResponse(''); setConfidence(null); setResult(null); setShownAt(performance.now());
    focusId(`${base}-prompt`);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4" aria-labelledby={`${base}-h`}>
      <h4 id={`${base}-h`} className="font-semibold">{t('ia.challenge')}</h4>
      <Rich as="p" id={`${base}-prompt`} tabIndex={-1} className="font-serif text-lg leading-snug outline-none" text={t(ch.prompt.key, ch.prompt.params)} />
      {ch.kind === 'choice' ? (
        <fieldset className="space-y-2">
          <legend className="sr-only">{t('q.choices')}</legend>
          {ch.choices.map((c) => (
            <label key={c.id} className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 has-[:checked]:border-primary has-[:checked]:bg-primary/5', result && 'cursor-default')}>
              <input type="radio" name={`${base}-choice`} value={c.id} checked={response === c.id} disabled={!!result} onChange={() => setResponse(c.id)} className="size-4 accent-primary" />
              <Rich text={t(c.key, c.params)} />
            </label>
          ))}
        </fieldset>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor={`${base}-answer`}>{t('q.yourAnswer')}</Label>
          <Input id={`${base}-answer`} inputMode="decimal" autoComplete="off" value={response} disabled={!!result}
            onChange={(e) => setResponse(e.target.value)} className="max-w-40 text-base" aria-describedby={`${base}-err`} />
        </div>
      )}
      <ConfidenceGroup value={confidence} onChange={setConfidence} disabled={!!result} idPrefix={`${base}-conf`} />
      <p id={`${base}-err`} role="alert" className="min-h-5 text-sm font-medium text-destructive">{error}</p>
      {result ? (
        <div id={`${base}-result`} tabIndex={-1} className={cn('space-y-2 rounded-md border p-3 outline-none', result.correct ? 'border-success/50 bg-success/5' : 'border-warning/50 bg-warning/5')}>
          <p className={cn('flex items-center gap-2 font-semibold', result.correct ? 'text-success' : 'text-warning')}>
            {result.correct ? <CheckCircle2Icon className="size-4" aria-hidden="true" /> : <RotateCcwIcon className="size-4" aria-hidden="true" />}
            {t(result.correct ? 'fb.correct' : 'fb.incorrect')}
          </p>
          <Rich as="p" className="text-sm" text={solution(ch)} />
          <p className="text-xs text-muted-foreground">{t('ia.evidence')}</p>
          <Button type="button" variant="outline" size="sm" onClick={again}><RefreshCwIcon />{t('ia.another')}</Button>
        </div>
      ) : <Button type="submit">{t('q.submit')}</Button>}
    </form>
  );
}
