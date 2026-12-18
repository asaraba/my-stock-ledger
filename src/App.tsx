import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  Edit3,
  Layers,
  PieChart as PieChartIcon,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
} from 'lucide-react';
import { AdvisorChat } from './components/AdvisorChat';
import { PortfolioTable } from './components/PortfolioTable';
import { TransactionForm, type TransactionFormValues } from './components/TransactionForm';
import type {
  Currency,
  CurrentPriceMap,
  SortDirection,
  SortField,
  Transaction,
} from './types/stock';
import {
  calculatePortfolio,
  calculateSectorAllocations,
  createSampleTransactions,
  exportTransactionsToCsv,
  formatCurrency,
  formatNumber,
  importTransactionsFromCsv,
  sortPositions,
  sortTransactionsChronologically,
  summarizeByCurrency,
  validateTransactionSequence,
} from './utils/portfolio';

const TRANSACTIONS_STORAGE_KEY = 'stock_ledger_transactions_v1';
const CURRENT_PRICES_STORAGE_KEY = 'stock_ledger_current_prices_v1';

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

export default function App() {
  const [transactions, setTransactions] = useState<Transaction[]>(loadStoredTransactions);
  const [currentPrices, setCurrentPrices] = useState<CurrentPriceMap>(loadStoredPrices);
  const [selectedCurrency, setSelectedCurrency] = useState<Currency>(() => {
    const initial = loadStoredTransactions();
    const hasKrw = initial.some((tx) => tx.currency === 'KRW');
    const hasUsd = initial.some((tx) => tx.currency === 'USD');
    if (!hasKrw && hasUsd) return 'USD';
    return 'KRW';
  });

  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [sectorFilter, setSectorFilter] = useState<string>('ALL');
  const [sortField, setSortField] = useState<SortField>('amount');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [historyFilterCurrency, setHistoryFilterCurrency] = useState<'ALL' | Currency>('ALL');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  const csvInputRef = useRef<HTMLInputElement | null>(null);

  // 거래 내역 및 현재가 localStorage 자동 저장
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

  // 전체 포지션 계산
  const allPositions = useMemo(
    () => calculatePortfolio(transactions, currentPrices),
    [transactions, currentPrices],
  );

  const krwSummary = useMemo(
    () => summarizeByCurrency(allPositions, 'KRW'),
    [allPositions],
  );

  const usdSummary = useMemo(
    () => summarizeByCurrency(allPositions, 'USD'),
    [allPositions],
  );

  const activeSummary = selectedCurrency === 'KRW' ? krwSummary : usdSummary;

  const currencyPositions = useMemo(
    () => allPositions.filter((pos) => pos.currency === selectedCurrency),
    [allPositions, selectedCurrency],
  );

  const availableSectors = useMemo(
    () => Array.from(new Set(currencyPositions.map((p) => p.sector))).sort((a, b) => a.localeCompare(b, 'ko')),
    [currencyPositions],
  );

  // 섹터 필터가 목록에 없으면 ALL로 초기화
  useEffect(() => {
    if (sectorFilter !== 'ALL' && !availableSectors.includes(sectorFilter)) {
      setSectorFilter('ALL');
    }
  }, [availableSectors, sectorFilter]);

  const filteredSortedPositions = useMemo(() => {
    const filtered =
      sectorFilter === 'ALL'
        ? currencyPositions
        : currencyPositions.filter((p) => p.sector === sectorFilter);
    return sortPositions(filtered, sortField, sortDirection);
  }, [currencyPositions, sectorFilter, sortField, sortDirection]);

  const sectorAllocations = useMemo(
    () => calculateSectorAllocations(allPositions, selectedCurrency),
    [allPositions, selectedCurrency],
  );

  // 거래 내역 목록 (최신순 표시)
  const displayedTransactions = useMemo(() => {
    const sorted = sortTransactionsChronologically(transactions).reverse();
    if (historyFilterCurrency === 'ALL') return sorted;
    return sorted.filter((tx) => tx.currency === historyFilterCurrency);
  }, [transactions, historyFilterCurrency]);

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
      setSelectedCurrency(values.currency);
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
    setTransactions(samples);
    setCurrentPrices({
      'KRW::삼성전자': 74500,
      'KRW::KB금융': 91200,
      'KRW::TIGER 미국S&P500': 21800,
      'USD::NVDA': 138.4,
      'USD::MSFT': 442.0,
      'USD::LLY': 810.0,
    });
    setEditingTransaction(null);
    setSelectedCurrency('KRW');
    showBanner('success', 'KRW/USD 샘플 포트폴리오 데이터를 불러왔습니다.');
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
      setTransactions(result.transactions);
      setEditingTransaction(null);
      if (result.transactions.some((tx) => tx.currency === 'KRW')) {
        setSelectedCurrency('KRW');
      } else if (result.transactions.some((tx) => tx.currency === 'USD')) {
        setSelectedCurrency('USD');
      }
      showBanner(
        'success',
        `CSV에서 ${result.transactions.length}건의 거래 내역을 불러왔습니다.`,
      );
    } catch {
      showBanner('error', 'CSV 파일을 읽는 중 오류가 발생했습니다.');
    }
  };

  // 도넛 차트용 conic-gradient 생성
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

  const pnlPositive = (activeSummary.totalUnrealizedPnL ?? 0) > 0;
  const pnlNegative = (activeSummary.totalUnrealizedPnL ?? 0) < 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* 상단 네비게이션 헤더 */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1480px] flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                주식 가계부 &amp; AI 포트폴리오
              </h1>
              <p className="text-xs text-slate-500">
                브라우저 로컬 저장 · 통화별 분리 집계 · Gemini 4 Hydrogen 상담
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
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleImportCsv}
              className="hidden"
            />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1480px] space-y-5 px-4 py-5 sm:px-6">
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

        {/* 통화별 분리 탭 (KRW / USD 절대 임의 합산 금지) */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex rounded-2xl border border-slate-200 bg-white p-1 shadow-sm">
            {(['KRW', 'USD'] as const).map((curr) => {
              const summary = curr === 'KRW' ? krwSummary : usdSummary;
              const active = selectedCurrency === curr;
              return (
                <button
                  key={curr}
                  type="button"
                  onClick={() => setSelectedCurrency(curr)}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <span>{curr === 'KRW' ? 'KRW (원화 자산)' : 'USD (달러 자산)'}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
                      active ? 'bg-indigo-500 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {summary.holdingCount}종목
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-xs text-slate-500">
            통화 환율 왜곡을 방지하기 위해 <span className="font-semibold">KRW</span>와{' '}
            <span className="font-semibold">USD</span> 포트폴리오는 분리 집계됩니다.
          </p>
        </div>

        {/* 상단 요약 카드 4개 */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>총 투자금액 ({selectedCurrency})</span>
              <Wallet className="h-4 w-4 text-indigo-500" />
            </div>
            <p className="mt-2 text-right text-2xl font-bold text-slate-900 tabular-nums">
              {formatCurrency(activeSummary.totalCost, selectedCurrency)}
            </p>
            <p className="mt-1 text-right text-[11px] text-slate-400 tabular-nums">
              누적 실현손익: {activeSummary.totalRealizedPnL >= 0 ? '+' : ''}
              {formatCurrency(activeSummary.totalRealizedPnL, selectedCurrency)}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>총 평가금액 ({selectedCurrency})</span>
              <TrendingUp className="h-4 w-4 text-sky-500" />
            </div>
            <p className="mt-2 text-right text-2xl font-bold text-slate-900 tabular-nums">
              {activeSummary.totalMarketValue !== null
                ? formatCurrency(activeSummary.totalMarketValue, selectedCurrency)
                : '현재가 미입력'}
            </p>
            <p className="mt-1 text-right text-[11px] text-slate-400 tabular-nums">
              {activeSummary.holdingCount > 0
                ? `현재가 ${activeSummary.pricedCount}/${activeSummary.holdingCount}종목 반영`
                : '보유 종목 없음'}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>총 평가손익 / 수익률</span>
              <PieChartIcon className="h-4 w-4 text-emerald-500" />
            </div>
            {activeSummary.totalUnrealizedPnL !== null &&
            activeSummary.totalReturnRate !== null ? (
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
                  {activeSummary.totalUnrealizedPnL > 0 ? '+' : ''}
                  {formatCurrency(activeSummary.totalUnrealizedPnL, selectedCurrency)}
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
                  수익률 {activeSummary.totalReturnRate > 0 ? '+' : ''}
                  {activeSummary.totalReturnRate.toFixed(2)}%
                </p>
              </>
            ) : (
              <>
                <p className="mt-2 text-right text-2xl font-bold text-slate-400">-</p>
                <p className="mt-1 text-right text-[11px] text-slate-400">
                  표에서 현재가를 입력하면 계산됩니다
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
              {activeSummary.holdingCount}종목
            </p>
            <p className="mt-1 text-right text-xs text-slate-500 tabular-nums">
              총 {activeSummary.sectorCount}개 분야(섹터) 분산
            </p>
          </div>
        </section>

        {/* 메인 2컬럼 레이아웃: 좌측 가계부/포트폴리오, 우측 AI 상담 */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <div className="space-y-5 xl:col-span-8">
            {/* 포트폴리오 표 */}
            <PortfolioTable
              positions={filteredSortedPositions}
              currency={selectedCurrency}
              availableSectors={availableSectors}
              sectorFilter={sectorFilter}
              onSectorFilterChange={setSectorFilter}
              sortField={sortField}
              sortDirection={sortDirection}
              onSortChange={handleSortChange}
              onCurrentPriceChange={handleCurrentPriceChange}
            />

            {/* 섹터별 비중 차트 (도넛 + 바) */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    분야(섹터)별 비중 ({selectedCurrency})
                  </h2>
                  <p className="text-xs text-slate-500">
                    현재가 입력 종목은 평가금액, 미입력 종목은 매입원금 기준으로 비중을 계산합니다.
                  </p>
                </div>
              </div>

              {sectorAllocations.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  {selectedCurrency} 보유 종목이 추가되면 섹터별 비중 차트가 표시됩니다.
                </p>
              ) : (
                <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-12">
                  {/* 도넛 차트 */}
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

                  {/* 바 차트 리스트 */}
                  <div className="space-y-2.5 md:col-span-8">
                    {sectorAllocations.map((item, idx) => {
                      const color = SECTOR_COLORS[idx % SECTOR_COLORS.length];
                      return (
                        <div key={item.sector} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2">
                              <span
                                className="inline-block h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: color }}
                              />
                              <span className="font-semibold text-slate-800">{item.sector}</span>
                              <span className="text-[11px] text-slate-400">
                                ({item.count}종목)
                              </span>
                            </div>
                            <div className="flex items-center gap-3 tabular-nums">
                              <span className="text-slate-600">
                                {formatCurrency(item.amount, selectedCurrency)}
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

            {/* 거래 입력 폼 & 거래 내역 목록 */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <TransactionForm
                  transactions={transactions}
                  editingTransaction={editingTransaction}
                  defaultCurrency={selectedCurrency}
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
                            </div>

                            {tx.memo && (
                              <p className="truncate text-[11px] text-slate-500">메모: {tx.memo}</p>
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
          </div>

          {/* 우측 AI 상담 패널 */}
          <div className="xl:col-span-4">
            <div className="xl:sticky xl:top-20">
              <AdvisorChat
                positions={allPositions}
                krwSummary={krwSummary}
                usdSummary={usdSummary}
                transactions={transactions}
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
