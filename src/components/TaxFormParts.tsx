"use client";

// 세무 탭 신청 폼 — 홈택스 발급 화면 모양 조각 (구역 제목 · 칸 이름/값 표 · 라디오 · 단추)
//   2026-12-29 대표님(홈택스 현금영수증 발급 · 전자세금계산서 발급 화면 두 장): "현금영수증은 1번 이미지, 세금계산서는 2번 이미지로
//   나오게끔 … 팀장들이 실제로 세금계산서 현금영수증 입력하는 것처럼 시키려는 것".
//   홈택스는 넓은 화면용 표라, 폰에서는 같은 칸 이름·순서·색을 '이름 | 값' 한 줄씩으로 세워서 보여 줌.
//   색: 거래정보 = 옅은 청록, 공급자 = 옅은 빨강, 공급받는자 = 옅은 파랑 (홈택스와 같은 구분).
import { createContext, useContext, type ReactNode } from "react";

export type HtTone = "teal" | "red" | "blue";
const TONE: Record<HtTone, { line: string; label: string; side: string }> = {
  teal: { line: "border-[#b5d5d5]", label: "bg-[#edf6f5]", side: "" },
  red: { line: "border-[#f2b8b8]", label: "bg-[#fff1f1]", side: "bg-[#ffd0d0] text-[#b93a3a]" },
  blue: { line: "border-[#aebcf2]", label: "bg-[#eef1ff]", side: "bg-[#d3dbfb] text-[#3848b0]" },
};
const ToneCtx = createContext<HtTone>("teal");

/** 구역 제목 — 홈택스의 '◎ 거래정보 등록' */
export function HtSection({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex items-center gap-1.5 pt-1.5">
      <span className="shrink-0 w-[11px] h-[11px] rounded-full border-[3px] border-blue-500 bg-white" aria-hidden />
      {/* 제목은 한 줄로 — 좁은 폰에서 옆 설명이 길면 설명 쪽이 줄바꿈됨 ("고객 정 / 보"로 쪼개지지 않게) */}
      <span className="shrink-0 whitespace-nowrap text-[15px] font-bold text-gray-900">{children}</span>
      {note && <span className="min-w-0 text-[11px] leading-tight text-gray-400 break-keep">{note}</span>}
    </div>
  );
}

/** 표 한 덩어리. side 를 주면 왼쪽에 세로 글자 칸(공급자 · 공급받는자) */
export function HtTable({ tone = "teal", side, children }: { tone?: HtTone; side?: string; children: ReactNode }) {
  const t = TONE[tone];
  return (
    <ToneCtx.Provider value={tone}>
      <div className="flex">
        {side && (
          <div
            className={`shrink-0 w-7 flex items-center justify-center text-[13px] font-bold border-t border-l border-b ${t.line} ${t.side}`}
            style={{ writingMode: "vertical-rl", textOrientation: "upright", letterSpacing: "0.12em" }}
          >
            {side}
          </div>
        )}
        <div className={`min-w-0 flex-1 border-t border-l ${t.line}`}>{children}</div>
      </div>
    </ToneCtx.Provider>
  );
}

/** 한 줄 — 칸 이름 | 값. required = 빨간 별 */
export function HtRow({ label, required, narrow, children }: { label: ReactNode; required?: boolean; narrow?: boolean; children: ReactNode }) {
  const t = TONE[useContext(ToneCtx)];
  return (
    <div className="flex">
      <div className={`shrink-0 ${narrow ? "w-[78px]" : "w-[104px]"} flex items-center px-2 py-2 text-[13px] leading-tight text-gray-800 break-keep border-b border-r ${t.line} ${t.label}`}>
        <span>{required && <span className="text-red-500 mr-0.5">*</span>}{label}</span>
      </div>
      <div className={`min-w-0 flex-1 px-2 py-1.5 bg-white border-b border-r ${t.line} flex flex-col justify-center gap-1`}>{children}</div>
    </div>
  );
}

/** 여러 칸을 가로로 나눈 줄 (합계금액 | 공급가액 | 세액 · 품목 줄). head = 칸 이름 줄인지 */
export function HtCols({ cols, head, children }: { cols: string; head?: boolean; children: ReactNode[] }) {
  const t = TONE[useContext(ToneCtx)];
  return (
    <div className="grid" style={{ gridTemplateColumns: cols }}>
      {children.map((c, i) => (
        <div
          key={i}
          className={`min-w-0 border-b border-r ${t.line} ${
            head ? `${t.label} px-1 py-1.5 text-center text-[13px] text-gray-800` : "bg-white px-1.5 py-1.5 flex items-center justify-center text-[14px] text-gray-900"
          }`}
        >
          {c}
        </div>
      ))}
    </div>
  );
}

/** 홈택스 라디오 (여 / 부 · 과세 / 면세 · 청구 / 영수) */
export function HtRadio<T extends string>({ name, value, options, onChange }: { name: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-0.5">
      {options.map(([v, label]) => (
        // whitespace-nowrap: 좁은 폰에서 '포함'이 '포 / 함'처럼 글자마다 줄이 바뀌던 것 — 자리가 모자라면 항목째로 다음 줄로
        <label key={v} className="inline-flex items-center gap-1.5 py-1 text-[15px] text-gray-900 select-none whitespace-nowrap">
          <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} className="w-[18px] h-[18px] shrink-0 accent-blue-600" />
          {label}
        </label>
      ))}
    </span>
  );
}

/** 적는 칸 */
export const HT_INPUT = "w-full min-w-0 border border-gray-400 rounded-[4px] px-2 py-2 text-[15px] bg-white focus:outline-none focus:border-blue-500";
/** 본사가 채우거나 자동으로 정해지는 칸 (회색 상자) */
export const HT_FIXED = "w-full min-w-0 rounded-[4px] px-2 py-2 text-[14px] bg-gray-100 border border-gray-200 text-gray-600";
/** 왼쪽 단추 (발급메인 · 초기화) */
export const HT_BTN_LINE = "px-5 py-2.5 rounded-md border border-blue-500 bg-white text-blue-600 text-[15px] font-semibold active:bg-blue-50";
/** 오른쪽 단추 (발급요청 · 발급하기) */
export const HT_BTN_MAIN = "px-6 py-2.5 rounded-md bg-blue-600 text-white text-[15px] font-bold active:bg-blue-700 disabled:bg-gray-300";
