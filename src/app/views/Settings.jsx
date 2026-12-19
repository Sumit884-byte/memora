import { useEffect, useState } from 'react';
import { LanguagesIcon, PaletteIcon, AccessibilityIcon, Volume2Icon, ShieldIcon, Trash2Icon, TargetIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { db } from '@/storage/db.js';
import { useApp } from '../store.jsx';
import { t, LANGUAGES } from '../lib/i18n.js';
import { speech } from '../lib/a11y.js';
import { focusId } from '../lib/text.js';
import { PageHeader, ConfirmDialog } from '../components/common.jsx';
import { StudentQrCard } from '../components/QrTransfer.jsx';

export function Settings() {
  const { settings: s, locale, updateSettings, resetAll } = useApp();
  const [persistent, setPersistent] = useState(null);
  const [goal, setGoal] = useState(String(s.dailyGoal ?? 20));
  useEffect(() => { db.isPersistentStorage().then(setPersistent); }, []);
  useEffect(() => setGoal(String(s.dailyGoal ?? 20)), [s.dailyGoal]);

  return (
    <div className="max-w-3xl">
      <PageHeader title={t('set.title')} />
      <form className="settings space-y-6" onSubmit={(e) => e.preventDefault()}>
        <Section icon={LanguagesIcon} title={t('set.language')}>
          <Row label={<Label htmlFor="locale">{t('set.language')}</Label>}>
            <Select value={locale} onValueChange={(v) => { updateSettings({ locale: v }); focusId('locale'); }}>
              <SelectTrigger id="locale" className="w-48"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(LANGUAGES).map(([k, v]) => <SelectItem key={k} value={k} lang={k}>{v}</SelectItem>)}
              </SelectContent>
            </Select>
          </Row>
        </Section>

        <Section icon={PaletteIcon} title={t('set.theme')}>
          <Row label={<Label htmlFor="theme">{t('set.theme')}</Label>}>
            <Select value={s.theme ?? 'system'} onValueChange={(v) => updateSettings({ theme: v })}>
              <SelectTrigger id="theme" className="w-48"><SelectValue /></SelectTrigger>
              <SelectContent>
                {['system', 'light', 'dark'].map((v) => <SelectItem key={v} value={v}>{t(`set.theme.${v}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </Row>
          <Separator />
          <Row label={<Label htmlFor="dailyGoal" className="flex items-center gap-2"><TargetIcon className="size-4 text-muted-foreground" aria-hidden="true" />{t('set.goal')}</Label>}>
            <Input
              id="dailyGoal"
              type="number"
              min={1}
              max={200}
              step={1}
              inputMode="numeric"
              className="w-24 text-right tabular-nums"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              onBlur={() => {
                const n = Math.max(1, Math.min(200, Math.round(Number(goal) || 20)));
                setGoal(String(n));
                updateSettings({ dailyGoal: n });
              }}
            />
          </Row>
        </Section>

        <Section icon={AccessibilityIcon} title={t('set.access')}>
          <Row label={<Label id="textScale-l">{t('set.textSize')} <output className="ml-1 tabular-nums text-muted-foreground">{Math.round(s.textScale * 100)}%</output></Label>}>
            <Slider thumbProps={{ id: 'textScale', 'aria-labelledby': 'textScale-l' }} className="w-48" min={1} max={2} step={0.125} value={[s.textScale]}
              onValueChange={([v]) => updateSettings({ textScale: v })} />
          </Row>
          <Separator />
          <Row label={<Label htmlFor="highContrast">{t('set.contrast')}</Label>}>
            <Switch id="highContrast" checked={!!s.highContrast} onCheckedChange={(on) => updateSettings({ highContrast: on })} />
          </Row>
          <Separator />
          <Row label={<Label htmlFor="reducedMotion">{t('set.motion')}</Label>}>
            <Select value={s.reducedMotion} onValueChange={(v) => updateSettings({ reducedMotion: v })}>
              <SelectTrigger id="reducedMotion" className="w-48"><SelectValue /></SelectTrigger>
              <SelectContent>
                {['system', 'on', 'off'].map((v) => <SelectItem key={v} value={v}>{t(`set.motion.${v}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </Row>
        </Section>

        <Section icon={Volume2Icon} title={t('q.readAloud')}>
          {speech.available ? (
            <>
              <Row label={<Label htmlFor="autoRead">{t('set.autoRead')}</Label>}>
                <Switch id="autoRead" checked={!!s.autoRead} onCheckedChange={(on) => updateSettings({ autoRead: on })} />
              </Row>
              <Separator />
              <Row label={<Label id="speechRate-l">{t('set.rate')} <output className="ml-1 tabular-nums text-muted-foreground">{s.speechRate.toFixed(1)}×</output></Label>}>
                <Slider thumbProps={{ id: 'speechRate', 'aria-labelledby': 'speechRate-l' }} className="w-48" min={0.6} max={1.6} step={0.1} value={[s.speechRate]}
                  onValueChange={([v]) => updateSettings({ speechRate: Math.round(v * 10) / 10 })} />
              </Row>
            </>
          ) : <p className="note text-sm text-muted-foreground">{t('set.readUnavailable')}</p>}
        </Section>
      </form>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ShieldIcon className="size-4 text-success" aria-hidden="true" /><h3>{t('set.privacy')}</h3></CardTitle>
          <CardDescription>{t('set.privacyText')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {persistent == null ? null : (
            <p className="text-sm text-muted-foreground">{t('set.storage', { kind: t(persistent ? 'set.storage.persistent' : 'set.storage.memory') })}</p>
          )}
          <ConfirmDialog
            trigger={<Button type="button" variant="destructive"><Trash2Icon />{t('set.clearAll')}</Button>}
            title={t('set.clearAll')}
            description={t('set.clearConfirm')}
            actionLabel={t('set.clearAll')}
            onConfirm={async () => { await resetAll(); focusId('main'); }}
          />
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle><h3>Offline QR transfer</h3></CardTitle>
          <CardDescription>Share an anonymous summary QR code with your teacher, or scan an assignment QR code with no internet.</CardDescription>
        </CardHeader>
        <CardContent>
          <StudentQrCard />
        </CardContent>
      </Card>
    </div>
  );
}

function Section({ icon: Icon, title, children }) {
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Icon className="size-4 text-primary" aria-hidden="true" /><h3>{title}</h3></CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">{label}</div>
      {children}
    </div>
  );
}
