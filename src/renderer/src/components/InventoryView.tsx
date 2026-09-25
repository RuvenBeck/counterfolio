import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Boxes, Filter, Plus, Search } from 'lucide-react';
import type { Holding, ManualLedgerInput, SteamAccount } from '@/shared/types';
import { formatDate, formatMoney, pnlClass } from '../lib/format';
import { Badge, Button, Card, EmptyState, Input, Label, Select } from './ui';
import { useToast } from './feedback';

export function InventoryView({ holdings, accounts, currency, language, onAddManual }: {
  holdings: Holding[]; accounts: SteamAccount[]; currency: string; language: string;
  onAddManual: (input: ManualLedgerInput) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState(''); const deferredSearch = useDeferredValue(search.toLowerCase());
  const [category, setCategory] = useState('all'); const [showAdd, setShowAdd] = useState(false);
  const filtered = holdings.filter((item) => (category === 'all' || item.category === category) && `${item.displayName} ${item.collection ?? ''} ${item.accountName}`.toLowerCase().includes(deferredSearch));
  const categories = [...new Set(holdings.map((item) => item.category))];
  const headings = [t('colItem'), t('colLocation'), t('colAcquired'), t('colCost'), t('colValue'), t('colPnl'), t('colStatus')];

  return <div className="space-y-5">
    <div className="flex items-center justify-between">
      <div><h2 className="text-2xl font-semibold tracking-tight text-white">{t('inventoryTitle')}</h2>
        <p className="mt-1 text-sm text-slate-500">{t('inventorySubtitle', { count: holdings.length, accounts: accounts.length })}</p></div>
      <Button onClick={() => setShowAdd((value) => !value)} disabled={!accounts.length}><Plus className="size-4" />{t('manualAcquisition')}</Button>
    </div>

    {showAdd ? <ManualForm accounts={accounts} currency={currency} onCancel={() => setShowAdd(false)}
      onSubmit={async (input) => { await onAddManual(input); setShowAdd(false); }} /> : null}

    <Card className="overflow-hidden">
      <div className="flex items-center gap-3 border-b border-white/[.06] p-4">
        <div className="relative flex-1"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-600" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('search')} className="w-full pl-10" />
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3">
          <Filter className="size-4 text-slate-600" />
          <select value={category} onChange={(event) => setCategory(event.target.value)} className="h-10 bg-transparent text-sm text-slate-300 outline-none">
            <option value="all">{t('allTypes')}</option>{categories.map((item) => <option key={item}>{item}</option>)}
          </select>
        </div>
      </div>

      {filtered.length
        ? <div className="max-h-[calc(100vh-270px)] overflow-auto content-auto">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-[#11141d]"><tr className="text-[10px] uppercase tracking-[.12em] text-slate-600">
              {headings.map((heading) => <th key={heading} className="border-b border-white/[.06] px-4 py-3 font-semibold">{heading}</th>)}</tr></thead>
            <tbody>{filtered.map((item) => <HoldingRow key={item.id} item={item} currency={currency} language={language} />)}</tbody>
          </table></div>
        : <EmptyState icon={<Boxes />} title={t('noMatch')} text={t('noMatchText')} />}
    </Card>
  </div>;
}

function HoldingRow({ item, currency, language }: { item: Holding; currency: string; language: string }) {
  const { t } = useTranslation();
  const value = item.currentValueMinor * item.quantity;
  const pnl = value - item.costBasisMinor;
  return <tr className="border-b border-white/[.045] transition hover:bg-white/[.025]">
    <td className="px-4 py-3"><div className="flex items-center gap-3">
      <div className="grid size-11 place-items-center overflow-hidden rounded-xl bg-white/[.04]">
        {item.iconUrl ? <img src={item.iconUrl} className="size-10 object-contain" alt="" /> : <Boxes className="size-4 text-slate-600" />}
      </div>
      <div className="max-w-[360px]">
        <p className="truncate text-sm font-medium text-slate-200">{item.displayName}</p>
        <p className="mt-1 text-[11px] text-slate-600">{item.category}{item.floatValue != null ? ` · ${item.floatValue.toFixed(5)}` : ''}{item.quantity > 1 ? ` · ×${item.quantity}` : ''}</p>
      </div>
    </div></td>
    <td className="px-4 py-3"><p className="text-sm text-slate-300">{item.accountName}</p><p className="mt-1 text-[11px] text-slate-600">{item.location}</p></td>
    <td className="px-4 py-3"><p className="text-xs text-slate-400">{formatDate(item.acquiredAt, language)}</p><p className="mt-1 text-[11px] text-slate-600">{item.acquisitionSource.replaceAll('_', ' ')}</p></td>
    <td className="px-4 py-3 text-sm tabular-nums text-slate-400">{formatMoney(item.costBasisMinor, currency, language)}</td>
    <td className="px-4 py-3"><p className="text-sm font-semibold tabular-nums text-white">{formatMoney(value, currency, language)}</p>
      <p className="mt-1 text-[10px] text-slate-600">{item.priceProvider ?? t('noProvider')}</p></td>
    <td className={`px-4 py-3 text-sm font-semibold tabular-nums ${pnlClass(pnl)}`}>{formatMoney(pnl, currency, language)}</td>
    <td className="px-4 py-3"><div className="flex flex-wrap items-center gap-1.5">
      {/* Steam reports tradability on every sync and it was stored but never shown. For a skin
          tracker "can I sell this?" is one of the most important facts about a position. */}
      {item.tradable === false ? <Badge tone="red">not tradable</Badge>
        : item.tradable === true ? <Badge tone="green">tradable</Badge> : null}
      <Badge tone={item.status === 'active' ? (item.priceQuality === 'estimated-current-fallback' ? 'amber' : 'green') : 'amber'}>{item.priceQuality ?? item.status}</Badge>
    </div></td>
  </tr>;
}

function ManualForm({ accounts, currency, onCancel, onSubmit }: {
  accounts: SteamAccount[]; currency: string; onCancel: () => void; onSubmit: (input: ManualLedgerInput) => Promise<void>;
}) {
  const { t } = useTranslation(); const toast = useToast();
  const [form, setForm] = useState({ accountId: accounts[0]?.id ?? '', marketHashName: '', amount: '', quantity: '1', occurredAt: new Date().toISOString().slice(0, 16) });
  const [loading, setLoading] = useState(false); const [error, setError] = useState('');
  const amount = Number(form.amount.replace(',', '.'));
  const quantity = Number(form.quantity);
  // `Number('')` is 0, so the old form happily submitted a zero-quantity, zero-cost ledger
  // event: the Add button only checked that an account and a name were present.
  const invalid = !form.accountId || !form.marketHashName.trim() || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(quantity) || quantity < 1;

  const submit = async () => {
    setLoading(true); setError('');
    try {
      if (!form.accountId) throw new Error(t('pickAccount'));
      if (!Number.isFinite(amount) || amount <= 0) throw new Error(t('amountRequired'));
      if (!Number.isFinite(quantity) || quantity < 1) throw new Error(t('quantityRequired'));
      const occurred = new Date(form.occurredAt);
      if (!Number.isFinite(occurred.getTime())) throw new Error(t('fieldDate'));
      await onSubmit({ accountId: form.accountId, type: 'manual', marketHashName: form.marketHashName.trim(), quantity, occurredAt: occurred.toISOString(), amountMinor: Math.round(amount * 100), currency });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      // Previously the failure rethrew out of a try/finally with no catch: the form stayed open
      // and the button simply stopped spinning, with no message anywhere.
      toast.push('error', t('manualAcquisition'), message);
    } finally { setLoading(false); }
  };

  return <Card className="p-4">
    <div className="grid grid-cols-[1fr_2fr_1fr_1fr_1.4fr_auto] items-end gap-3">
      <div><Label>{t('fieldAccount')}</Label><Select className="mt-2" value={form.accountId} onChange={(event) => setForm({ ...form, accountId: event.target.value })}>
        {accounts.map((account) => <option key={account.id} value={account.id}>{account.displayName}</option>)}</Select></div>
      <div><Label>{t('fieldItem')}</Label><Input className="mt-2 w-full" value={form.marketHashName} onChange={(event) => setForm({ ...form, marketHashName: event.target.value })} /></div>
      <div><Label>{t('fieldQuantity')}</Label><Input className="mt-2 w-full" type="number" min={1} value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} /></div>
      <div><Label>{t('fieldTotal', { currency })}</Label><Input className="mt-2 w-full" inputMode="decimal" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></div>
      <div><Label>{t('fieldDate')}</Label><Input className="mt-2 w-full" type="datetime-local" value={form.occurredAt} onChange={(event) => setForm({ ...form, occurredAt: event.target.value })} /></div>
      <div className="flex gap-2"><Button variant="ghost" onClick={onCancel}>{t('cancel')}</Button><Button disabled={invalid} loading={loading} onClick={() => void submit()}>{t('add')}</Button></div>
    </div>
    {error ? <p className="mt-3 text-xs text-rose-300">{error}</p> : null}
  </Card>;
}
