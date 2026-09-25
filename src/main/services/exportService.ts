import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { dialog } from 'electron';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import type { AppDatabase } from '@/main/db/database';
import type { ManualLedgerInput } from '@/shared/types';

export class ExportService {
  constructor(private readonly db: AppDatabase, private readonly databasePath: string, private readonly pendingRestorePath: string) {}

  async exportXlsx() {
    const selection = await dialog.showSaveDialog({ title: 'Export Counterfolio workbook', defaultPath: `counterfolio-${dateStamp()}.xlsx`, filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }] });
    if (selection.canceled || !selection.filePath) return { canceled: true };
    const workbook = new ExcelJS.Workbook(); workbook.creator = 'Counterfolio'; workbook.created = new Date();
    const dashboard = this.db.dashboard(); const holdings = this.db.listHoldings(); const accounts = this.db.listAccounts(); const issues = this.db.listIssues();
    const summary = workbook.addWorksheet('Summary', { views: [{ state: 'frozen', ySplit: 1 }] });
    summary.columns = [{ header: 'Metric', key: 'metric', width: 34 }, { header: 'Value', key: 'value', width: 24 }];
    summary.addRows([
      { metric: 'Exported at', value: new Date().toISOString() }, { metric: 'Reporting currency', value: dashboard.currency },
      { metric: 'Portfolio value', value: dashboard.totalValueMinor / 100 }, { metric: 'Cost basis', value: dashboard.costBasisMinor / 100 },
      { metric: 'Unrealized P&L', value: dashboard.unrealizedPnlMinor / 100 }, { metric: 'Realized P&L', value: dashboard.realizedPnlMinor / 100 },
      { metric: 'Cost coverage', value: dashboard.coveragePercent / 100 }, { metric: 'Holdings', value: dashboard.holdingsCount }
    ]);
    summary.getColumn('value').numFmt = '#,##0.00';

    const holdingsSheet = workbook.addWorksheet('Holdings', { views: [{ state: 'frozen', ySplit: 1 }] });
    holdingsSheet.columns = [
      ['Asset UUID','id'],['Steam Asset ID','steamAssetId'],['Account','accountName'],['Item','marketHashName'],['Category','category'],['Collection','collection'],
      ['Location','location'],['Quantity','quantity'],['Float','floatValue'],['Paint seed','paintSeed'],['Acquired','acquiredAt'],['Source','acquisitionSource'],
      ['Cost basis','costBasis'],['Acquisition fair value','fairValue'],['Current unit value','currentValue'],['Currency','currency'],['Provider','priceProvider'],['Quality','priceQuality'],['Status','status']
    ].map(([header,key]) => ({ header, key, width: (header?.length ?? 10) + 8 }));
    holdingsSheet.addRows(holdings.map((item) => ({ ...item, costBasis: item.costBasisMinor / 100, fairValue: item.fairValueAtAcquisitionMinor / 100, currentValue: item.currentValueMinor / 100 })));

    const transactions = workbook.addWorksheet('Transactions', { views: [{ state: 'frozen', ySplit: 1 }] });
    const ledger = this.db.db.prepare('SELECT occurred_at,type,title,amount_minor,currency,source,source_key,note FROM ledger_events ORDER BY occurred_at').all() as Record<string, unknown>[];
    transactions.columns = [['Occurred','occurred_at'],['Type','type'],['Title','title'],['Amount','amount'],['Currency','currency'],['Source','source'],['Source key','source_key'],['Note','note']]
      .map(([header,key]) => ({ header, key, width: (header?.length ?? 10) + 14 }));
    transactions.addRows(ledger.map((row) => ({ ...row, amount: Number(row.amount_minor) / 100 })));

    const prices = workbook.addWorksheet('Price History', { views: [{ state: 'frozen', ySplit: 1 }] });
    prices.columns = [['Item','market_hash_name'],['Provider','provider'],['Price','price'],['Currency','currency'],['Original price','originalPrice'],['Original currency','original_currency'],['FX rate','fx_rate'],['Observed','observed_at'],['Quality','quality']]
      .map(([header,key]) => ({ header, key, width: (header?.length ?? 10) + 12 }));
    const quotes = this.db.db.prepare('SELECT c.market_hash_name,p.* FROM price_quotes p JOIN catalog_items c ON c.id=p.catalog_item_id ORDER BY observed_at').all() as Record<string, unknown>[];
    prices.addRows(quotes.map((row) => ({ ...row, price: Number(row.price_minor) / 100, originalPrice: Number(row.original_price_minor) / 100 })));

    const accountSheet = workbook.addWorksheet('Accounts & Storage', { views: [{ state: 'frozen', ySplit: 1 }] });
    accountSheet.columns = [['Account UUID','id'],['Steam ID','steamId'],['Display name','displayName'],['Kind','kind'],['Private connector','privateConnectorEnabled'],['Last sync','lastSyncAt'],['Status','status'],['Items','itemCount'],['Value','value']]
      .map(([header,key]) => ({ header, key, width: (header?.length ?? 10) + 10 }));
    accountSheet.addRows(accounts.map((account) => ({ ...account, value: account.valueMinor / 100 })));

    const review = workbook.addWorksheet('Review Queue', { views: [{ state: 'frozen', ySplit: 1 }] });
    review.columns = [['Issue UUID','id'],['Kind','kind'],['Title','title'],['Detail','detail'],['Confidence','confidence'],['Status','status'],['Created','createdAt']]
      .map(([header,key]) => ({ header, key, width: header === 'Detail' ? 60 : (header?.length ?? 10) + 12 }));
    review.addRows(issues);
    for (const sheet of workbook.worksheets) {
      const header = sheet.getRow(1); header.font = { bold: true, color: { argb: 'FFF5F7FB' } }; header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF171B26' } };
      sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: Math.max(1, sheet.columnCount) } };
    }
    await workbook.xlsx.writeFile(selection.filePath); return { canceled: false, path: selection.filePath };
  }

  async exportJson() {
    const selection = await dialog.showSaveDialog({ defaultPath: `counterfolio-${dateStamp()}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (selection.canceled || !selection.filePath) return { canceled: true };
    const payload = { version: 1, exportedAt: new Date().toISOString(), settings: { ...this.db.getSettings(), privateConnectorAcknowledged: false },
      accounts: this.db.listAccounts(), holdings: this.db.listHoldings(), portfolios: this.db.listPortfolios(), tradePlans: this.db.listTradePlans(), issues: this.db.listIssues() };
    writeFileSync(selection.filePath, JSON.stringify(payload, null, 2), 'utf8'); return { canceled: false, path: selection.filePath };
  }

  async importFile() {
    const selection = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Spreadsheet or CSV', extensions: ['xlsx', 'csv'] }] });
    if (selection.canceled || !selection.filePaths[0]) return { imported: 0, issues: 0, canceled: true };
    const file = selection.filePaths[0]; let rows: Record<string, unknown>[] = [];
    if (extname(file).toLowerCase() === '.csv') rows = Papa.parse<Record<string, unknown>>(readFileSync(file, 'utf8'), { header: true, skipEmptyLines: true }).data;
    else { const workbook = new ExcelJS.Workbook(); await workbook.xlsx.readFile(file); const sheet = workbook.getWorksheet('Transactions') ?? workbook.worksheets[0]; if (!sheet) return { imported: 0, issues: 1, canceled: false };
      const headers = (sheet.getRow(1).values as unknown[]).slice(1).map(String); sheet.eachRow((row, index) => { if (index === 1) return; const values = (row.values as unknown[]).slice(1); rows.push(Object.fromEntries(headers.map((header, cell) => [header, values[cell]]))); }); }
    const accounts = this.db.listAccounts(); let imported = 0; let issues = 0;
    for (const row of rows) {
      try {
        const account = accounts.find((item) => item.id === String(row.accountId ?? row['Account UUID'])) ?? accounts[0]; if (!account) throw new Error('No account');
        const input: ManualLedgerInput = { accountId: account.id, type: String(row.type ?? row.Type ?? 'manual') as ManualLedgerInput['type'],
          marketHashName: String(row.marketHashName ?? row.Item ?? row.title ?? 'Imported item'), quantity: Number(row.quantity ?? row.Quantity ?? 1),
          occurredAt: new Date(String(row.occurredAt ?? row.Occurred ?? new Date().toISOString())).toISOString(),
          amountMinor: Math.round(Number(row.amount ?? row.Amount ?? 0) * 100), currency: String(row.currency ?? row.Currency ?? 'EUR'), note: 'Imported from file' };
        this.db.addManualEvent(input); imported += 1;
      } catch { issues += 1; }
    }
    return { imported, issues, canceled: false };
  }

  async backup() {
    const selection = await dialog.showSaveDialog({ defaultPath: `counterfolio-backup-${dateStamp()}.sqlite`, filters: [{ name: 'Counterfolio backup', extensions: ['sqlite'] }] });
    if (selection.canceled || !selection.filePath) return { canceled: true };
    await this.db.db.backup(selection.filePath); return { canceled: false, path: selection.filePath };
  }

  async restore() {
    const selection = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Counterfolio backup', extensions: ['sqlite'] }] });
    if (selection.canceled || !selection.filePaths[0]) return { canceled: true };
    copyFileSync(selection.filePaths[0], this.pendingRestorePath); return { canceled: false, path: selection.filePaths[0] };
  }
}

const dateStamp = () => new Date().toISOString().slice(0, 10);
