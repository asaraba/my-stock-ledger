import type { Currency, PortfolioPosition } from '../types/stock';

const SYMBOL_CACHE_KEY = 'stock_ledger_symbol_cache_v1';

export interface LiveQuoteResult {
  positionKey: string;
  symbol: string;
  price: number;
  previousClose: number | null;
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

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        currency?: string;
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        regularMarketTime?: number;
      };
    }>;
    error?: {
      code?: string;
      description?: string;
    };
  };
}

interface YahooSearchResponse {
  quotes?: Array<{
    symbol?: string;
    shortname?: string;
    longname?: string;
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

/**
 * 로컬 Vite 프록시(/api/...)를 우선 호출하고, 정적 호스팅 등 프록시가 없는 환경에서는
 * 공개 CORS 프록시로 폴백해 JSON 응답을 가져옵니다.
 */
async function fetchJsonWithProxyFallback<T>(localPath: string, remoteUrl: string): Promise<T> {
  try {
    const localRes = await fetch(localPath);
    const contentType = localRes.headers.get('content-type') ?? '';
    if (localRes.ok && contentType.includes('application/json')) {
      return (await localRes.json()) as T;
    }
  } catch {
    // 로컬 프록시 실패 시 폴백 시도
  }

  const fallbackRes = await fetch(`https://corsproxy.io/?${encodeURIComponent(remoteUrl)}`);
  if (!fallbackRes.ok) {
    throw new Error(`HTTP ${fallbackRes.status}`);
  }
  return (await fallbackRes.json()) as T;
}

/**
 * Yahoo Finance 차트 API에서 단일 심볼의 현재가를 조회합니다.
 */
async function fetchYahooChart(symbol: string): Promise<LiveQuoteResult | null> {
  const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`;
  const data = await fetchJsonWithProxyFallback<YahooChartResponse>(
    `/api/yahoo${path}`,
    `https://query1.finance.yahoo.com${path}`,
  );

  const meta = data?.chart?.result?.[0]?.meta;
  const price = meta?.regularMarketPrice;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    return null;
  }

  const prevClose =
    typeof meta?.chartPreviousClose === 'number' && Number.isFinite(meta.chartPreviousClose)
      ? meta.chartPreviousClose
      : typeof meta?.previousClose === 'number' && Number.isFinite(meta.previousClose)
        ? meta.previousClose
        : null;

  return {
    positionKey: '',
    symbol: meta?.symbol ?? symbol,
    price,
    previousClose: prevClose,
    currency: meta?.currency ?? '',
    marketTime: typeof meta?.regularMarketTime === 'number' ? meta.regularMarketTime : null,
  };
}

/**
 * 실시간 USD/KRW 환율을 조회합니다. (Yahoo Finance `KRW=X`)
 */
export async function fetchUsdKrwRate(): Promise<number | null> {
  try {
    const res = await fetchYahooChart('KRW=X');
    if (res && Number.isFinite(res.price) && res.price > 0) {
      return res.price;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 네이버 증권 자동완성 API를 통해 한국 및 해외(미국) 종목명을 실제 시장 심볼로 변환합니다.
 * 예:
 * - KRW: "삼성전자" -> "005930.KS", "TIGER 미국S&P500" -> "360750.KS"
 * - USD: "앤트로픽" -> "ANT", "엔비디아" -> "NVDA", "애플" -> "AAPL"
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

    // USD: 미국(USA) 우선, 그 외 해외 상장 종목 매칭
    const foreignItems = items.filter(
      (item) => item.nationCode !== 'KOR' && typeof item.code === 'string' && item.code.trim() !== '',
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

    // BRK.B 같은 클래스 티커를 Yahoo Finance 형식(BRK-B)으로 정규화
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
    const result = await fetchYahooChart(symbol);
    if (!result) return null;
    if (result.currency && result.currency.toUpperCase() !== currency) {
      return null;
    }
    return {
      ...result,
      positionKey,
    };
  };

  // 1) 캐시된 시장 심볼 우선 조회
  if (cachedSymbol) {
    try {
      const hit = await trySymbol(cachedSymbol);
      if (hit) return hit;
    } catch {
      // 캐시가 유효하지 않으면 재탐색
    }
  }

  // 2) 이미 시장 접미사가 붙은 심볼 (.KS / .KQ)
  if (/\.(KS|KQ)$/i.test(trimmed)) {
    const direct = await trySymbol(trimmed.toUpperCase());
    if (direct) {
      cache[positionKey] = direct.symbol;
      saveSymbolCache(cache);
      return direct;
    }
  }

  // 3) 한국 주식(KRW) 처리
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

  // 4) 미국/달러 주식(USD) 처리
  // 영문 티커 직접 조회
  if (/^[A-Za-z0-9.-]{1,10}$/.test(trimmed)) {
    const directUsd = await trySymbol(trimmed.toUpperCase());
    if (directUsd) {
      cache[positionKey] = directUsd.symbol;
      saveSymbolCache(cache);
      return directUsd;
    }
  }

  // 한글 종목명(예: 앤트로픽, 엔비디아, 애플) -> 네이버 증권 자동완성으로 미국 티커 매핑
  const naverUsdSymbol = await resolveSymbolViaNaver(trimmed, 'USD');
  if (naverUsdSymbol) {
    const res = await trySymbol(naverUsdSymbol);
    if (res) {
      cache[positionKey] = res.symbol;
      saveSymbolCache(cache);
      return res;
    }
  }

  // 폴백: Yahoo Finance 영문 검색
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
