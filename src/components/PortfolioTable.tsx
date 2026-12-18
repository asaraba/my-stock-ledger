import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Pencil, RotateCcw } from 'lucide-react';
import type {
  Currency,
  PortfolioPosition,
  SortDirection,
  SortField,
} from '../types/stock';
import { formatCurrency, formatNumber } from '../utils/portfolio';

interface PortfolioTableProps {
  positions: PortfolioPosition[];
  currency: Currency;
  availableSectors: string[];
  sectorFilter: string;
  onSectorFilterChange: (sector: string) => void;
  sortField: SortField;
  sortDirection: SortDirection;
  onSortChange: (field: SortField) => void;
  onCurrentPriceChange: (positionKey: string, price: number | null) => void;
}

const SORT_OPTIONS: Array<{ field: SortField; label: string }> = [
  { field: 'amount', label: '금액순' },
  { field: 'returnRate', label: '수익률순' },
  { field: 'weight', label: '비중순' },
  { field: 'ticker', label: '종목명순' },
];

export const PortfolioTable: React.FC<PortfolioTableProps> = ({
  positions,
  currency,
  availableSectors,
  sectorFilter,
  onSectorFilterChange,
  sortField,
  sortDirection,
  onSortChange,
  onCurrentPriceChange,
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

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* 상단 필터 & 정렬 바 */}
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            보유 포트폴리오 ({currency})
          </h2>
          <p className="text-xs text-slate-500">
            현재가 셀을 클릭해 시세를 직접 입력하면 평가손익과 수익률이 즉시 반영됩니다.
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

      {/* 테이블 본문 */}
      {positions.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-600">
            표시할 {currency} 보유 종목이 없습니다.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            좌측 거래 입력 폼에서 매수 내역을 추가하거나 샘플 데이터를 불러와 보세요.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="px-4 py-3">분야(섹터)</th>
                <th className="px-4 py-3">종목명</th>
                <th className="px-4 py-3 text-right">보유 수량</th>
                <th className="px-4 py-3 text-right">평균 매입단가</th>
                <th className="px-4 py-3 text-right">총 매입금액</th>
                <th className="px-4 py-3 text-right">현재가 (수정)</th>
                <th className="px-4 py-3 text-right">평가손익 / 수익률</th>
                <th className="px-4 py-3 text-right">비중(%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {positions.map((pos) => {
                const isEditing = editingPriceKey === pos.key;
                const pnlPositive = (pos.unrealizedPnL ?? 0) > 0;
                const pnlNegative = (pos.unrealizedPnL ?? 0) < 0;
                const pnlColor = pnlPositive
                  ? 'text-emerald-600'
                  : pnlNegative
                    ? 'text-rose-600'
                    : 'text-slate-600';

                return (
                  <tr key={pos.key} className="transition hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                        {pos.sector}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{pos.ticker}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800 tabular-nums">
                      {formatNumber(pos.quantity)}주
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700 tabular-nums">
                      {formatCurrency(pos.avgBuyPrice, pos.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900 tabular-nums">
                      {formatCurrency(pos.totalCost, pos.currency)}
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
                          {pos.weight.toFixed(1)}%
                        </span>
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-indigo-500"
                            style={{ width: `${Math.min(100, Math.max(2, pos.weight))}%` }}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
