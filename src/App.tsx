import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Database,
  Download,
  Edit3,
  Layers,
  LayoutDashboard,
  Menu,
  PieChart as PieChartIcon,
  Table2,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { MarketIndicesPanel } from './components/MarketIndicesPanel';
import { PortfolioTable } from './components/PortfolioTable';
import { TransactionForm, type TransactionFormValues } from './components/TransactionForm';
import { TransactionProfitCard } from './components/TransactionProfitCard';
import type {
  Currency,
  CurrencyFilter,
  CurrentPriceMap,
  PortfolioPosition,
  SortDirection,
  SortField,
  Transaction,
} from './types/stock';
import {
  fetchMarketIndices,
  fetchPortfolioQuotes,
  MARKET_INDICES,
  type IndexTimeframe,
  type LiveQuoteResult,
  type MarketIndexQuote,
} from './utils/marketData';
import {
  calculatePortfolio,
  calculateSectorAllocations,
  calculateTransactionsWithPnL,
  calculateUnifiedWeights,
  convertToKrw,
  createSampleTransactions,
  exportTransactionsToCsv,
  formatCurrency,
  formatNumber,
  importTransactionsFromCsv,
  sortPositions,
  summarizeByCurrency,
  validateTransactionSequence,
} from './utils/portfolio';

const TRANSACTIONS_STORAGE_KEY = 'stock_ledger_transactions_v1';
const CURRENT_PRICES_STORAGE_KEY = 'stock_ledger_current_prices_v1';
const AUTO_REFRESH_STORAGE_KEY = 'stock_ledger_auto_refresh_v1';
const FX_RATE_STORAGE_KEY = 'stock_ledger_fx_rate_v1';
const MANUAL_INDICES_STORAGE_KEY = 'stock_ledger_manual_indices_v1';
const AUTO_REFRESH_SECONDS = 5 * 60; // 보유 종목 시세 5분 자동 갱신 (주요 시장 지수는 수동 클릭 전용)

const SECTOR_COLORS = [
  '#4f46e5',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
  '#14b8a6',
  '#64748b',
];

type NavMenuKey = 'dashboard' | 'portfolio' | 'ledger' | 'sector' | 'indices';

const NAV_ITEMS: Array<{
  key: NavMenuKey;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'dashboard', label: '전체 대시보드', desc: '요약 · 표 · 시장 지수', icon: LayoutDashboard },
  { key: 'portfolio', label: '보유 포트폴리오', desc: '실시간 시세 · 수익률', icon: Table2 },
  { key: 'ledger', label: '거래 입력 · 장부', desc: '매수/매도 기록 관리', icon: BookOpen },
  { key: 'sector', label: '섹터별 비중', desc: '분야 분산 현황 차트', icon: PieChartIcon },
  { key: 'indices', label: '주요 시장 지수', desc: '코스피·코스닥·나스닥·다우', icon: Activity },
];

function createInitialIndices(): MarketIndexQuote[] {
  return MARKET_INDICES.map((def) => ({
    ...def,
    timeframe: 'day',
    price: null,
    previousClose: null,
    change: null,
    changePercent: null,
    dayHigh: null,
    dayLow: null,
    tradedAtLabel: null,
    candles: [],
  }));
}

interface StoredManualIndices {
  timeframe: IndexTimeframe;
  indices: MarketIndexQuote[];
  usdKrwRate: number | null;
  fetchedAt: number | null;
}

function loadStoredManualIndices(): StoredManualIndices {
  try {
    const raw = localStorage.getItem(MANUAL_INDICES_STORAGE_KEY);
    if (!raw) {
      return {
        timeframe: 'day',
        indices: createInitialIndices(),
        usdKrwRate: null,
        fetchedAt: null,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredManualIndices>;
    return {
      timeframe:
        parsed.timeframe === 'day' ||
        parsed.timeframe === 'week' ||
        parsed.timeframe === 'month' ||
        parsed.timeframe === 'year'
          ? parsed.timeframe
          : 'day',
      indices: Array.isArray(parsed.indices) && parsed.indices.length === 4
        ? parsed.indices
        : createInitialIndices(),
      usdKrwRate: typeof parsed.usdKrwRate === 'number' ? parsed.usdKrwRate : null,
      fetchedAt: typeof parsed.fetchedAt === 'number' ? parsed.fetchedAt : null,
    };
  } catch {
    return {
      timeframe: 'day',
      indices: createInitialIndices(),
      usdKrwRate: null,
      fetchedAt: null,
    };
  }
}

function loadStoredTransactions(): Transaction[] {
  try {
    const raw = localStorage.getItem(TRANSACTIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Transaction[]) : [];
  } catch {
    return [];
  }
}

function loadStoredPrices(): CurrentPriceMap {
  try {
    const raw = localStorage.getItem(CURRENT_PRICES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as CurrentPriceMap) : {};
  } catch {
    return {};
  }
}

function loadAutoRefreshPreference(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_REFRESH_STORAGE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

function loadStoredFxRate(): number | null {
  try {
    const raw = localStorage.getItem(FX_RATE_STORAGE_KEY);
    if (!raw) return null;
    const val = Number(raw);
    return Number.isFinite(val) && val > 0 ? val : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [transactions, setTransactions] = useState<Transaction[]>(loadStoredTransactions);
  const [currentPrices, setCurrentPrices] = useState<CurrentPriceMap>(loadStoredPrices);
  const [currencyFilter, setCurrencyFilter] = useState<CurrencyFilter>('ALL');

  const [activeMenu, setActiveMenu] = useState<NavMenuKey>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState<boolean>(
    loadAutoRefreshPreference,
  );
  const [usdKrwRate, setUsdKrwRate] = useState<number | null>(loadStoredFxRate);
  const [liveQuotes, setLiveQuotes] = useState<Record<string, LiveQuoteResult>>({});
  const [quoteErrors, setQuoteErrors] = useState<Record<string, string>>({});
  const [isRefreshingQuotes, setIsRefreshingQuotes] = useState(false);
  const [lastQuoteSyncAt, setLastQuoteSyncAt] = useState<number | null>(null);

  const initialManualIndices = useMemo(() => loadStoredManualIndices(), []);
  const [indexTimeframe, setIndexTimeframe] = useState<IndexTimeframe>(
    initialManualIndices.timeframe,
  );
  const [marketIndices, setMarketIndices] = useState<MarketIndexQuote[]>(
    initialManualIndices.indices,
  );
  const [indexUsdKrwRate, setIndexUsdKrwRate] = useState<number | null>(
    initialManualIndices.usdKrwRate,
  );
  const [isRefreshingIndices, setIsRefreshingIndices] = useState(false);
  const [lastIndexSyncAt, setLastIndexSyncAt] = useState<number | null>(
    initialManualIndices.fetchedAt,
  );

  const [secondsUntilRefresh, setSecondsUntilRefresh] = useState<number>(AUTO_REFRESH_SECONDS);

  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [sectorFilter, setSectorFilter] = useState<string>('ALL');
  const [sortField, setSortField] = useState<SortField>('amount');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [historyFilterCurrency, setHistoryFilterCurrency] = useState<'ALL' | Currency>('ALL');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const isFetchingQuotesRef = useRef(false);
  const isFetchingIndicesRef = useRef(false);
  const lastFetchedSignatureRef = useRef<string>('');
  const nextRefreshAtRef = useRef<number>(Date.now() + AUTO_REFRESH_SECONDS * 1000);
  const allPositionsRef = useRef<PortfolioPosition[]>([]);

  // 거래 내역, 현재가, 자동 갱신 설정, 환율 localStorage 저장
  useEffect(() => {
    try {
      localStorage.setItem(TRANSACTIONS_STORAGE_KEY, JSON.stringify(transactions));
    } catch {
      // 스토리지 용량 제한 등 예외 무시
    }
  }, [transactions]);

  useEffect(() => {
    try {
      localStorage.setItem(CURRENT_PRICES_STORAGE_KEY, JSON.stringify(currentPrices));
    } catch {
      // 스토리지 예외 무시
    }
  }, [currentPrices]);

  useEffect(() => {
    try {
      localStorage.setItem(AUTO_REFRESH_STORAGE_KEY, String(autoRefreshEnabled));
    } catch {
      // 스토리지 예외 무시
    }
  }, [autoRefreshEnabled]);

  useEffect(() => {
    try {
      if (usdKrwRate && usdKrwRate > 0) {
        localStorage.setItem(FX_RATE_STORAGE_KEY, String(usdKrwRate));
      }
    } catch {
      // 스토리지 예외 무시
    }
  }, [usdKrwRate]);

  // 전체 포지션 계산
  const allPositions = useMemo(
    () => calculatePortfolio(transactions, currentPrices),
    [transactions, currentPrices],
  );

  useEffect(() => {
    allPositionsRef.current = allPositions;
  }, [allPositions]);

  const positionsSignature = useMemo(
    () =>
      allPositions
        .map((p) => p.key)
        .sort()
        .join('|'),
    [allPositions],
  );

  const refreshQuotes = useCallback(async (targetPositions: PortfolioPosition[]) => {
    if (targetPositions.length === 0 || isFetchingQuotesRef.current) {
      return;
    }

    isFetchingQuotesRef.current = true;
    setIsRefreshingQuotes(true);
    try {
      const result = await fetchPortfolioQuotes(targetPositions);
      if (Object.keys(result.prices).length > 0) {
        setCurrentPrices((prev) => ({
          ...prev,
          ...result.prices,
        }));
      }
      if (result.usdKrwRate !== null) {
        setUsdKrwRate(result.usdKrwRate);
      }
      setLiveQuotes(result.quotes);
      setQuoteErrors(result.errors);
      setLastQuoteSyncAt(result.fetchedAt);
      nextRefreshAtRef.current = Date.now() + AUTO_REFRESH_SECONDS * 1000;
      setSecondsUntilRefresh(AUTO_REFRESH_SECONDS);
    } finally {
      isFetchingQuotesRef.current = false;
      setIsRefreshingQuotes(false);
    }
  }, []);

  const refreshIndices = useCallback(async (tf: IndexTimeframe) => {
    if (isFetchingIndicesRef.current) {
      return;
    }

    isFetchingIndicesRef.current = true;
    setIsRefreshingIndices(true);
    try {
      const result = await fetchMarketIndices(tf);
      setMarketIndices(result.indices);
      if (result.usdKrwRate !== null) {
        setIndexUsdKrwRate(result.usdKrwRate);
        setUsdKrwRate(result.usdKrwRate);
      }
      setLastIndexSyncAt(result.fetchedAt);
      try {
        localStorage.setItem(
          MANUAL_INDICES_STORAGE_KEY,
          JSON.stringify({
            timeframe: tf,
            indices: result.indices,
            usdKrwRate: result.usdKrwRate,
            fetchedAt: result.fetchedAt,
          }),
        );
      } catch {
        // 스토리지 예외 무시
      }
    } finally {
      isFetchingIndicesRef.current = false;
      setIsRefreshingIndices(false);
    }
  }, []);

  // 주요 시장 지수는 사용자가 버튼을 클릭했을 때만 수동 갱신 (자동 호출 없음)
  const handleSelectTimeframe = useCallback(
    (tf: IndexTimeframe) => {
      setIndexTimeframe(tf);
      void refreshIndices(tf);
    },
    [refreshIndices],
  );

  // 보유 종목 변경 또는 자동 갱신 활성화 시 보유 종목 시세 즉시 조회
  useEffect(() => {
    if (!autoRefreshEnabled || !positionsSignature) {
      if (!positionsSignature) {
        lastFetchedSignatureRef.current = '';
      }
      return;
    }

    if (lastFetchedSignatureRef.current !== positionsSignature) {
      lastFetchedSignatureRef.current = positionsSignature;
      void refreshQuotes(allPositionsRef.current);
    }
  }, [autoRefreshEnabled, positionsSignature, refreshQuotes]);

  // 5분(300초) 주기 카운트다운 및 보유 종목 시세 자동 업데이트 (주요 시장 지수는 버튼 클릭 시에만 수동 갱신)
  useEffect(() => {
    if (!autoRefreshEnabled || allPositions.length === 0) {
      return;
    }

    const timerId = window.setInterval(() => {
      const remaining = Math.max(
        0,
        Math.ceil((nextRefreshAtRef.current - Date.now()) / 1000),
      );
      setSecondsUntilRefresh(remaining);

      if (remaining === 0) {
        nextRefreshAtRef.current = Date.now() + AUTO_REFRESH_SECONDS * 1000;
        setSecondsUntilRefresh(AUTO_REFRESH_SECONDS);
        if (allPositionsRef.current.length > 0) {
          void refreshQuotes(allPositionsRef.current);
        }
      }
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [autoRefreshEnabled, allPositions.length, refreshQuotes]);

  const krwSummary = useMemo(
    () => summarizeByCurrency(allPositions, 'KRW'),
    [allPositions],
  );

  const usdSummary = useMemo(
    () => summarizeByCurrency(allPositions, 'USD'),
    [allPositions],
  );

  const unifiedWeights = useMemo(
    () => calculateUnifiedWeights(allPositions, usdKrwRate),
    [allPositions, usdKrwRate],
  );

  const scopedPositions = useMemo(
    () =>
      currencyFilter === 'ALL'
        ? allPositions
        : allPositions.filter((pos) => pos.currency === currencyFilter),
    [allPositions, currencyFilter],
  );

  const availableSectors = useMemo(
    () =>
      Array.from(new Set(scopedPositions.map((p) => p.sector))).sort((a, b) =>
        a.localeCompare(b, 'ko'),
      ),
    [scopedPositions],
  );

  useEffect(() => {
    if (sectorFilter !== 'ALL' && !availableSectors.includes(sectorFilter)) {
      setSectorFilter('ALL');
    }
  }, [availableSectors, sectorFilter]);

  const filteredSortedPositions = useMemo(() => {
    const filtered =
      sectorFilter === 'ALL'
        ? scopedPositions
        : scopedPositions.filter((p) => p.sector === sectorFilter);
    return sortPositions(
      filtered,
      sortField,
      sortDirection,
      currencyFilter,
      usdKrwRate,
      currencyFilter === 'ALL' ? unifiedWeights : undefined,
    );
  }, [
    scopedPositions,
    sectorFilter,
    sortField,
    sortDirection,
    currencyFilter,
    usdKrwRate,
    unifiedWeights,
  ]);

  const sectorAllocations = useMemo(
    () => calculateSectorAllocations(allPositions, currencyFilter, usdKrwRate),
    [allPositions, currencyFilter, usdKrwRate],
  );

  // 상단 요약 카드 수치 계산 (통합 보기 vs 단일 통화 보기)
  const summaryDisplay = useMemo(() => {
    if (currencyFilter === 'KRW' || currencyFilter === 'USD') {
      const s = currencyFilter === 'KRW' ? krwSummary : usdSummary;
      return {
        mode: currencyFilter,
        costText: formatCurrency(s.totalCost, s.currency),
        realizedText: `누적 실현손익: ${s.totalRealizedPnL >= 0 ? '+' : ''}${formatCurrency(s.totalRealizedPnL, s.currency)}`,
        marketValueText:
          s.totalMarketValue !== null
            ? formatCurrency(s.totalMarketValue, s.currency)
            : '현재가 미입력',
        pricedCaption:
          s.holdingCount > 0
            ? `현재가 ${s.pricedCount}/${s.holdingCount}종목 반영`
            : '보유 종목 없음',
        pnlValue: s.totalUnrealizedPnL,
        pnlText:
          s.totalUnrealizedPnL !== null
            ? `${s.totalUnrealizedPnL > 0 ? '+' : ''}${formatCurrency(s.totalUnrealizedPnL, s.currency)}`
            : null,
        returnRate: s.totalReturnRate,
        holdingCount: s.holdingCount,
        sectorCount: s.sectorCount,
        subBreakdownCost: null as string | null,
        subBreakdownEval: null as string | null,
        subBreakdownPnl: null as string | null,
      };
    }

    const totalHoldings = krwSummary.holdingCount + usdSummary.holdingCount;
    const totalPriced = krwSummary.pricedCount + usdSummary.pricedCount;
    const totalSectors = new Set(allPositions.map((p) => p.sector)).size;

    const hasKrw = krwSummary.holdingCount > 0;
    const hasUsd = usdSummary.holdingCount > 0;
    const canConvertUsd = !hasUsd || (usdKrwRate !== null && usdKrwRate > 0);

    const totalCostKrw = canConvertUsd
      ? krwSummary.totalCost + (convertToKrw(usdSummary.totalCost, 'USD', usdKrwRate) ?? 0)
      : null;

    const hasAnyPriced = totalPriced > 0;
    const krwEval = krwSummary.totalMarketValue ?? krwSummary.totalCost;
    const usdEval = usdSummary.totalMarketValue ?? usdSummary.totalCost;
    const totalEvalKrw =
      hasAnyPriced && canConvertUsd
        ? krwEval + (convertToKrw(usdEval, 'USD', usdKrwRate) ?? 0)
        : null;

    const totalPnlKrw =
      totalEvalKrw !== null && totalCostKrw !== null ? totalEvalKrw - totalCostKrw : null;
    const totalReturnRate =
      totalPnlKrw !== null && totalCostKrw !== null && totalCostKrw > 0
        ? (totalPnlKrw / totalCostKrw) * 100
        : null;

    const costParts: string[] = [];
    if (hasKrw) costParts.push(`KRW ${formatCurrency(krwSummary.totalCost, 'KRW')}`);
    if (hasUsd) costParts.push(`USD ${formatCurrency(usdSummary.totalCost, 'USD')}`);

    const evalParts: string[] = [];
    if (hasKrw && krwSummary.totalMarketValue !== null) {
      evalParts.push(`KRW ${formatCurrency(krwSummary.totalMarketValue, 'KRW')}`);
    }
    if (hasUsd && usdSummary.totalMarketValue !== null) {
      evalParts.push(`USD ${formatCurrency(usdSummary.totalMarketValue, 'USD')}`);
    }

    const pnlParts: string[] = [];
    if (hasKrw && krwSummary.totalUnrealizedPnL !== null) {
      pnlParts.push(
        `KRW ${krwSummary.totalUnrealizedPnL >= 0 ? '+' : ''}${formatCurrency(krwSummary.totalUnrealizedPnL, 'KRW')}`,
      );
    }
    if (hasUsd && usdSummary.totalUnrealizedPnL !== null) {
      pnlParts.push(
        `USD ${usdSummary.totalUnrealizedPnL >= 0 ? '+' : ''}${formatCurrency(usdSummary.totalUnrealizedPnL, 'USD')}`,
      );
    }

    return {
      mode: 'ALL' as const,
      costText:
        totalCostKrw !== null
          ? formatCurrency(totalCostKrw, 'KRW')
          : hasUsd && !hasKrw
            ? formatCurrency(usdSummary.totalCost, 'USD')
            : '환율 조회 중...',
      realizedText: costParts.length > 0 ? costParts.join(' · ') : '보유 종목 없음',
      marketValueText:
        totalEvalKrw !== null
          ? formatCurrency(totalEvalKrw, 'KRW')
          : hasAnyPriced
            ? '환율 조회 중...'
            : '현재가 미입력',
      pricedCaption:
        totalHoldings > 0
          ? `현재가 ${totalPriced}/${totalHoldings}종목 반영`
          : '보유 종목 없음',
      pnlValue: totalPnlKrw,
      pnlText:
        totalPnlKrw !== null
          ? `${totalPnlKrw > 0 ? '+' : ''}${formatCurrency(totalPnlKrw, 'KRW')}`
          : null,
      returnRate: totalReturnRate,
      holdingCount: totalHoldings,
      sectorCount: totalSectors,
      subBreakdownCost: costParts.length > 0 ? costParts.join(' · ') : null,
      subBreakdownEval: evalParts.length > 0 ? evalParts.join(' · ') : null,
      subBreakdownPnl: pnlParts.length > 0 ? pnlParts.join(' · ') : null,
    };
  }, [currencyFilter, krwSummary, usdSummary, allPositions, usdKrwRate]);

  // 거래 내역 목록 (최신순 + 건별 매매 손익 계산)
  const transactionsWithPnL = useMemo(
    () => calculateTransactionsWithPnL(transactions, currentPrices),
    [transactions, currentPrices],
  );

  const displayedTransactions = useMemo(() => {
    if (historyFilterCurrency === 'ALL') return transactionsWithPnL;
    return transactionsWithPnL.filter((tx) => tx.currency === historyFilterCurrency);
  }, [transactionsWithPnL, historyFilterCurrency]);

  const showBanner = (type: 'success' | 'error', message: string) => {
    setBanner({ type, message });
  };

  const handleSaveTransaction = (values: TransactionFormValues, editingId?: string) => {
    if (editingId) {
      setTransactions((prev) =>
        prev.map((tx) =>
          tx.id === editingId
            ? {
                ...tx,
                ...values,
              }
            : tx,
        ),
      );
      setEditingTransaction(null);
      showBanner('success', `${values.ticker} 거래 내역이 수정되었습니다.`);
    } else {
      const newTx: Transaction = {
        id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ...values,
        createdAt: Date.now(),
      };
      setTransactions((prev) => [...prev, newTx]);
      showBanner(
        'success',
        `${values.ticker} ${values.type === 'BUY' ? '매수' : '매도'} 내역이 추가되었습니다.`,
      );
    }
  };

  const handleDeleteTransaction = (targetTx: Transaction) => {
    const remaining = transactions.filter((tx) => tx.id !== targetTx.id);
    const validation = validateTransactionSequence(remaining);
    if (!validation.valid) {
      showBanner(
        'error',
        `삭제할 수 없습니다: ${validation.error ?? '이후 매도 거래의 보유 수량이 부족해집니다.'}`,
      );
      return;
    }

    setTransactions(remaining);
    if (editingTransaction?.id === targetTx.id) {
      setEditingTransaction(null);
    }
    showBanner('success', `${targetTx.ticker} (${targetTx.date}) 거래 내역을 삭제했습니다.`);
  };

  const handleCurrentPriceChange = (positionKey: string, price: number | null) => {
    setCurrentPrices((prev) => {
      const next = { ...prev };
      if (price === null) {
        delete next[positionKey];
      } else {
        next[positionKey] = price;
      }
      return next;
    });
  };

  const handleSortChange = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'ticker' ? 'asc' : 'desc');
    }
  };

  const handleLoadSampleData = () => {
    if (
      transactions.length > 0 &&
      !window.confirm('현재 저장된 거래 내역을 샘플 데이터로 교체하시겠습니까?')
    ) {
      return;
    }
    const samples = createSampleTransactions();
    lastFetchedSignatureRef.current = '';
    setCurrentPrices({});
    setTransactions(samples);
    setEditingTransaction(null);
    setCurrencyFilter('ALL');
    showBanner(
      'success',
      'KRW/USD 샘플 데이터를 불러왔으며 실시간 시장 현재가 및 환율을 조회하고 있습니다.',
    );
  };

  const handleExportCsv = () => {
    if (transactions.length === 0) {
      showBanner('error', '내보낼 거래 내역이 없습니다.');
      return;
    }
    const csv = exportTransactionsToCsv(transactions);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const today = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `stock-ledger-${today}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showBanner('success', '거래 내역을 CSV 파일로 내보냈습니다.');
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const result = importTransactionsFromCsv(text);
      if (result.error) {
        showBanner('error', result.error);
        return;
      }
      lastFetchedSignatureRef.current = '';
      setTransactions(result.transactions);
      setEditingTransaction(null);
      setCurrencyFilter('ALL');
      showBanner(
        'success',
        `CSV에서 ${result.transactions.length}건의 거래 내역을 불러왔습니다.`,
      );
    } catch {
      showBanner('error', 'CSV 파일을 읽는 중 오류가 발생했습니다.');
    }
  };

  const donutGradient = useMemo(() => {
    if (sectorAllocations.length === 0) return '#e2e8f0';
    let acc = 0;
    const segments = sectorAllocations.map((item, idx) => {
      const start = acc;
      const end = acc + item.weight;
      acc = end;
      const color = SECTOR_COLORS[idx % SECTOR_COLORS.length];
      return `${color} ${start.toFixed(2)}% ${end.toFixed(2)}%`;
    });
    return `conic-gradient(${segments.join(', ')})`;
  }, [sectorAllocations]);

  const pnlPositive = (summaryDisplay.pnlValue ?? 0) > 0;
  const pnlNegative = (summaryDisplay.pnlValue ?? 0) < 0;

  const showPortfolioSection = activeMenu === 'dashboard' || activeMenu === 'portfolio';
  const showSectorSection = activeMenu === 'dashboard' || activeMenu === 'sector';
  const showLedgerSection = activeMenu === 'dashboard' || activeMenu === 'ledger';
  const showSummaryCards = activeMenu !== 'indices';

  const formDefaultCurrency: Currency = currencyFilter === 'USD' ? 'USD' : 'KRW';

  const handleSelectMenu = (key: NavMenuKey) => {
    setActiveMenu(key);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-5">
        {/* 브랜드 타이틀 */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold leading-tight text-slate-900">주식 가계부</div>
              <div className="text-[11px] text-slate-500">포트폴리오 &amp; 지수</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="메뉴 닫기"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 보유 요약 배지 */}
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3">
          <div className="text-[11px] font-semibold text-slate-500">보유 현황</div>
          <div className="mt-1.5 grid grid-cols-2 gap-2 text-xs tabular-nums">
            <div className="rounded-lg bg-white px-2.5 py-1.5 shadow-sm">
              <div className="text-[10px] text-slate-400">KRW</div>
              <div className="font-bold text-slate-800">{krwSummary.holdingCount}종목</div>
            </div>
            <div className="rounded-lg bg-white px-2.5 py-1.5 shadow-sm">
              <div className="text-[10px] text-slate-400">USD</div>
              <div className="font-bold text-slate-800">{usdSummary.holdingCount}종목</div>
            </div>
          </div>
        </div>

        {/* 좌측 메뉴 리스트 */}
        <nav aria-label="주 메뉴" className="space-y-1">
          <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            메뉴
          </div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeMenu === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectMenu(item.key)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-slate-500'}`}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold">{item.label}</div>
                  <div
                    className={`truncate text-[10px] ${
                      active ? 'text-indigo-100' : 'text-slate-400'
                    }`}
                  >
                    {item.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      {/* 하단 데이터 관리 퀵 액션 */}
      <div className="space-y-2 border-t border-slate-100 pt-4">
        <div className="px-1 text-[11px] font-semibold text-slate-400">데이터 관리</div>
        <button
          type="button"
          onClick={handleLoadSampleData}
          className="flex w-full items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
        >
          <Database className="h-3.5 w-3.5 shrink-0" />
          샘플 데이터 불러오기
        </button>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            내보내기
          </button>
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" />
            불러오기
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* 숨겨진 CSV 파일 입력 */}
      <input
        ref={csvInputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={handleImportCsv}
        className="hidden"
      />

      {/* 데스크톱 고정 좌측 메뉴 사이드바 */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:block lg:h-screen lg:overflow-y-auto">
        {renderSidebarContent()}
      </aside>

      {/* 모바일/태블릿 드로어 좌측 메뉴 */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 w-64 max-w-[80vw] bg-white shadow-xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* 우측 메인 콘텐츠 영역 */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 상단 네비게이션 헤더 */}
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="좌측 메뉴 열기"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div>
                <h1 className="text-lg font-bold tracking-tight text-slate-900">
                  {NAV_ITEMS.find((item) => item.key === activeMenu)?.label ??
                    '주식 가계부 & 주요 시장 지수'}
                </h1>
                <p className="text-xs text-slate-500">
                  5분 주기 실시간 시세·지수·환율 반영 · 원화/달러 통합 및 소계 지원
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleLoadSampleData}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
              >
                <Database className="h-3.5 w-3.5" />
                샘플 데이터 불러오기
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                CSV 내보내기
              </button>

              <button
                type="button"
                onClick={() => csvInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Upload className="h-3.5 w-3.5" />
                CSV 불러오기
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 space-y-5 px-4 py-5 sm:px-6">
          {/* 상태 알림 배너 */}
          {banner && (
            <div
              role="status"
              className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium ${
                banner.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              <div className="flex items-center gap-2">
                {banner.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                )}
                <span>{banner.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="text-xs underline opacity-75 hover:opacity-100"
              >
                닫기
              </button>
            </div>
          )}

          {/* 통화 보기 필터 (전체 통합 / KRW / USD) */}
          {showSummaryCards && (
            <>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="inline-flex rounded-2xl border border-slate-200 bg-white p-1 shadow-sm">
                  {(
                    [
                      {
                        key: 'ALL',
                        label: '전체 (KRW · USD)',
                        count: krwSummary.holdingCount + usdSummary.holdingCount,
                      },
                      { key: 'KRW', label: 'KRW (원화)', count: krwSummary.holdingCount },
                      { key: 'USD', label: 'USD (달러)', count: usdSummary.holdingCount },
                    ] as const
                  ).map((tab) => {
                    const active = currencyFilter === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setCurrencyFilter(tab.key)}
                        className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                          active
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
                            active ? 'bg-indigo-500 text-white' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {tab.count}종목
                        </span>
                      </button>
                    );
                  })}
                </div>

                <p className="text-xs text-slate-500 tabular-nums">
                  {currencyFilter === 'ALL' && usdKrwRate
                    ? `실시간 환율(1 USD = ${usdKrwRate.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}원) 기준으로 통합 합산 · 통화별 소계 병행 표시`
                    : '통화별 소계를 구분하여 표시하며, 전체 보기에서는 실시간 환율 기준으로 통합 환산합니다.'}
                </p>
              </div>

              {/* 상단 요약 카드 4개 */}
              <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                    <span>
                      총 투자금액 ({currencyFilter === 'ALL' ? '원화 환산' : currencyFilter})
                    </span>
                    <Wallet className="h-4 w-4 text-indigo-500" />
                  </div>
                  <p className="mt-2 text-right text-2xl font-bold text-slate-900 tabular-nums">
                    {summaryDisplay.costText}
                  </p>
                  <p className="mt-1 text-right text-[11px] text-slate-400 tabular-nums">
                    {summaryDisplay.subBreakdownCost ?? summaryDisplay.realizedText}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                    <span>
                      총 평가금액 ({currencyFilter === 'ALL' ? '원화 환산' : currencyFilter})
                    </span>
                    <TrendingUp className="h-4 w-4 text-sky-500" />
                  </div>
                  <p className="mt-2 text-right text-2xl font-bold text-slate-900 tabular-nums">
                    {summaryDisplay.marketValueText}
                  </p>
                  <p className="mt-1 text-right text-[11px] text-slate-400 tabular-nums">
                    {summaryDisplay.subBreakdownEval ?? summaryDisplay.pricedCaption}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                    <span>총 평가손익 / 수익률</span>
                    <PieChartIcon className="h-4 w-4 text-emerald-500" />
                  </div>
                  {summaryDisplay.pnlText !== null && summaryDisplay.returnRate !== null ? (
                    <>
                      <p
                        className={`mt-2 text-right text-2xl font-bold tabular-nums ${
                          pnlPositive
                            ? 'text-emerald-600'
                            : pnlNegative
                              ? 'text-rose-600'
                              : 'text-slate-900'
                        }`}
                      >
                        {summaryDisplay.pnlText}
                      </p>
                      <p
                        className={`mt-1 text-right text-xs font-semibold tabular-nums ${
                          pnlPositive
                            ? 'text-emerald-600'
                            : pnlNegative
                              ? 'text-rose-600'
                              : 'text-slate-500'
                        }`}
                      >
                        수익률 {summaryDisplay.returnRate > 0 ? '+' : ''}
                        {summaryDisplay.returnRate.toFixed(2)}%
                      </p>
                      {summaryDisplay.subBreakdownPnl && (
                        <p className="mt-0.5 text-right text-[10px] text-slate-400 tabular-nums">
                          {summaryDisplay.subBreakdownPnl}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="mt-2 text-right text-2xl font-bold text-slate-400">-</p>
                      <p className="mt-1 text-right text-[11px] text-slate-400">
                        시세 연동 또는 현재가 입력 시 계산됩니다
                      </p>
                    </>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                    <span>보유 종목 / 섹터 구성</span>
                    <Layers className="h-4 w-4 text-violet-500" />
                  </div>
                  <p className="mt-2 text-right text-2xl font-bold text-slate-900 tabular-nums">
                    {summaryDisplay.holdingCount}종목
                  </p>
                  <p className="mt-1 text-right text-xs text-slate-500 tabular-nums">
                    총 {summaryDisplay.sectorCount}개 분야(섹터) 분산
                  </p>
                </div>
              </section>
            </>
          )}

          {/* 메인 콘텐츠 영역 */}
          {activeMenu === 'indices' ? (
            <div className="mx-auto max-w-3xl space-y-5">
              <MarketIndicesPanel
                indices={marketIndices}
                timeframe={indexTimeframe}
                onSelectTimeframe={handleSelectTimeframe}
                usdKrwRate={indexUsdKrwRate}
                isRefreshing={isRefreshingIndices}
                lastUpdatedAt={lastIndexSyncAt}
                onRefreshNow={() => void refreshIndices(indexTimeframe)}
              />
              <TransactionProfitCard
                transactionsWithPnL={transactionsWithPnL}
                krwSummary={krwSummary}
                usdSummary={usdSummary}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <div
                className={`space-y-5 ${
                  activeMenu === 'dashboard' ? 'xl:col-span-8' : 'xl:col-span-12'
                }`}
              >
                {/* 포트폴리오 표 */}
                {showPortfolioSection && (
                  <PortfolioTable
                    positions={filteredSortedPositions}
                    currencyFilter={currencyFilter}
                    usdKrwRate={usdKrwRate}
                    unifiedWeights={unifiedWeights}
                    krwSummary={krwSummary}
                    usdSummary={usdSummary}
                    availableSectors={availableSectors}
                    sectorFilter={sectorFilter}
                    onSectorFilterChange={setSectorFilter}
                    sortField={sortField}
                    sortDirection={sortDirection}
                    onSortChange={handleSortChange}
                    onCurrentPriceChange={handleCurrentPriceChange}
                    liveQuotes={liveQuotes}
                    quoteErrors={quoteErrors}
                    isRefreshingQuotes={isRefreshingQuotes}
                    autoRefreshEnabled={autoRefreshEnabled}
                    onToggleAutoRefresh={() => setAutoRefreshEnabled((prev) => !prev)}
                    onRefreshQuotes={() => {
                      void refreshQuotes(allPositions);
                    }}
                    lastQuoteSyncAt={lastQuoteSyncAt}
                    secondsUntilRefresh={secondsUntilRefresh}
                  />
                )}

                {/* 섹터별 비중 차트 (도넛 + 바) */}
                {showSectorSection && (
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="mb-4 flex items-center justify-between">
                      <div>
                        <h2 className="text-base font-semibold text-slate-900">
                          분야(섹터)별 비중 (
                          {currencyFilter === 'ALL' ? '원화 환산 통합' : currencyFilter})
                        </h2>
                        <p className="text-xs text-slate-500">
                          현재가 입력 종목은 평가금액, 미입력 종목은 매입원금 기준으로 비중을
                          계산합니다.
                        </p>
                      </div>
                    </div>

                    {sectorAllocations.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-400">
                        보유 종목이 추가되면 섹터별 비중 차트가 표시됩니다.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-12">
                        <div className="flex justify-center md:col-span-4">
                          <div
                            className="relative flex h-40 w-40 items-center justify-center rounded-full shadow-inner"
                            style={{ background: donutGradient }}
                          >
                            <div className="flex h-24 w-24 flex-col items-center justify-center rounded-full bg-white text-center shadow-sm">
                              <span className="text-[11px] text-slate-400">섹터 수</span>
                              <span className="text-lg font-bold text-slate-900 tabular-nums">
                                {sectorAllocations.length}개
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-2.5 md:col-span-8">
                          {sectorAllocations.map((item, idx) => {
                            const color = SECTOR_COLORS[idx % SECTOR_COLORS.length];
                            const displayCurrency: Currency =
                              currencyFilter === 'USD' ? 'USD' : 'KRW';
                            return (
                              <div key={item.sector} className="space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className="inline-block h-2.5 w-2.5 rounded-full"
                                      style={{ backgroundColor: color }}
                                    />
                                    <span className="font-semibold text-slate-800">
                                      {item.sector}
                                    </span>
                                    <span className="text-[11px] text-slate-400">
                                      ({item.count}종목)
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-3 tabular-nums">
                                    <span className="text-slate-600">
                                      {formatCurrency(item.amount, displayCurrency)}
                                    </span>
                                    <span className="w-12 text-right font-semibold text-slate-900">
                                      {item.weight.toFixed(1)}%
                                    </span>
                                  </div>
                                </div>
                                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className="h-full rounded-full transition-all"
                                    style={{
                                      width: `${Math.min(100, Math.max(1.5, item.weight))}%`,
                                      backgroundColor: color,
                                    }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </section>
                )}

                {/* 거래 입력 폼 & 거래 내역 목록 */}
                {showLedgerSection && (
                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                    <div className="lg:col-span-5">
                      <TransactionForm
                        transactions={transactions}
                        editingTransaction={editingTransaction}
                        defaultCurrency={formDefaultCurrency}
                        onSave={handleSaveTransaction}
                        onCancelEdit={() => setEditingTransaction(null)}
                      />
                    </div>

                    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-base font-semibold text-slate-900">
                            거래 내역 장부 ({displayedTransactions.length}건)
                          </h2>
                          <p className="text-xs text-slate-500">
                            기록을 수정하거나 삭제하면 포트폴리오가 자동 재계산됩니다.
                          </p>
                        </div>

                        <div className="flex rounded-xl bg-slate-100 p-0.5">
                          {(['ALL', 'KRW', 'USD'] as const).map((curr) => (
                            <button
                              key={curr}
                              type="button"
                              onClick={() => setHistoryFilterCurrency(curr)}
                              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                                historyFilterCurrency === curr
                                  ? 'bg-white text-slate-900 shadow-sm'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {curr === 'ALL' ? '전체' : curr}
                            </button>
                          ))}
                        </div>
                      </div>

                      {displayedTransactions.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
                          등록된 거래 내역이 없습니다.
                        </div>
                      ) : (
                        <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
                          {displayedTransactions.map((tx) => {
                            const isEditingRow = editingTransaction?.id === tx.id;
                            const totalAmt = tx.price * tx.quantity;
                            return (
                              <div
                                key={tx.id}
                                className={`flex items-start justify-between gap-3 rounded-xl border p-3 transition ${
                                  isEditingRow
                                    ? 'border-indigo-400 bg-indigo-50/40'
                                    : 'border-slate-100 bg-slate-50/50 hover:border-slate-200 hover:bg-white'
                                }`}
                              >
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                                        tx.type === 'BUY'
                                          ? 'bg-emerald-100 text-emerald-700'
                                          : 'bg-rose-100 text-rose-700'
                                      }`}
                                    >
                                      {tx.type === 'BUY' ? '매수' : '매도'}
                                    </span>
                                    <span className="font-semibold text-slate-900">{tx.ticker}</span>
                                    <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] text-slate-700">
                                      {tx.sector}
                                    </span>
                                    <span className="text-[11px] text-slate-400">{tx.date}</span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600 tabular-nums">
                                    <span>
                                      단가 {formatCurrency(tx.price, tx.currency)} ×{' '}
                                      {formatNumber(tx.quantity)}주
                                    </span>
                                    <span className="font-semibold text-slate-800">
                                      합계 {formatCurrency(totalAmt, tx.currency)}
                                    </span>
                                    {tx.pnlKind === 'CLOSED' ? (
                                      <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                        매도 완료
                                      </span>
                                    ) : tx.pnlAmount !== null ? (
                                      <span
                                        className={`font-semibold ${
                                          tx.pnlAmount > 0
                                            ? 'text-emerald-600'
                                            : tx.pnlAmount < 0
                                              ? 'text-rose-600'
                                              : 'text-slate-500'
                                        }`}
                                      >
                                        {tx.type === 'SELL' ? '실현손익 ' : '평가손익 '}
                                        {tx.pnlAmount > 0 ? '+' : ''}
                                        {formatCurrency(tx.pnlAmount, tx.currency)}
                                        {tx.pnlRate !== null
                                          ? ` (${tx.pnlRate > 0 ? '+' : ''}${tx.pnlRate.toFixed(2)}%)`
                                          : ''}
                                      </span>
                                    ) : null}
                                  </div>

                                  {tx.memo && (
                                    <p className="truncate text-[11px] text-slate-500">
                                      메모: {tx.memo}
                                    </p>
                                  )}
                                </div>

                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setEditingTransaction(tx)}
                                    title="거래 수정"
                                    className="rounded-lg p-1.5 text-slate-500 transition hover:bg-indigo-50 hover:text-indigo-600"
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTransaction(tx)}
                                    title="거래 삭제"
                                    className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </div>
                )}
              </div>

              {/* 우측 주요 시장 지수 & 거래 내역 손익 패널 */}
              {activeMenu === 'dashboard' && (
                <div className="xl:col-span-4">
                  <div className="space-y-5 xl:sticky xl:top-20">
                    <MarketIndicesPanel
                      indices={marketIndices}
                      timeframe={indexTimeframe}
                      onSelectTimeframe={handleSelectTimeframe}
                      usdKrwRate={indexUsdKrwRate}
                      isRefreshing={isRefreshingIndices}
                      lastUpdatedAt={lastIndexSyncAt}
                      onRefreshNow={() => void refreshIndices(indexTimeframe)}
                    />
                    <TransactionProfitCard
                      transactionsWithPnL={transactionsWithPnL}
                      krwSummary={krwSummary}
                      usdSummary={usdSummary}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
