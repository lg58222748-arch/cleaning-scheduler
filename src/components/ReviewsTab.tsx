"use client";

// 후기 탭 — 고객만족도 조사 응답 (CRM 이 청소 다음 날 문자로 받은 것). 2026-12-01 대표님 요청.
//   현장팀: 본인 팀 후기만 / 대표·관리자·일정관리자: 전부 + 팀 고르기. 이름·연락처(눌러서 전화)·평점·내용 다 보임 (AS 진행용).
//   걸러내기는 서버(/api/reviews)가 로그인 확인 후 함.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "@/types";

type Mark = "좋았어요" | "보통" | "아쉬워요";
type Review = {
  code: string; day: string; scheduleId: string; team: string; kind: string; name: string; phone: string;
  response: { at: string; star: number; time: Mark; clean: Mark; kind: Mark; memo: string; wantCall: boolean };
  handled: { at: string; by: string; note?: string } | null;
};
type Sort = "new" | "low" | "high";

const LOW = 2; // 별 2개 이하 = 빨갛게 (CRM 과 같은 기준)
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const dayLabel = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}(${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;
const atLabel = (iso: string) => {
  const k = new Date(Date.parse(iso) + 9 * 3600_000).toISOString();
  return `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))} ${k.slice(11, 16)}`;
};
const fmtPhone = (p: string) => (p.length === 11 ? `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}` : p.length === 10 ? `${p.slice(0, 3)}-${p.slice(3, 6)}-${p.slice(6)}` : p);
const markCls = (m: Mark) => (m === "좋았어요" ? "text-emerald-600" : m === "아쉬워요" ? "text-red-600 font-semibold" : "text-gray-500");
const short = (m: Mark) => (m === "좋았어요" ? "좋음" : m === "아쉬워요" ? "아쉬움" : "보통");

export default function ReviewsTab({ user, active }: { user: User; active: boolean }) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [sent, setSent] = useState<Record<string, number>>({});
  const [scope, setScope] = useState<"all" | "mine">("mine");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [team, setTeam] = useState("");
  const [sort, setSort] = useState<Sort>("new");

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const r = await fetch("/api/reviews", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: user.username, password: user.password }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error ?? `불러오지 못했어요 (${r.status})`); return; }
      setReviews(j.reviews ?? []); setSent(j.sent ?? {}); setScope(j.scope === "all" ? "all" : "mine"); setLoaded(true);
    } catch {
      setErr("인터넷 연결을 확인해 주세요");
    } finally { setLoading(false); }
  }, [user.username, user.password]);

  // 탭을 처음 열 때만 불러옴 (앱 켤 때마다 받지 않게)
  useEffect(() => { if (active && !loaded && !loading) load(); }, [active, loaded, loading, load]);

  const teams = useMemo(() => {
    const m = new Map<string, { n: number; sum: number; low: number }>();
    for (const r of reviews) { const k = r.team || "-"; const o = m.get(k) ?? { n: 0, sum: 0, low: 0 }; o.n++; o.sum += r.response.star; if (r.response.star <= LOW) o.low++; m.set(k, o); }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [reviews]);

  const list = useMemo(() => {
    const l = team ? reviews.filter((r) => (r.team || "-") === team) : reviews;
    const byNew = (a: Review, b: Review) => b.response.at.localeCompare(a.response.at);
    return [...l].sort((a, b) => (sort === "low" ? a.response.star - b.response.star : sort === "high" ? b.response.star - a.response.star : 0) || byNew(a, b));
  }, [reviews, team, sort]);

  const avg = list.length ? list.reduce((s, r) => s + r.response.star, 0) / list.length : 0;
  const lowN = list.filter((r) => r.response.star <= LOW).length;
  const sentN = scope === "all" ? (team ? sent[team] ?? 0 : Object.values(sent).reduce((a, b) => a + b, 0)) : (sent[user.name] ?? 0);

  return (
    <div className="h-full overflow-y-auto bg-gray-50">
      <div className="p-3 space-y-2 pb-24 max-w-lg mx-auto">
        {/* 요약 */}
        <div className="bg-white rounded-xl border border-gray-200 p-3">
          <div className="flex items-center justify-between">
            <div className="text-base font-bold text-gray-900">{scope === "all" ? "고객 후기" : `${user.name} 팀 후기`}</div>
            <button type="button" onClick={load} disabled={loading} className="text-xs text-blue-500 disabled:text-gray-300">{loading ? "불러오는 중…" : "새로고침"}</button>
          </div>
          <div className="mt-1 flex items-baseline gap-3 text-sm">
            <span className="text-amber-500 font-bold text-lg">★ {list.length ? avg.toFixed(1) : "-"}</span>
            <span className="text-gray-600">후기 {list.length}건{sentN ? ` / 보낸 ${sentN}` : ""}</span>
            {lowN > 0 && <span className="text-red-600 font-semibold">별 2개 이하 {lowN}</span>}
          </div>
          {scope === "all" && teams.length > 0 && (
            <select value={team} onChange={(e) => setTeam(e.target.value)} className="mt-2 w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white">
              <option value="">전체 팀 ({reviews.length}건)</option>
              {teams.map(([t, o]) => (
                <option key={t} value={t}>{t} — {o.n}건 · ★{(o.sum / o.n).toFixed(1)}{o.low ? ` · 낮음 ${o.low}` : ""}</option>
              ))}
            </select>
          )}
          <div className="mt-2 flex gap-1">
            {([["new", "최신순"], ["low", "별점 낮은순"], ["high", "별점 높은순"]] as [Sort, string][]).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setSort(k)}
                className={`px-2.5 py-1 rounded-full text-xs border ${sort === k ? "bg-blue-500 border-blue-500 text-white font-semibold" : "bg-white border-gray-300 text-gray-600"}`}>{label}</button>
            ))}
          </div>
        </div>

        {err && <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg p-3">{err}</div>}
        {loaded && !err && list.length === 0 && <div className="text-center text-sm text-gray-400 py-10">아직 후기가 없어요</div>}

        {/* 후기 카드 */}
        {list.map((r) => {
          const low = r.response.star <= LOW;
          return (
            <div key={r.code} className={`bg-white rounded-xl border p-3 ${low ? "border-red-300 bg-red-50/40" : "border-gray-200"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`text-lg leading-none ${low ? "text-red-500" : "text-amber-400"}`}>
                  {"★".repeat(r.response.star)}<span className="text-gray-200">{"★".repeat(5 - r.response.star)}</span>
                </span>
                <span className="text-xs text-gray-400">{atLabel(r.response.at)}</span>
              </div>
              <div className="mt-1 text-sm text-gray-700">
                {dayLabel(r.day)} {r.kind}{scope === "all" && r.team ? <span className="text-gray-500"> · {r.team} 팀</span> : null}
              </div>
              <div className="mt-1 flex items-center gap-2 text-sm">
                <span className="font-semibold text-gray-900">{r.name || "고객"}</span>
                {r.phone && <a href={`tel:${r.phone}`} className="text-blue-600 underline">{fmtPhone(r.phone)}</a>}
                {r.response.wantCall && <span className="ml-auto text-[11px] px-1.5 py-0.5 rounded bg-red-600 text-white font-semibold">연락 원함</span>}
              </div>
              <div className="mt-1 text-xs">
                시간 <span className={markCls(r.response.time)}>{short(r.response.time)}</span>
                <span className="text-gray-300"> · </span>청소 <span className={markCls(r.response.clean)}>{short(r.response.clean)}</span>
                <span className="text-gray-300"> · </span>친절 <span className={markCls(r.response.kind)}>{short(r.response.kind)}</span>
              </div>
              {r.response.memo && <div className="mt-2 text-sm text-gray-800 whitespace-pre-wrap break-words bg-gray-50 rounded-lg p-2">{r.response.memo}</div>}
              {r.handled && <div className="mt-1 text-[11px] text-gray-500">처리: {atLabel(r.handled.at)} {r.handled.note || ""}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
