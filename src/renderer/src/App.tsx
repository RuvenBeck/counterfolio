import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AppSettings, DashboardData, Holding, ManualLedgerInput, Portfolio, ReconciliationIssue, SteamAccount, TradePlan } from '@/shared/types';
import { AppShell, type ViewId } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { InventoryView } from './components/InventoryView';
import { AccountsView } from './components/AccountsView';
import { PortfoliosView } from './components/PortfoliosView';
import { TradePlannerView } from './components/TradePlannerView';
import { ReviewView } from './components/ReviewView';
import { SettingsView } from './components/SettingsView';

const emptyDashboard: DashboardData = { currency: 'EUR', totalValueMinor: 0, costBasisMinor: 0, unrealizedPnlMinor: 0, realizedPnlMinor: 0, realizedUnpricedCount: 0, coveragePercent: 0, change24hPercent: 0, change7dPercent: 0, holdingsCount: 0, issuesCount: 0, timeline: [], allocation: [], movers: [], activity: [] };
const defaultSettings: AppSettings = { language: 'de', currency: 'EUR', theme: 'dark', startWithWindows: false, publicSyncMinutes: 15, privateSyncMinutes: 60, priceSyncMinutes: 30, storageSyncHours: 24, providerPriority: ['steam','csfloat','priceempire'], privateConnectorAcknowledged: false, pricingCursor: null, pricingBatchSize: 25 };

export function App() {
  const { i18n } = useTranslation(); const [active, setActive] = useState<ViewId>('dashboard'); const [dashboard, setDashboard] = useState(emptyDashboard); const [holdings, setHoldings] = useState<Holding[]>([]); const [accounts, setAccounts] = useState<SteamAccount[]>([]); const [portfolios, setPortfolios] = useState<Portfolio[]>([]); const [plans, setPlans] = useState<TradePlan[]>([]); const [issues, setIssues] = useState<ReconciliationIssue[]>([]); const [settings, setSettings] = useState(defaultSettings); const [syncing, setSyncing] = useState(false); const [error, setError] = useState('');
  const refresh = useCallback(async () => { try { const [dashboardData, holdingData, accountData, portfolioData, planData, issueData, settingsData] = await Promise.all([window.counterfolio.dashboard(), window.counterfolio.listHoldings(), window.counterfolio.listAccounts(), window.counterfolio.listPortfolios(), window.counterfolio.listTradePlans(), window.counterfolio.listIssues(), window.counterfolio.getSettings()]); setDashboard(dashboardData); setHoldings(holdingData); setAccounts(accountData); setPortfolios(portfolioData); setPlans(planData); setIssues(issueData); setSettings(settingsData); await i18n.changeLanguage(settingsData.language); setError(''); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } }, [i18n]);
  useEffect(() => { void refresh(); }, [refresh]);
  const syncAll = async () => { setSyncing(true); setError(''); const notes: string[] = []; try {
    // Prices used to be unreachable from the UI: this button only synced accounts, and the
    // price pass then waited for its scheduler interval.
    for (const account of accounts) { try { await window.counterfolio.syncAccount(account.id); } catch (cause) { notes.push(cause instanceof Error ? cause.message : String(cause)); } }
    try { const priced = await window.counterfolio.syncPrices(); notes.push(...priced.warnings); } catch (cause) { notes.push(cause instanceof Error ? cause.message : String(cause)); }
    await refresh(); setError(notes.length ? notes.join(' · ') : '');
  } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } finally { setSyncing(false); } };
  const content = active === 'dashboard' ? <DashboardView data={dashboard} holdings={holdings} language={settings.language} />
    : active === 'inventory' ? <InventoryView holdings={holdings} accounts={accounts} currency={settings.currency} language={settings.language} onAddManual={async (input: ManualLedgerInput) => { await window.counterfolio.addManualEvent(input); await refresh(); }} />
    : active === 'accounts' ? <AccountsView accounts={accounts} currency={settings.currency} language={settings.language} onAddWatch={async (steamId, name) => { await window.counterfolio.addWatchAccount(steamId, name); await refresh(); }} onRemove={async (id) => { await window.counterfolio.removeAccount(id); await refresh(); }} onSync={async (id) => { await window.counterfolio.syncAccount(id); await refresh(); }} onConnected={refresh} />
    : active === 'portfolios' ? <PortfoliosView portfolios={portfolios} holdings={holdings} currency={settings.currency} language={settings.language} onSave={async (portfolio) => { await window.counterfolio.savePortfolio(portfolio); await refresh(); }} onDelete={async (id) => { await window.counterfolio.deletePortfolio(id); await refresh(); }} />
    : active === 'planner' ? <TradePlannerView plans={plans} holdings={holdings} currency={settings.currency} language={settings.language} onSave={async (plan) => { await window.counterfolio.saveTradePlan(plan); await refresh(); }} onDelete={async (id) => { await window.counterfolio.deleteTradePlan(id); await refresh(); }} />
    : active === 'review' ? <ReviewView issues={issues} language={settings.language} onResolve={async (id, status) => { await window.counterfolio.resolveIssue(id, status); await refresh(); }} />
    : <SettingsView settings={settings} onSave={async (value) => { await window.counterfolio.updateSettings(value); await refresh(); }} onRefresh={refresh} />;
  return <AppShell active={active} onNavigate={setActive} onSync={syncAll} syncing={syncing} issueCount={dashboard.issuesCount} onExport={() => void window.counterfolio.exportXlsx()}>{error ? <div className="mb-5 rounded-xl border border-rose-400/20 bg-rose-400/[.06] p-4 text-sm text-rose-200">{error}</div> : null}{content}</AppShell>;
}
