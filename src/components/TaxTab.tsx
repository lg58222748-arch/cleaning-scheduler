"use client";

// 세무 탭 — 현금영수증 신청 · 세금계산서 발행 · 페이백 신청 (메뉴 세 개). 2026-12-29 대표님 요청.
//   첫 화면 = 메뉴 세 개 + 신청 내역. 메뉴를 누르면 바로 신청 폼 — 고객 이름·연락처와 내용만 적음.
//   (같은 날 대표님: "일정 검색하는 건 필요없을 것 같고 그냥 내용 넣는 식이면 … 이름 연락처 일치 확인하고 세무조회랑 연동")
//   → 일정은 고르지 않음. 서버가 이름·연락처가 같은 청소 일정을 찾아 붙여 줌 (못 찾아도 신청은 들어가고 본사가 확인).
//   팀장·실장이 신청 → 본사가 처리하고 CRM 재무회계 시트에서 '발행 완료'(페이백은 '지급 완료') → 여기 '신청 내역'이 바뀜.
//   같은 날 대표님: "여기에 고객 이름이랑 연락처 검색하면 조회할 수 있게끔 … 관리자 빼고는 본인들 것만 조회되게끔"
//   → 이름·연락처 칸에 적으면 바로 아래에 일정이 조회됨. 누르면 이름·연락처가 채워지고 그 일정에 붙음(안 눌러도 서버가 찾아 붙임).
//   조회·신청 내역은 관리자(대표·관리자·일정관리자)만 전부, 팀장·실장은 본인 것만 (서버 /api/tax-requests 가 로그인 확인 뒤 거름).
//   같은 날 대표님: "세금계산서 발행란에 사업자등록증 첨부할 수도 있게끔" → 세금계산서 폼 맨 위에 사업자등록증 첨부(선택, 사진·PDF 한 개).
//   고르면 바로 올라가고(사진은 줄여서), 신청할 때 그 파일이 신청에 붙음. 신청 내역에서 다시 볼 수 있음.
//   이어서: 사업자등록증을 붙이면 상호·대표자는 비워도 됨 · 본사가 CRM 에서 붙인 발행본(현금영수증·세금계산서 / 페이백은 보낸 내역)을 신청 내역에서 봄.
//   이어서(홈택스 발급 화면 두 장): "현금영수증은 1번 이미지, 세금계산서는 2번 이미지로 … 팀장들이 실제로 세금계산서 현금영수증 입력하는 것처럼"
//   → 현금영수증·세금계산서 폼을 홈택스 발급 화면과 같은 칸·순서·색으로(조각은 TaxFormParts). 맨 위 '고객 정보'만 우리 앱 칸(일정 찾기).
//     현금영수증: 공급사업자 정보 → 거래정보 등록(거래일자·승인번호·자진발급 여부·용도구분·거래유형·발급수단번호·총 거래금액·공급가액·부가세·메모) → 발급요청.
//     세금계산서: 고객 정보(이름·연락처·예약금·잔금·추가금·견적금액 총합)·작성일자·비고·합계금액/공급가액/세액 → 품목 한 줄 → 이 금액을 (청구/영수) 함
//       → 공급자 → 공급받는자 → 발급하기.
//       (처음엔 홈택스처럼 공급자·공급받는자가 위였음. 같은 날 대표님: "이름 연락처 밑에 예약금 잔금 추가금 이렇게 3개 기록하고 바로 밑에
//        견적금액 총합 얼만지 계산되게끔 … 2번 이미지 부분(작성일자~청구/영수)을 고객이름 연락처랑 붙여봐" → 금액 부분을 위로 올려 한 표로 붙임.
//        예약금·잔금·추가금은 안 적어도 되는 기록 칸, 견적금액 총합 = 셋의 합. 발행 금액(품목 '합계')은 따로 적음 — 총합을 합계에 자동으로 넣지 않음.)
//     공급가액·세액은 합계를 적으면 자동. 단추 이름은 홈택스와 같지만 누르면 본사로 '신청'이 들어감(발급은 본사가 함).
//   페이백은 홈택스 화면이 아니라 예전 모양 그대로.
//   같은 날 대표님(고객 정보 칸 화면): "일단 조회 기능 없애봐 이거 넣으니까 오류 나는 것도 있는 듯"
//   → 이름·연락처를 적을 때 일정이 조회돼 뜨던 것(누르면 채워지고 금액·작성일자·품목도 따라오던 것)을 폼에서 뺌.
//     이름·연락처 칸은 그대로 — 신청하면 서버가 같은 이름·연락처의 일정을 찾아 세무조회에 연결하는 건 전과 같음.
//     서버의 조회(action 'lookup')는 남겨 둠(다시 넣으라고 하시면 화면만 되살리면 됨). 다시 넣자고 먼저 권하지 말 것.
//   같은 날 저녁 대표님(고객 정보 칸 화면): "이름이랑 연락처 누르고 옆에 돋보기 버튼같은거 한개 만들어주고 누르면 조회 되게끔 … 내용 불러와지게끔
//     … 이름이랑 연락처가 아예 동일해야되고 조금이라도 틀리면 불러오는거 안되게끔 … 내용이 바로 불러와지게끔 — 애매하게 목록 띄우고 이런거 말고"
//   → 고객 연락처 칸 옆 돋보기(runLookup). 누르면 서버 action 'load' 가 적은 이름·연락처와 **똑같은** 일정 하나의 내용을 내려주고 그대로 칸에 채움:
//       세금계산서 = 예약금·잔금·추가금(→ 합계) + 작성일자(청소한 날, 아직 안 지난 날이면 오늘 그대로) + 품목(시공 종류)
//       현금영수증 = 총 거래금액(예약금 + 잔금 + 추가금) / 페이백 = 채울 칸 없음(일정을 찾았다는 표시만)
//     목록·후보는 안 띄움. 적는 동안 저절로 조회하지 않음(전에 뺀 방식). 불러온 뒤 이름·연락처를 고치면 불러온 일정은 풀림(금액은 그대로 둠).
//     신청할 때 불러온 일정 id 를 같이 보내 그 일정에 붙임 — 안 불러왔으면 전처럼 서버가 이름·연락처로 찾음. 링크 화면(user = null)에는 없음.
//   이어서 대표님(입주청소 [1/2] · 탄성코트 [2/2] 로 나뉜 예약을 불러온 화면): "이렇게 입주청소, 탄성코트 두개 나눠져 있는건 돋보기 누르면
//     2개중에 선택하게끔해줘" → 나뉜 예약이면 바로 채우지 않고 연락처 아래 '서비스 선택' 줄(입주청소 · 12/29(화) / 탄성코트 · 12/26(토))을 띄움.
//     고르면 그 서비스 일정의 금액·날짜·품목이 채워지고 그 일정에 신청이 붙음. 다른 쪽을 누르면 바로 바뀜. 안 고르고 신청은 막음.
//     (나뉜 예약이 아닌 것 — 같은 고객의 예전 일정 — 은 전처럼 오늘과 가장 가까운 날 하나를 바로 채움)
//   같은 날 밤 대표님(공급받는자 등록번호·종사업장 번호·상호·성명·사업장·업태·종목 칸 화면): "여기서 이부분까지는 다 없애고 그냥 사업자 등록증
//     첨부랑 이메일주소만 남겨놔" → 공급받는자 = 사업자등록증 첨부(필수) + 이메일. 나머지 칸은 다시 넣지 말 것 (본사가 등록증을 보고 발행).
//   같은 날 밤 대표님(신청 내역 화면): "신청내역 옆에 필터 기능넣어서 검색할 수 있게 해줘 지금 신청내역에서만 다른사람들꺼는 안되고"
//     → '신청 내역' 제목 옆에 검색 칸. 서버에 다시 묻지 않고 이미 받은 목록(관리자 = 전부 / 팀장·실장 = 본인 것) 안에서만 거름
//       — 남의 신청은 목록에 없으니 찾을 길이 없음. 전체/확인 중/완료 숫자도 찾은 것 기준으로 바뀜.
//   같은 날 대표님: "청소앱 없는 사람을 위해서 그냥 링크도 만들어 줄 수 있어? 현금영수증 · 세금계산서 · 페이백 발행"
//   → 로그인 없이 여는 화면 /tax (components/TaxPublic) 이 이 폼을 그대로 씀: user = null 이면 '링크 신청'.
//     링크 신청은 넣기만 됨 — 신청 내역·취소·파일 보기 없음, 서버는 /api/tax-requests/public (일정을 찾았는지도 안 알려 줌).
//   규칙은 lib/taxRequestRules.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@/types";
import { Share } from "@capacitor/share";
import { showAlert, showConfirm } from "@/lib/dialog";
import { shrinkImage } from "@/lib/shrinkImage";
import {
  checkTaxRequestInput, fmtPhoneNumber, taxSearchIndex, taxSearchMatch, isFullPhone, nameKey, parseAmount, purposeLabel, typeBizNumber, typePhone, taxVatOf, type TaxVatMode,
  taxDoneWord, taxMenuLabel, taxNumberLabel, taxStatusLabel, taxTypeLabel, TAX_REQUEST_TYPES,
  TAX_FILE_MAX_BYTES, TAX_IMAGE_TYPE_RE, TAX_VIEW_SECONDS, taxIssuedFileLabel, taxShareText, type TaxFile, chargeTypeLabel, taxSplit, type TaxChargeType,
  type CashReceiptPurpose, type TaxRequest, type TaxRequestType, taxAmountsLabel,
} from "@/lib/taxRequestRules";
import { HtCols, HtRadio, HtRow, HtSection, HtTable, HT_BTN_LINE, HT_BTN_MAIN, HT_FIXED, HT_INPUT } from "@/components/TaxFormParts";

type Mode = "home" | TaxRequestType; // home = 메뉴 세 개 + 신청 내역
type ListFilter = "all" | "requested" | "issued";

// 메뉴 설명 한 줄
const MENU_HINT: Record<TaxRequestType, string> = {
  cash_receipt: "고객이 현금영수증을 원할 때",
  tax_invoice: "사업자 고객이 세금계산서를 원할 때",
  payback: "페이백 받을 계좌를 적어 본사에 신청",
};
// 링크(/tax)로 연 사람에게 보여 주는 설명 — 고객 본인이 넣을 수도 있어서 말을 바꿈
const LINK_MENU_HINT: Record<TaxRequestType, string> = {
  cash_receipt: "현금영수증이 필요할 때",
  tax_invoice: "사업자라서 세금계산서가 필요할 때",
  payback: "페이백 받을 계좌를 적어 신청",
};
const BANKS = ["국민", "신한", "우리", "하나", "농협", "기업", "카카오뱅크", "토스뱅크", "새마을금고", "우체국"];
// 이메일 뒷부분 — 홈택스의 '직접입력' 목록처럼 고르면 채워짐
const ISSUED_BTN = "inline-flex items-center px-2 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 active:bg-gray-50 disabled:opacity-50";
const EMAIL_HOSTS = ["naver.com", "gmail.com", "daum.net", "hanmail.net", "nate.com", "kakao.com"];
// 폼을 연 시각 (한국 시간) — 홈택스 '거래일자'처럼 보여 줌
const kstStamp = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
// 홈택스 메모 칸의 Byte 수 (한글 2 · 영문 숫자 1)
const byteLen = (v: string) => [...v].reduce((n, ch) => n + (ch.charCodeAt(0) > 127 ? 2 : 1), 0);
const num = (n: number) => (n || 0).toLocaleString("ko-KR");

const WD = ["일", "월", "화", "수", "목", "금", "토"];
const dayLabel = (d: string) =>
  /^\d{4}-\d{2}-\d{2}/.test(d) ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}(${WD[new Date(`${d.slice(0, 10)}T00:00:00Z`).getUTCDay()]})` : d;
const atLabel = (iso: string) => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const k = new Date(t + 9 * 3600_000).toISOString();
  return `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))} ${k.slice(11, 16)}`;
};
const won = (n: number) => `${(n || 0).toLocaleString("ko-KR")}원`;
const withCommas = (v: string) => {
  const d = v.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return d ? Number(d).toLocaleString("ko-KR") : "";
};

/**
 * 적는 동안 '-' 를 넣어 주는 칸 (연락처 · 사업자번호).
 * 글자가 바뀌면 커서가 맨 뒤로 튀므로, 커서 앞의 숫자 개수를 세어 두었다가 같은 자리로 되돌림 — 중간을 고칠 때 필요.
 */
function typeWithDashes(e: React.ChangeEvent<HTMLInputElement>, fmt: (raw: string) => string, set: (v: string) => void) {
  const el = e.target;
  const raw = el.value;
  const next = fmt(raw);
  const before = raw.slice(0, el.selectionStart ?? raw.length).replace(/\D/g, "").length;
  set(next);
  let pos = 0;
  for (let seen = 0; pos < next.length && seen < before; pos++) if (/\d/.test(next[pos])) seen++;
  requestAnimationFrame(() => {
    if (document.activeElement !== el) return;
    try { el.setSelectionRange(pos, pos); } catch { /* 커서를 못 옮기는 칸이면 그대로 둠 */ }
  });
}

const statusCls = (s: TaxRequest["status"]) =>
  s === "issued" ? "bg-emerald-100 text-emerald-700" : s === "cancelled" ? "bg-gray-100 text-gray-500" : "bg-amber-100 text-amber-700";

const inputCls = "w-full border border-gray-300 rounded-lg px-3 py-2.5 text-[15px] bg-white focus:outline-none focus:border-blue-500";
const labelCls = "block text-xs font-semibold text-gray-600 mb-1";

/** user = null 이면 링크(/tax)로 연 화면 — 로그인 없이 넣기만 함. initialType = 처음부터 그 폼을 열어 둠 (/tax?type=…) */
export default function TaxTab({ user, active, initialType }: { user: User | null; active: boolean; initialType?: TaxRequestType }) {
  const [mode, setMode] = useState<Mode>("home");
  const hp = useRef<HTMLInputElement>(null); // 링크 화면에만 있는, 사람 눈에 안 보이는 칸 (자동 입력 프로그램 거르기)
  const [err, setErr] = useState<string | null>(null);

  // ── 서버 호출 ──
  const call = useCallback(
    async <T,>(body: Record<string, unknown>): Promise<{ ok: true; data: T } | { ok: false; error: string }> => {
      try {
        const r = await fetch(user ? "/api/tax-requests" : "/api/tax-requests/public", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(user ? { username: user.username, password: user.password, ...body } : { ...body, hp: hp.current?.value ?? "" }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return { ok: false, error: j.error ?? `처리하지 못했어요 (${r.status})` };
        return { ok: true, data: j as T };
      } catch {
        return { ok: false, error: "인터넷 연결을 확인해 주세요" };
      }
    },
    [user]
  );

  // ── 신청 내역 ──
  const [requests, setRequests] = useState<TaxRequest[]>([]);
  const [scope, setScope] = useState<"all" | "mine">("mine");
  const [listLoading, setListLoading] = useState(false);
  const [listLoaded, setListLoaded] = useState(false);
  const [listFilter, setListFilter] = useState<ListFilter>("all");
  const [listQuery, setListQuery] = useState(""); // 신청 내역 검색 — 받은 목록 안에서만 거름
  const shareUrls = useRef<Record<string, string>>({}); // 발행본 경로 → 보낼 주소 (목록과 같이 받아 둠 — 보내기를 누르는 순간 바로 쓰려고)
  // 첨부 경로 → 보는 주소 (목록과 같이 받아 둠 — [보기]를 누르는 순간 사진을 바로 열려고). 주소는 1시간짜리라 받은 시각을 같이 적어 둠
  //   2026-12-29 대표님: "이미지 열고 있으면 렉 오지게 걸리던데" — 전에는 누를 때마다 서버에서 주소를 받아 온 뒤에야 창이 떴음
  const viewUrls = useRef<Record<string, { url: string; at: number }>>({});
  const warmed = useRef<Map<string, HTMLImageElement>>(new Map()); // 미리 받아 둔 사진 (경로 → 그림) — 붙들고 있어야 다시 안 받음
  const freshView = (path: string): string | null => {
    const v = viewUrls.current[path];
    return v && Date.now() - v.at < (TAX_VIEW_SECONDS - 600) * 1000 ? v.url : null;
  };
  // 최근 신청의 사진 몇 장은 목록이 뜬 뒤 한가할 때 미리 받아 둠 → 누르면 기다림 없이 보임 (PDF·오래된 것은 누를 때 받음)
  const warmViews = useCallback((list: TaxRequest[]) => {
    const todo: [string, string][] = [];
    for (const r of list) {
      for (const f of [...(r.issuedFiles ?? []), ...(r.bizCert ? [r.bizCert] : [])]) {
        const v = viewUrls.current[f.path];
        if (todo.length < 4 && v && TAX_IMAGE_TYPE_RE.test(f.type || "") && !warmed.current.has(f.path)) todo.push([f.path, v.url]);
      }
    }
    if (todo.length === 0) return;
    const run = () => { for (const [p, url] of todo) { const im = new Image(); im.decoding = "async"; im.src = url; warmed.current.set(p, im); } };
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
    if (idle) idle(run, { timeout: 1500 }); else setTimeout(run, 300);
  }, []);
  const loadList = useCallback(async () => {
    setListLoading(true);
    const r = await call<{ scope: string; requests: TaxRequest[]; shares?: Record<string, string>; views?: Record<string, string> }>({ action: "list" });
    setListLoading(false);
    if (!r.ok) { setErr(r.error); return; }
    setErr(null);
    shareUrls.current = r.data.shares ?? {};
    // 아직 쓸 수 있는 주소는 그대로 둠 (주소가 바뀌면 이미 받아 둔 사진을 또 받게 됨)
    const now = Date.now();
    for (const [p, url] of Object.entries(r.data.views ?? {})) if (!freshView(p)) viewUrls.current[p] = { url, at: now };
    warmViews(r.data.requests ?? []);
    setRequests(r.data.requests ?? []);
    setScope(r.data.scope === "all" ? "all" : "mine");
    setListLoaded(true);
  }, [call, warmViews]);

  // 탭을 처음 열 때 신청 내역을 불러옴
  const listStarted = useRef(false);
  useEffect(() => {
    if (!user || !active || listStarted.current) return; // 링크 화면엔 신청 내역이 없음
    const t = setTimeout(() => { listStarted.current = true; loadList(); }, 0);
    return () => clearTimeout(t);
  }, [user, active, loadList]);

  // ── 신청 폼 — 고객 이름·연락처 + 내용 (일정은 서버가 이름·연락처로 찾음) ──
  const type: TaxRequestType = mode === "home" ? "cash_receipt" : mode;
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [amount, setAmount] = useState("");
  // 세금계산서 — 고객 이름·연락처 아래 예약금·잔금·추가금 (견적금액 총합 = 셋의 합, 2026-12-29 대표님)
  const [depositAmt, setDepositAmt] = useState("");
  const [balanceAmt, setBalanceAmt] = useState("");
  const [extraAmt, setExtraAmt] = useState("");
  const [vatMode, setVatMode] = useState<TaxVatMode | "">(""); // 부가세 포함 / 별도 — 금액은 자동 (별도 = 견적의 10%)
  const autoAmount = useRef(""); // 위 네 칸으로 자동으로 채운 '합계' 값 — 직접 고친 합계와 구분하려고
  const [purpose, setPurpose] = useState<CashReceiptPurpose>("income");
  // 현금영수증 — 홈택스 '거래정보 등록' 칸
  const [openedAt, setOpenedAt] = useState(""); // 폼을 연 시각 (거래일자 칸에 보여 줌)
  const [selfIssue, setSelfIssue] = useState(false); // 자진발급 여부 '여'
  const [taxFree, setTaxFree] = useState(false); // 거래유형 '면세'
  const [receiptNumber, setReceiptNumber] = useState("");
  const [numTouched, setNumTouched] = useState(false); // 발급수단번호를 직접 고쳤는지 — 안 고쳤으면 소득공제는 고객 연락처를 따라감
  // 세금계산서 — 작성일자 · 품목 · 청구/영수
  const [writeDate, setWriteDate] = useState("");
  const [dateTouched, setDateTouched] = useState(false); // 안 골랐으면 오늘
  const [itemName, setItemName] = useState("");
  const [chargeType, setChargeType] = useState<TaxChargeType>("receipt");
  const [emailId, setEmailId] = useState(""); // 이메일 앞 @ 뒤 — 홈택스처럼 두 칸
  const [emailHost, setEmailHost] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [memo, setMemo] = useState("");
  const [formErr, setFormErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const phoneDigits = customerPhone.replace(/\D/g, "");
  // 돋보기로 불러온 일정 (없으면 null) · 조회 상태 — 2026-12-29 대표님 "돋보기 버튼 … 내용이 바로 불러와지게끔"
  type LoadedItem = { id: string; date: string; service: string; deposit: number; balance: number; extra: number };
  const [loaded, setLoaded] = useState<(LoadedItem & { count: number }) | null>(null);
  const [choices, setChoices] = useState<LoadedItem[] | null>(null); // 여러 서비스로 나뉜 예약이면 서비스별 내용 — 고른 것이 loaded
  const [look, setLook] = useState<"" | "loading" | "need" | "none" | "error">("");
  const lookKey = useRef(""); // 지금 기다리는 조회 (이름|번호) — 기다리는 사이 칸을 고치면 그 결과는 버림
  const autoItem = useRef(""); // 조회가 채운 품목 · 작성일자 · 금액 — 직접 적은 값과 구분하려고
  const autoDate = useRef("");
  const autoFill = useRef<{ parts: string[]; amount: string } | null>(null);

  // 세금계산서 — 사업자등록증 첨부 (선택). 고르면 바로 올리고, 신청할 때 신청에 붙임
  const [cert, setCert] = useState<TaxFile | null>(null);
  const [certBusy, setCertBusy] = useState(false);
  const certInput = useRef<HTMLInputElement>(null);
  // 신청 내역에서 사진 크게 보기 — 창은 누르는 즉시 뜨고(url 이 아직 없으면 '불러오는 중'), 사진이 다 뜨면 loaded
  const [certView, setCertView] = useState<{ id: string; path?: string; filePath: string; name: string; url: string | null; retried?: boolean; error?: string } | null>(null);
  const [certLoaded, setCertLoaded] = useState(false);
  const viewSeq = useRef(0); // 늦게 온 답이 그 사이 닫았거나 바꾼 창을 건드리지 않게
  // 신청에 안 붙은 채 버려지는 파일은 지움 (서버가 본인 파일·안 붙은 파일인지 다시 확인)
  const dropCert = (c: TaxFile | null) => { if (c && user) void call({ action: "file-remove", path: c.path }); }; // 링크 화면은 지우기 없음(본인 확인을 못 해서)
  const pickCert = async (file: File) => {
    if (certBusy) return;
    setCertBusy(true);
    setFormErr(null);
    try {
      const { blob, name, type: fileType } = await shrinkImage(file);
      if (blob.size > TAX_FILE_MAX_BYTES) { setFormErr("파일은 10MB 까지만 올릴 수 있어요"); return; }
      const sign = await call<{ path: string; signedUrl: string }>({ action: "file-sign", fileName: name, fileType, size: blob.size });
      if (!sign.ok) { setFormErr(sign.error); return; }
      // 저장 공간으로 바로 올림 (서버를 안 거쳐서 큰 사진도 됨 — 일정 첨부와 같은 방식)
      const put = await fetch(sign.data.signedUrl, { method: "PUT", headers: { "Content-Type": fileType || "application/octet-stream" }, body: blob });
      if (!put.ok) { setFormErr(`사업자등록증을 올리지 못했어요 (${put.status}). 다시 해 주세요.`); return; }
      dropCert(cert); // 다른 파일로 바꾼 경우 먼저 올린 것은 지움
      setCert({ path: sign.data.path, name, size: blob.size, type: fileType });
    } catch {
      setFormErr("사업자등록증을 올리지 못했어요. 인터넷 연결을 확인해 주세요.");
    } finally {
      setCertBusy(false);
      if (certInput.current) certInput.current.value = "";
    }
  };
  const removeCert = () => { dropCert(cert); setCert(null); };
  // path 없이 = 신청자가 붙인 사업자등록증, path = 본사가 붙인 발행본
  const openCert = async (r: TaxRequest, path?: string) => {
    const file = path ? r.issuedFiles?.find((f) => f.path === path) : r.bizCert;
    const ready = file ? freshView(file.path) : null;
    const isImage = !!file && TAX_IMAGE_TYPE_RE.test(file.type || "");
    // 사진은 앱 안에서 크게 — 창부터 바로 띄우고, 주소가 이미 있으면 서버를 안 기다림
    if (file && isImage) {
      const seq = ++viewSeq.current;
      setCertLoaded(false);
      setCertView({ id: r.id, path, filePath: file.path, name: file.name, url: ready });
      if (ready) return;
      const res = await call<{ url: string; name: string; type: string }>({ action: "file-url", id: r.id, path });
      if (viewSeq.current !== seq) return;
      if (!res.ok) { setCertView((v) => v && { ...v, error: res.error }); return; }
      viewUrls.current[file.path] = { url: res.data.url, at: Date.now() };
      setCertView((v) => v && { ...v, url: res.data.url });
      return;
    }
    // PDF 등은 새 창 (일정 첨부와 같은 방식) — 주소가 이미 있으면 누른 그 자리에서 바로 엶
    if (ready) { if (!window.open(ready, "_blank")) window.location.href = ready; return; }
    const res = await call<{ url: string; name: string; type: string }>({ action: "file-url", id: r.id, path });
    if (!res.ok) { await showAlert(res.error); return; }
    if (file) viewUrls.current[file.path] = { url: res.data.url, at: Date.now() };
    if (TAX_IMAGE_TYPE_RE.test(res.data.type)) { ++viewSeq.current; setCertLoaded(false); setCertView({ id: r.id, path, filePath: file?.path ?? "", name: res.data.name, url: res.data.url, retried: true }); }
    else if (!window.open(res.data.url, "_blank")) window.location.href = res.data.url;
  };
  const closeCertView = () => { ++viewSeq.current; setCertView(null); };
  // 받아 둔 주소가 그새 못 쓰게 됐으면(시간이 지났거나 본사가 파일을 바꿈) 서버에서 새로 받아 한 번만 다시 엶
  const retryCertView = async () => {
    const v = certView;
    if (!v) return;
    if (v.retried) { setCertView({ ...v, error: "사진을 불러오지 못했어요" }); return; }
    const seq = ++viewSeq.current;
    delete viewUrls.current[v.filePath];
    setCertView({ ...v, url: null, retried: true });
    const res = await call<{ url: string; name: string; type: string }>({ action: "file-url", id: v.id, path: v.path });
    if (viewSeq.current !== seq) return;
    if (!res.ok) { setCertView((c) => c && { ...c, error: res.error }); return; }
    if (v.filePath) viewUrls.current[v.filePath] = { url: res.data.url, at: Date.now() };
    setCertView((c) => c && { ...c, url: res.data.url });
  };

  // ── 본사 발행본: 카톡 등으로 보내기 · 문자로 보내기 (2026-12-29 대표님: "다운로드 받거나 카톡으로 보내거나 문자로 보낼 수 있는 기능이 있어야 — 팀장들이 좀 불편하다네")
  //   보내기 = 파일 자체가 아니라 30일 동안 열리는 주소를 보냄 (앱 껍데기가 파일을 직접 넘길 수 없어서 — 받는 사람은 주소를 눌러 봄).
  //   같은 날 "저장 버튼은 없애도 될 거 같고, 카톡 보내기 문자 보내기 했을 때 렉이 오지게 걸리는데"
  //   → [저장] 뺌. 보낼 주소는 신청 내역과 같이 받아 두고(shareUrls) 누르는 순간 바로 엶 — 서버에는 뒤에서 '보냈음'만 알림(30일을 새로 셈).
  const [fileBusy, setFileBusy] = useState(""); // 주소를 서버에서 받아 와야 하는 드문 경우에만 ("<path>|kakao" 등)
  const sharing = useRef(false); // 연달아 두 번 눌리는 것 막기 (1초 남짓 — 공유 창이 닫혔다는 신호를 못 받아도 단추가 죽지 않게 시간으로 풂)
  /** 서버에 '보냈음' 알림 — 기다리지 않음. 앱이 뒤로 가도 끝까지 가게 keepalive */
  const touchShare = (r: TaxRequest, path: string) => {
    if (!user) return;
    void fetch("/api/tax-requests", {
      method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
      body: JSON.stringify({ username: user.username, password: user.password, action: "file-share", id: r.id, path }),
    }).catch(() => {});
  };
  /** 보낼 글 — 받아 둔 주소가 있으면 바로(문자열), 없으면 서버에서 받아 옴(Promise) */
  const shareTextOf = (r: TaxRequest, path: string): string | Promise<string | null> => {
    const url = shareUrls.current[path];
    if (url) { touchShare(r, path); return taxShareText(r.type, url); }
    return (async () => {
      const res = await call<{ url: string; text: string }>({ action: "file-share", id: r.id, path });
      if (!res.ok) { await showAlert(res.error); return null; }
      shareUrls.current[path] = res.data.url;
      return res.data.text;
    })();
  };
  const withShareText = async (r: TaxRequest, path: string, kind: "kakao" | "sms", go: (text: string) => Promise<void> | void) => {
    if (sharing.current) return;
    sharing.current = true;
    window.setTimeout(() => { sharing.current = false; }, 1200);
    const got = shareTextOf(r, path);
    let text: string | null;
    if (typeof got === "string") text = got;
    else { setFileBusy(`${path}|${kind}`); try { text = await got; } finally { setFileBusy(""); } }
    if (text) await go(text);
  };
  const sendIssuedKakao = (r: TaxRequest, path: string) => withShareText(r, path, "kakao", async (text) => {
    const cancelled = (e: unknown) => /cancel|abort/i.test(`${(e as Error)?.name || ""} ${(e as Error)?.message || ""}`);
    // 1) 앱: 휴대폰의 '공유' 창 (카카오톡 · 문자 · 메일 등을 고름) 2) 브라우저의 공유 3) 안 되면 글을 복사
    try { await Share.share({ text }); return; } catch (e) { if (cancelled(e)) return; }
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch (e) { if (cancelled(e)) return; }
    }
    try {
      await navigator.clipboard.writeText(text);
      await showAlert("보낼 글을 복사했어요.\n카톡 대화창에 붙여 넣어 보내 주세요.");
    } catch {
      await showAlert(`아래 글을 복사해서 보내 주세요.\n\n${text}`);
    }
  });
  const sendIssuedSms = (r: TaxRequest, path: string) => withShareText(r, path, "sms", (text) => {
    const phone = (r.customerPhone || "").replace(/\D/g, "");
    const isIOS = /iPhone|iPad/i.test(navigator.userAgent);
    window.location.href = `sms:${phone}${isIOS ? "&" : "?"}body=${encodeURIComponent(text)}`;
  });

  const resetForm = () => {
    dropCert(cert); setCert(null);
    setCustomerName(""); setCustomerPhone(""); setAmount(""); setDepositAmt(""); setBalanceAmt(""); setExtraAmt(""); setVatMode(""); autoAmount.current = "";
    setPurpose("income"); setSelfIssue(false); setTaxFree(false); setReceiptNumber(""); setNumTouched(false);
    setWriteDate(""); setDateTouched(false); setItemName(""); setChargeType("receipt");
    setEmailId(""); setEmailHost("");
    setBankName(""); setAccountNumber(""); setAccountHolder("");
    setMemo(""); setFormErr(null);
    setLoaded(null); setChoices(null); setLook(""); lookKey.current = ""; autoItem.current = ""; autoDate.current = ""; autoFill.current = null;
  };
  // 이름·연락처를 고치면 불러온 일정은 풀림 (채워 둔 금액은 그대로 — 신청할 때 서버가 적힌 이름·연락처로 다시 찾음)
  const dropLoaded = () => { lookKey.current = ""; setLoaded(null); setChoices(null); setLook(""); };
  const openMenu = (t: TaxRequestType) => { resetForm(); setOpenedAt(kstStamp()); setMode(t); };
  const goHome = () => { setFormErr(null); setMode("home"); };
  // 주소에 종류가 적혀 있으면(/tax?type=…) 처음부터 그 폼을 엶
  useEffect(() => {
    if (!initialType) return;
    const t = setTimeout(() => { setOpenedAt(kstStamp()); setMode(initialType); }, 0);
    return () => clearTimeout(t);
  }, [initialType]);

  const changePurpose = (p: CashReceiptPurpose) => {
    if (p === purpose) return;
    setPurpose(p);
    setReceiptNumber(""); setNumTouched(false); // 소득공제 = 휴대폰 번호, 지출증빙 = 사업자번호 — 서로 다른 번호라 바꾸면 칸을 비움
  };

  // ── 홈택스 모양 폼에 보여 줄 값 ──
  // 발급수단번호: 자진발급이면 국세청 지정번호, 직접 안 고쳤으면 소득공제는 고객 연락처와 같은 번호
  const receiptValue = selfIssue ? "010-000-1234" : numTouched ? receiptNumber : purpose === "income" ? customerPhone : "";
  // 작성일자: 직접 안 골랐으면 오늘
  const today = openedAt.slice(0, 10);
  const writeDateValue = dateTouched ? writeDate : today;
  const email = emailId.trim() || emailHost.trim() ? `${emailId.trim()}@${emailHost.trim()}` : "";
  // 이메일 앞 칸에 주소를 통째로 붙여 넣으면 @ 에서 나눔
  const typeEmailId = (v: string) => {
    const t = v.replace(/\s/g, "").slice(0, 64);
    if (t.includes("@")) { const [a, b] = t.split("@"); setEmailId(a); if (b) setEmailHost(b.slice(0, 60)); } else setEmailId(t);
  };
  const split = taxSplit(parseAmount(amount), mode === "cash_receipt" && taxFree);
  // 견적 = 예약금 + 잔금 + 추가금. 부가세는 '포함 / 별도'만 고르고 금액은 자동:
  //   포함 → 총합 = 견적 (그 안에 부가세가 들어 있음) / 별도 → 총합 = 견적 + 10%
  //   (2026-12-29 대표님 "부가세 별도랑 포함 선택해서 하게끔해야되나?? 총금액이 계산이 안맞아" — 부가세를 직접 적던 칸을 바꿈)
  const quoteBase = parseAmount(depositAmt) + parseAmount(balanceAmt) + parseAmount(extraAmt);
  const quoteVat = vatMode === "separate" ? taxVatOf(quoteBase) : vatMode === "included" ? taxSplit(quoteBase).vat : 0; // 화면에 보여 줄 부가세
  const quoteTotal = quoteBase + (vatMode === "separate" ? quoteVat : 0); // 견적금액 총합
  // 금액 칸이나 포함/별도가 바뀌면 아래 '합계'(발행 금액)가 총합으로 자동으로 채워짐 — 합계는 그 뒤에 직접 고칠 수 있음.
  //   세 칸을 다 지우면, 합계가 자동으로 채운 값 그대로일 때만 같이 비움 (직접 적은 합계는 안 건드림).
  const syncAmount = (parts: string[], vm: TaxVatMode | "") => {
    const base = parts.reduce((a, x) => a + parseAmount(x), 0);
    const sum = base + (vm === "separate" ? taxVatOf(base) : 0);
    const next = sum > 0 ? withCommas(String(sum)) : "";
    if (sum > 0 || amount === autoAmount.current) setAmount(next);
    autoAmount.current = next;
  };
  const typeQuote = (set: (v: string) => void, which: 0 | 1 | 2) => (raw: string) => {
    const v = withCommas(raw);
    set(v);
    const parts = [depositAmt, balanceAmt, extraAmt];
    parts[which] = v;
    syncAmount(parts, vatMode);
  };
  const pickVatMode = (vm: TaxVatMode | "") => {
    setVatMode(vm);
    syncAmount([depositAmt, balanceAmt, extraAmt], vm);
  };

  // ── 돋보기: 적은 이름·연락처와 똑같은 일정의 내용을 바로 불러옴 (목록 없음 · 한 글자라도 다르면 안 불러옴 — 서버 action 'load') ──
  // 앞서 불러와 채워 둔 칸 — 그 뒤 손대지 않았으면 비움 (못 찾았는데 앞 손님 금액이 남아 있지 않게)
  const undoFill = () => {
    const a = autoFill.current;
    if (a && type === "tax_invoice" && depositAmt === a.parts[0] && balanceAmt === a.parts[1] && extraAmt === a.parts[2]) {
      setDepositAmt(""); setBalanceAmt(""); setExtraAmt(""); syncAmount(["", "", ""], vatMode);
    }
    if (a && type === "cash_receipt" && amount === a.amount) setAmount("");
    if (dateTouched && writeDate === autoDate.current) setDateTouched(false);
    if (autoItem.current && itemName === autoItem.current) setItemName("");
    autoFill.current = null; autoDate.current = ""; autoItem.current = "";
  };
  const runLookup = async () => {
    if (look === "loading") return;
    (document.activeElement as HTMLElement | null)?.blur?.(); // 키보드를 내려 채워진 칸이 보이게
    const nm = customerName.trim();
    if (nameKey(nm).length < 2 || !isFullPhone(phoneDigits)) { setLoaded(null); setChoices(null); setLook("need"); return; }
    const key = `${nameKey(nm)}|${phoneDigits}`;
    lookKey.current = key;
    setLoaded(null); setChoices(null);
    setLook("loading");
    const r = await call<{ found: boolean; reason?: string; count?: number; schedule?: LoadedItem; choices?: LoadedItem[] }>({ action: "load", name: nm, phone: phoneDigits });
    if (lookKey.current !== key) return; // 기다리는 사이 이름·연락처를 고쳤으면 버림
    if (!r.ok) { setLook("error"); return; }
    const s = r.data.schedule;
    if (!r.data.found || !s) {
      if (r.data.reason === "need") { setLook("need"); return; }
      undoFill();
      setLook("none");
      return;
    }
    // 여러 서비스로 나뉜 예약 — 바로 채우지 않고 '서비스 선택'을 띄움 (고르면 pickChoice 가 채움)
    if ((r.data.choices?.length ?? 0) >= 2) { undoFill(); setChoices(r.data.choices ?? null); setLook(""); return; }
    applyLoaded(s, r.data.count ?? 1);
  };
  const pickChoice = (id: string) => {
    const s = choices?.find((x) => x.id === id);
    if (s && s.id !== loaded?.id) applyLoaded(s, 1);
  };
  // 불러온 일정 하나의 내용을 칸에 채움
  const applyLoaded = (s: LoadedItem, count: number) => {
    setLoaded({ ...s, count });
    setLook("");
    setFormErr(null);
    const c = (n: number) => (n > 0 ? withCommas(String(n)) : "");
    const sum = s.deposit + s.balance + s.extra;
    if (sum <= 0) { undoFill(); return; } // 일정에 금액이 안 적혀 있음 — 찾았다는 표시만
    if (type === "tax_invoice") {
      const parts = [c(s.deposit), c(s.balance), c(s.extra)];
      setDepositAmt(parts[0]); setBalanceAmt(parts[1]); setExtraAmt(parts[2]);
      syncAmount(parts, vatMode);
      autoFill.current = { parts, amount: "" };
      // 작성일자 = 청소한 날. 아직 안 지난 날짜면(홈택스는 앞날로 못 끊음) 오늘 그대로 — 앞서 조회가 넣어 둔 날짜였으면 오늘로 되돌림
      if (/^\d{4}-\d{2}-\d{2}$/.test(s.date) && s.date <= today) { setWriteDate(s.date); setDateTouched(true); autoDate.current = s.date; }
      else if (dateTouched && writeDate === autoDate.current) { setDateTouched(false); autoDate.current = ""; }
      if (s.service && (!itemName.trim() || itemName === autoItem.current)) { setItemName(s.service); autoItem.current = s.service; }
    } else if (type === "cash_receipt") {
      const v = withCommas(String(sum));
      setAmount(v);
      autoFill.current = { parts: [], amount: v };
    }
  };
  // 돋보기 아래 한 줄 — 무엇을 불러왔는지 / 왜 못 불러왔는지
  const loadedText = (() => {
    if (!loaded) return "";
    const what = `${dayLabel(loaded.date)}${loaded.service ? ` ${loaded.service}` : ""} 일정`;
    const sum = loaded.deposit + loaded.balance + loaded.extra;
    const many = !choices && loaded.count > 1 ? ` (같은 이름·연락처 일정 ${loaded.count}건 중 오늘과 가장 가까운 날)` : "";
    if (type === "payback") return `${what}을 찾았어요 — 금액·계좌는 직접 적어 주세요${many}`;
    if (sum <= 0) return `${what}을 찾았어요 — 일정에 금액이 안 적혀 있어 금액은 직접 적어 주세요${many}`;
    if (type === "cash_receipt") {
      const parts = [loaded.deposit ? `예약금 ${num(loaded.deposit)}` : "", loaded.balance ? `잔금 ${num(loaded.balance)}` : "", loaded.extra ? `추가금 ${num(loaded.extra)}` : ""].filter(Boolean);
      return `${what} — ${parts.join(" + ")}${parts.length > 1 ? ` = ${num(sum)}원` : "원"}을 총 거래금액에 넣었어요. 다르면 고쳐 주세요${many}`;
    }
    return `${what} 내용을 불러왔어요${many}`;
  })();

  // 같은 연락처·같은 종류로 본사 확인 중인 내 신청 — 다시 넣으면 그 신청이 바뀜 (서버 규칙과 같은 안내)
  const openSame = phoneDigits.length >= 9
    ? requests.find((r) => r.status === "requested" && r.type === type && r.customerPhone === phoneDigits)
    : undefined;

  const submit = async () => {
    if (sending) return;
    if (certBusy) { setFormErr("사업자등록증을 올리는 중이에요 — 잠시만 기다려 주세요"); return; }
    if (choices && !loaded) { setFormErr(`어느 서비스 건인지 골라 주세요 (${choices.map((c) => c.service || "일정").join(" · ")})`); return; }
    if (type === "tax_invoice" && quoteBase > 0 && !vatMode) { setFormErr("부가세 포함 · 별도를 골라 주세요"); return; }
    if (type === "tax_invoice" && !writeDateValue) { setFormErr("작성일자를 골라 주세요"); return; }
    const raw = {
      // 돋보기로 불러온 일정이 있으면 그 일정에, 없으면 서버가 이름·연락처로 찾아 붙임
      scheduleId: loaded?.id ?? "",
      type, customerName, customerPhone, amount, purpose,
      receiptNumber: receiptValue, selfIssue, taxFree,
      email,
      writeDate: writeDateValue, itemName, chargeType,
      depositAmount: depositAmt, balanceAmount: balanceAmt, extraAmount: extraAmt, vatMode,
      bizCert: type === "tax_invoice" ? cert ?? undefined : undefined,
      bankName, accountNumber, accountHolder, memo,
    };
    const checked = checkTaxRequestInput(raw, { certOnFile: !!openSame?.bizCert });
    if (!checked.ok) { setFormErr(checked.error); return; }
    setFormErr(null);
    const v = checked.value;
    const summary =
      `${taxTypeLabel(v.type)} ${won(v.amount)}\n` +
      `고객 ${v.customerName} · ${fmtPhoneNumber(v.customerPhone || "")}\n` +
      (v.type === "cash_receipt"
        ? `${purposeLabel(v.purpose)} · ${taxNumberLabel(v)}${v.selfIssue ? " (자진발급)" : ""}${v.taxFree ? " · 면세" : ""}\n`
        : v.type === "payback"
          ? `${taxNumberLabel(v)}\n`
          : `${v.bizCert ? "사업자등록증 첨부" : "앞서 첨부한 사업자등록증"} · ${v.email}\n` +
            `작성일자 ${v.writeDate || "-"}${v.itemName ? ` · ${v.itemName}` : ""}${v.chargeType ? ` · ${chargeTypeLabel(v.chargeType)}` : ""}\n${taxAmountsLabel(v) ? `${taxAmountsLabel(v)}\n` : ""}`) +
      (openSame ? "\n앞서 넣은 같은 신청이 이 내용으로 바뀌어요.\n" : "") +
      "\n본사에 신청할까요?";
    if (!(await showConfirm(summary))) return;
    setSending(true);
    const r = await call<{ request: TaxRequest; replaced: boolean; matched: boolean }>({ action: "create", ...v });
    setSending(false);
    if (!r.ok) { setFormErr(r.error); return; }
    setCert(null); // 신청에 붙었으니 폼에서만 비움 (파일은 그대로)
    if (!user) {
      // 링크 신청 — 일정을 찾았는지는 서버가 안 알려 줌. 신청 내역도 없으니 접수됐다는 말만
      await showAlert(`신청이 접수됐어요.\n\n본사에서 확인하고\n${v.type === "payback" ? "보내 드려요" : "발행해 드려요"}.`);
      resetForm();
      setMode("home");
      return;
    }
    const done = v.type === "payback" ? "본사에서 보내면 신청 내역이\n지급 완료로 바뀌어요." : "본사에서 발행하면 신청 내역이\n발행 완료로 바뀌어요.";
    await showAlert(
      r.data.matched
        ? `신청했어요.\n${r.data.request.scheduleDate ? `${dayLabel(r.data.request.scheduleDate)} ` : ""}청소 일정과 연결됐어요.\n\n${done}`
        : `신청했어요.\n\n같은 이름·연락처의 청소 일정은\n찾지 못했어요.\n본사에서 확인하고 처리해요.\n\n이름·연락처를 잘못 적었으면\n취소하고 다시 신청해 주세요.`
    );
    setMode("home");
    setListFilter("all"); setListQuery(""); // 방금 넣은 신청이 바로 보이게
    loadList();
  };

  const cancel = async (r: TaxRequest) => {
    if (!(await showConfirm(`${taxTypeLabel(r.type)} ${won(r.amount)} 신청을 취소할까요?`))) return;
    const res = await call<{ request: TaxRequest }>({ action: "cancel", id: r.id });
    if (!res.ok) { await showAlert(res.error); loadList(); return; }
    loadList();
  };

  // 검색 — 카드에 보이는 글자·숫자만 모아 두고(신청자·팀은 관리자 화면에만 보이므로 그때만) 적은 말로 거름
  const searchIx = useMemo(() => new Map(requests.map((r) => [r.id, taxSearchIndex(r, [
    atLabel(r.requestedAt), dayLabel(r.scheduleDate || ""), r.writeDate ? dayLabel(r.writeDate) : "", r.issuedAt ? atLabel(r.issuedAt) : "",
    ...(scope === "all" ? [r.requestedBy?.name || "", r.teamName || ""] : []),
  ])])), [requests, scope]);
  const listWord = listQuery.trim();
  const searched = useMemo(
    () => (listWord ? requests.filter((r) => { const ix = searchIx.get(r.id); return !!ix && taxSearchMatch(ix, listWord); }) : requests),
    [requests, searchIx, listWord]
  );
  const counts = useMemo(() => {
    let requested = 0, issued = 0;
    for (const r of searched) { if (r.status === "requested") requested++; else if (r.status === "issued") issued++; }
    return { requested, issued, all: searched.length };
  }, [searched]);
  const shown = useMemo(() => (listFilter === "all" ? searched : searched.filter((r) => r.status === listFilter)), [searched, listFilter]);
  // 메뉴 옆 '확인 중 N' — 종류별 처리 전 신청 수
  const pendingByType = useMemo(() => {
    const m: Record<TaxRequestType, number> = { cash_receipt: 0, tax_invoice: 0, payback: 0 };
    for (const r of requests) if (r.status === "requested" && r.type in m) m[r.type]++;
    return m;
  }, [requests]);

  // ── 폼 조각 (현금영수증·세금계산서 = 홈택스 모양, 페이백 = 예전 모양) ──
  const ht = mode === "cash_receipt" || mode === "tax_invoice";
  const nameInput = (
    <input
      type="text"
      value={customerName}
      onChange={(e) => { setCustomerName(e.target.value.slice(0, 60)); dropLoaded(); }}
      placeholder="예약한 분 이름"
      className={ht ? HT_INPUT : inputCls}
    />
  );
  const phoneInput = (
    <input
      type="tel"
      inputMode="numeric"
      autoComplete="off"
      value={customerPhone}
      onChange={(e) => typeWithDashes(e, typePhone, (v) => { setCustomerPhone(v); dropLoaded(); })}
      onKeyDown={(e) => { if (e.key === "Enter" && user) { e.preventDefault(); runLookup(); } }}
      enterKeyHint={user ? "search" : undefined}
      placeholder="010-0000-0000"
      className={ht ? HT_INPUT : inputCls}
    />
  );
  // 연락처 칸 + 돋보기 (앱에서만 — 링크 화면에는 조회가 없음)
  //   번호 칸이 번호 한 줄(약 8.8글자 폭)보다 좁아지는 폰(폭 320 · 글자 크게 보기)에서는 돋보기가 아랫줄로 내려가 가로로 넓어짐 — 번호가 잘리지 않게
  const phoneWithLookup = !user ? phoneInput : (
    <div className="flex flex-wrap items-center gap-1.5">
      <div className="grow-[999] basis-0 min-w-[8.8em] text-[15px]">{phoneInput}</div>
      <button
        type="button"
        data-tax-lookup
        onClick={runLookup}
        disabled={look === "loading"}
        aria-label="이름·연락처로 일정 내용 불러오기"
        className="grow basis-10 h-10 rounded-md bg-blue-600 text-white flex items-center justify-center active:bg-blue-700 disabled:opacity-60"
      >
        {look === "loading" ? (
          <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
        ) : (
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.6-4.6M10.5 17.5a7 7 0 100-14 7 7 0 000 14z" />
          </svg>
        )}
      </button>
    </div>
  );
  // 나뉜 예약의 서비스 고르기 — 고르는 순간 그 서비스 일정의 내용이 채워짐
  const choiceRadio = !choices ? null : (
    <span data-tax-choices>
      <HtRadio<string>
        name="tax-load-choice"
        value={loaded?.id ?? ""}
        options={choices.map((c) => [c.id, `${c.service || "일정"} · ${dayLabel(c.date)}`])}
        onChange={pickChoice}
      />
    </span>
  );
  const choiceRow = !choices ? null : (
    <HtRow label="서비스 선택" required>
      {choiceRadio}
      {!loaded && <div className="text-[11px] leading-snug break-keep font-semibold text-red-500">어느 서비스 건인지 골라 주세요</div>}
    </HtRow>
  );
  const lookupMsg = !user ? null : choices && !loaded ? (
    <div data-tax-lookup-msg="pick" className="text-[11.5px] leading-snug break-keep font-semibold text-blue-600">
      여러 서비스로 나뉜 예약이에요 ({choices.map((c) => c.service || "일정").join(" · ")}) — 아래에서 고르면 내용을 불러와요.
    </div>
  ) : loaded ? (
    <div data-tax-lookup-msg="ok" className="text-[11.5px] leading-snug break-keep font-semibold text-emerald-700">✓ {loadedText}</div>
  ) : look === "none" ? (
    <div data-tax-lookup-msg="none" className="text-[11.5px] leading-snug break-keep font-semibold text-red-500">
      이름·연락처가 똑같은 {scope === "all" ? "" : "내 "}일정이 없어요. 한 글자라도 다르면 안 불러와요.
    </div>
  ) : look === "need" ? (
    <div data-tax-lookup-msg="need" className="text-[11.5px] leading-snug break-keep font-semibold text-red-500">이름과 연락처를 끝까지 적고 눌러 주세요.</div>
  ) : look === "error" ? (
    <div data-tax-lookup-msg="error" className="text-[11.5px] leading-snug break-keep font-semibold text-red-500">
      불러오지 못했어요 — 잠시 뒤 다시 눌러 주세요. 그대로 적어서 신청해도 돼요.
    </div>
  ) : null;
  const lookupNote = user ? "적고 돋보기를 누르면 일정 내용을 불러와요" : "청소 일정을 찾는 데 써요";
  // 금액 칸 (현금영수증 '총 거래금액' · 세금계산서 품목 '합계' · 페이백 금액)
  const amountInput = (
    <input
      type="text"
      inputMode="numeric"
      value={amount}
      onChange={(e) => setAmount(withCommas(e.target.value))}
      placeholder="0"
      className={ht ? `${HT_INPUT} text-right font-semibold` : `${inputCls} pr-9 text-right font-semibold`}
    />
  );
  // 예약금·잔금·추가금·부가세 칸 (세금계산서 고객 정보 아래) — 적는 대로 견적금액 총합과 아래 '합계'가 따라감
  const moneyRow = (value: string, onType: (raw: string) => void) => (
    <div className="flex items-center gap-1.5">
      <input type="text" inputMode="numeric" value={value} onChange={(e) => onType(e.target.value)} placeholder="0" className={`${HT_INPUT} text-right`} />
      <span className="shrink-0 text-[13px] text-gray-600">원</span>
    </div>
  );
  const notices = (
    <>
      {openSame && (
        <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
          이 연락처로 본사 확인 중인 {taxTypeLabel(type)} 신청({won(openSame.amount)})이 있어요. 다시 신청하면 그 신청이 새 내용으로 바뀌어요.
        </div>
      )}
      {formErr && <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-2">{formErr}</div>}
    </>
  );
  const clearForm = async () => {
    if (!(await showConfirm("적은 내용을 모두 지울까요?"))) return;
    openMenu(type);
  };

  return (
    <div className="h-full overflow-y-auto bg-gray-50">
      <div className="p-3 space-y-2 pb-24 max-w-lg mx-auto">
        {/* 링크 화면에만 — 사람 눈에 안 보이는 칸. 자동 입력 프로그램이 채우면 서버가 그 신청을 버림 */}
        {!user && (
          <input ref={hp} type="text" name="hp_note" tabIndex={-1} autoComplete="off" aria-hidden="true" defaultValue=""
            style={{ position: "absolute", left: -9999, width: 1, height: 1, opacity: 0 }} />
        )}
        {/* ── 첫 화면: 메뉴 세 개 ── */}
        {mode === "home" && (
          <>
            <div className="bg-white rounded-xl border border-gray-200 p-3">
              <div className="flex items-center justify-between">
                <div className="text-base font-bold text-gray-900">{user ? "세무 신청" : "새집느낌 세무 신청"}</div>
                {user && (
                  <button type="button" onClick={loadList} disabled={listLoading} className="text-xs text-blue-500 disabled:text-gray-300">
                    {listLoading ? "불러오는 중…" : "새로고침"}
                  </button>
                )}
              </div>
              <div className="mt-0.5 text-xs text-gray-500 leading-relaxed break-keep">
                {user ? (
                  <>아래에서 골라 고객 이름·연락처와 내용을 적어 신청해요. 본사에서 처리하면 신청 내역이 <b className="text-emerald-600">완료</b>로 바뀌어요.</>
                ) : (
                  <>아래에서 골라 예약한 분 이름·연락처와 내용을 적어 주세요. 본사에서 확인하고 처리해 드려요.</>
                )}
              </div>
            </div>

            {TAX_REQUEST_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => openMenu(t)}
                className="w-full text-left bg-white rounded-xl border border-gray-200 px-4 py-3.5 flex items-center gap-3 active:bg-gray-50"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[16px] font-bold text-gray-900">{taxMenuLabel(t)}</div>
                  <div className="mt-0.5 text-xs text-gray-500">{(user ? MENU_HINT : LINK_MENU_HINT)[t]}</div>
                </div>
                {pendingByType[t] > 0 && (
                  <span className="shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700">확인 중 {pendingByType[t]}</span>
                )}
                <span className="shrink-0 text-xl leading-none text-gray-300" aria-hidden>›</span>
              </button>
            ))}
          </>
        )}

        {/* ── 메뉴 안: 머리 (뒤로 + 이름) ── */}
        {mode !== "home" && (
          <div className="bg-white rounded-xl border border-gray-200 px-3 py-2.5 flex items-center gap-2">
            <button type="button" onClick={goHome} className="shrink-0 px-2 py-1 -ml-1 text-sm text-blue-500 active:bg-gray-50 rounded-lg">‹ 뒤로</button>
            <div className="text-base font-bold text-gray-900">{taxMenuLabel(type)}</div>
          </div>
        )}

        {err && <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg p-3">{err}</div>}

        {/* ── 현금영수증 — 홈택스 '현금영수증 발급' 화면 모양 ── */}
        {mode === "cash_receipt" && (
          <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-2">
            <div className="text-[17px] font-bold text-gray-900">현금영수증 발급</div>

            <HtSection>공급사업자 정보</HtSection>
            <HtTable>
              <HtRow label="상호"><span className="text-[14px] text-gray-900">새집느낌</span></HtRow>
              <HtRow label="구분"><span className="text-[12px] text-gray-500 break-keep">법인 · 일반은 본사에서 확인해요</span></HtRow>
            </HtTable>

            <HtSection note={lookupNote}>고객 정보</HtSection>
            <HtTable>
              <HtRow label="고객 이름" required>{nameInput}</HtRow>
              <HtRow label="고객 연락처" required>{phoneWithLookup}{lookupMsg}</HtRow>
              {choiceRow}
            </HtTable>

            <HtSection>거래정보 등록</HtSection>
            <HtTable>
              <HtRow label="거래일자"><span className="text-[14px] text-gray-900">{openedAt}</span></HtRow>
              <HtRow label="승인번호"><span className="text-[12px] text-gray-400 break-keep">발급되면 본사가 알려 드려요</span></HtRow>
              <HtRow label="자진발급 여부" required>
                <HtRadio name="tax-self-issue" value={selfIssue ? "y" : "n"} options={[["y", "여"], ["n", "부"]]} onChange={(v) => setSelfIssue(v === "y")} />
                {selfIssue && (
                  <div className="text-[11px] text-gray-500 leading-snug break-keep">
                    고객이 번호를 안 알려 줄 때만 &apos;여&apos; — 국세청 지정번호(010-000-1234)로 발급돼요.
                  </div>
                )}
              </HtRow>
              <HtRow label="용도구분" required>
                <select
                  value={selfIssue ? "income" : purpose}
                  disabled={selfIssue}
                  onChange={(e) => changePurpose(e.target.value === "expense" ? "expense" : "income")}
                  className={`${HT_INPUT} !w-auto self-start pr-6 disabled:bg-gray-100 disabled:text-gray-500`}
                >
                  <option value="income">소득공제</option>
                  <option value="expense">지출증빙</option>
                </select>
              </HtRow>
              <HtRow label="거래유형" required>
                <HtRadio name="tax-free" value={taxFree ? "free" : "tax"} options={[["tax", "과세"], ["free", "면세"]]} onChange={(v) => setTaxFree(v === "free")} />
              </HtRow>
              <HtRow label="발급수단번호" required>
                <input
                  type="tel"
                  inputMode="numeric"
                  autoComplete="off"
                  value={receiptValue}
                  disabled={selfIssue}
                  onChange={(e) => { setNumTouched(true); typeWithDashes(e, purpose === "expense" ? typeBizNumber : typePhone, setReceiptNumber); }}
                  placeholder={purpose === "income" ? "010-0000-0000" : "000-00-00000"}
                  className={`${HT_INPUT} disabled:bg-gray-100 disabled:text-gray-500`}
                />
                {!selfIssue && (
                  <div className="text-[11px] text-gray-400 leading-snug break-keep">
                    {purpose === "expense"
                      ? "지출증빙 = 사업자등록번호 10자리"
                      : !numTouched && receiptValue
                        ? "고객 연락처와 같은 번호로 채웠어요 — 다르면 고쳐 주세요"
                        : "소득공제 = 현금영수증 받을 휴대폰번호"}
                  </div>
                )}
              </HtRow>
              <HtRow label="총 거래금액" required>
                {amountInput}
              </HtRow>
              <HtRow label="공급가액"><span className="text-[15px] text-gray-900">{num(split.supply)}</span></HtRow>
              <HtRow label="부가세"><span className="text-[15px] text-gray-900">{num(split.vat)}</span></HtRow>
              <HtRow label={`메모(${byteLen(memo)}Byte)`}>
                <textarea
                  value={memo}
                  onChange={(e) => setMemo(e.target.value.slice(0, 300))}
                  rows={2}
                  placeholder="본사에 전할 말도 여기에 — 예) 잔금만 발행"
                  className={`${HT_INPUT} resize-none`}
                />
              </HtRow>
            </HtTable>

            {notices}
            <div className="flex items-center justify-between pt-1.5">
              <button type="button" onClick={goHome} className={HT_BTN_LINE}>발급메인</button>
              <button type="button" onClick={submit} disabled={sending} className={HT_BTN_MAIN}>{sending ? "요청하는 중…" : "발급요청"}</button>
            </div>
            <div className="text-[11px] text-gray-400 text-right leading-snug break-keep">발급요청을 누르면 본사로 신청이 들어가고, 본사가 홈택스에서 발급해요.</div>
          </div>
        )}

        {/* ── 세금계산서 — 홈택스 '전자세금계산서 발급' 화면 모양 ── */}
        {mode === "tax_invoice" && (
          <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-2">
            <div className="text-[17px] font-bold text-gray-900">전자세금계산서 발급</div>

            <HtSection note={lookupNote}>고객 정보</HtSection>
            <HtTable>
              <HtRow label="고객 이름" required>{nameInput}</HtRow>
              <HtRow label="고객 연락처" required>{phoneWithLookup}{lookupMsg}</HtRow>
              {choiceRow}
              {/* 2026-12-29 대표님: "이름 연락처 밑에 예약금 잔금 추가금 이렇게 3개 기록하고 바로 밑에 견적금액 총합 얼만지 계산되게끔" */}
              <HtRow label="예약금">{moneyRow(depositAmt, typeQuote(setDepositAmt, 0))}</HtRow>
              <HtRow label="잔금">{moneyRow(balanceAmt, typeQuote(setBalanceAmt, 1))}</HtRow>
              <HtRow label="추가금">{moneyRow(extraAmt, typeQuote(setExtraAmt, 2))}</HtRow>
              <HtRow label="부가세" required={quoteBase > 0}>
                {/* 좁은 폰에선 금액이 다음 줄(오른쪽)로 내려감 — 글자가 세로로 쪼개지지 않게 */}
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                  <HtRadio<TaxVatMode | ""> name="vat-mode" value={vatMode} options={[["included", "포함"], ["separate", "별도"]]} onChange={pickVatMode} />
                  <span className="ml-auto flex items-baseline gap-1.5 px-1 whitespace-nowrap">
                    <b data-vat-amount className="text-[15px] text-gray-900">{vatMode ? num(quoteVat) : "-"}</b>
                    <span className="text-[13px] text-gray-600">원</span>
                  </span>
                </div>
                <div data-vat-hint className={`text-[11px] text-right leading-snug break-keep ${!vatMode && quoteBase > 0 ? "text-red-500 font-semibold" : "text-gray-500"}`}>
                  {vatMode === "separate"
                    ? "별도 — 위 금액의 10%를 더해요"
                    : vatMode === "included"
                      ? "포함 — 위 금액 안에 부가세가 들어 있어요"
                      : quoteBase > 0
                        ? "포함 · 별도 중에 골라 주세요"
                        : "위 금액에 부가세가 들어 있으면 포함, 따로 받으면 별도"}
                </div>
              </HtRow>
              <HtRow label="견적금액 총합">
                <div className="flex items-baseline justify-end gap-1.5 px-1">
                  <b data-quote-total className="text-[17px] text-gray-900">{num(quoteTotal)}</b>
                  <span className="text-[13px] text-gray-600">원</span>
                </div>
                <div className="text-[11px] text-gray-400 text-right leading-snug break-keep">
                  {vatMode === "separate" ? "예약금 + 잔금 + 추가금 + 부가세 10%" : vatMode === "included" ? "예약금 + 잔금 + 추가금 (부가세 포함)" : "예약금 + 잔금 + 추가금"} · 아래 &apos;합계&apos;에 그대로 들어가요
                </div>
              </HtRow>
              {/* 2026-12-29 대표님 "2번 이미지 부분을 고객이름 연락처랑 붙여봐" → 작성일자·비고·합계금액을 같은 표에 이어 붙임.
                  폼 순서: 고객 정보·금액·작성일자·비고·합계금액 → 품목 → 청구/영수 → 공급자 → 공급받는자 */}
              <HtRow label="작성일자" required>
                <input
                  type="date"
                  value={writeDateValue}
                  onChange={(e) => { setDateTouched(true); setWriteDate(e.target.value); }}
                  className={HT_INPUT}
                />
                <div className="text-[11px] text-gray-500 leading-snug break-keep">
                  ⓘ 작성일자는 공급 연월일을 의미함 (청소한 날)
                </div>
              </HtRow>
              <HtRow label="비고">
                <textarea
                  value={memo}
                  onChange={(e) => setMemo(e.target.value.slice(0, 300))}
                  rows={3}
                  placeholder="본사에 전할 말도 여기에"
                  data-tax-note
                  className={`${HT_INPUT} resize-none leading-snug`}
                />
              </HtRow>
              <HtCols cols="1fr 1fr 1fr" head>{["합계금액", "공급가액", "세액"]}</HtCols>
              <HtCols cols="1fr 1fr 1fr">{[<b key="t">{num(parseAmount(amount))}</b>, num(split.supply), num(split.vat)]}</HtCols>
            </HtTable>

            <div className="text-[11px] text-gray-500 leading-snug break-keep">
              ※ 아래 &apos;품목&apos;의 &apos;월 · 일&apos;은 위 &apos;작성일자&apos;가 자동 반영됩니다. &apos;합계&apos;는 위 견적금액 총합이 자동으로 들어가고(직접 고칠 수 있어요), 공급가액과 세액은 자동으로 계산됩니다.
            </div>
            <HtTable>
              <HtCols cols="46px 46px 1fr" head>{["월", "일", "품목"]}</HtCols>
              <HtCols cols="46px 46px 1fr">
                {[
                  <span key="m" className="text-gray-600">{writeDateValue ? Number(writeDateValue.slice(5, 7)) : ""}</span>,
                  <span key="d" className="text-gray-600">{writeDateValue ? Number(writeDateValue.slice(8, 10)) : ""}</span>,
                  <input
                    key="i"
                    type="text"
                    value={itemName}
                    onChange={(e) => setItemName(e.target.value.slice(0, 60))}
                    placeholder="예) 입주청소"
                    className={HT_INPUT}
                  />,
                ]}
              </HtCols>
              <HtCols cols="1.2fr 1fr 0.9fr" head>{["합계", "공급가액", "세액"]}</HtCols>
              <HtCols cols="1.2fr 1fr 0.9fr">{[<div key="a" className="w-full">{amountInput}</div>, num(split.supply), num(split.vat)]}</HtCols>
            </HtTable>

            <div className="flex items-center justify-end gap-1.5 text-[14px] text-gray-900">
              <span>이 금액을 (</span>
              <HtRadio name="tax-charge" value={chargeType} options={[["charge", "청구"], ["receipt", "영수"]]} onChange={setChargeType} />
              <span>) 함</span>
            </div>
            <div className="text-[11px] text-gray-400 text-right leading-snug break-keep">이미 받은 돈이면 영수 · 아직 안 받은 돈이면 청구</div>


            <div className="pt-1.5">
              <HtTable tone="red" side="공급자">
                <HtRow narrow label="등록번호"><div className={HT_FIXED}>본사에서 넣어요</div></HtRow>
                <HtRow narrow label="상호"><div className={HT_FIXED}>새집느낌</div></HtRow>
              </HtTable>
            </div>

            {/* 2026-12-29 밤 대표님: "이부분까지는 다 없애고 그냥 사업자 등록증 첨부랑 이메일주소만 남겨놔"
                  → 등록번호·종사업장 번호·상호·성명·사업장·업태·종목 칸을 없앰. 본사가 등록증을 보고 발행하므로 등록증은 필수 */}
            <HtTable tone="blue" side="공급받는자">
              <HtRow narrow label="등록증" required>
                <input
                  ref={certInput}
                  type="file"
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) pickCert(f); }}
                />
                {cert ? (
                  <div className="flex items-center gap-1.5 rounded-[4px] border border-blue-200 bg-blue-50 px-2 py-1.5">
                    <span className="min-w-0 flex-1 truncate text-[13px] text-gray-800">{cert.name}</span>
                    <button type="button" onClick={() => certInput.current?.click()} disabled={certBusy} className="shrink-0 text-xs text-blue-600">{certBusy ? "올리는 중…" : "바꾸기"}</button>
                    <button type="button" onClick={removeCert} disabled={certBusy} className="shrink-0 text-xs text-red-500">지우기</button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => certInput.current?.click()}
                    disabled={certBusy}
                    className="w-full py-2 rounded-[4px] border border-dashed border-gray-400 bg-white text-[13px] font-semibold text-gray-700 active:bg-gray-50 disabled:text-gray-400"
                  >
                    {certBusy ? "올리는 중…" : "+ 사업자등록증 첨부"}
                  </button>
                )}
                <div className="text-[11px] text-gray-400 leading-snug break-keep">
                  {!cert && openSame?.bizCert
                    ? "앞서 첨부한 등록증이 있어요 — 새로 안 붙이면 그대로 써요."
                    : "사진 · PDF 한 개. 등록증에 적힌 대로 본사가 발행해요."}
                </div>
              </HtRow>
              <HtRow narrow label="이메일" required>
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    inputMode="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={emailId}
                    onChange={(e) => typeEmailId(e.target.value)}
                    placeholder="아이디"
                    className={`${HT_INPUT} !px-1.5 !text-[14px]`}
                  />
                  <span className="shrink-0 text-sm text-gray-600">@</span>
                  <input
                    type="text"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={emailHost}
                    onChange={(e) => setEmailHost(e.target.value.replace(/[\s@]/g, "").slice(0, 60))}
                    placeholder="naver.com"
                    className={`${HT_INPUT} !px-1.5 !text-[14px]`}
                  />
                </div>
                <select
                  value={EMAIL_HOSTS.includes(emailHost) ? emailHost : ""}
                  onChange={(e) => setEmailHost(e.target.value)}
                  className={`${HT_INPUT} !py-1.5 !text-[13px] text-gray-700`}
                >
                  <option value="">직접입력</option>
                  {EMAIL_HOSTS.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </HtRow>
            </HtTable>

            {notices}
            <div className="flex items-center justify-between pt-1.5">
              <button type="button" onClick={clearForm} className={HT_BTN_LINE}>초기화</button>
              <button type="button" onClick={submit} disabled={sending || certBusy} className={HT_BTN_MAIN}>{sending ? "요청하는 중…" : "발급하기"}</button>
            </div>
            <div className="text-[11px] text-gray-400 text-right leading-snug break-keep">발급하기를 누르면 본사로 신청이 들어가고, 본사가 홈택스에서 발급해요.</div>
          </div>
        )}

        {/* ── 페이백 — 홈택스 화면이 아니라 예전 모양 그대로 ── */}
        {mode === "payback" && (
          <>
            <div className="bg-white rounded-xl border border-blue-200 p-3 space-y-3">
              {/* 돋보기가 들어가 연락처 칸이 좁아지지 않게, 앱에서는 이름 · 연락처를 위아래로 (링크 화면은 예전처럼 나란히) */}
              <div className={user ? "space-y-2" : "grid grid-cols-2 gap-2"}>
                <div>
                  <label className={labelCls}>고객 이름</label>
                  {nameInput}
                </div>
                <div>
                  <label className={labelCls}>고객 연락처</label>
                  {phoneWithLookup}
                  {lookupMsg && <div className="mt-1">{lookupMsg}</div>}
                  {choiceRadio && <div className="mt-1">{choiceRadio}</div>}
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-3">
              <div>
                <label className={labelCls}>페이백 금액</label>
                <div className="relative">
                  {amountInput}
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">원</span>
                </div>
              </div>
              <div>
                <label className={labelCls}>페이백 받을 은행</label>
                <input type="text" value={bankName} onChange={(e) => setBankName(e.target.value.slice(0, 30))} placeholder="은행 이름" className={inputCls} />
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {BANKS.map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setBankName(b)}
                      className={`px-2 py-1 rounded-full text-[11px] border ${bankName === b ? "bg-blue-50 border-blue-400 text-blue-700 font-semibold" : "bg-white border-gray-300 text-gray-600"}`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className={labelCls}>계좌번호</label>
                <input
                  type="tel"
                  inputMode="numeric"
                  autoComplete="off"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value.replace(/[^\d\- ]/g, "").slice(0, 24))}
                  placeholder="숫자만 적어도 돼요"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>예금주 <span className="font-normal text-gray-400">(받는 분 이름)</span></label>
                <input type="text" value={accountHolder} onChange={(e) => setAccountHolder(e.target.value)} className={inputCls} />
                {customerName.trim() && accountHolder.trim() !== customerName.trim() && (
                  <button type="button" onClick={() => setAccountHolder(customerName.trim())} className="mt-1.5 px-2 py-1 rounded-full text-[11px] border bg-white border-gray-300 text-gray-600">
                    고객 이름과 같게 ({customerName.trim()})
                  </button>
                )}
              </div>
              <div>
                <label className={labelCls}>본사에 전할 말 <span className="font-normal text-gray-400">(없으면 비워 두세요)</span></label>
                <textarea
                  value={memo}
                  onChange={(e) => setMemo(e.target.value.slice(0, 300))}
                  rows={2}
                  placeholder="예) 어떤 페이백인지 · 언제까지 필요한지"
                  className={`${inputCls} resize-none`}
                />
              </div>

              {notices}
              <button
                type="button"
                onClick={submit}
                disabled={sending}
                className="w-full py-3 rounded-xl bg-blue-500 text-white text-[15px] font-bold active:bg-blue-600 disabled:bg-gray-300"
              >
                {sending ? "신청하는 중…" : taxMenuLabel("payback")}
              </button>
            </div>
          </>
        )}

        {/* ── 신청 내역 (첫 화면 아래) — 링크 화면엔 없음 ── */}
        {mode === "home" && user && (
          <>
            {/* 제목 옆 검색 칸 — 좁은 폰에서는 전체/확인 중/완료가 아랫줄로 내려감 */}
            <div className="pt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <div className="shrink-0 text-sm font-bold text-gray-900 pl-1">신청 내역</div>
              <div className="relative grow basis-36 min-w-0">
                <svg className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" />
                </svg>
                <input
                  data-tax-list-search
                  type="text"
                  inputMode="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  value={listQuery}
                  onChange={(e) => setListQuery(e.target.value.slice(0, 40))}
                  onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                  placeholder="이름 · 연락처 · 금액 검색"
                  aria-label="신청 내역 검색"
                  className="w-full h-9 pl-8 pr-8 rounded-full border border-gray-300 bg-white text-[14px] text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-blue-500"
                />
                {listQuery && (
                  <button type="button" onClick={() => setListQuery("")} aria-label="검색 지우기" className="absolute right-0.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-gray-400 active:text-gray-600">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                  </button>
                )}
              </div>
              <div className="ml-auto flex shrink-0 gap-1.5">
                {([["all", `전체 ${counts.all}`], ["requested", `확인 중 ${counts.requested}`], ["issued", `완료 ${counts.issued}`]] as [ListFilter, string][]).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setListFilter(k)}
                    className={`px-2.5 py-1 rounded-full text-xs border ${listFilter === k ? "bg-blue-500 border-blue-500 text-white font-semibold" : "bg-white border-gray-300 text-gray-600"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {listLoaded && shown.length === 0 && (
              <div data-tax-list-empty className="text-center text-sm text-gray-400 py-8 break-keep">
                {requests.length === 0 ? "아직 신청한 내역이 없어요" : listWord && searched.length === 0
                  ? <>&lsquo;{listWord}&rsquo;에 맞는 신청이 없어요{scope === "all" ? "" : <><br />내 신청 내역 안에서만 찾아요</>}</>
                  : "해당하는 신청이 없어요"}
              </div>
            )}
            {!listLoaded && listLoading && <div className="text-center text-sm text-gray-400 py-8">신청 내역을 불러오는 중…</div>}
            {shown.map((r) => (
              <div key={r.id} data-tax-card className={`bg-white rounded-xl border p-3 ${r.status === "requested" ? "border-amber-300" : "border-gray-200"} ${r.status === "cancelled" ? "opacity-60" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`px-2 py-0.5 rounded text-xs font-bold ${statusCls(r.status)}`}>{taxStatusLabel(r.status, r.type)}</span>
                  <span className="text-xs text-gray-400">{atLabel(r.requestedAt)} 신청</span>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span className="text-sm font-bold text-gray-900">{taxTypeLabel(r.type)}{r.type === "cash_receipt" ? ` · ${purposeLabel(r.purpose)}` : ""}</span>
                  <span className="text-[15px] font-bold text-gray-900">{won(r.amount)}</span>
                </div>
                <div className="mt-0.5 text-sm text-gray-700 break-words">
                  {r.type === "tax_invoice" && r.bizName ? `${r.bizName} · ` : ""}{taxNumberLabel(r)}{r.type === "tax_invoice" && !r.bizNumber && r.email ? ` · ${r.email}` : ""}
                  {r.type === "cash_receipt" && r.selfIssue ? " · 자진발급" : ""}{r.type === "cash_receipt" && r.taxFree ? " · 면세" : ""}
                </div>
                {r.type === "tax_invoice" && (r.writeDate || r.itemName || r.chargeType) && (
                  <div className="mt-0.5 text-xs text-gray-600 break-words">
                    {[r.writeDate ? `작성일자 ${dayLabel(r.writeDate)}` : "", r.itemName || "", chargeTypeLabel(r.chargeType)].filter(Boolean).join(" · ")}
                  </div>
                )}
                {r.type === "tax_invoice" && taxAmountsLabel(r) && (
                  <div className="mt-0.5 text-xs text-gray-600 break-words">{taxAmountsLabel(r)}</div>
                )}
                <div className="mt-0.5 text-xs text-gray-600 break-words">
                  고객 {r.customerName}{r.customerPhone ? ` · ${fmtPhoneNumber(r.customerPhone)}` : ""}
                </div>
                {r.type === "tax_invoice" && r.bizCert && (
                  <button type="button" onClick={() => openCert(r)} className="mt-1 inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-700 active:bg-blue-100">
                    사업자등록증 보기
                  </button>
                )}
                {r.scheduleId ? (
                  <div className="mt-0.5 text-xs text-gray-500 break-words">{r.scheduleHidden ? "청소 일정과 연결됨" : `${dayLabel(r.scheduleDate)} ${r.scheduleTitle}`}</div>
                ) : (
                  <div className="mt-0.5 text-xs text-amber-600">같은 이름·연락처의 일정을 못 찾았어요 — 본사에서 확인해요</div>
                )}
                {scope === "all" && (
                  <div className="mt-0.5 text-[11px] text-gray-400">신청 {r.requestedBy?.name || "-"}{r.teamName ? ` · ${r.teamName} 팀` : ""}</div>
                )}
                {r.memo && <div className="mt-1.5 text-xs text-gray-700 whitespace-pre-wrap break-words bg-gray-50 rounded-lg p-2">{r.memo}</div>}
                {r.status === "issued" && (
                  <div className="mt-1.5 text-xs text-emerald-700 bg-emerald-50 rounded-lg p-2">
                    {atLabel(r.issuedAt || "")} 본사 {taxDoneWord(r.type)}{r.issueNote ? ` — ${r.issueNote}` : ""}
                  </div>
                )}
                {/* 본사가 CRM 에서 붙인 발행본 — 보기(사진은 앱 안에서, PDF 는 새 창) · 카톡 등으로 보내기 · 문자로 보내기 */}
                {!!r.issuedFiles?.length && (
                  <div className="mt-1.5 space-y-1.5">
                    {r.issuedFiles.map((f, i) => (
                      <div key={f.path} className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openCert(r, f.path)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-emerald-300 bg-white text-xs font-bold text-emerald-700 active:bg-emerald-50"
                        >
                          {taxIssuedFileLabel(r.type)}{r.issuedFiles!.length > 1 ? ` ${i + 1}` : ""} 보기
                        </button>
                        <button type="button" disabled={!!fileBusy} onClick={() => sendIssuedKakao(r, f.path)} className={ISSUED_BTN}>
                          {fileBusy === `${f.path}|kakao` ? "…" : "카톡 보내기"}
                        </button>
                        <button type="button" disabled={!!fileBusy} onClick={() => sendIssuedSms(r, f.path)} className={ISSUED_BTN}>
                          {fileBusy === `${f.path}|sms` ? "…" : "문자 보내기"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {r.status === "requested" && (scope === "all" || r.requestedBy?.id === user?.id) && (
                  <div className="mt-2 text-right">
                    <button type="button" onClick={() => cancel(r)} className="px-3 py-1.5 rounded-lg border border-gray-300 text-xs text-gray-600 active:bg-gray-50">신청 취소</button>
                  </div>
                )}
              </div>
            ))}
          </>
        )}
      </div>

      {/* 사업자등록증 사진 크게 보기 (일정 첨부 보기와 같은 모양) */}
      {certView && (
        <div
          className="fixed inset-0 z-[80] bg-black/90 flex flex-col"
          style={{ paddingTop: "var(--safe-top)", paddingBottom: "var(--safe-bottom)" }}
          onClick={closeCertView}
        >
          <div className="flex items-center justify-between px-4 py-3 shrink-0" onClick={(e) => e.stopPropagation()}>
            <span className="text-white text-sm font-medium truncate pr-3">{certView.name}</span>
            <div className="flex items-center gap-2 shrink-0">
              {certView.url && <button type="button" onClick={() => certView.url && window.open(certView.url, "_blank")} className="text-[11px] px-2.5 py-1.5 rounded-lg bg-white/15 text-white font-bold active:bg-white/25">원본 보기</button>}
              <button type="button" onClick={closeCertView} className="w-9 h-9 rounded-full bg-white/15 text-white text-lg leading-none active:bg-white/25" aria-label="닫기">×</button>
            </div>
          </div>
          <div className="relative flex-1 min-h-0 flex items-center justify-center p-2">
            {certView.error ? (
              <p className="text-white/80 text-sm text-center px-6">{certView.error}</p>
            ) : (
              <>
                {!certLoaded && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 pointer-events-none" data-tax-view-loading>
                    <div className="w-8 h-8 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span className="text-white/70 text-xs">불러오는 중…</span>
                  </div>
                )}
                {certView.url && (
                  /* eslint-disable-next-line @next/next/no-img-element -- 잠깐 쓰는 서명 주소라 최적화 대상이 아님 */
                  <img
                    key={certView.url}
                    src={certView.url}
                    alt={certView.name}
                    decoding="async"
                    className="max-w-full max-h-full object-contain"
                    style={{ opacity: certLoaded ? 1 : 0 }}
                    onLoad={() => setCertLoaded(true)}
                    onError={retryCertView}
                    onClick={(e) => e.stopPropagation()}
                  />
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
