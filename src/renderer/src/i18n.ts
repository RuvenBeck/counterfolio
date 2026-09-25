import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

/**
 * Full German and English bundles. The app previously shipped 31 keys and only the shell and
 * the dashboard used them, so the default language was German while every other screen stayed
 * English with German-formatted numbers.
 */
const en = {
  dashboard: 'Dashboard', inventory: 'Inventory', portfolios: 'Portfolios', planner: 'Trade planner', accounts: 'Accounts', review: 'Review queue', settings: 'Settings',
  sync: 'Sync now', export: 'Export', save: 'Save', cancel: 'Cancel', add: 'Add', remove: 'Remove', delete: 'Delete', close: 'Close',
  loading: 'Loading…', saving: 'Saving…', noData: 'No data yet', minutes: 'min', hours: 'h', pieces: 'pieces', assets: 'assets', items: 'items',
  welcome: 'Your CS2 portfolio, finally under control.',
  totalValue: 'Portfolio value', costBasis: 'Cost basis', unrealized: 'Unrealized P&L', coverage: 'Cost coverage',
  valueHistory: 'Value history', allocation: 'Allocation', topPositions: 'Top positions', activity: 'Recent activity', movers: 'Movers',
  change24h: '24h', change7d: '7d', realizedPnl: 'Realized P&L',
  unpricedSales_one: '{{count}} sale without cost basis', unpricedSales_other: '{{count}} sales without cost basis',
  dataHealthy: 'Data healthy',
  needsReview_one: '{{count}} needs review', needsReview_other: '{{count}} need review',
  noAllocation: 'No allocation yet', noAllocationText: 'Add an account or a manual holding to build your allocation.',
  noHoldings: 'No holdings yet', noHoldingsText: 'Connect a Steam account or add your first manual acquisition.',
  noActivity: 'No activity yet', noActivityText: 'Purchases, trades and corrections will appear here.',
  deposits: 'Deposits', livePortfolio: 'Live portfolio state · prices retain source and confidence.',

  inventoryTitle: 'Inventory',
  inventorySubtitle_one: '{{count}} asset record across {{accounts}} account.',
  inventorySubtitle_other: '{{count}} asset records across {{accounts}} accounts.',
  search: 'Search by item, collection or account…', allTypes: 'All types', manualAcquisition: 'Manual acquisition',
  colItem: 'Item', colLocation: 'Account / location', colAcquired: 'Acquired', colCost: 'Cost basis', colValue: 'Current value', colPnl: 'P&L', colStatus: 'Status',
  noProvider: 'no provider', noMatch: 'No matching holdings', noMatchText: 'Connect an account, import a spreadsheet or add an acquisition manually.',
  fieldAccount: 'Account', fieldItem: 'Market hash name', fieldQuantity: 'Quantity', fieldTotal: 'Total ({{currency}})', fieldDate: 'Date',
  amountRequired: 'Enter an amount greater than zero.', quantityRequired: 'Enter a quantity of at least 1.', pickAccount: 'Choose an account.',

  accountsTitle: 'Steam accounts', accountsSubtitle: 'Own accounts keep private sessions encrypted locally. Watch accounts use public inventory only.',
  connectOwn: 'Connect your own account', qrHint: 'Scan with Steam Mobile. Counterfolio never sees or stores your password.',
  scanAndApprove: 'Scan and approve', qrHowTo: 'Open Steam Mobile → shield icon → scan QR. This code expires automatically.', startQr: 'Start secure QR login',
  addWatch: 'Add public watch account', watchHint: 'Track any public CS2 inventory without authentication.',
  steamId: 'SteamID64', displayNameOptional: 'Display name (optional)', lastSync: 'Last sync {{date}}', noAccounts: 'No Steam accounts',
  noAccountsText: 'Connect your own account securely or add a public SteamID64 to begin.',
  privateConnector: 'Experimental private connector', privateConnectorText: 'Market history and storage units use your Steam session. Counterfolio never asks for your password or Steam Guard code, and never buys, sells or trades.',
  qrExpired: 'QR login expired. Please try again.', removeAccountConfirm: 'Remove {{name}}?',
  removeAccountBody: 'Its holdings, history and stored session are deleted from this PC. This cannot be undone.', removeConfirm: 'Remove account',

  portfoliosTitle: 'Portfolios', portfoliosSubtitle: 'Virtual views may overlap; the global total still counts each physical asset once.',
  newPortfolio: 'New portfolio', create: 'Create', portfolioName: 'Name', categoryRule: 'Optional category rule', manualOnly: 'Manual membership only',
  noPortfolios: 'No portfolios yet', noPortfoliosText: 'Create manual or rule-based views for investments, collections, accounts or strategies.',

  plannerTitle: 'Read-only trade planner', plannerSubtitle: 'Compare both sides, fees and cash. Nothing is ever sent to Steam.',
  newPlan: 'New', savePlan: 'Save plan', planName: 'Plan name', targetRoi: 'Target ROI %', projectedRoi: '{{value}}% projected ROI',
  youGive: 'You give', youReceive: 'You receive', cashGive: 'Cash you give', cashReceive: 'Cash you receive', fees: 'Fees',
  fairValueDiff: 'Fair value difference', fairValueDiffHint: 'Receive minus give and fees', savedPlans: 'Saved plans',
  searchHolding: 'Search your inventory…', emptySide: 'This side is empty', emptySideText: 'Select holdings to build the trade scenario.',
  noSearchResult: 'No holding matches that search.', addToSide: 'Add {{name}} to this side', notes: 'Notes', untitledTrade: 'Untitled trade', deletePlanConfirm: 'Delete this plan?',

  reviewTitle: 'Review queue', reviewSubtitle: 'Counterfolio never silently invents ownership events. Ambiguous changes stay visible here.',
  resolve: 'Resolve', ignore: 'Ignore', confidence: '{{value}}% confidence', everythingReconciled: 'Everything reconciled', everythingReconciledText: 'No inventory movements or missing cost data need your attention.',

  settingsTitle: 'Settings & data', settingsSubtitle: 'Everything remains on this PC. Exports and backups never include encrypted secrets.',
  experience: 'Experience', experienceHint: 'Language, currency and Windows behavior.', language: 'Language', currency: 'Currency', startWithWindows: 'Start with Windows',
  saveSettings: 'Save settings', providerKeys: 'Price provider keys', providerKeysHint: 'Encrypted with Windows DPAPI. Leave blank to keep the existing value.',
  csfloatKey: 'CSFloat API key', priceEmpireKey: 'PriceEmpire API key', encryptedLocally: 'Encrypted locally', storeSecurely: 'Store securely',
  keyStored: 'A key is stored', keyMissing: 'No key stored', clearKey: 'Remove key',
  syncSection: 'Sync intervals', syncSectionHint: 'How often Counterfolio talks to Steam and the price providers. Price batches walk the inventory by value.',
  publicSync: 'Public inventory', privateSync: 'Private history', priceSync: 'Prices', storageSync: 'Storage units',
  batchSize: 'Items per price batch', providerPriority: 'Price provider priority', providerOrderHint: 'Earlier providers win when several quote the same item.',
  dataSection: 'Import, export & backup', dataHint: 'Excel is a snapshot; SQLite backup preserves the complete local history.',
  exportXlsx: 'Export XLSX', exportJson: 'Export JSON', importFile: 'Import CSV/XLSX', createBackup: 'Create backup', restoreBackup: 'Restore backup',
  restoreStaged: 'Restore staged — restart Counterfolio to apply',
  demoSection: 'Demo workspace', demoHint: 'Seeds a clearly labeled local demo only when no account exists.', loadDemo: 'Load demo data',
  saved: 'Saved', exported: 'Exported to {{path}}',
  imported_one: 'Imported {{count}} row', imported_other: 'Imported {{count}} rows',
  importSkipped_one: '{{count}} row skipped', importSkipped_other: '{{count}} rows skipped',
  synced: 'Sync finished'
} as const;

const de: Record<keyof typeof en, string> = {
  dashboard: 'Übersicht', inventory: 'Inventar', portfolios: 'Portfolios', planner: 'Trade-Planer', accounts: 'Accounts', review: 'Prüfliste', settings: 'Einstellungen',
  sync: 'Jetzt synchronisieren', export: 'Exportieren', save: 'Speichern', cancel: 'Abbrechen', add: 'Hinzufügen', remove: 'Entfernen', delete: 'Löschen', close: 'Schließen',
  loading: 'Lädt…', saving: 'Speichert…', noData: 'Noch keine Daten', minutes: 'Min.', hours: 'Std.', pieces: 'Stück', assets: 'Assets', items: 'Positionen',
  welcome: 'Dein CS2-Portfolio, endlich unter Kontrolle.',
  totalValue: 'Portfolio-Wert', costBasis: 'Kostenbasis', unrealized: 'Unrealisierte P&L', coverage: 'Kostenabdeckung',
  valueHistory: 'Wertentwicklung', allocation: 'Verteilung', topPositions: 'Größte Positionen', activity: 'Letzte Aktivitäten', movers: 'Bewegungen',
  change24h: '24 Std.', change7d: '7 Tage', realizedPnl: 'Realisierte P&L',
  unpricedSales_one: '{{count}} Verkauf ohne Kostenbasis', unpricedSales_other: '{{count}} Verkäufe ohne Kostenbasis',
  dataHealthy: 'Daten vollständig',
  needsReview_one: '{{count}} zu prüfen', needsReview_other: '{{count}} zu prüfen',
  noAllocation: 'Noch keine Verteilung', noAllocationText: 'Füge einen Account oder eine manuelle Position hinzu.',
  noHoldings: 'Noch keine Positionen', noHoldingsText: 'Verbinde Steam oder erfasse den ersten Erwerb manuell.',
  noActivity: 'Noch keine Aktivität', noActivityText: 'Käufe, Trades und Korrekturen erscheinen hier.',
  deposits: 'Einzahlungen', livePortfolio: 'Live-Portfolio · Preise behalten Quelle und Konfidenz.',

  inventoryTitle: 'Inventar',
  inventorySubtitle_one: '{{count}} Position in {{accounts}} Account.',
  inventorySubtitle_other: '{{count}} Positionen in {{accounts}} Accounts.',
  search: 'Nach Item, Kollektion oder Account suchen…', allTypes: 'Alle Typen', manualAcquisition: 'Manueller Erwerb',
  colItem: 'Item', colLocation: 'Account / Ort', colAcquired: 'Erworben', colCost: 'Kostenbasis', colValue: 'Aktueller Wert', colPnl: 'P&L', colStatus: 'Status',
  noProvider: 'keine Quelle', noMatch: 'Keine passenden Positionen', noMatchText: 'Verbinde einen Account, importiere eine Tabelle oder erfasse einen Erwerb manuell.',
  fieldAccount: 'Account', fieldItem: 'Market-Hash-Name', fieldQuantity: 'Anzahl', fieldTotal: 'Gesamt ({{currency}})', fieldDate: 'Datum',
  amountRequired: 'Gib einen Betrag größer als null ein.', quantityRequired: 'Gib eine Anzahl von mindestens 1 ein.', pickAccount: 'Wähle einen Account.',

  accountsTitle: 'Steam-Accounts', accountsSubtitle: 'Eigene Accounts speichern ihre Sitzung verschlüsselt lokal. Watch-Accounts nutzen nur das öffentliche Inventar.',
  connectOwn: 'Eigenen Account verbinden', qrHint: 'Mit Steam Mobile scannen. Counterfolio sieht und speichert dein Passwort nie.',
  scanAndApprove: 'Scannen und bestätigen', qrHowTo: 'Steam Mobile öffnen → Schild-Symbol → QR scannen. Dieser Code läuft automatisch ab.', startQr: 'Sicheren QR-Login starten',
  addWatch: 'Öffentlichen Watch-Account hinzufügen', watchHint: 'Verfolge jedes öffentliche CS2-Inventar ohne Anmeldung.',
  steamId: 'SteamID64', displayNameOptional: 'Anzeigename (optional)', lastSync: 'Letzter Sync {{date}}', noAccounts: 'Keine Steam-Accounts',
  noAccountsText: 'Verbinde deinen eigenen Account sicher oder füge eine öffentliche SteamID64 hinzu.',
  privateConnector: 'Experimenteller privater Connector', privateConnectorText: 'Markthistorie und Storage Units nutzen deine Steam-Sitzung. Counterfolio fragt nie nach Passwort oder Steam-Guard-Code und kauft, verkauft oder handelt nie.',
  qrExpired: 'QR-Login abgelaufen. Bitte erneut versuchen.', removeAccountConfirm: '{{name}} entfernen?',
  removeAccountBody: 'Positionen, Historie und die gespeicherte Sitzung werden von diesem PC gelöscht. Das lässt sich nicht rückgängig machen.', removeConfirm: 'Account entfernen',

  portfoliosTitle: 'Portfolios', portfoliosSubtitle: 'Virtuelle Ansichten dürfen sich überschneiden; die Gesamtsumme zählt jedes Asset trotzdem nur einmal.',
  newPortfolio: 'Neues Portfolio', create: 'Anlegen', portfolioName: 'Name', categoryRule: 'Optionale Kategorie-Regel', manualOnly: 'Nur manuelle Zuordnung',
  noPortfolios: 'Noch keine Portfolios', noPortfoliosText: 'Erstelle manuelle oder regelbasierte Ansichten für Investments, Kollektionen, Accounts oder Strategien.',

  plannerTitle: 'Nur-lese Trade-Planer', plannerSubtitle: 'Vergleiche beide Seiten, Gebühren und Cash. Es wird nie etwas an Steam gesendet.',
  newPlan: 'Neu', savePlan: 'Plan speichern', planName: 'Planname', targetRoi: 'Ziel-ROI %', projectedRoi: '{{value}}% erwarteter ROI',
  youGive: 'Du gibst', youReceive: 'Du erhältst', cashGive: 'Cash den du gibst', cashReceive: 'Cash den du erhältst', fees: 'Gebühren',
  fairValueDiff: 'Differenz im Fair Value', fairValueDiffHint: 'Erhalten minus Geben und Gebühren', savedPlans: 'Gespeicherte Pläne',
  searchHolding: 'Inventar durchsuchen…', emptySide: 'Diese Seite ist leer', emptySideText: 'Wähle Positionen, um das Trade-Szenario zu bauen.',
  noSearchResult: 'Keine Position passt zur Suche.', addToSide: '{{name}} zu dieser Seite hinzufügen', notes: 'Notizen', untitledTrade: 'Unbenannter Trade', deletePlanConfirm: 'Diesen Plan löschen?',

  reviewTitle: 'Prüfliste', reviewSubtitle: 'Counterfolio erfindet nie stillschweigend Eigentumsereignisse. Mehrdeutige Änderungen bleiben hier sichtbar.',
  resolve: 'Bestätigen', ignore: 'Ignorieren', confidence: '{{value}}% Konfidenz', everythingReconciled: 'Alles abgestimmt', everythingReconciledText: 'Keine Inventarbewegungen oder fehlenden Kostendaten müssen geprüft werden.',

  settingsTitle: 'Einstellungen & Daten', settingsSubtitle: 'Alles bleibt auf diesem PC. Exporte und Backups enthalten niemals verschlüsselte Secrets.',
  experience: 'Bedienung', experienceHint: 'Sprache, Währung und Windows-Verhalten.', language: 'Sprache', currency: 'Währung', startWithWindows: 'Mit Windows starten',
  saveSettings: 'Einstellungen speichern', providerKeys: 'Preisquellen-Keys', providerKeysHint: 'Mit Windows-DPAPI verschlüsselt. Leer lassen, um den bestehenden Wert zu behalten.',
  csfloatKey: 'CSFloat API Key', priceEmpireKey: 'PriceEmpire API Key', encryptedLocally: 'Lokal verschlüsselt', storeSecurely: 'Sicher speichern',
  keyStored: 'Ein Key ist gespeichert', keyMissing: 'Kein Key gespeichert', clearKey: 'Key entfernen',
  syncSection: 'Sync-Intervalle', syncSectionHint: 'Wie oft Counterfolio mit Steam und den Preisanbietern spricht. Preis-Batches laufen nach Wert durch das Inventar.',
  publicSync: 'Öffentliches Inventar', privateSync: 'Private Historie', priceSync: 'Preise', storageSync: 'Storage Units',
  batchSize: 'Positionen pro Preis-Batch', providerPriority: 'Reihenfolge der Preisquellen', providerOrderHint: 'Frühere Quellen gewinnen, wenn mehrere dasselbe Item anbieten.',
  dataSection: 'Import, Export & Backup', dataHint: 'Excel ist ein Snapshot; ein SQLite-Backup erhält die vollständige lokale Historie.',
  exportXlsx: 'XLSX exportieren', exportJson: 'JSON exportieren', importFile: 'CSV/XLSX importieren', createBackup: 'Backup erstellen', restoreBackup: 'Backup einspielen',
  restoreStaged: 'Restore vorgemerkt — Counterfolio neu starten zum Anwenden',
  demoSection: 'Demo-Arbeitsbereich', demoHint: 'Füllt lokal einen klar erkennbaren Demo-Datensatz, nur wenn noch kein Account existiert.', loadDemo: 'Demo-Daten laden',
  saved: 'Gespeichert', exported: 'Exportiert nach {{path}}',
  imported_one: '{{count}} Zeile importiert', imported_other: '{{count}} Zeilen importiert',
  importSkipped_one: '{{count}} Zeile übersprungen', importSkipped_other: '{{count}} Zeilen übersprungen',
  synced: 'Sync abgeschlossen'
};

void i18n.use(initReactI18next).init({
  fallbackLng: 'en', interpolation: { escapeValue: false },
  resources: { en: { translation: en }, de: { translation: de } }
});

export default i18n;
