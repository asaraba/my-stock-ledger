export const DEFAULT_SECTORS = [
  'IT/기술',
  '반도체',
  '금융',
  '헬스케어',
  '소비재',
  '에너지',
  'ETF',
  '기타',
] as const;

export type DefaultSector = (typeof DEFAULT_SECTORS)[number];

export type TransactionType = 'BUY' | 'SELL';

export type Currency = 'KRW' | 'USD';

export type CurrencyFilter = 'ALL' | Currency;

export interface Transaction {
  id: string;
  ticker: string;
  sector: string;
  type: TransactionType;
  date: string; // YYYY-MM-DD
  price: number;
  quantity: number;
  currency: Currency;
  memo: string;
  createdAt: number;
}

export interface TransactionWithPnL extends Transaction {
  totalAmount: number;
  pnlKind: 'REALIZED' | 'UNREALIZED' | 'CLOSED';
  pnlAmount: number | null;
  pnlRate: number | null;
  remainingQuantity: number | null; // 매수 건 중 미매도 잔여 수량
  referenceUnitPrice: number | null; // 매도 시 당시 평단가, 매수 시 현재가
}

export type CurrentPriceMap = Record<string, number>;

export interface PortfolioPosition {
  key: string; // `${currency}::${normalizedTicker}`
  ticker: string;
  sector: string;
  currency: Currency;
  quantity: number;
  avgBuyPrice: number;
  totalCost: number;
  realizedPnL: number;
  currentPrice: number | null;
  marketValue: number | null;
  unrealizedPnL: number | null;
  returnRate: number | null;
  weight: number; // 동일 통화 그룹 내 비중 (%)
}

export interface CurrencySummary {
  currency: Currency;
  totalCost: number;
  totalMarketValue: number | null;
  totalUnrealizedPnL: number | null;
  totalReturnRate: number | null;
  totalRealizedPnL: number;
  holdingCount: number;
  pricedCount: number;
  sectorCount: number;
}

export interface SectorAllocation {
  sector: string;
  amount: number;
  weight: number;
  count: number;
}

export type SortField = 'amount' | 'returnRate' | 'weight' | 'ticker';

export type SortDirection = 'asc' | 'desc';
