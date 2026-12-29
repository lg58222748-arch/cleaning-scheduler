// 세무 신청 저장 — app_settings 표에 신청 1건 = 1줄 (key 'tax_request:<id>', value = TaxRequest).
//   표를 새로 만들지 않고 이미 있는 key/value 표를 씀 (지도 설정은 key 'map' 한 줄만 읽어서 서로 안 섞임).
//   규칙·자료형은 lib/taxRequestRules.ts. 서버(API)에서만 부름.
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
