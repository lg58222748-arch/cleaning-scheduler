// 세무 신청 저장 — app_settings 표에 신청 1건 = 1줄 (key 'tax_request:<id>', value = TaxRequest).
//   표를 새로 만들지 않고 이미 있는 key/value 표를 씀 (지도 설정은 key 'map' 한 줄만 읽어서 서로 안 섞임).
//   규칙·자료형은 lib/taxRequestRules.ts. 서버(API)에서만 부름.
//   첨부 파일(세금계산서 — 사업자등록증)은 비공개 저장 공간 'tax-request-files' (없으면 첫 올리기 때 만듦). 볼 때는 잠깐 쓰는 서명 주소.
import { createHmac } from "node:crypto";
import { supabase } from "@/lib/supabase";
import type { TaxRequest } from "@/lib/taxRequestRules";

const PREFIX = "tax_request:";
const PAGE = 1000;

type Row = { key: string; value: TaxRequest | null };

function rowsToRequests(rows: Row[] | null): TaxRequest[] {
  return (rows ?? []).map((r) => r.value).filter((v): v is TaxRequest => !!v && typeof v === "object" && !!v.id);
}

export function newTaxRequestId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** 전부 (status 를 주면 그 상태만). 건수가 늘어도 빠지지 않게 1,000줄씩 끝까지 읽음 */
export async function listTaxRequests(opts: { status?: TaxRequest["status"] } = {}): Promise<TaxRequest[]> {
  const out: TaxRequest[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from("app_settings").select("key, value").like("key", `${PREFIX}%`);
    if (opts.status) q = q.eq("value->>status", opts.status);
    const { data, error } = await q.order("key").range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...rowsToRequests(data as Row[] | null));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

/** 일정 여러 개에 딸린 신청 */
export async function listTaxRequestsBySchedules(scheduleIds: string[]): Promise<TaxRequest[]> {
  const out: TaxRequest[] = [];
  for (let i = 0; i < scheduleIds.length; i += 150) {
    const { data, error } = await supabase
      .from("app_settings")
      .select("key, value")
      .like("key", `${PREFIX}%`)
      .in("value->>scheduleId", scheduleIds.slice(i, i + 150));
    if (error) throw new Error(error.message);
    out.push(...rowsToRequests(data as Row[] | null));
  }
  return out;
}

export async function getTaxRequest(id: string): Promise<TaxRequest | null> {
  const { data, error } = await supabase.from("app_settings").select("key, value").eq("key", `${PREFIX}${id}`).maybeSingle();
  if (error) throw new Error(error.message);
  return rowsToRequests(data ? [data as Row] : [])[0] ?? null;
}

export async function saveTaxRequest(req: TaxRequest, by: string): Promise<void> {
  const { error } = await supabase
    .from("app_settings")
    .upsert({ key: `${PREFIX}${req.id}`, value: req, updated_at: new Date().toISOString(), updated_by: by }, { onConflict: "key" });
  if (error) throw new Error(error.message);
}

// 본사가 시트에서 지운 신청 — 줄을 없애지 않고 'tax_trash:<id>' 로 옮김.
//   'tax_request:' 로 시작하는 줄만 읽는 위 함수들에는 안 잡혀서 앱·시트·세무조회·건수 어디에도 안 나옴. 붙은 파일은 그대로 둠.
const TRASH_PREFIX = "tax_trash:";
export async function trashTaxRequest(req: TaxRequest, by: string): Promise<void> {
  const now = new Date().toISOString();
  const put = await supabase
    .from("app_settings")
    .upsert({ key: `${TRASH_PREFIX}${req.id}`, value: { ...req, deletedAt: now, deletedBy: by }, updated_at: now, updated_by: by }, { onConflict: "key" });
  if (put.error) throw new Error(put.error.message);
  const del = await supabase.from("app_settings").delete().eq("key", `${PREFIX}${req.id}`);
  if (del.error) throw new Error(del.error.message);
}

// ── 발행본을 고객에게 보내는 주소 — 'tax_share:<token>' 한 줄 = 파일 하나 (2026-12-29 대표님:
//   "발행본 같은 경우 다운로드 받거나 카톡으로 보내거나 문자로 보낼 수 있는 기능이 있어야") ──
//   token 은 짐작할 수 없는 22글자. 주소(/d/<token>)는 신청·파일이 남아 있고 보낸 지 TAX_SHARE_DAYS 일 안일 때만 열림.
//   같은 날 대표님: "카톡 보내기 문자보내기 했을 때 렉이 오지게 걸리는데" — 누를 때마다 서버에서 주소를 받아 오느라 느렸음.
//   → token 을 신청·파일마다 늘 같은 값(서버만 아는 값으로 만든 것)으로 바꿔서 신청 내역을 내려줄 때 주소를 같이 줌. 앱은 누르는 순간 바로 엶.
const SHARE_PREFIX = "tax_share:";
export type TaxShare = { token: string; requestId: string; path: string; sharedAt: string; by: string };
const toShare = (v: unknown): TaxShare | null => {
  const x = v as Partial<TaxShare> | null;
  return x && typeof x === "object" && x.token && x.requestId && x.path ? (x as TaxShare) : null;
};
export async function getTaxShare(token: string): Promise<TaxShare | null> {
  const { data, error } = await supabase.from("app_settings").select("key, value").eq("key", `${SHARE_PREFIX}${token}`).maybeSingle();
  if (error) throw new Error(error.message);
  return toShare((data as { value?: unknown } | null)?.value);
}
/** 그 파일의 token — 신청·파일이 같으면 늘 같은 값. 서버만 아는 값으로 만들어서 밖에서는 짐작할 수 없음 */
export function taxShareToken(requestId: string, path: string): string {
  return createHmac("sha256", process.env.EXTERNAL_API_KEY || "tax-share").update(`${requestId}\n${path}`).digest("base64url").slice(0, 22);
}
/** 보낼 주소 기록이 아직 없는 파일만 만들어 둠 — 있는 기록은 그대로 (30일 세는 날짜를 건드리지 않음) */
export async function ensureTaxShares(items: { requestId: string; path: string }[], by: string): Promise<void> {
  const now = new Date().toISOString();
  for (let i = 0; i < items.length; i += 200) {
    const rows = items.slice(i, i + 200).map((x) => {
      const token = taxShareToken(x.requestId, x.path);
      return { key: `${SHARE_PREFIX}${token}`, value: { token, requestId: x.requestId, path: x.path, sharedAt: now, by } satisfies TaxShare, updated_at: now, updated_by: by };
    });
    const { error } = await supabase.from("app_settings").upsert(rows, { onConflict: "key", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
}
export async function saveTaxShare(share: TaxShare): Promise<void> {
  const { error } = await supabase
    .from("app_settings")
    .upsert({ key: `${SHARE_PREFIX}${share.token}`, value: share, updated_at: share.sharedAt, updated_by: share.by }, { onConflict: "key" });
  if (error) throw new Error(error.message);
}

// ── 첨부 파일 (세금계산서 — 사업자등록증 · 본사 발행본) ──
const FILE_BUCKET = "tax-request-files";
const FILE_BUCKET_MAX = 10 * 1024 * 1024;
let fileBucketReady = false;

async function ensureFileBucket(): Promise<void> {
  if (fileBucketReady) return;
  const got = await supabase.storage.getBucket(FILE_BUCKET);
  if (!got.data) {
    const made = await supabase.storage.createBucket(FILE_BUCKET, { public: false, fileSizeLimit: FILE_BUCKET_MAX });
    if (made.error && !/already exists/i.test(made.error.message)) throw new Error(`저장 공간 준비 실패: ${made.error.message}`);
  }
  fileBucketReady = true;
}

/** 브라우저가 파일을 바로 올릴 주소 (서버를 안 거쳐서 큰 사진도 됨) */
export async function signTaxFileUpload(path: string): Promise<string> {
  await ensureFileBucket();
  const { data, error } = await supabase.storage.from(FILE_BUCKET).createSignedUploadUrl(path);
  if (error || !data?.signedUrl) throw new Error(error?.message || "올릴 준비를 하지 못했어요");
  return data.signedUrl;
}

/** 볼 수 있는 주소 (기본 10분) — 파일이 없으면 null. 올라갔는지 확인하는 데도 씀 */
//   downloadName 을 주면 열지 않고 그 이름으로 내려받는 주소 (앱의 '저장')
export async function taxFileUrl(path: string, seconds = 600, downloadName?: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(FILE_BUCKET).createSignedUrl(path, seconds);
  if (error || !data?.signedUrl) return null;
  // 내려받는 이름은 직접 붙임 — 라이브러리(storage-js 2.103)의 download 옵션은 한글 이름을 두 번 바꿔서 깨진 이름으로 받아짐
  return downloadName ? `${data.signedUrl}${data.signedUrl.includes("?") ? "&" : "?"}download=${encodeURIComponent(downloadName)}` : data.signedUrl;
}

/** 여러 파일의 보는 주소를 한 번에 (경로 → 주소) — 앱 신청 내역과 같이 내려줌. 없는 파일은 빠지고, 실패하면 빈 값(앱은 누를 때 따로 받아 옴) */
export async function taxFileUrls(paths: string[], seconds: number): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const uniq = [...new Set(paths.filter(Boolean))];
  if (uniq.length === 0) return out;
  const { data, error } = await supabase.storage.from(FILE_BUCKET).createSignedUrls(uniq, seconds);
  if (error || !data) return out;
  for (const d of data) if (d.path && d.signedUrl && !d.error) out[d.path] = d.signedUrl;
  return out;
}

/** 그 폴더에 최근 올라온 파일 수 — 링크 신청 첨부가 한꺼번에 몰리는 것 막는 데 씀 (세지 못하면 0) */
export async function countRecentTaxFiles(folder: string, withinMs: number): Promise<number> {
  const { data, error } = await supabase.storage.from(FILE_BUCKET).list(folder, { limit: 100, sortBy: { column: "created_at", order: "desc" } });
  if (error || !data) return 0;
  const since = Date.now() - withinMs;
  return data.filter((f) => Date.parse(String(f.created_at || "")) >= since).length;
}

export async function removeTaxFile(path: string): Promise<void> {
  await supabase.storage.from(FILE_BUCKET).remove([path]);
}
