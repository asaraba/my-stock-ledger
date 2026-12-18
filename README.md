# 주식 가계부 & AI 포트폴리오 어드바이저

별도의 백엔드 서버 없이 브라우저에서 즉시 실행·동작하는 프론트엔드 전용 주식 가계부 및 `gemini-4-hydrogen` 기반 포트폴리오 상담 웹 애플리케이션입니다.

## 주요 기능

- **거래 내역 관리 (주식 가계부)**
  - 종목명/티커, 분야(섹터 + 직접 입력), 거래 유형(매수/매도), 날짜, 단가, 수량, 통화(KRW/USD), 메모 입력 및 수정/삭제
  - 빈 종목명, 0 이하 단가/수량, 보유 수량 초과 매도 방지 유효성 검사
  - 브라우저 `localStorage` 자동 저장 및 복원
- **포트폴리오 요약 및 표(Table) 뷰**
  - KRW / USD 통화별 분리 집계 및 요약 카드
  - 인라인 현재가 수정, 평가손익/수익률, 비중(%) 계산
  - 금액순·수익률순·비중순·종목명순 정렬 및 섹터별 필터
  - 섹터별 비중 도넛·바 차트, 샘플 데이터 불러오기, CSV 내보내기/불러오기
- **AI 포트폴리오 상담 (`gemini-4-hydrogen`)**
  - 사용자 직접 입력 API 키 (`type="password"`, 보기/숨기기, `localStorage` 저장 선택 옵션)
  - `POST https://generativelanguage.googleapis.com/v1beta/interactions` 직접 호출
  - `thinking_level` 선택 (`LOW`, `MEDIUM`, `HIGH`, `XHIGH`) 및 포트폴리오 컨텍스트 자동 주입
  - 추천 질문 칩, 멀티턴 대화, 대화 초기화

## 기술 스택

- TypeScript 5, React 18 (Vite)
- Tailwind CSS
- `lucide-react`

## 로컬 실행 방법

```bash
npm install
npm run dev
```

프로덕션 빌드:

```bash
npm run build
```
