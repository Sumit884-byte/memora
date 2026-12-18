import { useMemo, useState } from 'react';
import { ArrowLeftIcon, PrinterIcon, PlayIcon, RepeatIcon, TargetIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { buildNotes } from '@/engine/boosters.js';
import { questionSets } from '@/engine/practiceSets.js';
import { useApp } from '../store.jsx';
import { t } from '../lib/i18n.js';
import { Rich, StatusBadge } from '../components/common.jsx';
import { skillStatus, needsRepeatedPractice } from '@/engine/index.js';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

/** Revision notes compiled from the pack: one sheet per skill, printable. */
export function Notes() {
  const { pack, state, setFocus, go, now, version } = useApp();
  const all = useMemo(() => buildNotes(pack), [pack]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const need = useMemo(() => needsRepeatedPractice(pack, state, now()), [pack, state, version]);
  const [order, setOrder] = useState(need.length ? 'need' : 'pack');
  const rank = (id) => {
    const i = need.findIndex((x) => x.skill === id);
    return i < 0 ? need.length + (state.skills[id]?.p ?? 0) : i;
  };
  const notes = order === 'need' ? [...all].sort((a, b) => rank(a.id) - rank(b.id)) : all;
  const counts = state.misconceptionCounts ?? {};
  const sets = questionSets(pack, state);
  const skillName = (id) => pack.skills.find((s) => s.id === id)?.name ?? id;

  return (
    <article className="notes mx-auto max-w-3xl">
      <div className="no-print mb-6 flex flex-wrap justify-between gap-2">
        <Button type="button" variant="ghost" className="-ml-3" onClick={() => go('practice')}><ArrowLeftIcon />{t('nav.practice')}</Button>
        <Button type="button" variant="outline" onClick={() => window.print()}><PrinterIcon />{t('notes.print')}</Button>
      </div>

      <header className="mb-8 space-y-2 border-b pb-6">
        <p className="text-muted-foreground">{pack.subject}{pack.level ? ` · ${pack.level}` : ''}</p>
        <h2 tabIndex={-1} className="text-4xl leading-[1.05] outline-none md:text-5xl">{t('notes.title', { topic: pack.topic })}</h2>
        <p className="max-w-prose text-muted-foreground">{t('notes.intro')}</p>
      </header>

      {need.length ? (
        <section aria-labelledby="focus-h" className="no-print mb-8 rounded-lg border border-warning/50 bg-warning/5 p-5">
          <h3 id="focus-h" className="flex items-center gap-2 text-xl"><TargetIcon className="size-5 text-warning" aria-hidden="true" />{t('notes.focus')}</h3>
          <ul className="mt-3 space-y-2">
            {need.slice(0, 3).map((n) => (
              <li key={n.skill} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span><a href={`#note-${n.skill}`} className="font-semibold underline-offset-4 hover:underline" onClick={(e) => { e.preventDefault(); const el = document.getElementById(`note-${n.skill}`); el?.scrollIntoView({ block: 'start' }); el?.focus({ preventScroll: true }); }}>{n.name}</a>: <span className="text-muted-foreground">{n.reasons[0]}</span></span>
                <Button type="button" size="sm" variant="outline" onClick={() => { setFocus({ label: n.name, ids: new Set(sets.bySkill[n.skill]) }); go('learn'); }} aria-label={`${t('notes.practise')}: ${n.name}`}><PlayIcon />{t('notes.practise')}</Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        <span id="order-l" className="text-sm font-medium">{t('notes.order')}</span>
        <ToggleGroup type="single" variant="outline" size="sm" value={order} onValueChange={(v) => v && setOrder(v)} aria-labelledby="order-l">
          <ToggleGroupItem value="need" className="px-3">{t('notes.orderNeed')}</ToggleGroupItem>
          <ToggleGroupItem value="pack" className="px-3">{t('notes.orderPack')}</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <nav aria-label={t('notes.contents')} className="no-print sticky top-16 z-20 -mx-4 mb-10 flex gap-2 overflow-x-auto border-b bg-background/90 px-4 py-2 backdrop-blur">
        {notes.map((n) => (
          <a key={n.id} href={`#note-${n.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`note-${n.id}`)?.scrollIntoView({ block: 'start' }); document.getElementById(`note-${n.id}`)?.focus({ preventScroll: true }); }}
            className="shrink-0 rounded-md border px-3 py-2 text-sm hover:border-primary">{n.name}</a>
        ))}
      </nav>

      {notes.map((n, i) => (
        <section key={n.id} id={`note-${n.id}`} tabIndex={-1} aria-labelledby={`note-${n.id}-h`} className="note scroll-mt-24 border-b pb-10 pt-2 outline-none [&+section]:mt-10">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 id={`note-${n.id}-h`} className="text-3xl">{n.name}</h3>
            <StatusBadge status={skillStatus(state.skills[n.id]).status} />
          </div>
          {n.description ? <p className="mt-3 text-lg">{n.description}</p> : null}
          {n.prerequisites.length ? (
            <p className="mt-3 text-muted-foreground">
              <strong className="text-foreground">{t('notes.buildsOn')}</strong> {n.prerequisites.map((p) => p.requires.map(skillName).join(', ')).join('; ')}. {n.prerequisites.map((p) => p.why).join(' ')}
            </p>
          ) : null}

          {n.mistakes.length ? (
            <>
              <h4 className="mb-3 mt-8 text-xl">{t('notes.mistakes')}</h4>
              <ul className="space-y-6">
                {n.mistakes.map((m) => (
                  <li key={m.id} className="space-y-2">
                    <p className="font-semibold text-warning">{m.label}</p>
                    {counts[m.id] ? (
                      <p className="flex items-center gap-1.5 text-sm font-medium"><RepeatIcon className="size-4" aria-hidden="true" />{t('notes.yourMistake', { n: counts[m.id] })}{state.resolvedMisconceptions?.[m.id] ? ` · ${t('notes.fixedTimes', { n: state.resolvedMisconceptions[m.id] })}` : ''}</p>
                    ) : null}
                    <p>{m.description}</p>
                    {m.fix ? (
                      <div className="space-y-1">
                        <p><strong>{t('notes.fix')}</strong> {m.fix}</p>
                        {m.steps.length ? <ol className="list-decimal space-y-1 pl-5">{m.steps.map((st, k) => <Rich as="li" key={k} text={st} />)}</ol> : null}
                      </div>
                    ) : null}
                    {m.example ? <p className="example text-muted-foreground"><strong className="text-foreground">{t('fb.example')}:</strong> <Rich text={m.example} /></p> : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {n.solved ? (
            <>
              <h4 className="mb-3 mt-8 text-xl">{t('notes.solved')}</h4>
              <div className="space-y-2">
                <Rich as="p" text={n.solved.prompt} className="font-serif text-lg" />
                <p><strong className="text-success">{t('fb.correctAnswer')}</strong> <Rich text={n.solved.answer} /></p>
                <Rich as="p" text={n.solved.explanation} className="text-muted-foreground" />
              </div>
            </>
          ) : null}

          <Button type="button" variant="outline" className="no-print mt-6" onClick={() => { setFocus({ label: n.name, ids: new Set(sets.bySkill[n.id]) }); go('learn'); }}>
            <PlayIcon />{t('notes.practise')}
          </Button>
          <span className="sr-only">{i + 1} / {notes.length}</span>
        </section>
      ))}
    </article>
  );
}
