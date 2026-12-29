// POST /api/tax-requests/public { action, ... } — 앱(로그인) 없이 링크(/tax)로 넣는 세무 신청
//   2026-12-29 대표님: "청소앱 없는 사람을 위해서 그냥 링크도 만들어 줄 수 있어? 현금영수증 · 세금계산서 · 페이백 발행"
//   로그인이 없으니 '넣기만' 됨 — 조회·신청 내역·취소·파일 보기는 없음 (일정·고객 정보는 한 글자도 안 내려줌).
//   action:
//     "create"    → 신청 저장. 적은 이름·연락처가 같은 청소 일정을 서버가 찾아 붙임 (못 찾으면 일정 없이 — CRM 에 '일정 못 찾음').
//                   찾았는지는 답에 안 알려 줌 (이름·연락처로 예약이 있는지 떠보는 데 못 쓰게).
//                   앞서 들어온 신청을 고치지 않고 항상 새 줄 (연락처만 알고 남의 신청 — 특히 페이백 계좌 — 을 바꿔치기 못 하게).
//                   신청자는 '링크 신청'으로 남음 (via: "link").
//     "file-sign" → { fileName, fileType, size } 세금계산서에 붙일 사업자등록증을 올릴 주소 ('u-link/…')
//   누구나 열 수 있는 주소라 막아 둔 것:
//     · 사람 눈에 안 보이는 칸(hp)에 값이 있으면 받은 척하고 버림 (자동 입력 프로그램)
//     · 한 곳에서 1시간 10건 · 전체 1시간 60건 · 같은 연락처·같은 종류로 처리 전 3건까지 · 첨부 1시간 30개
//   본사는 CRM 재무회계 시트에서 일정 연결('일정 못 찾음' 표시)·금액을 확인하고 처리.
import { createHmac, randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { registrantName } from "@/lib/registrant";
import {
  checkTaxRequestInput, taxFileFolder, TAX_FILE_MAX_BYTES, TAX_FILE_TYPES, TAX_LINK_CLOSED_TEXT, TAX_LINK_OPEN, TAX_LINK_USER, type TaxRequest,
} from "@/lib/taxRequestRules";
import {
  countRecentTaxFiles, listTaxRequests, newTaxRequestId, saveTaxRequest, signTaxFileUpload, taxFileUrl,
} from "@/lib/taxRequestStore";
import { matchSchedule, teamOf, type ScheduleRow } from "@/lib/taxRequestMatch";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const HOUR = 3600_000;
const PER_PLACE_PER_HOUR = 10; // 한 곳(같은 인터넷 주소)에서
const ALL_PER_HOUR = 60; // 링크 신청 전체
const SAME_PHONE_OPEN = 3; // 같은 연락처·같은 종류로 처리 전인 링크 신청
const FILES_PER_HOUR = 30; // 링크로 올리는 첨부
const LINK_FOLDER = taxFileFolder(TAX_LINK_USER.id);
const BUSY = "지금은 신청이 많아서 받을 수 없어요. 잠시 뒤에 다시 해 주세요.";

/** 넣은 곳 표시 — 인터넷 주소를 그대로 남기지 않고 서버만 아는 값으로 바꿔서 (되돌려 알아낼 수 없음) */
function placeKey(req: NextRequest): string {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
  return createHmac("sha256", process.env.EXTERNAL_API_KEY || "tax-link").update(ip).digest("hex").slice(0, 16);
}

export async function POST(req: NextRequest) {
  // 닫아 둔 동안은 아무것도 받지 않음 (lib/taxRequestRules TAX_LINK_OPEN)
  if (!TAX_LINK_OPEN) return Response.json({ error: TAX_LINK_CLOSED_TEXT }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || "");
  // 사람은 못 보는 칸 — 값이 있으면 자동 입력 프로그램. 받은 척만 하고 아무것도 안 함
  if (String(body.hp ?? "").trim()) return Response.json({ ok: true });

  try {
    if (action === "file-sign") {
      const fileType = String(body.fileType || "");
      if ((Number(body.size) || 0) > TAX_FILE_MAX_BYTES) return Response.json({ error: "파일은 10MB 까지만 올릴 수 있어요" }, { status: 400 });
      if (!TAX_FILE_TYPES.includes(fileType)) return Response.json({ error: "사진(jpg·png·heic·webp)이나 PDF 만 올릴 수 있어요" }, { status: 400 });
      if ((await countRecentTaxFiles(LINK_FOLDER, HOUR)) >= FILES_PER_HOUR) return Response.json({ error: BUSY }, { status: 429 });
      const ext = /\.([A-Za-z0-9]{1,8})$/.exec(String(body.fileName || ""))?.[1].toLowerCase() ?? "bin";
      const path = `${LINK_FOLDER}/${Date.now()}_${randomBytes(9).toString("hex")}.${ext}`;
      return Response.json({ path, signedUrl: await signTaxFileUpload(path) });
    }

    if (action === "create") {
      const checked = checkTaxRequestInput({ ...body, scheduleId: "" });
      if (!checked.ok) return Response.json({ error: checked.error }, { status: 400 });
      const input = checked.value;
      const phone = input.customerPhone || "";
      const key = placeKey(req);

      const open = (await listTaxRequests({ status: "requested" })).filter((r) => r.via === "link");
      const now = Date.now();
      const recent = open.filter((r) => now - Date.parse(r.requestedAt) < HOUR);
      if (recent.length >= ALL_PER_HOUR || recent.filter((r) => r.linkKey === key).length >= PER_PLACE_PER_HOUR) {
        return Response.json({ error: BUSY }, { status: 429 });
      }
      if (open.filter((r) => r.type === input.type && r.customerPhone === phone).length >= SAME_PHONE_OPEN) {
        return Response.json({ error: "이 연락처로 같은 신청이 이미 들어와 있어요. 본사에서 확인하고 있어요." }, { status: 409 });
      }

      // 사업자등록증 — 링크로 올린 파일인지·실제로 올라갔는지 확인
      const bizCert = input.type === "tax_invoice" ? input.bizCert : undefined;
      if (bizCert && (!bizCert.path.startsWith(`${LINK_FOLDER}/`) || !(await taxFileUrl(bizCert.path, 60)))) {
        return Response.json({ error: "첨부한 사업자등록증을 찾지 못했어요 — 다시 첨부해 주세요" }, { status: 400 });
      }

      // 같은 이름·연락처의 청소 일정 (찾다가 오류가 나도 신청은 받음 — 일정 없이 저장)
      let s: ScheduleRow | null = null;
      try { s = await matchSchedule(input.customerName || "", phone); } catch { s = null; }

      const request: TaxRequest = {
        ...input,
        bizCert,
        scheduleId: s ? String(s.id) : "",
        id: newTaxRequestId(),
        scheduleDate: s ? s.date : "",
        scheduleTitle: s ? String(s.title || "").slice(0, 120) : "",
        teamName: s ? teamOf(s) : "",
        registrant: s ? registrantName(s.title || "", s.note || "") : "",
        requesterOwns: s ? false : undefined,
        status: "requested",
        requestedBy: { ...TAX_LINK_USER },
        requestedAt: new Date(now).toISOString(),
        via: "link",
        linkKey: key,
      };
      await saveTaxRequest(request, TAX_LINK_USER.name);
      return Response.json({ ok: true }); // 일정을 찾았는지·신청 내용은 안 내려줌
    }

    return Response.json({ error: "알 수 없는 요청이에요" }, { status: 400 });
  } catch (e) {
    // 누구나 여는 주소라 안쪽 오류 문구는 내려주지 않음 (서버 기록에만)
    console.error("[tax-requests/public]", e instanceof Error ? e.message : e);
    return Response.json({ error: "처리하지 못했어요. 잠시 뒤에 다시 해 주세요." }, { status: 500 });
  }
}
