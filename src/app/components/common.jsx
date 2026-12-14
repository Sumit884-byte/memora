import { useEffect, useState } from 'react';
import { cn } from 'cn';
import { Volume2Icon, SquareIcon, BookmarkIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { SelectGroup, SelectItem, SelectLabel } from '@/components/ui/select';
import { localizePack } from '@/packs/registry.js';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { richText } from '../lib/text.js';
import { speech } from '../lib/a11y.js';
import { t } from '../lib/i18n.js';

/** Pack text with semantic MathML fractions (input is escaped before injection). */
export function Rich({ text, as: Tag = 'span', className, ...rest }) {
  return <Tag className={className} {...rest} dangerouslySetInnerHTML={{ __html: richText(text) }} />;
}

export function PageHeader({ title, description, children, id }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-2">
        <h2 id={id} tabIndex={-1} className="text-4xl leading-[1.05] outline-none">{title}</h2>
        {description ? <p className="max-w-2xl text-muted-foreground">{description}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}

export function SectionTitle({ id, children, className }) {
  return <h3 id={id} className={cn('mb-4 mt-12 text-2xl', className)}>{children}</h3>;
}

const STATUS_CLASS = {
  'not-started': 'border-status-not-started/60 text-muted-foreground',
  learning: 'border-status-learning/60 bg-status-learning/10 text-status-learning',
  practiced: 'border-status-practiced/60 bg-status-practiced/10 text-status-practiced',
  recalled: 'border-status-recalled/60 bg-status-recalled/10 text-status-recalled',
  durable: 'border-status-durable/60 bg-status-durable/10 text-status-durable',
};

export function StatusBadge({ status, className }) {
  return <Badge variant="outline" className={cn('font-medium', STATUS_CLASS[status], className)}>{t(`status.${status}`)}</Badge>;
}

const MODE_CLASS = {
  practice: 'border-primary/50 text-primary',
  review: 'border-primary/50 text-primary',
  recall: 'border-status-recalled/60 text-status-recalled',
  transfer: 'border-status-durable/60 text-status-durable',
  check: 'border-warning/60 text-warning',
  remedial: 'border-warning/60 text-warning',
  focus: 'border-warning/60 text-warning',
  test: 'border-warning/60 text-warning',
};

export function ModeBadge({ mode }) {
  return <Badge variant="outline" className={cn('font-semibold', MODE_CLASS[mode])}>{t(`mode.${mode}`)}</Badge>;
}

/** The chalkboard panel that opens a page: its finding, its key figure, its one action. */
export function Board({ children, className, ...rest }) {
  return (
    <section className={cn('board relative -mx-4 -mt-8 mb-10 overflow-hidden bg-board px-6 py-10 text-chalk md:-mx-8 md:px-10 md:py-12', className)} {...rest}>
      {children}
    </section>
  );
}

/** A heading set on the board. */
export function BoardTitle({ id, children, className }) {
  return <h2 id={id} tabIndex={-1} className={cn('max-w-2xl text-4xl leading-[1.05] text-chalk outline-none md:text-5xl', className)}>{children}</h2>;
}

/** The board's one action, in yellow chalk; `quiet` for a secondary action beside it. */
export function BoardButton({ className, quiet = false, ...props }) {
  return (
    <Button
      size="lg"
      className={cn(
        'h-12 px-6 text-base font-semibold focus-visible:outline-[#f2d57e]',
        quiet ? 'border border-chalk/30 bg-transparent text-chalk hover:bg-chalk/10' : 'bg-[#f2d57e] text-board hover:bg-[#f6e09c]',
        className,
      )}
      {...props}
    />
  );
}

/** A row of key figures, set large and divided by hairlines (no boxes). */
export function StatRow({ children, className }) {
  return (
    <dl className={cn('grid grid-cols-2 gap-x-6 gap-y-5 border-y py-5 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:[&>div]:px-6 lg:[&>div:first-child]:pl-0', className)}>
      {children}
    </dl>
  );
}

export function StatTile({ label, value, tone = 'default', hint }) {
  const toneClass = { default: 'text-foreground', primary: 'text-foreground', success: 'text-success', warning: 'text-warning' }[tone];
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={cn('mt-1 font-serif text-4xl font-semibold leading-none tabular-nums', toneClass)}>{value}</dd>
      {hint ? <dd className="mt-1.5 text-xs text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

/** Figures render as semantic HTML with their text description visible. */
export function Figure({ figure }) {
  if (!figure) return null;
  let body = null;
  if (figure.type === 'chain') {
    body = (
      <ol className="flex flex-wrap items-center gap-2" aria-label={figure.alt}>
        {figure.items.map((x, i) => (
          <li key={i} className="flex items-center gap-2">
            <Rich text={x} className="rounded-lg border border-primary/50 bg-primary/10 px-3 py-1.5 font-medium" />
            {i < figure.items.length - 1 ? <span aria-hidden="true" className="text-xl text-muted-foreground">→</span> : null}
          </li>
        ))}
      </ol>
    );
  } else if (figure.type === 'table') {
    body = (
      <Table>
        <TableCaption className="sr-only">{figure.alt}</TableCaption>
        <TableHeader>
          <TableRow>{(figure.columns ?? []).map((c, i) => <TableHead key={i} scope="col">{c}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {(figure.rows ?? []).map((r, i) => (
            <TableRow key={i}>
              {r.map((c, j) => (j === 0 ? <TableHead key={j} scope="row" className="font-medium text-foreground">{c}</TableHead> : <TableCell key={j}>{c}</TableCell>))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  } else if (figure.type === 'list') {
    body = <ul className="list-disc space-y-1 pl-5">{figure.items.map((x, i) => <Rich as="li" key={i} text={x} />)}</ul>;
  } else if (figure.type === 'passage') {
    body = (
      <blockquote className="border-l-4 border-primary pl-4 font-serif leading-relaxed">
        {(figure.text ?? '').split(/\n{2,}/).map((p, i) => <Rich as="p" key={i} text={p} className="my-2" />)}
        {figure.source ? <footer className="font-sans text-sm text-muted-foreground">— <cite>{figure.source}</cite></footer> : null}
      </blockquote>
    );
  }
  return (
    <figure className="my-4 rounded-lg border border-dashed bg-muted/30 p-4">
      {body}
      <figcaption className="mt-3 text-sm text-muted-foreground"><span className="font-semibold">{t('figure.description')}</span> {figure.alt}</figcaption>
    </figure>
  );
}

/** Single-answer choices as large, keyboard-friendly radio cards. */
export function ChoiceGroup({ question, value, onChange, disabled, result, idPrefix = 'choice' }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-medium">{t('q.choices')}</legend>
      <RadioGroup value={value ?? ''} onValueChange={onChange} disabled={disabled} className="gap-2">
        {question.choices.map((c) => {
          const id = `${idPrefix}-${c.id}`;
          const isCorrect = result && c.id === question.answer;
          const isWrong = result && c.id === value && c.id !== question.answer;
          return (
            <Label
              key={c.id}
              htmlFor={id}
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-lg border bg-card p-3 text-base font-normal leading-snug transition-colors hover:bg-accent/60',
                'has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/10',
                disabled && 'cursor-default hover:bg-card',
                isCorrect && 'border-success bg-success/10 has-[[data-state=checked]]:border-success has-[[data-state=checked]]:bg-success/10',
                isWrong && 'border-destructive bg-destructive/10 has-[[data-state=checked]]:border-destructive has-[[data-state=checked]]:bg-destructive/10',
              )}
            >
              <RadioGroupItem id={id} value={c.id} className="mt-0.5" />
              <Rich text={c.text} className="flex-1" />
              {isCorrect ? <span className="font-semibold text-success" aria-label={t('fb.correct')}>✓</span> : null}
              {isWrong ? <span className="font-semibold text-destructive" aria-label={t('fb.incorrect')}>✗</span> : null}
            </Label>
          );
        })}
      </RadioGroup>
    </fieldset>
  );
}

/** How sure are you? Low / medium / high, as pill radios. */
export function ConfidenceGroup({ value, onChange, disabled, idPrefix = 'conf' }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{t('conf.legend')}</legend>
      <RadioGroup value={value ?? ''} onValueChange={onChange} disabled={disabled} className="flex flex-wrap gap-2">
        {['low', 'medium', 'high'].map((c) => (
          <Label
            key={c}
            htmlFor={`${idPrefix}-${c}`}
            className="flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 font-normal hover:bg-accent/60 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/10 has-[[data-state=checked]]:font-medium"
          >
            <RadioGroupItem id={`${idPrefix}-${c}`} value={c} />
            {t(`conf.${c}`)}
          </Label>
        ))}
      </RadioGroup>
    </fieldset>
  );
}

export function ReadAloud({ getText, lang, rate }) {
  const [on, setOn] = useState(false);
  useEffect(() => () => speech.stop(), []);
  if (!speech.available) return null;
  return (
    <Button
      type="button"
      variant="outline"
      aria-pressed={on}
      onClick={() => {
        if (on) {
          speech.stop();
          setOn(false);
          return;
        }
        setOn(true);
        speech.speak(getText(), { lang, rate, onEnd: () => setOn(false) });
      }}
    >
      {on ? <SquareIcon /> : <Volume2Icon />}
      {on ? t('q.stop') : t('q.readAloud')}
    </Button>
  );
}

export function BookmarkButton({ on, onToggle }) {
  return (
    <Button type="button" variant="outline" aria-pressed={on} onClick={onToggle} className={cn(on && 'border-warning text-warning')}>
      <BookmarkIcon className={cn(on && 'fill-current')} />
      {t(on ? 'q.bookmarked' : 'q.bookmark')}
    </Button>
  );
}

export function EmptyState({ icon: Icon, title, children }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-8 text-center">
      {Icon ? <Icon className="mb-3 size-8 text-muted-foreground" aria-hidden="true" /> : null}
      <p className="font-medium">{title}</p>
      {children ? <div className="mt-1 text-sm text-muted-foreground">{children}</div> : null}
    </div>
  );
}

/** A confirmation dialog (replaces window.confirm). Pass `trigger` for an uncontrolled one, or open/onOpenChange. */
export function ConfirmDialog({ trigger, open, onOpenChange, title, description, actionLabel, onConfirm, destructive = true }) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {trigger ? <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger> : null}
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('dlg.cancel')}</AlertDialogCancel>
          <AlertDialogAction id="confirm-action" variant={destructive ? 'destructive' : 'default'} onClick={onConfirm}>{actionLabel ?? t('dlg.continue')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** A visually hidden file input behind a button-styled label. */
export function FileButton({ label, accept, multiple, onFiles, id, icon: Icon, variant = 'outline' }) {
  return (
    <span className="relative inline-flex">
      <input
        type="file"
        id={id}
        accept={accept}
        multiple={multiple}
        className="peer sr-only"
        onChange={(e) => {
          const files = [...e.target.files];
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
      <Button asChild variant={variant} className="cursor-pointer peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 peer-focus-visible:outline-2 peer-focus-visible:outline-ring">
        <label htmlFor={id}>{Icon ? <Icon /> : null}{label}</label>
      </Button>
    </span>
  );
}

/** Long lists show their first `limit` items, with a button to show the rest. */
export function useLimit(items, limit, id) {
  const [all, setAll] = useState(false);
  const shown = all || items.length <= limit ? items : items.slice(0, limit);
  const button = items.length > limit ? (
    <Button type="button" variant="ghost" id={id} className="mt-2 -ml-3" aria-expanded={all}
      onClick={() => setAll(!all)}>
      {all ? t('list.showFewer') : t('list.showAll', { n: items.length })}
    </Button>
  ) : null;
  return [shown, button];
}

/** A search box for lists of subjects; it appears only once a list is long. */
export function SubjectFilter({ id, value, onChange, count, threshold = 8 }) {
  if (count <= threshold) return null;
  return (
    <div className="mb-4 max-w-sm">
      <label htmlFor={id} className="sr-only">{t('list.find')}</label>
      <Input id={id} type="search" placeholder={t('list.find')} value={value} onChange={(e) => onChange(e.target.value)} className="h-11 text-base" />
    </div>
  );
}

export const matchesSubject = (p, q) => !q || `${p.subject} ${p.topic} ${p.level ?? ''}`.toLowerCase().includes(q.trim().toLowerCase());

/** Subject options for a Select, grouped by subject and sorted, so long lists stay findable. */
export function PackOptions({ packs, locale }) {
  const groups = new Map();
  for (const { pack: raw } of packs.values()) {
    const lp = localizePack(raw, locale);
    if (!groups.has(lp.subject)) groups.set(lp.subject, []);
    groups.get(lp.subject).push(lp);
  }
  const sorted = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, locale));
  if (packs.size <= 8) {
    return sorted.flatMap(([, list]) => list).map((lp) => <SelectItem key={lp.id} value={lp.id}>{lp.subject}: {lp.topic}</SelectItem>);
  }
  return sorted.map(([subject, list]) => (
    <SelectGroup key={subject}>
      <SelectLabel className="pt-3 font-semibold text-foreground">{subject}</SelectLabel>
      {list.sort((a, b) => a.topic.localeCompare(b.topic, locale)).map((lp) => (
        <SelectItem key={lp.id} value={lp.id} className="pl-4">{lp.topic}</SelectItem>
      ))}
    </SelectGroup>
  ));
}
