import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '@/shared/ipc';
import type { AppApi } from '@/shared/types';

const api: AppApi = {
  dashboard: () => ipcRenderer.invoke(IPC.dashboard), listAccounts: () => ipcRenderer.invoke(IPC.accounts),
  addWatchAccount: (steamId, displayName) => ipcRenderer.invoke(IPC.addWatch, steamId, displayName),
  removeAccount: (id) => ipcRenderer.invoke(IPC.removeAccount, id), syncAccount: (id) => ipcRenderer.invoke(IPC.syncAccount, id),
  syncPrices: () => ipcRenderer.invoke(IPC.syncPrices), syncPrivateAndStorage: () => ipcRenderer.invoke(IPC.syncPrivate),
  fetchIcons: () => ipcRenderer.invoke(IPC.fetchIcons),
  beginQrLogin: () => ipcRenderer.invoke(IPC.beginQr), pollQrLogin: (sessionId) => ipcRenderer.invoke(IPC.pollQr, sessionId),
  listHoldings: () => ipcRenderer.invoke(IPC.holdings), addManualEvent: (input) => ipcRenderer.invoke(IPC.addManualEvent, input),
  listPortfolios: () => ipcRenderer.invoke(IPC.portfolios), savePortfolio: (portfolio) => ipcRenderer.invoke(IPC.savePortfolio, portfolio),
  deletePortfolio: (id) => ipcRenderer.invoke(IPC.deletePortfolio, id), listTradePlans: () => ipcRenderer.invoke(IPC.tradePlans),
  saveTradePlan: (plan) => ipcRenderer.invoke(IPC.saveTradePlan, plan), deleteTradePlan: (id) => ipcRenderer.invoke(IPC.deleteTradePlan, id),
  listIssues: () => ipcRenderer.invoke(IPC.issues), resolveIssue: (id, status) => ipcRenderer.invoke(IPC.resolveIssue, id, status),
  getSettings: () => ipcRenderer.invoke(IPC.settings), updateSettings: (settings) => ipcRenderer.invoke(IPC.updateSettings, settings),
  setSecret: (key, value) => ipcRenderer.invoke(IPC.setSecret, key, value), hasSecret: (key) => ipcRenderer.invoke(IPC.hasSecret, key),
  clearSecret: (key) => ipcRenderer.invoke(IPC.clearSecret, key),
  exportXlsx: () => ipcRenderer.invoke(IPC.exportXlsx), exportJson: () => ipcRenderer.invoke(IPC.exportJson), importFile: () => ipcRenderer.invoke(IPC.importFile),
  backup: () => ipcRenderer.invoke(IPC.backup), restore: () => ipcRenderer.invoke(IPC.restore), seedDemo: () => ipcRenderer.invoke(IPC.demo)
};

contextBridge.exposeInMainWorld('counterfolio', api);
