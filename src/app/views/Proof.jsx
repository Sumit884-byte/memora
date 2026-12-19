import { useMemo, useState } from 'react';
import { FlaskConicalIcon, PlayIcon, DownloadIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { runBenchmark } from '@/engine/benchmark.js';
import { download } from '../lib/text.js';
import { useApp } from '../store.jsx';
import { Board, BoardTitle, SectionTitle } from '../components/common.jsx';

export function Proof() {
  const { rawPack } = useApp();
  const [learners, setLearners] = useState(40);
  const [days, setDays] = useState(21);
  const [perSession, setPerSession] = useState(10);
  const [seed, setSeed] = useState(2026);
  const [cfg, setCfg] = useState({ learners: 40, days: 21, perSession: 10, seed: 2026 });

  const report = useMemo(() => (rawPack ? runBenchmark(rawPack, cfg) : null), [rawPack, cfg]);

  if (!rawPack || !report) {
    return <p className="text-muted-foreground">Load a content pack to run the engine benchmark.</p>;
  }

  const [adaptive, fixed, random] = report.strategies;
  const lineConfig = {
    adaptive: { label: 'Memora Adaptive', color: 'var(--chart-1)' },
    fixed: { label: 'Fixed 1-3-7-14', color: 'var(--chart-2)' },
    random: { label: 'Random Practice', color: 'var(--muted-foreground)' },
  };
  const barConfig = {
    forgettingCaughtPct: { label: 'Forgetting caught (%)', color: 'var(--chart-1)' },
  };

  return (
    <div className="space-y-8">
      <Board>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-end">
          <div className="space-y-4">
            <p className="text-sm text-chalk/70">Engine proof · {rawPack.topic} · seed {report.config.seed} · {report.computeMs} ms</p>
            <BoardTitle className="text-3xl md:text-4xl">
              Does Memora’s adaptivity actually beat fixed schedules and random practice?
            </BoardTitle>
            <p className="max-w-xl text-sm text-chalk/75">
              Compares Memora’s real <code className="font-mono">next()</code> / <code className="font-mono">submit()</code> loop
              against a fixed 1-3-7-14 day review schedule and random practice across identical synthetic learners,
              evaluated after a {report.retentionGapDays}-day gap.
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-sm text-chalk/70">Durable mastery gained per minute (Adaptive)</p>
            <p className="font-serif text-6xl font-semibold leading-none tabular-nums">
              {adaptive.durableMasteryPerMin.toFixed(3)}
            </p>
            <p className="text-sm text-[#f2d57e] tabular-nums">
              +{report.advantageVsFixedPct}% vs fixed · +{report.advantageVsRandomPct}% vs random
            </p>
          </div>
        </div>
      </Board>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border bg-card p-5">
          <p className="text-xs text-muted-foreground">Forgetting caught by recall checks</p>
          <p className="mt-1 font-serif text-3xl font-semibold tabular-nums">{adaptive.forgettingCaughtPct}%</p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {report.forgettingCatchLeadPts >= 0 ? '+' : ''}{report.forgettingCatchLeadPts} pts vs fixed schedule
          </p>
        </div>
        <div className="rounded-lg border bg-card p-5">
          <p className="text-xs text-muted-foreground">Final durable mastery (after 7-day gap)</p>
          <p className="mt-1 font-serif text-3xl font-semibold tabular-nums">{adaptive.finalDurableMastery}%</p>
          <p className="text-xs text-muted-foreground tabular-nums">
            Fixed {fixed.finalDurableMastery}% · Random {random.finalDurableMastery}%
          </p>
        </div>
        <div className="rounded-lg border bg-card p-5">
          <p className="text-xs text-muted-foreground">Misconceptions resolved / learner</p>
          <p className="mt-1 font-serif text-3xl font-semibold tabular-nums">{adaptive.misconceptionsResolved}</p>
          <p className="text-xs text-muted-foreground tabular-nums">
            Avg {adaptive.avgStudyMinutes} min over {report.config.days} days
          </p>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <SectionTitle>Durable mastery over time</SectionTitle>
          <ChartContainer config={lineConfig} className="aspect-auto h-64 w-full">
            <LineChart data={report.timeline} margin={{ left: -12, right: 12, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="day" tickLine={false} axisLine={false} />
              <YAxis domain={[0, 100]} unit="%" tickLine={false} axisLine={false} width={44} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Legend />
              <Line dataKey="adaptive" name="Memora Adaptive" stroke="var(--color-adaptive)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
              <Line dataKey="fixed" name="Fixed 1-3-7-14" stroke="var(--color-fixed)" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
              <Line dataKey="random" name="Random" stroke="var(--color-random)" strokeWidth={1.75} strokeDasharray="2 3" dot={false} isAnimationActive={false} />
            </LineChart>
          </ChartContainer>
        </section>

        <section>
          <SectionTitle>Forgetting caught by recall checks</SectionTitle>
          <ChartContainer config={barConfig} className="aspect-auto h-64 w-full">
            <BarChart data={report.strategies} margin={{ left: -12, right: 12, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} />
              <YAxis domain={[0, 100]} unit="%" tickLine={false} axisLine={false} width={44} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="forgettingCaughtPct" name="Forgetting caught (%)" fill="var(--color-forgettingCaughtPct)" radius={[6, 6, 0, 0]} maxBarSize={56} isAnimationActive={false} />
            </BarChart>
          </ChartContainer>
        </section>
      </div>

      <section>
        <SectionTitle>Comparison summary</SectionTitle>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Strategy</TableHead>
              <TableHead className="text-right">Mastery / min</TableHead>
              <TableHead className="text-right">Durable mastery</TableHead>
              <TableHead className="text-right">Forgetting caught</TableHead>
              <TableHead className="text-right">Misconceptions fixed</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.strategies.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="font-semibold">{s.label}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{s.durableMasteryPerMin.toFixed(3)}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{s.finalDurableMastery}%</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{s.forgettingCaughtPct}%</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{s.misconceptionsResolved}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setCfg({ learners, days, perSession, seed });
        }}
        className="rounded-lg border bg-card p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 font-semibold">
            <FlaskConicalIcon className="size-4 text-primary" aria-hidden="true" />
            Re-run simulation
          </h3>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => download(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), `memora-proof-${rawPack.id}.json`)}>
              <DownloadIcon className="size-3.5" /> JSON
            </Button>
            <Button type="submit" size="sm">
              <PlayIcon className="size-3.5" /> Run benchmark
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="grid gap-1">
            <Label htmlFor="bm-l">Learners</Label>
            <Input id="bm-l" type="number" min={10} max={200} value={learners} onChange={(e) => setLearners(Number(e.target.value) || 40)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="bm-d">Days</Label>
            <Input id="bm-d" type="number" min={7} max={45} value={days} onChange={(e) => setDays(Number(e.target.value) || 21)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="bm-p">Questions / session</Label>
            <Input id="bm-p" type="number" min={4} max={24} value={perSession} onChange={(e) => setPerSession(Number(e.target.value) || 10)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="bm-s">Seed</Label>
            <Input id="bm-s" type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value) || 2026)} />
          </div>
        </div>
      </form>
    </div>
  );
}
