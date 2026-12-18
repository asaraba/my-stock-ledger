import type {
  CurrencySummary,
  PortfolioPosition,
  ThinkingLevel,
  Transaction,
} from '../types/stock';
import { formatCurrency, formatNumber, sortTransactionsChronologically } from './portfolio';

const GEMINI_INTERACTIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_MODEL_ID = 'gemini-4-hydrogen';

export interface GeminiInteractionOutput {
  type?: string;
  text?: string;
  summary?: string | Array<{ text?: string }>;
}

export interface GeminiInteractionResponse {
  id?: string;
  model?: string;
  outputs?: GeminiInteractionOutput[];
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

export interface AskPortfolioAdvisorParams {
  apiKey: string;
  userPrompt: string;
  thinkingLevel: ThinkingLevel;
  previousInteractionId?: string | null;
  positions: PortfolioPosition[];
  krwSummary: CurrencySummary;
  usdSummary: CurrencySummary;
  transactions: Transaction[];
  usdKrwRate?: number | null;
}

export interface AskPortfolioAdvisorResult {
  replyText: string;
  interactionId: string | null;
}

/**
 * 현재 보유 포트폴리오 현황(통화별 구분 + 실시간 환율 정보)과 최근 거래 내역을 AI 상담용 컨텍스트 문자열로 직렬화합니다.
 * KRW와 USD 자산은 임의로 1:1 합산하지 않고 통화별로 분리해 전달합니다.
 */
export function buildPortfolioContext(
  positions: PortfolioPosition[],
  krwSummary: CurrencySummary,
  usdSummary: CurrencySummary,
  transactions: Transaction[],
  usdKrwRate: number | null = null,
): string {
  const lines: string[] = [];
  lines.push('아래는 사용자의 최신 주식 포트폴리오 및 거래 내역 스냅샷입니다.');
  if (usdKrwRate && usdKrwRate > 0) {
    lines.push(`참고 실시간 환율: 1 USD = ${usdKrwRate.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}원`);
  }
  lines.push('KRW(원화) 자산과 USD(달러) 자산은 통화별 수치를 구분해 설명하고, 통합 합산 시에만 위 환율을 적용하세요.');
  lines.push('');

  const appendCurrencySection = (label: string, summary: CurrencySummary) => {
    const currencyPositions = positions.filter((p) => p.currency === summary.currency);
    lines.push(`## [${label} 포트폴리오]`);
    if (currencyPositions.length === 0) {
      lines.push('- 보유 종목 없음');
      lines.push('');
      return;
    }

    lines.push(
      `- 보유 종목 수: ${summary.holdingCount}개 / 섹터 수: ${summary.sectorCount}개`,
    );
    lines.push(`- 총 매입금액: ${formatCurrency(summary.totalCost, summary.currency)}`);
    if (summary.totalMarketValue !== null) {
      lines.push(
        `- 총 평가금액(현재가 ${summary.pricedCount}/${summary.holdingCount}종목 반영): ${formatCurrency(summary.totalMarketValue, summary.currency)}`,
      );
      if (summary.totalUnrealizedPnL !== null && summary.totalReturnRate !== null) {
        lines.push(
          `- 총 평가손익/수익률: ${formatCurrency(summary.totalUnrealizedPnL, summary.currency)} (${summary.totalReturnRate.toFixed(2)}%)`,
        );
      }
    } else {
      lines.push('- 총 평가금액: 현재가 미입력 상태 (매입원금 기준으로 비중 산출)');
    }

    lines.push('- 보유 종목 상세:');
    for (const pos of currencyPositions) {
      const currentPriceText =
        pos.currentPrice !== null
          ? formatCurrency(pos.currentPrice, pos.currency)
          : '미입력';
      const pnlText =
        pos.unrealizedPnL !== null && pos.returnRate !== null
          ? `${formatCurrency(pos.unrealizedPnL, pos.currency)} (${pos.returnRate >= 0 ? '+' : ''}${pos.returnRate.toFixed(2)}%)`
          : '미산출';

      lines.push(
        `  * ${pos.ticker} | 분야: ${pos.sector} | 보유: ${formatNumber(pos.quantity)}주 | 평단가: ${formatCurrency(pos.avgBuyPrice, pos.currency)} | 매입금: ${formatCurrency(pos.totalCost, pos.currency)} | 현재가: ${currentPriceText} | 손익: ${pnlText} | 통화 내 비중: ${pos.weight.toFixed(1)}%`,
      );
    }
    lines.push('');
  };

  appendCurrencySection('KRW 원화', krwSummary);
  appendCurrencySection('USD 달러', usdSummary);

  const recentTx = sortTransactionsChronologically(transactions).slice(-10).reverse();
  lines.push('## [최근 거래 내역 (최대 10건)]');
  if (recentTx.length === 0) {
    lines.push('- 거래 내역 없음');
  } else {
    for (const tx of recentTx) {
      const typeLabel = tx.type === 'BUY' ? '매수' : '매도';
      const memoText = tx.memo ? ` (메모: ${tx.memo})` : '';
      lines.push(
        `- ${tx.date} | ${typeLabel} | ${tx.ticker} (${tx.sector}) | ${formatCurrency(tx.price, tx.currency)} × ${formatNumber(tx.quantity)}주${memoText}`,
      );
    }
  }

  return lines.join('\n');
}

/**
 * HTTP 상태 코드 및 응답 본문을 바탕으로 사용자 친화적인 한국어 오류 메시지를 생성합니다.
 */
function mapGeminiErrorMessage(status: number, serverMessage?: string): string {
  const detail = serverMessage ? ` (상세: ${serverMessage})` : '';
  switch (status) {
    case 400:
      return `잘못된 요청(400)입니다. 요청 파라미터 형식을 확인해 주세요.${detail}`;
    case 401:
    case 403:
      return `API 키 인증에 실패했습니다(${status}). 입력한 Gemini API 키가 올바르고 해당 모델 사용 권한이 있는지 확인해 주세요.`;
    case 404:
      return `요청한 모델(${GEMINI_MODEL_ID}) 또는 Interactions API 경로를 찾을 수 없습니다(404).${detail}`;
    case 429:
      return 'API 호출 할당량을 초과했습니다(429). 잠시 기다린 후 다시 시도해 주세요.';
    default:
      if (status >= 500) {
        return `Gemini 서버 일시적 오류가 발생했습니다(${status}). 잠시 후 다시 시도해 주세요.`;
      }
      return `AI 응답 요청 중 오류가 발생했습니다(${status}).${detail}`;
  }
}

/**
 * Google Gemini Interactions API (`gemini-4-hydrogen`)를 직접 호출합니다.
 * 제약사항:
 * - thinking_budget 파라미터 및 thinking_level="MINIMAL" 사용 금지 (400 오류 방지)
 * - temperature, top_p, top_k 미포함
 * - 매 턴 최신 포트폴리오 스냅샷을 system_instruction에 주입하여 보유 변동사항을 즉시 반영
 */
export async function askPortfolioAdvisor({
  apiKey,
  userPrompt,
  thinkingLevel,
  previousInteractionId,
  positions,
  krwSummary,
  usdSummary,
  transactions,
  usdKrwRate = null,
}: AskPortfolioAdvisorParams): Promise<AskPortfolioAdvisorResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('Gemini API 키가 입력되지 않았습니다. 상단의 API 키 입력란에 키를 입력해 주세요.');
  }

  const trimmedPrompt = userPrompt.trim();
  if (!trimmedPrompt) {
    throw new Error('질문 내용을 입력해 주세요.');
  }

  const portfolioSnapshot = buildPortfolioContext(
    positions,
    krwSummary,
    usdSummary,
    transactions,
    usdKrwRate,
  );

  const systemInstruction = [
    '당신은 개인 투자자를 돕는 차분하고 객관적인 주식 포트폴리오 분석 어드바이저입니다.',
    '반드시 한국어로 답변하고, 제공된 실제 보유 내역 수치에 근거해 구체적으로 분석하세요.',
    '투자 권유나 매수/매도 단정이 아니라 리스크 요인, 섹터 집중도, 분산/리밸런싱 관점의 참고 정보를 제공하세요.',
    '',
    portfolioSnapshot,
  ].join('\n');

  const requestBody: Record<string, unknown> = {
    model: GEMINI_MODEL_ID,
    input: trimmedPrompt,
    system_instruction: systemInstruction,
    generation_config: {
      thinking_level: thinkingLevel,
    },
  };

  if (previousInteractionId) {
    requestBody.previous_interaction_id = previousInteractionId;
  }

  let response: Response;
  try {
    response = await fetch(GEMINI_INTERACTIONS_ENDPOINT, {
      method: 'POST',
      headers: {
        'x-goog-api-key': trimmedKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });
  } catch {
    throw new Error(
      '네트워크 연결에 실패했습니다. 인터넷 연결 상태 또는 브라우저 네트워크/CORS 환경을 확인해 주세요.',
    );
  }

  let data: GeminiInteractionResponse | null = null;
  try {
    data = (await response.json()) as GeminiInteractionResponse;
  } catch {
    data = null;
  }

  if (!response.ok) {
    throw new Error(mapGeminiErrorMessage(response.status, data?.error?.message));
  }

  const outputs = data?.outputs ?? [];
  const textParts = outputs
    .filter((item) => item.type === 'text' || (item.type !== 'thought' && typeof item.text === 'string'))
    .map((item) => item.text?.trim() ?? '')
    .filter(Boolean);

  if (textParts.length === 0) {
    throw new Error('AI 모델로부터 표시할 텍스트 응답을 받지 못했습니다. 다시 시도해 주세요.');
  }

  return {
    replyText: textParts.join('\n\n'),
    interactionId: data?.id ?? null,
  };
}
