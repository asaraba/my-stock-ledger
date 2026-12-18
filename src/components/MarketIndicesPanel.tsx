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

const TIMEFRAME_OPTIONS: Array<{
  value: IndexTimeframe;
  label: string;
  desc: string;
}> = [
  { value: 'day', label: '일', desc: '일봉 (3개월)' },
  { value: 'week', label: '주', desc: '주봉 (1년)' },
  { value: 'month', label: '월', desc: '월봉 (5년)' },
  { value: 'year', label: '년', desc: '연봉 (10년)' },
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

/**
 * 단일 지수용 인터랙티브 SVG 캔들차트(일봉/주봉/월봉/연봉)
 * - 상승(양봉): 빨간색(#ef4444) / 하락(음봉): 파란색(#2563eb)
 */
const CandlestickChart: React.FC<{
  candles: IndexCandle[];
  isLoading: boolean;
}> = ({ candles, isLoading }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (candles.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white text-xs text-slate-400">
        {isLoading ? '차트 데이터를 불러오는 중...' : '표시할 캔들 데이터가 없습니다.'}
      </div>
    );
  }

  const width = 560;
  const height = 210;
  const padTop = 12;
  const padBottom = 24;
  const padLeft = 8;
  const padRight = 58;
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
  const bodyWidth = Math.max(3, Math.min(18, step * 0.64));

  const yTicks = [0, 0.33, 0.67, 1].map((ratio) => {
    const val = yMax - ratio * ySpan;
    return { y: padTop + ratio * plotH, label: formatIndexNumber(val) };
  });

  const xTickIndices = Array.from(
    new Set([
      0,
      Math.floor((candles.length - 1) * 0.33),
      Math.floor((candles.length - 1) * 0.67),
      candles.length - 1,
    ]),
  ).filter((i) => i >= 0 && i < candles.length);

  const activeIdx =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < candles.length
      ? hoveredIdx
      : candles.length - 1;
  const activeCandle = candles[activeIdx];
  const prevCandle = activeIdx > 0 ? candles[activeIdx - 1] : null;
  const candleChangePct =
    prevCandle && prevCandle.close > 0
      ? ((activeCandle.close - prevCandle.close) / prevCandle.close) * 100
      : null;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * width;
    const relX = svgX - padLeft;
    const idx = Math.floor(relX / step);
    if (idx >= 0 && idx < candles.length) {
      setHoveredIdx(idx);
    } else {
      setHoveredIdx(null);
    }
  };

  return (
    <div className="space-y-1.5">
      {/* OHLC 요약 정보 바 */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-slate-600 tabular-nums border border-slate-100">
        <span className="font-semibold text-slate-800">{activeCandle.fullDate}</span>
        <div className="flex flex-wrap items-center gap-2">
          <span>시 {formatIndexNumber(activeCandle.open)}</span>
          <span className="text-rose-500">고 {formatIndexNumber(activeCandle.high)}</span>
          <span className="text-blue-600">저 {formatIndexNumber(activeCandle.low)}</span>
          <span className="font-semibold text-slate-900">
            종 {formatIndexNumber(activeCandle.close)}
          </span>
          {candleChangePct !== null && (
            <span
              className={`font-semibold ${
                candleChangePct > 0
                  ? 'text-rose-500'
                  : candleChangePct < 0
                    ? 'text-blue-600'
                    : 'text-slate-500'
              }`}
            >
              ({candleChangePct > 0 ? '+' : ''}
              {candleChangePct.toFixed(2)}%)
            </span>
          )}
        </div>
      </div>

      {/* SVG 캔들스틱 차트 */}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredIdx(null)}
        className="h-48 w-full select-none overflow-visible rounded-xl bg-white border border-slate-100"
        role="img"
        aria-label="지수 캔들 차트"
      >
        {/* 수평 눈금선 & 우측 Y축 가격 */}
        {yTicks.map((tick, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              y1={tick.y}
              x2={padLeft + plotW}
              y2={tick.y}
              stroke="#e2e8f0"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            <text
              x={padLeft + plotW + 6}
              y={tick.y + 3.5}
              fill="#64748b"
              fontSize="10"
              className="tabular-nums"
            >
              {tick.label}
            </text>
          </g>
        ))}

        {/* 호버 수직 가이드라인 */}
        {hoveredIdx !== null && (
          <line
            x1={padLeft + (hoveredIdx + 0.5) * step}
            y1={padTop}
            x2={padLeft + (hoveredIdx + 0.5) * step}
            y2={padTop + plotH}
            stroke="#94a3b8"
            strokeDasharray="3 3"
            strokeWidth={1}
          />
        )}

        {/* 캔들(꼬리 + 몸통) */}
        {candles.map((c, idx) => {
          const cx = padLeft + (idx + 0.5) * step;
          const yHigh = toY(c.high);
          const yLow = toY(c.low);
          const yOpen = toY(c.open);
          const yClose = toY(c.close);

          const isBull = c.close >= c.open;
          const color = isBull ? '#ef4444' : '#2563eb';
          const bodyTop = Math.min(yOpen, yClose);
          const bodyHeight = Math.max(2, Math.abs(yClose - yOpen));
          const isHovered = hoveredIdx === idx;

          return (
            <g key={c.timestamp + '-' + idx}>
              <line
                x1={cx}
                y1={yHigh}
                x2={cx}
                y2={yLow}
                stroke={color}
                strokeWidth={isHovered ? 1.8 : 1.2}
              />
              <rect
                x={cx - bodyWidth / 2}
                y={bodyTop}
                width={bodyWidth}
                height={bodyHeight}
                rx={0.8}
                fill={color}
                opacity={hoveredIdx !== null && !isHovered ? 0.72 : 1}
              />
            </g>
          );
        })}

        {/* 하단 X축 날짜 레이블 */}
        {xTickIndices.map((idx) => {
          const cx = padLeft + (idx + 0.5) * step;
          const anchor =
            idx === 0 ? 'start' : idx === candles.length - 1 ? 'end' : 'middle';
          return (
            <text
              key={idx}
              x={cx}
              y={height - 6}
              textAnchor={anchor}
              fill="#64748b"
              fontSize="10"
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

  const activeTimeframeMeta =
    TIMEFRAME_OPTIONS.find((opt) => opt.value === timeframe) ?? TIMEFRAME_OPTIONS[0];

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* 상단 헤더 & 단위(일/주/월/년) & 5분 자동 업데이트 컨트롤 */}
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Activity className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">주요 시장 지수</h2>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                {activeTimeframeMeta.desc}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              코스피 · 코스닥 · 나스닥 · 다우 캔들 차트 (빨강 양봉 / 파랑 음봉)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* 일 / 주 / 월 / 년 단위 선택 */}
          <div
            role="tablist"
            aria-label="지수 차트 단위 선택"
            className="inline-flex rounded-xl bg-slate-100 p-1"
          >
            {TIMEFRAME_OPTIONS.map((opt) => {
              const active = timeframe === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onTimeframeChange(opt.value)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* 5분 자동 업데이트 토글 + 카운트다운 */}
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
            5분 자동 업데이트 {autoRefreshEnabled ? 'ON' : 'OFF'}
          </button>

          <span className="text-[11px] text-slate-500 tabular-nums">
            {lastSyncLabel ? `갱신 ${lastSyncLabel}` : '조회 중'}
            {autoRefreshEnabled ? ` · ${formatCountdown(secondsUntilRefresh)} 후` : ''}
          </span>

          {/* 환율 배지 */}
          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 tabular-nums">
            <DollarSign className="h-3 w-3 text-indigo-600" />
            {usdKrwRate
              ? `${usdKrwRate.toLocaleString('ko-KR', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}원`
              : '환율 조회 중'}
          </span>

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
      </div>

      {/* 2열 나란히(2x2) 캔들 차트 그리드 */}
      <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
        {indices.map((idx) => {
          const isUp = (idx.change ?? 0) > 0;
          const isDown = (idx.change ?? 0) < 0;
          const badgeBg = isUp
            ? 'bg-rose-50 text-rose-600 border-rose-200'
            : isDown
              ? 'bg-blue-50 text-blue-600 border-blue-200'
              : 'bg-slate-100 text-slate-600 border-slate-200';

          return (
            <article
              key={idx.id}
              className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-3.5 transition hover:border-indigo-200"
            >
              {/* 지수 카드 헤더 */}
              <div className="mb-2.5 flex flex-wrap items-start justify-between gap-2">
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
                    <h3 className="text-sm font-bold text-slate-900">{idx.name}</h3>
                    <span className="font-mono text-[11px] text-slate-400">{idx.symbol}</span>
                  </div>
                </div>

                {idx.price !== null ? (
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="text-lg font-bold tracking-tight text-slate-900">
                      {formatIndexNumber(idx.price)}
                    </span>
                    {idx.change !== null && idx.changePercent !== null && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badgeBg}`}
                      >
                        {isUp ? (
                          <TrendingUp className="h-3 w-3" />
                        ) : isDown ? (
                          <TrendingDown className="h-3 w-3" />
                        ) : null}
                        {idx.change > 0 ? '+' : ''}
                        {formatIndexNumber(idx.change)} ({idx.changePercent > 0 ? '+' : ''}
                        {idx.changePercent.toFixed(2)}%)
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-xs text-slate-400">
                    {idx.error ? '조회 실패' : '불러오는 중...'}
                  </span>
                )}
              </div>

              {/* 캔들 차트 */}
              <CandlestickChart candles={idx.candles} isLoading={isRefreshing} />

              {idx.error && <p className="mt-1.5 text-[11px] text-rose-600">{idx.error}</p>}
            </article>
          );
        })}
      </div>
    </section>
  );
};
