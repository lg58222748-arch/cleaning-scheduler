// 세무 신청 (현금영수증·세금계산서 발행 신청) — 화면과 서버가 같이 쓰는 규칙.
//   2026-12-29 대표님: "하단에 세무 탭 — 현금영수증 및 세금계산서 발행 신청 → CRM 이랑 연동해서 관리,
//   본사에서 발행해서 건네주면 세무조회에 일반 신청완료 / 법인 신청완료로 바뀌게, 누락 없게 통합 관리"
//   흐름: 팀장·실장이 앱에서 신청(requested) → 본사가 홈택스에서 발행하고 CRM 세무조회에서 '발행 완료'(issued).
//   발행 자체는 사람이 한다 — 여기는 신청·처리 기록만 한 곳에 남김.
//   저장: app_settings 표에 신청 1건 = 1줄 (key 'tax_request:<id>', value = 아래 TaxRequest). → lib/taxRequestStore.ts

export type TaxRequestType = "cash_receipt" | "tax_invoice";
export type TaxRequestStatus = "requested" | "issued" | "cancelled";
/** 현금영수증 용도 — 소득공제(개인, 휴대폰 번호) / 지출증빙(사업자, 사업자번호) */
export type CashReceiptPurpose = "income" | "expense";

export interface TaxRequest {
  id: string;
  scheduleId: string;
  scheduleDate: string; // 청소 날짜 YYYY-MM-DD (신청 때 기준)
  scheduleTitle: string;
  teamName: string; // 배정된 팀 (신청 때 기준)
  type: TaxRequestType;
  amount: number; // 발행 금액 (원)
  customerName: string;
  // 현금영수증
  purpose?: CashReceiptPurpose;
  receiptNumber?: string; // 휴대폰 번호 또는 사업자번호 — 숫자만
  // 세금계산서
  bizNumber?: string; // 사업자등록번호 — 숫자만 10자리
  bizName?: string; // 상호
  ceoName?: string; // 대표자
  email?: string; // 계산서 받을 이메일
  bizAddress?: string;
  bizType?: string; // 업태
  bizItem?: string; // 종목
  memo: string;
  status: TaxRequestStatus;
  requestedBy: { id: string; name: string; role: string };
  requestedAt: string; // ISO
  // 본사 처리 (CRM 세무조회에서 채움)
  issuedAt?: string;
  issuedBy?: string;
  issuedAccount?: "corp" | "personal" | ""; // 발행 완료 때 그 일정의 입금계좌 (법인/일반)
  issueNote?: string; // 본사가 신청자에게 남기는 말 (승인번호 등)
  cancelledAt?: string;
  cancelledBy?: string;
}

/** 신청 폼에서 받는 값 (정리된 뒤) */
export type TaxRequestInput = Pick<
  TaxRequest,
  | "scheduleId" | "type" | "amount" | "customerName" | "purpose" | "receiptNumber"
  | "bizNumber" | "bizName" | "ceoName" | "email" | "bizAddress" | "bizType" | "bizItem" | "memo"
>;

export const TAX_AMOUNT_MIN = 1_000;
export const TAX_AMOUNT_MAX = 100_000_000;

const digitsOf = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const textOf = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** 금액 — "350,000" · "350000원" · 350000 모두 숫자로. 못 읽으면 0 */
export function parseAmount(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v) : 0;
  const d = digitsOf(v);
  return d ? Number(d) : 0;
}

export function isMobileNumber(digits: string): boolean {
  return /^01[016789]\d{7,8}$/.test(digits);
}

export function isBizNumber(digits: string): boolean {
  return /^\d{10}$/.test(digits);
}

export function isEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
}

/** 신청 값 검사 + 정리. 화면(보내기 전)과 서버(저장 전)가 같은 함수를 씀 */
export function checkTaxRequestInput(
  raw: Record<string, unknown>
): { ok: true; value: TaxRequestInput } | { ok: false; error: string } {
  const scheduleId = String(raw.scheduleId ?? "").trim();
  if (!scheduleId) return { ok: false, error: "일정을 먼저 골라 주세요" };
  const type = raw.type === "tax_invoice" ? "tax_invoice" : raw.type === "cash_receipt" ? "cash_receipt" : null;
  if (!type) return { ok: false, error: "현금영수증인지 세금계산서인지 골라 주세요" };
  const amount = parseAmount(raw.amount);
  if (amount < TAX_AMOUNT_MIN) return { ok: false, error: "발행 금액을 적어 주세요" };
  if (amount > TAX_AMOUNT_MAX) return { ok: false, error: "발행 금액이 너무 커요 — 다시 확인해 주세요" };
  const customerName = textOf(raw.customerName, 60);
  const memo = String(raw.memo ?? "").trim().slice(0, 300);

  if (type === "cash_receipt") {
    const purpose: CashReceiptPurpose = raw.purpose === "expense" ? "expense" : "income";
    const receiptNumber = digitsOf(raw.receiptNumber);
    if (purpose === "income") {
      if (!isMobileNumber(receiptNumber)) return { ok: false, error: "현금영수증 받을 휴대폰 번호를 확인해 주세요 (010으로 시작, 10~11자리)" };
    } else if (!isBizNumber(receiptNumber)) {
      return { ok: false, error: "지출증빙은 사업자등록번호 10자리를 적어 주세요" };
    }
    if (!customerName) return { ok: false, error: "고객 이름을 적어 주세요" };
    return { ok: true, value: { scheduleId, type, amount, customerName, purpose, receiptNumber, memo } };
  }

  const bizNumber = digitsOf(raw.bizNumber);
  if (!isBizNumber(bizNumber)) return { ok: false, error: "사업자등록번호 10자리를 적어 주세요" };
  const bizName = textOf(raw.bizName, 80);
  if (!bizName) return { ok: false, error: "상호(회사 이름)를 적어 주세요" };
  const ceoName = textOf(raw.ceoName, 40);
  if (!ceoName) return { ok: false, error: "대표자 이름을 적어 주세요" };
  const email = String(raw.email ?? "").trim().slice(0, 120);
  if (!isEmail(email)) return { ok: false, error: "세금계산서 받을 이메일을 확인해 주세요" };
  return {
    ok: true,
    value: {
      scheduleId, type, amount, customerName: customerName || bizName, bizNumber, bizName, ceoName, email,
      bizAddress: textOf(raw.bizAddress, 160), bizType: textOf(raw.bizType, 60), bizItem: textOf(raw.bizItem, 60), memo,
    },
  };
}

export function taxTypeLabel(t: TaxRequestType): string {
  return t === "tax_invoice" ? "세금계산서" : "현금영수증";
}

export function taxStatusLabel(s: TaxRequestStatus): string {
  return s === "issued" ? "발행 완료" : s === "cancelled" ? "신청 취소" : "본사 확인 중";
}

export function purposeLabel(p: CashReceiptPurpose | undefined): string {
  return p === "expense" ? "지출증빙" : "소득공제";
}

export function fmtBizNumber(d: string): string {
  const s = digitsOf(d);
  return s.length === 10 ? `${s.slice(0, 3)}-${s.slice(3, 5)}-${s.slice(5)}` : s;
}

export function fmtPhoneNumber(d: string): string {
  const s = digitsOf(d);
  if (s.length === 11) return `${s.slice(0, 3)}-${s.slice(3, 7)}-${s.slice(7)}`;
  if (s.length === 10) return `${s.slice(0, 3)}-${s.slice(3, 6)}-${s.slice(6)}`;
  return s;
}

/** 발행에 쓰는 번호 — 현금영수증은 휴대폰/사업자번호, 세금계산서는 사업자번호 (보기 좋게) */
export function taxNumberLabel(r: Pick<TaxRequest, "type" | "purpose" | "receiptNumber" | "bizNumber">): string {
  if (r.type === "tax_invoice") return fmtBizNumber(r.bizNumber || "");
  return r.purpose === "expense" ? fmtBizNumber(r.receiptNumber || "") : fmtPhoneNumber(r.receiptNumber || "");
}

/** 일정 본문(영업탭 양식 '1) 성함 : …' '3) 연락처 : …' '예약금 : …' '잔금 : …')에서 고객 이름·연락처·금액 — 신청 폼 미리 채우기용.
 *  정산을 저장하지 않은 일정이 많아 본문에서 읽음 (CRM 세무조회 lib/accounting-extract 와 같은 금액 규칙). 못 읽으면 빈 값 — 폼에서 직접 적음 */
export function customerFromNote(note: string): { name: string; phone: string; deposit: number; balance: number } {
  const text = String(note || "");
  const MOBILE = /01[016789][-., ~]{0,3}\d{3,4}[-., ~]{0,3}\d{4}/;
  const name =
    text.match(/^[ \t]*1\)[ \t]*성함[ \t]*[:：][ \t]*(.*)$/m)?.[1] ??
    text.match(/(?:성함|성명|고객명|예약자명|예약자)[ \t]*[:：][ \t]*([^\n\r0-9(\[\/]+)/)?.[1] ??
    "";
  const phoneLine = text.match(/^[ \t]*3\)[ \t]*연락처[ \t]*[:：][ \t]*(.*)$/m)?.[1] ?? "";
  const phone = phoneLine.match(MOBILE)?.[0] ?? text.match(MOBILE)?.[0] ?? "";
  const money = (re: RegExp) => Number((text.match(re)?.[1] ?? "").replace(/\D/g, "")) || 0;
  return {
    name: name.replace(/\s+/g, " ").replace(/님$/, "").trim().slice(0, 60),
    phone: phone.replace(/\D/g, ""),
    deposit: money(/(?:예\s*약\s*금|계\s*약\s*금)\s*[:：]\s*([\d,]+)\s*원?/),
    balance: money(/(?:잔\s*금|잔\s*액|잔\s*여\s*금)\s*[:：]\s*([\d,]+)\s*원?/),
  };
}

/** 같은 일정에 이미 들어온 신청 중 '아직 처리 전' 같은 종류 — 새로 넣지 않고 그 신청을 고침 */
export function findOpenRequest(list: TaxRequest[], scheduleId: string, type: TaxRequestType): TaxRequest | undefined {
  return list.find((r) => r.scheduleId === scheduleId && r.type === type && r.status === "requested");
}

/** 목록 순서 — 처리 전(오래 기다린 것부터) → 발행 완료(최근 것부터) → 취소 */
export function sortTaxRequests(list: TaxRequest[]): TaxRequest[] {
  const rank = (r: TaxRequest) => (r.status === "requested" ? 0 : r.status === "issued" ? 1 : 2);
  return [...list].sort((a, b) => {
    const d = rank(a) - rank(b);
    if (d) return d;
    if (a.status === "requested") return a.requestedAt.localeCompare(b.requestedAt);
    return (b.issuedAt || b.cancelledAt || b.requestedAt).localeCompare(a.issuedAt || a.cancelledAt || a.requestedAt);
  });
}
