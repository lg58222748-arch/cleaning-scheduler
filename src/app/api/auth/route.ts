import { NextRequest } from "next/server";
import { loginUser, registerUser, getUserByUsername, findUserForLogin, getAccountState } from "@/lib/store";
import { sendPushToRoles } from "@/lib/push";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const body = await req.json();

  if (body.action === "login") {
    const user = await loginUser(body.username, body.password);
    if (!user) {
      const existing = await findUserForLogin(body.username);
      if (existing && existing.password !== body.password) {
        return Response.json({ error: "비밀번호가 일치하지 않습니다." }, { status: 401 });
      }
      if (existing && existing.status === "pending") {
        return Response.json({ error: "승인 대기 중입니다. 관리자 승인 후 사용 가능합니다.", status: "pending" }, { status: 403 });
      }
      if (existing && existing.status === "rejected") {
        return Response.json({ error: "가입이 거절되었습니다. 관리자에게 문의하세요.", status: "rejected" }, { status: 403 });
      }
      if (existing && existing.status === "withdrawn") {
        return Response.json({ error: "탈퇴 처리된 계정입니다. 관리자에게 문의하세요.", status: "withdrawn" }, { status: 403 });
      }
      return Response.json({ error: "등록되지 않은 아이디입니다." }, { status: 401 });
    }
    return Response.json(user);
  }

  if (body.action === "register") {
    try {
      const existing = await getUserByUsername(body.username);
      if (existing) {
        // 탈퇴 처리된 계정의 아이디 — 새로 가입하지 말고 관리자가 복원 (정보·지난 일정 연결이 그대로 살아남)
        if (existing.status === "withdrawn") {
          return Response.json({ error: "탈퇴 처리된 아이디입니다. 관리자에게 계정 복원을 요청해주세요." }, { status: 400 });
        }
        return Response.json({ error: "이미 사용 중인 아이디입니다." }, { status: 400 });
      }
      const user = await registerUser({
        username: body.username,
        password: body.password,
        name: body.name,
        phone: body.phone,
        address: body.address,
        residentNumber: body.residentNumber,
        businessLicenseFile: body.businessLicenseFile || "",
        branch: body.branch || "",
      });
      // 대표(ceo) + admin(관리자) 에게만 푸시 알림 — 가입 승인 권한자
      sendPushToRoles(["ceo", "admin"], "새 가입 신청", `${body.name}님이 가입 신청했습니다. 승인 대기 중입니다.`, "signup").catch(() => {});
      return Response.json(user, { status: 201 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "알 수 없는 오류";
      return Response.json({ error: "회원가입 실패: " + msg }, { status: 500 });
    }
  }

  // 로그인된 폰이 '내 계정을 아직 쓸 수 있나' 확인 — 탈퇴 처리·삭제된 계정은 앱이 스스로 로그아웃한다.
  // 상태만 돌려준다(이름·연락처 등 없음). 확인에 실패하면 503 — 앱은 200 으로 분명한 답을 받았을 때만 움직인다.
  if (body.action === "check") {
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    if (!UUID_RE.test(userId)) return Response.json({ error: "userId required" }, { status: 400 });
    const status = await getAccountState(userId);
    if (status === "unknown") {
      return Response.json({ error: "계정 상태를 확인하지 못했습니다." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    return Response.json({ userId, status }, { headers: { "Cache-Control": "no-store" } });
  }

  return Response.json({ error: "Invalid action" }, { status: 400 });
}
