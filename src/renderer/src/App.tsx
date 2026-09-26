import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AppSettings, DashboardData, Holding, ManualLedgerInput, Portfolio, PortfolioInput, ReconciliationIssue, SteamAccount, TradePlan } from '@/shared/types';
import { AppShell, type ViewId } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { InventoryView } from './components/InventoryView';
import { AccountsView } from './components/AccountsView';
import { PortfoliosView } from './components/PortfoliosView';
import { TradePlannerView } from './components/TradePlannerView';
import { ReviewView } from './components/ReviewView';
import { SettingsView } from './components/SettingsView';
import { ToastProvider, useToast } from './components/feedback';
import { ConfirmProvider } from './components/ConfirmDialog';
import { Spinner } from './components/ui';
import { ErrorBoundary } from './components/ErrorBoundary';

const emptyDashboard: DashboardData = {
  currency: 'EUR', totalValueMinor: 0, costBasisMinor: 0, unrealizedPnlMinor: 0, realizedPnlMinor: 0, realizedUnpricedCount: 0,
  coveragePercent: 0, change24hPercent: 0, change7dPercent: 0, holdingsCount: 0, issuesCount: 0,
  timeline: [], allocation: [], movers: [], activity: []
};
const defaultSettings: AppSettings = {
  language: 'de', currency: 'EUR', startWithWindows: false,
  publicSyncMinutes: 15, privateSyncMinutes: 60, priceSyncMinutes: 30, storageSyncHours: 24,
  providerPriority: ['steam', 'csfloat', 'priceempire'], privateConnectorAcknowledged: false,
  pricingBatchSize: 25
};

function Workspace() {
  const { t, i18n } = useTranslation(); const toast = useToast();
  const [active, setActive] = useState<ViewId>('dashboard');
  const [dashboard, setDashboard] = useState(emptyDashboard);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [accounts, setAccounts] = useState<SteamAccount[]>([]);
  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [plans, setPlans] = useState<TradePlan[]>([]);
  const [issues, setIssues] = useState<ReconciliationIssue[]>([]);
  const [settings, setSettings] = useState(defaultSettings);
  const [syncing, setSyncing] = useState(false);
  // `refresh` previously had no loading flag, so the first paint showed a fully rendered empty
  // dashboard with no indication that data was still in flight.
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const [dashboardData, holdingData, accountData, portfolioData, planData, issueData, settingsData] = await Promise.all([
        window.counterfolio.dashboard(), window.counterfolio.listHoldings(), window.counterfolio.listAccounts(),
        window.counterfolio.listPortfolios(), window.counterfolio.listTradePlans(), window.counterfolio.listIssues(), window.counterfolio.getSettings()
      ]);
      setDashboard(dashboardData); setHoldings(holdingData); setAccounts(accountData); setPortfolios(portfolioData);
      setPlans(planData); setIssues(issueData); setSettings(settingsData);
      if (i18n.language !== settingsData.language) await i18n.changeLanguage(settingsData.language);
    } catch (cause) {
      toast.push('error', t('loading'), cause instanceof Error ? cause.message : String(cause));
    } finally { setLoading(false); }
  }, [i18n, t, toast]);

  useEffect(() => { void refresh(); }, [refresh]);

  const syncAll = async () => {
    setSyncing(true);
    const failures: string[] = [];
    try {
      // Prices used to be unreachable from the UI: this button only synced accounts, and the
      // price pass then waited for its scheduler interval.
      for (const account of accounts) {
        try { await window.counterfolio.syncAccount(account.id); }
        catch (cause) { failures.push(`${account.displayName}: ${cause instanceof Error ? cause.message : String(cause)}`); }
      }
      try {
        const priced = await window.counterfolio.syncPrices();
        if (priced.warnings.length) failures.push(...priced.warnings);
      } catch (cause) { failures.push(cause instanceof Error ? cause.message : String(cause)); }
      await refresh();
      if (failures.length) toast.push('error', t('synced'), failures.join(' · '));
      else toast.push('success', t('synced'));
    } finally { setSyncing(false); }
  };

  const exportXlsx = async () => {
    try {
      const result = await window.counterfolio.exportXlsx();
      if (result.error) toast.push('error', t('export'), result.error);
      else if (!result.canceled) toast.push('success', t('exported', { path: result.path ?? '' }));
    } catch (cause) { toast.push('error', t('export'), cause instanceof Error ? cause.message : String(cause)); }
  };

  /**
   * Runs an IPC call and refreshes when the call changed data. It deliberately does NOT catch.
   * Every view already owns an error surface — a toast, an inline message, or keeping a form open
   * — and swallowing here made those unreachable: a failed save still showed a green
   * confirmation, and a rejected `addManualEvent` silently reset the form.
   */
  const handle = <A extends unknown[]>(action: (...args: A) => Promise<unknown>, refreshAfter = true) =>
    async (...args: A) => { await action(...args); if (refreshAfter) await refresh(); };

  const content = active === 'dashboard' ? <DashboardView data={dashboard} holdings={holdings} language={settings.language} />
    : active === 'inventory' ? <InventoryView holdings={holdings} accounts={accounts} currency={settings.currency} language={settings.language}
        onAddManual={handle<[ManualLedgerInput]>((input) => window.counterfolio.addManualEvent(input))} />
    : active === 'accounts' ? <AccountsView accounts={accounts} currency={settings.currency} language={settings.language}
        onAddWatch={handle<[string, string | undefined]>((steamId, name) => window.counterfolio.addWatchAccount(steamId, name))}
        onRemove={handle<[string]>((id) => window.counterfolio.removeAccount(id))}
        onSync={handle<[string]>((id) => window.counterfolio.syncAccount(id))}
        onConnected={refresh} />
    : active === 'portfolios' ? <PortfoliosView portfolios={portfolios} holdings={holdings} currency={settings.currency} language={settings.language}
        onSave={handle<[PortfolioInput]>((portfolio) => window.counterfolio.savePortfolio(portfolio))}
        onDelete={handle<[string]>((id) => window.counterfolio.deletePortfolio(id))} />
    : active === 'planner' ? <TradePlannerView plans={plans} holdings={holdings} currency={settings.currency} language={settings.language}
        onSave={handle<[TradePlan]>((plan) => window.counterfolio.saveTradePlan(plan))}
        onDelete={handle<[string]>((id) => window.counterfolio.deleteTradePlan(id))} />
    : active === 'review' ? <ReviewView issues={issues} language={settings.language}
        onResolve={handle<[string, 'resolved' | 'ignored']>((id, status) => window.counterfolio.resolveIssue(id, status))} />
    : <SettingsView settings={settings} onSave={handle<[AppSettings]>((value) => window.counterfolio.updateSettings(value))} onRefresh={refresh} />;

  return <AppShell active={active} onNavigate={setActive} onSync={() => void syncAll()} syncing={syncing} issueCount={dashboard.issuesCount} onExport={() => void exportXlsx()}>
    {loading ? <Spinner label={t('loading')} /> : content}
  </AppShell>;
}

export function App() {
  // The boundary sits outside the providers so a crash in any view still leaves a recoverable
  // screen with the error, rather than an empty window.
  return <ErrorBoundary><ConfirmProvider><ToastProvider><Workspace /></ToastProvider></ConfirmProvider></ErrorBoundary>;
}
