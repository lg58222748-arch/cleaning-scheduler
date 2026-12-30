// Supabase DB 스토어 (인메모리 → DB 교체)
import { supabase } from "./supabase";
import { Member, Schedule, SwapRequest, Notification, NotificationType, Comment, User, ScheduleChecklist, ChecklistCategory, Settlement, PaymentMethod } from "@/types";

const MEMBER_COLORS = [
  "#3B82F6", "#EF4444", "#10B981", "#F59E0B",
  "#8B5CF6", "#EC4899", "#06B6D4", "#F97316",
];

// note 내 HTML 태그/엔티티를 plain text 로 정리.
// Google Calendar description 이 <p>…</p><br><br> 같은 HTML 로 내려오던 걸
// 그대로 저장해서 textarea 에 태그가 문자열로 보이던 버그 방지.
// read/write 양쪽에서 호출해 기존 DB 의 HTML 도 자연스럽게 정리됨.
function sanitizeNote(s: string | null | undefined): string {
  if (!s) return "";
  let out = String(s);
  // 구조 태그 → 줄바꿈
  out = out.replace(/<br\s*\/?>/gi, "\n");
  out = out.replace(/<\/p\s*>/gi, "\n");
  out = out.replace(/<p[^>]*>/gi, "");
  out = out.replace(/<div[^>]*>/gi, "");
  out = out.replace(/<\/div\s*>/gi, "\n");
  // 나머지 태그 모두 제거
  out = out.replace(/<[^>]+>/g, "");
  // 기본 HTML 엔티티 디코드
  out = out
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  // 3줄 이상 빈줄 → 2줄로 압축
  out = out.replace(/\n{3,}/g, "\n\n").trim();
  return out;
}

// ===== Helper: DB row → App type 변환 =====
function rowToMember(r: Record<string, unknown>): Member {
  return { id: String(r.id), name: String(r.name), color: String(r.color), phone: String(r.phone || ""), availableDays: (r.available_days as number[]) || [1,2,3,4,5], active: Boolean(r.active), linkedUsername: r.linked_username ? String(r.linked_username) : undefined };
}
function rowToSchedule(r: Record<string, unknown>): Schedule {
  return { id: String(r.id), memberId: String(r.member_id || ""), memberName: String(r.member_name || "미배정"), title: String(r.title), location: String(r.location || ""), date: String(r.date), startTime: String(r.start_time), endTime: String(r.end_time), status: String(r.status) as Schedule["status"], assignedTo: r.assigned_to ? String(r.assigned_to) : undefined, assignedToName: r.assigned_to_name ? String(r.assigned_to_name) : undefined, googleEventId: r.google_event_id ? String(r.google_event_id) : undefined, note: "note" in r ? sanitizeNote(r.note as string | null | undefined) : undefined, color: r.color ? String(r.color) : undefined, assignedAt: r.assigned_at ? String(r.assigned_at) : undefined, createdAt: r.created_at ? String(r.created_at) : undefined, deletedAt: r.deleted_at ? String(r.deleted_at) : undefined, sortOrder: r.sort_order == null ? undefined : Number(r.sort_order), depositAccount: r.deposit_account === "corp" || r.deposit_account === "personal" ? r.deposit_account : undefined };
}
function rowToSwapRequest(r: Record<string, unknown>): SwapRequest {
  return { id: String(r.id), fromScheduleId: String(r.from_schedule_id), toScheduleId: String(r.to_schedule_id), fromMemberId: String(r.from_member_id), toMemberId: String(r.to_member_id), status: String(r.status) as SwapRequest["status"], createdAt: String(r.created_at) };
}
function rowToNotification(r: Record<string, unknown>): Notification {
  return { id: String(r.id), type: String(r.type) as NotificationType, title: String(r.title), message: String(r.message), scheduleId: r.schedule_id ? String(r.schedule_id) : undefined, read: Boolean(r.read), createdAt: String(r.created_at) };
}
function rowToComment(r: Record<string, unknown>): Comment {
  return { id: String(r.id), scheduleId: String(r.schedule_id), authorName: String(r.author_name), content: String(r.content), createdAt: String(r.created_at) };
}
function mapRole(role: string): User["role"] {
  // admin 은 이제 독립 역할로 유지 (대표와 별도)
  if (role === "manager") return "field";
  return role as User["role"];
}
function rowToUser(r: Record<string, unknown>): User {
  return { id: String(r.id), username: String(r.username), password: String(r.password), name: String(r.name), phone: String(r.phone || ""), address: String(r.address || ""), residentNumber: String(r.resident_number || ""), businessLicenseFile: String(r.business_license_file || ""), branch: String(r.branch || ""), role: mapRole(String(r.role)), status: String(r.status) as User["status"], createdAt: String(r.created_at) };
}
function rowToSettlement(r: Record<string, unknown>): Settlement {
  return { id: String(r.id), scheduleId: String(r.schedule_id), quote: Number(r.quote), deposit: Number(r.deposit), balance: Number(r.balance), extraCharge: Number(r.extra_charge), subtotal: Number(r.subtotal), vat: Number(r.vat), totalAmount: Number(r.total_amount), paymentMethod: String(r.payment_method) as PaymentMethod, cashReceipt: Boolean(r.cash_receipt), bankInfo: String(r.bank_info), customerName: String(r.customer_name), customerPhone: String(r.customer_phone), note: String(r.note || ""), status: String(r.status) as "draft" | "completed", createdAt: String(r.created_at) };
}

// ===== Members =====
export async function getMembers(): Promise<Member[]> {
  const { data } = await supabase.from("members").select("*").order("name");
  return (data || []).map(rowToMember);
}

export async function getMember(id: string): Promise<Member | undefined> {
  const { data } = await supabase.from("members").select("*").eq("id", id).single();
  return data ? rowToMember(data) : undefined;
}

export async function addMember(input: Omit<Member, "id" | "color">): Promise<Member> {
  const { data: existing } = await supabase.from("members").select("id");
  const color = MEMBER_COLORS[(existing?.length || 0) % MEMBER_COLORS.length];
  const { data } = await supabase.from("members").insert({ name: input.name, phone: input.phone || "", available_days: input.availableDays, active: input.active, color }).select().single();
  return rowToMember(data!);
}

export async function updateMember(id: string, input: Partial<Member>): Promise<Member | null> {
  const update: Record<string, unknown> = {};
  if (input.name !== undefined) update.name = input.name;
  if (input.phone !== undefined) update.phone = input.phone;
  if (input.availableDays !== undefined) update.available_days = input.availableDays;
  if (input.active !== undefined) update.active = input.active;
  if (input.color !== undefined) update.color = input.color;
  if (input.linkedUsername !== undefined) update.linked_username = input.linkedUsername;
  const { data } = await supabase.from("members").update(update).eq("id", id).select().single();
  return data ? rowToMember(data) : null;
}

export async function deleteMember(id: string): Promise<boolean> {
  const { error } = await supabase.from("members").delete().eq("id", id);
  return !error;
}

// ===== 안정 페이지네이션 =====
// Supabase 는 한 번에 최대 1000행 → 여러 페이지로 나눠 받는다.
// 정렬 키가 date 하나뿐이면 같은 날짜 행끼리 순서가 쿼리마다 달라져서, 페이지 경계에서
// 같은 일정이 두 번 오거나(달력 중복 표시) 아예 빠지는(일정 누락) 버그가 있었음.
// → id 를 마지막 정렬 키로 붙여 순서를 고정하고, 페이지는 병렬로 받아 로딩 시간도 단축.
// 한 페이지라도 실패하면 throw → API 500 → 클라이언트는 기존 데이터를 유지한다(부분 데이터로 덮어쓰기 방지).
const PAGE_SIZE = 1000;
type PageResult = { data: Record<string, unknown>[] | null; error: { message: string } | null };
type OrderableQuery = {
  order: (column: string, opts: { ascending: boolean }) => OrderableQuery;
  range: (from: number, to: number) => PromiseLike<PageResult>;
};
async function fetchAllPaged(
  makeQuery: (countOnly: boolean) => unknown,
  orders: Array<[string, boolean]>,
): Promise<Record<string, unknown>[]> {
  const head = await (makeQuery(true) as PromiseLike<{ count: number | null; error: { message: string } | null }>);
  if (head.error) throw new Error(head.error.message);
  const fetchPage = (i: number) => {
    let q = makeQuery(false) as OrderableQuery;
    for (const [col, asc] of orders) q = q.order(col, { ascending: asc });
    q = q.order("id", { ascending: true });
    return q.range(i * PAGE_SIZE, i * PAGE_SIZE + PAGE_SIZE - 1);
  };
  // 개수 조회 직후 새 행이 들어올 수 있어 한 페이지 여유분까지 병렬 요청
  const pageCount = Math.floor((head.count ?? 0) / PAGE_SIZE) + 1;
  const pages = await Promise.all(Array.from({ length: pageCount }, (_, i) => fetchPage(i)));
  const rows: Record<string, unknown>[] = [];
  for (const p of pages) {
    if (p.error) throw new Error(p.error.message);
    rows.push(...(p.data || []));
  }
  // 그 사이 더 늘어나 마지막 페이지가 꽉 찼으면 이어서 순차로 받기
  let next = pageCount;
  let lastLen = pages[pages.length - 1]?.data?.length ?? 0;
  while (lastLen === PAGE_SIZE && next < 60) {
    const p = await fetchPage(next++);
    if (p.error) throw new Error(p.error.message);
    rows.push(...(p.data || []));
    lastLen = p.data?.length ?? 0;
  }
  // 최종 안전장치: id 중복 제거
  const seen = new Set<string>();
  return rows.filter((r) => {
    const id = String(r.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
const countOpt = (countOnly: boolean) => (countOnly ? { count: "exact" as const, head: true } : undefined);

// 목록 조회용 컬럼 — 예약 본문(note)은 뺀다. 본문이 달력 데이터의 56%(1.6MB)를 차지해
// 앱 시작·복귀가 느렸음. 본문은 일정을 열 때 getSchedule(id) 로 그 건만 받는다.
// (note 키가 아예 없으면 rowToSchedule 이 note=undefined 로 만들어 "아직 안 받음"을 표시)
const LIST_COLUMNS = "id,member_id,member_name,title,location,date,start_time,end_time,status,assigned_to,assigned_to_name,google_event_id,color,assigned_at,created_at";

// sort_order(같은 날 일정 순서) 컬럼은 마이그레이션 11 로 추가된다. 아직 없으면 빼고 조회해서
// 달력이 절대 깨지지 않게 한다. 있으면 한 번 확인 후 계속 포함, 없으면 1분마다 다시 확인.
let sortOrderColumnOk: boolean | null = null;
let sortOrderCheckedAt = 0;
async function listColumns(): Promise<string> {
  if (sortOrderColumnOk !== true && Date.now() - sortOrderCheckedAt > 60 * 1000) {
    const { error } = await supabase.from("schedules").select("sort_order").limit(1);
    if (!error) sortOrderColumnOk = true;
    else if (/sort_order/.test(error.message)) sortOrderColumnOk = false; // 컬럼 없음 확정
    sortOrderCheckedAt = Date.now(); // 일시적 오류면 null 유지 → 1분 뒤 재확인
  }
  return sortOrderColumnOk ? LIST_COLUMNS + ",sort_order" : LIST_COLUMNS;
}

// 같은 날 일정 순서 저장 — sort_order 만 바꾼다 (알림 없음, 다른 칸은 절대 안 건드림)
export async function reorderSchedules(items: Array<{ id: string; sortOrder: number }>): Promise<{ ok: boolean; error?: string }> {
  const clean = (items || [])
    .filter((it) => it && typeof it.id === "string" && it.id && Number.isFinite(it.sortOrder))
    .slice(0, 100);
  if (clean.length === 0) return { ok: true };
  const results = await Promise.all(
    clean.map((it) => supabase.from("schedules").update({ sort_order: Math.round(it.sortOrder) }).eq("id", it.id)),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) return { ok: false, error: failed.error.message };
  sortOrderColumnOk = true; // 저장 성공 = 컬럼 있음 → 목록 조회에 바로 포함 (순서가 원래대로 튀는 것 방지)
  return { ok: true };
}

// ===== Schedules =====
// lite=true(새 버전 앱)일 때만 본문 제외. 기본값은 본문 포함 — 앱을 재시작 안 해 옛 화면 코드가 도는
// 폰은 "본문 따로 받기" 기능이 없어서, 본문 없는 목록을 주면 빈칸으로 보이고 그대로 저장될 위험이 있음.
async function columnsFor(lite: boolean): Promise<string> {
  return lite ? listColumns() : "*";
}

export async function getSchedules(lite = false): Promise<Schedule[]> {
  const cols = await columnsFor(lite);
  const rows = await fetchAllPaged(
    (c) => supabase.from("schedules").select(cols, countOpt(c)).neq("status", "deleted"),
    [["date", true]],
  );
  return rows.map(rowToSchedule);
}

// 특정 시각 이후 등록된 일정 (영업 등록 통계용 — 청소 날짜와 무관하게 접수 시점 기준)
export async function getSchedulesCreatedSince(sinceIso: string): Promise<Schedule[]> {
  const cols = await listColumns();
  const rows = await fetchAllPaged(
    (c) => supabase.from("schedules").select(cols, countOpt(c))
      .gte("created_at", sinceIso).neq("status", "deleted"),
    [["created_at", true]],
  );
  return rows.map(rowToSchedule);
}

export async function getSchedule(id: string): Promise<Schedule | undefined> {
  const { data } = await supabase.from("schedules").select("*").eq("id", id).single();
  return data ? rowToSchedule(data) : undefined;
}

export async function getSchedulesByRange(start: string, end: string, lite = false): Promise<Schedule[]> {
  const cols = await columnsFor(lite);
  // 배정된 일정만 (unassigned, deleted 제외)
  const rows = await fetchAllPaged(
    (c) => supabase.from("schedules").select(cols, countOpt(c))
      .gte("date", start).lte("date", end)
      .not("status", "in", '("deleted","unassigned")'),
    [["date", true]],
  );
  return rows.map(rowToSchedule);
}

export async function getUnassignedSchedules(lite = false): Promise<Schedule[]> {
  const cols = await columnsFor(lite);
  // 자동 페이지네이션
  // status='unassigned' 뿐 아니라 member_name='미배정' 도 포함한다.
  // (담당=미배정 인데 status 가 confirmed 로 남은 "고아" 일정이 배정탭에서 누락되던 버그 방지)
  const rows = await fetchAllPaged(
    (c) => supabase.from("schedules").select(cols, countOpt(c))
      .or("status.eq.unassigned,member_name.eq.미배정")
      .neq("status", "deleted"),
    [["date", true]],
  );
  return rows.map(rowToSchedule);
}

// PostgREST 필터 값 — 쉼표·괄호가 섞여도 문법이 깨지지 않게 큰따옴표로 감싼다.
// 값 안의 큰따옴표·역슬래시는 따옴표 문법을 깨뜨리므로 제거(일정 검색에서 의미 없는 문자).
function pgQuoted(value: string): string {
  return `"${value.replace(/["\\]/g, "")}"`;
}

export type SearchScope = { uid?: string; names?: string[] };

export async function searchSchedules(query: string, includeDeleted = false, offset = 0, scope?: SearchScope): Promise<Schedule[]> {
  // offset 페이지네이션 — 검색 결과 50건 제한을 "더보기" 로 이어서 불러올 수 있게.
  // date 동률일 때 페이지 경계에서 중복/누락 안 생기도록 id 보조 정렬 추가.
  const pattern = pgQuoted(`%${query}%`);
  let q = supabase.from("schedules").select("*")
    .or(`title.ilike.${pattern},note.ilike.${pattern},member_name.ilike.${pattern}`);
  // 현장팀은 본인(+추가 열람 허용) 일정 안에서만 검색.
  // 예전엔 전체 상위 50건을 받아 앱에서 본인 것만 걸러서, 본인 일정이 50건 밖에 있으면
  // "검색 결과 없음"이나 몇 건만 뜨던 문제가 있었음.
  if (scope) {
    const conds: string[] = [];
    if (scope.uid) conds.push(`assigned_to.eq.${pgQuoted(scope.uid)}`);
    const names = (scope.names || []).map((n) => n.trim()).filter(Boolean);
    if (names.length > 0) {
      const list = `(${names.map(pgQuoted).join(",")})`;
      conds.push(`member_name.in.${list}`, `assigned_to_name.in.${list}`);
    }
    if (conds.length > 0) q = q.or(conds.join(","));
  }
  // includeDeleted=false 면 휴지통(deleted) 제외 — 기본 동작
  if (!includeDeleted) q = q.neq("status", "deleted");
  const { data, error } = await q
    .order("date", { ascending: false })
    .order("id", { ascending: true })
    .range(offset, offset + 49);
  if (error) throw new Error(error.message);
  return (data || []).map(rowToSchedule);
}

export async function addSchedule(input: Omit<Schedule, "id" | "status">): Promise<{ schedule?: Schedule; error?: string }> {
  // 담당자 없이 등록되면(=미배정) status 를 'unassigned' 로 저장해야 배정탭에 뜬다.
  // 담당자가 있으면 'confirmed'. (confirmed + 미배정 "고아" 일정 생성 방지)
  const memberName = input.memberName || "미배정";
  const status = memberName === "미배정" && !input.assignedTo ? "unassigned" : "confirmed";
  const row: Record<string, unknown> = {
    member_id: input.memberId || "", member_name: memberName, title: input.title, location: input.location || "", date: input.date, start_time: input.startTime, end_time: input.endTime, status, google_event_id: input.googleEventId || null, note: sanitizeNote(input.note),
  };
  if (input.assignedTo) row.assigned_to = input.assignedTo;
  if (input.assignedToName) row.assigned_to_name = input.assignedToName;
  const { data, error } = await supabase.from("schedules").insert(row).select().single();
  if (error || !data) { console.error("[addSchedule] 실패:", error); return { error: error?.message || "insert failed" }; }
  return { schedule: rowToSchedule(data) };
}

// 예약금 받은 계좌(법인/일반) 저장 — 다른 저장을 절대 막지 않도록 항상 따로 저장한다.
// deposit_account 컬럼이 아직 없으면(DB 설정 전) false 를 돌려주고 나머지는 그대로 진행.
export async function setDepositAccount(id: string, value: "corp" | "personal" | null): Promise<boolean> {
  const { error } = await supabase.from("schedules").update({ deposit_account: value }).eq("id", id);
  if (error) console.warn("[depositAccount] 저장 안 됨:", error.message);
  return !error;
}

// 같은 탭에서 동시 insert 되는 TOCTOU 방어 — key 는 googleEventId 또는 title|date
const pendingInserts = new Set<string>();

export async function addUnassignedSchedule(input: Omit<Schedule, "id" | "status" | "memberId" | "memberName">): Promise<Schedule | null> {
  const key = input.googleEventId || `${input.title}|${input.date}`;
  if (pendingInserts.has(key)) return null;
  pendingInserts.add(key);
  try {
    // 중복 체크 1: googleEventId (휴지통 제외 — 삭제된 건이 재등록을 막으면 안 됨)
    if (input.googleEventId) {
      const { data: existing } = await supabase.from("schedules").select("id").eq("google_event_id", input.googleEventId).neq("status", "deleted").limit(1);
      if (existing && existing.length > 0) return null;
    }
    // 중복 체크 2: 같은 제목+날짜 (휴지통 제외)
    // 이전엔 휴지통 건까지 중복으로 잡아서, 삭제했다가 다시 저장하면 조용히 무시되는 버그 있었음.
    const { data: dup } = await supabase.from("schedules").select("id").eq("title", input.title).eq("date", input.date).neq("status", "deleted").limit(1);
    if (dup && dup.length > 0) return null;
    const { data, error } = await supabase.from("schedules").insert({
      member_id: "", member_name: "미배정", title: input.title, location: input.location || "", date: input.date, start_time: input.startTime, end_time: input.endTime, status: "unassigned", google_event_id: input.googleEventId || null, note: sanitizeNote(input.note),
    }).select().single();
    if (error || !data) return null;
    const created = rowToSchedule(data);
    // 영업탭에서 고른 예약금 계좌 — 일정 저장과 별도로 기록 (실패해도 일정은 이미 저장됨)
    if (input.depositAccount === "corp" || input.depositAccount === "personal") {
      if (await setDepositAccount(created.id, input.depositAccount)) created.depositAccount = input.depositAccount;
    }
    return created;
  } finally {
    pendingInserts.delete(key);
  }
}

// 전체 일정 삭제 (관리자용)
export async function deleteAllSchedules(): Promise<number> {
  const { data } = await supabase.from("schedules").select("id");
  const count = data?.length || 0;
  // Supabase는 조건 없는 delete 불가 → gte로 모든 행 매칭
  await supabase.from("schedules").delete().gte("id", "00000000-0000-0000-0000-000000000000");
  return count;
}

// 소프트 삭제 (휴지통)
export async function softDeleteSchedule(id: string): Promise<Schedule | null> {
  const { data } = await supabase.from("schedules").update({ status: "deleted" }).eq("id", id).select().single();
  if (!data) return null;
  // 삭제 시각 기록 — 휴지통 최근삭제순 정렬용. deleted_at 컬럼이 아직 없어도 삭제 자체는 위에서 끝남.
  const nowIso = new Date().toISOString();
  const { error: tsErr } = await supabase.from("schedules").update({ deleted_at: nowIso }).eq("id", id);
  return rowToSchedule(tsErr ? data : { ...data, deleted_at: nowIso });
}

// 휴지통 목록
export async function getDeletedSchedules(): Promise<Schedule[]> {
  const rows = await fetchAllPaged(
    (c) => supabase.from("schedules").select("*", countOpt(c)).eq("status", "deleted"),
    [["date", false]],
  );
  // 휴지통은 "최근에 삭제한 순". 삭제 시각(deleted_at)이 기록된 건이 위로, 기록 시작 전에
  // 삭제돼 시각을 모르는 예전 건은 그 아래 날짜 최신순. (컬럼이 없어도 동작)
  const list = rows.map(rowToSchedule);
  return list.sort((a, b) => {
    const ta = a.deletedAt ? Date.parse(a.deletedAt) || 0 : 0;
    const tb = b.deletedAt ? Date.parse(b.deletedAt) || 0 : 0;
    if (ta !== tb) return tb - ta;
    return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
  });
}

// 휴지통에서 복원
export async function restoreSchedule(id: string): Promise<Schedule | null> {
  // 담당자 없는(미배정) 건은 unassigned 로 복원해야 배정탭에 뜬다.
  // 이전엔 무조건 confirmed 로 복원해서 미배정 건이 배정탭에서 안 보이는 고아가 됐음.
  const { data: before } = await supabase.from("schedules").select("member_name,assigned_to").eq("id", id).maybeSingle();
  const isUnassigned = !before || before.member_name === "미배정" || (!before.member_name && !before.assigned_to);
  const { data } = await supabase.from("schedules").update({ status: isUnassigned ? "unassigned" : "confirmed" }).eq("id", id).select().single();
  if (!data) return null;
  // 복원되면 삭제 시각 초기화 (best-effort — 컬럼 없으면 무시)
  await supabase.from("schedules").update({ deleted_at: null }).eq("id", id);
  return rowToSchedule({ ...data, deleted_at: null });
}

// 휴지통 비우기
export async function emptyTrash(): Promise<number> {
  const { data } = await supabase.from("schedules").select("id").eq("status", "deleted").range(0, 9999);
  const count = data?.length || 0;
  if (count > 0) {
    const ids = data!.map((r: { id: string }) => r.id);
    await supabase.from("schedules").delete().in("id", ids);
  }
  return count;
}

export async function assignSchedule(scheduleId: string, memberId: string, memberName: string): Promise<Schedule | null> {
  const { data } = await supabase.from("schedules").update({
    assigned_to: memberId, assigned_to_name: memberName, member_id: memberId, member_name: memberName, status: "confirmed",
  }).eq("id", scheduleId).select().single();
  if (!data) return null;
  // 배정 시각 기록 — 별도 best-effort 업데이트. assigned_at 컬럼이 아직 없어도
  // 배정 자체는 위에서 이미 성공했으므로 여기 실패는 조용히 무시 (배정은 절대 안 깨지게).
  const nowIso = new Date().toISOString();
  const { error: tsErr } = await supabase.from("schedules").update({ assigned_at: nowIso }).eq("id", scheduleId);
  return rowToSchedule(tsErr ? data : { ...data, assigned_at: nowIso });
}

// 담당 바꾸기 (이미 배정된 일정) — 배정과 같은 칸만 바꾸고 상태(완료 등)는 그대로 둔다.
export async function reassignSchedule(scheduleId: string, memberId: string, memberName: string): Promise<Schedule | null> {
  const { data } = await supabase.from("schedules").update({
    assigned_to: memberId, assigned_to_name: memberName, member_id: memberId, member_name: memberName,
  }).eq("id", scheduleId).select().single();
  if (!data) return null;
  // 새 담당 기준 배정 시각 (best-effort — assignSchedule 과 같음)
  const nowIso = new Date().toISOString();
  const { error: tsErr } = await supabase.from("schedules").update({ assigned_at: nowIso }).eq("id", scheduleId);
  return rowToSchedule(tsErr ? data : { ...data, assigned_at: nowIso });
}

export async function unassignSchedule(scheduleId: string): Promise<Schedule | null> {
  const { data } = await supabase.from("schedules").update({
    assigned_to: null, assigned_to_name: null, member_id: "", member_name: "미배정", status: "unassigned",
  }).eq("id", scheduleId).select().single();
  if (!data) return null;
  // 반환 표시 — 배정 시각(assigned_at)은 지우지 않고 남겨둔다: '미배정 + 배정 시각 있음' = 반환된 일정 → 상세에 '교환요청'.
  // (배정 시각이 없던 옛 일정이면 지금 시각을 넣어 표시. 다시 배정하면 새 시각으로 바뀜. 미배정일 땐 배정 시각 칩이 안 보임)
  if (!data.assigned_at) {
    const nowIso = new Date().toISOString();
    const { error } = await supabase.from("schedules").update({ assigned_at: nowIso }).eq("id", scheduleId);
    if (!error) return rowToSchedule({ ...data, assigned_at: nowIso });
  }
  return rowToSchedule(data);
}

// noteCleared — 상세 화면에서 본문을 받아 보여 준 뒤 사람이 직접 전부 지우고 저장했다는 표시 (아래 '빈 값 덮어쓰기 차단'을 이때만 풂)
export async function updateSchedule(id: string, input: Partial<Schedule> & { noteCleared?: boolean }): Promise<Schedule | null> {
  // 예약금 계좌는 따로 저장 — 컬럼이 아직 없어도 제목·본문 등 나머지 저장은 그대로 되게
  if (input.depositAccount !== undefined) {
    const v = input.depositAccount === "corp" || input.depositAccount === "personal" ? input.depositAccount : null;
    await setDepositAccount(id, v);
  }
  const update: Record<string, unknown> = {};
  if (input.memberId !== undefined) update.member_id = input.memberId;
  if (input.memberName !== undefined) update.member_name = input.memberName;
  if (input.title !== undefined) update.title = input.title;
  if (input.location !== undefined) update.location = input.location;
  if (input.date !== undefined) update.date = input.date;
  if (input.startTime !== undefined) update.start_time = input.startTime;
  if (input.endTime !== undefined) update.end_time = input.endTime;
  if (input.status !== undefined) update.status = input.status;
  if (input.assignedTo !== undefined) update.assigned_to = input.assignedTo;
  if (input.assignedToName !== undefined) update.assigned_to_name = input.assignedToName;
  if (input.note !== undefined) {
    const incoming = sanitizeNote(input.note);
    if (incoming.trim()) {
      update.note = incoming;
    } else if (input.noteCleared === true) {
      // 사람이 직접 지운 것 — 지움 (대표님 2026-12-30 "내용 삭제하고 저장 누르는데 내용 삭제가 안된다").
      // 이 표시는 상세 화면이 본문을 받은 뒤 전부 지우고 저장할 때만 옴 (ScheduleDetail noteWiped — 저장 전에 한 번 물음).
      // 표시 없이 오는 빈 값은 아래에서 그대로 막힘.
      update.note = "";
    } else {
      // 데이터 보호: 기존 본문(예약 내용)이 있는데 빈 값으로 덮어쓰려는 요청은 무시한다.
      // 목록 조회에서 본문을 빼고 받기 때문에, 본문을 못 받은 화면이 실수로 빈 값을 보내도
      // 예약 내용이 지워지지 않게 하는 최종 안전장치.
      const { data: cur } = await supabase.from("schedules").select("note").eq("id", id).maybeSingle();
      if (cur?.note && String(cur.note).trim()) {
        console.warn("[updateSchedule] 본문 빈 값 덮어쓰기 차단:", id);
      } else {
        update.note = incoming;
      }
    }
  }
  if (input.color !== undefined) update.color = input.color;
  if (Object.keys(update).length === 0) return (await getSchedule(id)) ?? null; // 바꿀 게 없으면 현재 값 반환
  const { data, error } = await supabase.from("schedules").update(update).eq("id", id).select().single();
  if (error) console.error("[updateSchedule] supabase error:", error);
  return data ? rowToSchedule(data) : null;
}

export async function deleteSchedule(id: string): Promise<boolean> {
  const { error } = await supabase.from("schedules").delete().eq("id", id);
  return !error;
}

// ===== Swap Requests =====
export async function getSwapRequests(): Promise<SwapRequest[]> {
  // 자동 페이지네이션
  const all: SwapRequest[] = [];
  const pageSize = 1000;
  for (let offset = 0; offset < 50000; offset += pageSize) {
    const { data, error } = await supabase.from("swap_requests").select("*").order("created_at", { ascending: false }).range(offset, offset + pageSize - 1);
    if (error || !data) break;
    all.push(...data.map(rowToSwapRequest));
    if (data.length < pageSize) break;
  }
  return all;
}

export async function addSwapRequest(fromScheduleId: string, toScheduleId: string): Promise<SwapRequest | null> {
  const from = await supabase.from("schedules").select("member_id").eq("id", fromScheduleId).single();
  const to = await supabase.from("schedules").select("member_id").eq("id", toScheduleId).single();
  if (!from.data || !to.data) return null;
  const { data } = await supabase.from("swap_requests").insert({
    from_schedule_id: fromScheduleId, to_schedule_id: toScheduleId, from_member_id: String(from.data.member_id), to_member_id: String(to.data.member_id), status: "pending",
  }).select().single();
  return data ? rowToSwapRequest(data) : null;
}

export async function approveSwap(swapId: string): Promise<boolean> {
  const { data: req } = await supabase.from("swap_requests").select("*").eq("id", swapId).eq("status", "pending").single();
  if (!req) return false;
  const { data: fromS } = await supabase.from("schedules").select("*").eq("id", req.from_schedule_id).single();
  const { data: toS } = await supabase.from("schedules").select("*").eq("id", req.to_schedule_id).single();
  if (!fromS || !toS) return false;
  await supabase.from("schedules").update({ member_id: toS.member_id, member_name: toS.member_name }).eq("id", req.from_schedule_id);
  await supabase.from("schedules").update({ member_id: fromS.member_id, member_name: fromS.member_name }).eq("id", req.to_schedule_id);
  await supabase.from("swap_requests").update({ status: "approved" }).eq("id", swapId);
  return true;
}

export async function rejectSwap(swapId: string): Promise<boolean> {
  const { error } = await supabase.from("swap_requests").update({ status: "rejected" }).eq("id", swapId).eq("status", "pending");
  return !error;
}

// ===== Notifications =====
// 최근 300건만 조회. 예전엔 전체(수만 건)를 페이지네이션으로 다 긁어와서
// /api/notifications 가 504 타임아웃 + 대용량 전송 + 재시도 폭주를 유발했음.
// 클라이언트는 최근 알림만 필요하므로(오래된 건 패널에서 안 봄) 상한을 둔다.
// 알림 보관 기간 — 이 기간이 지나면 화면에서 빠지고, 매일 크론이 DB 에서도 지운다.
// (하루 약 170건씩 쌓여 확인 안 하면 수백 건이 되던 문제. 전체공지는 공지 탭 기록으로 영구 보관)
export const NOTIFICATION_RETENTION_DAYS = 3;
// 보관 기간 안의 알림은 전부 내려준다. 예전엔 "최근 300건"만 줘서, 알림이 많은 날엔
// 현장팀장 본인 알림이 300건 밖으로 밀려 안 보이는 문제가 있었음. 1000건은 비정상 폭증 대비 상한.
const NOTIFICATION_FETCH_LIMIT = 1000;
export async function getNotifications(): Promise<Notification[]> {
  const since = new Date(Date.now() - NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(NOTIFICATION_FETCH_LIMIT);
  if (error || !data) return [];
  return data.map(rowToNotification);
}

// 오래된 알림 자동 정리 — 보관기간(NOTIFICATION_RETENTION_DAYS) 지난 알림 삭제, 전체공지 제외 (매일 크론에서 호출).
// 알림 수만 건 누적 시 조회가 무거워지는 것 방지. notifications 테이블만 건드림.
export async function purgeOldNotifications(days = NOTIFICATION_RETENTION_DAYS): Promise<number> {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  // 전체공지(system_notice)는 절대 지우지 않는다 — 같은 테이블에 저장되고 공지 탭이 이 기록을 보여줌.
  const { data, error } = await supabase
    .from("notifications")
    .delete()
    .lt("created_at", cutoff)
    .neq("type", "system_notice")
    .select("id");
  if (error) { console.error("[purgeOldNotifications]", error.message); return 0; }
  return data?.length || 0;
}

export async function getUnreadCount(): Promise<number> {
  const { count } = await supabase.from("notifications").select("*", { count: "exact", head: true }).eq("read", false);
  return count || 0;
}

export async function addNotification(type: NotificationType, title: string, message: string, scheduleId?: string, targetNames?: string[], targetRoles?: string[]): Promise<Notification> {
  const { data, error } = await supabase.from("notifications").insert({ type, title, message, schedule_id: scheduleId, read: false }).select().single();
  if (error || !data) {
    console.error("[Notify] DB insert 실패:", { type, title, error });
    throw new Error(`notification insert failed: ${error?.message || "no data"}`);
  }
  console.log("[Notify] 생성:", { id: data.id, type, title, targetRoles, targetNames });
  // 푸시 알림 - role/name 타겟을 user_id 로 합쳐 중복 제거 후 1회만 발송
  // (FCM tag 가 같으면 2번째 푸시는 소리 없이 덮어쓰기 → 이중 발송 시 안 울리던 버그 차단)
  try {
    const userIds = new Set<string>();
    if (targetRoles && targetRoles.length > 0) {
      const { data: u } = await supabase.from("users").select("id").in("role", targetRoles).eq("status", "approved");
      (u || []).forEach(r => userIds.add(String(r.id)));
    }
    if (targetNames && targetNames.length > 0) {
      const clean = targetNames.filter(n => n && n.trim() && n !== "미배정").map(n => n.trim());
      if (clean.length > 0) {
        const { data: u } = await supabase.from("users").select("id").eq("status", "approved").in("name", clean);
        (u || []).forEach(r => userIds.add(String(r.id)));
      }
    }
    if (userIds.size > 0) {
      const { sendPushToUsers } = await import("./push");
      await sendPushToUsers(Array.from(userIds), title, message, type);
    } else if (!targetRoles?.length && !targetNames?.length) {
      // 타겟 미지정 시 레거시 메시지 매칭
      const { sendPushToMentioned } = await import("./push");
      await sendPushToMentioned(title, message, type);
    }
  } catch (e) { console.error("[Push] 발송 실패:", e); }
  return rowToNotification(data!);
}

export async function markNotificationRead(id: string): Promise<boolean> {
  const { error } = await supabase.from("notifications").update({ read: true }).eq("id", id);
  return !error;
}

export async function markAllNotificationsRead(): Promise<void> {
  await supabase.from("notifications").update({ read: true }).eq("read", false);
}

// 전체공지(system_notice)는 제외 — 공지는 공지 탭의 deleteSystemNotice 로만 지운다.
export async function deleteAllNotifications(): Promise<number> {
  const { data } = await supabase.from("notifications").select("id").neq("type", "system_notice").range(0, 9999);
  const count = data?.length || 0;
  if (count > 0) {
    await supabase.from("notifications").delete().gte("id", "00000000-0000-0000-0000-000000000000").neq("type", "system_notice");
  }
  return count;
}

export async function deleteNotificationsByIds(ids: string[]): Promise<number> {
  if (!ids || ids.length === 0) return 0;
  await supabase.from("notifications").delete().in("id", ids).neq("type", "system_notice"); // 공지 제외
  return ids.length;
}

// 전체 공지 (대표/admin 전용): 모든 사용자에게 in-app 알림 + 푸시 전송
export async function createSystemNotice(title: string, message: string): Promise<Notification> {
  const { data } = await supabase.from("notifications").insert({ type: "system_notice", title, message, read: false }).select().single();
  try {
    const { sendPushToAll } = await import("./push");
    sendPushToAll(title, message, "system_notice").catch(() => {});
  } catch { /* push 모듈 로드 실패 무시 */ }
  return rowToNotification(data!);
}

export async function getSystemNotices(): Promise<Notification[]> {
  const { data } = await supabase.from("notifications").select("*").eq("type", "system_notice").order("created_at", { ascending: false }).limit(50);
  return (data || []).map(rowToNotification);
}

export async function deleteSystemNotice(id: string): Promise<boolean> {
  const { error } = await supabase.from("notifications").delete().eq("id", id).eq("type", "system_notice");
  return !error;
}

// ===== 해피콜 리마인더 =====
// 일정 2일 전(모레 일정) 오전 9시(크론)에 해피콜 알림. 2026-12-01 까지는 1일 전(내일 일정)이었음.
// 내일 일정도 같이 보는 이유: 2일 전 9시 이후에 잡힌 일정(전체의 약 1할)도 예전처럼 1일 전엔 알림이 가게.
// 한 일정당 알림은 한 번 — 이미 해피콜 알림이 있는 일정은 건너뜀(알림 보관 3일 > 2일이라 그 사이 안 지워짐).
const HAPPY_CALL_DAYS_AHEAD = [1, 2];
const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];

// 한국 날짜 'YYYY-MM-DD' (오늘 + offset일). 서버(UTC)에서 몇 시에 돌든 한국 날짜 기준.
function kstDateStr(offsetDays: number): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000 + offsetDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// 해피콜 대상 일정 — 내일·모레, 휴지통(삭제) 일정 제외. 날짜·시간순.
async function getHappyCallTargetSchedules(cols: string): Promise<Record<string, unknown>[]> {
  const dates = HAPPY_CALL_DAYS_AHEAD.map(kstDateStr);
  const { data } = await supabase.from("schedules").select(cols).in("date", dates).neq("status", "deleted")
    .order("date").order("start_time");
  return (data || []) as unknown as Record<string, unknown>[];
}

// 이 일정에 해피콜 알림(또는 마커)이 이미 있나 — 보내기 직전에 일정마다 확인
// (한꺼번에 미리 조회하면 크론이 겹쳐 돌 때 같은 알림이 두 번 나갈 수 있어서 일부러 하나씩)
async function hasHappyCallReminder(scheduleId: string): Promise<boolean> {
  const { data } = await supabase.from("notifications").select("id").eq("type", "happy_call_reminder").eq("schedule_id", scheduleId).limit(1);
  return !!data && data.length > 0;
}

// 구버전 배포가 돌더라도 재생성 못하게, 해피콜 대상 일정(내일·모레)에 대해
// 푸시 없이 happy_call_reminder 마커만 미리 생성 (이미 있으면 스킵)
export async function prefillHappyCallMarkers(): Promise<number> {
  const targets = await getHappyCallTargetSchedules("id");
  let created = 0;
  for (const s of targets) {
    if (!(await hasHappyCallReminder(String(s.id)))) {
      await supabase.from("notifications").insert({
        type: "happy_call_reminder",
        title: "해피콜 요청",
        message: "[자동 생성 마커]",
        schedule_id: String(s.id),
        read: true,
      });
      created++;
    }
  }
  return created;
}

// 일정 제목에서 고객 이름 추출 — 해피콜 메시지용
// 예: 'U지혜/김성훈/경기의정부시/신대원 [1/1]/입주청소' → '김성훈'
//     'U오전/성원/박정원/인천/윤정(민서)' → '박정원' (영업사원이 시간 키워드면 한 칸 더 skip)
//     'U거주/지혜/이현주/광주/거주/대원' → '이현주'
function extractCustomerFromTitle(title: string): string {
  if (!title) return "";
  const cleaned = title.replace(/^\[.+?\]\s*/, "").trim();
  const parts = cleaned.split("/").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return "";
  // 첫 토큰: 'U지혜', 'A기수', 'U오전' 등 (영업사원 식별자) — 보통 skip
  // 단, prefix 떼고 시간/서비스 키워드면 두 번째도 skip
  const first = parts[0];
  const stripped = first.replace(/^[AUTZ]/, "").trim();
  const timeOrSvcKeywords = ["오전", "오후", "시무", "사이", "거주", "입주", "인테리어", "새집"];
  const customerIdx = timeOrSvcKeywords.includes(stripped) ? 2 : 1;
  // 이후 토큰 중 한글 2~4글자 이름 후보 찾기
  const skipWords = new Set([...timeOrSvcKeywords, "미입금", "휴무", "마감", "보류", "예완", "관리자"]);
  for (let i = customerIdx; i < parts.length; i++) {
    let p = parts[i];
    p = p.replace(/\s*\[\d+\/\d+\]\s*/g, "").trim(); // [1/1] 같은 인덱스 제거
    if (!p) continue;
    if (skipWords.has(p)) continue;
    const noParen = p.replace(/\([^)]*\)/g, "").trim(); // 괄호 안 보조 표기 제거
    if (/^[가-힣]{2,4}$/.test(noParen)) return noParen;
  }
  return "";
}

// 'YYYY-MM-DD' → '모레(12/3 목)' / '내일(12/2 수)'
function happyCallDayLabel(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  const weekday = WEEKDAY_KO[new Date(`${date}T00:00:00Z`).getUTCDay()] || "";
  const rel = date === kstDateStr(1) ? "내일" : date === kstDateStr(2) ? "모레" : "";
  return `${rel}(${m}/${d}${weekday ? " " + weekday : ""})`;
}

export async function checkHappyCallReminders(): Promise<Notification[]> {
  const targets = await getHappyCallTargetSchedules("*");
  const newReminders: Notification[] = [];

  // 날짜순(내일 → 모레)이라 급한 내일 일정이 먼저 나감
  for (const s of targets) {
    if (!(await hasHappyCallReminder(String(s.id)))) {
      // 담당자(현장팀장)도 푸시 받게 — '미배정' 제외
      const memberName = s.member_name ? String(s.member_name).trim() : "";
      const targetNames = memberName && memberName !== "미배정" ? [memberName] : undefined;
      // 고객 이름 추출 (제목 기반). 추출 실패 시 fallback 으로 settlement 의 customer_name 조회.
      let customer = extractCustomerFromTitle(String(s.title || ""));
      if (!customer) {
        const { data: stl } = await supabase.from("settlements").select("customer_name").eq("schedule_id", String(s.id)).maybeSingle();
        if (stl?.customer_name) customer = String(stl.customer_name).trim();
      }
      const customerPart = customer ? `고객 ${customer}님` : "고객님";
      const memberPart = memberName && memberName !== "미배정" ? ` (담당: ${memberName})` : "";
      const n = await addNotification(
        "happy_call_reminder",
        "해피콜 요청",
        `${happyCallDayLabel(String(s.date))} ${s.start_time} "${s.title}" 일정 — ${customerPart}에게 해피콜을 진행해주세요.${memberPart}`,
        String(s.id),
        targetNames,
        ["ceo", "admin", "scheduler"]
      );
      newReminders.push(n);
    }
  }
  return newReminders;
}

// ===== Comments =====
export async function getCommentsBySchedule(scheduleId: string): Promise<Comment[]> {
  const { data } = await supabase.from("comments").select("*").eq("schedule_id", scheduleId).order("created_at");
  return (data || []).map(rowToComment);
}

export async function addComment(scheduleId: string, authorName: string, content: string): Promise<Comment> {
  const { data } = await supabase.from("comments").insert({ schedule_id: scheduleId, author_name: authorName, content }).select().single();
  return rowToComment(data!);
}

export async function deleteComment(id: string): Promise<boolean> {
  const { error } = await supabase.from("comments").delete().eq("id", id);
  return !error;
}

// ===== Users =====
export async function getUsers(): Promise<User[]> {
  const { data } = await supabase.from("users").select("*").eq("status", "approved").order("created_at");
  return (data || []).map(rowToUser);
}

export async function getUser(id: string): Promise<User | undefined> {
  const { data } = await supabase.from("users").select("*").eq("id", id).single();
  return data ? rowToUser(data) : undefined;
}

// 가입 신청 때 아이디 중복 확인용. 탈퇴 처리된 계정의 아이디도 '사용 중'으로 봄 —
// 같은 아이디로 새로 가입하면 나중에 복원할 때 아이디가 겹쳐 로그인이 꼬임 (복귀는 복원으로).
export async function getUserByUsername(username: string): Promise<User | undefined> {
  const lower = username.toLowerCase();
  const { data } = await supabase.from("users").select("*").ilike("username", lower).in("status", ["approved", "pending", "withdrawn"]).single();
  return data ? rowToUser(data) : undefined;
}

export async function getPendingUsers(): Promise<User[]> {
  const { data } = await supabase.from("users").select("*").eq("status", "pending");
  return (data || []).map(rowToUser);
}

export async function registerUser(input: { username: string; password: string; name: string; phone: string; address: string; residentNumber: string; businessLicenseFile: string; branch: string }): Promise<User> {
  // 거절/삭제된 동일 아이디 레코드 삭제 (재가입 허용)
  await supabase.from("users").delete().ilike("username", input.username.toLowerCase()).eq("status", "rejected");

  const insertData: Record<string, unknown> = {
    username: input.username.toLowerCase(), password: input.password, name: input.name, phone: input.phone, address: input.address, resident_number: input.residentNumber, business_license_file: input.businessLicenseFile, role: "pending", status: "pending",
  };
  if (input.branch) insertData.branch = input.branch;
  const { data, error } = await supabase.from("users").insert(insertData).select().single();
  if (error && error.message?.includes("branch")) {
    delete insertData.branch;
    const { data: d2, error: e2 } = await supabase.from("users").insert(insertData).select().single();
    if (e2 || !d2) throw new Error(e2?.message || "회원가입에 실패했습니다.");
    return rowToUser(d2);
  }
  if (error || !data) throw new Error(error?.message || "회원가입에 실패했습니다.");
  return rowToUser(data);
}

export async function approveUser(id: string): Promise<boolean> {
  // 유저 승인
  const { data: user } = await supabase.from("users").select("*").eq("id", id).single();
  if (!user) return false;
  const { error } = await supabase.from("users").update({ status: "approved", role: "field" }).eq("id", id);
  if (error) return false;

  // 팀원 목록에 자동 추가 (이미 있으면 스킵)
  const { data: existing } = await supabase.from("members").select("id").eq("linked_username", String(user.username)).limit(1);
  if (!existing || existing.length === 0) {
    const colors = ["#3B82F6", "#EF4444", "#10B981", "#F59E0B", "#8B5CF6", "#EC4899", "#06B6D4", "#F97316"];
    const { data: allMembers } = await supabase.from("members").select("id");
    const color = colors[(allMembers?.length || 0) % colors.length];
    await supabase.from("members").insert({
      name: String(user.name),
      phone: String(user.phone || ""),
      available_days: [1, 2, 3, 4, 5],
      active: true,
      color,
      linked_username: String(user.username),
    });
  }
  return true;
}

export async function rejectUser(id: string): Promise<boolean> {
  const { error } = await supabase.from("users").update({ status: "rejected" }).eq("id", id);
  return !error;
}

export async function changeUserRole(id: string, role: string): Promise<boolean> {
  const { error } = await supabase.from("users").update({ role }).eq("id", id);
  return !error;
}

export async function updateUserInfo(id: string, data: { address?: string; phone?: string; branch?: string }): Promise<boolean> {
  const update: Record<string, unknown> = {};
  if (data.address !== undefined) update.address = data.address;
  if (data.phone !== undefined) update.phone = data.phone;
  if (data.branch !== undefined) update.branch = data.branch;
  const { error } = await supabase.from("users").update(update).eq("id", id);
  return !error;
}

// 탈퇴 = 완전 삭제가 아니라 '탈퇴 처리'(status = withdrawn). 계정 줄은 그대로 남아 복원할 수 있다.
// (2026-12: 탈퇴시킨 팀장이 돌아왔는데 줄이 통째로 지워져 비밀번호·연락처·주민번호를 되살릴 원본이 없었음 — 되돌리지 말 것)
// 옛 버전 앱이 보내는 action:"delete" 도 이 함수로 오므로, 앱 버전과 상관없이 승인된 계정은 지워지지 않는다.
// 실제로 지우는 건 가입 신청 대기·거절 건뿐 — 조건을 DB 쿼리에 걸어, 조회가 실패해도 승인·탈퇴 계정은 못 지운다.
export async function deleteUser(id: string): Promise<boolean> {
  const { data: withdrawn, error: softError } = await supabase.from("users").update({ status: "withdrawn" }).eq("id", id).eq("status", "approved").select("id");
  if (softError) return false;
  if (withdrawn && withdrawn.length > 0) return true;
  const { error } = await supabase.from("users").delete().eq("id", id).in("status", ["pending", "rejected"]);
  return !error;
}

// 탈퇴 처리된 계정 목록 (대표·관리자 화면의 '탈퇴' 묶음)
export async function getWithdrawnUsers(): Promise<User[]> {
  const { data } = await supabase.from("users").select("*").eq("status", "withdrawn").order("name");
  return (data || []).map(rowToUser);
}

// ilike 는 _ 와 % 를 '아무 글자'로 읽음 — 아이디를 글자 그대로 비교할 때 사용
function likeExact(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

// 탈퇴 처리된 계정 복원 — 역할·비밀번호·연락처 등은 탈퇴 전 그대로, 상태만 되돌린다.
export async function restoreUser(id: string): Promise<{ ok: boolean; error?: string }> {
  const { data: target } = await supabase.from("users").select("username, status").eq("id", id).maybeSingle();
  if (!target) return { ok: false, error: "사용자를 찾을 수 없습니다" };
  if (target.status !== "withdrawn") return { ok: false, error: "탈퇴 처리된 계정이 아닙니다" };
  // 같은 아이디의 다른 계정이 살아 있으면 로그인이 둘 다 안 되므로 막음 (가입 단계에서 이미 막지만 한 번 더)
  const { data: dup, error: dupError } = await supabase.from("users").select("id").ilike("username", likeExact(String(target.username))).in("status", ["approved", "pending"]).neq("id", id).limit(1);
  if (dupError) return { ok: false, error: "복원 실패. 다시 시도해주세요." };
  if (dup && dup.length > 0) return { ok: false, error: "같은 아이디로 가입한 다른 계정이 있어 복원할 수 없습니다" };
  const { data, error } = await supabase.from("users").update({ status: "approved" }).eq("id", id).eq("status", "withdrawn").select("id");
  if (error || !data || data.length === 0) return { ok: false, error: "복원 실패. 다시 시도해주세요." };
  return { ok: true };
}

// 대표·관리자가 신상정보 창에서 고치는 비밀번호·주민번호.
// 앱에 비밀번호 찾기가 없어서, 비밀번호를 잊었거나 임시 비밀번호가 필요할 때 이게 유일한 재설정 경로.
export async function adminUpdateUser(id: string, data: { password?: string; residentNumber?: string }): Promise<boolean> {
  const update: Record<string, unknown> = {};
  if (data.password !== undefined) update.password = data.password;
  if (data.residentNumber !== undefined) update.resident_number = data.residentNumber;
  if (Object.keys(update).length === 0) return false;
  const { data: rows, error } = await supabase.from("users").update(update).eq("id", id).select("id");
  return !error && !!rows && rows.length > 0;
}

// 요청한 사람이 승인된 대표·관리자인지 (탈퇴 목록·복원·비밀번호 수정 권한 확인)
export async function isManagerUser(id: string): Promise<boolean> {
  if (!id) return false;
  const { data } = await supabase.from("users").select("role, status").eq("id", id).maybeSingle();
  return !!data && data.status === "approved" && (data.role === "ceo" || data.role === "admin");
}

// 로그인된 폰이 '내 계정을 아직 쓸 수 있나' 확인할 때 쓰는 계정 상태 (/api/auth action=check).
// 이 답을 보고 폰이 스스로 로그아웃하므로 틀리면 안 된다 (현장에서 일정이 안 보이게 됨):
//  - 조회가 실패했거나 애매하면 "unknown" → 앱은 아무것도 하지 않는다.
//  - "missing"(계정이 지워짐)은 계정 표가 정상으로 읽히는데 그 계정만 없을 때만.
//    표가 통째로 안 읽히는 상황(권한·장애·설정 오류)에 전 직원이 한꺼번에 로그아웃되지 않게, 승인된 계정이 하나라도 보이는지 같이 확인.
export type AccountState = "approved" | "pending" | "rejected" | "withdrawn" | "missing" | "unknown";
export async function getAccountState(id: string): Promise<AccountState> {
  const { data, error } = await supabase.from("users").select("id, status").eq("id", id).maybeSingle();
  if (error) return "unknown";
  if (data) {
    const status = String(data.status);
    return status === "approved" || status === "pending" || status === "rejected" || status === "withdrawn" ? status : "unknown";
  }
  const { data: anyApproved, error: probeError } = await supabase.from("users").select("id").eq("status", "approved").limit(1);
  if (probeError || !anyApproved || anyApproved.length === 0) return "unknown";
  return "missing";
}

export async function loginUser(username: string, password: string): Promise<User | null> {
  const lower = username.toLowerCase();
  const { data } = await supabase.from("users").select("*").ilike("username", lower).eq("password", password).eq("status", "approved").single();
  return data ? rowToUser(data) : null;
}

export async function findUserForLogin(username: string): Promise<User | undefined> {
  const lower = username.toLowerCase();
  const { data } = await supabase.from("users").select("*").ilike("username", lower).single();
  return data ? rowToUser(data) : undefined;
}

// ===== Checklist =====
const DEFAULT_CHECKLIST_TEMPLATE: ChecklistCategory[] = [
  { id: "cat1", name: "전체 천장", icon: "🔝", items: [
    { id: "c1-1", label: "환기디퓨저 오염/분진 확인", checked: false },
    { id: "c1-2", label: "조명 커버 벌레사체/분진상태 확인", checked: false },
    { id: "c1-3", label: "천장 몰딩 도배풀 확인", checked: false },
    { id: "c1-4", label: "천장 벽지 오염 얼룩 확인", checked: false },
    { id: "c1-5", label: "에어컨 오염상태", checked: false },
  ]},
  { id: "cat2", name: "전체 벽면", icon: "🧱", items: [
    { id: "c2-1", label: "인터폰/스위치 상단 오염상태", checked: false },
    { id: "c2-2", label: "벽지 오염 상태", checked: false },
    { id: "c2-3", label: "콘센트 오염 상태", checked: false },
    { id: "c2-4", label: "아트월 분진/먼지 오염 상태", checked: false },
  ]},
  { id: "cat3", name: "전체 바닥", icon: "🏠", items: [
    { id: "c3-1", label: "본드 얼룩 시공 오염 제거 여부", checked: false },
    { id: "c3-2", label: "걸레받이 오염상태", checked: false },
    { id: "c3-3", label: "방 모서리 오염 잔여물 상태", checked: false },
  ]},
  { id: "cat4", name: "자주 놓치는 곳", icon: "🔍", items: [
    { id: "c4-1", label: "베란다 빨래건조대", checked: false },
    { id: "c4-2", label: "변기 옆면 뒷면 오염도상태", checked: false },
    { id: "c4-3", label: "걸레받이 내부 오염상태", checked: false },
    { id: "c4-4", label: "서랍장 모서리 및 표면 먼지 상태", checked: false },
    { id: "c4-5", label: "전체 거울 얼룩 오염 상태", checked: false },
    { id: "c4-6", label: "타일 백시멘트 잔여물 상태", checked: false },
    { id: "c4-7", label: "줄눈 사이 오염도 상태", checked: false },
  ]},
];

export async function getChecklist(scheduleId: string): Promise<ScheduleChecklist> {
  const { data } = await supabase.from("checklists").select("*").eq("schedule_id", scheduleId).single();
  if (data) {
    return { id: String(data.id), scheduleId: String(data.schedule_id), categories: data.categories as ChecklistCategory[], completedCount: Number(data.completed_count), totalCount: Number(data.total_count), submittedAt: data.submitted_at ? String(data.submitted_at) : undefined };
  }
  // 새로 생성
  const categories = JSON.parse(JSON.stringify(DEFAULT_CHECKLIST_TEMPLATE));
  const totalCount = categories.reduce((sum: number, cat: ChecklistCategory) => sum + cat.items.length, 0);
  const { data: newRow } = await supabase.from("checklists").insert({ schedule_id: scheduleId, categories, completed_count: 0, total_count: totalCount }).select().single();
  return { id: String(newRow!.id), scheduleId, categories, completedCount: 0, totalCount, submittedAt: undefined };
}

export async function updateChecklistItem(scheduleId: string, itemId: string, checked: boolean): Promise<ScheduleChecklist | null> {
  const cl = await getChecklist(scheduleId);
  for (const cat of cl.categories) {
    const item = cat.items.find((i) => i.id === itemId);
    if (item) { item.checked = checked; break; }
  }
  cl.completedCount = cl.categories.reduce((sum, cat) => sum + cat.items.filter((i) => i.checked).length, 0);
  await supabase.from("checklists").update({ categories: cl.categories, completed_count: cl.completedCount }).eq("schedule_id", scheduleId);
  return cl;
}

// 모든 아이템을 동일 상태로 atomically 세팅 (전체선택/전체해제 race 방지)
// handleSelectAll 이 개별 토글을 수십 개 병렬 호출할 때 각 요청이 current state 를 읽고 덮어써
// 마지막 write 만 반영되던 버그 수정 — 이제 단일 쿼리로 일괄 처리.
export async function setAllChecklistItems(scheduleId: string, checked: boolean): Promise<ScheduleChecklist | null> {
  const cl = await getChecklist(scheduleId);
  cl.categories = cl.categories.map(cat => ({
    ...cat,
    items: cat.items.map(item => ({ ...item, checked }))
  }));
  cl.completedCount = checked ? cl.totalCount : 0;
  await supabase.from("checklists").update({ categories: cl.categories, completed_count: cl.completedCount }).eq("schedule_id", scheduleId);
  return cl;
}

// 검수 완료: submit 버튼은 progress 100% 에서만 활성화되므로 무조건 전체 체크로 최종 저장.
// 과거엔 handleSelectAll 의 개별 toggle 병렬 호출이 DB JSON read-modify-write race 로
// 1개만 살아남은 상태에서 submit 이 그걸 재조회해 그대로 UI 에 반영하던 버그 있었음.
// 이제 서버가 submit 시 **atomic 하게 전체true + submitted_at** 으로 덮어써
// 클라이언트 구 버전/race 와 무관하게 항상 올바른 최종 상태 보장.
export async function submitChecklist(scheduleId: string): Promise<ScheduleChecklist | null> {
  const now = new Date().toISOString();
  const cl = await getChecklist(scheduleId);
  const categories = cl.categories.map((cat) => ({
    ...cat,
    items: cat.items.map((item) => ({ ...item, checked: true })),
  }));
  await supabase.from("checklists").update({
    categories,
    completed_count: cl.totalCount,
    submitted_at: now,
  }).eq("schedule_id", scheduleId);
  return { ...cl, categories, completedCount: cl.totalCount, submittedAt: now };
}

// ===== Settlement =====
export async function getSettlement(scheduleId: string): Promise<Settlement | null> {
  const { data } = await supabase.from("settlements").select("*").eq("schedule_id", scheduleId).single();
  return data ? rowToSettlement(data) : null;
}

export async function createOrUpdateSettlement(scheduleId: string, input: {
  quote?: number; deposit?: number; extraCharge?: number;
  paymentMethod?: PaymentMethod; cashReceipt?: boolean;
  bankInfo?: string; customerName?: string; customerPhone?: string;
  note?: string; status?: "draft" | "completed";
}): Promise<Settlement> {
  let s = await getSettlement(scheduleId);
  if (!s) {
    const { data } = await supabase.from("settlements").insert({
      schedule_id: scheduleId, quote: 0, deposit: 0, balance: 0, extra_charge: 0, subtotal: 0, vat: 0, total_amount: 0, payment_method: "transfer", cash_receipt: false, bank_info: "우리은행 1005-504-852384 (주식회사 새집느낌)", customer_name: "", customer_phone: "", note: "", status: "draft",
    }).select().single();
    s = rowToSettlement(data!);
  }

  if (input.quote !== undefined) s.quote = input.quote;
  if (input.deposit !== undefined) s.deposit = input.deposit;
  if (input.extraCharge !== undefined) s.extraCharge = input.extraCharge;
  if (input.paymentMethod !== undefined) s.paymentMethod = input.paymentMethod;
  if (input.cashReceipt !== undefined) s.cashReceipt = input.cashReceipt;
  if (input.bankInfo !== undefined) s.bankInfo = input.bankInfo;
  if (input.customerName !== undefined) s.customerName = input.customerName;
  if (input.customerPhone !== undefined) s.customerPhone = input.customerPhone;
  if (input.note !== undefined) s.note = input.note;
  if (input.status !== undefined) s.status = input.status;

  s.balance = s.quote - s.deposit;
  s.subtotal = s.balance + s.extraCharge;
  s.vat = Math.round(s.subtotal * 0.1);
  s.totalAmount = s.subtotal + s.vat;

  await supabase.from("settlements").update({
    quote: s.quote, deposit: s.deposit, balance: s.balance, extra_charge: s.extraCharge, subtotal: s.subtotal, vat: s.vat, total_amount: s.totalAmount, payment_method: s.paymentMethod, cash_receipt: s.cashReceipt, bank_info: s.bankInfo, customer_name: s.customerName, customer_phone: s.customerPhone, note: s.note, status: s.status,
  }).eq("schedule_id", scheduleId);

  return s;
}
