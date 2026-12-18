import React, { useMemo, useState } from 'react';
import { Receipt } from 'lucide-react';
import type { CurrencySummary, TransactionWithPnL } from '../types/stock';
import { formatCurrency, formatNumber } from '../utils/portfolio';

interface TransactionProfitCardProps {
  transactionsWithPnL: TransactionWithPnL[];
  krwSummary: CurrencySummary;
  usdSummary: CurrencySummary;
}

export const TransactionProfitCard: React.FC<TransactionProfitCardProps> = ({
  transactionsWithPnL,
  krwSummary,
  usdSummary,
}) => {
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'BUY' | 'SELL'>('ALL');

  const filtered = useMemo(() => {
    if (typeFilter === 'ALL') return transactionsWithPnL;
    return transactionsWithPnL.filter((tx) => tx.type === typeFilter);
  }, [transactionsWithPnL, typeFilter]);

  const realizedTotals = useMemo(() => {
    let krw = 0;
    let usd = 0;
    let hasKrwSell = false;
    let hasUsdSell = false;

    for (const tx of transactionsWithPnL) {
      if (tx.type !== 'SELL' || tx.pnlAmount === null) continue;
      if (tx.currency === 'KRW') {
        krw += tx.pnlAmount;
        hasKrwSell = true;
      } else {
        usd += tx.pnlAmount;
        hasUsdSell = true;
      }
    }
    return { krw, usd, hasKrwSell, hasUsdSell };
  }, [transactionsWithPnL]);

  const hasKrw = krwSummary.holdingCount > 0 || realizedTotals.hasKrwSell;
  const hasUsd = usdSummary.holdingCount > 0 || realizedTotals.hasUsdSell;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Receipt className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                거래 내역 · 매매 손익 ({transactionsWithPnL.length}건)
              </h2>
              <p className="text-[11px] text-slate-500">
                매수 평가손익 및 매도 확정손익 한눈에 보기
              </p>
            </div>
          </div>

          <div className="flex rounded-xl bg-slate-100 p-0.5 text-[11px]">
            {(
              [
                { key: 'ALL', label: '전체' },
                { key: 'BUY', label: '매수' },
                { key: 'SELL', label: '매도' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setTypeFilter(opt.key)}
                className={`rounded-lg px-2 py-1 font-semibold transition ${
                  typeFilter === opt.key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* 매도 확정 손익 & 보유 평가 손익 요약 */}
        {(hasKrw || hasUsd) && (
          <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-xl bg-slate-50 px-2.5 py-2">
              <div className="text-slate-500">매도 확정 손익</div>
              <div className="mt-0.5 space-y-0.5 font-bold tabular-nums">
                {hasKrw && (
                  <div
                    className={
                      realizedTotals.krw > 0
                        ? 'text-emerald-600'
                        : realizedTotals.krw < 0
                          ? 'text-rose-600'
                          : 'text-slate-700'
                    }
                  >
                    {realizedTotals.krw > 0 ? '+' : ''}
                    {formatCurrency(realizedTotals.krw, 'KRW')}
                  </div>
                )}
                {hasUsd && (
                  <div
                    className={
                      realizedTotals.usd > 0
                        ? 'text-emerald-600'
                        : realizedTotals.usd < 0
                          ? 'text-rose-600'
                          : 'text-slate-700'
                    }
                  >
                    {realizedTotals.usd > 0 ? '+' : ''}
                    {formatCurrency(realizedTotals.usd, 'USD')}
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 px-2.5 py-2">
              <div className="text-slate-500">보유 평가 손익</div>
              <div className="mt-0.5 space-y-0.5 font-bold tabular-nums">
                {hasKrw && (
                  <div
                    className={
                      (krwSummary.totalUnrealizedPnL ?? 0) > 0
                        ? 'text-emerald-600'
                        : (krwSummary.totalUnrealizedPnL ?? 0) < 0
                          ? 'text-rose-600'
                          : 'text-slate-500'
                    }
                  >
                    {krwSummary.totalUnrealizedPnL !== null
                      ? `${krwSummary.totalUnrealizedPnL > 0 ? '+' : ''}${formatCurrency(krwSummary.totalUnrealizedPnL, 'KRW')}`
                      : '시세 대기'}
                  </div>
                )}
                {hasUsd && (
                  <div
                    className={
                      (usdSummary.totalUnrealizedPnL ?? 0) > 0
                        ? 'text-emerald-600'
                        : (usdSummary.totalUnrealizedPnL ?? 0) < 0
                          ? 'text-rose-600'
                          : 'text-slate-500'
                    }
                  >
                    {usdSummary.totalUnrealizedPnL !== null
                      ? `${usdSummary.totalUnrealizedPnL > 0 ? '+' : ''}${formatCurrency(usdSummary.totalUnrealizedPnL, 'USD')}`
                      : '시세 대기'}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 거래 내역 리스트 */}
      <div className="p-3">
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
            표시할 거래 내역이 없습니다.
          </div>
        ) : (
          <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
            {filtered.map((tx) => {
              const pnl = tx.pnlAmount;
              const isGain = pnl !== null && pnl > 0;
              const isLoss = pnl !== null && pnl < 0;
              const pnlColor = isGain
                ? 'text-emerald-600'
                : isLoss
                  ? 'text-rose-600'
                  : 'text-slate-500';
              const kindLabel =
                tx.type === 'SELL'
                  ? isGain
                    ? '매도 이익'
                    : isLoss
                      ? '매도 손실'
                      : '매도 보합'
                  : isGain
                    ? '매수 이익'
                    : isLoss
                      ? '매수 손실'
                      : '보합';

              return (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2.5 text-xs transition hover:border-slate-200 hover:bg-white"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          tx.type === 'BUY'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {tx.type === 'BUY' ? '매수' : '매도'}
                      </span>
                      <span className="truncate font-bold text-slate-900">{tx.ticker}</span>
                      <span className="text-[10px] text-slate-400">{tx.date}</span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      {formatCurrency(tx.price, tx.currency)} × {formatNumber(tx.quantity)}주 (
                      {formatCurrency(tx.totalAmount, tx.currency)})
                    </div>
                  </div>

                  <div className="shrink-0 text-right tabular-nums">
                    {tx.pnlKind === 'CLOSED' ? (
                      <span className="rounded-md bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        매도 완료
                      </span>
                    ) : pnl !== null ? (
                      <>
                        <div className={`font-bold ${pnlColor}`}>
                          {pnl > 0 ? '+' : ''}
                          {formatCurrency(pnl, tx.currency)}
                        </div>
                        <div className={`text-[10px] font-semibold ${pnlColor}`}>
                          {kindLabel}
                          {tx.pnlRate !== null
                            ? ` (${tx.pnlRate > 0 ? '+' : ''}${tx.pnlRate.toFixed(2)}%)`
                            : ''}
                        </div>
                      </>
                    ) : (
                      <span className="text-[10px] text-slate-400">현재가 대기</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
