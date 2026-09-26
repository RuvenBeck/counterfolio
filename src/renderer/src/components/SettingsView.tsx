import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Database, Download, FileJson, Image as ImageIcon, KeyRound, Languages, RotateCcw, Save, ShieldCheck, Timer, Trash2, Upload } from 'lucide-react';
import type { AppSettings, ExportResult } from '@/shared/types';
import { Badge, Button, Card, Field, Input, Label, Select } from './ui';
import { useToast } from './feedback';
import { useConfirm } from './ConfirmDialog';

const PROVIDERS = [
  { id: 'steam', label: 'Steam Community Market' },
  { id: 'csfloat', label: 'CSFloat' },
  { id: 'priceempire', label: 'PriceEmpire' }
];

export function SettingsView({ settings, onSave, onRefresh }: { settings: AppSettings; onSave: (settings: AppSettings) => Promise<void>; onRefresh: () => Promise<void> }) {
  const { t } = useTranslation(); const toast = useToast(); const confirm = useConfirm();
  const [draft, setDraft] = useState(settings);
  const [csfloat, setCsfloat] = useState(''); const [priceEmpire, setPriceEmpire] = useState('');
  const [stored, setStored] = useState<{ csfloat: boolean; priceempire: boolean }>({ csfloat: false, priceempire: false });
  const [dirty, setDirty] = useState(false);
  const [fetching, setFetching] = useState(false);

  const refreshSecretState = useCallback(async () => {
    const [hasCsfloat, hasPriceEmpire] = await Promise.all([window.counterfolio.hasSecret('csfloat'), window.counterfolio.hasSecret('priceempire')]);
    setStored({ csfloat: hasCsfloat, priceempire: hasPriceEmpire });
  }, []);

  // Only re-seed the draft from the server while the form is untouched. This used to run on
  // every `settings` prop identity change, and `refresh()` fires after every save, sync, add
  // and remove in any view — silently discarding in-progress edits.
  useEffect(() => { if (!dirty) setDraft(settings); }, [settings, dirty]);
  useEffect(() => { void refreshSecretState(); }, [refreshSecretState]);

  const patch = (next: Partial<AppSettings>) => { setDraft((current) => ({ ...current, ...next })); setDirty(true); };

  const saveSettings = async () => {
    try { await onSave(draft); setDirty(false); toast.push('success', t('saved')); }
    catch (error) { toast.push('error', t('settingsTitle'), error instanceof Error ? error.message : String(error)); }
  };

  const storeKeys = async () => {
    try {
      if (csfloat) await window.counterfolio.setSecret('csfloat', csfloat);
      if (priceEmpire) await window.counterfolio.setSecret('priceempire', priceEmpire);
      setCsfloat(''); setPriceEmpire(''); await refreshSecretState();
      toast.push('success', t('storeSecurely'));
    } catch (error) { toast.push('error', t('storeSecurely'), error instanceof Error ? error.message : String(error)); }
  };

  const clearKey = async (key: 'csfloat' | 'priceempire') => {
    if (!await confirm({ title: t('clearKey'), description: t('providerKeysHint'), confirmLabel: t('clearKey'), destructive: true })) return;
    await window.counterfolio.clearSecret(key); await refreshSecretState(); toast.push('info', t('clearKey'));
  };

  const reportFile = (label: string) => (result: ExportResult) => {
    if (result.error) { toast.push('error', label, result.error); return; }
    if (result.canceled) return;
    toast.push('success', t('exported', { path: result.path ?? '' }));
  };

  const runImport = async () => {
    const result = await window.counterfolio.importFile();
    if (result.canceled) return;
    const details: string[] = [];
    if (result.issues) details.push(t('importSkipped', { count: result.issues }));
    for (const problem of result.problems.slice(0, 3)) details.push(problem);
    toast.push(result.issues ? 'error' : 'success', t('imported', { count: result.imported }), details.join(' · '));
    await onRefresh();
  };

  const fetchIcons = async () => {
    setFetching(true);
    try {
      const result = await window.counterfolio.fetchIcons();
      if (result.warnings.length) toast.push('error', t('fetchImages'), result.warnings.slice(0, 2).join(' · '));
      else toast.push('success', t('imagesResolved', { count: result.resolved }),
        result.remaining ? t('imagesMissing', { count: result.remaining }) : undefined);
      await onRefresh();
    } catch (error) { toast.push('error', t('fetchImages'), error instanceof Error ? error.message : String(error)); }
    finally { setFetching(false); }
  };

  const guard = (label: string, action: () => Promise<unknown>) => async () => {
    try { await action(); } catch (error) { toast.push('error', label, error instanceof Error ? error.message : String(error)); }
  };

  return <div className="space-y-5">
    <div><h2 className="text-2xl font-semibold text-white">{t('settingsTitle')}</h2><p className="mt-1 text-sm text-slate-500">{t('settingsSubtitle')}</p></div>

    <div className="grid grid-cols-2 gap-4">
      <Card className="p-5">
        <SectionTitle icon={<Languages className="size-5 text-violet-300" />} title={t('experience')} hint={t('experienceHint')} />
        <div className="mt-5 grid grid-cols-2 gap-4">
          <Field label={t('language')}><Select value={draft.language} onChange={(event) => patch({ language: event.target.value as 'de' | 'en' })}><option value="de">Deutsch</option><option value="en">English</option></Select></Field>
          <Field label={t('currency')}><Select value={draft.currency} onChange={(event) => patch({ currency: event.target.value })}>{['EUR', 'USD', 'GBP', 'CHF'].map((option) => <option key={option}>{option}</option>)}</Select></Field>

          <label className="flex items-center justify-between rounded-xl border border-white/[.07] bg-black/10 px-3 text-xs text-slate-400">{t('startWithWindows')}
            <input type="checkbox" checked={draft.startWithWindows} onChange={(event) => patch({ startWithWindows: event.target.checked })} className="accent-violet-500" />
          </label>
        </div>
        <Button className="mt-5" onClick={() => void saveSettings()} disabled={!dirty}><Save className="size-4" />{t('saveSettings')}</Button>
      </Card>

      <Card className="p-5">
        <SectionTitle icon={<KeyRound className="size-5 text-violet-300" />} title={t('providerKeys')} hint={t('providerKeysHint')} />
        <div className="mt-5 space-y-3">
          <KeyField label={t('csfloatKey')} value={csfloat} placeholder={t('encryptedLocally')} stored={stored.csfloat} onChange={setCsfloat} onClear={() => void clearKey('csfloat')} />
          <KeyField label={t('priceEmpireKey')} value={priceEmpire} placeholder={t('encryptedLocally')} stored={stored.priceempire} onChange={setPriceEmpire} onClear={() => void clearKey('priceempire')} />
        </div>
        <Button className="mt-5" variant="secondary" disabled={!csfloat && !priceEmpire} onClick={() => void storeKeys()}><ShieldCheck className="size-4" />{t('storeSecurely')}</Button>
      </Card>
    </div>

    <Card className="p-5">
      <SectionTitle icon={<Timer className="size-5 text-violet-300" />} title={t('syncSection')} hint={t('syncSectionHint')} />
      <div className="mt-5 grid grid-cols-3 gap-4">
        <NumberField label={t('publicSync')} value={draft.publicSyncMinutes} suffix={t('minutes')} min={5} max={1440} onChange={(value) => patch({ publicSyncMinutes: value })} />
        <NumberField label={t('privateSync')} value={draft.privateSyncMinutes} suffix={t('minutes')} min={15} max={10080} onChange={(value) => patch({ privateSyncMinutes: value })} />
        <NumberField label={t('priceSync')} value={draft.priceSyncMinutes} suffix={t('minutes')} min={15} max={1440} onChange={(value) => patch({ priceSyncMinutes: value })} />
        <NumberField label={t('storageSync')} value={draft.storageSyncHours} suffix={t('hours')} min={1} max={720} onChange={(value) => patch({ storageSyncHours: value })} />
        <NumberField label={t('batchSize')} value={draft.pricingBatchSize} suffix={t('items')} min={5} max={200} onChange={(value) => patch({ pricingBatchSize: value })} />
        <Field label={t('providerPriority')} hint={t('providerOrderHint')}>
          <Select value={draft.providerPriority[0] ?? 'steam'} onChange={(event) => {
            const next = [event.target.value, ...draft.providerPriority.filter((id) => id !== event.target.value)];
            patch({ providerPriority: next });
          }}>
            {PROVIDERS.map((provider) => <option key={provider.id} value={provider.id}>{provider.label}</option>)}
          </Select>
        </Field>
      </div>
      <Button className="mt-5" onClick={() => void saveSettings()} disabled={!dirty}><Save className="size-4" />{t('saveSettings')}</Button>
    </Card>

    <Card className="p-5">
      <SectionTitle icon={<Database className="size-5 text-violet-300" />} title={t('dataSection')} hint={t('dataHint')} />
      <div className="mt-5 flex flex-wrap gap-2">
        <Button onClick={guard(t('exportXlsx'), async () => reportFile(t('exportXlsx'))(await window.counterfolio.exportXlsx()))}><Download className="size-4" />{t('exportXlsx')}</Button>
        <Button variant="secondary" onClick={guard(t('exportJson'), async () => reportFile(t('exportJson'))(await window.counterfolio.exportJson()))}><FileJson className="size-4" />{t('exportJson')}</Button>
        <Button variant="secondary" onClick={guard(t('importFile'), runImport)}><Upload className="size-4" />{t('importFile')}</Button>
        <Button variant="secondary" onClick={guard(t('createBackup'), async () => reportFile(t('createBackup'))(await window.counterfolio.backup()))}><Database className="size-4" />{t('createBackup')}</Button>
        <Button variant="danger" onClick={guard(t('restoreBackup'), async () => {
          const result = await window.counterfolio.restore();
          if (result.error) { toast.push('error', t('restoreInvalid'), result.error); return; }
          if (!result.canceled) toast.push('info', t('restoreStaged'), result.path);
        })}><RotateCcw className="size-4" />{t('restoreBackup')}</Button>
      </div>
    </Card>

    <Card className="p-5">
      <div className="flex items-center justify-between gap-4">
        <SectionTitle icon={<ImageIcon className="size-5 text-violet-300" />} title={t('itemImages')} hint={t('itemImagesHint')} />
        <Button variant="secondary" loading={fetching} onClick={() => void fetchIcons()}>
          <ImageIcon className="size-4" />{t('fetchImages')}
        </Button>
      </div>
    </Card>

    <Card className="p-5">
      <div className="flex items-center justify-between">
        <SectionTitle icon={<Database className="size-5 text-violet-300" />} title={t('demoSection')} hint={t('demoHint')} />
        <Button variant="ghost" onClick={guard(t('loadDemo'), async () => { await window.counterfolio.seedDemo(); await onRefresh(); })}>{t('loadDemo')}</Button>
      </div>
    </Card>
  </div>;
}

function SectionTitle({ icon, title, hint }: { icon: React.ReactNode; title: string; hint: string }) {
  return <div className="flex items-center gap-3">{icon}<div><h3 className="font-semibold text-white">{title}</h3><p className="mt-1 text-xs text-slate-500">{hint}</p></div></div>;
}
function NumberField({ label, value, suffix, min, max, onChange }: { label: string; value: number; suffix: string; min: number; max: number; onChange: (value: number) => void }) {
  return <Field label={`${label} (${suffix})`}>
    <Input type="number" min={min} max={max} value={value} onChange={(event) => { const next = Number(event.target.value); if (Number.isFinite(next) && next >= min && next <= max) onChange(next); }} />
  </Field>;
}
function KeyField({ label, value, placeholder, stored, onChange, onClear }: { label: string; value: string; placeholder: string; stored: boolean; onChange: (value: string) => void; onClear: () => void }) {
  const { t } = useTranslation();
  return <Label>
    <span className="flex items-center justify-between">
      {label}
      <Badge tone={stored ? 'green' : 'neutral'}>{stored ? t('keyStored') : t('keyMissing')}</Badge>
    </span>
    <span className="mt-2 flex gap-2">
      <Input type="password" className="flex-1" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      {stored ? <Button variant="ghost" aria-label={t('clearKey')} onClick={onClear}><Trash2 className="size-4" /></Button> : null}
    </span>
  </Label>;
}
