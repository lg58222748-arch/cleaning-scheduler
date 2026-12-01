// POST /api/reviews { username, password } — '후기' 탭: 고객만족도 조사 응답 (CRM 에서 읽어 옴)
//   2026-12-01 대표님 "하단에 후기 탭 — 고객이 해당 팀장에게 남긴 후기가 뜨게, 일정관리자·대표는 모든 리뷰"
//   + "AS 진행이 필요해서 연락처는 보이게" → 이름·연락처·평점·내용 다 보임.
//   누가 무엇을 보나: 대표(ceo)·관리자(admin)·일정관리자(scheduler) = 전부 / 현장팀(field) = 본인 팀 일정 후기만.
//   로그인 확인을 서버에서 다시 함 (아이디·비밀번호) — 현장팀이 다른 팀 후기를 받아 가지 못하게.
//   CRM: GET {CRM_BASE_URL}/api/external/survey-reviews (x-api-key = EXTERNAL_API_KEY, CRM 과 같은 연결 키). 청소앱은 읽기만.
import { NextRequest } from "next/server";
import { loginUser } from "@/lib/store";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const CRM_BASE = (process.env.CRM_BASE_URL || "https://www.newhs.co.kr").replace(/\/+$/, "");
const ALL_ROLES = new Set(["ceo", "admin", "scheduler"]);

type Review = {
  code: string; day: string; scheduleId: string; team: string; kind: string; name: string; phone: string;
  response: { at: string; star: number; time: string; clean: string; kind: string; memo: string; wantCall: boolean };
  handled: { at: string; by: string; note?: string } | null;
};

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { username?: string; password?: string };
  if (!body.username || !body.password) return Response.json({ error: "로그인이 필요해요" }, { status: 401 });
  const user = await loginUser(String(body.username), String(body.password));
  if (!user) return Response.json({ error: "다시 로그인해 주세요" }, { status: 401 });
  const all = ALL_ROLES.has(user.role);
  if (!all && user.role !== "field") return Response.json({ error: "볼 수 있는 후기가 없어요" }, { status: 403 });

  const key = process.env.EXTERNAL_API_KEY;
  if (!key) return Response.json({ error: "CRM 연결 키가 없어요 (EXTERNAL_API_KEY)" }, { status: 500 });
  let data: { reviews: Review[]; sent: Record<string, number> };
  try {
    const r = await fetch(`${CRM_BASE}/api/external/survey-reviews?days=180`, { headers: { "x-api-key": key }, cache: "no-store" });
    if (!r.ok) return Response.json({ error: `CRM 후기를 못 읽었어요 (${r.status})` }, { status: 502 });
    data = await r.json();
  } catch {
    return Response.json({ error: "CRM 연결이 안 돼요 — 잠시 후 다시 열어 주세요" }, { status: 502 });
  }

  if (all) return Response.json({ scope: "all", reviews: data.reviews, sent: data.sent });

  // 현장팀 — 본인 팀 일정 후기만: 일정 배정자(assigned_to)가 나이거나, 배정 이름이 내 이름
  const mineByName = (rv: Review) => !!rv.team && rv.team === user.name;
  const rest = data.reviews.filter((rv) => !mineByName(rv)).map((rv) => rv.scheduleId).filter(Boolean);
  const mineIds = new Set<string>();
  for (let i = 0; i < rest.length; i += 200) {
    const { data: rows } = await supabase.from("schedules").select("id, assigned_to").in("id", rest.slice(i, i + 200));
    for (const s of rows ?? []) if (String(s.assigned_to ?? "") === user.id) mineIds.add(String(s.id));
  }
  const reviews = data.reviews.filter((rv) => mineByName(rv) || mineIds.has(String(rv.scheduleId)));
  return Response.json({ scope: "mine", reviews, sent: { [user.name]: data.sent?.[user.name] ?? 0 } });
}
