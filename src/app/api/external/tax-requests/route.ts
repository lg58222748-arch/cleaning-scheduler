// /api/external/tax-requests — CRM 세무조회가 쓰는 세무 신청 연동 (x-api-key = EXTERNAL_API_KEY)
//   2026-12-29 대표님 요청: 앱 '세무' 탭으로 들어온 현금영수증·세금계산서·페이백 신청을 본사가 CRM 에서 보고,
//   발행한 뒤 '발행 완료'로 바꾸면 앱 신청 내역과 CRM 세무조회에 같이 반영.
//   GET   ?status=requested|issued|cancelled (없으면 전부)
//         → { requests: [{ ...신청, schedule: { date, title, note, depositAccount, status, team } | null }] }
//           schedule 은 CRM 이 법인/일반을 판정하는 데 씀 (입금계좌 기록 → 없으면 예약 넣은 실장 기준).
//   GET   ?count=1 → { counts: { cash_receipt, tax_invoice, payback } } — 처리 전 신청 수만 (CRM 메뉴 옆 숫자용, 가벼움)
//   GET   ?cert=<신청 id> → { url, name, type } — 세금계산서 신청에 붙은 사업자등록증 보는 주소 (10분짜리)
//   GET   ?file=<신청 id>&path=<경로> → { url, name, type } — 본사가 붙인 발행본 보는 주소 (10분짜리)
//   POST  ?id=<신청 id> body { action } — 본사 발행본 첨부 (신청자가 앱 신청 내역에서 봄, 신청 하나에 5개까지)
//           "file-sign"   { fileName, fileType, size } → { path, signedUrl } (브라우저가 그 주소로 바로 올림)
//           "file-commit" { file: { path, name, size, type }, by } → { ok, request } (올라간 것을 확인하고 신청에 붙임)
//           "file-remove" { path, by } → { ok, request }
//           "relink"      { scheduleId?, by } → { ok: true, request, by } | { ok: false, candidates: [{ id, date, team, title }] }
//                         '일정 못 찾음' 줄을 일정과 잇기. scheduleId 없으면 다시 찾아봄(연락처 → 이름이 같은 일정이 하나뿐일 때),
//                         여럿이면 후보를 돌려주고 본사가 골라 scheduleId 로 다시 부름
//           "unlink"      { by } → { ok, request } — 잘못 이어진 일정 끊기 ('일정 못 찾음'으로 돌아감)
//   DELETE ?id=<신청 id> body { deletedBy } → { ok } — 본사가 시트에서 신청 삭제 (줄을 'tax_trash:' 로 옮김, 어느 화면에도 안 나옴)
//   PATCH ?id=…  body { status: "issued" | "requested", issuedBy?, issuedAccount?, issueNote? }
//         issued = 발행 완료 / requested = 완료 되돌리기. 취소된 신청은 못 바꿈.
//   신청 기록은 한 곳(app_settings 'tax_request:*')에만 있음 — CRM 은 여기로 읽고 씀.
import { NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import {
  cleanTaxFile, sortTaxRequests, taxHqFolder, TAX_FILE_MAX_BYTES, TAX_FILE_TYPES, TAX_ISSUED_FILES_MAX, type TaxRequest,
} from "@/lib/taxRequestRules";
import { getTaxRequest, listTaxRequests, removeTaxFile, saveTaxRequest, signTaxFileUpload, taxFileUrl, trashTaxRequest } from "@/lib/taxRequestStore";
import { isScheduleOfName, matchSchedule, SCHEDULE_COLS, schedulesByName, teamOf, type ScheduleRow } from "@/lib/taxRequestMatch";
import { registrantName } from "@/lib/registrant";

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
    const fileId = params.get("file");
    if (fileId) {
      const found = await getTaxRequest(fileId);
      const file = found?.issuedFiles?.find((f) => f.path === params.get("path"));
      const url = file ? await taxFileUrl(file.path) : null;
      if (!file || !url) return Response.json({ error: "not_found", message: "첨부한 파일을 찾지 못했어요" }, { status: 404 });
      return Response.json({ url, name: file.name, type: file.type });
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

// 본사 발행본 첨부 — 올릴 주소 받기 → (브라우저가 올림) → 신청에 붙이기 / 떼기
export async function POST(req: NextRequest) {
  const auth = checkAuth(req);
  if (auth) return auth;
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id) return Response.json({ error: "id_required" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || "");
  try {
    const found = await getTaxRequest(id);
    if (!found) return Response.json({ error: "not_found", message: "신청을 찾지 못했어요" }, { status: 404 });
    const files = found.issuedFiles ?? [];
    const folder = `${taxHqFolder(found.id)}/`;
    const by = String(body.by ?? "").trim().slice(0, 40) || "CRM";

    if (action === "relink") {
      const wantId = String(body.scheduleId || "");
      let sch: ScheduleRow | null = null;
      let how: "phone" | "name" | "hq" = "hq";
      if (wantId) {
        // 본사가 후보에서 고른 일정
        const { data, error } = await supabase.from("schedules").select(SCHEDULE_COLS).eq("id", wantId).maybeSingle();
        if (error) throw new Error(error.message);
        sch = data as ScheduleRow | null;
        if (!sch || sch.status === "deleted") return Response.json({ error: "not_found", message: "그 일정을 찾지 못했어요 — 다시 찾아 주세요" }, { status: 404 });
      } else {
        const phone = String(found.customerPhone || "").replace(/\D/g, "");
        sch = phone.length >= 9 ? await matchSchedule(found.customerName || "", phone) : null;
        if (sch) how = "phone";
        else {
          // 신청한 날을 기준으로 앞 1년 ~ 뒤 석 달 (청소 한참 뒤에 세금계산서를 달라는 경우가 있음)
          const around = new Date((Date.parse(found.requestedAt) || Date.now()) + 9 * 3600_000).toISOString().slice(0, 10);
          const loose = await schedulesByName(found.customerName || "", { around, back: 365, ahead: 90, loose: true });
          const exact = loose.filter((c) => isScheduleOfName(c, found.customerName || ""));
          if (exact.length !== 1) {
            // 하나로 못 정함 — 후보(성함이 같은 일정 + 제목에 그 이름이 든 일정)를 돌려주고 본사가 고름
            return Response.json({
              ok: false,
              candidates: loose.slice(0, 8).map((c) => ({ id: String(c.id), date: c.date, team: teamOf(c), title: String(c.title || "").slice(0, 80) })),
            });
          }
          sch = exact[0];
          how = "name";
        }
      }
      const team = teamOf(sch);
      const registrant = registrantName(sch.title || "", sch.note || "");
      const who = found.requestedBy?.name || "";
      const request: TaxRequest = {
        ...found,
        scheduleId: String(sch.id),
        scheduleDate: sch.date,
        scheduleTitle: String(sch.title || "").slice(0, 120),
        teamName: team,
        registrant,
        // 신청자 본인 일정이 아니면 신청자 앱에는 '일정과 연결됨'만 보이고 일정 내용은 가려짐
        requesterOwns: !!who && (team === who || registrant === who),
        matchedBy: how === "phone" ? undefined : how,
        linkedAt: new Date().toISOString(),
        linkedBy: by,
      };
      await saveTaxRequest(request, by);
      return Response.json({ ok: true, request, by: how });
    }

    if (action === "unlink") {
      if (!found.scheduleId) return Response.json({ ok: true, request: found });
      const request: TaxRequest = {
        ...found, scheduleId: "", scheduleDate: "", scheduleTitle: "", teamName: "", registrant: "",
        requesterOwns: undefined, matchedBy: undefined, linkedAt: undefined, linkedBy: undefined,
      };
      await saveTaxRequest(request, by);
      return Response.json({ ok: true, request });
    }

    if (action === "file-sign" || action === "file-commit") {
      if (found.status === "cancelled") return Response.json({ error: "cancelled", message: "신청자가 취소한 신청이에요" }, { status: 409 });
      if (files.length >= TAX_ISSUED_FILES_MAX) return Response.json({ error: "too_many", message: `첨부는 ${TAX_ISSUED_FILES_MAX}개까지예요` }, { status: 400 });
    }

    if (action === "file-sign") {
      const fileType = String(body.fileType || "");
      if ((Number(body.size) || 0) > TAX_FILE_MAX_BYTES) return Response.json({ error: "too_large", message: "파일은 10MB 까지만 올릴 수 있어요" }, { status: 400 });
      if (fileType && !TAX_FILE_TYPES.includes(fileType)) return Response.json({ error: "bad_type", message: "사진(jpg·png·heic·webp)이나 PDF 만 올릴 수 있어요" }, { status: 400 });
      const ext = /\.([A-Za-z0-9]{1,8})$/.exec(String(body.fileName || ""))?.[1].toLowerCase() ?? "bin";
      const path = `${folder}${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      return Response.json({ path, signedUrl: await signTaxFileUpload(path) });
    }

    if (action === "file-commit") {
      const file = cleanTaxFile(body.file);
      // 이 신청 폴더에 실제로 올라간 파일만 붙임
      if (!file || !file.path.startsWith(folder) || !(await taxFileUrl(file.path, 60))) {
        return Response.json({ error: "file_missing", message: "올린 파일을 찾지 못했어요 — 다시 첨부해 주세요" }, { status: 400 });
      }
      if (file.name === "사업자등록증") file.name = "첨부"; // 이름이 비어 온 경우의 기본 이름 고침
      const request: TaxRequest = files.some((f) => f.path === file.path) ? found : { ...found, issuedFiles: [...files, file] };
      await saveTaxRequest(request, by);
      return Response.json({ ok: true, request });
    }

    if (action === "file-remove") {
      const path = String(body.path || "");
      if (!files.some((f) => f.path === path)) return Response.json({ error: "not_found", message: "첨부한 파일을 찾지 못했어요" }, { status: 404 });
      const left = files.filter((f) => f.path !== path);
      const { issuedFiles: _f, ...rest } = found;
      void _f;
      const request: TaxRequest = left.length ? { ...rest, issuedFiles: left } : rest;
      await saveTaxRequest(request, by);
      await removeTaxFile(path).catch(() => {}); // 파일 지우기가 실패해도 신청에서는 빠짐
      return Response.json({ ok: true, request });
    }

    return Response.json({ error: "bad_action" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: "db_error", message: e instanceof Error ? e.message.slice(0, 200) : "" }, { status: 502 });
  }
}

// 본사가 시트에서 신청 삭제 — 어느 상태든 지울 수 있음 (시험 삼아 넣은 신청·잘못 들어온 신청 정리용)
export async function DELETE(req: NextRequest) {
  const auth = checkAuth(req);
  if (auth) return auth;
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id) return Response.json({ error: "id_required" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const found = await getTaxRequest(id);
    if (!found) return Response.json({ error: "not_found", message: "신청을 찾지 못했어요" }, { status: 404 });
    await trashTaxRequest(found, String(body.deletedBy ?? "").trim().slice(0, 40) || "CRM");
    return Response.json({ ok: true });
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
