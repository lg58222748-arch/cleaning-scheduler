// /d/<token> — 팀장이 앱에서 고객에게 보낸 발행본(현금영수증 · 세금계산서 / 페이백은 보낸 내역) 주소.
//   2026-12-29 대표님: "발행본 같은 경우 다운로드 받거나 카톡으로 보내거나 문자로 보낼 수 있는 기능이 있어야 할 것 같아 — 팀장들이 좀 불편하다네"
//   로그인 없이 열리는 대신: token 은 짐작할 수 없는 22글자, 본사가 붙인 발행본 한 개만, 보낸 지 30일(TAX_SHARE_DAYS) 안에만.
//   신청을 지우거나 본사가 그 파일을 떼면 바로 안 열림. 파일은 비공개 저장 공간 그대로 — 열 때마다 5분짜리 주소로 넘겨 줌.
import { NextRequest } from "next/server";
import { TAX_SHARE_DAYS, TAX_SHARE_TOKEN_RE } from "@/lib/taxRequestRules";
import { getTaxRequest, getTaxShare, taxFileUrl } from "@/lib/taxRequestStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

function gone(status: number): Response {
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>새집느낌</title></head>
<body style="margin:0;font-family:system-ui,-apple-system,'Malgun Gothic',sans-serif;background:#f9fafb;display:flex;min-height:100vh;align-items:center;justify-content:center">
<div style="max-width:320px;margin:24px;padding:24px;border:1px solid #e5e7eb;border-radius:16px;background:#fff;text-align:center">
<div style="font-size:16px;font-weight:700;color:#111827">새집느낌</div>
<p style="margin:8px 0 0;font-size:14px;line-height:1.6;color:#4b5563">주소가 맞지 않거나 볼 수 있는 기간(${TAX_SHARE_DAYS}일)이 지났어요.<br>담당 팀장님께 다시 보내 달라고 해 주세요.</p>
</div></body></html>`;
  return new Response(html, { status, headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" } });
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TAX_SHARE_TOKEN_RE.test(token)) return gone(404);
  try {
    const share = await getTaxShare(token);
    if (!share) return gone(404);
    const age = Date.now() - Date.parse(share.sharedAt);
    if (!(age >= 0 && age <= TAX_SHARE_DAYS * 86_400_000)) return gone(410);
    const found = await getTaxRequest(share.requestId);
    const file = found?.issuedFiles?.find((f) => f.path === share.path);
    if (!file) return gone(404); // 신청이 지워졌거나 본사가 그 파일을 뗌
    const url = await taxFileUrl(file.path, 300);
    if (!url) return gone(404);
    return new Response(null, { status: 302, headers: { ...HEADERS, Location: url } });
  } catch (e) {
    console.error("[tax share]", e);
    return gone(500);
  }
}
