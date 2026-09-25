import { app, ipcMain } from 'electron';
import { z } from 'zod';
import { IPC } from '@/shared/ipc';
import type { AppDatabase } from '@/main/db/database';
import type { SyncService } from '@/main/services/syncService';
import type { PrivateSteamConnector } from '@/main/connectors/privateSteam';
import type { SecretStore } from '@/main/security/secretStore';
import type { ExportService } from '@/main/services/exportService';
import type { Scheduler } from '@/main/services/scheduler';

const steamIdSchema = z.string().regex(/^7656119\d{10}$/i, 'Enter a valid SteamID64');
const settingsSchema = z.object({ language: z.enum(['de','en']), currency: z.string().length(3), startWithWindows: z.boolean(),
  publicSyncMinutes: z.number().min(5).max(1440), privateSyncMinutes: z.number().min(15).max(10080), priceSyncMinutes: z.number().min(15).max(1440),
  storageSyncHours: z.number().min(1).max(720), providerPriority: z.array(z.string()), privateConnectorAcknowledged: z.boolean(),
  pricingCursor: z.string().nullable(), pricingBatchSize: z.number().int().min(5).max(200) });

export function registerIpc(deps: { db: AppDatabase; sync: SyncService; privateSteam: PrivateSteamConnector; secrets: SecretStore; exports: ExportService; scheduler: Scheduler }) {
  const { db, sync, privateSteam, secrets, exports, scheduler } = deps;
  ipcMain.handle(IPC.dashboard, () => db.dashboard());
  ipcMain.handle(IPC.accounts, () => db.listAccounts());
  ipcMain.handle(IPC.addWatch, (_, steamId: string, displayName?: string) => db.addAccount({ steamId: steamIdSchema.parse(steamId), displayName: displayName?.trim() || `Steam ${steamId.slice(-6)}`, kind: 'watch' }));
  ipcMain.handle(IPC.removeAccount, (_, id: string) => {
    const accountId = z.string().uuid().parse(id);
    const account = db.getAccount(accountId);
    db.removeAccount(accountId);
    // Deleting the SQLite row cascades to holdings, history and issues, but the Steam refresh
    // token and session cookies live in secrets.dat outside the database. They used to be left
    // behind, so live credentials accumulated for every account ever added.
    if (account) secrets.removePrefix(`steam:${account.steamId}:`);
  });
  ipcMain.handle(IPC.syncAccount, (_, id: string) => sync.syncAccount(z.string().uuid().parse(id)));
  ipcMain.handle(IPC.syncPrices, () => sync.syncPrices());
  ipcMain.handle(IPC.syncPrivate, () => sync.syncPrivateAndStorage());
  ipcMain.handle(IPC.beginQr, () => privateSteam.beginQrLogin());
  ipcMain.handle(IPC.pollQr, async (_, sessionId: string) => {
    const result = await privateSteam.pollQrLogin(z.string().uuid().parse(sessionId));
    if (result.status !== 'approved' || !result.auth) return { status: result.status };
    const account = db.addAccount({ steamId: result.auth.steamId, displayName: `Steam ${result.auth.steamId.slice(-6)}`, kind: 'own', privateConnectorEnabled: true });
    return { status: 'approved', account };
  });
  ipcMain.handle(IPC.holdings, () => db.listHoldings());
  ipcMain.handle(IPC.addManualEvent, (_, input) => db.addManualEvent(input));
  ipcMain.handle(IPC.portfolios, () => db.listPortfolios());
  ipcMain.handle(IPC.savePortfolio, (_, portfolio) => db.savePortfolio(portfolio));
  ipcMain.handle(IPC.deletePortfolio, (_, id: string) => db.deletePortfolio(z.string().uuid().parse(id)));
  ipcMain.handle(IPC.tradePlans, () => db.listTradePlans());
  ipcMain.handle(IPC.saveTradePlan, (_, plan) => db.saveTradePlan(plan));
  ipcMain.handle(IPC.deleteTradePlan, (_, id: string) => db.deleteTradePlan(z.string().uuid().parse(id)));
  ipcMain.handle(IPC.issues, () => db.listIssues());
  ipcMain.handle(IPC.resolveIssue, (_, id, status) => db.resolveIssue(z.string().uuid().parse(id), z.enum(['resolved','ignored']).parse(status)));
  ipcMain.handle(IPC.settings, () => db.getSettings());
  ipcMain.handle(IPC.updateSettings, (_, input) => { const settings = settingsSchema.parse(input); db.setSettings(settings); app.setLoginItemSettings({ openAtLogin: settings.startWithWindows }); scheduler.restart(); return settings; });
  ipcMain.handle(IPC.setSecret, (_, key: string, value: string) => secrets.set(`provider:${z.enum(['csfloat','priceempire']).parse(key)}`, z.string().min(1).parse(value)));
  ipcMain.handle(IPC.hasSecret, (_, key: string) => secrets.has(`provider:${z.enum(['csfloat','priceempire']).parse(key)}`));
  ipcMain.handle(IPC.clearSecret, (_, key: string) => { secrets.remove(`provider:${z.enum(['csfloat','priceempire']).parse(key)}`); });
  ipcMain.handle(IPC.exportXlsx, () => exports.exportXlsx()); ipcMain.handle(IPC.exportJson, () => exports.exportJson());
  ipcMain.handle(IPC.importFile, () => exports.importFile()); ipcMain.handle(IPC.backup, () => exports.backup()); ipcMain.handle(IPC.restore, () => exports.restore());
  ipcMain.handle(IPC.demo, () => db.seedDemo());
}
