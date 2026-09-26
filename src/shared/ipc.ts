export const IPC = {
  dashboard: 'dashboard:get', accounts: 'accounts:list', addWatch: 'accounts:add-watch', removeAccount: 'accounts:remove',
  syncAccount: 'sync:account', syncPrices: 'sync:prices', fetchIcons: 'icons:fetch', syncPrivate: 'sync:private-storage', beginQr: 'auth:begin-qr', pollQr: 'auth:poll-qr', holdings: 'holdings:list',
  addManualEvent: 'ledger:add-manual', portfolios: 'portfolios:list', savePortfolio: 'portfolios:save', deletePortfolio: 'portfolios:delete',
  tradePlans: 'trades:list', saveTradePlan: 'trades:save', deleteTradePlan: 'trades:delete', issues: 'issues:list', resolveIssue: 'issues:resolve',
  settings: 'settings:get', updateSettings: 'settings:update', setSecret: 'secrets:set', hasSecret: 'secrets:has', clearSecret: 'secrets:clear',
  exportXlsx: 'export:xlsx', exportJson: 'export:json', importFile: 'import:file', backup: 'backup:create', restore: 'backup:restore', demo: 'demo:seed'
} as const;
