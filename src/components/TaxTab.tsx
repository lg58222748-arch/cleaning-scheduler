"use client";

// 세무 탭 — 현금영수증 신청 · 세금계산서 발행 · 페이백 신청 (메뉴 세 개). 2026-12-29 대표님 요청.
//   첫 화면 = 메뉴 세 개 + 신청 내역. 메뉴를 누르면 일정 고르기 → 그 종류의 신청 폼.
//   팀장·실장이 신청 → 본사가 처리하고 CRM 재무회계 시트에서 '발행 완료'(페이백은 '지급 완료') → 여기 '신청 내역'이 바뀜.
//   팀장은 본인 일정·본인 신청만 (서버 /api/tax-requests 가 로그인 확인 뒤 거름). 규칙은 lib/taxRequestRules.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@/types";
import { showAlert, showConfirm } from "@/lib/dialog";
import {
  checkTaxRequestInput, findOpenRequest, fmtBizNumber, fmtPhoneNumber, parseAmount, purposeLabel,
  taxDoneWord, taxMenuLabel, taxNumberLabel, taxStatusLabel, taxTypeLabel, TAX_REQUEST_TYPES,
  type CashReceiptPurpose, type TaxRequest, type TaxRequestType,
} from "@/lib/taxRequestRules";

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

  // ── 신청할 일정 고르기 ──
  const [cands, setCands] = useState<Candidate[]>([]);
  const [candLoading, setCandLoading] = useState(false);
  const [candLoaded, setCandLoaded] = useState(false);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const seq = useRef(0);
  const loadCands = useCallback(async (query: string) => {
    const my = ++seq.current;
    setCandLoading(true);
    const r = await call<{ schedules: Candidate[] }>({ action: "candidates", q: query });
    if (my !== seq.current) return; // 더 늦게 친 검색이 있으면 이 결과는 버림
    setCandLoading(false);
    if (!r.ok) { setErr(r.error); return; }
    setErr(null);
    setCands(r.data.schedules ?? []);
    setCandLoaded(true);
  }, [call]);

  // 검색어는 0.4초 기다렸다가 (칠 때마다 부르지 않게). 2글자(숫자는 4자리)부터 검색, 그보다 짧으면 최근 일정
  useEffect(() => {
    const s = search.trim();
    const ready = /^[\d\-.\s]+$/.test(s) ? s.replace(/\D/g, "").length >= 4 : s.length >= 2;
    const t = setTimeout(() => setQ(ready ? s : ""), 400);
    return () => clearTimeout(t);
  }, [search]);

  // 탭을 처음 열 때 불러오고, 검색어가 바뀌면 다시
  const lastQ = useRef<string | null>(null);
  const listStarted = useRef(false);
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => {
      if (lastQ.current !== q) { lastQ.current = q; loadCands(q); }
      if (!listStarted.current) { listStarted.current = true; loadList(); }
    }, 0);
    return () => clearTimeout(t);
  }, [active, q, loadCands, loadList]);

  // ── 신청 폼 ──
  const [picked, setPicked] = useState<Candidate | null>(null);
  const type: TaxRequestType = mode === "home" ? "cash_receipt" : mode;
  const [amount, setAmount] = useState("");
  const [purpose, setPurpose] = useState<CashReceiptPurpose>("income");
  const [receiptNumber, setReceiptNumber] = useState("");
  const [customerName, setCustomerName] = useState("");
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

  const openMenu = (t: TaxRequestType) => { setPicked(null); setFormErr(null); setMode(t); };
  const goHome = () => { setPicked(null); setFormErr(null); setMode("home"); };

  const pick = (c: Candidate) => {
    setPicked(c);
    // 페이백 금액은 건마다 달라 비워 둠 (현금영수증·세금계산서는 현장 결제 금액으로 미리 채움)
    setAmount(type !== "payback" && (c.total || c.balance) ? (c.total || c.balance).toLocaleString("ko-KR") : "");
    setPurpose("income");
    setReceiptNumber(c.customerPhone ? fmtPhoneNumber(c.customerPhone) : "");
    setCustomerName(c.customerName || "");
    setBizNumber(""); setBizName(""); setCeoName(""); setEmail(""); setBizAddress(""); setBizType(""); setBizItem("");
    setBankName(""); setAccountNumber(""); setAccountHolder("");
    setMemo("");
    setFormErr(null);
  };

  const changePurpose = (p: CashReceiptPurpose) => {
    if (p === purpose) return;
    setPurpose(p);
    // 소득공제 = 휴대폰 번호, 지출증빙 = 사업자번호 — 서로 다른 번호라 바꾸면 칸을 비움 (소득공제로 돌아오면 고객 번호 다시 채움)
    setReceiptNumber(p === "income" && picked?.customerPhone ? fmtPhoneNumber(picked.customerPhone) : "");
  };

  const amountChips = useMemo(() => {
    if (!picked) return [] as [string, number][];
    const out: [string, number][] = [];
    if (picked.total > 0) out.push(["현장 결제", picked.total]);
    if (picked.balance > 0 && picked.balance !== picked.total) out.push(["잔금", picked.balance]);
    if (picked.deposit > 0) out.push(["예약금", picked.deposit]);
    if (picked.deposit > 0 && picked.balance > 0) out.push(["예약금+잔금", picked.deposit + picked.balance]);
    return out;
  }, [picked]);

  const openSame = picked ? findOpenRequest(picked.requests, picked.id, type) : undefined;

  const submit = async () => {
    if (!picked || sending) return;
    const raw = {
      scheduleId: picked.id, type, amount, customerName, purpose, receiptNumber,
      bizNumber, bizName, ceoName, email, bizAddress, bizType, bizItem,
      bankName, accountNumber, accountHolder, memo,
    };
    const checked = checkTaxRequestInput(raw);
    if (!checked.ok) { setFormErr(checked.error); return; }
    setFormErr(null);
    const v = checked.value;
    const summary =
      `${taxTypeLabel(v.type)} ${won(v.amount)}\n` +
      (v.type === "cash_receipt"
        ? `${purposeLabel(v.purpose)} · ${taxNumberLabel(v)}\n`
        : v.type === "payback"
          ? `${taxNumberLabel(v)}\n`
          : `${v.bizName} · ${fmtBizNumber(v.bizNumber || "")}\n`) +
      (openSame ? "\n앞서 넣은 같은 신청이 이 내용으로 바뀌어요.\n" : "") +
      "\n본사에 신청할까요?";
    if (!(await showConfirm(summary))) return;
    setSending(true);
    const r = await call<{ request: TaxRequest; replaced: boolean }>({ action: "create", ...v });
    setSending(false);
    if (!r.ok) { setFormErr(r.error); return; }
    await showAlert(
      v.type === "payback"
        ? "신청했어요.\n본사에서 보내면 '신청 내역'에 지급 완료로 바뀌어요."
        : "신청했어요.\n본사에서 발행하면 '신청 내역'에 발행 완료로 바뀌어요."
    );
    setPicked(null);
    setMode("home");
    setListFilter("all");
    loadList();
    loadCands(q);
  };

  const cancel = async (r: TaxRequest) => {
    if (!(await showConfirm(`${taxTypeLabel(r.type)} ${won(r.amount)} 신청을 취소할까요?`))) return;
    const res = await call<{ request: TaxRequest }>({ action: "cancel", id: r.id });
    if (!res.ok) { await showAlert(res.error); loadList(); return; }
    loadList();
    loadCands(q);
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

  const refresh = () => { loadList(); loadCands(q); };

  return (
    <div className="h-full overflow-y-auto bg-gray-50">
      <div className="p-3 space-y-2 pb-24 max-w-lg mx-auto">
        {/* ── 첫 화면: 메뉴 세 개 ── */}
        {mode === "home" && (
          <>
            <div className="bg-white rounded-xl border border-gray-200 p-3">
              <div className="flex items-center justify-between">
                <div className="text-base font-bold text-gray-900">세무 신청</div>
                <button type="button" onClick={refresh} disabled={listLoading || candLoading} className="text-xs text-blue-500 disabled:text-gray-300">
                  {listLoading || candLoading ? "불러오는 중…" : "새로고침"}
                </button>
              </div>
              <div className="mt-0.5 text-xs text-gray-500 leading-relaxed break-keep">
                아래에서 골라 본사에 신청해요. 본사에서 처리하면 신청 내역이 <b className="text-emerald-600">완료</b>로 바뀌어요.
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

        {/* ── 일정 고르기 ── */}
        {mode !== "home" && !picked && (
          <>
            <div className="bg-white rounded-xl border border-gray-200 p-3">
              <label className={labelCls}>어느 일정인가요?</label>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="고객 이름 · 연락처 · 주소로 찾기"
                className={inputCls}
              />
              <div className="mt-1.5 text-[11px] text-gray-400">
                {q ? `'${q}' 로 찾은 일정이에요 (전체 기간)` : scope === "all" ? "최근 1주일 일정이에요. 안 보이면 이름이나 연락처로 찾아 주세요." : "최근 한 달 일정이에요. 안 보이면 이름이나 연락처로 찾아 주세요."}
              </div>
            </div>
            {candLoaded && !candLoading && cands.length === 0 && (
              <div className="text-center text-sm text-gray-400 py-10">{q ? "찾는 일정이 없어요" : "최근 일정이 없어요 — 이름이나 연락처로 찾아 주세요"}</div>
            )}
            {!candLoaded && candLoading && <div className="text-center text-sm text-gray-400 py-10">일정을 불러오는 중…</div>}
            {cands.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => pick(c)}
                className="w-full text-left bg-white rounded-xl border border-gray-200 p-3 active:bg-gray-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-gray-900">{dayLabel(c.date)}</span>
                  <span className="text-xs text-gray-500 truncate">{c.team || "미배정"}</span>
                </div>
                <div className="mt-0.5 text-sm text-gray-700 break-words line-clamp-2">{c.title || "(제목 없음)"}</div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500">
                  {c.customerName && <span className="font-semibold text-gray-800">{c.customerName}</span>}
                  {c.balance > 0 && <span>잔금 {won(c.balance)}</span>}
                  {c.deposit > 0 && <span>예약금 {won(c.deposit)}</span>}
                  {c.requests.map((r) => (
                    <span key={r.id} className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${statusCls(r.status)}`}>
                      {taxTypeLabel(r.type)} {taxStatusLabel(r.status, r.type)}
                    </span>
                  ))}
                </div>
              </button>
            ))}
          </>
        )}

        {/* ── 신청 폼 ── */}
        {mode !== "home" && picked && (
          <>
            <div className="bg-white rounded-xl border border-blue-200 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-gray-900">{dayLabel(picked.date)} <span className="font-normal text-gray-500">· {picked.team || "미배정"}</span></span>
                <button type="button" onClick={() => setPicked(null)} className="shrink-0 text-xs text-blue-500">다른 일정 고르기</button>
              </div>
              <div className="mt-0.5 text-sm text-gray-700 break-words">{picked.title || "(제목 없음)"}</div>
              {picked.requests.length > 0 && (
                <div className="mt-2 space-y-1">
                  {picked.requests.map((r) => (
                    <div key={r.id} className="flex items-center gap-1.5 text-xs text-gray-600">
                      <span className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${statusCls(r.status)}`}>{taxStatusLabel(r.status, r.type)}</span>
                      <span>{taxTypeLabel(r.type)} {won(r.amount)} · {atLabel(r.requestedAt)} 신청</span>
                    </div>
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
                  <div>
                    <label className={labelCls}>고객 이름</label>
                    <input type="text" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="고객 이름" className={inputCls} />
                  </div>
                </>
              )}

              {type === "tax_invoice" && (
                <>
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
                      <label className={labelCls}>상호 (회사 이름)</label>
                      <input type="text" value={bizName} onChange={(e) => setBizName(e.target.value)} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>대표자</label>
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
                  <div>
                    <label className={labelCls}>고객 이름 <span className="font-normal text-gray-400">(담당자)</span></label>
                    <input type="text" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className={inputCls} />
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
                  이 일정에 본사 확인 중인 {taxTypeLabel(type)} 신청({won(openSame.amount)})이 있어요. 다시 신청하면 그 신청이 새 내용으로 바뀌어요.
                </div>
              )}
              {formErr && <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-2">{formErr}</div>}

              <button
                type="button"
                onClick={submit}
                disabled={sending}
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
                  {r.type === "tax_invoice" ? `${r.bizName || ""} · ` : r.type === "cash_receipt" && r.customerName ? `${r.customerName} · ` : ""}{taxNumberLabel(r)}
                </div>
                <div className="mt-0.5 text-xs text-gray-500 break-words">
                  {dayLabel(r.scheduleDate)} {r.scheduleTitle}
                </div>
                {scope === "all" && (
                  <div className="mt-0.5 text-[11px] text-gray-400">신청 {r.requestedBy?.name || "-"}{r.teamName ? ` · ${r.teamName} 팀` : ""}</div>
                )}
                {r.memo && <div className="mt-1.5 text-xs text-gray-700 whitespace-pre-wrap break-words bg-gray-50 rounded-lg p-2">{r.memo}</div>}
                {r.status === "issued" && (
                  <div className="mt-1.5 text-xs text-emerald-700 bg-emerald-50 rounded-lg p-2">
                    {atLabel(r.issuedAt || "")} 본사 {taxDoneWord(r.type)}{r.issueNote ? ` — ${r.issueNote}` : ""}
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
    </div>
  );
}
