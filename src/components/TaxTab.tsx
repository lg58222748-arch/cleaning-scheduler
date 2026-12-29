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
//   규칙은 lib/taxRequestRules.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@/types";
import { showAlert, showConfirm } from "@/lib/dialog";
import { shrinkImage } from "@/lib/shrinkImage";
import {
  checkTaxRequestInput, findOpenRequest, fmtBizNumber, fmtPhoneNumber, parseAmount, purposeLabel,
  taxDoneWord, taxMenuLabel, taxNumberLabel, taxStatusLabel, taxTypeLabel, TAX_REQUEST_TYPES,
  fmtFileSize, TAX_FILE_MAX_BYTES, taxIssuedFileLabel, type TaxFile,
  type CashReceiptPurpose, type TaxRequest, type TaxRequestType,
} from "@/lib/taxRequestRules";

// 이름·연락처로 조회된 일정 (서버 lookup 결과)
type Candidate = {
  id: string; date: string; title: string; team: string; customerName: string; customerPhone: string;
  deposit: number; balance: number; total: number; requests: TaxRequest[];
};
type Mode = "home" | TaxRequestType; // home = 메뉴 세 개 + 신청 내역
type ListFilter = "all" | "requested" | "issued";

// 메뉴 설명 한 줄
const MENU_HINT: Record<TaxRequestType, string> = {
  cash_receipt: "고객이 현금영수증을 원할 때",
  tax_invoice: "사업자 고객이 세금계산서를 원할 때",
  payback: "페이백 받을 계좌를 적어 본사에 신청",
};
const BANKS = ["국민", "신한", "우리", "하나", "농협", "기업", "카카오뱅크", "토스뱅크", "새마을금고", "우체국"];
// 신청 버튼 글자 — 세금계산서는 본사가 발행하는 것이라 '발행 신청'
const submitLabel = (t: TaxRequestType) => (t === "tax_invoice" ? "세금계산서 발행 신청" : taxMenuLabel(t));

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

const statusCls = (s: TaxRequest["status"]) =>
  s === "issued" ? "bg-emerald-100 text-emerald-700" : s === "cancelled" ? "bg-gray-100 text-gray-500" : "bg-amber-100 text-amber-700";

const inputCls = "w-full border border-gray-300 rounded-lg px-3 py-2.5 text-[15px] bg-white focus:outline-none focus:border-blue-500";
const labelCls = "block text-xs font-semibold text-gray-600 mb-1";

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={`py-2.5 rounded-lg text-sm border ${value === v ? "bg-blue-500 border-blue-500 text-white font-semibold" : "bg-white border-gray-300 text-gray-700"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export default function TaxTab({ user, active }: { user: User; active: boolean }) {
  const [mode, setMode] = useState<Mode>("home");
  const [err, setErr] = useState<string | null>(null);

  // ── 서버 호출 ──
  const call = useCallback(
    async <T,>(body: Record<string, unknown>): Promise<{ ok: true; data: T } | { ok: false; error: string }> => {
      try {
        const r = await fetch("/api/tax-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: user.username, password: user.password, ...body }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return { ok: false, error: j.error ?? `처리하지 못했어요 (${r.status})` };
        return { ok: true, data: j as T };
      } catch {
        return { ok: false, error: "인터넷 연결을 확인해 주세요" };
      }
    },
    [user.username, user.password]
  );

  // ── 신청 내역 ──
  const [requests, setRequests] = useState<TaxRequest[]>([]);
  const [scope, setScope] = useState<"all" | "mine">("mine");
  const [listLoading, setListLoading] = useState(false);
  const [listLoaded, setListLoaded] = useState(false);
  const [listFilter, setListFilter] = useState<ListFilter>("all");
  const loadList = useCallback(async () => {
    setListLoading(true);
    const r = await call<{ scope: string; requests: TaxRequest[] }>({ action: "list" });
    setListLoading(false);
    if (!r.ok) { setErr(r.error); return; }
    setErr(null);
    setRequests(r.data.requests ?? []);
    setScope(r.data.scope === "all" ? "all" : "mine");
    setListLoaded(true);
  }, [call]);

  // 탭을 처음 열 때 신청 내역을 불러옴
  const listStarted = useRef(false);
  useEffect(() => {
    if (!active || listStarted.current) return;
    const t = setTimeout(() => { listStarted.current = true; loadList(); }, 0);
    return () => clearTimeout(t);
  }, [active, loadList]);

  // ── 신청 폼 — 고객 이름·연락처 + 내용 (일정은 서버가 이름·연락처로 찾음) ──
  const type: TaxRequestType = mode === "home" ? "cash_receipt" : mode;
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [purpose, setPurpose] = useState<CashReceiptPurpose>("income");
  const [samePhone, setSamePhone] = useState(true); // 소득공제 현금영수증을 고객 연락처 번호로 발행
  const [receiptNumber, setReceiptNumber] = useState("");
  const [bizNumber, setBizNumber] = useState("");
  const [bizName, setBizName] = useState("");
  const [ceoName, setCeoName] = useState("");
  const [email, setEmail] = useState("");
  const [bizAddress, setBizAddress] = useState("");
  const [bizType, setBizType] = useState("");
  const [bizItem, setBizItem] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [memo, setMemo] = useState("");
  const [formErr, setFormErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // 이름·연락처 칸으로 일정 조회 — 0.4초 기다렸다가(칠 때마다 부르지 않게), 이름 2글자·번호 4자리부터
  const [picked, setPicked] = useState<Candidate | null>(null); // 조회 결과에서 고른 일정
  const [sugs, setSugs] = useState<Candidate[]>([]);
  const [sugState, setSugState] = useState<"idle" | "loading" | "done">("idle");
  const sugSeq = useRef(0);
  const lookupName = customerName.trim();
  const lookupDigits = customerPhone.replace(/\D/g, "");
  const lookupReady = mode !== "home" && !picked && (lookupName.replace(/\s/g, "").length >= 2 || lookupDigits.length >= 4);
  useEffect(() => {
    if (!lookupReady) {
      const t = setTimeout(() => { sugSeq.current++; setSugs([]); setSugState("idle"); }, 0);
      return () => clearTimeout(t);
    }
    const t = setTimeout(async () => {
      const my = ++sugSeq.current;
      setSugState("loading");
      const r = await call<{ schedules: Candidate[] }>({ action: "lookup", name: lookupName, phone: lookupDigits });
      if (my !== sugSeq.current) return; // 더 늦게 친 글자가 있으면 이 결과는 버림
      setSugs(r.ok ? r.data.schedules ?? [] : []);
      setSugState("done");
    }, 400);
    return () => clearTimeout(t);
  }, [lookupReady, lookupName, lookupDigits, call]);

  const pick = (c: Candidate) => {
    setPicked(c);
    if (c.customerName) setCustomerName(c.customerName);
    if (c.customerPhone) setCustomerPhone(fmtPhoneNumber(c.customerPhone));
    setFormErr(null);
  };
  // 고른 일정의 금액 — 누르면 금액 칸에 들어감 (페이백은 건마다 달라 안 보여 줌)
  const amountChips = useMemo(() => {
    if (!picked) return [] as [string, number][];
    const out: [string, number][] = [];
    if (picked.total > 0) out.push(["현장 결제", picked.total]);
    if (picked.balance > 0 && picked.balance !== picked.total) out.push(["잔금", picked.balance]);
    if (picked.deposit > 0) out.push(["예약금", picked.deposit]);
    if (picked.deposit > 0 && picked.balance > 0) out.push(["예약금+잔금", picked.deposit + picked.balance]);
    return out;
  }, [picked]);

  // 세금계산서 — 사업자등록증 첨부 (선택). 고르면 바로 올리고, 신청할 때 신청에 붙임
  const [cert, setCert] = useState<TaxFile | null>(null);
  const [certBusy, setCertBusy] = useState(false);
  const certInput = useRef<HTMLInputElement>(null);
  const [certView, setCertView] = useState<{ url: string; name: string } | null>(null); // 신청 내역에서 사진 크게 보기
  // 신청에 안 붙은 채 버려지는 파일은 지움 (서버가 본인 파일·안 붙은 파일인지 다시 확인)
  const dropCert = (c: TaxFile | null) => { if (c) void call({ action: "file-remove", path: c.path }); };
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
    const res = await call<{ url: string; name: string; type: string }>({ action: "file-url", id: r.id, path });
    if (!res.ok) { await showAlert(res.error); return; }
    // 사진은 앱 안에서 크게, PDF 등은 새 창 (일정 첨부와 같은 방식)
    if (/^image\/(jpeg|png|webp|gif)$/i.test(res.data.type)) setCertView({ url: res.data.url, name: res.data.name });
    else if (!window.open(res.data.url, "_blank")) window.location.href = res.data.url;
  };

  const resetForm = () => {
    dropCert(cert); setCert(null);
    setPicked(null); setSugs([]); setSugState("idle");
    setCustomerName(""); setCustomerPhone(""); setAmount("");
    setPurpose("income"); setSamePhone(true); setReceiptNumber("");
    setBizNumber(""); setBizName(""); setCeoName(""); setEmail(""); setBizAddress(""); setBizType(""); setBizItem("");
    setBankName(""); setAccountNumber(""); setAccountHolder("");
    setMemo(""); setFormErr(null);
  };
  const openMenu = (t: TaxRequestType) => { resetForm(); setMode(t); };
  const goHome = () => { setFormErr(null); setMode("home"); };

  const changePurpose = (p: CashReceiptPurpose) => {
    if (p === purpose) return;
    setPurpose(p);
    setReceiptNumber(""); // 소득공제 = 휴대폰 번호, 지출증빙 = 사업자번호 — 서로 다른 번호라 바꾸면 칸을 비움
  };

  // 같은 일정(안 골랐으면 같은 연락처)·같은 종류로 본사 확인 중인 신청 — 다시 넣으면 그 신청이 바뀜 (서버 규칙과 같은 안내)
  const openSame = picked
    ? findOpenRequest(picked.requests, picked.id, type)
    : lookupDigits.length >= 9
      ? requests.find((r) => r.status === "requested" && r.type === type && r.customerPhone === lookupDigits)
      : undefined;

  const submit = async () => {
    if (sending) return;
    if (certBusy) { setFormErr("사업자등록증을 올리는 중이에요 — 잠시만 기다려 주세요"); return; }
    const raw = {
      scheduleId: picked?.id ?? "", // 조회해서 고른 일정 (없으면 서버가 이름·연락처로 찾음)
      type, customerName, customerPhone, amount, purpose,
      receiptNumber: purpose === "income" && samePhone ? customerPhone : receiptNumber,
      bizNumber, bizName, ceoName, email, bizAddress, bizType, bizItem,
      bizCert: type === "tax_invoice" ? cert ?? undefined : undefined,
      bankName, accountNumber, accountHolder, memo,
    };
    const checked = checkTaxRequestInput(raw);
    if (!checked.ok) { setFormErr(checked.error); return; }
    setFormErr(null);
    const v = checked.value;
    const summary =
      `${taxTypeLabel(v.type)} ${won(v.amount)}\n` +
      `고객 ${v.customerName} · ${fmtPhoneNumber(v.customerPhone || "")}\n` +
      (v.type === "cash_receipt"
        ? `${purposeLabel(v.purpose)} · ${taxNumberLabel(v)}\n`
        : v.type === "payback"
          ? `${taxNumberLabel(v)}\n`
          : `${v.bizName ? `${v.bizName} · ` : ""}${fmtBizNumber(v.bizNumber || "")}\n${v.bizCert ? "사업자등록증 첨부\n" : ""}`) +
      (openSame ? "\n앞서 넣은 같은 신청이 이 내용으로 바뀌어요.\n" : "") +
      "\n본사에 신청할까요?";
    if (!(await showConfirm(summary))) return;
    setSending(true);
    const r = await call<{ request: TaxRequest; replaced: boolean; matched: boolean }>({ action: "create", ...v });
    setSending(false);
    if (!r.ok) { setFormErr(r.error); return; }
    setCert(null); // 신청에 붙었으니 폼에서만 비움 (파일은 그대로)
    const done = v.type === "payback" ? "본사에서 보내면 신청 내역이\n지급 완료로 바뀌어요." : "본사에서 발행하면 신청 내역이\n발행 완료로 바뀌어요.";
    await showAlert(
      r.data.matched
        ? `신청했어요.\n${r.data.request.scheduleDate ? `${dayLabel(r.data.request.scheduleDate)} ` : ""}청소 일정과 연결됐어요.\n\n${done}`
        : `신청했어요.\n\n같은 이름·연락처의 청소 일정은\n찾지 못했어요.\n본사에서 확인하고 처리해요.\n\n이름·연락처를 잘못 적었으면\n취소하고 다시 신청해 주세요.`
    );
    setMode("home");
    setListFilter("all");
    loadList();
  };

  const cancel = async (r: TaxRequest) => {
    if (!(await showConfirm(`${taxTypeLabel(r.type)} ${won(r.amount)} 신청을 취소할까요?`))) return;
    const res = await call<{ request: TaxRequest }>({ action: "cancel", id: r.id });
    if (!res.ok) { await showAlert(res.error); loadList(); return; }
    loadList();
  };

  const counts = useMemo(() => {
    let requested = 0, issued = 0;
    for (const r of requests) { if (r.status === "requested") requested++; else if (r.status === "issued") issued++; }
    return { requested, issued, all: requests.length };
  }, [requests]);
  const shown = useMemo(() => (listFilter === "all" ? requests : requests.filter((r) => r.status === listFilter)), [requests, listFilter]);
  // 메뉴 옆 '확인 중 N' — 종류별 처리 전 신청 수
  const pendingByType = useMemo(() => {
    const m: Record<TaxRequestType, number> = { cash_receipt: 0, tax_invoice: 0, payback: 0 };
    for (const r of requests) if (r.status === "requested" && r.type in m) m[r.type]++;
    return m;
  }, [requests]);


  return (
    <div className="h-full overflow-y-auto bg-gray-50">
      <div className="p-3 space-y-2 pb-24 max-w-lg mx-auto">
        {/* ── 첫 화면: 메뉴 세 개 ── */}
        {mode === "home" && (
          <>
            <div className="bg-white rounded-xl border border-gray-200 p-3">
              <div className="flex items-center justify-between">
                <div className="text-base font-bold text-gray-900">세무 신청</div>
                <button type="button" onClick={loadList} disabled={listLoading} className="text-xs text-blue-500 disabled:text-gray-300">
                  {listLoading ? "불러오는 중…" : "새로고침"}
                </button>
              </div>
              <div className="mt-0.5 text-xs text-gray-500 leading-relaxed break-keep">
                아래에서 골라 고객 이름·연락처와 내용을 적어 신청해요. 본사에서 처리하면 신청 내역이 <b className="text-emerald-600">완료</b>로 바뀌어요.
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
                  <div className="mt-0.5 text-xs text-gray-500">{MENU_HINT[t]}</div>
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

        {/* ── 신청 폼 ── */}
        {mode !== "home" && (
          <>
            <div className="bg-white rounded-xl border border-blue-200 p-3 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelCls}>고객 이름</label>
                  <input type="text" value={customerName} onChange={(e) => { setCustomerName(e.target.value.slice(0, 60)); setPicked(null); }} placeholder="예약한 분 이름" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>고객 연락처</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    autoComplete="off"
                    value={customerPhone}
                    onChange={(e) => { setCustomerPhone(e.target.value.replace(/[^\d\- ]/g, "").slice(0, 16)); setPicked(null); }}
                    placeholder="010-0000-0000"
                    className={inputCls}
                  />
                </div>
              </div>
              {picked ? (
                <div className="rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-blue-700">이 일정에 연결돼요</span>
                    <button type="button" onClick={() => setPicked(null)} className="shrink-0 text-blue-500">다시 찾기</button>
                  </div>
                  <div className="mt-0.5 text-gray-800">{dayLabel(picked.date)} <span className="text-gray-500">· {picked.team || "미배정"}</span></div>
                  <div className="text-gray-600 break-words">{picked.title || "(제목 없음)"}</div>
                  {picked.requests.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {picked.requests.map((r) => (
                        <span key={r.id} className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${statusCls(r.status)}`}>
                          {taxTypeLabel(r.type)} {taxStatusLabel(r.status, r.type)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : sugState === "idle" ? (
                <div className="text-[11px] text-gray-400 leading-relaxed break-keep">
                  이름이나 연락처를 적으면 {scope === "all" ? "일정이" : "내 일정이"} 조회돼요. 누르면 채워지고 본사 세무조회에 연결돼요.
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="text-[11px] text-gray-500">
                    {sugState === "loading" && sugs.length === 0
                      ? "일정을 조회하는 중…"
                      : sugs.length > 0
                        ? `조회된 ${scope === "all" ? "일정" : "내 일정"} ${sugs.length}건 — 누르면 채워져요`
                        : `조회되는 ${scope === "all" ? "일정이" : "내 일정이"} 없어요. 그대로 적어서 신청해도 돼요.`}
                  </div>
                  {sugs.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => pick(c)}
                      className="w-full text-left rounded-lg border border-gray-200 bg-white px-2.5 py-2 active:bg-gray-50"
                    >
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate">
                          <span className="font-bold text-gray-900">{c.customerName || "(이름 없음)"}</span>
                          {c.customerPhone && <span className="ml-1.5 text-xs text-gray-600">{fmtPhoneNumber(c.customerPhone)}</span>}
                        </span>
                        <span className="shrink-0 text-xs font-semibold text-gray-700">{dayLabel(c.date)}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-gray-500 truncate">{c.title || "(제목 없음)"}</div>
                      {c.requests.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {c.requests.map((r) => (
                            <span key={r.id} className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${statusCls(r.status)}`}>
                              {taxTypeLabel(r.type)} {taxStatusLabel(r.status, r.type)}
                            </span>
                          ))}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-3">
              <div>
                <label className={labelCls}>{type === "payback" ? "페이백 금액" : "발행 금액"}</label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={amount}
                    onChange={(e) => setAmount(withCommas(e.target.value))}
                    placeholder="0"
                    className={`${inputCls} pr-9 text-right font-semibold`}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">원</span>
                </div>
                {type !== "payback" && amountChips.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {amountChips.map(([label, n]) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => setAmount(n.toLocaleString("ko-KR"))}
                        className={`px-2 py-1 rounded-full text-[11px] border ${parseAmount(amount) === n ? "bg-blue-50 border-blue-400 text-blue-700 font-semibold" : "bg-white border-gray-300 text-gray-600"}`}
                      >
                        {label} {n.toLocaleString("ko-KR")}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {type === "cash_receipt" && (
                <>
                  <div>
                    <label className={labelCls}>용도</label>
                    <Segmented value={purpose} onChange={changePurpose} options={[["income", "소득공제 (개인)"], ["expense", "지출증빙 (사업자)"]]} />
                  </div>
                  {purpose === "income" && (
                    <label className="flex items-center gap-2 text-sm text-gray-700 select-none">
                      <input type="checkbox" checked={samePhone} onChange={(e) => setSamePhone(e.target.checked)} className="w-4 h-4 accent-blue-500" />
                      위에 적은 고객 연락처 번호로 발행
                    </label>
                  )}
                  {!(purpose === "income" && samePhone) && (
                    <div>
                      <label className={labelCls}>{purpose === "income" ? "현금영수증 받을 휴대폰 번호" : "사업자등록번호"}</label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        value={receiptNumber}
                        onChange={(e) => setReceiptNumber(e.target.value.replace(/[^\d\- ]/g, "").slice(0, 16))}
                        placeholder={purpose === "income" ? "010-0000-0000" : "000-00-00000"}
                        className={inputCls}
                      />
                    </div>
                  )}
                </>
              )}

              {type === "tax_invoice" && (
                <>
                  <div>
                    <label className={labelCls}>사업자등록증 <span className="font-normal text-gray-400">(있으면 첨부)</span></label>
                    <input
                      ref={certInput}
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => { const f = e.target.files?.[0]; if (f) pickCert(f); }}
                    />
                    {cert ? (
                      <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
                        <span className="min-w-0 flex-1 truncate text-sm text-gray-800">{cert.name}</span>
                        <span className="shrink-0 text-xs text-gray-500">{fmtFileSize(cert.size)}</span>
                        <button type="button" onClick={() => certInput.current?.click()} disabled={certBusy} className="shrink-0 text-xs text-blue-600 px-1">{certBusy ? "올리는 중…" : "바꾸기"}</button>
                        <button type="button" onClick={removeCert} disabled={certBusy} className="shrink-0 text-xs text-red-500 px-1">지우기</button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => certInput.current?.click()}
                        disabled={certBusy}
                        className="w-full py-2.5 rounded-lg border border-dashed border-gray-400 bg-white text-sm font-semibold text-gray-700 active:bg-gray-50 disabled:text-gray-400"
                      >
                        {certBusy ? "올리는 중…" : "+ 사업자등록증 사진 · 파일 첨부"}
                      </button>
                    )}
                    <div className="mt-1 text-[11px] text-gray-400 leading-relaxed break-keep">
                      {!cert && openSame?.bizCert
                        ? "앞서 신청할 때 첨부한 사업자등록증이 있어요 — 새로 첨부하지 않으면 그대로 써요."
                        : "사진을 찍거나 받아 둔 사진 · PDF 를 올려요 (한 개). 첨부하면 상호 · 대표자는 안 적어도 돼요."}
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>사업자등록번호</label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      value={bizNumber}
                      onChange={(e) => setBizNumber(e.target.value.replace(/[^\d\- ]/g, "").slice(0, 14))}
                      placeholder="000-00-00000"
                      className={inputCls}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={labelCls}>상호 (회사 이름){cert && <span className="font-normal text-gray-400"> (안 적어도 됨)</span>}</label>
                      <input type="text" value={bizName} onChange={(e) => setBizName(e.target.value)} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>대표자{cert && <span className="font-normal text-gray-400"> (안 적어도 됨)</span>}</label>
                      <input type="text" value={ceoName} onChange={(e) => setCeoName(e.target.value)} className={inputCls} />
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>세금계산서 받을 이메일</label>
                    <input type="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.co.kr" className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>사업장 주소 <span className="font-normal text-gray-400">(알면)</span></label>
                    <input type="text" value={bizAddress} onChange={(e) => setBizAddress(e.target.value)} className={inputCls} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={labelCls}>업태 <span className="font-normal text-gray-400">(알면)</span></label>
                      <input type="text" value={bizType} onChange={(e) => setBizType(e.target.value)} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>종목 <span className="font-normal text-gray-400">(알면)</span></label>
                      <input type="text" value={bizItem} onChange={(e) => setBizItem(e.target.value)} className={inputCls} />
                    </div>
                  </div>
                </>
              )}

              {type === "payback" && (
                <>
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
                </>
              )}

              <div>
                <label className={labelCls}>본사에 전할 말 <span className="font-normal text-gray-400">(없으면 비워 두세요)</span></label>
                <textarea
                  value={memo}
                  onChange={(e) => setMemo(e.target.value.slice(0, 300))}
                  rows={2}
                  placeholder={type === "payback" ? "예) 어떤 페이백인지 · 언제까지 필요한지" : "예) 잔금만 발행 · 12/30까지 필요"}
                  className={`${inputCls} resize-none`}
                />
              </div>

              {openSame && (
                <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
                  {picked ? "이 일정에" : "이 연락처로"} 본사 확인 중인 {taxTypeLabel(type)} 신청({won(openSame.amount)})이 있어요. 다시 신청하면 그 신청이 새 내용으로 바뀌어요.
                </div>
              )}
              {formErr && <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-2">{formErr}</div>}

              <button
                type="button"
                onClick={submit}
                disabled={sending || certBusy}
                className="w-full py-3 rounded-xl bg-blue-500 text-white text-[15px] font-bold active:bg-blue-600 disabled:bg-gray-300"
              >
                {sending ? "신청하는 중…" : submitLabel(type)}
              </button>
            </div>
          </>
        )}

        {/* ── 신청 내역 (첫 화면 아래) ── */}
        {mode === "home" && (
          <>
            <div className="pt-2 flex items-center justify-between gap-2">
              <div className="text-sm font-bold text-gray-900 pl-1">신청 내역</div>
              <div className="flex gap-1.5">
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
              <div className="text-center text-sm text-gray-400 py-8">{requests.length === 0 ? "아직 신청한 내역이 없어요" : "해당하는 신청이 없어요"}</div>
            )}
            {!listLoaded && listLoading && <div className="text-center text-sm text-gray-400 py-8">신청 내역을 불러오는 중…</div>}
            {shown.map((r) => (
              <div key={r.id} className={`bg-white rounded-xl border p-3 ${r.status === "requested" ? "border-amber-300" : "border-gray-200"} ${r.status === "cancelled" ? "opacity-60" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`px-2 py-0.5 rounded text-xs font-bold ${statusCls(r.status)}`}>{taxStatusLabel(r.status, r.type)}</span>
                  <span className="text-xs text-gray-400">{atLabel(r.requestedAt)} 신청</span>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span className="text-sm font-bold text-gray-900">{taxTypeLabel(r.type)}{r.type === "cash_receipt" ? ` · ${purposeLabel(r.purpose)}` : ""}</span>
                  <span className="text-[15px] font-bold text-gray-900">{won(r.amount)}</span>
                </div>
                <div className="mt-0.5 text-sm text-gray-700 break-words">
                  {r.type === "tax_invoice" && r.bizName ? `${r.bizName} · ` : ""}{taxNumberLabel(r)}
                </div>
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
                {/* 본사가 CRM 에서 붙인 발행본 — 누르면 사진은 앱 안에서, PDF 는 새 창 */}
                {!!r.issuedFiles?.length && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {r.issuedFiles.map((f, i) => (
                      <button
                        key={f.path}
                        type="button"
                        onClick={() => openCert(r, f.path)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white text-xs font-bold text-emerald-700 active:bg-emerald-50"
                      >
                        {taxIssuedFileLabel(r.type)}{r.issuedFiles!.length > 1 ? ` ${i + 1}` : ""} 보기
                      </button>
                    ))}
                  </div>
                )}
                {r.status === "requested" && (scope === "all" || r.requestedBy?.id === user.id) && (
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
          onClick={() => setCertView(null)}
        >
          <div className="flex items-center justify-between px-4 py-3 shrink-0" onClick={(e) => e.stopPropagation()}>
            <span className="text-white text-sm font-medium truncate pr-3">{certView.name}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button type="button" onClick={() => window.open(certView.url, "_blank")} className="text-[11px] px-2.5 py-1.5 rounded-lg bg-white/15 text-white font-bold active:bg-white/25">원본 보기</button>
              <button type="button" onClick={() => setCertView(null)} className="w-9 h-9 rounded-full bg-white/15 text-white text-lg leading-none active:bg-white/25" aria-label="닫기">×</button>
            </div>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center p-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- 잠깐 쓰는 서명 주소라 최적화 대상이 아님 */}
            <img src={certView.url} alt={certView.name} className="max-w-full max-h-full object-contain" onClick={(e) => e.stopPropagation()} />
          </div>
        </div>
      )}
    </div>
  );
}
