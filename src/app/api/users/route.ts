import { NextRequest } from "next/server";
import { getUsers, getPendingUsers, approveUser, rejectUser, changeUserRole, deleteUser, updateUserInfo, getWithdrawnUsers, restoreUser, adminUpdateUser, isManagerUser } from "@/lib/store";

export async function GET() {
  const [users, pendingUsers] = await Promise.all([getUsers(), getPendingUsers()]);
  return Response.json({ users, pendingUsers }, {
    headers: { "Cache-Control": "private, max-age=10, stale-while-revalidate=60" },
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json();

  if (body.action === "approve" && body.userId) {
    const ok = await approveUser(body.userId);
    if (!ok) return Response.json({ error: "사용자를 찾을 수 없습니다" }, { status: 404 });
    return Response.json({ success: true });
  }

  if (body.action === "reject" && body.userId) {
    const ok = await rejectUser(body.userId);
    if (!ok) return Response.json({ error: "사용자를 찾을 수 없습니다" }, { status: 404 });
    return Response.json({ success: true });
  }

  // 승인된 계정은 지우지 않고 '탈퇴 처리'(복원 가능), 가입 신청 대기·거절 건만 실제 삭제 — deleteUser 참고
  if (body.action === "delete" && body.userId) {
    const ok = await deleteUser(body.userId);
    if (!ok) return Response.json({ error: "삭제 실패" }, { status: 500 });
    return Response.json({ success: true });
  }

  if (body.action === "changeRole" && body.userId && body.role) {
    const ok = await changeUserRole(body.userId, body.role);
    if (!ok) return Response.json({ error: "역할 변경 실패" }, { status: 500 });
    return Response.json({ success: true });
  }

  if (body.action === "updateInfo" && body.userId) {
    const ok = await updateUserInfo(body.userId, { address: body.address, phone: body.phone, branch: body.branch });
    if (!ok) return Response.json({ error: "수정 실패" }, { status: 500 });
    return Response.json({ success: true });
  }

  // 탈퇴 목록 보기 · 복원 · 비밀번호/주민번호 수정 — 승인된 대표·관리자만 (actorId = 요청한 사람의 계정 id)
  if (body.action === "listWithdrawn" || body.action === "restore" || body.action === "adminEdit") {
    if (!(await isManagerUser(typeof body.actorId === "string" ? body.actorId : ""))) {
      return Response.json({ error: "권한 없음 — 대표/관리자만 가능" }, { status: 403 });
    }
    if (body.action === "listWithdrawn") {
      return Response.json({ users: await getWithdrawnUsers() });
    }
    if (typeof body.userId !== "string" || !body.userId) {
      return Response.json({ error: "userId required" }, { status: 400 });
    }
    if (body.action === "restore") {
      const result = await restoreUser(body.userId);
      if (!result.ok) return Response.json({ error: result.error || "복원 실패" }, { status: 400 });
      return Response.json({ success: true });
    }
    // adminEdit
    const patch: { password?: string; residentNumber?: string } = {};
    if (typeof body.password === "string") {
      if (body.password.length < 4 || /\s/.test(body.password)) {
        return Response.json({ error: "비밀번호는 공백 없이 4자 이상이어야 합니다" }, { status: 400 });
      }
      patch.password = body.password;
    }
    if (typeof body.residentNumber === "string") patch.residentNumber = body.residentNumber.trim();
    if (Object.keys(patch).length === 0) return Response.json({ error: "수정할 내용이 없습니다" }, { status: 400 });
    const ok = await adminUpdateUser(body.userId, patch);
    if (!ok) return Response.json({ error: "수정 실패" }, { status: 500 });
    return Response.json({ success: true });
  }

  return Response.json({ error: "Invalid action" }, { status: 400 });
}
