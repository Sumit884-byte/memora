import { useMemo } from 'react';
import { ArrowLeftIcon, PrinterIcon, PlayIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { buildNotes } from '@/engine/boosters.js';
import { questionSets } from '@/engine/practiceSets.js';
import { useApp } from '../store.jsx';
import { t } from '../lib/i18n.js';
import { Rich, StatusBadge } from '../components/common.jsx';
import { skillStatus } from '@/engine/index.js';

/** Revision notes compiled from the pack: one sheet per skill, printable. */
export function Notes() {
  const { pack, state, setFocus, go } = useApp();
  const notes = useMemo(() => buildNotes(pack), [pack]);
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

      <nav aria-label={t('notes.contents')} className="no-print mb-10 flex gap-2 overflow-x-auto pb-2">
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
