// POST /api/tax-requests { username, password, action, ... } — '세무' 탭: 현금영수증 신청 · 세금계산서 발행 · 페이백 신청
//   2026-12-29 대표님 요청. 규칙 lib/taxRequestRules.ts · 저장 lib/taxRequestStore.ts.
//   action:
//     "list"       → 신청 내역 (팀장 = 내가 넣었거나 내 팀 일정 것만 / 대표·관리자·일정관리자·영업 = 전부)
//     "candidates" → 신청할 일정 고르기 { q? } (팀장 = 본인 일정만) + 금액·고객 미리 채울 값 + 이미 들어온 신청
//     "create"     → 신청 저장. 앱은 일정을 안 고름 — 적은 고객 이름·연락처가 같은 청소 일정을 서버가 찾아 붙임 (못 찾으면 일정 없이 저장).
//                    같은 일정(못 찾았으면 같은 연락처)·같은 종류로 처리 전 신청이 있으면 그 신청을 고침
//     "candidates" 는 예전 '일정 고르기' 화면용 — 지금 화면은 안 씀 (2026-12-29 대표님: 일정 검색 필요 없고 내용만 넣게)
//     "cancel"     → 처리 전 신청 취소 { id }
//   로그인 확인을 서버에서 다시 함 (/api/reviews 와 같은 방식) — 팀장이 다른 팀 일정으로 신청하거나 남의 신청을 못 보게.
//   본사 처리(발행 완료)는 CRM 세무조회 → /api/external/tax-requests.
import { NextRequest } from "next/server";
import { loginUser } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import type { User } from "@/types";
import {
  checkTaxRequestInput, customerFromNote, findOpenRequest, findOpenUnlinked, scheduleHasName, sortTaxRequests, type TaxRequest,
} from "@/lib/taxRequestRules";
import {
  getTaxRequest, listTaxRequests, listTaxRequestsBySchedules, newTaxRequestId, saveTaxRequest,
} from "@/lib/taxRequestStore";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const ALL_ROLES = new Set(["ceo", "admin", "scheduler", "sales"]);
const ALLOWED_ROLES = new Set([...ALL_ROLES, "field"]);
const SCHEDULE_COLS = "id, date, title, note, status, member_id, member_name, assigned_to, assigned_to_name";

type ScheduleRow = {
  id: string; date: string; title: string | null; note: string | null; status: string | null;
  member_id: string | null; member_name: string | null; assigned_to: string | null; assigned_to_name: string | null;
};

const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// PostgREST or=(…) 안에 넣는 값 — 큰따옴표로 감싸고 안쪽 따옴표·역슬래시는 풀어 씀
const orValue = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const teamOf = (s: ScheduleRow) => String(s.assigned_to_name || s.member_name || "").trim();
const isInternal = (s: ScheduleRow) => /(휴무|휴가|일정조율|연차|반차|병가)/.test(`${s.title || ""}`);

/** 팀장 본인 일정인지 — 달력 화면(page.tsx baseCalendarSchedules)과 같은 기준 */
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
    (!!s.member_id && memberIds.includes(String(s.member_id)))
  );
}

async function candidates(user: User, rawQ: string) {
  const all = ALL_ROLES.has(user.role);
  const memberIds = all ? [] : await linkedMemberIds(user);
  const q = rawQ.replace(/[,()*%\\"]/g, " ").trim();
  const today = kstToday();

  let query = supabase.from("schedules").select(SCHEDULE_COLS).neq("status", "deleted");
  if (!all) {
    const mine = [
      `member_name.eq.${orValue(user.name)}`,
      `assigned_to_name.eq.${orValue(user.name)}`,
      `assigned_to.eq.${orValue(user.id)}`,
      ...(memberIds.length ? [`member_id.in.(${memberIds.map(orValue).join(",")})`] : []),
    ];
    query = query.or(mine.join(","));
  }
  const digits = /^[\d\-.\s]+$/.test(q) ? q.replace(/\D/g, "") : "";
  if (digits.length >= 4) {
    // 연락처로 찾기 — 본문 번호 모양이 제각각이라 숫자 사이 구분 기호를 세 글자까지 허용
    const re = digits.split("").join("[-., ~]?[-., ~]?[-., ~]?");
    query = query.or(`title.match.${orValue(re)},note.match.${orValue(re)}`).order("date", { ascending: false }).limit(60);
  } else if (q.length >= 2) {
    const like = orValue(`*${q}*`);
    query = query.or(`title.ilike.${like},note.ilike.${like},location.ilike.${like}`).order("date", { ascending: false }).limit(60);
  } else {
    // 검색어 없음 — 최근 일정 (전체를 보는 사람은 1주 전~3일 뒤, 팀장은 한 달 전~1주 뒤). 그 밖은 이름·연락처로 찾음
    query = query
      .gte("date", addDays(today, all ? -7 : -30))
      .lte("date", addDays(today, all ? 3 : 7))
      .order("date", { ascending: false })
      .limit(300);
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as ScheduleRow[]).filter((s) => !isInternal(s) && (all || isMine(s, user, memberIds)));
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
    const phone = st?.phone && /^01\d{8,9}$/.test(st.phone) ? st.phone : fromNote.phone;
    return {
      id: String(s.id), date: s.date, title: String(s.title || ""), team: teamOf(s),
      customerName: st?.name || fromNote.name, customerPhone: phone,
      deposit: st?.deposit || fromNote.deposit, balance: st?.balance || fromNote.balance, total: st?.total ?? 0,
      requests: bySchedule.get(String(s.id)) ?? [],
    };
  });
}

/** 고객 이름·연락처가 같은 청소 일정 찾기 — 연락처가 제목·본문에 있고 이름도 들어 있는 일정 중 오늘과 가장 가까운 날짜.
 *  (세무조회 줄과 이어 주는 용도 — 못 찾으면 null, 신청은 일정 없이 저장) */
async function matchSchedule(name: string, phoneDigits: string): Promise<ScheduleRow | null> {
  // 본문 번호 모양이 제각각이라 숫자 사이 구분 기호를 세 글자까지 허용 (일정 고르기 검색과 같은 방식)
  const re = phoneDigits.split("").join("[-., ~]?[-., ~]?[-., ~]?");
  const { data, error } = await supabase
    .from("schedules")
    .select(SCHEDULE_COLS)
    .neq("status", "deleted")
    .or(`title.match.${orValue(re)},note.match.${orValue(re)}`)
    .order("date", { ascending: false })
    .limit(40);
  if (error) throw new Error(error.message);
  const hits = ((data ?? []) as ScheduleRow[]).filter((s) => !isInternal(s) && scheduleHasName(s.title || "", s.note || "", name));
  if (hits.length === 0) return null;
  const today = Date.parse(`${kstToday()}T00:00:00Z`);
  const gap = (s: ScheduleRow) => Math.abs(Date.parse(`${String(s.date).slice(0, 10)}T00:00:00Z`) - today);
  return hits.reduce((best, s) => (gap(s) < gap(best) ? s : best));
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
      const mine = all ? list : list.filter((r) => r.requestedBy?.id === user.id || (!!r.teamName && r.teamName === user.name));
      return Response.json({ scope: all ? "all" : "mine", requests: sortTaxRequests(mine) });
    }

    if (action === "candidates") {
      return Response.json({ schedules: await candidates(user, String(body.q || "")) });
    }

    if (action === "create") {
      const checked = checkTaxRequestInput(body);
      if (!checked.ok) return Response.json({ error: checked.error }, { status: 400 });
      const input = checked.value;
      let s: ScheduleRow | null;
      if (input.scheduleId) {
        // 일정을 직접 짚어 보낸 경우 (예전 일정 고르기 방식) — 그 일정이 맞는지·내 일정인지 확인
        const { data: sched, error } = await supabase.from("schedules").select(SCHEDULE_COLS).eq("id", input.scheduleId).maybeSingle();
        if (error) return Response.json({ error: error.message }, { status: 500 });
        s = sched as ScheduleRow | null;
        if (!s || s.status === "deleted") return Response.json({ error: "일정을 찾지 못했어요 — 목록을 새로고침해 주세요" }, { status: 404 });
        if (!all && !isMine(s, user, await linkedMemberIds(user))) {
          return Response.json({ error: "내 일정만 신청할 수 있어요" }, { status: 403 });
        }
      } else {
        // 지금 앱 방식 — 적은 이름·연락처로 청소 일정을 찾음 (못 찾아도 신청은 받음)
        s = await matchSchedule(input.customerName, input.customerPhone || "");
      }
      const scheduleId = s ? String(s.id) : "";
      const now = new Date().toISOString();
      const existing = scheduleId
        ? findOpenRequest(await listTaxRequestsBySchedules([scheduleId]), scheduleId, input.type)
        : findOpenUnlinked(await listTaxRequests({ status: "requested" }), input.customerPhone || "", input.type);
      const request: TaxRequest = {
        ...input,
        scheduleId,
        id: existing?.id ?? newTaxRequestId(),
        scheduleDate: s ? s.date : "",
        scheduleTitle: s ? String(s.title || "").slice(0, 120) : "",
        teamName: s ? teamOf(s) : "",
        status: "requested",
        requestedBy: { id: user.id, name: user.name, role: user.role },
        requestedAt: now,
      };
      await saveTaxRequest(request, user.name || user.id);
      return Response.json({ ok: true, request, replaced: !!existing, matched: !!s });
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
      return Response.json({ ok: true, request });
    }

    return Response.json({ error: "알 수 없는 요청이에요" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "처리하지 못했어요" }, { status: 500 });
  }
}
