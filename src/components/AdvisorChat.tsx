import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  User,
} from 'lucide-react';
import type {
  ChatMessage,
  CurrencySummary,
  PortfolioPosition,
  ThinkingLevel,
  Transaction,
} from '../types/stock';
import { askPortfolioAdvisor } from '../utils/gemini';

interface AdvisorChatProps {
  positions: PortfolioPosition[];
  krwSummary: CurrencySummary;
  usdSummary: CurrencySummary;
  transactions: Transaction[];
  usdKrwRate?: number | null;
}

const API_KEY_STORAGE_KEY = 'stock_ledger_gemini_api_key_v1';

const THINKING_LEVEL_OPTIONS: Array<{
  value: ThinkingLevel;
  label: string;
  desc: string;
}> = [
  { value: 'low', label: 'LOW', desc: '빠른 요약' },
  { value: 'medium', label: 'MEDIUM', desc: '일반 상담' },
  { value: 'high', label: 'HIGH', desc: '심층 분석' },
  { value: 'xhigh', label: 'XHIGH', desc: '복합 분석' },
];

const SUGGESTED_QUESTIONS = [
  '내 섹터 비중 편중 여부 분석해줘',
  '리밸런싱 아이디어 제안해줘',
  '최근 매수 내역 요약 및 주의점 알려줘',
  '현재 수익률과 종목별 리스크 점검해줘',
];

/**
 * 인라인 마크다운(**볼드**, `코드`)을 HTML 문자열 삽입 없이 React 노드로 안전하게 렌더링합니다. (XSS 방지)
 */
function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[12px] text-slate-800"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

/**
 * AI 응답 마크다운을 dangerouslySetInnerHTML 없이 안전한 JSX 블록으로 변환합니다.
 */
const SafeMarkdownRenderer: React.FC<{ content: string }> = ({ content }) => {
  const lines = content.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let listItems: Array<{ ordered: boolean; text: string }> = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const ListTag = isOrdered ? 'ol' : 'ul';
    elements.push(
      <ListTag
        key={`${keyPrefix}-list`}
        className={`my-1.5 space-y-1 pl-5 text-sm leading-relaxed text-slate-700 ${
          isOrdered ? 'list-decimal' : 'list-disc'
        }`}
      >
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInlineMarkdown(item.text)}</li>
        ))}
      </ListTag>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (!trimmed) {
      flushList(`empty-${index}`);
      return;
    }

    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (listItems.length > 0 && listItems[0].ordered) {
        flushList(`switch-${index}`);
      }
      listItems.push({ ordered: false, text: bulletMatch[1] });
      return;
    }

    const orderedMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (orderedMatch) {
      if (listItems.length > 0 && !listItems[0].ordered) {
        flushList(`switch-${index}`);
      }
      listItems.push({ ordered: true, text: orderedMatch[1] });
      return;
    }

    flushList(`line-${index}`);

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const cls =
        level === 1
          ? 'mt-2.5 mb-1 text-base font-bold text-slate-900'
          : level === 2
            ? 'mt-2 mb-1 text-sm font-bold text-slate-900'
            : 'mt-1.5 mb-0.5 text-sm font-semibold text-slate-800';
      elements.push(
        <p key={`h-${index}`} className={cls}>
          {renderInlineMarkdown(headingMatch[2])}
        </p>,
      );
      return;
    }

    elements.push(
      <p key={`p-${index}`} className="my-1 text-sm leading-relaxed text-slate-700">
        {renderInlineMarkdown(trimmed)}
      </p>,
    );
  });

  flushList('end');

  return <div className="space-y-0.5 break-words">{elements}</div>;
};

export const AdvisorChat: React.FC<AdvisorChatProps> = ({
  positions,
  krwSummary,
  usdSummary,
  transactions,
  usdKrwRate = null,
}) => {
  const [apiKey, setApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem(API_KEY_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [persistApiKey, setPersistApiKey] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(API_KEY_STORAGE_KEY));
    } catch {
      return false;
    }
  });
  const [showApiKey, setShowApiKey] = useState(false);
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>('high');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [previousInteractionId, setPreviousInteractionId] = useState<string | null>(null);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // API 키 저장 토글 및 키 변경 시 localStorage 동기화
  useEffect(() => {
    try {
      if (persistApiKey && apiKey.trim()) {
        localStorage.setItem(API_KEY_STORAGE_KEY, apiKey.trim());
      } else {
        localStorage.removeItem(API_KEY_STORAGE_KEY);
      }
    } catch {
      // localStorage 접근 불가 환경 무시
    }
  }, [apiKey, persistApiKey]);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || isLoading) return;

    if (!apiKey.trim()) {
      setInlineNotice(
        'Gemini API 키가 비어 있습니다. 아래 API 키 입력란에 키를 입력한 뒤 상담을 요청해 주세요.',
      );
      return;
    }

    setInlineNotice(null);
    const userMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputText('');
    setIsLoading(true);

    try {
      const result = await askPortfolioAdvisor({
        apiKey,
        userPrompt: trimmed,
        thinkingLevel,
        previousInteractionId,
        positions,
        krwSummary,
        usdSummary,
        transactions,
        usdKrwRate,
      });

      setPreviousInteractionId(result.interactionId);
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: result.replyText,
          timestamp: Date.now(),
          thinkingLevel,
        },
      ]);
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.message
          : 'AI 상담 요청 중 알 수 없는 오류가 발생했습니다.';
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          role: 'assistant',
          content: errMsg,
          timestamp: Date.now(),
          isError: true,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetChat = () => {
    setMessages([]);
    setPreviousInteractionId(null);
    setInlineNotice(null);
  };

  return (
    <aside className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* 상단 헤더 */}
      <div className="border-b border-slate-100 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">AI 포트폴리오 상담</h2>
              <p className="text-[11px] text-slate-500">
                모델: <span className="font-mono font-medium">gemini-4-hydrogen</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleResetChat}
            disabled={isLoading || (messages.length === 0 && !previousInteractionId)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            대화 초기화
          </button>
        </div>

        {/* 투자 유의 안내 문구 */}
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span>AI 분석은 참고용이며 투자 판단과 책임은 본인에게 있습니다.</span>
        </div>

        {/* API 키 설정 */}
        <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3">
          <div className="flex items-center justify-between">
            <label
              htmlFor="gemini-api-key"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700"
            >
              <KeyRound className="h-3.5 w-3.5 text-slate-500" />
              Google Gemini API 키
            </label>
            <span className="text-[11px] text-slate-500">
              연동 현황: KRW {krwSummary.holdingCount} · USD {usdSummary.holdingCount}종목
            </span>
          </div>

          <div className="relative flex items-center">
            <input
              id="gemini-api-key"
              type={showApiKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                setInlineNotice(null);
              }}
              placeholder="AIza... 형식의 API 키 입력"
              autoComplete="off"
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-3 pr-10 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
            <button
              type="button"
              onClick={() => setShowApiKey((prev) => !prev)}
              aria-label={showApiKey ? 'API 키 숨기기' : 'API 키 보기'}
              className="absolute right-2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-600">
            <input
              type="checkbox"
              checked={persistApiKey}
              onChange={(e) => setPersistApiKey(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>이 브라우저(localStorage)에 API 키 저장 (기본: 미저장)</span>
          </label>
        </div>

        {/* 사고 수준 (thinking_level) 선택 */}
        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">사고 수준 (thinking_level)</span>
            <span className="text-[11px] text-slate-400">포트폴리오 데이터 자동 주입</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {THINKING_LEVEL_OPTIONS.map((opt) => {
              const active = thinkingLevel === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setThinkingLevel(opt.value)}
                  className={`rounded-xl border px-2 py-1.5 text-center transition ${
                    active
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-sm'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[11px] font-bold">{opt.label}</div>
                  <div className="text-[10px] opacity-80">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 대화 메시지 목록 */}
      <div
        ref={scrollContainerRef}
        className="flex-1 space-y-3 overflow-y-auto p-4 min-h-[280px] max-h-[480px]"
      >
        {messages.length === 0 ? (
          <div className="space-y-3 py-4">
            <div className="rounded-xl bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
              보유 중인 종목, 섹터 비중, 평단가, 최근 거래 내역이 상담 시 자동으로 함께 전달됩니다.
              아래 추천 질문을 누르거나 직접 질문을 입력해 보세요.
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500">추천 질문</p>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => sendQuestion(q)}
                    disabled={isLoading}
                    className="rounded-full border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-left text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                      msg.isError
                        ? 'bg-rose-100 text-rose-600'
                        : 'bg-indigo-100 text-indigo-600'
                    }`}
                  >
                    <Bot className="h-4 w-4" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 ${
                    msg.role === 'user'
                      ? 'bg-indigo-600 text-sm text-white'
                      : msg.isError
                        ? 'border border-rose-200 bg-rose-50 text-xs text-rose-700'
                        : 'border border-slate-200 bg-slate-50 text-slate-800'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{msg.content}</p>
                  ) : msg.isError ? (
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  ) : (
                    <>
                      {msg.thinkingLevel && (
                        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-indigo-600">
                          Thinking: {msg.thinkingLevel}
                        </div>
                      )}
                      <SafeMarkdownRenderer content={msg.content} />
                    </>
                  )}
                </div>

                {msg.role === 'user' && (
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-700">
                    <User className="h-4 w-4" />
                  </div>
                )}
              </div>
            ))}

            {isLoading && (
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600">
                  <Bot className="h-4 w-4" />
                </div>
                <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                  <span>
                    포트폴리오를 분석 중입니다 ({thinkingLevel.toUpperCase()})...
                  </span>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* 입력 영역 */}
      <div className="border-t border-slate-100 p-3">
        {inlineNotice && (
          <div
            role="alert"
            className="mb-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {inlineNotice}
          </div>
        )}

        {messages.length > 0 && (
          <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => sendQuestion(q)}
                disabled={isLoading}
                className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(inputText);
          }}
          className="flex items-end gap-2"
        >
          <textarea
            rows={2}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendQuestion(inputText);
              }
            }}
            placeholder="포트폴리오에 대해 질문해 보세요 (Enter 전송, Shift+Enter 줄바꿈)"
            className="flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
          <button
            type="submit"
            disabled={isLoading || !inputText.trim()}
            aria-label="상담 전송"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </button>
        </form>
      </div>
    </aside>
  );
};
