import { Member, Schedule, SwapRequest } from "@/types";

const BASE = "";

// 안전한 fetch 래퍼 - 자동 재시도 (최대 3회, 1초 간격)
async function safeFetch(url: string, options?: RequestInit): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, options);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) {
      console.error(`API 오류 (${attempt + 1}/2) [${options?.method || "GET"} ${url}]:`, e);
      if (attempt < 1) await new Promise(r => setTimeout(r, 300));
      else throw e;
    }
  }
  throw new Error("unreachable");
}

async function safeJson<T>(url: string, fallback: T, options?: RequestInit): Promise<T> {
  try {
    const res = await safeFetch(url, options);
    return await res.json();
  } catch {
    return fallback;
  }
}

// 배경 새로고침용 — 실패하면 null. 호출부는 null 이면 기존 화면 데이터를 그대로 둔다.
// (빈 배열 fallback 으로 덮어쓰면 네트워크가 잠깐 끊길 때 목록이 통째로 사라졌다 돌아오는 깜빡임 발생)
async function safeJsonOrNull<T>(url: string, options?: RequestInit): Promise<T | null> {
  try {
    const res = await safeFetch(url, options);
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
export function fetchMembersOrNull() {
  return safeJsonOrNull<Member[]>(BASE + "/api/members");
}
export function fetchSwapRequestsOrNull() {
  return safeJsonOrNull<SwapRequest[]>(BASE + "/api/schedules/swap");
}
export function fetchNotificationsOrNull() {
  return safeJsonOrNull<{ notifications: import("@/types").Notification[]; unreadCount: number }>(BASE + "/api/notifications");
}
// fresh = true: 브라우저에 잠깐(10초~1분) 저장된 응답을 건너뛰고 새로 받음 — 탈퇴·복원 직후 옛 목록이 되돌아오지 않게.
export function fetchUsersOrNull(fresh = false) {
  return safeJsonOrNull<{ users: import("@/types").User[]; pendingUsers: import("@/types").User[] }>(BASE + "/api/users", fresh ? { cache: "reload" } : undefined);
}

// Members
export async function fetchMembers(): Promise<Member[]> {
  return safeJson(`${BASE}/api/members`, []);
}

export async function createMember(data: { name: string; phone?: string; availableDays?: number[] }): Promise<Member> {
  const res = await safeFetch(`${BASE}/api/members`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return res.json();
}

export async function updateMember(id: string, data: Partial<Member>): Promise<Member> {
  const res = await safeFetch(`${BASE}/api/members/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return res.json();
}

export async function deleteMember(id: string): Promise<void> {
  await safeFetch(`${BASE}/api/members/${id}`, { method: "DELETE" });
}

// Schedules
export async function fetchSchedules(start?: string, end?: string): Promise<Schedule[]> {
  // lite=1: 본문 뺀 가벼운 목록 (본문은 일정 열 때 fetchSchedule 로 받음)
  const params = start && end ? `?start=${start}&end=${end}&lite=1` : "?lite=1";
  return safeJson(`${BASE}/api/schedules${params}`, []);
}

// 배경 리로드 전용: 네트워크/HTTP 실패 시 null 반환 → 호출부가 기존 일정을 빈배열로
// 덮어쓰지 않게 함. 정상 응답이면 [] 도 그대로(진짜 빈 결과). 폰에서 신호 끊길 때
// 일정이 통째로 사라졌다 돌아오던 버그의 근본 방지.
export async function fetchSchedulesOrNull(start?: string, end?: string): Promise<Schedule[] | null> {
  // lite=1: 본문 뺀 가벼운 목록 (본문은 일정 열 때 fetchSchedule 로 받음)
  const params = start && end ? `?start=${start}&end=${end}&lite=1` : "?lite=1";
  try {
    const res = await safeFetch(`${BASE}/api/schedules${params}`);
    return await res.json();
  } catch {
    return null;
  }
}

export async function searchSchedules(
  query: string,
  includeDeleted = false,
  offset = 0,
  scope?: { uid?: string; names?: string[] },
): Promise<Schedule[]> {
  const delParam = includeDeleted ? "&includeDeleted=true" : "";
  const offParam = offset > 0 ? `&offset=${offset}` : "";
  // 현장팀 범위 — 서버에서 본인 일정 안에서만 검색
  let scopeParam = "";
  if (scope?.uid) scopeParam += `&uid=${encodeURIComponent(scope.uid)}`;
  for (const n of scope?.names || []) if (n) scopeParam += `&names=${encodeURIComponent(n)}`;
  return safeJson(`${BASE}/api/schedules?q=${encodeURIComponent(query)}${delParam}${offParam}${scopeParam}`, []);
}

export async function softDeleteSchedule(id: string): Promise<void> {
  await safeFetch(`${BASE}/api/schedules`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "softDelete", scheduleId: id }),
  });
}

export async function deleteAllSchedules(): Promise<{ deleted: number }> {
  const res = await safeFetch(`${BASE}/api/schedules`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "deleteAll" }),
  });
  return res.json();
}

export async function fetchDeletedSchedules(): Promise<Schedule[]> {
  return safeJson(`${BASE}/api/schedules?deleted=true`, []);
}

export async function restoreScheduleApi(id: string): Promise<void> {
  await safeFetch(`${BASE}/api/schedules`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "restore", scheduleId: id }),
  });
}

export async function emptyTrashApi(): Promise<{ deleted: number }> {
  const res = await safeFetch(`${BASE}/api/schedules`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "emptyTrash" }),
  });
  return res.json();
}

export async function createSchedule(data: Omit<Schedule, "id" | "status">): Promise<Schedule & { error?: string; detail?: string }> {
  const res = await fetch(`${BASE}/api/schedules`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return res.json();
}

// 일정 1건 전체(예약 본문 포함). 실패하면 null — 호출부는 본문 편집/저장을 막아야 한다.
export async function fetchSchedule(id: string): Promise<Schedule | null> {
  try {
    const res = await safeFetch(BASE + "/api/schedules/" + encodeURIComponent(id));
    const data = await res.json();
    return data && data.id ? (data as Schedule) : null;
  } catch {
    return null;
  }
}

// 특정 시각 이후 등록된 일정 (영업 등록 통계용). 실패하면 null.
export async function fetchSchedulesCreatedSince(sinceIso: string): Promise<Schedule[] | null> {
  try {
    const res = await safeFetch(BASE + "/api/schedules?createdSince=" + encodeURIComponent(sinceIso));
    const data = await res.json();
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

// 같은 날 일정 순서 저장. 실패하면 { ok:false, error } — 순서 칸이 DB 에 없으면 error 에 sort_order 포함
export async function reorderSchedulesApi(items: Array<{ id: string; sortOrder: number }>): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(BASE + "/api/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reorder", items }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.ok !== false, error: data.error };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "network" };
  }
}

export async function fetchUnassignedSchedules(): Promise<Schedule[]> {
  return safeJson(`${BASE}/api/schedules?unassigned=true&lite=1`, []);
}

// 배경 리로드 전용: 실패 시 null (기존 미배정 목록 유지). fetchSchedulesOrNull 과 동일 취지.
export async function fetchUnassignedSchedulesOrNull(): Promise<Schedule[] | null> {
  try {
    const res = await safeFetch(`${BASE}/api/schedules?unassigned=true&lite=1`);
    return await res.json();
  } catch {
    return null;
  }
}

export async function assignScheduleApi(scheduleId: string, memberId: string, memberName: string): Promise<Schedule> {
  const res = await safeFetch(`${BASE}/api/schedules`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "assign", scheduleId, memberId, memberName }),
  });
  return res.json();
}

// 이미 배정된 일정의 담당 바꾸기 (대표·관리자·일정관리자) — 예전·새 담당 둘 다 알림
export async function reassignScheduleApi(scheduleId: string, memberId: string, memberName: string): Promise<Schedule> {
  const res = await safeFetch(`${BASE}/api/schedules`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reassign", scheduleId, memberId, memberName }),
  });
  return res.json();
}

export async function unassignScheduleApi(scheduleId: string, returnedBy?: string, reason?: string): Promise<Schedule> {
  const res = await safeFetch(`${BASE}/api/schedules`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "unassign", scheduleId, returnedBy, reason }),
  });
  return res.json();
}

export async function addUnassignedSchedule(data: { title: string; date: string; startTime?: string; endTime?: string; note?: string; googleEventId?: string; color?: string; depositAccount?: "corp" | "personal" }): Promise<Schedule> {
  const res = await safeFetch(`${BASE}/api/schedules`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "addUnassigned", ...data }),
  });
  return res.json();
}

// noteCleared — 본문을 직접 전부 지우고 저장할 때만 true (서버는 이 표시가 없으면 본문 있던 일정의 빈 값 저장을 무시함)
export async function updateSchedule(id: string, data: Partial<Schedule> & { noteCleared?: boolean }): Promise<Schedule> {
  const res = await safeFetch(`${BASE}/api/schedules/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return res.json();
}

export async function deleteSchedule(id: string): Promise<void> {
  await safeFetch(`${BASE}/api/schedules/${id}`, { method: "DELETE" });
}

// Swap
export async function fetchSwapRequests(): Promise<SwapRequest[]> {
  return safeJson(`${BASE}/api/schedules/swap`, []);
}

export async function createSwapRequest(fromScheduleId: string, toScheduleId: string): Promise<SwapRequest> {
  const res = await safeFetch(`${BASE}/api/schedules/swap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "create", fromScheduleId, toScheduleId }),
  });
  return res.json();
}

export async function approveSwapRequest(swapId: string): Promise<void> {
  await safeFetch(`${BASE}/api/schedules/swap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "approve", swapId }),
  });
}

export async function rejectSwapRequest(swapId: string): Promise<void> {
  await safeFetch(`${BASE}/api/schedules/swap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reject", swapId }),
  });
}

// Google Calendar
export async function getGoogleAuthUrl(): Promise<{ authUrl?: string; error?: string; needSetup?: boolean }> {
  return safeJson(`${BASE}/api/calendar?action=auth-url`, { error: "네트워크 오류" });
}

export async function autoSyncGoogleCalendar(refreshToken: string): Promise<{ items?: GoogleEvent[]; error?: string; needReauth?: boolean; newAccessToken?: string }> {
  try {
    const res = await safeFetch(`${BASE}/api/calendar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "auto-sync", refreshToken }),
    });
    return res.json();
  } catch {
    return { error: "네트워크 오류" };
  }
}

interface GoogleEvent {
  id: string;
  summary: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
  description?: string;
}

export async function fetchGoogleEvents(accessToken: string, timeMin: string, timeMax: string) {
  try {
    const res = await safeFetch(`${BASE}/api/calendar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "fetch-events", accessToken, timeMin, timeMax }),
    });
    return res.json();
  } catch {
    return { error: "네트워크 오류" };
  }
}

// Notifications
export async function fetchNotifications(): Promise<{ notifications: import("@/types").Notification[]; unreadCount: number }> {
  return safeJson(`${BASE}/api/notifications`, { notifications: [], unreadCount: 0 });
}

export async function markNotificationRead(id: string): Promise<void> {
  try {
    await safeFetch(`${BASE}/api/notifications`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "markRead", id }),
    });
  } catch { /* 낙관적 업데이트 - UI는 이미 반영됨 */ }
}

export async function markAllNotificationsRead(): Promise<void> {
  try {
    await safeFetch(`${BASE}/api/notifications`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "markAllRead" }),
    });
  } catch { /* 낙관적 업데이트 */ }
}

export async function deleteNotificationsByIds(ids: string[]): Promise<void> {
  if (!ids || ids.length === 0) return;
  try {
    await safeFetch(`${BASE}/api/notifications`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "deleteMany", ids }),
    });
  } catch { /* 낙관적 업데이트 */ }
}

// Comments
export async function fetchComments(scheduleId: string): Promise<import("@/types").Comment[]> {
  return safeJson(`${BASE}/api/comments?scheduleId=${scheduleId}`, []);
}

export async function createComment(scheduleId: string, authorName: string, content: string): Promise<import("@/types").Comment> {
  const res = await safeFetch(`${BASE}/api/comments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scheduleId, authorName, content }),
  });
  return res.json();
}

export async function deleteCommentApi(id: string): Promise<void> {
  await safeFetch(`${BASE}/api/comments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "delete", id }),
  });
}

// Auth
export async function loginApi(username: string, password: string): Promise<{ error?: string; status?: string } & Partial<import("@/types").User>> {
  try {
    const res = await fetch(`${BASE}/api/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "login", username, password }),
    });
    const result = await res.json();
    if (result.error) return { error: result.error, status: result.status };
    return result;
  } catch {
    return { error: "서버 연결에 실패했습니다. 잠시 후 다시 시도해주세요." };
  }
}

// 로그인된 계정을 아직 쓸 수 있는지 서버에 확인 (탈퇴 처리·삭제된 계정 자동 로그아웃용 — useAccountGuard).
// "active" | "withdrawn" | "deleted" 는 서버가 그 계정에 대해 분명히 답했을 때만.
// 통신 실패·서버 오류·옛 서버(이 기능 없음)·예상 밖 응답은 전부 null(모름) — 호출부는 null 이면 아무것도 하지 않는다.
export type AccountCheck = "active" | "withdrawn" | "deleted";
export async function checkAccountApi(userId: string): Promise<AccountCheck | null> {
  try {
    const res = await fetch(`${BASE}/api/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "check", userId }),
      cache: "no-store",
    });
    if (res.status !== 200) return null;
    const result: unknown = await res.json();
    if (!result || typeof result !== "object") return null;
    const { userId: answeredFor, status } = result as { userId?: unknown; status?: unknown };
    if (answeredFor !== userId) return null;
    if (status === "approved") return "active";
    if (status === "withdrawn") return "withdrawn";
    if (status === "missing") return "deleted";
    return null;
  } catch {
    return null;
  }
}

export async function registerApi(data: {
  username: string; password: string;
  name: string; phone: string; address: string;
  residentNumber: string; businessLicenseFile: string; branch: string;
}): Promise<{ error?: string } & Partial<import("@/types").User>> {
  try {
    const res = await fetch(`${BASE}/api/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "register", ...data }),
    });
    try {
      const result = await res.json();
      if (result.error) return { error: result.error };
      return result;
    } catch {
      if (res.status === 500) return { error: "회원가입 처리 중 오류가 발생했습니다. 다시 시도해주세요." };
      if (res.status === 400) return { error: "입력 정보를 확인해주세요." };
      return { error: `오류가 발생했습니다. (${res.status})` };
    }
  } catch {
    return { error: "서버 연결에 실패했습니다. 인터넷 연결을 확인해주세요." };
  }
}

// Users (Admin)
export async function fetchUsers(): Promise<{ users: import("@/types").User[]; pendingUsers: import("@/types").User[] }> {
  return safeJson(`${BASE}/api/users`, { users: [], pendingUsers: [] });
}

export async function approveUserApi(userId: string): Promise<void> {
  await safeFetch(`${BASE}/api/users`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "approve", userId }),
  });
}

export async function rejectUserApi(userId: string): Promise<void> {
  await safeFetch(`${BASE}/api/users`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reject", userId }),
  });
}

export async function deleteUserApi(userId: string): Promise<void> {
  await safeFetch(`${BASE}/api/users`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "delete", userId }),
  });
}

export async function changeUserRoleApi(userId: string, role: string): Promise<void> {
  await safeFetch(`${BASE}/api/users`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "changeRole", userId, role }),
  });
}

export async function updateUserInfoApi(userId: string, data: { address?: string; phone?: string; branch?: string }): Promise<void> {
  await safeFetch(`${BASE}/api/users`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "updateInfo", userId, ...data }),
  });
}

// 대표·관리자 전용 계정 작업 (actorId = 요청하는 본인 계정 id — 서버가 권한 확인). 성공하면 {}, 실패하면 { error }.
async function managerUserAction(body: Record<string, unknown>): Promise<{ error?: string; users?: import("@/types").User[] }> {
  try {
    const res = await fetch(`${BASE}/api/users`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok || result.error) return { error: result.error || `오류가 발생했습니다. (${res.status})` };
    return result;
  } catch {
    return { error: "서버 연결에 실패했습니다. 인터넷 연결을 확인해주세요." };
  }
}

// 탈퇴 처리된 계정 목록. 실패하면 null — 호출부는 기존 목록을 그대로 둔다.
export async function fetchWithdrawnUsersApi(actorId: string): Promise<import("@/types").User[] | null> {
  const result = await managerUserAction({ action: "listWithdrawn", actorId });
  return !result.error && Array.isArray(result.users) ? result.users : null;
}

// 탈퇴 처리된 계정 복원 (역할·정보는 탈퇴 전 그대로)
export async function restoreUserApi(actorId: string, userId: string): Promise<{ error?: string }> {
  return managerUserAction({ action: "restore", actorId, userId });
}

// 비밀번호·주민번호 수정 (신상정보 창)
export async function adminEditUserApi(actorId: string, userId: string, data: { password?: string; residentNumber?: string }): Promise<{ error?: string }> {
  return managerUserAction({ action: "adminEdit", actorId, userId, ...data });
}

// Checklist
export async function fetchChecklist(scheduleId: string): Promise<import("@/types").ScheduleChecklist> {
  return safeJson(`${BASE}/api/checklist?scheduleId=${scheduleId}`, { items: [], submitted: false } as unknown as import("@/types").ScheduleChecklist);
}

export async function toggleChecklistItem(scheduleId: string, itemId: string, checked: boolean): Promise<import("@/types").ScheduleChecklist> {
  const res = await safeFetch(`${BASE}/api/checklist`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "toggle", scheduleId, itemId, checked }),
  });
  return res.json();
}

// 전체선택/해제: 개별 토글 병렬 호출로 인한 race 방지 — 단일 원자적 배치 업데이트
export async function toggleAllChecklist(scheduleId: string, checked: boolean): Promise<import("@/types").ScheduleChecklist> {
  const res = await safeFetch(`${BASE}/api/checklist`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "toggleAll", scheduleId, checked }),
  });
  return res.json();
}

export async function submitChecklistApi(scheduleId: string): Promise<import("@/types").ScheduleChecklist> {
  const res = await safeFetch(`${BASE}/api/checklist`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "submit", scheduleId }),
  });
  return res.json();
}

// Settlement
export async function fetchSettlement(scheduleId: string): Promise<import("@/types").Settlement | null> {
  return safeJson(`${BASE}/api/settlement?scheduleId=${scheduleId}`, null);
}

export async function saveSettlement(scheduleId: string, data: Partial<import("@/types").Settlement>): Promise<import("@/types").Settlement> {
  const res = await safeFetch(`${BASE}/api/settlement`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scheduleId, ...data }),
  });
  return res.json();
}
