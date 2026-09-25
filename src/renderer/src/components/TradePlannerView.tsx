import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, Plus, Save, Search, Trash2 } from 'lucide-react';
import type { Holding, TradePlan, TradePlanSideItem } from '@/shared/types';
import { formatMoney, pnlClass } from '../lib/format';
import { Badge, Button, Card, EmptyState, Input, Field, Label } from './ui';
import { useToast } from './feedback';
import { useConfirm } from './ConfirmDialog';

const newPlan = (name: string): TradePlan => {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), name, give: [], receive: [], cashGiveMinor: 0, cashReceiveMinor: 0, feeMinor: 0, targetRoiPercent: 5, notes: '', createdAt: now, updatedAt: now };
};

export function TradePlannerView({ plans, holdings, currency, language, onSave, onDelete }: {
  plans: TradePlan[]; holdings: Holding[]; currency: string; language: string;
  onSave: (plan: TradePlan) => Promise<void>; onDelete: (id: string) => Promise<void>;
}) {
  const { t } = useTranslation(); const toast = useToast(); const confirm = useConfirm();
  const [planId, setPlanId] = useState<string | null>(plans[0]?.id ?? null);
  const [draft, setDraft] = useState<TradePlan | null>(null);
  // Re-derive from the `plans` prop instead of seeding once. The old state kept editing the
  // plan object it was seeded with, so deleting the open plan left the view editing a ghost.
  const selected = useMemo(() => plans.find((item) => item.id === planId), [plans, planId]);
  const current = draft ?? selected ?? newPlan(t('untitledTrade'));
  const select = (next: TradePlan | null) => { setPlanId(next?.id ?? null); setDraft(next ? { ...next, updatedAt: new Date().toISOString() } : null); };
  const update = (next: Partial<TradePlan>) => setDraft({ ...current, ...next, updatedAt: new Date().toISOString() });

  const giveValue = sum(current.give) + current.cashGiveMinor + current.feeMinor;
  const receiveValue = sum(current.receive) + current.cashReceiveMinor;
  const delta = receiveValue - giveValue;
  const roi = giveValue ? (delta / giveValue) * 100 : 0;

  const save = async () => {
    try { await onSave(current); setDraft(null); setPlanId(current.id); toast.push('success', t('savePlan'), current.name); }
    catch (error) { toast.push('error', t('savePlan'), error instanceof Error ? error.message : String(error)); }
  };

  const remove = async (item: TradePlan) => {
    if (!await confirm({ title: t('deletePlanConfirm'), description: item.name, confirmLabel: t('delete'), destructive: true })) return;
    try { await onDelete(item.id); if (planId === item.id) select(null); toast.push('info', t('delete'), item.name); }
    catch (error) { toast.push('error', t('delete'), error instanceof Error ? error.message : String(error)); }
  };

  return <div className="space-y-5">
    <div className="flex items-center justify-between">
      <div><h2 className="text-2xl font-semibold text-white">{t('plannerTitle')}</h2><p className="mt-1 text-sm text-slate-500">{t('plannerSubtitle')}</p></div>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => select(null)}><Plus className="size-4" />{t('newPlan')}</Button>
        <Button onClick={() => void save()}><Save className="size-4" />{t('savePlan')}</Button>
      </div>
    </div>

    <Card className="flex items-end gap-4 p-4">
      <div className="flex-1"><Field label={t('planName')}><Input className="w-full" value={current.name} onChange={(event) => update({ name: event.target.value })} /></Field></div>
      <div className="w-44"><Field label={t('targetRoi')}><Input className="w-full" type="number" value={current.targetRoiPercent} onChange={(event) => update({ targetRoiPercent: Number(event.target.value) })} /></Field></div>
      <div><Badge tone={roi >= current.targetRoiPercent ? 'green' : roi >= 0 ? 'amber' : 'red'}>{t('projectedRoi', { value: roi.toFixed(2) })}</Badge></div>
    </Card>

    <div className="grid grid-cols-[1fr_92px_1fr] items-stretch gap-4">
      <TradeSide title={t('youGive')} items={current.give} holdings={holdings} currency={currency} language={language}
        onAdd={(item) => update({ give: [...current.give, item] })}
        onChange={(index, next) => update({ give: current.give.map((item, i) => (i === index ? next : item)) })}
        onRemove={(index) => update({ give: current.give.filter((_, i) => i !== index) })} />
      <div className="grid place-items-center"><div className="grid size-12 place-items-center rounded-2xl border border-violet-400/20 bg-violet-400/10 text-violet-300"><ArrowLeftRight className="size-5" /></div></div>
      <TradeSide title={t('youReceive')} items={current.receive} holdings={holdings} currency={currency} language={language}
        onAdd={(item) => update({ receive: [...current.receive, item] })}
        onChange={(index, next) => update({ receive: current.receive.map((item, i) => (i === index ? next : item)) })}
        onRemove={(index) => update({ receive: current.receive.filter((_, i) => i !== index) })} />
    </div>

    <div className="grid grid-cols-[1fr_1fr_1fr_1.2fr] gap-4">
      <MoneyField label={t('cashGive')} value={current.cashGiveMinor} currency={currency} onChange={(value) => update({ cashGiveMinor: value })} />
      <MoneyField label={t('cashReceive')} value={current.cashReceiveMinor} currency={currency} onChange={(value) => update({ cashReceiveMinor: value })} />
      <MoneyField label={t('fees')} value={current.feeMinor} currency={currency} onChange={(value) => update({ feeMinor: value })} />
      <Card className="p-4"><p className="text-xs text-slate-500">{t('fairValueDiff')}</p><p className={`mt-2 text-xl font-semibold ${pnlClass(delta)}`}>{formatMoney(delta, currency, language)}</p><p className="mt-1 text-[11px] text-slate-600">{t('fairValueDiffHint')}</p></Card>
    </div>

    <Card className="p-4"><Label>{t('notes')}</Label><textarea value={current.notes} onChange={(event) => update({ notes: event.target.value })}
      rows={2} className="mt-2 w-full resize-y rounded-xl border border-white/10 bg-black/20 p-3 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-violet-400/60" /></Card>

    {plans.length
      ? <Card className="overflow-hidden">
        <div className="border-b border-white/[.06] px-5 py-4 text-sm font-semibold text-white">{t('savedPlans')}</div>
        {/* A div, not a button: this row used to nest a <Button> inside a <button>, which the
            browser auto-closes, breaking the layout and the click guard. */}
        {plans.map((item) => <div key={item.id} role="button" tabIndex={0} onClick={() => select(item)}
          onKeyDown={(event) => { if (event.key === 'Enter') select(item); }}
          className="flex w-full cursor-pointer items-center gap-3 border-b border-white/[.045] px-5 py-3 text-left last:border-0 hover:bg-white/[.025]">
          <ArrowLeftRight className="size-4 text-slate-600" />
          <span className="flex-1 text-sm text-slate-300">{item.name}</span>
          <Badge>{item.give.length} → {item.receive.length}</Badge>
          <Button variant="ghost" className="size-8 px-0" aria-label={`${t('delete')}: ${item.name}`} onClick={(event) => { event.stopPropagation(); void remove(item); }}><Trash2 className="size-4" /></Button>
        </div>)}
      </Card>
      : null}
  </div>;
}

function TradeSide({ title, items, holdings, currency, language, onAdd, onChange, onRemove }: {
  title: string; items: TradePlanSideItem[]; holdings: Holding[]; currency: string; language: string;
  onAdd: (item: TradePlanSideItem) => void; onChange: (index: number, item: TradePlanSideItem) => void; onRemove: (index: number) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState(''); const [selection, setSelection] = useState('');
  // Search instead of `holdings.slice(0, 40)`, which made every holding past the fortieth
  // unreachable in the planner with no indication that the list was capped.
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return holdings.slice(0, 25);
    return holdings.filter((item) => `${item.displayName} ${item.collection ?? ''} ${item.accountName}`.toLowerCase().includes(needle)).slice(0, 50);
  }, [holdings, query]);

  const add = () => {
    const holding = holdings.find((item) => item.id === selection);
    if (!holding) return;
    // `currentValueMinor` is the price of ONE unit. The old code stored it as the whole line
    // value while also defaulting quantity to 1, so a x5 stack was planned at a fifth of its
    // real worth and there was no control to correct it.
    onAdd({ holdingId: holding.id, name: holding.displayName, valueMinor: holding.currentValueMinor, quantity: Math.max(1, holding.quantity) });
    setSelection('');
  };

  return <Card className="overflow-hidden">
    <div className="border-b border-white/[.06] p-4">
      <div className="flex items-center justify-between">
        <div><h3 className="font-semibold text-white">{title}</h3><p className="mt-1 text-xs text-slate-600">{formatMoney(sum(items), currency, language)}</p></div>
      </div>
      <div className="mt-3 flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-600" />
          <Input className="h-9 w-full pl-9 text-xs" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('searchHolding')} />
        </div>
        <select value={selection} onChange={(event) => setSelection(event.target.value)} className="h-9 max-w-52 rounded-xl border border-white/10 bg-[#0d1017] px-3 text-xs text-slate-300">
          <option value="">{t('searchHolding')}</option>
          {matches.map((item) => <option key={item.id} value={item.id}>{item.displayName} · ×{item.quantity}</option>)}
        </select>
        <Button variant="secondary" className="h-9 px-3" disabled={!selection} onClick={add} aria-label={t('addToSide', { name: title })}><Plus className="size-4" /></Button>
      </div>
      {query && !matches.length ? <p className="mt-2 text-[11px] text-slate-600">{t('noSearchResult')}</p> : null}
    </div>
    {items.length
      ? <div>{items.map((item, index) => <div key={`${item.holdingId}-${index}`} className="flex items-center gap-3 border-b border-white/[.045] px-5 py-3 last:border-0">
        <span className="min-w-0 flex-1 truncate text-sm text-slate-300">{item.name}</span>
        <Input type="number" min={1} value={item.quantity} onChange={(event) => onChange(index, { ...item, quantity: Math.max(1, Math.round(Number(event.target.value) || 1)) })}
          className="h-8 w-16 px-2 text-center text-xs" aria-label={`${t('fieldQuantity')}: ${item.name}`} />
        <span className="w-24 text-right text-sm font-semibold text-white">{formatMoney(item.valueMinor * item.quantity, currency, language)}</span>
        <Button variant="ghost" className="size-8 px-0" aria-label={`${t('remove')}: ${item.name}`} onClick={() => onRemove(index)}><Trash2 className="size-3.5" /></Button>
      </div>)}</div>
      : <EmptyState icon={<ArrowLeftRight />} title={t('emptySide')} text={t('emptySideText')} />}
  </Card>;
}

function MoneyField({ label, value, currency, onChange }: { label: string; value: number; currency: string; onChange: (value: number) => void }) {
  return <Card className="p-4"><Field label={`${label} (${currency})`}>
    <Input className="w-full" inputMode="decimal" value={(value / 100).toString()}
      onChange={(event) => { const parsed = Number(event.target.value.replace(',', '.')); onChange(Number.isFinite(parsed) ? Math.round(parsed * 100) : 0); }} />
  </Field></Card>;
}
const sum = (items: TradePlanSideItem[]) => items.reduce((total, item) => total + item.valueMinor * item.quantity, 0);
