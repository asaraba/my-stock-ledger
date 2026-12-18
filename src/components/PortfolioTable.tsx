import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Pencil,
  Radio,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type {
  CurrencyFilter,
  CurrencySummary,
  PortfolioPosition,
  SortDirection,
  SortField,
} from '../types/stock';
import type { LiveQuoteResult } from '../utils/marketData';
import { convertToKrw, formatCurrency, formatNumber } from '../utils/portfolio';

interface PortfolioTableProps {
  positions: PortfolioPosition[];
  currencyFilter: CurrencyFilter;
  usdKrwRate: number | null;
  unifiedWeights: Record<string, number>;
  krwSummary: CurrencySummary;
  usdSummary: CurrencySummary;
  availableSectors: string[];
  sectorFilter: string;
  onSectorFilterChange: (sector: string) => void;
  sortField: SortField;
  sortDirection: SortDirection;
  onSortChange: (field: SortField) => void;
  onCurrentPriceChange: (positionKey: string, price: number | null) => void;
  liveQuotes: Record<string, LiveQuoteResult>;
  quoteErrors: Record<string, string>;
  isRefreshingQuotes: boolean;
  autoRefreshEnabled: boolean;
  onToggleAutoRefresh: () => void;
  onRefreshQuotes: () => void;
  lastQuoteSyncAt: number | null;
  secondsUntilRefresh: number;
}

const SORT_OPTIONS: Array<{ field: SortField; label: string }> = [
  { field: 'amount', label: '금액순' },
  { field: 'returnRate', label: '수익률순' },
  { field: 'weight', label: '비중순' },
  { field: 'ticker', label: '종목명순' },
];

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const min = Math.floor(safe / 60);
  const sec = safe % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

export const PortfolioTable: React.FC<PortfolioTableProps> = ({
  positions,
  currencyFilter,
  usdKrwRate,
  unifiedWeights,
  krwSummary,
  usdSummary,
  availableSectors,
  sectorFilter,
  onSectorFilterChange,
  sortField,
  sortDirection,
  onSortChange,
  onCurrentPriceChange,
  liveQuotes,
  quoteErrors,
  isRefreshingQuotes,
  autoRefreshEnabled,
  onToggleAutoRefresh,
  onRefreshQuotes,
  lastQuoteSyncAt,
  secondsUntilRefresh,
}) => {
  const [editingPriceKey, setEditingPriceKey] = useState<string | null>(null);
  const [priceDraft, setPriceDraft] = useState<string>('');

  const startEditPrice = (pos: PortfolioPosition) => {
    setEditingPriceKey(pos.key);
    setPriceDraft(pos.currentPrice !== null ? String(pos.currentPrice) : '');
  };

  const commitPrice = (posKey: string) => {
    const trimmed = priceDraft.trim();
    if (!trimmed) {
      onCurrentPriceChange(posKey, null);
    } else {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed) && parsed > 0) {
        onCurrentPriceChange(posKey, parsed);
      }
    }
    setEditingPriceKey(null);
    setPriceDraft('');
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-indigo-600" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-indigo-600" />
    );
  };

  const lastSyncTimeLabel = lastQuoteSyncAt
    ? new Date(lastQuoteSyncAt).toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  const isUnifiedMode = currencyFilter === 'ALL';
  const showSubtotalFooter =
    isUnifiedMode &&
    positions.length > 0 &&
    (krwSummary.holdingCount > 0 || usdSummary.holdingCount > 0);

  // 통합 합계 (원화 환산 기준)
  const unifiedTotalCostKrw =
    krwSummary.totalCost + (convertToKrw(usdSummary.totalCost, 'USD', usdKrwRate) ?? 0);
  const hasAnyPriced = krwSummary.pricedCount > 0 || usdSummary.pricedCount > 0;
  const usdEvalOrCost = usdSummary.totalMarketValue ?? usdSummary.totalCost;
  const krwEvalOrCost = krwSummary.totalMarketValue ?? krwSummary.totalCost;
  const unifiedTotalEvalKrw = hasAnyPriced
    ? krwEvalOrCost + (convertToKrw(usdEvalOrCost, 'USD', usdKrwRate) ?? 0)
    : null;
  const unifiedTotalPnlKrw =
    unifiedTotalEvalKrw !== null ? unifiedTotalEvalKrw - unifiedTotalCostKrw : null;
  const unifiedReturnRate =
    unifiedTotalPnlKrw !== null && unifiedTotalCostKrw > 0
      ? (unifiedTotalPnlKrw / unifiedTotalCostKrw) * 100
      : null;

  const titleSuffix =
    currencyFilter === 'ALL' ? '전체 (KRW · USD 통합)' : currencyFilter;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* 상단 필터 & 정렬 & 실시간 시세 동기화 바 */}
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              보유 포트폴리오 ({titleSuffix})
            </h2>
            <p className="text-xs text-slate-500">
              실시간 시장 현재가를 자동 반영하며, 필요 시 현재가를 클릭해 직접 수정할 수 있습니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 섹터 필터 */}
            <select
              aria-label="섹터 필터"
              value={sectorFilter}
              onChange={(e) => onSectorFilterChange(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="ALL">전체 분야 ({availableSectors.length})</option>
              {availableSectors.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>

            {/* 정렬 버튼 그룹 */}
            <div className="flex items-center rounded-xl bg-slate-100 p-0.5">
              {SORT_OPTIONS.map((opt) => {
                const active = sortField === opt.field;
                return (
                  <button
                    key={opt.field}
                    type="button"
                    onClick={() => onSortChange(opt.field)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? 'bg-white text-indigo-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                    {renderSortIcon(opt.field)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 실시간 시세 연동 컨트롤 바 */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onToggleAutoRefresh}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                autoRefreshEnabled
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 bg-white text-slate-500'
              }`}
            >
              <Radio
                className={`h-3 w-3 ${
                  autoRefreshEnabled ? 'animate-pulse text-emerald-600' : 'text-slate-400'
                }`}
              />
              5분 자동 시세 {autoRefreshEnabled ? 'ON' : 'OFF'}
            </button>

            <span className="text-[11px] text-slate-500 tabular-nums">
              {lastSyncTimeLabel
                ? `최근 시세 반영: ${lastSyncTimeLabel}`
                : '시세 대기 중'}
              {autoRefreshEnabled && positions.length > 0
                ? ` · 다음 갱신 ${formatCountdown(secondsUntilRefresh)}`
                : ''}
            </span>

            {usdKrwRate && (
              <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 shadow-sm tabular-nums">
                환율 1 USD = {usdKrwRate.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}원
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onRefreshQuotes}
            disabled={isRefreshingQuotes || positions.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${isRefreshingQuotes ? 'animate-spin' : ''}`} />
            {isRefreshingQuotes ? '시세 조회 중...' : '지금 시세 업데이트'}
          </button>
        </div>
      </div>

      {/* 테이블 본문 */}
      {positions.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-600">
            표시할 보유 종목이 없습니다.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            거래 입력 폼에서 매수 내역을 추가하거나 샘플 데이터를 불러와 보세요.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="px-4 py-3">분야(섹터)</th>
                <th className="px-4 py-3">종목명</th>
                <th className="px-4 py-3 text-right">보유 수량</th>
                <th className="px-4 py-3 text-right">평균 매입단가</th>
                <th className="px-4 py-3 text-right">총 매입금액</th>
                <th className="px-4 py-3 text-right">현재가 (실시간/수정)</th>
                <th className="px-4 py-3 text-right">평가손익 / 수익률</th>
                <th className="px-4 py-3 text-right">비중(%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {positions.map((pos) => {
                const isEditing = editingPriceKey === pos.key;
                const liveInfo = liveQuotes[pos.key];
                const quoteErr = quoteErrors[pos.key];
                const pnlPositive = (pos.unrealizedPnL ?? 0) > 0;
                const pnlNegative = (pos.unrealizedPnL ?? 0) < 0;
                const pnlColor = pnlPositive
                  ? 'text-emerald-600'
                  : pnlNegative
                    ? 'text-rose-600'
                    : 'text-slate-600';

                const displayWeight = isUnifiedMode
                  ? (unifiedWeights[pos.key] ?? pos.weight)
                  : pos.weight;

                const costKrwEquivalent =
                  isUnifiedMode && pos.currency === 'USD'
                    ? convertToKrw(pos.totalCost, 'USD', usdKrwRate)
                    : null;

                return (
                  <tr key={pos.key} className="transition hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                        {pos.sector}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{pos.ticker}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            pos.currency === 'KRW'
                              ? 'bg-slate-100 text-slate-600'
                              : 'bg-sky-50 text-sky-700'
                          }`}
                        >
                          {pos.currency}
                        </span>
                      </div>
                      {liveInfo ? (
                        <div className="text-[11px] font-mono text-slate-400">
                          {liveInfo.symbol}
                        </div>
                      ) : quoteErr ? (
                        <div className="text-[11px] text-amber-600" title={quoteErr}>
                          시세 미매칭 (클릭해 직접 입력)
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800 tabular-nums">
                      {formatNumber(pos.quantity)}주
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700 tabular-nums">
                      {formatCurrency(pos.avgBuyPrice, pos.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900 tabular-nums">
                      <div>{formatCurrency(pos.totalCost, pos.currency)}</div>
                      {costKrwEquivalent !== null && (
                        <div className="text-[11px] font-normal text-slate-400">
                          ≈ {formatCurrency(costKrwEquivalent, 'KRW')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {isEditing ? (
                        <div className="inline-flex items-center justify-end gap-1">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            autoFocus
                            value={priceDraft}
                            onChange={(e) => setPriceDraft(e.target.value)}
                            onBlur={() => commitPrice(pos.key)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                commitPrice(pos.key);
                              } else if (e.key === 'Escape') {
                                setEditingPriceKey(null);
                              }
                            }}
                            placeholder="현재가"
                            className="w-28 rounded-lg border border-indigo-400 px-2 py-1 text-right text-xs tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                          />
                        </div>
                      ) : (
                        <div className="inline-flex flex-col items-end gap-0.5">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditPrice(pos)}
                              className="group inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 tabular-nums transition hover:border-indigo-400 hover:bg-indigo-50/50 hover:text-indigo-700"
                              title="클릭하여 현재가 입력/수정"
                            >
                              {pos.currentPrice !== null ? (
                                <span>{formatCurrency(pos.currentPrice, pos.currency)}</span>
                              ) : (
                                <span className="text-slate-400">입력하기</span>
                              )}
                              <Pencil className="h-3 w-3 text-slate-400 group-hover:text-indigo-600" />
                            </button>
                            {pos.currentPrice !== null && (
                              <button
                                type="button"
                                onClick={() => onCurrentPriceChange(pos.key, null)}
                                title="현재가 초기화"
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                              >
                                <RotateCcw className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                          {liveInfo && pos.currentPrice === liveInfo.price && (
                            <span className="text-[10px] font-medium text-emerald-600">
                              실시간 연동
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className={`px-4 py-3 text-right tabular-nums ${pnlColor}`}>
                      {pos.unrealizedPnL !== null && pos.returnRate !== null ? (
                        <div className="flex flex-col items-end">
                          <span className="font-semibold">
                            {pos.unrealizedPnL > 0 ? '+' : ''}
                            {formatCurrency(pos.unrealizedPnL, pos.currency)}
                          </span>
                          <span className="text-xs">
                            ({pos.returnRate > 0 ? '+' : ''}
                            {pos.returnRate.toFixed(2)}%)
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">현재가 미입력</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-col items-end gap-1">
                        <span className="font-medium text-slate-800 tabular-nums">
                          {displayWeight.toFixed(1)}%
                        </span>
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-indigo-500"
                            style={{ width: `${Math.min(100, Math.max(2, displayWeight))}%` }}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {/* 통합 보기 시 통화별 소계 및 환율 환산 합계 Footer */}
            {showSubtotalFooter && (
              <tfoot className="border-t-2 border-slate-200 bg-slate-50/80 text-xs">
                {krwSummary.holdingCount > 0 && (
                  <tr className="text-slate-600">
                    <td colSpan={4} className="px-4 py-2 font-semibold">
                      KRW 소계 ({krwSummary.holdingCount}종목)
                    </td>
                    <td className="px-4 py-2 text-right font-semibold tabular-nums">
                      {formatCurrency(krwSummary.totalCost, 'KRW')}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {krwSummary.totalMarketValue !== null
                        ? `평가 ${formatCurrency(krwSummary.totalMarketValue, 'KRW')}`
                        : '-'}
                    </td>
                    <td
                      className={`px-4 py-2 text-right font-semibold tabular-nums ${
                        (krwSummary.totalUnrealizedPnL ?? 0) > 0
                          ? 'text-emerald-600'
                          : (krwSummary.totalUnrealizedPnL ?? 0) < 0
                            ? 'text-rose-600'
                            : 'text-slate-600'
                      }`}
                    >
                      {krwSummary.totalUnrealizedPnL !== null &&
                      krwSummary.totalReturnRate !== null
                        ? `${krwSummary.totalUnrealizedPnL > 0 ? '+' : ''}${formatCurrency(krwSummary.totalUnrealizedPnL, 'KRW')} (${krwSummary.totalReturnRate > 0 ? '+' : ''}${krwSummary.totalReturnRate.toFixed(2)}%)`
                        : '-'}
                    </td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums">
                      {unifiedTotalCostKrw > 0 && usdKrwRate
                        ? `${((krwEvalOrCost / (unifiedTotalEvalKrw ?? unifiedTotalCostKrw)) * 100).toFixed(1)}%`
                        : '-'}
                    </td>
                  </tr>
                )}

                {usdSummary.holdingCount > 0 && (
                  <tr className="border-t border-slate-200/70 text-slate-600">
                    <td colSpan={4} className="px-4 py-2 font-semibold">
                      USD 소계 ({usdSummary.holdingCount}종목)
                    </td>
                    <td className="px-4 py-2 text-right font-semibold tabular-nums">
                      {formatCurrency(usdSummary.totalCost, 'USD')}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {usdSummary.totalMarketValue !== null
                        ? `평가 ${formatCurrency(usdSummary.totalMarketValue, 'USD')}`
                        : '-'}
                    </td>
                    <td
                      className={`px-4 py-2 text-right font-semibold tabular-nums ${
                        (usdSummary.totalUnrealizedPnL ?? 0) > 0
                          ? 'text-emerald-600'
                          : (usdSummary.totalUnrealizedPnL ?? 0) < 0
                            ? 'text-rose-600'
                            : 'text-slate-600'
                      }`}
                    >
                      {usdSummary.totalUnrealizedPnL !== null &&
                      usdSummary.totalReturnRate !== null
                        ? `${usdSummary.totalUnrealizedPnL > 0 ? '+' : ''}${formatCurrency(usdSummary.totalUnrealizedPnL, 'USD')} (${usdSummary.totalReturnRate > 0 ? '+' : ''}${usdSummary.totalReturnRate.toFixed(2)}%)`
                        : '-'}
                    </td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums">
                      {usdKrwRate && (unifiedTotalEvalKrw ?? unifiedTotalCostKrw) > 0
                        ? `${(((convertToKrw(usdEvalOrCost, 'USD', usdKrwRate) ?? 0) / (unifiedTotalEvalKrw ?? unifiedTotalCostKrw)) * 100).toFixed(1)}%`
                        : '-'}
                    </td>
                  </tr>
                )}

                {krwSummary.holdingCount > 0 && usdSummary.holdingCount > 0 && usdKrwRate && (
                  <tr className="border-t border-slate-300 bg-indigo-50/50 text-slate-900">
                    <td colSpan={4} className="px-4 py-2.5 font-bold">
                      원화 환산 통합 합계 (1 USD ={' '}
                      {usdKrwRate.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}원)
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                      {formatCurrency(unifiedTotalCostKrw, 'KRW')}
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                      {unifiedTotalEvalKrw !== null
                        ? formatCurrency(unifiedTotalEvalKrw, 'KRW')
                        : '-'}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-bold tabular-nums ${
                        (unifiedTotalPnlKrw ?? 0) > 0
                          ? 'text-emerald-600'
                          : (unifiedTotalPnlKrw ?? 0) < 0
                            ? 'text-rose-600'
                            : 'text-slate-900'
                      }`}
                    >
                      {unifiedTotalPnlKrw !== null && unifiedReturnRate !== null
                        ? `${unifiedTotalPnlKrw > 0 ? '+' : ''}${formatCurrency(unifiedTotalPnlKrw, 'KRW')} (${unifiedReturnRate > 0 ? '+' : ''}${unifiedReturnRate.toFixed(2)}%)`
                        : '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold tabular-nums">100.0%</td>
                  </tr>
                )}
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
};
