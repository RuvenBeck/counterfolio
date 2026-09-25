import { useTranslation } from 'react-i18next';
import { AlertTriangle, Check, ShieldCheck, X } from 'lucide-react';
import type { ReconciliationIssue } from '@/shared/types';
import { formatDate } from '../lib/format';
import { Badge, Button, Card, EmptyState } from './ui';
import { useToast } from './feedback';

export function ReviewView({ issues, language, onResolve }: {
  issues: ReconciliationIssue[]; language: string;
  onResolve: (id: string, status: 'resolved' | 'ignored') => Promise<void>;
}) {
  const { t } = useTranslation(); const toast = useToast();
  const open = issues.filter((issue) => issue.status === 'open');

  const resolve = async (issue: ReconciliationIssue, status: 'resolved' | 'ignored') => {
    try { await onResolve(issue.id, status); }
    catch (error) { toast.push('error', t('reviewTitle'), error instanceof Error ? error.message : String(error)); }
  };

  return <div className="space-y-5">
    <div><h2 className="text-2xl font-semibold text-white">{t('reviewTitle')}</h2><p className="mt-1 text-sm text-slate-500">{t('reviewSubtitle')}</p></div>
    <Card className="overflow-hidden">
      {open.length
        ? open.map((issue) => <div key={issue.id} className="flex items-start gap-4 border-b border-white/[.055] p-5 last:border-0">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-400/10 text-amber-300"><AlertTriangle className="size-5" /></div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-200">{issue.title}</h3>
              <Badge tone={issue.confidence >= 0.7 ? 'amber' : 'red'}>{t('confidence', { value: Math.round(issue.confidence * 100) })}</Badge>
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-500">{issue.detail}</p>
            <p className="mt-2 text-[11px] text-slate-700">{issue.kind} · {formatDate(issue.createdAt, language)}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => void resolve(issue, 'resolved')}><Check className="size-4" />{t('resolve')}</Button>
            <Button variant="ghost" onClick={() => void resolve(issue, 'ignored')}><X className="size-4" />{t('ignore')}</Button>
          </div>
        </div>)
        : <EmptyState icon={<ShieldCheck />} title={t('everythingReconciled')} text={t('everythingReconciledText')} />}
    </Card>
  </div>;
}
