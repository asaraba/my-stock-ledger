import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Plus, X } from 'lucide-react';
import {
  DEFAULT_SECTORS,
  type Currency,
  type Transaction,
  type TransactionType,
} from '../types/stock';
import {
  formatCurrency,
  formatNumber,
  getAvailableQuantity,
  validateTransactionSequence,
} from '../utils/portfolio';

export interface TransactionFormValues {
  ticker: string;
  sector: string;
  type: TransactionType;
  date: string;
  price: number;
  quantity: number;
  currency: Currency;
  memo: string;
}

interface TransactionFormProps {
  transactions: Transaction[];
  editingTransaction: Transaction | null;
  defaultCurrency: Currency;
  onSave: (values: TransactionFormValues, editingId?: string) => void;
  onCancelEdit: () => void;
}

const CUSTOM_SECTOR_VALUE = '__CUSTOM__';

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const TransactionForm: React.FC<TransactionFormProps> = ({
  transactions,
  editingTransaction,
  defaultCurrency,
  onSave,
  onCancelEdit,
}) => {
  const [ticker, setTicker] = useState('');
  const [selectedSector, setSelectedSector] = useState<string>(DEFAULT_SECTORS[0]);
  const [customSector, setCustomSector] = useState('');
  const [type, setType] = useState<TransactionType>('BUY');
  const [date, setDate] = useState(getTodayDateString);
  const [currency, setCurrency] = useState<Currency>(defaultCurrency);
  const [priceInput, setPriceInput] = useState('');
  const [quantityInput, setQuantityInput] = useState('');
  const [memo, setMemo] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // 기존 거래에서 사용된 종목명 목록 (자동완성용)
  const knownTickers = useMemo(() => {
    const map = new Map<string, { ticker: string; sector: string; currency: Currency }>();
    for (const tx of transactions) {
      map.set(tx.ticker.trim().toUpperCase(), {
        ticker: tx.ticker.trim(),
        sector: tx.sector,
        currency: tx.currency,
      });
    }
    return Array.from(map.values());
  }, [transactions]);

  // 기존 거래에 사용된 커스텀 섹터 목록
  const presetSet = useMemo(() => new Set<string>(DEFAULT_SECTORS), []);

  useEffect(() => {
    if (editingTransaction) {
      setTicker(editingTransaction.ticker);
      if (presetSet.has(editingTransaction.sector)) {
        setSelectedSector(editingTransaction.sector);
        setCustomSector('');
      } else {
        setSelectedSector(CUSTOM_SECTOR_VALUE);
        setCustomSector(editingTransaction.sector);
      }
      setType(editingTransaction.type);
      setDate(editingTransaction.date);
      setCurrency(editingTransaction.currency);
      setPriceInput(String(editingTransaction.price));
      setQuantityInput(String(editingTransaction.quantity));
      setMemo(editingTransaction.memo);
      setErrorMessage(null);
    } else {
      setTicker('');
      setSelectedSector(DEFAULT_SECTORS[0]);
      setCustomSector('');
      setType('BUY');
      setDate(getTodayDateString());
      setCurrency(defaultCurrency);
      setPriceInput('');
      setQuantityInput('');
      setMemo('');
      setErrorMessage(null);
    }
  }, [editingTransaction, defaultCurrency, presetSet]);

  // 종목명 입력 시 기존 등록 섹터/통화 자동 매칭 (신규 입력 시에만)
  const handleTickerChange = (value: string) => {
    setTicker(value);
    setErrorMessage(null);
    if (!editingTransaction) {
      const matched = knownTickers.find(
        (item) => item.ticker.toUpperCase() === value.trim().toUpperCase(),
      );
      if (matched) {
        if (presetSet.has(matched.sector)) {
          setSelectedSector(matched.sector);
          setCustomSector('');
        } else {
          setSelectedSector(CUSTOM_SECTOR_VALUE);
          setCustomSector(matched.sector);
        }
        setCurrency(matched.currency);
      }
    }
  };

  // 매도 선택 시 현재 보유 가능 수량 표시
  const availableQtyForTicker = useMemo(() => {
    if (!ticker.trim()) return 0;
    return getAvailableQuantity(transactions, ticker, currency, editingTransaction?.id);
  }, [transactions, ticker, currency, editingTransaction?.id]);

  const parsedPrice = Number(priceInput);
  const parsedQty = Number(quantityInput);
  const previewTotal =
    Number.isFinite(parsedPrice) &&
    parsedPrice > 0 &&
    Number.isFinite(parsedQty) &&
    parsedQty > 0
      ? parsedPrice * parsedQty
      : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedTicker = ticker.trim();
    const resolvedSector =
      selectedSector === CUSTOM_SECTOR_VALUE ? customSector.trim() : selectedSector.trim();

    if (!trimmedTicker) {
      setErrorMessage('종목명 또는 티커를 입력해 주세요.');
      return;
    }
    if (!resolvedSector) {
      setErrorMessage('분야(섹터)를 선택하거나 직접 입력해 주세요.');
      return;
    }
    if (!date) {
      setErrorMessage('거래 날짜를 선택해 주세요.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setErrorMessage('거래 단가는 0보다 큰 숫자를 입력해 주세요.');
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setErrorMessage('거래 수량은 0보다 큰 숫자를 입력해 주세요.');
      return;
    }

    // 전체 거래 시퀀스 기준으로 매도 수량 초과 여부 검증
    const candidateTx: Transaction = {
      id: editingTransaction?.id ?? `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ticker: trimmedTicker,
      sector: resolvedSector,
      type,
      date,
      price: parsedPrice,
      quantity: parsedQty,
      currency,
      memo: memo.trim(),
      createdAt: editingTransaction?.createdAt ?? Date.now(),
    };

    const nextTransactions = editingTransaction
      ? transactions.map((tx) => (tx.id === editingTransaction.id ? candidateTx : tx))
      : [...transactions, candidateTx];

    const validation = validateTransactionSequence(nextTransactions);
    if (!validation.valid) {
      setErrorMessage(validation.error ?? '거래 내역이 유효하지 않습니다.');
      return;
    }

    onSave(
      {
        ticker: trimmedTicker,
        sector: resolvedSector,
        type,
        date,
        price: parsedPrice,
        quantity: parsedQty,
        currency,
        memo: memo.trim(),
      },
      editingTransaction?.id,
    );

    if (!editingTransaction) {
      setTicker('');
      setPriceInput('');
      setQuantityInput('');
      setMemo('');
      setErrorMessage(null);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            {editingTransaction ? '거래 내역 수정' : '새 거래 기록'}
          </h2>
          <p className="text-xs text-slate-500">
            매수/매도 내역을 입력하면 평단가와 보유 수량이 자동으로 계산됩니다.
          </p>
        </div>
        {editingTransaction && (
          <button
            type="button"
            onClick={onCancelEdit}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <X className="h-3.5 w-3.5" />
            수정 취소
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {/* 거래 유형 & 통화 */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">거래 유형</label>
            <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setType('BUY');
                  setErrorMessage(null);
                }}
                className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                  type === 'BUY'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                매수
              </button>
              <button
                type="button"
                onClick={() => {
                  setType('SELL');
                  setErrorMessage(null);
                }}
                className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                  type === 'SELL'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                매도
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">통화</label>
            <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1">
              {(['KRW', 'USD'] as const).map((curr) => (
                <button
                  key={curr}
                  type="button"
                  onClick={() => {
                    setCurrency(curr);
                    setErrorMessage(null);
                  }}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                    currency === curr
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {curr}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 종목명/티커 & 거래 날짜 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="tx-ticker" className="mb-1 block text-xs font-medium text-slate-600">
              종목명 / 티커 <span className="text-rose-500">*</span>
            </label>
            <input
              id="tx-ticker"
              type="text"
              list="known-tickers"
              value={ticker}
              onChange={(e) => handleTickerChange(e.target.value)}
              placeholder="예: 삼성전자, NVDA"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
            <datalist id="known-tickers">
              {knownTickers.map((item) => (
                <option key={`${item.currency}-${item.ticker}`} value={item.ticker} />
              ))}
            </datalist>
          </div>

          <div>
            <label htmlFor="tx-date" className="mb-1 block text-xs font-medium text-slate-600">
              거래 날짜 <span className="text-rose-500">*</span>
            </label>
            <input
              id="tx-date"
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setErrorMessage(null);
              }}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>
        </div>

        {/* 분야/섹터 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="tx-sector" className="mb-1 block text-xs font-medium text-slate-600">
              분야 / 섹터 <span className="text-rose-500">*</span>
            </label>
            <select
              id="tx-sector"
              value={selectedSector}
              onChange={(e) => {
                setSelectedSector(e.target.value);
                setErrorMessage(null);
              }}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            >
              {DEFAULT_SECTORS.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
              <option value={CUSTOM_SECTOR_VALUE}>직접 입력...</option>
            </select>
          </div>

          {selectedSector === CUSTOM_SECTOR_VALUE ? (
            <div>
              <label
                htmlFor="tx-custom-sector"
                className="mb-1 block text-xs font-medium text-slate-600"
              >
                직접 입력 섹터명 <span className="text-rose-500">*</span>
              </label>
              <input
                id="tx-custom-sector"
                type="text"
                value={customSector}
                onChange={(e) => {
                  setCustomSector(e.target.value);
                  setErrorMessage(null);
                }}
                placeholder="예: 방산, 2차전지, 리츠"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="tx-memo" className="mb-1 block text-xs font-medium text-slate-600">
                메모 (선택)
              </label>
              <input
                id="tx-memo"
                type="text"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="매매 사유, 분할 매수 메모 등"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>
          )}
        </div>

        {/* 직접 입력 선택 시 메모 필드 별도 행 */}
        {selectedSector === CUSTOM_SECTOR_VALUE && (
          <div>
            <label htmlFor="tx-memo-custom" className="mb-1 block text-xs font-medium text-slate-600">
              메모 (선택)
            </label>
            <input
              id="tx-memo-custom"
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="매매 사유, 분할 매수 메모 등"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>
        )}

        {/* 거래 단가 & 수량 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="tx-price" className="mb-1 block text-xs font-medium text-slate-600">
              거래 단가 ({currency}) <span className="text-rose-500">*</span>
            </label>
            <input
              id="tx-price"
              type="number"
              min="0"
              step="any"
              value={priceInput}
              onChange={(e) => {
                setPriceInput(e.target.value);
                setErrorMessage(null);
              }}
              placeholder={currency === 'KRW' ? '예: 70000' : '예: 125.50'}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-right text-sm tabular-nums text-slate-900 placeholder:text-left placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="tx-quantity" className="text-xs font-medium text-slate-600">
                수량 (주) <span className="text-rose-500">*</span>
              </label>
              {type === 'SELL' && ticker.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    if (availableQtyForTicker > 0) {
                      setQuantityInput(String(availableQtyForTicker));
                      setErrorMessage(null);
                    }
                  }}
                  className="text-[11px] font-medium text-indigo-600 hover:underline tabular-nums"
                >
                  보유: {formatNumber(availableQtyForTicker)}주
                </button>
              )}
            </div>
            <input
              id="tx-quantity"
              type="number"
              min="0"
              step="any"
              value={quantityInput}
              onChange={(e) => {
                setQuantityInput(e.target.value);
                setErrorMessage(null);
              }}
              placeholder="예: 10"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-right text-sm tabular-nums text-slate-900 placeholder:text-left placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>
        </div>

        {/* 거래 금액 미리보기 */}
        <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
          <span className="text-slate-500">예상 거래 금액</span>
          <span className="font-semibold text-slate-900 tabular-nums">
            {previewTotal !== null ? formatCurrency(previewTotal, currency) : '-'}
          </span>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <button
          type="submit"
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1"
        >
          {editingTransaction ? (
            <>
              <Check className="h-4 w-4" />
              거래 내역 수정 완료
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" />
              거래 내역 추가
            </>
          )}
        </button>
      </form>
    </section>
  );
};
