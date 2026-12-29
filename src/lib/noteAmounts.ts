// 일정 본문(영업탭 확정 양식)에서 '이 일정 서비스'의 견적·예약금·잔금 읽기.
//   영업탭에서 서비스마다 날짜를 따로 잡으면 달력에 [1/3] [2/3] [3/3] 세 일정으로 나뉘는데 본문은 셋 다 같은 글이라
//   (► 입주청소 … ► 새집증후군 … ► 줄눈시공 … 총 예약금 …) 맨 처음 나오는 금액만 읽으면 세 일정 모두 청소 금액이 됨.
//   대표님 2026-12-29: "청소 170000원 새집증후군 70000원 줄눈시공 40000원 이거든 근데 다 170000원으로 등록되네"
//   → 그 일정의 서비스('원래제목 … [2/3]/새집증후군') 구역에 적힌 금액을 읽음.
//   CRM 세무조회도 같은 규칙 (saejip-crm src/lib/accounting-extract.ts ownServiceAmounts) — 고칠 땐 둘 다.

export type ServiceAmounts = { service: string; quote: number; deposit: number; balance: number };

const lines = (note: string) => String(note || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>|<p[^>]*>/gi, "\n").replace(/&nbsp;/gi, " ").split(/\r?\n/);
const won = (raw: string | undefined) => Number(String(raw ?? "").replace(/\D/g, "")) || 0;

/** 본문의 '► 서비스' 구역별 견적·예약금·잔금 (구역은 다음 ► · 가로줄 · '총 …' · '11)상담사 특이사항' 에서 끝남) */
export function serviceSectionsOfNote(note: string): ServiceAmounts[] {
  const out: ServiceAmounts[] = [];
  let cur: ServiceAmounts | null = null;
  for (const raw of lines(note)) {
    const line = raw.trim();
    const head = line.match(/^[►▶▸]\s*(.+)$/);
    if (head) { cur = { service: head[1].trim(), quote: 0, deposit: 0, balance: 0 }; out.push(cur); continue; }
    if (!cur) continue;
    if (/^[─━—=-]{4,}/.test(line) || /^총\s*(?:견적|예약|잔)/.test(line) || /^11\s*\)/.test(line)) { cur = null; continue; }
    if (!cur.quote) cur.quote = won(line.match(/견적금액(?:\s*\([^)]*\))?\s*[:：]\s*([\d,]+)/)?.[1]);
    if (!cur.deposit) cur.deposit = won(line.match(/(?:예\s*약\s*금|계\s*약\s*금)\s*[:：]\s*([\d,]+)/)?.[1]);
    if (!cur.balance) cur.balance = won(line.match(/(?:잔\s*금|잔\s*액|잔\s*여\s*금)\s*[:：]\s*([\d,]+)/)?.[1]);
  }
  return out;
}

export type SplitInfo = { index: number; total: number; service: string };
const SPLIT_COUNT = /\[(\d+)\s*\/\s*(\d+)\]\s*\/\s*(.+)$/;
function splitFrom(text: string): SplitInfo | null {
  const m = (text || "").trim().match(SPLIT_COUNT);
  if (!m) return null;
  const index = Number(m[1]), total = Number(m[2]);
  return index >= 1 && total >= index ? { index, total, service: m[3].trim() } : null;
}

const svcKey = (x: string) => (x || "").replace(/\s+/g, "");

/** 구역 이름으로 고르기 — 못 고르면 null */
function pickByName(sections: ServiceAmounts[], split: SplitInfo): ServiceAmounts | null {
  const named = sections.filter((x) => svcKey(x.service));
  const want = svcKey(split.service);
  // ① 일정의 서비스가 구역 이름으로 시작 (같거나 뒤에 '/메모') — 여러 개면 가장 긴 이름
  let best: ServiceAmounts | null = null;
  for (const x of named) if (want.startsWith(svcKey(x.service)) && (!best || svcKey(x.service).length > svcKey(best.service).length)) best = x;
  if (best) {
    // 같은 이름 구역이 둘 이상이면(예: 탄성코트 · 탄성코트) 이름으로는 못 가림 → 순서로
    const key = svcKey(best.service);
    const twins = named.filter((x) => svcKey(x.service) === key).length > 1;
    if (!twins) return best;
    return sections.length === split.total ? sections[split.index - 1] ?? best : best;
  }
  // ② 구역 이름이 일정의 서비스('/' 앞)로 시작하거나 그 말을 담고 있음 — 예: 일정 '입주청소' ↔ 구역 '입주청소 + 컬비'
  const first = svcKey(split.service.split("/")[0]);
  if (first) {
    const starts = named.filter((x) => svcKey(x.service).startsWith(first));
    if (starts.length === 1) return starts[0];
    const has = named.filter((x) => svcKey(x.service).includes(first));
    if (has.length === 1) return has[0];
  }
  return null;
}

function pickOwn(sections: ServiceAmounts[], all: SplitInfo[]): ServiceAmounts | null {
  const cands = all.filter((c) => c.total >= 2);
  if (!cands.length || sections.length < 2) return null;
  for (const c of cands) { const hit = pickByName(sections, c); if (hit) return hit; }
  // ③ 이름으로 못 고르면 순서로 — 구역 수가 나뉜 수와 같을 때만
  for (const c of cands) if (sections.length === c.total) return sections[c.index - 1] ?? null;
  return null;
}

/** 나뉜 예약의 몇 번째·무슨 서비스인지 — ① 달력 제목 ② 본문 '원래제목' 줄 순서.
 *  제목이 그 일정의 이름. 본문 첫 줄은 짝 일정의 글이 통째로 복사돼 들어와 다른 서비스로 적힌 일정이 있음(실제 884줄 중 39줄).
 *  제목에 없을 때(입금 전 'u실장/미입금/고객' 등)는 본문 줄. service = '[2/3]/' 뒤 전부 (달력 메모가 '/메모' 로 붙어 있을 수 있음) */
export function splitCandidates(note: string, title = ""): SplitInfo[] {
  const original = lines(note).map((l) => l.match(/원래제목\s*[:：]\s*(.*)$/)?.[1]).find((x) => x != null);
  return [splitFrom(title || ""), original != null ? splitFrom(original) : null].filter((x): x is SplitInfo => !!x);
}
export function splitOfNote(note: string, title = ""): SplitInfo | null {
  return splitCandidates(note, title)[0] ?? null;
}

/** 나뉜 예약([n/m], m ≥ 2)이고 본문에 구역이 둘 이상이면 이 일정 서비스의 금액. 아니거나 못 고르면 null (→ 예전처럼 본문 첫 금액) */
export function ownServiceAmounts(note: string, title = ""): ServiceAmounts | null {
  return pickOwn(serviceSectionsOfNote(note), splitCandidates(note, title));
}
