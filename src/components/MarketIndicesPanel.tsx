import React, { useState } from 'react';
import {
  Activity,
  DollarSign,
  Radio,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  IndexCandle,
  IndexTimeframe,
  MarketIndexQuote,
} from '../utils/marketData';

interface MarketIndicesPanelProps {
  indices: MarketIndexQuote[];
  timeframe: IndexTimeframe;
  onTimeframeChange: (tf: IndexTimeframe) => void;
  usdKrwRate: number | null;
  isRefreshing: boolean;
  autoRefreshEnabled: boolean;
  lastUpdatedAt: number | null;
  secondsUntilRefresh: number;
  onToggleAutoRefresh: () => void;
  onRefreshNow: () => void;
}

const TIMEFRAME_BUTTONS: Array<{
  value: IndexTimeframe;
  label: string;
}> = [
  { value: 'day', label: '일봉' },
  { value: 'week', label: '주봉' },
  { value: 'month', label: '월봉' },
  { value: 'year', label: '년봉' },
];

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

function formatCompactAxisNumber(value: number): string {
  if (value >= 10000) {
    return Math.round(value).toLocaleString('ko-KR');
  }
  return value.toLocaleString('ko-KR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
}

/**
 * 우측 사이드바 2열 배치에 맞춘 컴팩트 SVG 캔들 차트
 * - 상승(양봉): 빨간색(#ef4444) / 하락(음봉): 파란색(#2563eb)
 */
const CompactCandlestickChart: React.FC<{
  candles: IndexCandle[];
  isLoading: boolean;
}> = ({ candles, isLoading }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (candles.length === 0) {
    return (
      <div className="flex h-28 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-white text-[11px] text-slate-400">
        {isLoading ? '불러오는 중...' : '데이터 없음'}
      </div>
    );
  }

  const width = 260;
  const height = 114;
  const padTop = 8;
  const padBottom = 16;
  const padLeft = 4;
  const padRight = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  let minPrice = Infinity;
  let maxPrice = -Infinity;
  for (const c of candles) {
    if (c.low < minPrice) minPrice = c.low;
    if (c.high > maxPrice) maxPrice = c.high;
  }

  const rawSpan = maxPrice - minPrice;
  const padding = rawSpan > 0 ? rawSpan * 0.08 : maxPrice * 0.02 || 1;
  const yMin = minPrice - padding;
  const yMax = maxPrice + padding;
  const ySpan = yMax - yMin || 1;

  const toY = (price: number) => padTop + ((yMax - price) / ySpan) * plotH;

  const step = plotW / candles.length;
  const bodyWidth = Math.max(2, Math.min(10, step * 0.65));

  const yTicks = [0, 0.5, 1].map((ratio) => {
    const val = yMax - ratio * ySpan;
    return { y: padTop + ratio * plotH, label: formatCompactAxisNumber(val) };
  });

  const xTickIndices = Array.from(
    new Set([0, Math.floor((candles.length - 1) * 0.5), candles.length - 1]),
  ).filter((i) => i >= 0 && i < candles.length);

  const activeIdx =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < candles.length
      ? hoveredIdx
      : candles.length - 1;
  const activeCandle = candles[activeIdx];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * width;
    const idx = Math.floor((svgX - padLeft) / step);
    if (idx >= 0 && idx < candles.length) {
      setHoveredIdx(idx);
    } else {
      setHoveredIdx(null);
    }
  };

  return (
    <div className="space-y-1">
      {/* 컴팩트 OHLC 바 */}
      <div className="flex flex-wrap items-center justify-between gap-1 rounded-md border border-slate-100 bg-white px-2 py-1 text-[10px] text-slate-600 tabular-nums">
        <span className="font-semibold text-slate-800">{activeCandle.label}</span>
        <div className="flex items-center gap-1.5">
          <span className="text-rose-500">고 {formatCompactAxisNumber(activeCandle.high)}</span>
          <span className="text-blue-600">저 {formatCompactAxisNumber(activeCandle.low)}</span>
          <span className="font-semibold text-slate-900">
            종 {formatCompactAxisNumber(activeCandle.close)}
          </span>
        </div>
      </div>

      {/* SVG 캔들 차트 */}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredIdx(null)}
        className="h-28 w-full select-none rounded-lg border border-slate-100 bg-white"
        role="img"
        aria-label="지수 캔들 차트"
      >
        {yTicks.map((tick, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              y1={tick.y}
              x2={padLeft + plotW}
              y2={tick.y}
              stroke="#e2e8f0"
              strokeDasharray="2 2"
              strokeWidth={0.8}
            />
            <text
              x={padLeft + plotW + 4}
              y={tick.y + 3}
              fill="#64748b"
              fontSize="8.5"
              className="tabular-nums"
            >
              {tick.label}
            </text>
          </g>
        ))}

        {hoveredIdx !== null && (
          <line
            x1={padLeft + (hoveredIdx + 0.5) * step}
            y1={padTop}
            x2={padLeft + (hoveredIdx + 0.5) * step}
            y2={padTop + plotH}
            stroke="#94a3b8"
            strokeDasharray="2 2"
            strokeWidth={0.8}
          />
        )}

        {candles.map((c, idx) => {
          const cx = padLeft + (idx + 0.5) * step;
          const yHigh = toY(c.high);
          const yLow = toY(c.low);
          const yOpen = toY(c.open);
          const yClose = toY(c.close);

          const isBull = c.close >= c.open;
          const color = isBull ? '#ef4444' : '#2563eb';
          const bodyTop = Math.min(yOpen, yClose);
          const bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));
          const isHovered = hoveredIdx === idx;

          return (
            <g key={c.timestamp + '-' + idx}>
              <line
                x1={cx}
                y1={yHigh}
                x2={cx}
                y2={yLow}
                stroke={color}
                strokeWidth={isHovered ? 1.5 : 1}
              />
              <rect
                x={cx - bodyWidth / 2}
                y={bodyTop}
                width={bodyWidth}
                height={bodyHeight}
                rx={0.5}
                fill={color}
                opacity={hoveredIdx !== null && !isHovered ? 0.72 : 1}
              />
            </g>
          );
        })}

        {xTickIndices.map((idx) => {
          const cx = padLeft + (idx + 0.5) * step;
          const anchor =
            idx === 0 ? 'start' : idx === candles.length - 1 ? 'end' : 'middle';
          return (
            <text
              key={idx}
              x={cx}
              y={height - 4}
              textAnchor={anchor}
              fill="#64748b"
              fontSize="8.5"
            >
              {candles[idx].label}
            </text>
          );
        })}
      </svg>
    </div>
  );
};

export const MarketIndicesPanel: React.FC<MarketIndicesPanelProps> = ({
  indices,
  timeframe,
  onTimeframeChange,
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
      <div className="border-b border-slate-100 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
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
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
            {isRefreshing ? '갱신 중...' : '새로고침'}
          </button>
        </div>

        {/* 일봉 / 주봉 / 월봉 / 년봉 클릭 버튼 */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="차트 봉 단위 선택"
            className="grid flex-1 grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1"
          >
            {TIMEFRAME_BUTTONS.map((btn) => {
              const active = timeframe === btn.value;
              return (
                <button
                  key={btn.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onTimeframeChange(btn.value)}
                  className={`rounded-lg py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 5분 자동 업데이트 상태 */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-2.5 py-1.5 text-[11px]">
          <button
            type="button"
            onClick={onToggleAutoRefresh}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold transition ${
              autoRefreshEnabled
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-white text-slate-500'
            }`}
          >
            <Radio
              className={`h-2.5 w-2.5 ${
                autoRefreshEnabled ? 'animate-pulse text-emerald-600' : 'text-slate-400'
              }`}
            />
            5분 자동 {autoRefreshEnabled ? 'ON' : 'OFF'}
          </button>

          <span className="text-slate-500 tabular-nums">
            {lastSyncLabel ? `${lastSyncLabel}` : '조회 중'}
            {autoRefreshEnabled ? ` · ${formatCountdown(secondsUntilRefresh)} 후` : ''}
          </span>
        </div>
      </div>

      {/* 2개씩 나란히(2열) 컴팩트 캔들 차트 그리드 */}
      <div className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2">
        {indices.map((idx) => {
          const isUp = (idx.change ?? 0) > 0;
          const isDown = (idx.change ?? 0) < 0;
          const changeColor = isUp
            ? 'text-rose-600'
            : isDown
              ? 'text-blue-600'
              : 'text-slate-500';

          return (
            <article
              key={idx.id}
              className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-2.5 transition hover:border-indigo-200"
            >
              {/* 지수 카드 헤더 */}
              <div className="mb-2 flex items-start justify-between gap-1">
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span
                      className={`rounded px-1 py-0.5 text-[9px] font-bold ${
                        idx.market === 'KRX'
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'bg-sky-50 text-sky-700'
                      }`}
                    >
                      {idx.market}
                    </span>
                    <h3 className="truncate text-xs font-bold text-slate-900">{idx.name}</h3>
                  </div>
                  <div className="font-mono text-[10px] text-slate-400">{idx.symbol}</div>
                </div>

                {idx.price !== null ? (
                  <div className="text-right tabular-nums">
                    <div className="text-xs font-bold text-slate-900">
                      {formatIndexNumber(idx.price)}
                    </div>
                    {idx.changePercent !== null && (
                      <div
                        className={`inline-flex items-center gap-0.5 text-[10px] font-semibold ${changeColor}`}
                      >
                        {isUp ? (
                          <TrendingUp className="h-2.5 w-2.5" />
                        ) : isDown ? (
                          <TrendingDown className="h-2.5 w-2.5" />
                        ) : null}
                        {idx.changePercent > 0 ? '+' : ''}
                        {idx.changePercent.toFixed(2)}%
                      </div>
                    )}
                  </div>
                ) : (
                  <span className="text-[10px] text-slate-400">
                    {idx.error ? '오류' : '...'}
                  </span>
                )}
              </div>

              {/* 컴팩트 캔들 차트 */}
              <CompactCandlestickChart candles={idx.candles} isLoading={isRefreshing} />

              {idx.error && <p className="mt-1 text-[10px] text-rose-600">{idx.error}</p>}
            </article>
          );
        })}
      </div>

      {/* 하단 원/달러 환율 */}
      <div className="border-t border-slate-100 px-3.5 py-2.5">
        <div className="flex items-center justify-between rounded-xl bg-indigo-50/40 px-3 py-2 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-700">
            <DollarSign className="h-3.5 w-3.5 text-indigo-600" />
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
