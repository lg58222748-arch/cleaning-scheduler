// POST /api/tax-requests { username, password, action, ... } — '세무' 탭: 현금영수증 신청 · 세금계산서 발행 · 페이백 신청
//   2026-12-29 대표님 요청. 규칙 lib/taxRequestRules.ts · 저장 lib/taxRequestStore.ts.
//   action:
//     "list"   → 신청 내역 (관리자 = 전부 / 그 밖 = 내가 넣었거나 내 일정에 붙은 것만) + shares { 발행본 경로: 보낼 주소 }
//     "lookup" → { name?, phone? } 폼의 이름·연락처 칸으로 일정 조회 (관리자 = 전부 / 팀장 = 본인 배정 일정 / 실장 = 본인이 예약 넣은 일정)
//                + 금액·고객 미리 채울 값 + 이미 들어온 신청
//     "load"   → { name, phone } 폼의 돋보기 — 적은 이름·연락처와 **똑같은** 일정 하나의 내용(날짜·시공 종류·예약금·잔금·추가금)을 바로 내려줌.
//                목록은 없음(여럿이면 오늘과 가장 가까운 날). 관리자 = 전부 / 그 밖 = 본인 일정만. 한 글자라도 다르면 found: false
//                그 일정이 여러 서비스로 나뉜 예약([1/2] 입주청소 · [2/2] 탄성코트)이면 choices 에 서비스별 내용을 같이 — 폼에서 고르게
//     "create" → 신청 저장. 조회해서 고른 일정이 있으면 그 일정에(본인 일정인지 다시 확인), 없으면 적은 이름·연락처가 같은 일정을
//                서버가 찾아 붙임 (못 찾으면 일정 없이 저장). 같은 일정(못 찾았으면 같은 연락처)·같은 종류로 처리 전 신청이 있으면 그 신청을 고침
//     "cancel" → 처리 전 신청 취소 { id }
//     "file-sign"   → { fileName, fileType, size } 세금계산서에 붙일 사업자등록증을 올릴 주소 (본인 폴더 'u-<id>/…')
//     "file-remove" → { path } 신청 전에 지운 첨부 (본인이 올렸고 어느 신청에도 안 붙은 파일만)
//     "list" 는 신청과 함께 shares(발행본 보낼 주소) · views(첨부 보는 주소, 1시간)를 같이 내려줌 — 앱이 누르는 순간 바로 열게.
//     "file-url"    → { id, path?, download? } 그 신청의 사업자등록증(path 없음) 또는 본사가 붙인 발행본(path) 보는 주소 (볼 수 있는 신청만, 10분). download = 내려받는 주소
//     "file-share"  → { id, path } 본사가 붙인 발행본을 고객에게 보낼 주소 /d/<token> (볼 수 있는 신청만, 30일 — 사업자등록증은 안 됨)
//   로그인 확인을 서버에서 다시 함 (/api/reviews 와 같은 방식).
//   2026-12-29 대표님: "관리자 빼고는 본인들 것만 조회되게끔" — 관리자 = 대표·관리자·일정관리자(앱의 isAdmin 과 같음).
//     자동 연결(create)은 세무조회 누락을 막으려고 전체 일정에서 찾되, 본인 일정이 아니면 신청자에게 일정 날짜·제목을 내려주지 않음.
//   본사 처리(발행 완료)는 CRM 재무회계 시트 → /api/external/tax-requests.
import { NextRequest } from "next/server";
import { ownServiceAmounts, splitOfNote } from "@/lib/noteAmounts";
import { loginUser } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { registrantName } from "@/lib/registrant";
import type { User } from "@/types";
import {
  checkTaxRequestInput, lacksBizCert, TAX_CERT_NEEDED, customerFromNote, findOpenRequest, findOpenUnlinked, isExactCustomer, isFullPhone, nameKey, serviceOfTitle, sortTaxRequests,
  taxFileFolder, TAX_FILE_MAX_BYTES, TAX_FILE_PATH_RE, TAX_FILE_TYPES, TAX_SHARE_DAYS, TAX_VIEW_PRELINK_MAX, TAX_VIEW_SECONDS, taxShareText, type TaxRequest,
} from "@/lib/taxRequestRules";
import {
  ensureTaxShares, getTaxRequest, listTaxRequests, listTaxRequestsBySchedules, newTaxRequestId, removeTaxFile, saveTaxRequest, saveTaxShare, signTaxFileUpload, taxFileUrl, taxFileUrls, taxShareToken,
} from "@/lib/taxRequestStore";

import { isInternal, kstToday, matchSchedule, orValue, SCHEDULE_COLS, schedulesByName, teamOf, type ScheduleRow } from "@/lib/taxRequestMatch";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const ALL_ROLES = new Set(["ceo", "admin", "scheduler"]); // 관리자 — 전부 조회 (page.tsx isAdmin 과 같은 기준)
const ALLOWED_ROLES = new Set([...ALL_ROLES, "sales", "field"]);
/** 본인 일정인지 — 팀장: 본인에게 배정된 일정(달력 화면 baseCalendarSchedules 와 같은 기준) / 실장: 본인이 예약 넣은 일정(lib/registrant) */
//   members.linked_username 칸은 DB 에 없을 수 있음(2026-12-29 확인) — 그러면 조회가 실패하고 빈 목록으로 넘어감
async function linkedMemberIds(user: User): Promise<string[]> {
  const { data, error } = await supabase.from("members").select("id").eq("linked_username", user.username);
  if (error) return [];
  return (data ?? []).map((m) => String(m.id));
}
function isMine(s: ScheduleRow, user: User, memberIds: string[]): boolean {
  return (
    s.member_name === user.name ||
    s.assigned_to_name === user.name ||
    String(s.assigned_to ?? "") === user.id ||
    (!!s.member_id && memberIds.includes(String(s.member_id))) ||
    (!!user.name && registrantName(s.title || "", s.note || "") === user.name)
  );
}

const LOOKUP_MAX = 8; // 폼 아래에 보여 주는 조회 결과 수

/** 폼의 이름·연락처 칸으로 일정 조회 — 이름 2글자·번호 4자리부터. 둘 다 적으면 둘 다 맞는 일정만. */
async function lookup(user: User, rawName: string, rawPhone: string) {
  const all = ALL_ROLES.has(user.role);
  const name = rawName.replace(/[,()*%\\"]/g, " ").replace(/\s+/g, " ").trim().replace(/님$/, "");
  const digits = rawPhone.replace(/\D/g, "");
  const byName = nameKey(name).length >= 2;
  const byPhone = digits.length >= 4;
  if (!byName && !byPhone) return [];
  const memberIds = all ? [] : await linkedMemberIds(user);

  let query = supabase.from("schedules").select(SCHEDULE_COLS).neq("status", "deleted");
  if (!all) {
    // 본인 일정만 — 배정된 팀장이거나, 제목·본문에 예약 넣은 실장으로 이름이 들어간 일정 (정확한 판정은 아래 isMine)
    const mine = [
      `member_name.eq.${orValue(user.name)}`,
      `assigned_to_name.eq.${orValue(user.name)}`,
      `assigned_to.eq.${orValue(user.id)}`,
      ...(memberIds.length ? [`member_id.in.(${memberIds.map(orValue).join(",")})`] : []),
      `title.ilike.${orValue(`*${user.name}*`)}`,
      `note.ilike.${orValue(`*${user.name}*`)}`,
    ];
    query = query.or(mine.join(","));
  }
  if (byPhone) {
    // 본문 번호 모양이 제각각이라 숫자 사이 구분 기호를 세 글자까지 허용 (뒷자리 4개만 적어도 찾음)
    const re = digits.split("").join("[-., ~]?[-., ~]?[-., ~]?");
    query = query.or(`title.match.${orValue(re)},note.match.${orValue(re)}`);
  }
  if (byName) {
    const like = orValue(`*${name}*`);
    query = query.or(`title.ilike.${like},note.ilike.${like}`);
  }
  query = query.order("date", { ascending: false }).limit(60);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  // 오늘과 가까운 일정부터 몇 건만
  const today = Date.parse(`${kstToday()}T00:00:00Z`);
  const gap = (s: ScheduleRow) => Math.abs(Date.parse(`${String(s.date).slice(0, 10)}T00:00:00Z`) - today);
  const rows = ((data ?? []) as ScheduleRow[])
    .filter((s) => !isInternal(s) && (all || isMine(s, user, memberIds)))
    .sort((a, b) => gap(a) - gap(b))
    .slice(0, LOOKUP_MAX);
  const ids = rows.map((s) => String(s.id));

  // 금액·고객 미리 채울 값 (정산 저장분) + 이미 들어온 신청
  const settle = new Map<string, { deposit: number; balance: number; total: number; name: string; phone: string }>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data: st } = await supabase
      .from("settlements")
      .select("schedule_id, deposit, balance, total_amount, customer_name, customer_phone")
      .in("schedule_id", ids.slice(i, i + 200));
    for (const r of st ?? []) {
      settle.set(String(r.schedule_id), {
        deposit: Number(r.deposit) || 0, balance: Number(r.balance) || 0, total: Number(r.total_amount) || 0,
        name: String(r.customer_name || "").trim(), phone: String(r.customer_phone || "").replace(/\D/g, ""),
      });
    }
  }
  const reqs = ids.length ? await listTaxRequestsBySchedules(ids) : [];
  const bySchedule = new Map<string, TaxRequest[]>();
  for (const r of reqs) {
    if (r.status === "cancelled") continue;
    bySchedule.set(r.scheduleId, [...(bySchedule.get(r.scheduleId) ?? []), r]);
  }

  return rows.map((s) => {
    const st = settle.get(String(s.id));
    const fromNote = customerFromNote(s.note || "");
    // 여러 서비스로 나뉜 예약([1/3] [2/3] …)은 본문 중 이 일정 서비스 구역의 금액 (2026-12-29, lib/noteAmounts)
    const amt = ownServiceAmounts(s.note || "", s.title || "") ?? fromNote;
    const phone = st?.phone && /^01\d{8,9}$/.test(st.phone) ? st.phone : fromNote.phone;
    return {
      id: String(s.id), date: s.date, title: String(s.title || ""), team: teamOf(s),
      customerName: st?.name || fromNote.name, customerPhone: phone,
      deposit: st?.deposit || amt.deposit, balance: st?.balance || amt.balance, total: st?.total ?? 0,
      requests: bySchedule.get(String(s.id)) ?? [],
    };
  });
}

/** 돋보기 조회 — 적은 이름·연락처와 똑같은 일정 '하나'의 내용.
 *  2026-12-29 대표님: "이름이랑 연락처 누르고 옆에 돋보기 버튼 … 누르면 조회 … 내용 불러와지게끔 … 이름이랑 연락처가 아예 동일해야되고
 *  조금이라도 틀리면 불러오는거 안되게끔 … 내용이 바로 불러와지게끔 — 애매하게 목록 띄우고 이런거 말고"
 *  - 똑같은지는 lib/taxRequestRules isExactCustomer (본문 '성함'·'연락처' 줄, 정산에 저장된 이름·연락처)
 *  - 관리자 빼고는 본인 일정만 — 남의 일정은 '없음'과 똑같이 답함 (있는지도 알 수 없게)
 *  - 여럿이면(같은 고객의 지난 일정·나뉜 예약) 오늘과 가장 가까운 날, 같은 날이면 제목 순([1/3] 먼저). count 로 몇 건이었는지만 알려 줌
 *  - 내려주는 것은 날짜·시공 종류·금액뿐 (이름·연락처·주소·제목은 안 내려줌 — 적은 사람이 이미 아는 것만)
 *  같은 날 이어서 대표님(입주청소 [1/2] · 탄성코트 [2/2] 로 나뉜 예약 화면): "이렇게 입주청소, 탄성코트 두개 나눠져 있는건 돋보기 누르면
 *  2개중에 선택하게끔해줘"
 *  - 고른 일정이 나뉜 예약이고 짝 일정(같은 고객 · 같은 [n/m] 의 m · 45일 안 — 서비스마다 날짜가 다를 수 있음)이 내 일정 안에 더 있으면
 *    choices = 서비스별 내용([1/m] 부터). 폼이 '서비스 선택'을 띄우고 고른 것을 채움. 짝이 남의 팀 일정이면 안 보이므로 고를 것도 없음.
 *  - schedule(가장 가까운 것)은 그대로 같이 내려줌 — 아직 새 화면을 안 받은 앱은 전처럼 그것을 채움 */
async function loadExact(user: User, rawName: string, rawPhone: string) {
  const all = ALL_ROLES.has(user.role);
  const name = rawName.replace(/\s+/g, " ").trim().slice(0, 60);
  const digits = rawPhone.replace(/\D/g, "");
  if (nameKey(name).length < 2 || !isFullPhone(digits)) return { found: false as const, reason: "need" as const };
  const none = { found: false as const, reason: "none" as const };
  // 본문 번호 모양이 제각각이라 숫자 사이 구분 기호를 세 글자까지 허용 (신청 저장 때 일정 찾는 matchSchedule 과 같은 방식)
  const re = digits.split("").join("[-., ~]?[-., ~]?[-., ~]?");
  const { data, error } = await supabase
    .from("schedules")
    .select(SCHEDULE_COLS)
    .neq("status", "deleted")
    .or(`title.match.${orValue(re)},note.match.${orValue(re)}`)
    .order("date", { ascending: false })
    .limit(60);
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as ScheduleRow[]).filter((s) => !isInternal(s));
  if (!rows.length) return none;
  // 정산 저장분 — 고객 이름·연락처(팀장이 고쳐 둔 값)와 금액
  const settle = new Map<string, { name: string; phone: string; deposit: number; balance: number; extra: number }>();
  const { data: st } = await supabase
    .from("settlements")
    .select("schedule_id, deposit, balance, extra_charge, customer_name, customer_phone")
    .in("schedule_id", rows.map((s) => String(s.id)));
  for (const r of st ?? []) {
    settle.set(String(r.schedule_id), {
      name: String(r.customer_name || "").trim(), phone: String(r.customer_phone || "").replace(/\D/g, ""),
      deposit: Number(r.deposit) || 0, balance: Number(r.balance) || 0, extra: Number(r.extra_charge) || 0,
    });
  }
  const memberIds = all ? [] : await linkedMemberIds(user);
  const hits = rows.filter((s) => isExactCustomer(s.note || "", settle.get(String(s.id)), name, digits) && (all || isMine(s, user, memberIds)));
  if (!hits.length) return none;
  const today = Date.parse(`${kstToday()}T00:00:00Z`);
  const gap = (s: ScheduleRow) => Math.abs(Date.parse(`${String(s.date).slice(0, 10)}T00:00:00Z`) - today);
  const sorted = [...hits].sort((a, b) => gap(a) - gap(b) || String(a.title || "").localeCompare(String(b.title || "")));
  const s = sorted[0];
  const splitOf = (x: ScheduleRow) => { const sp = splitOfNote(x.note || "", x.title || ""); return sp && sp.total >= 2 ? sp : null; };
  const view = (x: ScheduleRow) => {
    const saved = settle.get(String(x.id));
    // 여러 서비스로 나뉜 예약([1/3] [2/3] …)은 본문 중 이 일정 서비스 구역의 금액 (lib/noteAmounts)
    const amt = ownServiceAmounts(x.note || "", x.title || "") ?? customerFromNote(x.note || "");
    return {
      id: String(x.id), date: String(x.date).slice(0, 10),
      service: splitOf(x)?.service.split("/")[0].trim().slice(0, 20) || serviceOfTitle(x.title || ""), // 나뉜 예약 = '[1/2]/' 뒤 서비스 이름 (뒤에 붙은 '/메모' 는 뺌)
      deposit: saved?.deposit || amt.deposit, balance: saved?.balance || amt.balance, extra: saved?.extra || 0,
    };
  };
  // 나뉜 예약의 짝 일정들 — 서비스(번호)마다 하나씩, 같은 번호가 여럿이면 오늘과 가까운 것
  let choices: ReturnType<typeof view>[] | undefined;
  const sp0 = splitOf(s);
  if (sp0) {
    const at = (x: ScheduleRow) => Date.parse(`${String(x.date).slice(0, 10)}T00:00:00Z`);
    const byIndex = new Map<number, ScheduleRow>();
    for (const x of sorted) {
      const sp = splitOf(x);
      if (!sp || sp.total !== sp0.total || Math.abs(at(x) - at(s)) > 45 * 86400_000) continue;
      if (!byIndex.has(sp.index)) byIndex.set(sp.index, x);
    }
    if (byIndex.size >= 2) choices = [...byIndex.entries()].sort((a, b) => a[0] - b[0]).map(([, x]) => view(x));
  }
  return { found: true as const, count: hits.length, schedule: view(s), ...(choices ? { choices } : {}) };
}

/** 신청이 이 사람 일정에 붙은 것인지 (신청 때 적어 둔 배정 팀·예약 실장 기준) */
const ownsSchedule = (r: TaxRequest, user: User) =>
  !!r.scheduleId && !!user.name && (r.teamName === user.name || r.registrant === user.name);

/** 앱에 내려줄 모양 — 관리자가 아니고 본인 일정도 아니면 연결된 일정의 날짜·제목·팀을 가림 (연결됐다는 사실만) */
function forViewer(r: TaxRequest, user: User, all: boolean): TaxRequest {
  if (all || !r.scheduleId || ownsSchedule(r, user) || (r.requestedBy?.id === user.id && r.requesterOwns !== false)) return r;
  return { ...r, scheduleDate: "", scheduleTitle: "", teamName: "", registrant: "", scheduleHidden: true };
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!body.username || !body.password) return Response.json({ error: "로그인이 필요해요" }, { status: 401 });
  const user = await loginUser(String(body.username), String(body.password));
  if (!user) return Response.json({ error: "다시 로그인해 주세요" }, { status: 401 });
  if (!ALLOWED_ROLES.has(user.role)) return Response.json({ error: "세무 신청을 쓸 수 없는 계정이에요" }, { status: 403 });
  const all = ALL_ROLES.has(user.role);
  const action = String(body.action || "list");

  try {
    if (action === "list") {
      const list = await listTaxRequests();
      const mine = all ? list : list.filter((r) => r.requestedBy?.id === user.id || ownsSchedule(r, user));
      // 본사가 붙인 발행본마다 '보낼 주소'를 같이 내려줌 — 앱이 카톡·문자 보내기를 누르는 순간 서버를 안 기다리고 바로 열게.
      // 주소 기록은 최근 60일 신청 것만 여기서 미리 만들어 두고(있는 건 그대로), 더 오래된 건 보낼 때 만들어짐.
      const origin = new URL(req.url).origin;
      const shares: Record<string, string> = {};
      const fresh: { requestId: string; path: string }[] = [];
      const since = Date.now() - 60 * 86400_000;
      for (const r of mine) {
        for (const f of r.issuedFiles ?? []) {
          shares[f.path] = `${origin}/d/${taxShareToken(r.id, f.path)}`;
          if ((Date.parse(r.requestedAt) || 0) >= since) fresh.push({ requestId: r.id, path: f.path });
        }
      }
      // 첨부(발행본·사업자등록증)마다 '보는 주소'도 같이 — 앱이 [보기]를 누르는 순간 서버를 안 기다리고 사진을 열게.
      //   볼 수 있는 신청(mine)의 파일만, 최근 신청부터 TAX_VIEW_PRELINK_MAX 개. 그 밖·시간이 지난 것은 누를 때 file-url 로 받음.
      const sorted = sortTaxRequests(mine);
      const viewPaths: string[] = [];
      for (const r of sorted) for (const f of [...(r.issuedFiles ?? []), ...(r.bizCert ? [r.bizCert] : [])]) if (f?.path && viewPaths.length < TAX_VIEW_PRELINK_MAX) viewPaths.push(f.path);
      const [views] = await Promise.all([
        taxFileUrls(viewPaths, TAX_VIEW_SECONDS).catch((e) => { console.error("[tax-requests] view prepare", e); return {} as Record<string, string>; }),
        ensureTaxShares(fresh, user.name).catch((e) => console.error("[tax-requests] share prepare", e)), // 실패해도 목록은 내려줌
      ]);
      return Response.json({ scope: all ? "all" : "mine", requests: sorted.map((r) => forViewer(r, user, all)), shares, views });
    }

    if (action === "lookup") {
      return Response.json({ scope: all ? "all" : "mine", schedules: await lookup(user, String(body.name || ""), String(body.phone || "")) });
    }

    if (action === "load") {
      return Response.json({ scope: all ? "all" : "mine", ...(await loadExact(user, String(body.name || ""), String(body.phone || ""))) });
    }

    // ── 첨부 (세금계산서 — 사업자등록증) ──
    if (action === "file-sign") {
      const fileType = String(body.fileType || "");
      if ((Number(body.size) || 0) > TAX_FILE_MAX_BYTES) return Response.json({ error: "파일은 10MB 까지만 올릴 수 있어요" }, { status: 400 });
      if (fileType && !TAX_FILE_TYPES.includes(fileType)) return Response.json({ error: "사진(jpg·png·heic·webp)이나 PDF 만 올릴 수 있어요" }, { status: 400 });
      const ext = /\.([A-Za-z0-9]{1,8})$/.exec(String(body.fileName || ""))?.[1].toLowerCase() ?? "bin";
      const path = `${taxFileFolder(user.id)}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      return Response.json({ path, signedUrl: await signTaxFileUpload(path) });
    }

    if (action === "file-remove") {
      const path = String(body.path || "");
      if (!TAX_FILE_PATH_RE.test(path) || !path.startsWith(`${taxFileFolder(user.id)}/`)) return Response.json({ error: "지울 수 없는 파일이에요" }, { status: 400 });
      // 이미 신청에 붙은 파일은 안 지움 (신청한 뒤 폼을 다시 열 때 지워지는 일 없게)
      const used = (await listTaxRequests()).some((r) => r.bizCert?.path === path);
      if (!used) await removeTaxFile(path);
      return Response.json({ ok: true, removed: !used });
    }

    if (action === "file-url") {
      const found = await getTaxRequest(String(body.id || ""));
      // path 가 오면 본사가 붙인 발행본 중 그 파일, 없으면 신청자가 붙인 사업자등록증 (신청에 적힌 파일만 열어 줌)
      const wantPath = String(body.path || "");
      const file = wantPath ? found?.issuedFiles?.find((f) => f.path === wantPath) : found?.bizCert;
      if (!found || !file) return Response.json({ error: "첨부한 파일이 없어요" }, { status: 404 });
      if (!all && found.requestedBy?.id !== user.id && !ownsSchedule(found, user)) return Response.json({ error: "볼 수 없는 신청이에요" }, { status: 403 });
      const url = await taxFileUrl(file.path, 600, body.download ? file.name || "file" : undefined);
      if (!url) return Response.json({ error: "파일을 찾지 못했어요" }, { status: 404 });
      return Response.json({ url, name: file.name, type: file.type });
    }

    if (action === "file-share") {
      // 본사가 붙인 발행본만 — 고객에게 카톡·문자로 보낼 주소. 같은 파일은 늘 같은 주소이고, 보낼 때마다 30일이 새로 시작됨
      // (앱은 목록에서 받은 주소로 먼저 열고, 이 호출은 뒤에서 날짜만 새로 고침)
      const found = await getTaxRequest(String(body.id || ""));
      const wantPath = String(body.path || "");
      const file = wantPath ? found?.issuedFiles?.find((f) => f.path === wantPath) : undefined;
      if (!found || !file) return Response.json({ error: "첨부한 파일이 없어요" }, { status: 404 });
      if (!all && found.requestedBy?.id !== user.id && !ownsSchedule(found, user)) return Response.json({ error: "볼 수 없는 신청이에요" }, { status: 403 });
      const token = taxShareToken(found.id, file.path);
      await saveTaxShare({ token, requestId: found.id, path: file.path, sharedAt: new Date().toISOString(), by: user.name });
      return Response.json({ url: `${new URL(req.url).origin}/d/${token}`, text: taxShareText(found.type, `${new URL(req.url).origin}/d/${token}`), days: TAX_SHARE_DAYS });
    }

    if (action === "create") {
      const checked = checkTaxRequestInput(body, { certOnFile: true }); // 등록증은 아래에서 앞선 신청 것까지 본 뒤 확인
      if (!checked.ok) return Response.json({ error: checked.error }, { status: 400 });
      const input = checked.value;
      let s: ScheduleRow | null;
      let owns = true; // 신청자 본인 일정인지 (관리자는 항상 true)
      let byName = false; // 연락처는 일정과 다르고 이름이 같은 일정이 하나뿐이라 이음
      if (input.scheduleId) {
        // 돋보기로 불러온 일정 — 그 일정이 맞는지·내 일정인지 다시 확인
        const { data: sched, error } = await supabase.from("schedules").select(SCHEDULE_COLS).eq("id", input.scheduleId).maybeSingle();
        if (error) return Response.json({ error: error.message }, { status: 500 });
        s = sched as ScheduleRow | null;
        if (!s || s.status === "deleted") return Response.json({ error: "불러온 일정이 없어졌어요 — 돋보기를 다시 눌러 주세요" }, { status: 404 });
        if (!all && !isMine(s, user, await linkedMemberIds(user))) {
          return Response.json({ error: "내 일정만 신청할 수 있어요" }, { status: 403 });
        }
      } else {
        // 고르지 않고 적기만 한 경우 — 적은 이름·연락처로 청소 일정을 찾음 (못 찾아도 신청은 받음).
        // 세무조회 누락을 막으려고 전체에서 찾되, 본인 일정이 아니면 신청자에게 일정 내용은 안 내려줌 (forViewer)
        s = await matchSchedule(input.customerName, input.customerPhone || "");
        if (s && !all) owns = isMine(s, user, await linkedMemberIds(user));
        if (!s) {
          // 연락처가 일정에 적힌 번호와 다른 경우(사업자 쪽 번호·가족 번호로 신청) — 이름이 같은 일정이 딱 하나면 그 일정으로.
          // 팀장·실장은 본인 일정 안에서만 찾음 (남의 일정에 그 이름이 있는지 알아낼 수 없게). 여럿이거나 없으면 본사가 CRM 에서 이음.
          try {
            const memberIds = all ? [] : await linkedMemberIds(user);
            const cands = (await schedulesByName(input.customerName)).filter((c) => all || isMine(c, user, memberIds));
            if (cands.length === 1) { s = cands[0]; byName = true; }
          } catch { /* 이름으로 찾다 오류가 나도 신청은 받음 */ }
        }
      }
      const scheduleId = s ? String(s.id) : "";
      const now = new Date().toISOString();
      const existing = scheduleId
        ? findOpenRequest(await listTaxRequestsBySchedules([scheduleId]), scheduleId, input.type)
        : findOpenUnlinked(await listTaxRequests({ status: "requested" }), input.customerPhone || "", input.type);
      // 사업자등록증 첨부 — 본인이 올린 파일인지·실제로 올라갔는지 확인. 다시 신청하면서 새로 안 붙였으면 앞서 붙인 것을 그대로 둠
      let bizCert = input.type === "tax_invoice" ? input.bizCert : undefined;
      if (bizCert && bizCert.path !== existing?.bizCert?.path) {
        if (!bizCert.path.startsWith(`${taxFileFolder(user.id)}/`) || !(await taxFileUrl(bizCert.path, 60))) {
          return Response.json({ error: "첨부한 사업자등록증을 찾지 못했어요 — 다시 첨부해 주세요" }, { status: 400 });
        }
      } else if (!bizCert && input.type === "tax_invoice") {
        bizCert = existing?.bizCert;
      }
      // 공급받는자 정보는 사업자등록증뿐 — 새로도 안 붙였고 앞선 신청에도 없으면 받지 않음 (예전 화면에서 등록번호를 적어 보낸 것은 그대로 받음)
      if (lacksBizCert({ ...input, bizCert })) return Response.json({ error: TAX_CERT_NEEDED }, { status: 400 });
      const request: TaxRequest = {
        ...input,
        bizCert,
        ...(existing?.issuedFiles?.length ? { issuedFiles: existing.issuedFiles } : {}), // 본사가 먼저 붙여 둔 발행본은 다시 신청해도 그대로
        scheduleId,
        id: existing?.id ?? newTaxRequestId(),
        scheduleDate: s ? s.date : "",
        scheduleTitle: s ? String(s.title || "").slice(0, 120) : "",
        teamName: s ? teamOf(s) : "",
        registrant: s ? registrantName(s.title || "", s.note || "") : "",
        requesterOwns: s ? owns : undefined,
        matchedBy: s && byName ? "name" : undefined,
        linkedAt: undefined, // 다시 신청하면 앞서 본사가 이어 둔 기록은 지움 (새로 찾은 결과가 기준)
        linkedBy: undefined,
        status: "requested",
        requestedBy: { id: user.id, name: user.name, role: user.role },
        requestedAt: now,
      };
      await saveTaxRequest(request, user.name || user.id);
      // 새 파일로 바꿨으면 앞서 붙였던 파일은 지움 (실패해도 신청은 그대로)
      if (existing?.bizCert && existing.bizCert.path !== bizCert?.path) await removeTaxFile(existing.bizCert.path).catch(() => {});
      return Response.json({ ok: true, request: forViewer(request, user, all), replaced: !!existing, matched: !!s });
    }

    if (action === "cancel") {
      const found = await getTaxRequest(String(body.id || ""));
      if (!found) return Response.json({ error: "신청을 찾지 못했어요" }, { status: 404 });
      if (!all && found.requestedBy?.id !== user.id) return Response.json({ error: "내가 넣은 신청만 취소할 수 있어요" }, { status: 403 });
      if (found.status !== "requested") {
        const doneWord = found.type === "payback" ? "지급" : "발행";
        return Response.json({ error: found.status === "issued" ? `이미 ${doneWord}이 끝난 신청이에요` : "이미 취소된 신청이에요" }, { status: 409 });
      }
      const request: TaxRequest = { ...found, status: "cancelled", cancelledAt: new Date().toISOString(), cancelledBy: user.name };
      await saveTaxRequest(request, user.name || user.id);
      return Response.json({ ok: true, request: forViewer(request, user, all) });
    }

    return Response.json({ error: "알 수 없는 요청이에요" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "처리하지 못했어요" }, { status: 500 });
  }
}
