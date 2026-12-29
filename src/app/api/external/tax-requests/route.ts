// /api/external/tax-requests — CRM 세무조회가 쓰는 세무 신청 연동 (x-api-key = EXTERNAL_API_KEY)
//   2026-12-29 대표님 요청: 앱 '세무' 탭으로 들어온 현금영수증·세금계산서·페이백 신청을 본사가 CRM 에서 보고,
//   발행한 뒤 '발행 완료'로 바꾸면 앱 신청 내역과 CRM 세무조회에 같이 반영.
//   GET   ?status=requested|issued|cancelled (없으면 전부)
//         → { requests: [{ ...신청, schedule: { date, title, note, depositAccount, status, team } | null }] }
//           schedule 은 CRM 이 법인/일반을 판정하는 데 씀 (입금계좌 기록 → 없으면 예약 넣은 실장 기준).
//   GET   ?count=1 → { counts: { cash_receipt, tax_invoice, payback } } — 처리 전 신청 수만 (CRM 메뉴 옆 숫자용, 가벼움)
//   GET   ?cert=<신청 id> → { url, name, type } — 세금계산서 신청에 붙은 사업자등록증 보는 주소 (10분짜리)
//   PATCH ?id=…  body { status: "issued" | "requested", issuedBy?, issuedAccount?, issueNote? }
//         issued = 발행 완료 / requested = 완료 되돌리기. 취소된 신청은 못 바꿈.
//   신청 기록은 한 곳(app_settings 'tax_request:*')에만 있음 — CRM 은 여기로 읽고 씀.
import { NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import { sortTaxRequests, type TaxRequest } from "@/lib/taxRequestRules";
import { getTaxRequest, listTaxRequests, saveTaxRequest, taxFileUrl } from "@/lib/taxRequestStore";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function checkAuth(req: NextRequest): Response | null {
  const expectedKey = process.env.EXTERNAL_API_KEY;
  if (!expectedKey) return Response.json({ error: "server_misconfigured" }, { status: 500 });
  if (req.headers.get("x-api-key") !== expectedKey) return Response.json({ error: "unauthorized" }, { status: 401 });
  return null;
}

type ScheduleInfo = { date: string; title: string; note: string; depositAccount: string; status: string; team: string };

async function scheduleInfo(ids: string[]): Promise<Map<string, ScheduleInfo>> {
  const out = new Map<string, ScheduleInfo>();
  const uniq = [...new Set(ids)].filter(Boolean);
  for (let i = 0; i < uniq.length; i += 150) {
    const chunk = uniq.slice(i, i + 150);
    // deposit_account 칸이 없는 옛 DB 에서도 돌게 — 실패하면 그 칸 빼고 다시
    let rows: Record<string, unknown>[] | null = null;
    const first = await supabase
      .from("schedules")
      .select("id, date, title, note, status, member_name, assigned_to_name, deposit_account")
      .in("id", chunk);
    if (first.error) {
      const second = await supabase.from("schedules").select("id, date, title, note, status, member_name, assigned_to_name").in("id", chunk);
      if (second.error) throw new Error(second.error.message);
      rows = second.data as Record<string, unknown>[] | null;
    } else {
      rows = first.data as Record<string, unknown>[] | null;
    }
    for (const r of rows ?? []) {
      out.set(String(r.id), {
        date: String(r.date || ""),
        title: String(r.title || ""),
        note: String(r.note || ""),
        depositAccount: r.deposit_account === "corp" || r.deposit_account === "personal" ? String(r.deposit_account) : "",
        status: String(r.status || ""),
        team: String(r.assigned_to_name || r.member_name || ""),
      });
    }
  }
  return out;
}

export async function GET(req: NextRequest) {
  const auth = checkAuth(req);
  if (auth) return auth;
  const params = new URL(req.url).searchParams;
  const status = params.get("status");
  const wanted = status === "requested" || status === "issued" || status === "cancelled" ? status : undefined;
  try {
    const certId = params.get("cert");
    if (certId) {
      const found = await getTaxRequest(certId);
      const url = found?.bizCert ? await taxFileUrl(found.bizCert.path) : null;
      if (!found?.bizCert || !url) return Response.json({ error: "not_found", message: "첨부한 사업자등록증이 없어요" }, { status: 404 });
      return Response.json({ url, name: found.bizCert.name, type: found.bizCert.type });
    }
    if (params.get("count") === "1") {
      const counts: Record<string, number> = { cash_receipt: 0, tax_invoice: 0, payback: 0 };
      for (const r of await listTaxRequests({ status: "requested" })) counts[r.type] = (counts[r.type] ?? 0) + 1;
      return Response.json({ counts });
    }
    const list = sortTaxRequests(await listTaxRequests({ status: wanted }));
    const info = await scheduleInfo(list.map((r) => r.scheduleId));
    return Response.json({ requests: list.map((r) => ({ ...r, schedule: info.get(r.scheduleId) ?? null })) });
  } catch (e) {
    return Response.json({ error: "db_error", message: e instanceof Error ? e.message.slice(0, 200) : "" }, { status: 502 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = checkAuth(req);
  if (auth) return auth;
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id) return Response.json({ error: "id_required" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const next = body.status === "issued" ? "issued" : body.status === "requested" ? "requested" : null;
  if (!next) return Response.json({ error: "status_required" }, { status: 400 });
  try {
    const found = await getTaxRequest(id);
    if (!found) return Response.json({ error: "not_found" }, { status: 404 });
    if (found.status === "cancelled") return Response.json({ error: "cancelled", message: "신청자가 취소한 신청이에요" }, { status: 409 });
    const by = String(body.issuedBy ?? "").trim().slice(0, 40);
    let request: TaxRequest;
    if (next === "issued") {
      const account = body.issuedAccount === "corp" || body.issuedAccount === "personal" ? body.issuedAccount : "";
      request = {
        ...found,
        status: "issued",
        issuedAt: found.status === "issued" && found.issuedAt ? found.issuedAt : new Date().toISOString(),
        issuedBy: by || found.issuedBy || "본사",
        issuedAccount: account || found.issuedAccount || "",
        issueNote: typeof body.issueNote === "string" ? body.issueNote.trim().slice(0, 300) : found.issueNote || "",
      };
    } else {
      // 완료 되돌리기 — 처리 기록을 지우고 다시 '본사 확인 중'으로
      const { issuedAt: _a, issuedBy: _b, issuedAccount: _c, issueNote: _d, ...rest } = found;
      void _a; void _b; void _c; void _d;
      request = { ...rest, status: "requested" };
    }
    await saveTaxRequest(request, by || "CRM");
    return Response.json({ ok: true, request });
  } catch (e) {
    return Response.json({ error: "db_error", message: e instanceof Error ? e.message.slice(0, 200) : "" }, { status: 502 });
  }
}
