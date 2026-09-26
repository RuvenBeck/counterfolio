export type AccountKind = 'own' | 'watch';
export type SyncStatus = 'idle' | 'syncing' | 'ok' | 'warning' | 'error';
export type AssetStatus = 'active' | 'missing_review' | 'departed';
export type LedgerEventType =
  | 'market_purchase' | 'market_sale' | 'trade' | 'drop' | 'gift'
  | 'case_opening' | 'trade_up' | 'transfer' | 'storage_move' | 'manual' | 'correction';
export type PriceQuality = 'live' | 'stale' | 'historical' | 'estimated-current-fallback' | 'manual';

export interface SteamAccount {
  id: string;
  steamId: string;
  displayName: string;
  kind: AccountKind;
  avatarUrl?: string;
  privateConnectorEnabled: boolean;
  lastSyncAt?: string;
  status: SyncStatus;
  itemCount: number;
  valueMinor: number;
}

export interface Holding {
  id: string;
  accountId: string;
  accountName: string;
  steamAssetId?: string;
  marketHashName: string;
  displayName: string;
  iconUrl?: string;
  category: string;
  collection?: string;
  rarity?: string;
  location: string;
  quantity: number;
  /** Whether Steam currently allows this item to be traded or sold. Undefined when the
   *  connector did not report it (Game Coordinator sourced assets). */
  tradable?: boolean;
  floatValue?: number;
  paintSeed?: number;
  tradableAfter?: string;
  acquiredAt?: string;
  acquisitionSource: string;
  /** TOTAL acquisition cost of the whole holding, never the per-unit cost. Pair it with `currentValueMinor * quantity`. */
  costBasisMinor: number;
  fairValueAtAcquisitionMinor: number;
  /** How `fairValueAtAcquisitionMinor` was derived: a historical quote, the current one, or the cost basis. */
  fairValueQuality: PriceQuality;
  /** Price of a SINGLE unit, in minor units. Multiply by `quantity` before comparing against `costBasisMinor`. */
  currentValueMinor: number;
  currency: string;
  priceProvider?: string;
  priceQuality?: PriceQuality;
  status: AssetStatus;
  tags: string[];
}

export interface DashboardData {
  currency: string;
  totalValueMinor: number;
  costBasisMinor: number;
  unrealizedPnlMinor: number;
  realizedPnlMinor: number;
  /** Sales left out of `realizedPnlMinor` because no cost basis could be resolved for the departing item. */
  realizedUnpricedCount: number;
  coveragePercent: number;
  change24hPercent: number;
  change7dPercent: number;
  holdingsCount: number;
  issuesCount: number;
  timeline: Array<{ at: string; valueMinor: number; depositsMinor: number; pnlMinor: number }>;
  allocation: Array<{ name: string; valueMinor: number; color: string }>;
  movers: Array<{ name: string; changePercent: number; valueMinor: number }>;
  activity: Array<{ id: string; type: LedgerEventType; title: string; at: string; valueMinor: number }>;
}

export interface Portfolio {
  id: string;
  name: string;
  description: string;
  color: string;
  rules: PortfolioRule[];
  manualAssetIds: string[];
  valueMinor: number;
  costBasisMinor: number;
  itemCount: number;
  priceProvider?: string;
}

/** What a caller supplies to create or update a portfolio. The id is optional: a new one is generated. */
export type PortfolioInput = Omit<Portfolio, 'id' | 'valueMinor' | 'costBasisMinor' | 'itemCount'> & { id?: string };

export interface PortfolioRule {
  field: 'account' | 'location' | 'category' | 'collection' | 'tag' | 'source' | 'acquiredAfter' | 'minValue';
  operator: 'equals' | 'contains' | 'after' | 'gte';
  value: string | number;
}

export interface TradePlanSideItem {
  holdingId?: string;
  name: string;
  valueMinor: number;
  quantity: number;
}

export interface TradePlan {
  id: string;
  name: string;
  give: TradePlanSideItem[];
  receive: TradePlanSideItem[];
  cashGiveMinor: number;
  cashReceiveMinor: number;
  feeMinor: number;
  targetRoiPercent: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReconciliationIssue {
  id: string;
  accountId?: string;
  assetId?: string;
  kind: string;
  title: string;
  detail: string;
  confidence: number;
  status: 'open' | 'resolved' | 'ignored';
  createdAt: string;
}

export interface AppSettings {
  language: 'de' | 'en';
  currency: string;
  startWithWindows: boolean;
  publicSyncMinutes: number;
  privateSyncMinutes: number;
  priceSyncMinutes: number;
  storageSyncHours: number;
  providerPriority: string[];
  privateConnectorAcknowledged: boolean;
  /**
   * Items are priced in batches ranked by staleness, so the whole inventory keeps getting
   * covered: never-quoted items first, most valuable first, then the ones that have gone
   * longest without a refresh.
   */
  pricingBatchSize: number;
}

export interface ManualLedgerInput {
  accountId: string;
  type: LedgerEventType;
  marketHashName: string;
  quantity: number;
  occurredAt: string;
  /** TOTAL amount for the whole event, not per unit — a 120-case acquisition for EUR 145.00 passes 14500. */
  amountMinor: number;
  currency: string;
  note?: string;
}

export interface SyncResult {
  accountId: string;
  added: number;
  updated: number;
  missing: number;
  total: number;
  completedAt: string;
  warnings: string[];
}

export interface ExportResult { path?: string; canceled: boolean; error?: string }
export interface ImportResult { imported: number; issues: number; canceled: boolean; problems: string[] }

export interface AppApi {
  dashboard: () => Promise<DashboardData>;
  listAccounts: () => Promise<SteamAccount[]>;
  addWatchAccount: (steamId: string, displayName?: string) => Promise<SteamAccount>;
  removeAccount: (id: string) => Promise<void>;
  syncAccount: (id: string) => Promise<SyncResult>;
  /** Prices one batch of the inventory, most valuable items first. */
  syncPrices: () => Promise<{ requested: number; priced: number; warnings: string[] }>;
  /** Fills missing item images from the public Steam market page. Keyless, but one page read per item. */
  fetchIcons: () => Promise<{ requested: number; resolved: number; remaining: number; warnings: string[] }>;
  /** Private market/inventory history and storage units for every connected own account. */
  syncPrivateAndStorage: () => Promise<string[]>;
  beginQrLogin: () => Promise<{ sessionId: string; qrUrl: string }>;
  pollQrLogin: (sessionId: string) => Promise<{ status: 'pending' | 'approved' | 'expired'; account?: SteamAccount }>;
  listHoldings: () => Promise<Holding[]>;
  addManualEvent: (input: ManualLedgerInput) => Promise<void>;
  listPortfolios: () => Promise<Portfolio[]>;
  savePortfolio: (portfolio: PortfolioInput) => Promise<Portfolio>;
  deletePortfolio: (id: string) => Promise<void>;
  listTradePlans: () => Promise<TradePlan[]>;
  saveTradePlan: (plan: TradePlan) => Promise<TradePlan>;
  deleteTradePlan: (id: string) => Promise<void>;
  listIssues: () => Promise<ReconciliationIssue[]>;
  resolveIssue: (id: string, status: 'resolved' | 'ignored') => Promise<void>;
  getSettings: () => Promise<AppSettings>;
  updateSettings: (settings: AppSettings) => Promise<AppSettings>;
  setSecret: (key: 'csfloat' | 'priceempire', value: string) => Promise<void>;
  hasSecret: (key: 'csfloat' | 'priceempire') => Promise<boolean>;
  clearSecret: (key: 'csfloat' | 'priceempire') => Promise<void>;
  exportXlsx: () => Promise<ExportResult>;
  exportJson: () => Promise<ExportResult>;
  importFile: () => Promise<ImportResult>;
  backup: () => Promise<ExportResult>;
  restore: () => Promise<ExportResult>;
  seedDemo: () => Promise<void>;
}
