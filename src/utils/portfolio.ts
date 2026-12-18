import type {
  Currency,
  CurrencyFilter,
  CurrencySummary,
  CurrentPriceMap,
  PortfolioPosition,
  SectorAllocation,
  SortDirection,
  SortField,
  Transaction,
  TransactionWithPnL,
} from '../types/stock';

const EPSILON = 1e-9;

/**
 * 종목 식별 키 생성 (통화 + 대문자 티커/종목명 조합)
 * 동일 종목명이라도 KRW와 USD 거래가 혼용될 경우 별도 포지션으로 분리합니다.
 */
export function getPositionKey(ticker: string, currency: Currency): string {
  return `${currency}::${ticker.trim().toUpperCase()}`;
}

/**
 * 거래 내역을 시간순(거래일 오름차순 -> 매수 우선 -> 생성시각 오름차순)으로 정렬합니다.
 * 이동평균법 평단가 산출 및 매도 가능 수량 검증의 기준 순서입니다.
 */
export function sortTransactionsChronologically(transactions: Transaction[]): Transaction[] {
  return [...transactions].sort((a, b) => {
    const dateCompare = a.date.localeCompare(b.date);
    if (dateCompare !== 0) return dateCompare;

    if (a.createdAt !== b.createdAt) {
      return a.createdAt - b.createdAt;
    }

    // 동일 날짜 및 동일 생성시각일 경우 매수를 먼저 반영
    if (a.type !== b.type) {
      return a.type === 'BUY' ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });
}

/**
 * 거래 내역 전체 시퀀스의 유효성을 검증합니다.
 * 과거 거래 수정/삭제 또는 신규 매도 입력 시 어느 시점에서도 보유 수량이 음수가 되지 않도록 방지합니다.
 */
export function validateTransactionSequence(transactions: Transaction[]): {
  valid: boolean;
  error?: string;
} {
  const ordered = sortTransactionsChronologically(transactions);
  const holdings = new Map<string, { ticker: string; quantity: number }>();

  for (const tx of ordered) {
    const ticker = tx.ticker.trim();
    if (!ticker) {
      return { valid: false, error: '종목명/티커를 입력해 주세요.' };
    }
    if (!tx.sector.trim()) {
      return { valid: false, error: '분야(섹터)를 선택하거나 입력해 주세요.' };
    }
    if (!tx.date || Number.isNaN(Date.parse(tx.date))) {
      return { valid: false, error: '유효한 거래 날짜를 입력해 주세요.' };
    }
    if (!Number.isFinite(tx.price) || tx.price <= 0) {
      return { valid: false, error: '거래 단가는 0보다 커야 합니다.' };
    }
    if (!Number.isFinite(tx.quantity) || tx.quantity <= 0) {
      return { valid: false, error: '수량은 0보다 커야 합니다.' };
    }

    const key = getPositionKey(ticker, tx.currency);
    const current = holdings.get(key) ?? { ticker, quantity: 0 };

    if (tx.type === 'BUY') {
      current.quantity += tx.quantity;
      current.ticker = ticker;
      holdings.set(key, current);
    } else {
      if (tx.quantity > current.quantity + EPSILON) {
        return {
          valid: false,
          error: `[${tx.date}] ${ticker}(${tx.currency}) 매도 수량(${formatNumber(tx.quantity)})이 해당 시점 보유 수량(${formatNumber(current.quantity)})을 초과합니다.`,
        };
      }
      current.quantity = Math.max(0, current.quantity - tx.quantity);
      holdings.set(key, current);
    }
  }

  return { valid: true };
}

/**
 * 특정 종목·통화의 현재 보유 수량을 계산합니다.
 */
export function getAvailableQuantity(
  transactions: Transaction[],
  ticker: string,
  currency: Currency,
  excludeTransactionId?: string,
): number {
  const targetKey = getPositionKey(ticker, currency);
  const filtered = excludeTransactionId
    ? transactions.filter((tx) => tx.id !== excludeTransactionId)
    : transactions;

  const ordered = sortTransactionsChronologically(filtered);
  let qty = 0;

  for (const tx of ordered) {
    if (getPositionKey(tx.ticker, tx.currency) !== targetKey) continue;
    if (tx.type === 'BUY') {
      qty += tx.quantity;
    } else {
      qty = Math.max(0, qty - tx.quantity);
    }
  }

  return qty;
}

/**
 * 이동평균법(Weighted Moving Average)을 사용하여 보유 포트폴리오를 계산합니다.
 * - 매수 시: 총 투자 원금과 보유 수량을 합산하여 평균 매입단가를 갱신합니다.
 * - 매도 시: 평균 매입단가는 유지하되, 매도 수량에 해당하는 원금(평단가 × 매도수량)을 차감합니다.
 * - 비중(%): 동일 통화 그룹 내 평가금액(현재가 미입력 종목은 총 매입금액) 합계 대비 비중으로 산출합니다.
 */
export function calculatePortfolio(
  transactions: Transaction[],
  currentPrices: CurrentPriceMap,
): PortfolioPosition[] {
  const ordered = sortTransactionsChronologically(transactions);

  interface Accumulator {
    key: string;
    ticker: string;
    sector: string;
    currency: Currency;
    quantity: number;
    totalCost: number;
    avgBuyPrice: number;
    realizedPnL: number;
  }

  const map = new Map<string, Accumulator>();

  for (const tx of ordered) {
    const key = getPositionKey(tx.ticker, tx.currency);
    const acc: Accumulator = map.get(key) ?? {
      key,
      ticker: tx.ticker.trim(),
      sector: tx.sector.trim(),
      currency: tx.currency,
      quantity: 0,
      totalCost: 0,
      avgBuyPrice: 0,
      realizedPnL: 0,
    };

    // 최신 거래의 표기 종목명과 섹터 반영
    acc.ticker = tx.ticker.trim();
    acc.sector = tx.sector.trim();

    if (tx.type === 'BUY') {
      const buyAmount = tx.price * tx.quantity;
      acc.totalCost += buyAmount;
      acc.quantity += tx.quantity;
      acc.avgBuyPrice = acc.quantity > EPSILON ? acc.totalCost / acc.quantity : 0;
    } else {
      const sellQty = Math.min(tx.quantity, acc.quantity);
      const costOfSold = acc.avgBuyPrice * sellQty;
      acc.realizedPnL += (tx.price - acc.avgBuyPrice) * sellQty;
      acc.quantity -= sellQty;
      acc.totalCost -= costOfSold;

      if (acc.quantity <= EPSILON) {
        acc.quantity = 0;
        acc.totalCost = 0;
        acc.avgBuyPrice = 0;
      }
    }

    map.set(key, acc);
  }

  const activeHoldings = Array.from(map.values()).filter((acc) => acc.quantity > EPSILON);

  // 통화별 비중 계산을 위한 분모(현재가 입력 시 평가금액, 미입력 시 매입원금 기준)
  const currencyValuationTotals: Record<Currency, number> = {
    KRW: 0,
    USD: 0,
  };

  for (const acc of activeHoldings) {
    const savedPrice = currentPrices[acc.key];
    const hasCurrentPrice =
      typeof savedPrice === 'number' && Number.isFinite(savedPrice) && savedPrice > 0;
    const baseValue = hasCurrentPrice ? savedPrice * acc.quantity : acc.totalCost;
    currencyValuationTotals[acc.currency] += baseValue;
  }

  return activeHoldings.map((acc) => {
    const savedPrice = currentPrices[acc.key];
    const currentPrice =
      typeof savedPrice === 'number' && Number.isFinite(savedPrice) && savedPrice > 0
        ? savedPrice
        : null;
    const marketValue = currentPrice !== null ? currentPrice * acc.quantity : null;
    const unrealizedPnL = marketValue !== null ? marketValue - acc.totalCost : null;
    const returnRate =
      unrealizedPnL !== null && acc.totalCost > EPSILON
        ? (unrealizedPnL / acc.totalCost) * 100
        : null;

    const denom = currencyValuationTotals[acc.currency];
    const numerator = marketValue ?? acc.totalCost;
    const weight = denom > EPSILON ? (numerator / denom) * 100 : 0;

    return {
      key: acc.key,
      ticker: acc.ticker,
      sector: acc.sector,
      currency: acc.currency,
      quantity: acc.quantity,
      avgBuyPrice: acc.avgBuyPrice,
      totalCost: acc.totalCost,
      realizedPnL: acc.realizedPnL,
      currentPrice,
      marketValue,
      unrealizedPnL,
      returnRate,
      weight,
    };
  });
}

/**
 * 각 매수/매도 거래 건별 손익(이익/손해)을 시간순으로 계산합니다.
 * - 매도(SELL): 직전 이동평균 매입단가 대비 확정 실현손익 = (매도가 - 당시 평단가) × 수량
 * - 매수(BUY): 이후 매도(선입선출 차감) 후 남은 잔여 수량에 대해서만 현재가 대비 평가손익을 계산합니다.
 *   이미 전량 매도된 매수 건은 'CLOSED(매도 완료)'로 표시해 이중/오해 손익 표시를 방지합니다.
 */
export function calculateTransactionsWithPnL(
  transactions: Transaction[],
  currentPrices: CurrentPriceMap,
): TransactionWithPnL[] {
  const ordered = sortTransactionsChronologically(transactions);
  const stateMap = new Map<
    string,
    {
      quantity: number;
      totalCost: number;
      avgBuyPrice: number;
      buyLots: Array<{ index: number; remaining: number }>;
    }
  >();

  const enriched: TransactionWithPnL[] = [];

  for (const tx of ordered) {
    const key = getPositionKey(tx.ticker, tx.currency);
    const acc = stateMap.get(key) ?? {
      quantity: 0,
      totalCost: 0,
      avgBuyPrice: 0,
      buyLots: [],
    };

    const totalAmount = tx.price * tx.quantity;

    if (tx.type === 'BUY') {
      acc.totalCost += totalAmount;
      acc.quantity += tx.quantity;
      acc.avgBuyPrice = acc.quantity > EPSILON ? acc.totalCost / acc.quantity : 0;

      const idx = enriched.length;
      acc.buyLots.push({ index: idx, remaining: tx.quantity });
      stateMap.set(key, acc);

      enriched.push({
        ...tx,
        totalAmount,
        pnlKind: 'UNREALIZED',
        pnlAmount: null,
        pnlRate: null,
        remainingQuantity: tx.quantity,
        referenceUnitPrice: null,
      });
    } else {
      const sellQty = Math.min(tx.quantity, acc.quantity);
      const avgCostAtSell = acc.avgBuyPrice;
      const pnlAmount = (tx.price - avgCostAtSell) * sellQty;
      const pnlRate =
        avgCostAtSell > EPSILON ? ((tx.price - avgCostAtSell) / avgCostAtSell) * 100 : null;

      // 선입선출(FIFO) 방식으로 매수 건의 잔여 수량 차감
      let toConsume = sellQty;
      for (const lot of acc.buyLots) {
        if (toConsume <= EPSILON) break;
        if (lot.remaining <= EPSILON) continue;
        const used = Math.min(lot.remaining, toConsume);
        lot.remaining = Math.max(0, lot.remaining - used);
        toConsume -= used;
        enriched[lot.index].remainingQuantity = lot.remaining <= EPSILON ? 0 : lot.remaining;
      }

      acc.quantity -= sellQty;
      acc.totalCost -= avgCostAtSell * sellQty;
      if (acc.quantity <= EPSILON) {
        acc.quantity = 0;
        acc.totalCost = 0;
        acc.avgBuyPrice = 0;
      }
      stateMap.set(key, acc);

      enriched.push({
        ...tx,
        totalAmount,
        pnlKind: 'REALIZED',
        pnlAmount,
        pnlRate,
        remainingQuantity: null,
        referenceUnitPrice: avgCostAtSell > 0 ? avgCostAtSell : null,
      });
    }
  }

  // 미매도 잔여 수량이 남은 매수 건에 대해서만 현재가 대비 평가손익 반영
  for (const item of enriched) {
    if (item.type !== 'BUY') continue;
    const rem = item.remainingQuantity ?? 0;
    if (rem <= EPSILON) {
      item.pnlKind = 'CLOSED';
      item.pnlAmount = null;
      item.pnlRate = null;
      item.remainingQuantity = 0;
      continue;
    }

    const key = getPositionKey(item.ticker, item.currency);
    const savedPrice = currentPrices[key];
    const hasCurrent =
      typeof savedPrice === 'number' && Number.isFinite(savedPrice) && savedPrice > 0;
    if (hasCurrent) {
      item.pnlKind = 'UNREALIZED';
      item.pnlAmount = (savedPrice - item.price) * rem;
      item.pnlRate = item.price > EPSILON ? ((savedPrice - item.price) / item.price) * 100 : null;
      item.referenceUnitPrice = savedPrice;
    }
  }

  return enriched.reverse();
}

/**
 * 금액을 원화(KRW) 기준으로 환산합니다.
 * USD의 경우 유효한 환율(usdKrwRate)이 전달될 때만 환산하고, 없으면 null을 반환합니다.
 */
export function convertToKrw(
  amount: number,
  currency: Currency,
  usdKrwRate: number | null,
): number | null {
  if (currency === 'KRW') return amount;
  if (usdKrwRate !== null && Number.isFinite(usdKrwRate) && usdKrwRate > 0) {
    return amount * usdKrwRate;
  }
  return null;
}

/**
 * 전체(KRW + USD) 보기에서 실시간 환율을 반영한 통합 비중(%) 맵을 계산합니다.
 */
export function calculateUnifiedWeights(
  positions: PortfolioPosition[],
  usdKrwRate: number | null,
): Record<string, number> {
  const result: Record<string, number> = {};
  if (positions.length === 0) return result;

  const hasUsd = positions.some((p) => p.currency === 'USD');
  const hasKrw = positions.some((p) => p.currency === 'KRW');

  // 단일 통화만 있거나 환율 정보 없이 혼합된 경우에는 각 통화 내 비중 유지
  if ((hasUsd && hasKrw && (!usdKrwRate || usdKrwRate <= 0)) || (!hasUsd || !hasKrw)) {
    for (const pos of positions) {
      result[pos.key] = pos.weight;
    }
    return result;
  }

  let totalKrw = 0;
  const krwValues = new Map<string, number>();

  for (const pos of positions) {
    const rawVal = pos.marketValue ?? pos.totalCost;
    const krwVal = convertToKrw(rawVal, pos.currency, usdKrwRate) ?? 0;
    krwValues.set(pos.key, krwVal);
    totalKrw += krwVal;
  }

  for (const pos of positions) {
    const val = krwValues.get(pos.key) ?? 0;
    result[pos.key] = totalKrw > EPSILON ? (val / totalKrw) * 100 : 0;
  }

  return result;
}

/**
 * 통화(KRW / USD)별로 분리된 포트폴리오 요약 통계를 계산합니다.
 * 서로 다른 통화의 금액을 임의로 합산하지 않습니다.
 */
export function summarizeByCurrency(
  positions: PortfolioPosition[],
  currency: Currency,
): CurrencySummary {
  const filtered = positions.filter((p) => p.currency === currency);
  const sectors = new Set(filtered.map((p) => p.sector));

  let totalCost = 0;
  let totalRealizedPnL = 0;
  let pricedCount = 0;
  let evaluatedTotal = 0;

  for (const pos of filtered) {
    totalCost += pos.totalCost;
    totalRealizedPnL += pos.realizedPnL;
    if (pos.marketValue !== null) {
      pricedCount += 1;
      evaluatedTotal += pos.marketValue;
    } else {
      // 일부 종목만 현재가가 입력된 경우 총 손익 왜곡 방지를 위해 미입력 종목은 원금으로 합산
      evaluatedTotal += pos.totalCost;
    }
  }

  const hasAnyCurrentPrice = pricedCount > 0;
  const totalMarketValue = hasAnyCurrentPrice ? evaluatedTotal : null;
  const totalUnrealizedPnL = totalMarketValue !== null ? totalMarketValue - totalCost : null;
  const totalReturnRate =
    totalUnrealizedPnL !== null && totalCost > EPSILON
      ? (totalUnrealizedPnL / totalCost) * 100
      : null;

  return {
    currency,
    totalCost,
    totalMarketValue,
    totalUnrealizedPnL,
    totalReturnRate,
    totalRealizedPnL,
    holdingCount: filtered.length,
    pricedCount,
    sectorCount: sectors.size,
  };
}

/**
 * 특정 통화 또는 전체 통합(원화 환산) 기준 섹터별 비중 데이터를 계산합니다.
 */
export function calculateSectorAllocations(
  positions: PortfolioPosition[],
  currencyFilter: CurrencyFilter,
  usdKrwRate: number | null = null,
): SectorAllocation[] {
  const filtered =
    currencyFilter === 'ALL'
      ? positions
      : positions.filter((p) => p.currency === currencyFilter);

  const sectorMap = new Map<string, { amount: number; count: number }>();
  let totalAmount = 0;

  for (const pos of filtered) {
    const rawVal = pos.marketValue ?? pos.totalCost;
    const val =
      currencyFilter === 'ALL'
        ? (convertToKrw(rawVal, pos.currency, usdKrwRate) ?? 0)
        : rawVal;

    totalAmount += val;
    const prev = sectorMap.get(pos.sector) ?? { amount: 0, count: 0 };
    prev.amount += val;
    prev.count += 1;
    sectorMap.set(pos.sector, prev);
  }

  return Array.from(sectorMap.entries())
    .map(([sector, info]) => ({
      sector,
      amount: info.amount,
      count: info.count,
      weight: totalAmount > EPSILON ? (info.amount / totalAmount) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);
}

/**
 * 포트폴리오 포지션 목록 정렬 (통합 보기 시 원화 환산 금액 및 통합 비중 기준 반영)
 */
export function sortPositions(
  positions: PortfolioPosition[],
  field: SortField,
  direction: SortDirection,
  currencyFilter: CurrencyFilter = 'KRW',
  usdKrwRate: number | null = null,
  unifiedWeights?: Record<string, number>,
): PortfolioPosition[] {
  const factor = direction === 'asc' ? 1 : -1;

  return [...positions].sort((a, b) => {
    switch (field) {
      case 'ticker':
        return a.ticker.localeCompare(b.ticker, 'ko') * factor;
      case 'weight': {
        const aW = unifiedWeights ? (unifiedWeights[a.key] ?? a.weight) : a.weight;
        const bW = unifiedWeights ? (unifiedWeights[b.key] ?? b.weight) : b.weight;
        return (aW - bW) * factor;
      }
      case 'returnRate': {
        const aVal = a.returnRate ?? -Infinity;
        const bVal = b.returnRate ?? -Infinity;
        if (aVal === bVal) return a.ticker.localeCompare(b.ticker, 'ko');
        return (aVal - bVal) * factor;
      }
      case 'amount':
      default: {
        const aRaw = a.marketValue ?? a.totalCost;
        const bRaw = b.marketValue ?? b.totalCost;
        const aAmt =
          currencyFilter === 'ALL'
            ? (convertToKrw(aRaw, a.currency, usdKrwRate) ?? aRaw)
            : aRaw;
        const bAmt =
          currencyFilter === 'ALL'
            ? (convertToKrw(bRaw, b.currency, usdKrwRate) ?? bRaw)
            : bRaw;
        return (aAmt - bAmt) * factor;
      }
    }
  });
}

/**
 * 통화 형식 포맷팅 (KRW: 원 단위 정수, USD: 소수점 2자리)
 */
export function formatCurrency(amount: number, currency: Currency): string {
  if (!Number.isFinite(amount)) return '-';
  if (currency === 'KRW') {
    return `${Math.round(amount).toLocaleString('ko-KR')}원`;
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * 숫자 포맷팅 (수량 등)
 */
export function formatNumber(value: number, maxFractionDigits = 4): string {
  if (!Number.isFinite(value)) return '-';
  return value.toLocaleString('ko-KR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFractionDigits,
  });
}

/**
 * 거래 내역을 CSV 문자열로 직렬화합니다. (Excel 호환 UTF-8 BOM 포함)
 */
export function exportTransactionsToCsv(transactions: Transaction[]): string {
  const headers = ['id', 'ticker', 'sector', 'type', 'date', 'price', 'quantity', 'currency', 'memo'];
  const escapeCell = (val: string | number): string => {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = sortTransactionsChronologically(transactions).map((tx) =>
    [
      tx.id,
      tx.ticker,
      tx.sector,
      tx.type,
      tx.date,
      tx.price,
      tx.quantity,
      tx.currency,
      tx.memo,
    ]
      .map(escapeCell)
      .join(','),
  );

  return `\uFEFF${[headers.join(','), ...rows].join('\r\n')}`;
}

/**
 * RFC-4180 호환 CSV 파서
 */
function parseCsvRows(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const char = cleaned[i];
    const nextChar = cleaned[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentField += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentField += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && nextChar === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += char;
    }
  }

  currentRow.push(currentField);
  if (currentRow.some((cell) => cell.trim() !== '')) {
    rows.push(currentRow);
  }

  return rows;
}

/**
 * CSV 파일 텍스트를 파싱하여 Transaction 배열로 복원하고 정합성을 검증합니다.
 */
export function importTransactionsFromCsv(csvText: string): {
  transactions: Transaction[];
  error?: string;
} {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return { transactions: [], error: 'CSV 파일에 헤더와 최소 1개 이상의 거래 데이터가 필요합니다.' };
  }

  const headerMap = new Map<string, number>();
  rows[0].forEach((col, idx) => {
    headerMap.set(col.trim().toLowerCase(), idx);
  });

  const getIndex = (aliases: string[]): number => {
    for (const alias of aliases) {
      const idx = headerMap.get(alias.toLowerCase());
      if (idx !== undefined) return idx;
    }
    return -1;
  };

  const tickerIdx = getIndex(['ticker', '종목명', '종목명/티커', '티커']);
  const sectorIdx = getIndex(['sector', '분야', '섹터', '분야/섹터']);
  const typeIdx = getIndex(['type', '거래유형', '매수/매도']);
  const dateIdx = getIndex(['date', '거래일', '거래 날짜', '날짜']);
  const priceIdx = getIndex(['price', '단가', '거래 단가']);
  const qtyIdx = getIndex(['quantity', '수량']);
  const currencyIdx = getIndex(['currency', '통화']);
  const memoIdx = getIndex(['memo', '메모']);
  const idIdx = getIndex(['id']);

  if (
    tickerIdx === -1 ||
    sectorIdx === -1 ||
    typeIdx === -1 ||
    dateIdx === -1 ||
    priceIdx === -1 ||
    qtyIdx === -1 ||
    currencyIdx === -1
  ) {
    return {
      transactions: [],
      error:
        '필수 컬럼(ticker, sector, type, date, price, quantity, currency)을 찾을 수 없습니다. 내보낸 CSV 형식을 확인해 주세요.',
    };
  }

  const parsed: Transaction[] = [];
  const baseTime = Date.now();

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const rawType = (row[typeIdx] ?? '').trim().toUpperCase();
    const type =
      rawType === 'BUY' || rawType === '매수'
        ? 'BUY'
        : rawType === 'SELL' || rawType === '매도'
          ? 'SELL'
          : null;

    if (!type) {
      return {
        transactions: [],
        error: `${r + 1}번째 행의 거래 유형("${row[typeIdx] ?? ''}")이 올바르지 않습니다. (BUY/SELL 또는 매수/매도)`,
      };
    }

    const rawCurrency = (row[currencyIdx] ?? '').trim().toUpperCase();
    if (rawCurrency !== 'KRW' && rawCurrency !== 'USD') {
      return {
        transactions: [],
        error: `${r + 1}번째 행의 통화("${row[currencyIdx] ?? ''}")가 올바르지 않습니다. (KRW 또는 USD)`,
      };
    }

    const price = Number((row[priceIdx] ?? '').replace(/,/g, '').trim());
    const quantity = Number((row[qtyIdx] ?? '').replace(/,/g, '').trim());
    const ticker = (row[tickerIdx] ?? '').trim();
    const sector = (row[sectorIdx] ?? '').trim() || '기타';
    const date = (row[dateIdx] ?? '').trim();
    const memo = memoIdx !== -1 ? (row[memoIdx] ?? '').trim() : '';
    const existingId = idIdx !== -1 ? (row[idIdx] ?? '').trim() : '';

    parsed.push({
      id: existingId || `csv-${baseTime}-${r}-${Math.random().toString(36).slice(2, 7)}`,
      ticker,
      sector,
      type,
      date,
      price,
      quantity,
      currency: rawCurrency,
      memo,
      createdAt: baseTime + r,
    });
  }

  const validation = validateTransactionSequence(parsed);
  if (!validation.valid) {
    return { transactions: [], error: validation.error };
  }

  return { transactions: parsed };
}

/**
 * 초기 화면 확인용 샘플 거래 내역 생성
 */
export function createSampleTransactions(): Transaction[] {
  const now = Date.now();
  return [
    {
      id: 'sample-1',
      ticker: '삼성전자',
      sector: '반도체',
      type: 'BUY',
      date: '2025-09-10',
      price: 68000,
      quantity: 30,
      currency: 'KRW',
      memo: '분할 1차 매수',
      createdAt: now - 7000,
    },
    {
      id: 'sample-2',
      ticker: '삼성전자',
      sector: '반도체',
      type: 'BUY',
      date: '2025-10-15',
      price: 62000,
      quantity: 20,
      currency: 'KRW',
      memo: '추가 하락 시 추매',
      createdAt: now - 6000,
    },
    {
      id: 'sample-3',
      ticker: '삼성전자',
      sector: '반도체',
      type: 'SELL',
      date: '2025-12-05',
      price: 71000,
      quantity: 10,
      currency: 'KRW',
      memo: '일부 수익 실현',
      createdAt: now - 5000,
    },
    {
      id: 'sample-4',
      ticker: 'KB금융',
      sector: '금융',
      type: 'BUY',
      date: '2025-11-03',
      price: 84500,
      quantity: 15,
      currency: 'KRW',
      memo: '배당 및 밸류업 목적',
      createdAt: now - 4000,
    },
    {
      id: 'sample-5',
      ticker: 'TIGER 미국S&P500',
      sector: 'ETF',
      type: 'BUY',
      date: '2025-11-20',
      price: 20500,
      quantity: 80,
      currency: 'KRW',
      memo: '적립식 지수 투자',
      createdAt: now - 3000,
    },
    {
      id: 'sample-6',
      ticker: 'NVDA',
      sector: '반도체',
      type: 'BUY',
      date: '2025-10-02',
      price: 122.5,
      quantity: 12,
      currency: 'USD',
      memo: 'AI 인프라 핵심주',
      createdAt: now - 2000,
    },
    {
      id: 'sample-7',
      ticker: 'MSFT',
      sector: 'IT/기술',
      type: 'BUY',
      date: '2025-11-12',
      price: 418.0,
      quantity: 4,
      currency: 'USD',
      memo: '클라우드/AI 장기 보유',
      createdAt: now - 1000,
    },
    {
      id: 'sample-8',
      ticker: 'LLY',
      sector: '헬스케어',
      type: 'BUY',
      date: '2026-01-08',
      price: 785.0,
      quantity: 2,
      currency: 'USD',
      memo: '비만치료제 성장 기대',
      createdAt: now - 500,
    },
  ];
}
