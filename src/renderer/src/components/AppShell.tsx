import type { ReactNode } from 'react';
import { BarChart3, Boxes, BriefcaseBusiness, CircleDollarSign, Database, Download, GalleryVerticalEnd, RefreshCw, Settings, ShieldCheck, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, cn } from './ui';

export type ViewId = 'dashboard' | 'inventory' | 'portfolios' | 'planner' | 'accounts' | 'review' | 'settings';
const nav = [
  ['dashboard', BarChart3, 'dashboard'], ['inventory', Boxes, 'inventory'], ['portfolios', BriefcaseBusiness, 'portfolios'],
  ['planner', CircleDollarSign, 'planner'], ['accounts', Users, 'accounts'], ['review', ShieldCheck, 'review'], ['settings', Settings, 'settings']
] as const;

export function AppShell({ active, onNavigate, onSync, onExport, syncing, issueCount, children }: { active: ViewId; onNavigate: (view: ViewId) => void; onSync: () => void; onExport: () => void; syncing: boolean; issueCount: number; children: ReactNode }) {
  const { t } = useTranslation();
  return <div className="min-h-screen bg-[#080a0f] text-slate-100">
    <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_72%_-10%,rgba(139,92,246,.13),transparent_34%),radial-gradient(circle_at_25%_110%,rgba(36,211,168,.07),transparent_32%)]" />
    <aside className="fixed inset-y-0 left-0 z-20 flex w-[248px] flex-col border-r border-white/[.07] bg-[#0b0e15]/95 p-4 backdrop-blur-xl">
      <div className="flex h-16 items-center gap-3 px-2"><div className="grid size-10 place-items-center rounded-2xl bg-gradient-to-br from-violet-400 to-violet-700 shadow-[0_10px_36px_rgba(139,92,246,.28)]"><GalleryVerticalEnd className="size-5" /></div><div><div className="text-[15px] font-bold tracking-tight">Counterfolio</div><div className="text-[10px] font-semibold uppercase tracking-[.18em] text-violet-300/70">Local portfolio OS</div></div></div>
      <nav className="mt-7 space-y-1">{nav.map(([id, Icon, label]) => <button key={id} onClick={() => onNavigate(id)} className={cn('group flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium transition', active === id ? 'bg-white/[.075] text-white shadow-[inset_3px_0_0_#8b5cf6]' : 'text-slate-500 hover:bg-white/[.035] hover:text-slate-200')}><Icon className={cn('size-[18px]', active === id ? 'text-violet-300' : 'group-hover:text-slate-300')} /><span>{t(label)}</span>{id === 'review' && issueCount > 0 ? <span className="ml-auto rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">{issueCount}</span> : null}</button>)}</nav>
      <div className="mt-auto rounded-2xl border border-emerald-400/10 bg-emerald-400/[.045] p-3"><div className="flex items-center gap-2 text-xs font-semibold text-emerald-300"><Database className="size-4" /> Local-only</div><p className="mt-2 text-[11px] leading-5 text-slate-500">SQLite · no cloud · no telemetry</p></div>
    </aside>
    <main className="relative ml-[248px] min-h-screen">
      <header className="sticky top-0 z-10 flex h-20 items-center justify-between border-b border-white/[.055] bg-[#080a0f]/80 px-8 backdrop-blur-2xl"><div><p className="text-[11px] font-semibold uppercase tracking-[.16em] text-violet-300/70">Counter-Strike 2</p><h1 className="mt-1 text-lg font-semibold text-white">{t(active)}</h1></div><div className="flex gap-2"><Button variant="secondary" onClick={onExport}><Download className="size-4" />{t('export')}</Button><Button onClick={onSync} loading={syncing}><RefreshCw className="size-4" />{t('sync')}</Button></div></header>
      <div className="p-8">{children}</div>
    </main>
  </div>;
}
