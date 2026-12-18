import React from 'react';
import {
  Activity,
  DollarSign,
  Radio,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { MarketIndexQuote } from '../utils/marketData';

interface MarketIndicesPanelProps {
  indices: MarketIndexQuote[];
  usdKrwRate: number | null;
  isRefreshing: boolean;
  autoRefreshEnabled: boolean;
  lastUpdatedAt: number | null;
  secondsUntilRefresh: number;
  onToggleAutoRefresh: () => void;
  onRefreshNow: () => void;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const min = Math.floor(safe / 60);
  const sec = safe % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

function formatIndexNumber(value: number): string {
  return value.toLocaleString('ko-KR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const MarketIndicesPanel: React.FC<MarketIndicesPanelProps> = ({
  indices,
  usdKrwRate,
  isRefreshing,
  autoRefreshEnabled,
  lastUpdatedAt,
  secondsUntilRefresh,
  onToggleAutoRefresh,
  onRefreshNow,
}) => {
  const lastSyncLabel = lastUpdatedAt
    ? new Date(lastUpdatedAt).toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  return (
    <aside className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* 상단 헤더 */}
      <div className="border-b border-slate-100 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">주요 시장 지수</h2>
              <p className="text-[11px] text-slate-500">코스피 · 코스닥 · 나스닥 · 다우</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRefreshNow}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            {isRefreshing ? '갱신 중...' : '새로고침'}
          </button>
        </div>

        {/* 5분 자동 갱신 컨트롤 바 */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px]">
          <button
            type="button"
            onClick={onToggleAutoRefresh}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-semibold transition ${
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
            5분 자동 업데이트 {autoRefreshEnabled ? 'ON' : 'OFF'}
          </button>

          <span className="text-slate-500 tabular-nums">
            {lastSyncLabel ? `갱신 ${lastSyncLabel}` : '시세 조회 중'}
            {autoRefreshEnabled ? ` · ${formatCountdown(secondsUntilRefresh)} 후` : ''}
          </span>
        </div>
      </div>

      {/* 4대 지수 카드 목록 */}
      <div className="space-y-3 p-4">
        {indices.map((idx) => {
          const isUp = (idx.change ?? 0) > 0;
          const isDown = (idx.change ?? 0) < 0;
          const changeColor = isUp
            ? 'text-emerald-600'
            : isDown
              ? 'text-rose-600'
              : 'text-slate-500';
          const badgeBg = isUp
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : isDown
              ? 'bg-rose-50 text-rose-700 border-rose-200'
              : 'bg-slate-100 text-slate-600 border-slate-200';

          return (
            <div
              key={idx.id}
              className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 transition hover:border-indigo-200 hover:bg-white"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        idx.market === 'KRX'
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'bg-sky-50 text-sky-700'
                      }`}
                    >
                      {idx.market}
                    </span>
                    <span className="text-sm font-bold text-slate-900">{idx.name}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-400">{idx.symbol}</div>
                </div>

                {idx.price !== null ? (
                  <div className="text-right tabular-nums">
                    <div className="text-lg font-bold tracking-tight text-slate-900">
                      {formatIndexNumber(idx.price)}
                    </div>
                    {idx.change !== null && idx.changePercent !== null && (
                      <div
                        className={`mt-0.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badgeBg}`}
                      >
                        {isUp ? (
                          <TrendingUp className="h-3 w-3" />
                        ) : isDown ? (
                          <TrendingDown className="h-3 w-3" />
                        ) : null}
                        <span>
                          {idx.change > 0 ? '+' : ''}
                          {formatIndexNumber(idx.change)} ({idx.changePercent > 0 ? '+' : ''}
                          {idx.changePercent.toFixed(2)}%)
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-right text-xs text-slate-400">
                    {idx.error ? '조회 실패' : '불러오는 중...'}
                  </div>
                )}
              </div>

              {idx.price !== null && (idx.dayLow !== null || idx.dayHigh !== null || idx.previousClose !== null) && (
                <div className="mt-2.5 flex items-center justify-between border-t border-slate-200/60 pt-2 text-[11px] text-slate-500 tabular-nums">
                  <span>
                    전일{' '}
                    {idx.previousClose !== null ? formatIndexNumber(idx.previousClose) : '-'}
                  </span>
                  {idx.dayLow !== null && idx.dayHigh !== null && (
                    <span>
                      일중 {formatIndexNumber(idx.dayLow)} ~ {formatIndexNumber(idx.dayHigh)}
                    </span>
                  )}
                </div>
              )}

              {idx.error && (
                <p className={`mt-1 text-[11px] ${changeColor}`}>{idx.error}</p>
              )}
            </div>
          );
        })}

        {/* 참고 원/달러 환율 카드 */}
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-indigo-50/40 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-700">
            <DollarSign className="h-4 w-4 text-indigo-600" />
            <span>원/달러 환율 (USD/KRW)</span>
          </div>
          <span className="font-bold text-slate-900 tabular-nums">
            {usdKrwRate
              ? `${usdKrwRate.toLocaleString('ko-KR', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}원`
              : '조회 중...'}
          </span>
        </div>
      </div>
    </aside>
  );
};
