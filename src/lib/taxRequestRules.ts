// 세무 신청 (현금영수증 신청 · 세금계산서 발행 · 페이백 신청) — 화면과 서버가 같이 쓰는 규칙.
//   2026-12-29 대표님: "하단에 세무 탭 — 현금영수증 및 세금계산서 발행 신청 → CRM 이랑 연동해서 관리,
//   본사에서 발행해서 건네주면 세무조회에 일반 신청완료 / 법인 신청완료로 바뀌게, 누락 없게 통합 관리"
//   흐름: 팀장·실장이 앱에서 신청(requested) → 본사가 홈택스에서 발행하고 CRM 세무조회에서 '발행 완료'(issued).
//   발행 자체는 사람이 한다 — 여기는 신청·처리 기록만 한 곳에 남김.
//   2026-12-29 대표님: "세무 부분에서 현금영수증 신청 / 세금계산서 발행 / 페이백 신청 이렇게 만들어줘봐 일단"
//   → 메뉴 세 개. 페이백(payback) = 받을 계좌(은행·계좌번호·예금주)와 금액을 적어 본사에 신청, 본사가 보내고 '지급 완료'.
//   같은 날 대표님: "일정 검색하는 건 필요없을 것 같고 그냥 내용 넣는 식이면 … 이름 연락처 일치 확인하고 세무조회 부분이랑 연동하면 되잖아"
//   → 앱에서는 일정을 고르지 않고 고객 이름·연락처와 내용만 적음. 서버가 이름·연락처가 같은 청소 일정을 찾아 붙임(scheduleId).
//     못 찾으면 scheduleId 는 빈 값 — 신청은 그대로 본사 시트에 올라가고, 세무조회 줄과만 안 이어짐.
//   같은 날 대표님: "여기에 고객 이름이랑 연락처 검색하면 조회할 수 있게끔 … 관리자 빼고는 본인들 것만 조회되게끔 해야 돼"
//   → 폼의 이름·연락처 칸에 적으면 아래에 일정이 조회됨(누르면 채워지고 그 일정에 붙음).
//     조회·신청 내역은 관리자(대표·관리자·일정관리자)만 전부, 팀장은 본인에게 배정된 일정, 실장은 본인이 예약 넣은 일정만.
//   같은 날 대표님: "세금계산서 발행란에 사업자등록증 첨부할 수도 있게끔" → 세금계산서 폼에 사업자등록증 첨부(선택, 사진·PDF 한 개).
//     파일은 비공개 저장 공간 'tax-request-files' 에, 신청 기록에는 경로·이름만(bizCert). 본사는 CRM 세금계산서 신청 시트에서 열어 봄.
//   이어서 대표님: (첨부하면 상호·대표자 안 적어도 되게 할지 묻자) "네" → 사업자등록증을 붙이면 상호·대표자는 비워도 됨(사업자번호·이메일은 그대로 필수).
//   같은 날 밤 대표님(폼의 공급받는자 등록번호~종목 칸 화면): "여기서 이부분까지는 다 없애고 그냥 사업자 등록증 첨부랑 이메일주소만 남겨놔"
//     → 공급받는자 = 사업자등록증 첨부 + 이메일 둘뿐. 등록번호 칸이 없어졌으니 **사업자등록증이 필수**(본사가 등록증을 보고 발행).
//       예전 화면(아직 새로 안 받은 앱)에서 등록번호를 적어 보낸 신청은 등록증 없이도 그대로 받음. bizNumber·bizName… 칸은 기록에만 남음(예전 신청).
//     "삭제할 수 있게 해줘"(CRM 신청 시트) → 본사가 지우면 신청 줄을 'tax_trash:<id>' 로 옮김 — 앱·시트·세무조회 어디에도 안 나옴(잘못 지웠을 때 되살릴 수 있게 줄은 남김).
//     "본사 쪽에서 현금영수증이나 세금계산서 발행 후 첨부하면 앱에서도 볼 수 있게끔" → 본사가 CRM 시트에서 붙인 발행본(issuedFiles)을 앱 신청 내역에서 봄.
//   이어서 대표님(홈택스 발급 화면 두 장): "현금영수증은 1번 이미지, 세금계산서는 2번 이미지로 나오게끔 … 청소앱에서 말하는 거야,
//     팀장들이 실제로 세금계산서 현금영수증 입력하는 것처럼 시키려는 것" → 앱 신청 폼을 홈택스 발급 화면과 같은 칸·순서로.
//     현금영수증: 자진발급 여부(selfIssue) · 용도구분 · 거래유형(taxFree = 면세) · 발급수단번호 · 총 거래금액(공급가액·부가세는 자동).
//     세금계산서: 공급받는자(등록번호·종사업장번호 subBizNumber·상호·성명·사업장·업태·종목·이메일) · 작성일자(writeDate) · 비고(= memo)
//       · 품목(itemName) · 합계(공급가액·세액 자동) · 이 금액을 청구/영수(chargeType).
//     규격·수량·단가와 현금·수표·어음·외상미수금 칸은 뺌 — 팀장이 부가세 뺀 단가를 계산해야 해서 오히려 틀리기 쉬움.
//   저장: app_settings 표에 신청 1건 = 1줄 (key 'tax_request:<id>', value = 아래 TaxRequest). → lib/taxRequestStore.ts

export type TaxRequestType = "cash_receipt" | "tax_invoice" | "payback";
export const TAX_REQUEST_TYPES: TaxRequestType[] = ["cash_receipt", "tax_invoice", "payback"];
export type TaxRequestStatus = "requested" | "issued" | "cancelled";
/** 현금영수증 용도 — 소득공제(개인, 휴대폰 번호) / 지출증빙(사업자, 사업자번호) */
export type CashReceiptPurpose = "income" | "expense";

/** 세금계산서 — 이 금액을 청구(아직 안 받은 돈) / 영수(이미 받은 돈) 함 */
export type TaxChargeType = "charge" | "receipt";
export const chargeTypeLabel = (c: TaxChargeType | undefined) => (c === "charge" ? "청구" : c === "receipt" ? "영수" : "");
/** 부가세가 견적 금액에 들어 있는지(포함) 따로 더하는지(별도) */
export type TaxVatMode = "included" | "separate";
/** 별도일 때 더하는 부가세 = 견적(예약금+잔금+추가금)의 10% (원 단위 반올림) */
export const taxVatOf = (base: number): number => Math.round(Math.max(0, Math.round(Number(base) || 0)) / 10);
/** 자진발급 때 쓰는 국세청 지정번호 010-000-1234 */
export const TAX_SELF_ISSUE_NUMBER = "0100001234";
/** 부가세 포함 금액 → 공급가액 · 세액 (면세면 세액 0). 홈택스 '계산'과 같은 방식 */
export function taxSplit(amount: number, taxFree?: boolean): { supply: number; vat: number } {
  const total = Math.max(0, Math.round(Number(amount) || 0));
  if (taxFree) return { supply: total, vat: 0 };
  const supply = Math.round(total / 1.1);
  return { supply, vat: total - supply };
}
/** 날짜 글자 YYYY-MM-DD 가 실제 있는 날인지 */
export function isYmd(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === v;
}

/** 신청에 붙인 파일 (세금계산서 — 사업자등록증). path = 저장 공간 안 경로 'u-<올린 사람 id>/<시각>_<랜덤>.<확장자>' */
export interface TaxFile { path: string; name: string; size: number; type: string }
export const TAX_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const TAX_FILE_TYPES = ["image/jpeg", "image/png", "image/heic", "image/heif", "image/webp", "application/pdf"];
// 폴더: 'u-<올린 사람 id>' = 신청자가 붙인 사업자등록증 · 'hq-<신청 id>' = 본사가 붙인 발행본
export const TAX_FILE_PATH_RE = /^(?:u|hq)-[\w-]{1,64}\/\d+_[a-z0-9]+\.[a-z0-9]{1,8}$/;
/** 본사가 붙이는 발행본 폴더 — 신청마다 따로 */
export const taxHqFolder = (requestId: string) => `hq-${String(requestId).replace(/[^\w-]/g, "").slice(0, 64) || "x"}`;
export const TAX_ISSUED_FILES_MAX = 5;
/** 링크(/tax)로 들어온 신청의 신청자 표시 — 로그인이 없어서 사람 이름 대신 이 이름으로 남음 */
export const TAX_LINK_USER = { id: "link", name: "링크 신청", role: "link" } as const;
/** 링크 신청(/tax)을 받는지 — 만든 날 대표님: "아니다 됐어, 일단 앱으로 할게" (2026-12-29) → 닫아 둠.
 *  로그인 없이 넣을 수 있는 길이라 안 쓰는 동안은 꺼 둔다. 다시 쓰자고 하시면 true 로만 바꿔 배포하면 됨(화면·서버는 그대로 있음). */
export const TAX_LINK_OPEN: boolean = false;
export const TAX_LINK_CLOSED_TEXT = "지금은 링크로 신청을 받지 않아요. 새집느낌 파트너 앱의 '세무' 탭에서 신청해 주세요.";
/** 올린 사람별 폴더 — 남이 올린 파일을 내 신청에 붙이지 못하게 서버가 이 앞부분을 확인 */
export const taxFileFolder = (userId: string) => `u-${String(userId).replace(/[^\w-]/g, "").slice(0, 64) || "x"}`;
export function cleanTaxFile(raw: unknown): TaxFile | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const path = String(r.path ?? "");
  if (!TAX_FILE_PATH_RE.test(path)) return undefined;
  return {
    path,
    name: String(r.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || "사업자등록증",
    size: Math.max(0, Math.round(Number(r.size) || 0)),
    type: String(r.type ?? "").slice(0, 80),
  };
}
export const fmtFileSize = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1000))}KB`);

/** 처리 완료 알림 문자 기록 — CRM 이 신청자(담당자)에게 회사 070 문자를 보낸 뒤 남김.
 *  2026-12-29 대표님: "세무 신청한 거 처리 완료되면 자동 문자 날라가게끔 — 담당자들한테(연락처는 일정관리앱에) … 발행본 링크도 첨부해서,
 *  고객에게 복사해서 바로 붙여넣을 수 있도록". kind: done = 완료 누른 때 / file = 완료 뒤에 발행본을 붙인 때(주소만 한 번 더) */
export interface TaxSmsLog { at: string; kind: "done" | "file"; ok: boolean; paths?: string[]; error?: string }
export const TAX_SMS_LOGS_MAX = 10;

export interface TaxRequest {
  id: string;
  scheduleId: string; // 이름·연락처로 찾은 청소 일정 — 못 찾았으면 ""
  scheduleDate: string; // 청소 날짜 YYYY-MM-DD (신청 때 기준, 일정을 못 찾았으면 "")
  scheduleTitle: string;
  teamName: string; // 배정된 팀 (신청 때 기준)
  registrant?: string; // 그 일정을 예약 넣은 실장 (신청 때 기준) — 실장 본인 것만 보이게 하는 데 씀
  requesterOwns?: boolean; // 신청한 사람 본인의 일정이었는지 — 아니면 신청자에게 일정 내용을 안 보여 줌
  /** 일정과 어떻게 이어졌는지 — 없음 = 이름·연락처가 다 맞음 / "name" = 연락처는 일정과 다르고 이름이 같은 일정이 하나뿐이라 이음 / "hq" = 본사가 CRM 에서 직접 고름 */
  matchedBy?: "name" | "hq";
  linkedAt?: string; // 본사가 CRM 에서 이은 시각 (ISO)
  linkedBy?: string; // 본사에서 이은 사람
  scheduleHidden?: boolean; // (앱에 내려줄 때만) 본인 일정이 아니라 일정 날짜·제목을 가림
  type: TaxRequestType;
  amount: number; // 발행 금액 · 페이백 금액 (원)
  customerName: string;
  customerPhone?: string; // 고객 연락처 — 숫자만 (일정 찾는 데 씀)
  // 현금영수증
  purpose?: CashReceiptPurpose;
  receiptNumber?: string; // 발급수단번호: 휴대폰 번호 또는 사업자번호 — 숫자만
  selfIssue?: boolean; // 자진발급 여부 '여' — 고객 번호 없이 국세청 지정번호(010-000-1234)로 발급. 없으면 '부'
  taxFree?: boolean; // 거래유형 '면세' — 없으면 '과세'
  // 세금계산서
  bizNumber?: string; // 사업자등록번호 — 숫자만 10자리
  bizName?: string; // 상호
  ceoName?: string; // 대표자
  email?: string; // 계산서 받을 이메일
  bizAddress?: string;
  bizType?: string; // 업태
  bizItem?: string; // 종목
  subBizNumber?: string; // 종사업장번호 — 숫자 4자리 (없으면 빈 값)
  writeDate?: string; // 작성일자 YYYY-MM-DD (공급 연월일)
  itemName?: string; // 품목
  chargeType?: TaxChargeType; // 이 금액을 (청구 | 영수) 함
  // 고객 정보 아래에 적는 예약금·잔금·추가금 — 견적금액 총합 = 셋의 합 (발행 금액 amount 와는 따로 적는 기록)
  //   2026-12-29 대표님: "이름 연락처 밑에 예약금 잔금 추가금 이렇게 3개 기록하고 바로 밑에 견적금액 총합 얼만지 계산되게끔"
  depositAmount?: number;
  balanceAmount?: number;
  extraAmount?: number;
  vatAmount?: number; // 부가세로 '더한' 금액 — 별도일 때만 (견적의 10%). 포함이면 안 적음
  // 부가세 포함 / 별도 — 2026-12-29 대표님 "부가세 별도랑 포함 선택해서 하게끔해야되나?? 총금액이 계산이 안맞아"
  //   (부가세를 직접 적게 했더니 10%와 다른 값을 적으면 아래 공급가액·세액과 어긋났음 → 고르기만 하고 계산은 자동)
  //   포함: 총합 = 예약금+잔금+추가금, 그 안에 부가세가 들어 있음(÷1.1) / 별도: 총합 = 그 합 + 10%
  vatMode?: TaxVatMode;
  bizCert?: TaxFile; // 사업자등록증 첨부 (선택)
  issuedFiles?: TaxFile[]; // 본사가 발행 뒤 붙인 발행본 (현금영수증·세금계산서 / 페이백은 보낸 내역) — 신청자가 앱에서 봄
  // 페이백 — 돈 받을 계좌
  bankName?: string; // 은행
  accountNumber?: string; // 계좌번호 — 숫자와 - 만
  accountHolder?: string; // 예금주 (받는 분)
  memo: string;
  status: TaxRequestStatus;
  requestedBy: { id: string; name: string; role: string };
  via?: "link"; // 앱 없이 링크(/tax)로 들어온 신청 — 로그인이 없어 누가 넣었는지 확인 안 된 신청
  linkKey?: string; // 링크 신청을 넣은 곳 표시(주소를 알아볼 수 없게 바꾼 값) — 한 곳에서 몰아 넣는 것 막는 데만 씀
  requestedAt: string; // ISO
  // 본사 처리 (CRM 세무조회에서 채움)
  issuedAt?: string;
  issuedBy?: string;
  issuedAccount?: "corp" | "personal" | ""; // 발행 완료 때 그 일정의 입금계좌 (법인/일반)
  issueNote?: string; // 본사가 신청자에게 남기는 말 (승인번호 등)
  smsLogs?: TaxSmsLog[]; // 신청자에게 나간 처리 완료 알림 문자 (최근 10개)
  cancelledAt?: string;
  cancelledBy?: string;
  deletedAt?: string; // 본사가 시트에서 지운 때 — 'tax_trash:<id>' 로 옮겨진 줄에만 있음
  deletedBy?: string;
}

/** 신청 폼에서 받는 값 (정리된 뒤) */
export type TaxRequestInput = Pick<
  TaxRequest,
  | "scheduleId" | "type" | "amount" | "customerName" | "customerPhone" | "purpose" | "receiptNumber" | "selfIssue" | "taxFree"
  | "bizNumber" | "bizName" | "ceoName" | "email" | "bizAddress" | "bizType" | "bizItem" | "bizCert"
  | "subBizNumber" | "writeDate" | "itemName" | "chargeType" | "depositAmount" | "balanceAmount" | "extraAmount" | "vatAmount" | "vatMode"
  | "bankName" | "accountNumber" | "accountHolder" | "memo"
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

/** 고객 연락처 — 휴대폰이 보통이지만 집·회사 전화도 받음 (0으로 시작, 9~11자리) */
export function isPhoneNumber(digits: string): boolean {
  return /^0\d{8,10}$/.test(digits);
}

/** 이름 비교용 — 띄어쓰기·끝의 '님'을 빼고 소문자로 */
export function nameKey(v: unknown): string {
  return String(v ?? "").replace(/\s+/g, "").replace(/님$/, "").toLowerCase();
}

/** 그 일정이 이 고객 것인지 — 일정 제목·본문에 이름이 들어 있어야 함 (연락처는 조회할 때 이미 맞춘 뒤) */
export function scheduleHasName(title: string, note: string, name: string): boolean {
  const key = nameKey(name);
  if (key.length < 2) return false;
  return nameKey(`${title} ${note}`).includes(key);
}

export function isBizNumber(digits: string): boolean {
  return /^\d{10}$/.test(digits);
}

/** 계좌번호 — 은행마다 자릿수가 달라 숫자 8~16자리면 받음 */
export function isAccountNumber(v: string): boolean {
  const n = digitsOf(v).length;
  return n >= 8 && n <= 16;
}

export function isEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
}

/** 신청 값 검사 + 정리. 화면(보내기 전)과 서버(저장 전)가 같은 함수를 씀 */
/** 세금계산서 신청에 공급받는자 정보가 하나도 없음 — 사업자등록증도, (예전 화면에서 적던) 등록번호도 없음 */
export const TAX_CERT_NEEDED = "사업자등록증을 첨부해 주세요 — 등록증에 적힌 대로 본사가 발행해요";
export const lacksBizCert = (v: { type: TaxRequestType; bizNumber?: string; bizCert?: TaxFile }) => v.type === "tax_invoice" && !v.bizCert && !v.bizNumber;

/** certOnFile = 앞서 넣은 같은 신청에 붙여 둔 등록증이 있어 새로 안 붙여도 됨 (서버는 그 신청을 찾은 뒤 lacksBizCert 로 따로 확인) */
export function checkTaxRequestInput(
  raw: Record<string, unknown>,
  opts: { certOnFile?: boolean } = {}
): { ok: true; value: TaxRequestInput } | { ok: false; error: string } {
  const scheduleId = String(raw.scheduleId ?? "").trim(); // 앱은 안 보냄 — 서버가 이름·연락처로 찾음
  const type = TAX_REQUEST_TYPES.find((t) => t === raw.type) ?? null;
  if (!type) return { ok: false, error: "현금영수증 · 세금계산서 · 페이백 중에서 골라 주세요" };
  // 화면에 적는 순서대로 확인 — 고객 이름 → 연락처 → 금액 → 종류별 내용
  const customerName = textOf(raw.customerName, 60);
  if (nameKey(customerName).length < 2) return { ok: false, error: "고객 이름을 적어 주세요" };
  const customerPhone = digitsOf(raw.customerPhone);
  if (!isPhoneNumber(customerPhone)) return { ok: false, error: "고객 연락처를 확인해 주세요" };
  // 금액 — 화면에서 적는 자리 이름으로 안내 (현금영수증 '총 거래금액' · 세금계산서 '합계')
  const amountWord = type === "payback" ? "페이백 금액" : type === "tax_invoice" ? "합계 금액" : "총 거래금액";
  const amount = parseAmount(raw.amount);
  const amountError = amount < TAX_AMOUNT_MIN ? `${amountWord}을 적어 주세요` : amount > TAX_AMOUNT_MAX ? `${amountWord}이 너무 커요 — 다시 확인해 주세요` : "";
  if (type === "payback" && amountError) return { ok: false, error: amountError };
  const memo = String(raw.memo ?? "").trim().slice(0, 300);

  if (type === "payback") {
    const bankName = textOf(raw.bankName, 30);
    if (!bankName) return { ok: false, error: "페이백 받을 은행을 적어 주세요" };
    const accountNumber = String(raw.accountNumber ?? "").replace(/[^\d-]/g, "").replace(/-{2,}/g, "-").replace(/^-|-$/g, "").slice(0, 24);
    if (!isAccountNumber(accountNumber)) return { ok: false, error: "계좌번호를 확인해 주세요 (숫자 8~16자리)" };
    const accountHolder = textOf(raw.accountHolder, 40);
    if (!accountHolder) return { ok: false, error: "예금주(받는 분 이름)를 적어 주세요" };
    return { ok: true, value: { scheduleId, type, amount, customerName, customerPhone, bankName, accountNumber, accountHolder, memo } };
  }

  if (type === "cash_receipt") {
    // 자진발급 '여' = 고객 번호 없이 국세청 지정번호로 (용도는 소득공제로 고정)
    const selfIssue = raw.selfIssue === true;
    const taxFree = raw.taxFree === true;
    const purpose: CashReceiptPurpose = !selfIssue && raw.purpose === "expense" ? "expense" : "income";
    const receiptNumber = selfIssue ? TAX_SELF_ISSUE_NUMBER : digitsOf(raw.receiptNumber);
    if (!selfIssue) {
      if (purpose === "income") {
        if (!isMobileNumber(receiptNumber)) return { ok: false, error: "발급수단번호를 확인해 주세요 — 소득공제는 휴대폰 번호 (010으로 시작, 10~11자리)" };
      } else if (!isBizNumber(receiptNumber)) {
        return { ok: false, error: "발급수단번호를 확인해 주세요 — 지출증빙은 사업자등록번호 10자리" };
      }
    }
    if (amountError) return { ok: false, error: amountError };
    return {
      ok: true,
      value: {
        scheduleId, type, amount, customerName, customerPhone, purpose, receiptNumber, memo,
        ...(selfIssue ? { selfIssue } : {}), ...(taxFree ? { taxFree } : {}),
      },
    };
  }

  // 공급받는자 = 사업자등록증 + 이메일 (2026-12-29 밤, 등록번호~종목 칸을 없앰). 등록증이 없으면 예전 화면처럼 등록번호라도 있어야 함.
  // 등록번호·종사업장번호·상호·성명은 예전 화면에서 온 값이면 그대로 받음 (적었으면 자릿수는 확인)
  // 안내는 화면 순서대로 — 금액(위쪽) → 등록증 → 이메일(맨 아래 공급받는자)
  if (amountError) return { ok: false, error: amountError };
  const bizCert = cleanTaxFile(raw.bizCert);
  const bizNumber = digitsOf(raw.bizNumber);
  if (bizNumber && !isBizNumber(bizNumber)) return { ok: false, error: "공급받는자 등록번호는 사업자등록번호 10자리예요" };
  if (!bizCert && !bizNumber && !opts.certOnFile) return { ok: false, error: TAX_CERT_NEEDED };
  const subBizNumber = digitsOf(raw.subBizNumber);
  if (subBizNumber && subBizNumber.length !== 4) return { ok: false, error: "종사업장번호는 숫자 4자리예요 (없으면 비워 두세요)" };
  const bizName = textOf(raw.bizName, 80);
  const ceoName = textOf(raw.ceoName, 40);
  const email = String(raw.email ?? "").trim().slice(0, 120);
  if (!isEmail(email)) return { ok: false, error: "세금계산서 받을 이메일을 확인해 주세요" };
  // 작성일자·품목·청구/영수 — 홈택스 모양 폼에서 옴 (예전 화면에서 온 신청엔 없음)
  const writeDate = String(raw.writeDate ?? "").trim();
  if (writeDate && !isYmd(writeDate)) return { ok: false, error: "작성일자를 확인해 주세요" };
  const itemName = textOf(raw.itemName, 60);
  const chargeType: TaxChargeType | undefined = raw.chargeType === "charge" ? "charge" : raw.chargeType === "receipt" ? "receipt" : undefined;
  // 예약금·잔금·추가금 — 안 적어도 됨(0). 적은 것만 기록
  const depositAmount = parseAmount(raw.depositAmount), balanceAmount = parseAmount(raw.balanceAmount), extraAmount = parseAmount(raw.extraAmount);
  // 부가세 — 포함/별도를 골랐으면 금액은 여기서 다시 계산(별도 = 10%). 예전 화면(직접 적던 칸)에서 온 값은 그대로 받음
  const baseAmount = depositAmount + balanceAmount + extraAmount;
  const vatMode: TaxVatMode | undefined = !baseAmount ? undefined : raw.vatMode === "separate" ? "separate" : raw.vatMode === "included" ? "included" : undefined;
  const vatAmount = vatMode === "separate" ? taxVatOf(baseAmount) : vatMode === "included" ? 0 : parseAmount(raw.vatAmount);
  if (Math.max(depositAmount, balanceAmount, extraAmount, vatAmount) > TAX_AMOUNT_MAX) return { ok: false, error: "예약금 · 잔금 · 추가금 · 부가세가 너무 커요 — 다시 확인해 주세요" };
  return {
    ok: true,
    value: {
      ...(depositAmount ? { depositAmount } : {}), ...(balanceAmount ? { balanceAmount } : {}), ...(extraAmount ? { extraAmount } : {}), ...(vatAmount ? { vatAmount } : {}), ...(vatMode ? { vatMode } : {}),
      scheduleId, type, amount, customerName, customerPhone, bizNumber, bizName, ceoName, email,
      bizAddress: textOf(raw.bizAddress, 160), bizType: textOf(raw.bizType, 60), bizItem: textOf(raw.bizItem, 60), memo,
      ...(bizCert ? { bizCert } : {}),
      ...(subBizNumber ? { subBizNumber } : {}), ...(writeDate ? { writeDate } : {}), ...(itemName ? { itemName } : {}), ...(chargeType ? { chargeType } : {}),
    },
  };
}

/** 세금계산서 신청에 적은 예약금·잔금·추가금의 합 = 견적금액 총합 (하나도 안 적었으면 0) */
export const taxQuoteTotal = (r: Pick<TaxRequest, "depositAmount" | "balanceAmount" | "extraAmount" | "vatAmount">): number =>
  (r.depositAmount || 0) + (r.balanceAmount || 0) + (r.extraAmount || 0) + (r.vatAmount || 0);
/** '예약금 170,000 · 잔금 458,000 · 추가금 0 → 견적 총합 628,000원' — 하나도 안 적었으면 "" */
export function taxAmountsLabel(r: Pick<TaxRequest, "depositAmount" | "balanceAmount" | "extraAmount" | "vatAmount" | "vatMode">): string {
  const total = taxQuoteTotal(r);
  if (!total) return "";
  const n = (x?: number) => (x || 0).toLocaleString("ko-KR");
  const vat = r.vatMode === "separate" ? `부가세 별도 ${n(r.vatAmount)}` : r.vatMode === "included" ? "부가세 포함" : `부가세 ${r.vatAmount ? n(r.vatAmount) : "0(포함)"}`;
  return `예약금 ${n(r.depositAmount)} · 잔금 ${n(r.balanceAmount)} · 추가금 ${n(r.extraAmount)} · ${vat} → 견적 총합 ${n(total)}원`;
}

export function taxTypeLabel(t: TaxRequestType): string {
  return t === "tax_invoice" ? "세금계산서" : t === "payback" ? "페이백" : "현금영수증";
}

/** 세무 탭 메뉴 이름 — 대표님이 정한 그대로 */
export function taxMenuLabel(t: TaxRequestType): string {
  return t === "tax_invoice" ? "세금계산서 발행" : t === "payback" ? "페이백 신청" : "현금영수증 신청";
}

/** 본사가 처리를 끝냈을 때 부르는 말 — 현금영수증·세금계산서는 '발행', 페이백은 '지급' */
export function taxDoneWord(t?: TaxRequestType): string {
  return t === "payback" ? "지급 완료" : "발행 완료";
}

/** 본사가 붙인 파일을 부르는 말 */
export const taxIssuedFileLabel = (t?: TaxRequestType) => (t === "payback" ? "보낸 내역" : "발행본");
/** 발행본을 고객에게 보낼 때 쓰는 주소(/d/<token>)가 열려 있는 날수 — 보낼 때마다 다시 30일 */
export const TAX_SHARE_DAYS = 30;
// 앱 신청 내역과 같이 내려주는 '보는 주소'가 살아 있는 시간(초) · 한 번에 미리 만들어 두는 파일 수
//   2026-12-29 대표님: "이미지 열고 있으면 렉 오지게 걸리던데" — 누를 때마다 서버에서 주소를 받아 온 뒤에야 사진 창을 열던 것을, 목록과 같이 미리 받아 두게 함
export const TAX_VIEW_SECONDS = 3600;
export const TAX_VIEW_PRELINK_MAX = 60;
export const TAX_IMAGE_TYPE_RE = /^image\/(jpeg|png|webp|gif)$/i; // 앱 안에서 크게 보는 사진 (그 밖은 새 창)
export const TAX_SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
/** 고객에게 보내는 글 (카톡 · 문자 공통) */
export function taxShareText(t: TaxRequestType, url: string): string {
  return `[새집느낌] ${taxTypeLabel(t)} ${taxIssuedFileLabel(t)} 보내드려요.\n아래 주소를 누르면 보실 수 있어요. (${TAX_SHARE_DAYS}일 동안 열려요)\n${url}`;
}
export function taxStatusLabel(s: TaxRequestStatus, t?: TaxRequestType): string {
  return s === "issued" ? taxDoneWord(t) : s === "cancelled" ? "신청 취소" : "본사 확인 중";
}

export function purposeLabel(p: CashReceiptPurpose | undefined): string {
  return p === "expense" ? "지출증빙" : "소득공제";
}

export function fmtBizNumber(d: string): string {
  const s = digitsOf(d);
  return s.length === 10 ? `${s.slice(0, 3)}-${s.slice(3, 5)}-${s.slice(5)}` : s;
}

/**
 * 적는 동안 전화번호에 '-' 를 넣어 줌 (2026-12-29 대표님 "연락처는 자동으로 구분되게끔").
 * 010-1234-5678 · 031-123-4567 · 02-123-4567 · 02-1234-5678. 붙여 넣은 '+82 10-…' 은 010-… 으로.
 * 숫자는 11자리(02 는 10자리)까지만 받음 — 한 자리 더 눌러도 안 늘어남.
 */
export function typePhone(raw: string): string {
  let d = digitsOf(raw);
  if (/^\s*\+\s*82/.test(String(raw ?? ""))) d = "0" + d.slice(2).replace(/^0/, "");
  if (d.startsWith("02")) {
    d = d.slice(0, 10);
    if (d.length <= 2) return d;
    if (d.length <= 5) return `02-${d.slice(2)}`;
    if (d.length <= 9) return `02-${d.slice(2, 5)}-${d.slice(5)}`;
    return `02-${d.slice(2, 6)}-${d.slice(6)}`;
  }
  d = d.slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 7) return `${d.slice(0, 3)}-${d.slice(3)}`;
  if (d.length === 10 && !d.startsWith("010")) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`; // 010 은 늘 11자리라 적는 도중에 모양이 안 바뀌게
  return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
}

/** 적는 동안 사업자등록번호에 '-' (000-00-00000, 숫자 10자리까지) */
export function typeBizNumber(raw: string): string {
  const d = digitsOf(raw).slice(0, 10);
  if (d.length <= 3) return d;
  if (d.length <= 5) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`;
}

export function fmtPhoneNumber(d: string): string {
  const s = digitsOf(d);
  if (s.length === 11) return `${s.slice(0, 3)}-${s.slice(3, 7)}-${s.slice(7)}`;
  if (s.length === 10) return `${s.slice(0, 3)}-${s.slice(3, 6)}-${s.slice(6)}`;
  return s;
}

/** 발행에 쓰는 번호 — 현금영수증은 휴대폰/사업자번호, 세금계산서는 사업자등록증(예전 신청은 사업자번호), 페이백은 받을 계좌 (보기 좋게) */
export function taxNumberLabel(
  r: Pick<TaxRequest, "type" | "purpose" | "receiptNumber" | "bizNumber" | "bizCert" | "bankName" | "accountNumber" | "accountHolder">
): string {
  if (r.type === "payback") return `${r.bankName || ""} ${r.accountNumber || ""}${r.accountHolder ? ` · 예금주 ${r.accountHolder}` : ""}`.trim();
  if (r.type === "tax_invoice") return fmtBizNumber(r.bizNumber || "") || (r.bizCert ? "사업자등록증 첨부" : "");
  return r.purpose === "expense" ? fmtBizNumber(r.receiptNumber || "") : fmtPhoneNumber(r.receiptNumber || "");
}

/** 신청 내역 검색 (앱 세무 탭) — 2026-12-29 대표님: "신청내역 옆에 필터 기능넣어서 검색할 수 있게 해줘 지금 신청내역에서만
 *  다른사람들꺼는 안되고"
 *  서버에 다시 묻지 않고 화면이 이미 받은 목록(관리자 = 전부 / 팀장·실장 = 본인 것) 안에서만 찾음 → 남의 신청은 찾을 길이 없음.
 *  찾는 곳은 카드에 보이는 것만: 종류 · 상태 · 고객 이름 · 연락처 · 금액 · 발급 번호·계좌 · 상호 · 이메일 · 품목 · 일정 제목 · 메모 · 본사가 남긴 말
 *  (extra = 화면이 만들어 보여 주는 글자 — 신청·청소 날짜, 관리자 화면의 신청자·팀) */
export function taxSearchIndex(r: TaxRequest, extra: string[] = []): { text: string; nums: string } {
  const texts = [
    taxTypeLabel(r.type), taxStatusLabel(r.status, r.type), r.type === "cash_receipt" ? purposeLabel(r.purpose) : "",
    r.customerName, r.customerPhone ? fmtPhoneNumber(r.customerPhone) : "", `${(r.amount || 0).toLocaleString("ko-KR")}원`,
    taxNumberLabel(r), r.type === "tax_invoice" ? r.bizName : "", r.type === "tax_invoice" ? r.email : "", r.itemName,
    r.scheduleTitle, r.memo, r.issueNote, ...extra,
  ];
  const nums = [r.customerPhone, r.receiptNumber, r.bizNumber, r.accountNumber, r.amount, r.depositAmount, r.balanceAmount, r.extraAmount];
  return {
    text: texts.filter(Boolean).join("\n").toLowerCase().replace(/[ \t]+/g, ""), // 칸마다 줄을 나눠 두 칸에 걸쳐 맞는 일이 없게
    nums: nums.map((n) => digitsOf(n)).filter(Boolean).join("|"),
  };
}
/** 띄어 쓴 낱말이 모두 들어 있어야 맞음. 숫자(연락처 뒷자리 · 금액)는 '-' ',' 없이도 찾음 — 두 자리부터 */
export function taxSearchMatch(ix: { text: string; nums: string }, query: string): boolean {
  const tokens = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
  return tokens.every((t) => {
    if (ix.text.includes(t)) return true;
    const d = t.replace(/[-.,]/g, "");
    return /^\d{2,}$/.test(d) && ix.nums.includes(d);
  });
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

// ── 돋보기 조회 — 적은 이름·연락처와 '똑같은' 일정만 ──
//   2026-12-29 대표님: "이름이랑 연락처 누르고 옆에 돋보기 버튼 … 누르면 조회 … 이름이랑 연락처가 아예 동일해야되고
//   조금이라도 틀리면 불러오는거 안되게끔"
//   같다고 보는 것은 적는 모양 차이뿐 — 띄어쓰기 · 끝의 '님' · 번호 사이 구분 기호(- . 빈칸). 글자·숫자가 하나라도 다르면 다른 사람.
/** 끝까지 적은 전화번호인지 — 010 은 11자리, 그 밖(지역번호·070·예전 011 등)은 0으로 시작하는 9~11자리 */
export const isFullPhone = (digits: string) => /^010\d{8}$|^0(?!10)\d{8,10}$/.test(digits);

/** 본문 '연락처' 줄에 적힌 번호 전부(두 개 적어 둔 일정도 있음) — 그 줄에 없으면 본문에 처음 나오는 휴대폰 번호 */
export function customerPhonesOfNote(note: string): string[] {
  const text = String(note || "");
  const line = text.match(/^[ \t]*3\)[ \t]*연락처[ \t]*[:：][ \t]*(.*)$/m)?.[1] ?? "";
  const onLine = (line.match(/0\d{1,2}[-., ~]{0,3}\d{3,4}[-., ~]{0,3}\d{4}/g) ?? []).map(digitsOf);
  if (onLine.length) return [...new Set(onLine)];
  const first = text.match(/01[016789][-., ~]{0,3}\d{3,4}[-., ~]{0,3}\d{4}/)?.[0];
  return first ? [digitsOf(first)] : [];
}

/** 일정에 적힌 고객 이름으로 보는 것 — 통째로 · 괄호 메모 앞까지("홍길동 (배우자 …)") · '/' ',' 로 나눠 적은 이름 각각.
 *  (최근 일정의 97%는 이름만 적혀 있고, 나머지는 이런 메모가 붙어 있음 — 2026-12-29 확인) */
export function customerNameKeys(rawName: unknown): string[] {
  const s = String(rawName ?? "");
  const head = s.split(/[(（\[]/)[0];
  const clean = (p: string) => nameKey(p.replace(/[?？!.~\s]+$/g, ""));
  return [...new Set([s, head, ...head.split(/[\/,，·&+]/)].map(clean).filter((k) => k.length >= 2))];
}

/** 그 일정이 적은 이름·연락처와 똑같은 고객 것인지. saved = 정산에 저장된 고객 이름·연락처(있으면 그것과 같아도 됨) */
export function isExactCustomer(note: string, saved: { name?: string; phone?: string } | null | undefined, name: string, phone: string): boolean {
  const key = nameKey(name);
  const digits = digitsOf(phone);
  if (key.length < 2 || !isFullPhone(digits)) return false;
  const names = [...customerNameKeys(customerFromNote(note).name), ...customerNameKeys(saved?.name)];
  const phones = [...customerPhonesOfNote(note), digitsOf(saved?.phone)].filter(Boolean);
  return names.includes(key) && phones.includes(digits);
}

/** 일정 제목 끝의 시공 종류("…/입주청소") — 세금계산서 품목 칸에 넣을 말. 없거나 길면 "" */
export function serviceOfTitle(title: string): string {
  const t = String(title || "");
  const last = t.includes("/") ? t.split("/").pop()?.trim() || "" : "";
  return last && last.length <= 20 && !/[\[\]]/.test(last) ? last : "";
}

/** 같은 일정에 이미 들어온 신청 중 '아직 처리 전' 같은 종류 — 새로 넣지 않고 그 신청을 고침 */
export function findOpenRequest(list: TaxRequest[], scheduleId: string, type: TaxRequestType): TaxRequest | undefined {
  return list.find((r) => r.scheduleId === scheduleId && r.type === type && r.status === "requested");
}

/** 일정을 못 찾은 신청끼리 — 같은 연락처·같은 종류의 '아직 처리 전' 신청 (다시 넣으면 그 신청을 고침) */
export function findOpenUnlinked(list: TaxRequest[], customerPhone: string, type: TaxRequestType): TaxRequest | undefined {
  return list.find((r) => !r.scheduleId && r.customerPhone === customerPhone && r.type === type && r.status === "requested");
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
