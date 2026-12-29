// 세무 신청 — 고객 이름·연락처로 청소 일정 찾기 (서버 전용).
//   앱(/api/tax-requests)과 링크 신청(/api/tax-requests/public)이 같이 씀. 원래 앱 쪽 route 안에 있던 것을 2026-12-29 링크 신청을 만들며 옮김.
import { supabase } from "@/lib/supabase";
import { customerFromNote, nameKey, scheduleHasName } from "@/lib/taxRequestRules";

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

// ── 연락처가 안 맞을 때: 이름만으로 ──
//   2026-12-29 대표님: (일정 못 찾음으로 남은 세금계산서 신청을 보여 주며) "여기 법인에 있는데 입금계좌 처리 안 됐는데??"
//   → 신청에 적은 연락처(사업자 쪽 번호)가 일정에 적힌 번호와 달라서 일정을 못 찾은 것. 일정을 못 찾으면 CRM 입금계좌(법인/일반)도 비어 보임.
//   그래서 연락처가 안 맞아도 **이름이 같은 일정이 딱 하나**면 그 일정으로 잇고(matchedBy "name"), 여럿이면 본사가 CRM 에서 고름.
const DAY_MS = 86400_000;
const dayMs = (d: string) => Date.parse(`${String(d).slice(0, 10)}T00:00:00Z`);

/** 그 일정의 고객 이름이 이 이름인지 — 본문 '성함' 줄이 정확히 같아야 함 (자동으로 이을 때의 기준).
 *  loose = 제목에 그 글자가 들어 있는 것도 넣음 — 본사가 눈으로 보고 고르는 후보 목록에만 씀.
 *  (본문 아무 데나 같은 글자가 있는 것으로는 안 됨 — 주소·메모와 우연히 겹칠 수 있어서) */
export function isScheduleOfName(s: ScheduleRow, name: string, loose = false): boolean {
  const key = nameKey(name);
  if (key.length < 2) return false;
  return nameKey(customerFromNote(s.note || "").name) === key || (loose && nameKey(s.title || "").includes(key));
}

/** 이름이 같은 일정 후보 — 기준일 앞 back 일 ~ 뒤 ahead 일, 기준일과 가까운 순 (지운 일정·휴무 줄 제외) */
export async function schedulesByName(name: string, opts: { around?: string; back?: number; ahead?: number; loose?: boolean } = {}): Promise<ScheduleRow[]> {
  const clean = name.replace(/[,()*%\\"]/g, " ").replace(/\s+/g, " ").trim().replace(/님$/, "");
  if (nameKey(clean).length < 2) return [];
  const base = dayMs(opts.around || kstToday());
  const from = new Date(base - (opts.back ?? 120) * DAY_MS).toISOString().slice(0, 10);
  const to = new Date(base + (opts.ahead ?? 60) * DAY_MS).toISOString().slice(0, 10);
  // 띄어 쓴 이름("홍 길동")은 붙여 쓴 모양으로도 찾음
  const forms = [...new Set([clean, clean.replace(/ /g, "")])];
  const { data, error } = await supabase
    .from("schedules")
    .select(SCHEDULE_COLS)
    .neq("status", "deleted")
    .gte("date", from)
    .lte("date", to)
    .or(forms.flatMap((f) => [`title.ilike.${orValue(`*${f}*`)}`, `note.ilike.${orValue(`*${f}*`)}`]).join(","))
    .order("date", { ascending: false })
    .limit(60);
  if (error) throw new Error(error.message);
  return ((data ?? []) as ScheduleRow[])
    .filter((s) => !isInternal(s) && isScheduleOfName(s, clean, opts.loose))
    .sort((a, b) => Math.abs(dayMs(a.date) - base) - Math.abs(dayMs(b.date) - base));
}
