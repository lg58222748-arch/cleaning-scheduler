// 세무 신청 — 고객 이름·연락처로 청소 일정 찾기 (서버 전용).
//   앱(/api/tax-requests)과 링크 신청(/api/tax-requests/public)이 같이 씀. 원래 앱 쪽 route 안에 있던 것을 2026-12-29 링크 신청을 만들며 옮김.
import { supabase } from "@/lib/supabase";
import { scheduleHasName } from "@/lib/taxRequestRules";

export const SCHEDULE_COLS = "id, date, title, note, status, member_id, member_name, assigned_to, assigned_to_name";

export type ScheduleRow = {
  id: string; date: string; title: string | null; note: string | null; status: string | null;
  member_id: string | null; member_name: string | null; assigned_to: string | null; assigned_to_name: string | null;
};

export const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
// PostgREST or=(…) 안에 넣는 값 — 큰따옴표로 감싸고 안쪽 따옴표·역슬래시는 풀어 씀
export const orValue = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
export const teamOf = (s: ScheduleRow) => String(s.assigned_to_name || s.member_name || "").trim();
export const isInternal = (s: ScheduleRow) => /(휴무|휴가|일정조율|연차|반차|병가)/.test(`${s.title || ""}`);

/** 고객 이름·연락처가 같은 청소 일정 찾기 — 연락처가 제목·본문에 있고 이름도 들어 있는 일정 중 오늘과 가장 가까운 날짜.
 *  (세무조회 줄과 이어 주는 용도 — 못 찾으면 null, 신청은 일정 없이 저장) */
export async function matchSchedule(name: string, phoneDigits: string): Promise<ScheduleRow | null> {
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
