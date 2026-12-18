import type { Currency, PortfolioPosition } from '../types/stock';

const SYMBOL_CACHE_KEY = 'stock_ledger_symbol_cache_v1';

export interface LiveQuoteResult {
  positionKey: string;
  symbol: string;
  price: number;
  previousClose: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  currency: string;
  marketTime: number | null;
}

export interface BatchQuoteResult {
  prices: Record<string, number>;
  quotes: Record<string, LiveQuoteResult>;
  errors: Record<string, string>;
  usdKrwRate: number | null;
  fetchedAt: number;
}

export type IndexTimeframe = 'day' | 'week' | 'month' | 'year';

export interface IndexCandle {
  timestamp: number;
  label: string;
  fullDate: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface MarketIndexDefinition {
  id: 'KOSPI' | 'KOSDAQ' | 'NASDAQ' | 'DOW';
  symbol: string;
  yahooSymbol: string;
  name: string;
  market: 'KRX' | 'US';
  timeZone: string;
}

export interface MarketIndexQuote extends MarketIndexDefinition {
  timeframe: IndexTimeframe;
  price: number | null;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  tradedAtLabel: string | null;
  candles: IndexCandle[];
  error?: string;
}

export const MARKET_INDICES: MarketIndexDefinition[] = [
  {
    id: 'KOSPI',
    symbol: 'KOSPI',
    yahooSymbol: '^KS11',
    name: '코스피 지수',
    market: 'KRX',
    timeZone: 'Asia/Seoul',
  },
  {
    id: 'KOSDAQ',
    symbol: 'KOSDAQ',
    yahooSymbol: '^KQ11',
    name: '코스닥 지수',
    market: 'KRX',
    timeZone: 'Asia/Seoul',
  },
  {
    id: 'NASDAQ',
    symbol: '.IXIC',
    yahooSymbol: '^IXIC',
    name: '나스닥 지수',
    market: 'US',
    timeZone: 'America/New_York',
  },
  {
    id: 'DOW',
    symbol: '.DJI',
    yahooSymbol: '^DJI',
    name: '다우 지수',
    market: 'US',
    timeZone: 'America/New_York',
  },
];

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        currency?: string;
        exchangeTimezoneName?: string;
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        regularMarketDayHigh?: number;
        regularMarketDayLow?: number;
        regularMarketTime?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
        }>;
      };
    }>;
  };
}

interface YahooSearchResponse {
  quotes?: Array<{
    symbol?: string;
    quoteType?: string;
  }>;
}

interface NaverAutocompleteResponse {
  items?: Array<{
    code?: string;
    name?: string;
    typeCode?: string;
    nationCode?: string;
  }>;
}

interface NaverRealtimeResponse {
  datas?: Array<{
    itemCode?: string;
    closePrice?: string;
    openPrice?: string;
    highPrice?: string;
    lowPrice?: string;
    localTradedAt?: string;
    compareToPreviousClosePrice?: string;
    fluctuationsRatio?: string;
  }>;
}

interface NaverDomesticChartItem {
  localDate?: string;
  openPrice?: number;
  highPrice?: number;
  lowPrice?: number;
  closePrice?: number;
}

interface NaverWorldPriceItem {
  localTradedAt?: string;
  openPrice?: string;
  highPrice?: string;
  lowPrice?: string;
  closePrice?: string;
  compareToPreviousClosePrice?: string;
  fluctuationsRatio?: string;
}

function loadSymbolCache(): Record<string, string> {
  try {
    const raw = localStorage.getItem(SYMBOL_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveSymbolCache(cache: Record<string, string>): void {
  try {
    localStorage.setItem(SYMBOL_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // localStorage 예외 무시
  }
}

function parseNumericString(val: string | number | undefined | null): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val !== 'string') return null;
  const cleaned = val.replace(/,/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function appendCacheBuster(pathOrUrl: string): string {
  const sep = pathOrUrl.includes('?') ? '&' : '?';
  return `${pathOrUrl}${sep}_t=${Date.now()}`;
}

/**
 * 로컬 Vite 프록시 또는 Netlify Functions 프록시(/api/...)를 캐시 없이(no-store) 우선 호출하고,
 * 프록시가 없는 정적 호스팅 환경에서는 공개 CORS 프록시로 폴백합니다.
 */
async function fetchJsonWithProxyFallback<T>(localPath: string, remoteUrl: string): Promise<T> {
  const bustedLocal = appendCacheBuster(localPath);
  const bustedRemote = appendCacheBuster(remoteUrl);

  try {
    const localRes = await fetch(bustedLocal, { cache: 'no-store' });
    const contentType = localRes.headers.get('content-type') ?? '';
    if (localRes.ok && contentType.includes('application/json')) {
      return (await localRes.json()) as T;
    }
  } catch {
    // 로컬/서버리스 프록시 실패 시 폴백 시도
  }

  const fallbackRes = await fetch(
    `https://corsproxy.io/?${encodeURIComponent(bustedRemote)}`,
    { cache: 'no-store' },
  );
  if (!fallbackRes.ok) {
    throw new Error(`HTTP ${fallbackRes.status}`);
  }
  return (await fallbackRes.json()) as T;
}

/**
 * Yahoo Finance 차트 API에서 단일 심볼의 시세/캔들 데이터를 조회합니다.
 */
async function fetchYahooChart(
  symbol: string,
  interval = '1d',
  range = '1d',
): Promise<{
  quote: LiveQuoteResult | null;
  rawResult?: NonNullable<YahooChartResponse['chart']>['result'];
}> {
  const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}`;
  const data = await fetchJsonWithProxyFallback<YahooChartResponse>(
    `/api/yahoo${path}`,
    `https://query1.finance.yahoo.com${path}`,
  );

  const meta = data?.chart?.result?.[0]?.meta;
  const price = meta?.regularMarketPrice;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    return { quote: null };
  }

  const prevClose =
    typeof meta?.chartPreviousClose === 'number' && Number.isFinite(meta.chartPreviousClose)
      ? meta.chartPreviousClose
      : typeof meta?.previousClose === 'number' && Number.isFinite(meta.previousClose)
        ? meta.previousClose
        : null;

  return {
    quote: {
      positionKey: '',
      symbol: meta?.symbol ?? symbol,
      price,
      previousClose: prevClose,
      dayHigh:
        typeof meta?.regularMarketDayHigh === 'number' && Number.isFinite(meta.regularMarketDayHigh)
          ? meta.regularMarketDayHigh
          : null,
      dayLow:
        typeof meta?.regularMarketDayLow === 'number' && Number.isFinite(meta.regularMarketDayLow)
          ? meta.regularMarketDayLow
          : null,
      currency: meta?.currency ?? '',
      marketTime: typeof meta?.regularMarketTime === 'number' ? meta.regularMarketTime : null,
    },
    rawResult: data?.chart?.result,
  };
}

function formatDateInTimeZone(
  epochSeconds: number,
  timeZone: string,
): { year: string; month: string; day: string } {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(epochSeconds * 1000));
  const [year, month, day] = formatted.split('-');
  return { year, month, day };
}

function formatNaverDateRange(timeframe: IndexTimeframe): {
  period: 'day' | 'week' | 'month';
  startDateTime: string;
  endDateTime: string;
} {
  const end = new Date();
  const daysBack =
    timeframe === 'day'
      ? 62
      : timeframe === 'week'
        ? 365
        : timeframe === 'month'
          ? 365 * 3
          : 365 * 10;
  const start = new Date(end.getTime() - daysBack * 24 * 60 * 60 * 1000);
  const toYmd = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .format(d)
      .replace(/-/g, '');

  const period =
    timeframe === 'day' ? 'day' : timeframe === 'week' ? 'week' : 'month';

  return {
    period,
    startDateTime: `${toYmd(start)}0000`,
    endDateTime: `${toYmd(end)}2359`,
  };
}

function formatTradedAtLabel(isoString?: string | null): string | null {
  if (!isoString) return null;
  const match = isoString.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})/);
  if (!match) return null;
  return `${match[2]}/${match[3]} ${match[4]}`;
}

function aggregateCandlesByYear(candles: IndexCandle[]): IndexCandle[] {
  const byYear = new Map<string, IndexCandle>();
  for (const c of candles) {
    const year = c.fullDate.slice(0, 4);
    const existing = byYear.get(year);
    if (!existing) {
      byYear.set(year, {
        timestamp: c.timestamp,
        label: `${year.slice(2)}년`,
        fullDate: `${year}년`,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.timestamp = c.timestamp;
    }
  }
  return Array.from(byYear.values());
}

/**
 * 네이버 증권 실시간 API를 통해 코스피·코스닥 지수 및 일/주/월/년봉 데이터를 조회합니다.
 */
async function fetchKoreanIndicesFromNaver(timeframe: IndexTimeframe): Promise<{
  KOSPI?: MarketIndexQuote;
  KOSDAQ?: MarketIndexQuote;
}> {
  const { period, startDateTime, endDateTime } = formatNaverDateRange(timeframe);

  const [realtimeData, kospiChart, kosdaqChart] = await Promise.all([
    fetchJsonWithProxyFallback<NaverRealtimeResponse>(
      '/api/naver-poll/api/realtime/domestic/index/KOSPI,KOSDAQ',
      'https://polling.finance.naver.com/api/realtime/domestic/index/KOSPI,KOSDAQ',
    ),
    fetchJsonWithProxyFallback<NaverDomesticChartItem[]>(
      `/api/naver-api/chart/domestic/index/KOSPI/${period}?startDateTime=${startDateTime}&endDateTime=${endDateTime}`,
      `https://api.stock.naver.com/chart/domestic/index/KOSPI/${period}?startDateTime=${startDateTime}&endDateTime=${endDateTime}`,
    ),
    fetchJsonWithProxyFallback<NaverDomesticChartItem[]>(
      `/api/naver-api/chart/domestic/index/KOSDAQ/${period}?startDateTime=${startDateTime}&endDateTime=${endDateTime}`,
      `https://api.stock.naver.com/chart/domestic/index/KOSDAQ/${period}?startDateTime=${startDateTime}&endDateTime=${endDateTime}`,
    ),
  ]);

  const buildKoreanIndex = (
    def: MarketIndexDefinition,
    chartItems: NaverDomesticChartItem[],
  ): MarketIndexQuote | undefined => {
    const rt = realtimeData.datas?.find((d) => d.itemCode === def.id);
    const livePrice = parseNumericString(rt?.closePrice);
    const liveOpen = parseNumericString(rt?.openPrice);
    const liveHigh = parseNumericString(rt?.highPrice);
    const liveLow = parseNumericString(rt?.lowPrice);

    let candles: IndexCandle[] = [];
    for (const item of chartItems) {
      if (
        !item.localDate ||
        typeof item.openPrice !== 'number' ||
        typeof item.highPrice !== 'number' ||
        typeof item.lowPrice !== 'number' ||
        typeof item.closePrice !== 'number'
      ) {
        continue;
      }
      const y = item.localDate.slice(0, 4);
      const m = item.localDate.slice(4, 6);
      const d = item.localDate.slice(6, 8);
      candles.push({
        timestamp: Date.parse(`${y}-${m}-${d}T00:00:00+09:00`) / 1000,
        label: timeframe === 'day' ? `${m}/${d}` : `${y.slice(2)}.${m}`,
        fullDate: `${y}-${m}-${d}`,
        open: item.openPrice,
        high: item.highPrice,
        low: item.lowPrice,
        close: item.closePrice,
      });
    }

    if (timeframe === 'year') {
      candles = aggregateCandlesByYear(candles);
    }

    // 실시간 폴링 최신가로 마지막 캔들 동기화
    if (rt?.localTradedAt && livePrice !== null && candles.length > 0) {
      const rtDate = rt.localTradedAt.slice(0, 10);
      const last = candles[candles.length - 1];
      if (timeframe === 'day') {
        if (last.fullDate === rtDate) {
          last.close = livePrice;
          if (liveOpen !== null) last.open = liveOpen;
          if (liveHigh !== null) last.high = Math.max(last.high, liveHigh, livePrice);
          if (liveLow !== null) last.low = Math.min(last.low, liveLow, livePrice);
        } else {
          candles.push({
            timestamp: Date.parse(`${rtDate}T00:00:00+09:00`) / 1000,
            label: `${rtDate.slice(5, 7)}/${rtDate.slice(8, 10)}`,
            fullDate: rtDate,
            open: liveOpen ?? livePrice,
            high: liveHigh ?? livePrice,
            low: liveLow ?? livePrice,
            close: livePrice,
          });
        }
      } else {
        last.close = livePrice;
        if (liveHigh !== null) last.high = Math.max(last.high, liveHigh, livePrice);
        if (liveLow !== null) last.low = Math.min(last.low, liveLow, livePrice);
      }
    }

    const latestClose = livePrice ?? candles[candles.length - 1]?.close ?? null;
    if (latestClose === null) return undefined;

    return {
      ...def,
      timeframe,
      price: latestClose,
      previousClose: candles.length >= 2 ? candles[candles.length - 2].close : null,
      change: parseNumericString(rt?.compareToPreviousClosePrice),
      changePercent: parseNumericString(rt?.fluctuationsRatio),
      dayHigh: liveHigh,
      dayLow: liveLow,
      tradedAtLabel: formatTradedAtLabel(rt?.localTradedAt),
      candles,
    };
  };

  const kospiDef = MARKET_INDICES.find((m) => m.id === 'KOSPI')!;
  const kosdaqDef = MARKET_INDICES.find((m) => m.id === 'KOSDAQ')!;

  return {
    KOSPI: buildKoreanIndex(kospiDef, Array.isArray(kospiChart) ? kospiChart : []),
    KOSDAQ: buildKoreanIndex(kosdaqDef, Array.isArray(kosdaqChart) ? kosdaqChart : []),
  };
}

/**
 * 네이버 증권 해외지수 API(일봉) 및 Yahoo Finance(주/월/년봉)를 조합해 나스닥·다우 지수를 조회합니다.
 */
async function fetchUsIndex(
  def: MarketIndexDefinition,
  timeframe: IndexTimeframe,
): Promise<MarketIndexQuote> {
  // 최신 실시간/종가 기준 데이터는 네이버 해외지수 API에서 우선 확보
  const naverPath = `/index/${encodeURIComponent(def.symbol)}/price?page=1&pageSize=${timeframe === 'day' ? 45 : 2}`;
  const naverRows = await fetchJsonWithProxyFallback<NaverWorldPriceItem[]>(
    `/api/naver-api${naverPath}`,
    `https://api.stock.naver.com${naverPath}`,
  ).catch(() => null);

  const latestNaver = Array.isArray(naverRows) && naverRows.length > 0 ? naverRows[0] : null;
  const naverPrice = parseNumericString(latestNaver?.closePrice);

  if (timeframe === 'day' && Array.isArray(naverRows) && naverRows.length > 0) {
    const chronological = [...naverRows].reverse();
    const candles: IndexCandle[] = [];
    for (const row of chronological) {
      const open = parseNumericString(row.openPrice);
      const high = parseNumericString(row.highPrice);
      const low = parseNumericString(row.lowPrice);
      const close = parseNumericString(row.closePrice);
      const datePart = row.localTradedAt?.slice(0, 10);
      if (!datePart || open === null || high === null || low === null || close === null) {
        continue;
      }
      candles.push({
        timestamp: Date.parse(`${datePart}T16:00:00-05:00`) / 1000,
        label: `${datePart.slice(5, 7)}/${datePart.slice(8, 10)}`,
        fullDate: datePart,
        open,
        high,
        low,
        close,
      });
    }

    if (naverPrice !== null) {
      return {
        ...def,
        timeframe,
        price: naverPrice,
        previousClose: candles.length >= 2 ? candles[candles.length - 2].close : null,
        change: parseNumericString(latestNaver?.compareToPreviousClosePrice),
        changePercent: parseNumericString(latestNaver?.fluctuationsRatio),
        dayHigh: parseNumericString(latestNaver?.highPrice),
        dayLow: parseNumericString(latestNaver?.lowPrice),
        tradedAtLabel: formatTradedAtLabel(latestNaver?.localTradedAt),
        candles,
      };
    }
  }

  // 주봉/월봉/년봉 또는 일봉 폴백은 Yahoo Finance OHLC + 네이버 최신가 동기화
  const yahooFallback = await fetchIndexViaYahoo(def, timeframe);
  if (naverPrice !== null) {
    yahooFallback.price = naverPrice;
    yahooFallback.tradedAtLabel = formatTradedAtLabel(latestNaver?.localTradedAt);
    if (yahooFallback.candles.length > 0) {
      yahooFallback.candles[yahooFallback.candles.length - 1].close = naverPrice;
    }
  }
  return yahooFallback;
}

/**
 * Yahoo Finance 폴백으로 지수의 일/주/월/년봉 데이터를 조회합니다.
 */
async function fetchIndexViaYahoo(
  def: MarketIndexDefinition,
  timeframe: IndexTimeframe,
): Promise<MarketIndexQuote> {
  const interval =
    timeframe === 'week' ? '1wk' : timeframe === 'month' || timeframe === 'year' ? '1mo' : '1d';
  const range =
    timeframe === 'week'
      ? '1y'
      : timeframe === 'month'
        ? '3y'
        : timeframe === 'year'
          ? '10y'
          : '2mo';

  const { quote, rawResult } = await fetchYahooChart(def.yahooSymbol, interval, range);
  if (!quote) {
    return {
      ...def,
      timeframe,
      price: null,
      previousClose: null,
      change: null,
      changePercent: null,
      dayHigh: null,
      dayLow: null,
      tradedAtLabel: null,
      candles: [],
      error: '지수 데이터를 불러오지 못했습니다.',
    };
  }

  const entry = rawResult?.[0];
  const timeZone = entry?.meta?.exchangeTimezoneName || def.timeZone;
  const timestamps = entry?.timestamp ?? [];
  const q = entry?.indicators?.quote?.[0];
  let candles: IndexCandle[] = [];

  if (q) {
    for (let i = 0; i < timestamps.length; i += 1) {
      const ts = timestamps[i];
      const o = q.open?.[i];
      const h = q.high?.[i];
      const l = q.low?.[i];
      const c = q.close?.[i];
      if (
        typeof ts !== 'number' ||
        typeof o !== 'number' ||
        typeof h !== 'number' ||
        typeof l !== 'number' ||
        typeof c !== 'number'
      ) {
        continue;
      }
      const { year, month, day } = formatDateInTimeZone(ts, timeZone);
      candles.push({
        timestamp: ts,
        label: timeframe === 'day' ? `${month}/${day}` : `${year.slice(2)}.${month}`,
        fullDate: `${year}-${month}-${day}`,
        open: o,
        high: h,
        low: l,
        close: c,
      });
    }
  }

  if (timeframe === 'year') {
    candles = aggregateCandlesByYear(candles);
  }

  const change = quote.previousClose !== null ? quote.price - quote.previousClose : null;
  const changePercent =
    change !== null && quote.previousClose !== null && quote.previousClose > 0
      ? (change / quote.previousClose) * 100
      : null;

  return {
    ...def,
    timeframe,
    price: quote.price,
    previousClose: quote.previousClose,
    change,
    changePercent,
    dayHigh: quote.dayHigh,
    dayLow: quote.dayLow,
    tradedAtLabel: null,
    candles,
  };
}

/**
 * 실시간 USD/KRW 환율을 조회합니다. (Yahoo Finance `KRW=X`)
 */
export async function fetchUsdKrwRate(): Promise<number | null> {
  try {
    const { quote } = await fetchYahooChart('KRW=X');
    if (quote && Number.isFinite(quote.price) && quote.price > 0) {
      return quote.price;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 주요 4대 시장 지수(코스피, 코스닥, 나스닥, 다우)의 실시간 시세 및 지정 단위(일/주/월/년) 캔들을 조회합니다.
 */
export async function fetchMarketIndices(timeframe: IndexTimeframe = 'day'): Promise<{
  indices: MarketIndexQuote[];
  usdKrwRate: number | null;
  fetchedAt: number;
}> {
  const kospiDef = MARKET_INDICES.find((m) => m.id === 'KOSPI')!;
  const kosdaqDef = MARKET_INDICES.find((m) => m.id === 'KOSDAQ')!;
  const nasdaqDef = MARKET_INDICES.find((m) => m.id === 'NASDAQ')!;
  const dowDef = MARKET_INDICES.find((m) => m.id === 'DOW')!;

  const [usdKrwRate, koreanResult, nasdaqQuote, dowQuote] = await Promise.all([
    fetchUsdKrwRate(),
    fetchKoreanIndicesFromNaver(timeframe).catch(
      () => ({}) as { KOSPI?: MarketIndexQuote; KOSDAQ?: MarketIndexQuote },
    ),
    fetchUsIndex(nasdaqDef, timeframe).catch(() => fetchIndexViaYahoo(nasdaqDef, timeframe)),
    fetchUsIndex(dowDef, timeframe).catch(() => fetchIndexViaYahoo(dowDef, timeframe)),
  ]);

  const kospiQuote =
    koreanResult.KOSPI ?? (await fetchIndexViaYahoo(kospiDef, timeframe));
  const kosdaqQuote =
    koreanResult.KOSDAQ ?? (await fetchIndexViaYahoo(kosdaqDef, timeframe));

  return {
    indices: [kospiQuote, kosdaqQuote, nasdaqQuote, dowQuote],
    usdKrwRate,
    fetchedAt: Date.now(),
  };
}

/**
 * 네이버 증권 자동완성 API를 통해 한국 및 해외(미국) 종목명을 실제 시장 심볼로 변환합니다.
 */
async function resolveSymbolViaNaver(
  ticker: string,
  currency: Currency,
): Promise<string | null> {
  const queryPath = `/ac?q=${encodeURIComponent(ticker.trim())}&target=stock`;
  try {
    const data = await fetchJsonWithProxyFallback<NaverAutocompleteResponse>(
      `/api/naver-ac${queryPath}`,
      `https://ac.stock.naver.com${queryPath}`,
    );

    const items = data.items ?? [];
    const normalizedTarget = ticker.replace(/\s+/g, '').toUpperCase();

    if (currency === 'KRW') {
      const korItems = items.filter(
        (item) =>
          item.nationCode === 'KOR' &&
          typeof item.code === 'string' &&
          /^\d{6}$/.test(item.code),
      );
      if (korItems.length === 0) return null;

      const exact = korItems.find(
        (item) => (item.name ?? '').replace(/\s+/g, '').toUpperCase() === normalizedTarget,
      );
      const chosen = exact ?? korItems[0];
      if (!chosen.code) return null;

      const suffix = chosen.typeCode === 'KOSDAQ' ? '.KQ' : '.KS';
      return `${chosen.code}${suffix}`;
    }

    const foreignItems = items.filter(
      (item) =>
        item.nationCode !== 'KOR' &&
        typeof item.code === 'string' &&
        item.code.trim() !== '',
    );
    if (foreignItems.length === 0) return null;

    const usaItems = foreignItems.filter((item) => item.nationCode === 'USA');
    const pool = usaItems.length > 0 ? usaItems : foreignItems;

    const exact = pool.find(
      (item) =>
        (item.name ?? '').replace(/\s+/g, '').toUpperCase() === normalizedTarget ||
        (item.code ?? '').toUpperCase() === normalizedTarget,
    );
    const chosen = exact ?? pool[0];
    if (!chosen.code) return null;

    return chosen.code.trim().toUpperCase().replace(/\./g, '-');
  } catch {
    return null;
  }
}

/**
 * Yahoo Finance 검색 API를 통해 종목명/티커에 매칭되는 심볼을 찾습니다.
 */
async function resolveSymbolViaYahooSearch(
  ticker: string,
  currency: Currency,
): Promise<string | null> {
  const queryPath = `/v1/finance/search?q=${encodeURIComponent(ticker.trim())}&quotesCount=5&newsCount=0`;
  try {
    const data = await fetchJsonWithProxyFallback<YahooSearchResponse>(
      `/api/yahoo${queryPath}`,
      `https://query1.finance.yahoo.com${queryPath}`,
    );
    const quotes = (data.quotes ?? []).filter(
      (q) =>
        typeof q.symbol === 'string' &&
        (q.quoteType === 'EQUITY' || q.quoteType === 'ETF' || !q.quoteType),
    );
    if (quotes.length === 0) return null;

    if (currency === 'KRW') {
      const krQuote = quotes.find(
        (q) => q.symbol?.endsWith('.KS') || q.symbol?.endsWith('.KQ'),
      );
      if (krQuote?.symbol) return krQuote.symbol;
    }

    return quotes[0].symbol ?? null;
  } catch {
    return null;
  }
}

/**
 * 국내 주식(6자리 코드)은 네이버 실시간 폴링 API로 지연 없이 조회합니다.
 */
async function fetchKoreanStockRealtime(
  positionKey: string,
  symbolWithSuffix: string,
): Promise<LiveQuoteResult | null> {
  const codeMatch = symbolWithSuffix.match(/^(\d{6})\.(KS|KQ)$/i);
  if (!codeMatch) return null;

  const code = codeMatch[1];
  try {
    const data = await fetchJsonWithProxyFallback<NaverRealtimeResponse>(
      `/api/naver-poll/api/realtime/domestic/stock/${code}`,
      `https://polling.finance.naver.com/api/realtime/domestic/stock/${code}`,
    );
    const item = data.datas?.[0];
    const price = parseNumericString(item?.closePrice);
    if (price === null || price <= 0) return null;

    return {
      positionKey,
      symbol: symbolWithSuffix.toUpperCase(),
      price,
      previousClose: null,
      dayHigh: parseNumericString(item?.highPrice),
      dayLow: parseNumericString(item?.lowPrice),
      currency: 'KRW',
      marketTime: Date.now() / 1000,
    };
  } catch {
    return null;
  }
}

/**
 * 사용자 입력 종목명/티커 및 통화를 실제 시장 조회 심볼로 매핑하고 현재가를 가져옵니다.
 */
export async function fetchQuoteForPosition(
  positionKey: string,
  ticker: string,
  currency: Currency,
): Promise<LiveQuoteResult> {
  const trimmed = ticker.trim();
  const cache = loadSymbolCache();
  const cachedSymbol = cache[positionKey];

  const trySymbol = async (symbol: string): Promise<LiveQuoteResult | null> => {
    if (currency === 'KRW' && /^\d{6}\.(KS|KQ)$/i.test(symbol)) {
      const naverLive = await fetchKoreanStockRealtime(positionKey, symbol);
      if (naverLive) return naverLive;
    }

    const { quote } = await fetchYahooChart(symbol);
    if (!quote) return null;
    if (quote.currency && quote.currency.toUpperCase() !== currency) {
      return null;
    }
    return {
      ...quote,
      positionKey,
    };
  };

  if (cachedSymbol) {
    try {
      const hit = await trySymbol(cachedSymbol);
      if (hit) return hit;
    } catch {
      // 캐시가 유효하지 않으면 재탐색
    }
  }

  if (/\.(KS|KQ)$/i.test(trimmed)) {
    const direct = await trySymbol(trimmed.toUpperCase());
    if (direct) {
      cache[positionKey] = direct.symbol;
      saveSymbolCache(cache);
      return direct;
    }
  }

  if (currency === 'KRW') {
    if (/^\d{6}$/.test(trimmed)) {
      for (const suffix of ['.KS', '.KQ']) {
        const res = await trySymbol(`${trimmed}${suffix}`);
        if (res) {
          cache[positionKey] = res.symbol;
          saveSymbolCache(cache);
          return res;
        }
      }
    }

    const naverKrSymbol = await resolveSymbolViaNaver(trimmed, 'KRW');
    if (naverKrSymbol) {
      const res = await trySymbol(naverKrSymbol);
      if (res) {
        cache[positionKey] = res.symbol;
        saveSymbolCache(cache);
        return res;
      }
    }

    const yahooKrSymbol = await resolveSymbolViaYahooSearch(trimmed, 'KRW');
    if (yahooKrSymbol) {
      const res = await trySymbol(yahooKrSymbol);
      if (res) {
        cache[positionKey] = res.symbol;
        saveSymbolCache(cache);
        return res;
      }
    }

    throw new Error(`${trimmed} (KRW) 종목 시세를 찾지 못했습니다.`);
  }

  if (/^[A-Za-z0-9.-]{1,10}$/.test(trimmed)) {
    const directUsd = await trySymbol(trimmed.toUpperCase());
    if (directUsd) {
      cache[positionKey] = directUsd.symbol;
      saveSymbolCache(cache);
      return directUsd;
    }
  }

  const naverUsdSymbol = await resolveSymbolViaNaver(trimmed, 'USD');
  if (naverUsdSymbol) {
    const res = await trySymbol(naverUsdSymbol);
    if (res) {
      cache[positionKey] = res.symbol;
      saveSymbolCache(cache);
      return res;
    }
  }

  const searchedUsdSymbol = await resolveSymbolViaYahooSearch(trimmed, 'USD');
  if (searchedUsdSymbol) {
    const res = await trySymbol(searchedUsdSymbol);
    if (res) {
      cache[positionKey] = res.symbol;
      saveSymbolCache(cache);
      return res;
    }
  }

  throw new Error(`${trimmed} (USD) 종목 시세를 찾지 못했습니다.`);
}

/**
 * 보유 중인 전체 포트폴리오 종목의 최신 시장 현재가와 실시간 USD/KRW 환율을 일괄 조회합니다.
 */
export async function fetchPortfolioQuotes(
  positions: PortfolioPosition[],
): Promise<BatchQuoteResult> {
  const uniqueTargets = new Map<string, { ticker: string; currency: Currency }>();
  for (const pos of positions) {
    uniqueTargets.set(pos.key, { ticker: pos.ticker, currency: pos.currency });
  }

  const prices: Record<string, number> = {};
  const quotes: Record<string, LiveQuoteResult> = {};
  const errors: Record<string, string> = {};

  const [usdKrwRate] = await Promise.all([
    fetchUsdKrwRate(),
    ...Array.from(uniqueTargets.entries()).map(async ([key, info]) => {
      try {
        const quote = await fetchQuoteForPosition(key, info.ticker, info.currency);
        prices[key] = quote.price;
        quotes[key] = quote;
      } catch (err) {
        errors[key] = err instanceof Error ? err.message : '시세 조회 실패';
      }
    }),
  ]);

  return {
    prices,
    quotes,
    errors,
    usdKrwRate,
    fetchedAt: Date.now(),
  };
}
