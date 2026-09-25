import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BriefcaseBusiness, Plus, Trash2 } from 'lucide-react';
import type { Holding, Portfolio } from '@/shared/types';
import { formatMoney, pnlClass } from '../lib/format';
import { Badge, Button, Card, EmptyState, Input, Label, Select } from './ui';
import { useToast } from './feedback';
import { useConfirm } from './ConfirmDialog';

export function PortfoliosView({ portfolios, holdings, currency, language, onSave, onDelete }: {
  portfolios: Portfolio[]; holdings: Holding[]; currency: string; language: string;
  onSave: (portfolio: Omit<Portfolio, 'valueMinor' | 'costBasisMinor' | 'itemCount'>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const { t } = useTranslation(); const toast = useToast(); const confirm = useConfirm();
  const [creating, setCreating] = useState(false); const [name, setName] = useState(''); const [category, setCategory] = useState(''); const [saving, setSaving] = useState(false);
  const categories = [...new Set(holdings.map((item) => item.category))];

  const create = async () => {
    setSaving(true);
    try {
      await onSave({ id: crypto.randomUUID(), name: name.trim(), description: '', color: '#8b5cf6', rules: category ? [{ field: 'category', operator: 'equals', value: category }] : [], manualAssetIds: [] });
      setName(''); setCategory(''); setCreating(false);
    } catch (error) { toast.push('error', t('newPortfolio'), error instanceof Error ? error.message : String(error)); }
    finally { setSaving(false); }
  };

  const remove = async (portfolio: Portfolio) => {
    if (!await confirm({ title: `${t('delete')}: ${portfolio.name}`, description: t('portfoliosSubtitle'), confirmLabel: t('delete'), destructive: true })) return;
    try { await onDelete(portfolio.id); } catch (error) { toast.push('error', t('delete'), error instanceof Error ? error.message : String(error)); }
  };

  return <div className="space-y-5">
    <div className="flex items-center justify-between">
      <div><h2 className="text-2xl font-semibold text-white">{t('portfoliosTitle')}</h2><p className="mt-1 text-sm text-slate-500">{t('portfoliosSubtitle')}</p></div>
      <Button onClick={() => setCreating((value) => !value)}><Plus className="size-4" />{t('newPortfolio')}</Button>
    </div>

    {creating ? <Card className="flex items-end gap-3 p-4">
      <div className="flex-1"><Label>{t('portfolioName')}</Label><Input className="mt-2 w-full" value={name} onChange={(event) => setName(event.target.value)} autoFocus /></div>
      <div className="flex-1"><Label>{t('categoryRule')}</Label><Select className="mt-2" value={category} onChange={(event) => setCategory(event.target.value)}>
        <option value="">{t('manualOnly')}</option>{categories.map((item) => <option key={item}>{item}</option>)}</Select></div>
      <Button variant="ghost" onClick={() => setCreating(false)}>{t('cancel')}</Button>
      <Button loading={saving} disabled={!name.trim()} onClick={() => void create()}>{t('create')}</Button>
    </Card> : null}

    {portfolios.length
      ? <div className="grid grid-cols-3 gap-4">{portfolios.map((portfolio) => {
        const pnl = portfolio.valueMinor - portfolio.costBasisMinor;
        return <Card key={portfolio.id} className="group relative overflow-hidden p-5">
          <div className="absolute inset-x-0 top-0 h-0.5" style={{ background: portfolio.color }} />
          <div className="flex items-start justify-between">
            <div className="grid size-10 place-items-center rounded-xl" style={{ color: portfolio.color, background: `${portfolio.color}18` }}><BriefcaseBusiness className="size-5" /></div>
            <Button variant="ghost" className="size-9 px-0 opacity-0 group-hover:opacity-100" aria-label={`${t('delete')} ${portfolio.name}`} onClick={() => void remove(portfolio)}><Trash2 className="size-4" /></Button>
          </div>
          <h3 className="mt-5 font-semibold text-white">{portfolio.name}</h3>
          <p className="mt-1 min-h-5 text-xs text-slate-600">{portfolio.description || `${portfolio.rules.length} rules · ${portfolio.manualAssetIds.length} manual`}</p>
          <p className="mt-5 text-2xl font-semibold tracking-tight text-white">{formatMoney(portfolio.valueMinor, currency, language)}</p>
          <div className="mt-3 flex items-center justify-between"><span className={`text-sm font-semibold ${pnlClass(pnl)}`}>{formatMoney(pnl, currency, language)}</span><Badge>{portfolio.itemCount} {t('items')}</Badge></div>
        </Card>;
      })}</div>
      : <Card><EmptyState icon={<BriefcaseBusiness />} title={t('noPortfolios')} text={t('noPortfoliosText')} /></Card>}
  </div>;
}
