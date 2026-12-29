"use client";

import { useState, useRef, useEffect } from "react";
import { showAlert, showConfirm } from "@/lib/dialog";
import { addUnassignedSchedule } from "@/lib/api";
import { missingCustomerInfo, fillCustomerLines } from "@/lib/customerInfoCheck";

interface SalesTabProps {
  userName: string;
  onCreated: () => void;
  isAdmin?: boolean;
  canEditTemplates?: boolean; // 영업팀 이상 (add/delete)
}

const ALL_SERVICES = ["입주청소", "거주청소(일반)", "거주청소(탈거)", "인테리어청소", "사이청소", "외부유리창", "새집증후군", "줄눈시공", "탄성코트", "나노코팅", "상판코팅", "에어컨청소(완전분해)"];
const TIME_SLOTS = ["오전", "오후", "시무", "사이"];
const TYPES = ["확장형", "비확장형", "부분비확장형"];

interface ServiceEntry {
  name: string;
  quote: string;
  deposit: string;
  discount?: string; // 할인 금액 — 견적금액과 예약금에서 같이 빠지고 잔금은 그대로 (양식 발송에서만 사용)
  appliedDiscount?: string; // 파싱한 양식의 "(N원 할인 적용)" 금액 — 견적·예약금엔 이미 빠져 있음 (최종 확정 양식에 다시 적는 용도)
}

interface ParsedSchedule {
  service: string;
  date: string;
  time: string;
}

/**
 * 지역별 예약금 가산금 (calcAutoDeposit 참고)
 *   - 수도권/기본: +20,000원 (기본값)
 *   - 부산/대구/울산: +10,000원
 * 지역이 다르면 입주청소·거주청소·인테리어청소·사이청소·외부유리창 카테고리의 예약금 자동 계산이 달라짐.
 */
export type SalesRegion = "default" | "south";  // south = 부산·대구·울산
export const REGION_DEPOSIT_ADDON: Record<SalesRegion, number> = {
  default: 20000,
  south: 10000,
};

interface FormSession {
  id: string;
  name: string;
  services: ServiceEntry[];
  pyeong: string;
  buildType: string;
  pyeongNote: string; // 구조 추가설명 (복층, 펜트하우스, 복도식 등)
  salesNote: string;
  copied: Set<string>;
  formText: string; // 양식 미리보기 편집 텍스트 (빈값이면 auto-generate)
  region: SalesRegion; // 지역 (예약금 가산금 결정)
}

interface ConfirmSession {
  parsedTextKey?: string; // 이 탭에 실제로 파싱해 넣은 내용(띄어쓰기 무시) — 같은 내용을 또 파싱하지 않게 하는 데 씀. 붙여넣기 칸(customerText)은 다음 손님 글로 바뀔 수 있어 따로 적어 둠
  id: string;
  name: string;
  services: ServiceEntry[];
  customerText: string;
  parsedName: string;
  parsedPhone: string;
  parsedAddr: string;
  parsedWishDate: string;
  parsedPyeong: string;
  parsedPyeongExtra: string; // 확장형/복층 등 구조 추가설명
  parsedNote: string;
  parsedQuote: string;
  parsedDeposit: string;
  parsedBalance: string;
  parsedDiscount: string; // ► 블록 없는 양식의 할인 금액 (parsedQuote 와 짝 — 이미 빠진 금액, 표시용)
  parsedSalesNote: string;
  calendarNote: string;
  schedules: ParsedSchedule[];
  confirmMsg: string;
  confirmed: boolean;
  postDone: number[];
  copied: Set<string>;
  saved: boolean; // 캘린더 저장 완료 여부 — true 면 버튼 회색 + "저장 완료" 표시
  depositAccount?: "corp" | "personal"; // 양식 발송의 예약금 안내에서 고른 계좌 — 캘린더 저장 때 일정에 기록 (CRM 세무조회용)
}

// 상담사 특이사항 본문 전체(여러 줄) 추출 — "11)상담사 특이사항" 또는 "상담사 특이사항" 뒤부터
// 공통 꼬리말(예약금은/최종 정산은 *, ──── 구분선, 확인 차원에서)까지를 자르고 반환.
function extractSalesNote(text: string): string {
  if (!text) return "";
  const m = text.match(/(?:11[.)]\s*)?상담사\s*특이사항\s*[:：]?\s*([\s\S]*)$/);
  if (!m) return "";
  let content = m[1];
  content = content.split(/\n\s*[*※]/)[0];
  content = content.split(/────+/)[0];
  // 상담사 특이사항이 비어 있으면 바로 "확인 차원에서 1~5번까지 …" 안내문이 오는데, 그게 특이사항으로 들어가던 문제 → 맨 앞도 자름
  content = content.split(/(?:^|\n)\s*확인\s*차원/)[0];
  return content.trim();
}

// 고객 특이사항 본문 전체(여러 줄) 추출 — "5)고객님 특이사항" 또는 "신경쓰고 싶은 곳 및 특이사항" 뒤부터
// 다음 섹션(──── / ► / 6) / 11) 상담사 특이사항 / 꼬리말 *) 까지를 자르고 반환.
// AI가 다음 줄 content 를 놓쳤을 때 보완용.
function extractCustomerNote(text: string): string {
  if (!text) return "";
  // 먼저 "상담사 특이사항" 이 있으면 그 앞까지만 (고객 ≠ 상담사 섞이지 않게)
  const cutoffIdx = text.search(/\d*[.)]?\s*상담사\s*특이사항/);
  const prefix = cutoffIdx >= 0 ? text.slice(0, cutoffIdx) : text;

  const m = prefix.match(/(?:\d+[.)]\s*)?(?:고객(?:님)?\s*)?(?:신경쓰고\s*싶은\s*곳\s*및\s*)?특이사항\s*[:：]?\s*([\s\S]*)$/);
  if (!m) return "";
  let content = m[1];
  // 구분선은 라인 시작(newline 또는 문자열 맨앞) 모두에서 끊어야 함 — 라벨 바로 뒤에 ──── 가 오는 경우 대비
  content = content.split(/(?:^|\n)\s*────+/)[0];
  content = content.split(/\n\s*\d+[.)]\s*(?:서비스|평수|견적|예\s*약|잔)/)[0];
  content = content.split(/\n\s*►/)[0];
  content = content.split(/\n\s*[*※]/)[0];
  // 선행 콜론/공백 제거 — AI가 ":" 만 뱉거나 라벨 잔여 콜론 방어
  const trimmed = content.trim().replace(/^[:：\s]+/, "").trim();
  // 구분선 / 콜론 / 공백 만 남으면 빈 값
  if (/^[:：\s─━\-=_]+$/.test(trimmed)) return "";
  return trimmed;
}

// "2026-11-30" → "월" (형식이 아니면 "") — 폰 시간대와 상관없게 UTC 로 계산
function weekdayOf(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return "";
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return isNaN(d.getTime()) ? "" : "일월화수목금토"[d.getUTCDay()];
}

// 날짜 고르는 칸 옆 요일 — 일요일 빨강·토요일 파랑 (배정탭 달력과 같은 색)
function WeekdayChip({ iso }: { iso: string }) {
  const dow = weekdayOf(iso);
  if (!dow) return null;
  const color = dow === "일" ? "text-red-500" : dow === "토" ? "text-blue-500" : "text-gray-700";
  return <span className={`self-center shrink-0 text-xs font-bold ${color}`}>{dow}요일</span>;
}

function wishDateToISO(wish: string): string {
  if (!wish) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(wish)) return wish;
  // 확정 양식을 다시 붙여넣으면 "2026-11-30(월) 오전(7~9시 사이 방문)" 처럼 뒤에 요일·시간대가 붙어 있음 → 앞의 날짜만
  const full = wish.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/);
  if (full) {
    const mo = parseInt(full[2], 10), d = parseInt(full[3], 10);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${full[1]}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  const m = wish.match(/(\d{1,2})[월\/\-]\s*(\d{1,2})/);
  if (!m) return "";
  const month = parseInt(m[1], 10);
  const day = parseInt(m[2], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  // 년도 미기재 → '현재 년도' 기준. 예전엔 candidate < now 이면 무조건 다음 해로 넘겨서
  // (예: 7월에 '5월 5일' 입력 → 2027-05-05) 27년으로 잘못 저장되는 문제가 있었음.
  // 이제 기본은 올해로 고정하고, 6개월 넘게 과거인 날짜만 연말→연초 경계로 보고 +1년.
  // (예: 12월에 '1월 3일' → 내년 1월. / 7월에 '5월 5일' → 올해 5월.)
  const now = new Date();
  const year = now.getFullYear();
  const candidate = new Date(year, month - 1, day);
  const sixMonthsAgo = new Date(year, now.getMonth() - 6, now.getDate());
  const finalYear = candidate < sixMonthsAgo ? year + 1 : year;
  return `${finalYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// 글 속에서 휴대폰 번호 찾기 — "010. 1234.5678" / "010 1234 5678" / "01012345678" → "010-1234-5678". 없으면 ""
// (사파리 구버전에서도 되게 lookbehind 는 안 씀)
function findPhone(text: string): string {
  const m = (text || "").match(/(?:^|\D)(01[016789])[\s.\-]*(\d{3,4})[\s.\-]*(\d{4})(?!\d)/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}

// 전화번호만 들어 있는 값이면 "010-1234-5678" 모양으로 통일 — 설명이 붙어 있으면 그대로 둠
function normalizePhone(v: string): string {
  const s = (v || "").trim();
  if (s && /^[\d\s.\-()]+$/.test(s)) {
    const p = findPhone(s);
    if (p) return p;
  }
  return s;
}

// 날짜처럼 생긴 글자가 있는지 — "1월3일", "1/3", "1.3", "2027-01-03"
function hasDatePattern(v: string): boolean {
  return /\d{1,2}\s*월\s*\d{1,2}/.test(v) || /(?:^|[^\d.])\d{1,2}[\/.\-]\d{1,2}(?![\d.])/.test(v) || /\d{4}-\d{1,2}-\d{1,2}/.test(v);
}

// 콜론 없이 "주소 동작구 상도로 …" 처럼 쓴 값이 진짜 주소처럼 생겼는지
// — 안내 문장("주소 누락방지를 위해서 … 하고있습니다")은 제외
function looksLikeAddress(v: string): boolean {
  const s = (v || "").trim();
  if (s.length < 4) return false;
  if (/(?:습니다|세요|해요|어요|아요|게요|까요)[.!?~^]*$/.test(s)) return false; // 문장으로 끝나면 안내문
  if (/누락|체크|작성|입금/.test(s)) return false; // 안내 문구에 나오는 낱말
  return /[시도군구읍면동리로길]/.test(s) || /아파트|오피스텔|빌라|맨션|자이|푸르지오|래미안|힐스|센트럴|캐슬|파크|타워|\d+\s*동|\d+\s*호/.test(s);
}

// "홍길동", "홍길동입니다", "홍길동님" → "홍길동" (한글 2~4자 이름이 아니면 "")
function cleanName(v: string): string {
  const s = (v || "").trim().replace(/\s*(?:입니다|이에요|예요|님)[.!~^]*$/, "");
  return /^[가-힣]{2,4}$/.test(s) ? s : "";
}

// 양식·예약금 안내에 원래 들어 있는 안내 문구 — 고객 답이 아님.
// 예) "(오전: 7시~9시, 오후: 1시~3시 사이 방문 선택)" 의 '시' 를 주소로 읽어버리던 문제
function isFormBoilerplate(line: string): boolean {
  return /^[(（<]/.test(line)
    || /방문\s*선택/.test(line)
    || /^(?:안녕하세요|확인\s*차원|체크\s*사항|감사합니다|번거롭|보내주시면)/.test(line)
    || /^1\s*번\s*[~∼\-]\s*5\s*번/.test(line);
}

// 유연한 필드 탐지 — 번호(1/2/3..) 위치가 다르거나 빠져도 라벨/내용 패턴으로 추출.
// API·regex 양쪽에서 공유. seed 는 기존에 확보한 값이 있으면 덮어쓰지 않음.
function detectFields(text: string, seed: { name?: string; phone?: string; addr?: string; wish?: string; note?: string } = {}) {
  let name = seed.name || "", phone = seed.phone || "", addr = seed.addr || "", wish = seed.wish || "", note = seed.note || "";
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  // Phase 1: 라벨 기반 매칭 (가장 신뢰도 높음, 번호 무관)
  // 콜론 뒤 값이 공백/콜론만 있는 경우는 절대 캡처하지 않음 (내용 있어야 매칭)
  const isRealContent = (v: string) => {
    const s = v.trim().replace(/^[:：\s]+/, "").trim();
    return s.length > 0 && !/^[:：\s─━\-=_]+$/.test(s);
  };
  for (const line of lines) {
    if (!name) { const m = line.match(/(?:^\d+[.)]\s*)?성함\s*[:：]\s*(.+)/); if (m && isRealContent(m[1])) name = m[1].trim(); }
    if (!phone) { const m = line.match(/(?:^\d+[.)]\s*)?(?:연락처|전화(?:번호)?)\s*[:：]\s*(.+)/); if (m && isRealContent(m[1])) phone = m[1].trim(); }
    if (!addr) { const m = line.match(/(?:^\d+[.)]\s*)?주소\s*[:：]\s*(.+)/); if (m && isRealContent(m[1])) addr = m[1].trim(); }
    // 희망날짜 — 콜론 있으면 그대로, 콜론 없으면 날짜처럼 생긴 값일 때만 ("4)청소희망날짜 1월3일")
    // (빈 칸 "4)청소희망날짜:" 는 isRealContent 가 걸러냄)
    if (!wish) { const m = line.match(/(?:^\d+[.)]\s*)?(?:[가-힣]*\s*)?희망\s*날짜\s*([:：])?\s*(.+)/); if (m && isRealContent(m[2]) && (m[1] || hasDatePattern(m[2]))) wish = m[2].trim(); }
    if (!wish) {
      // "날짜 : ..." (희망 없이) — 특이사항 라인 제외
      if (!/특이사항/.test(line)) {
        const m = line.match(/(?:^\d+[.)]\s*)?날짜\s*[:：]\s*(.+)/);
        if (m && isRealContent(m[1])) wish = m[1].trim();
      }
    }
    if (!note) {
      // "고객 특이사항" 은 매칭, "상담사 특이사항" 은 제외 — 콜론 필수
      if (!/상담사/.test(line)) {
        const m = line.match(/(?:^\d+[.)]\s*)?(?:고객(?:님)?\s*)?특이사항\s*[:：]\s*(.+)/);
        if (m && isRealContent(m[1]) && !/상담사/.test(m[1])) note = m[1].trim();
      }
    }
    // 콜론 없이 라벨만 붙여 쓴 답 — "이름 홍길동", "주소 동작구 상도로 …", "번호 010. 1234.5678", "핸드폰: 010…"
    // 줄 맨 앞 라벨만 보고, 값이 진짜 그 항목처럼 생겼을 때만 채움 (예약금 안내 "성함 주소 연락처만 …" 같은 문장 오인 방지)
    const bare = line.match(/^(?:\d+[.)]\s*)?(성함|이름|성명|고객명|주소|연락처|전화번호|전화|핸드폰번호|휴대폰번호|핸드폰|휴대폰|폰번호|번호)(?:\s*[:：]\s*|\s+)(.+)$/);
    if (bare) {
      const key = bare[1], val = bare[2].trim();
      if (/^(?:성함|이름|성명|고객명)$/.test(key)) {
        const p = findPhone(val);
        // "이름 홍길동 010-1234-5678" 처럼 한 줄에 번호까지 쓴 경우도 이름·번호 둘 다
        const nm = cleanName(val) || (p ? cleanName(val.split(/\s+/)[0]) : "");
        if (!name && nm) name = nm;
        if (!phone && nm && p) phone = p;
      } else if (key === "주소") {
        if (!addr && looksLikeAddress(val)) addr = val.replace(/\s*(?:입니다|이에요|예요)[.!~^]*$/, "");
      } else if (!phone) {
        const p = findPhone(val);
        if (p) phone = p;
      }
    }
  }

  // Phase 2: 라벨 없는 줄은 내용 패턴으로 분류 (번호만 있는 경우)
  for (const line of lines) {
    // 꼬리말(*예약금은, *최종 정산은) / 섹션 헤더(► 서비스) / 구분선(────) 은 스킵
    if (/^[*※►]/.test(line) || /^[─━\-=_]{3,}/.test(line)) continue;
    const body = line.replace(/^\d+[.)]\s*/, "").trim();
    if (!body) continue;
    // body 가 구분선/공백/콜론만이면 스킵
    if (/^[:：\s─━\-=_]+$/.test(body)) continue;
    // 이미 처리된 라벨 줄은 건너뜀 ("이름 ○○○ / 번호 010…" 처럼 콜론 없는 라벨 줄도 1단계에서 읽음)
    if (/^(성함|이름|성명|고객명|연락처|전화|번호|핸드폰|휴대폰|주소|평수|견적|예\s*약|잔\s*금|상담사|고객|서비스\s*종류|희망날짜|날짜\s*[:：])/.test(body)) continue;
    // 날짜·특이사항 칸("4)줄눈시공 희망날짜: …")은 1단계에서 읽음 + 빈 칸 줄("…:") — '시공'의 '시' 를 주소로 읽던 문제
    if (/희망\s*날짜|특이\s*사항/.test(body) || /[:：]$/.test(body)) continue;
    // 양식 안내 문구 — "(오전: 7시~9시 … 방문 선택)", "체크사항 보내주시면" 등
    if (isFormBoilerplate(body)) continue;

    // 전화번호 (010 으로 시작 10~11자리)
    const phoneClean = body.replace(/[-.\s]/g, "");
    if (!phone && /^01[016789]\d{7,8}$/.test(phoneClean)) {
      phone = phoneClean.replace(/(01[016789])(\d{3,4})(\d{4})/, "$1-$2-$3");
      continue;
    }
    // "최유리 010-3333-4444" 처럼 이름+번호 한 줄 — 이름 끝 '리' 를 주소로 읽지 않게
    const namePhoneLine = body.match(/^([가-힣]{2,4})\s+([\d\s.\-]+)$/);
    if (namePhoneLine && findPhone(namePhoneLine[2])) {
      if (!name) name = namePhoneLine[1];
      if (!phone) phone = findPhone(namePhoneLine[2]);
      continue;
    }
    // 날짜 (N월N일, N/N, N.N, YYYY-MM-DD)
    if (!wish && (/\d{1,2}\s*월\s*\d{1,2}/.test(body) || /^\d{1,2}[\/\.\-]\d{1,2}(?!\d)/.test(body) || /^\d{4}-\d{2}-\d{2}/.test(body))) {
      wish = body; continue;
    }
    // 한글 이름 (2~4자 단독)
    if (!name && /^[가-힣]{2,4}$/.test(body)) {
      name = body; continue;
    }
    // 주소 (시/도/군/구/읍/면/동/리/로/길 포함 또는 아파트명)
    if (!addr && (/[시도군구읍면동리]/.test(body) || /아파트|오피스텔|빌라|맨션|자이|푸르지오|래미안|힐스|센트럴|로얄|메르/.test(body))) {
      addr = body; continue;
    }
  }

  // Phase 2b: 양식 꼬리말(*) 뒤의 번호 답변 — "1. 이름 / 2. 주소 / 3. 전화 / 4. 날짜 / 5. 특이사항"
  // 고객이 양식 아래에 번호만 찍고 답변한 경우 번호별로 매핑 (note 는 여기서만 잡힐 수 있음)
  {
    const rawLines = text.split("\n").map((l) => l.trim());
    let lastStarIdx = -1;
    for (let i = rawLines.length - 1; i >= 0; i--) {
      if (rawLines[i].startsWith("*")) { lastStarIdx = i; break; }
    }
    if (lastStarIdx >= 0) {
      const customerLines: string[] = [];
      for (let i = lastStarIdx + 1; i < rawLines.length; i++) {
        if (rawLines[i]) customerLines.push(rawLines[i]);
      }
      // 번호 → 본문 맵
      const answers: Record<number, string> = {};
      for (let i = 0; i < customerLines.length; i++) {
        const m = customerLines[i].match(/^(\d+)[.)]\s*(.*)$/);
        if (m) {
          const num = parseInt(m[1], 10);
          let body = m[2].trim();
          // 다음 번호까지 멀티라인 병합
          for (let j = i + 1; j < customerLines.length; j++) {
            if (/^\d+[.)]/.test(customerLines[j])) break;
            if (customerLines[j]) body += " " + customerLines[j];
          }
          if (body && num >= 1 && num <= 10) answers[num] = body.trim();
        }
      }
      // 위치 기반 매핑: 1=성함, 2=주소, 3=전화, 4=날짜, 5=특이사항
      if (!name && answers[1] && /^[가-힣]{2,4}$/.test(answers[1])) name = answers[1];
      if (!addr && answers[2]) addr = answers[2];
      if (!phone && answers[3]) {
        const p = answers[3].replace(/[-.\s]/g, "");
        if (/^01[016789]\d{7,8}$/.test(p)) phone = p.replace(/(01[016789])(\d{3,4})(\d{4})/, "$1-$2-$3");
      }
      if (!wish && answers[4]) wish = answers[4];
      if (!note && answers[5]) note = answers[5];
    }
  }

  // Phase 3: 다중행 주소 — addr 뒤 라인에 번호/전화/날짜 패턴 없고 건물/호수스러우면 합침
  if (addr) {
    const addrIdx = lines.findIndex((l) => l.includes(addr));
    if (addrIdx >= 0 && addrIdx + 1 < lines.length) {
      const nextRaw = lines[addrIdx + 1];
      const hasPrefix = /^\d+[.)]/.test(nextRaw);
      const phoneCheck = nextRaw.replace(/[-.\s]/g, "");
      const isPhone = /^01[016789]\d{7,8}$/.test(phoneCheck);
      const isDate = /\d+\s*월\s*\d+/.test(nextRaw) || /^\d{1,2}[\/\.\-]\d{1,2}/.test(nextRaw) || /^\d{4}-\d{2}-\d{2}/.test(nextRaw);
      const looksLikeBuilding = /아파트|오피스텔|빌라|자이|푸르지오|래미안|힐스|센트럴|로얄|메르|관|\d+호$|\d+동\s*\d+호|[가-힣]+\s*\d+동|[가-힣]+\s*\d+호/.test(nextRaw);
      // 다음 줄이 다른 항목("번호 010…", "이름 …")이거나 번호가 들어 있거나 문장("…부탁드려요")이면 주소에 붙이지 않음
      const isOtherField = /^(?:성함|이름|성명|고객명|주소|연락처|전화|번호|핸드폰|휴대폰|날짜|희망|특이|요청)/.test(nextRaw) || !!findPhone(nextRaw);
      const isSentence = /(?:니다|요)[.!?~^ㅎㅋ]*$/.test(nextRaw);
      if (!hasPrefix && !isPhone && !isDate && !isOtherField && !isSentence && !isFormBoilerplate(nextRaw) && (looksLikeBuilding || /^[가-힣\d\s]+$/.test(nextRaw))) {
        addr = addr + " " + nextRaw.trim();
      }
    }
  }

  return { name, phone, addr, wish, note };
}

// 예비(정규식) 파싱 — AI 파싱이 안 될 때 씀. 화면 상태는 안 건드리고 읽은 값만 돌려줌
function regexExtract(t: string): { name: string; phone: string; addr: string; wish: string; note: string; salesNote: string } {
  // 유연한 필드 탐지 (라벨 기반 → 내용 기반)
  const detected = detectFields(t);
  let { name, phone, addr, wish, note } = detected;
  let salesNote = "";

  // 상담사 특이사항은 여러 줄 가능 — 전체 텍스트에서 추출
  const multiSales = extractSalesNote(t);
  if (multiSales) salesNote = multiSales;

  // 고객 특이사항도 여러 줄 가능 — detectFields 는 첫 줄만 잡으므로 보완
  const multiNote = extractCustomerNote(t);
  if (multiNote && multiNote.length > note.length) note = multiNote;

  // 3차: "1. 이름" 처럼 번호+이름 패턴 (라벨 없음)
  if (!name) {
    for (const line of t.split("\n").map((l) => l.trim()).filter(Boolean)) {
      const m1b = line.match(/^1[.)]\s*([가-힣]{2,4})\s*$/);
      if (m1b) { name = m1b[1].trim(); break; }
    }
  }

  // 4차: 양식 꼬리말(*) 이후의 자유형식 답변 — 번호 없이 이름/전화/날짜/주소 나열한 경우
  const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
  const freeLines: string[] = [];
  let lastStarIdx = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith("*")) { lastStarIdx = i; break; }
  }
  if (lastStarIdx >= 0) {
    for (let i = lastStarIdx + 1; i < lines.length; i++) {
      const l = lines[i].trim();
      if (l) freeLines.push(l);
    }
  }
  for (const line of freeLines) {
    // 라벨 붙은 줄("이름 ○○○", "주소 …", "번호 010…")은 1단계에서 이미 읽음 → 특이사항으로 들어가지 않게
    if (/^(?:\d+[.)]\s*)?(?:성함|이름|성명|고객명|주소|연락처|전화번호|전화|핸드폰번호|휴대폰번호|핸드폰|휴대폰|폰번호|번호)(?:\s*[:：]|\s+|$)/.test(line)) continue;
    const stripped = line.replace(/[-.\s]/g, "");
    if (!phone && /^01[016789]\d{7,8}$/.test(stripped)) { phone = stripped; continue; }
    const namePhone = line.match(/^([가-힣]{2,4})\s+([\d\s.\-]+)$/);
    if (namePhone && findPhone(namePhone[2])) {
      if (!name) name = namePhone[1];
      if (!phone) phone = findPhone(namePhone[2]);
      continue;
    }
    if (!wish && (/^\d{1,2}[\.\/-]\d{1,2}$/.test(line) || /^\d{4}$/.test(line) || /\d+월\s*\d+일/.test(line) || /^\d{4}-\d{2}-\d{2}$/.test(line) || hasDatePattern(line))) { wish = line; continue; }
    // 날짜 줄("1월3일 7~9시 부탁드립니다")의 '시' 를 주소로 읽지 않게
    if (!addr && !hasDatePattern(line) && !isFormBoilerplate(line) && (/[시도군구읍면동리로길]/.test(line) || /아파트|오피스텔|빌라|맨션|자이|푸르지오|래미안|힐스|센트럴/.test(line))) { addr = line; continue; }
    if (!name && /^[가-힣]{2,4}$/.test(line)) { name = line; continue; }
    // 이미 이름·날짜·주소·전화로 쓴 줄은 특이사항 아님 — "1월3일 7~9시 부탁드립니다" / 이름 줄이 특이사항에 들어가던 문제
    if (name && line === name) continue;
    if (hasDatePattern(line)) continue;
    if (addr && (addr.includes(line) || line.includes(addr))) continue;
    const linePhone = findPhone(line);
    if (linePhone && phone && linePhone.replace(/\D/g, "") === phone.replace(/\D/g, "")) continue;
    if (!note) { note = line; }
  }

  return { name, phone: normalizePhone(phone), addr, wish, note, salesNote };
}

function makeFormSession(name: string): FormSession {
  return { id: "f-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6), name, services: [], pyeong: "", buildType: "선택", pyeongNote: "", salesNote: "", copied: new Set(), formText: "", region: "default" };
}

// 붙여넣은 내용이 같은지 볼 때 쓰는 값 — 띄어쓰기·줄바꿈 차이는 같은 내용으로 봄
const sameTextKey = (t: string) => (t || "").replace(/\s+/g, " ").trim();

function makeConfirmSession(name: string): ConfirmSession {
  return {
    id: "c-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6), name,
    services: [], customerText: "",
    parsedName: "", parsedPhone: "", parsedAddr: "", parsedWishDate: "",
    parsedPyeong: "", parsedPyeongExtra: "", parsedNote: "", parsedQuote: "", parsedDeposit: "", parsedBalance: "", parsedDiscount: "", parsedSalesNote: "",
    calendarNote: "", schedules: [], confirmMsg: "", confirmed: false, postDone: [], copied: new Set(), saved: false,
  };
}

export default function SalesTab({ userName, onCreated, isAdmin = false, canEditTemplates = false }: SalesTabProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [confirmedToast, setConfirmedToast] = useState(false);

  // 세션 목록
  const [formSessions, setFormSessions] = useState<FormSession[]>(() => [makeFormSession("양식1")]);
  const [activeFormId, setActiveFormId] = useState<string>(() => formSessions[0].id);
  const [confirmSessions, setConfirmSessions] = useState<ConfirmSession[]>(() => [makeConfirmSession("확정1")]);
  const [activeConfirmId, setActiveConfirmId] = useState<string>(() => confirmSessions[0].id);

  // 활성 세션 (없으면 안전한 기본값)
  const activeForm: FormSession = formSessions.find(s => s.id === activeFormId) || formSessions[0];
  const activeConfirm: ConfirmSession = confirmSessions.find(s => s.id === activeConfirmId) || confirmSessions[0];

  function updateForm(patch: Partial<FormSession>) {
    setFormSessions(prev => prev.map(s => s.id === activeFormId ? { ...s, ...patch } : s));
  }
  function updateConfirm(patch: Partial<ConfirmSession>) {
    const targetId = parseTargetIdRef.current ?? activeConfirmId;
    setConfirmSessions(prev => prev.map(s => s.id === targetId ? { ...s, ...patch } : s));
  }
  // 양식발송은 단일 세션 (탭 없음). 예약확정은 여러 개 탭으로 관리.
  function renumberConfirm(list: ConfirmSession[]): ConfirmSession[] {
    return list.map((s, i) => ({ ...s, name: `확정${i + 1}` }));
  }
  function addConfirmSession() {
    const idx = confirmSessions.length;
    const c = makeConfirmSession(`확정${idx + 1}`);
    setConfirmSessions(prev => renumberConfirm([...prev, c]));
    setActiveConfirmId(c.id);
  }
  function removeConfirmSession(id: string) {
    if (confirmSessions.length <= 1) return;
    const idx = confirmSessions.findIndex(s => s.id === id);
    if (idx < 0) return;
    const nextConfirm = renumberConfirm(confirmSessions.filter(s => s.id !== id));
    setConfirmSessions(nextConfirm);
    if (activeConfirmId === id) {
      const newIdx = Math.max(0, idx - 1);
      setActiveConfirmId(nextConfirm[newIdx]?.id || nextConfirm[0]?.id);
    }
  }

  // 활성 세션 필드 접근용 별칭 (렌더/함수에서 사용)
  const services = activeForm.services;
  const pyeong = activeForm.pyeong;
  const buildType = activeForm.buildType;
  const pyeongNote = activeForm.pyeongNote;
  const salesNote = activeForm.salesNote;

  const customerText = activeConfirm.customerText;
  const parsedName = activeConfirm.parsedName;
  const parsedPhone = activeConfirm.parsedPhone;
  const parsedAddr = activeConfirm.parsedAddr;
  const parsedWishDate = activeConfirm.parsedWishDate;
  const parsedPyeong = activeConfirm.parsedPyeong;
  const parsedPyeongExtra = activeConfirm.parsedPyeongExtra;
  const parsedNote = activeConfirm.parsedNote;
  const parsedSalesNote = activeConfirm.parsedSalesNote;
  const calendarNote = activeConfirm.calendarNote;
  const schedules: ParsedSchedule[] = activeConfirm.schedules;
  const confirmMsg = activeConfirm.confirmMsg;
  const confirmed = activeConfirm.confirmed;
  const postDone = activeConfirm.postDone;
  const savedDone = activeConfirm.saved;

  // setter 래퍼 (기존 코드 호환)
  const setServices = (v: ServiceEntry[] | ((prev: ServiceEntry[]) => ServiceEntry[])) => updateForm({ services: typeof v === "function" ? v(activeForm.services) : v });
  const setPyeong = (v: string) => updateForm({ pyeong: v });
  const setBuildType = (v: string) => updateForm({ buildType: v });
  const setPyeongNote = (v: string) => updateForm({ pyeongNote: v });
  const setSalesNote = (v: string) => updateForm({ salesNote: v });
  const setFormText = (v: string) => updateForm({ formText: v });

  const setCustomerText = (v: string) => updateConfirm({ customerText: v });
  const setParsedName = (v: string) => updateConfirm({ parsedName: v });
  const setParsedPhone = (v: string) => updateConfirm({ parsedPhone: v });
  const setParsedAddr = (v: string) => updateConfirm({ parsedAddr: v });
  const setParsedWishDate = (v: string) => updateConfirm({ parsedWishDate: v });
  const setParsedPyeong = (v: string) => updateConfirm({ parsedPyeong: v });
  const setParsedPyeongExtra = (v: string) => updateConfirm({ parsedPyeongExtra: v });
  const setParsedNote = (v: string) => updateConfirm({ parsedNote: v });
  const setParsedQuote = (v: string) => updateConfirm({ parsedQuote: v });
  const setParsedDeposit = (v: string) => updateConfirm({ parsedDeposit: v });
  const setParsedBalance = (v: string) => updateConfirm({ parsedBalance: v });
  const setParsedSalesNote = (v: string) => updateConfirm({ parsedSalesNote: v });
  const setCalendarNote = (v: string) => updateConfirm({ calendarNote: v });
  const setSchedules = (v: ParsedSchedule[] | ((prev: ParsedSchedule[]) => ParsedSchedule[])) => updateConfirm({ schedules: typeof v === "function" ? v(activeConfirm.schedules) : v });
  const setConfirmMsg = (v: string) => updateConfirm({ confirmMsg: v });
  const setConfirmed = (v: boolean) => updateConfirm({ confirmed: v });
  const setPostDone = (v: number[] | ((prev: number[]) => number[])) => updateConfirm({ postDone: typeof v === "function" ? v(activeConfirm.postDone) : v });
  const setSavedDone = (v: boolean) => updateConfirm({ saved: v });

  // 전역 상태 (파싱 중/저장 중은 동시에 하나만)
  const [saving, setSaving] = useState(false);
  const [depositMenuOpen, setDepositMenuOpen] = useState(false); // 예약금 안내 드롭다운 (법인/일반)
  const [globalCopied, setGlobalCopied] = useState<Set<string>>(new Set()); // Step 3 템플릿 복사 상태
  // 양식 발송 '초기화' 직전 내용 — 10초 동안 같은 자리 '되돌리기' 로 그대로 복구 (실수로 눌렀을 때 대비)
  const [resetUndo, setResetUndo] = useState<FormSession | null>(null);
  useEffect(() => {
    if (!resetUndo) return;
    const t = setTimeout(() => setResetUndo(null), 10000);
    return () => clearTimeout(t);
  }, [resetUndo]);

  // 안내 양식 카테고리 — 제목 기반 자동 분류 (저장된 category 없을 때 마이그레이션용)
  const inferCategory = (title: string): TemplateCategory => {
    if (title.includes("입주청소")) return "입주청소";
    if (title.includes("거주청소")) return "거주청소";
    return "기타";
  };
  // 안내 양식 (제목/내용/카테고리 수정 + 순서 저장) — 전체 객체 저장
  const [templates, setTemplates] = useState<Template[]>(() => {
    const defaults: Template[] = DEFAULT_TEMPLATES.map((t, i) => ({ id: `tpl-${i}`, title: t.title, content: t.content, category: t.category }));
    if (typeof window === "undefined") return defaults;
    try {
      // 버전 불일치 → 기존 localStorage 양식 무시하고 새 기본값으로 1회 강제 교체
      const savedVer = localStorage.getItem("salesTemplatesVersion");
      if (savedVer !== TEMPLATE_VERSION) {
        localStorage.setItem("salesTemplates", JSON.stringify(defaults));
        localStorage.setItem("salesTemplatesVersion", TEMPLATE_VERSION);
        return defaults;
      }
      const saved = localStorage.getItem("salesTemplates");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // 카테고리 없는 항목은 제목 기반 추론으로 보강
          return parsed.map((t: Template) => ({ ...t, category: t.category || inferCategory(t.title || "") }));
        }
      }
    } catch {}
    return defaults;
  });
  // 현재 보고 있는 카테고리 탭
  const [tplCategory, setTplCategory] = useState<TemplateCategory>("입주청소");
  function saveTemplates(next: Template[]) {
    setTemplates(next);
    localStorage.setItem("salesTemplates", JSON.stringify(next));
  }
  function moveTemplate(idx: number, delta: number) {
    const newIdx = idx + delta;
    if (newIdx < 0 || newIdx >= templates.length) return;
    const next = [...templates];
    [next[idx], next[newIdx]] = [next[newIdx], next[idx]];
    saveTemplates(next);
  }
  function moveTemplateToIdx(fromIdx: number, toIdx: number) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    const next = [...templates];
    const [item] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, item);
    saveTemplates(next);
  }
  function updateTemplateField(id: string, field: "title" | "content" | "category", value: string) {
    setTemplates(prev => {
      const next = prev.map(t => t.id === id ? { ...t, [field]: value } : t);
      localStorage.setItem("salesTemplates", JSON.stringify(next));
      return next;
    });
  }
  function addTemplate() {
    // 새 양식은 현재 보고 있는 카테고리로 추가
    const newTpl: Template = { id: "tpl-" + Date.now(), title: "새 양식", content: "", category: tplCategory };
    saveTemplates([...templates, newTpl]);
  }
  async function deleteTemplate(id: string) {
    if (!(await showConfirm("이 양식을 삭제하시겠습니까?"))) return;
    saveTemplates(templates.filter(t => t.id !== id));
  }
  const [dragTplId, setDragTplId] = useState<string | null>(null);
  const [dragOverTplId, setDragOverTplId] = useState<string | null>(null);
  const [selectedTplId, setSelectedTplId] = useState<string | null>(null); // PC 미리보기 선택

  // 양식 발송(STEP 1) 버튼들의 복사 표시는 양식 세션에 저장 — 양식 복사 / 예약금 안내(일반·법인)
  const isFormCopyLabel = (label: string) => label === "form" || label === "dep" || label === "depCorp";
  // 렌더/복사 체크에 사용할 통합 copied (읽기 전용)
  const copied: { has: (label: string) => boolean } = { has: (label: string) => {
    if (isFormCopyLabel(label)) return activeForm.copied.has(label);
    if (label.startsWith("tpl")) return globalCopied.has(label);
    return activeConfirm.copied.has(label);
  } };

  // 서비스 토글 (복수 선택)
  function toggleService(name: string) {
    setServices((prev) => {
      const exists = prev.find((s) => s.name === name);
      if (exists) return prev.filter((s) => s.name !== name);
      return [...prev, { name, quote: "", deposit: "" }];
    });
  }

  function removeService(name: string) {
    setServices((prev) => prev.filter((s) => s.name !== name));
  }

  function calcAutoDeposit(svcName: string, quote: number, region: SalesRegion = activeForm.region): number | null {
    // ALL_SERVICES 의 '에어컨청소(완전분해)' 같은 변형 이름도 매칭되도록 includes 사용
    const highGroup = ["입주청소", "거주청소", "인테리어청소", "사이청소"]; // 외부유리창은 별도 처리(가산금 없음)
    const lowGroup = ["줄눈시공", "탄성코트", "에어컨청소", "나노코팅", "상판코팅"];
    const addon = REGION_DEPOSIT_ADDON[region]; // 수도권 20000 / 부산·대구·울산 10000
    // 외부유리창: 지역 가산금·기본액 없이 그냥 견적 × 24% → 만원 올림
    if (svcName.includes("외부유리창") && quote > 0) return Math.ceil((quote * 0.24) / 10000) * 10000;
    if (highGroup.some((h) => svcName.includes(h)) && quote > 0) return Math.ceil(((quote - 10000) * 0.24 + addon) / 10000) * 10000;
    if (svcName.includes("새집증후군") && quote > 0) return Math.ceil((quote * 0.2) / 10000) * 10000;
    if (lowGroup.some((l) => svcName.includes(l)) && quote > 0) return Math.ceil((quote * 0.1) / 10000) * 10000;
    return null;
  }

  function updateService(name: string, field: "quote" | "deposit" | "discount", value: string) {
    setServices((prev) => prev.map((s) => {
      if (s.name !== name) return s;
      if (field === "quote") {
        const auto = calcAutoDeposit(name, parseInt(value) || 0);
        return { ...s, quote: value, deposit: auto !== null ? String(auto) : s.deposit };
      }
      return { ...s, [field]: value };
    }));
  }

  /** 지역 변경 시 기존 견적금액이 있는 서비스들의 예약금을 재계산 (사용자가 다시 입력 안 해도 됨). */
  function changeRegion(nextRegion: SalesRegion) {
    if (nextRegion === activeForm.region) return;
    const recalculated = activeForm.services.map((s) => {
      const qNum = parseInt(s.quote) || 0;
      if (qNum <= 0) return s;
      const auto = calcAutoDeposit(s.name, qNum, nextRegion);
      return auto !== null ? { ...s, deposit: String(auto) } : s;
    });
    updateForm({ region: nextRegion, services: recalculated });
  }

  // 할인: 견적금액과 예약금에서 같은 금액을 빼서 잔금은 그대로.
  // 예) 견적 418,000 · 예약금 120,000 에 3만원 할인 → 견적 388,000 · 예약금 90,000 · 잔금 298,000
  function getDiscount(s: ServiceEntry) {
    return Math.max(0, parseInt(s.discount || "") || 0);
  }
  function getQuoteAfterDiscount(s: ServiceEntry) {
    return Math.max(0, (parseInt(s.quote) || 0) - getDiscount(s));
  }
  function getDepositAfterDiscount(s: ServiceEntry) {
    return Math.max(0, (parseInt(s.deposit) || 0) - getDiscount(s));
  }
  function getBalance(s: ServiceEntry) {
    return getQuoteAfterDiscount(s) - getDepositAfterDiscount(s);
  }
  // 견적금액 뒤에 붙는 할인 표시 — 양식 발송·최종 확정 양식이 같은 문구를 씀 (파싱은 discountAfterAmount 가 다시 읽음)
  function discountNote(amount: number) {
    return amount > 0 ? ` (${amount.toLocaleString()}원 할인 적용)` : "";
  }

  // 서비스명에 따른 날짜 라벨
  function getDateLabel(svcNames: string[]): string {
    // 특수 서비스 우선 감지 (선택 순서와 무관, 부분 매칭)
    const specials: [string, string][] = [
      ["줄눈시공", "줄눈시공 희망날짜"],
      ["탄성코트", "탄성코트 희망날짜"],
      ["나노코팅", "나노코팅 희망날짜"],
      ["상판코팅", "상판코팅 희망날짜"],
      ["에어컨청소", "에어컨청소 희망날짜"],
      ["새집증후군", "새집증후군 희망날짜"],
      ["외부유리창", "외부유리창 희망날짜"],
    ];
    for (const [key, label] of specials) {
      if (svcNames.some(n => n && n.includes(key))) return label;
    }
    return "청소희망날짜";
  }

  // 캘린더 제목 생성
  function getCalTitle(svcName: string, index: number) {
    const total = services.length;
    return `U___/${parsedName || "이름"}/${parsedAddr?.split(" ")[0] || "지역"}/${userName} [${index + 1}/${total}]/${svcName}`;
  }

  // Step 1 양식 텍스트
  function getFormText() {
    const svcList = services.map((s) => s.name).join(", ");
    let text = `안녕하세요 고객님\n예약 양식 전달드립니다^^\n\n`;
    const dateLines = services.length > 0
      ? services.map(s => `4)${getDateLabel([s.name])}:`).join("\n")
      : `4)${getDateLabel([])}:`;
    text += `1)성함 :\n2)주소 :\n3)연락처 :\n${dateLines}\n  (오전: 7시~9시, 오후: 1시~3시 사이 방문 선택)\n5)고객님 특이사항 :\n\n`;
    text += `────────────\n`;
    text += `6)서비스 종류 : ${svcList}\n`;
    text += `7)평수 : ${pyeong ? pyeong + "평" : ""}${buildType && buildType !== "선택" ? " " + buildType : ""}${pyeongNote ? " " + pyeongNote : ""}\n`;

    services.forEach((s, i) => {
      // 할인이 있으면 할인 뒤 금액을 먼저 적음 — 예약확정 파싱·CRM 이 "콜론 뒤 첫 숫자"를 금액으로 읽기 때문
      const disc = getDiscount(s);
      text += `► ${s.name}\n`;
      text += `8)견적금액(공급가액) : ${s.quote ? getQuoteAfterDiscount(s).toLocaleString() + "원" + discountNote(disc) : ""}\n`;
      text += `9)예 약 금 : ${s.deposit ? getDepositAfterDiscount(s).toLocaleString() + "원" : ""}\n`;
      text += `10)잔 금 : ${getBalance(s) > 0 ? getBalance(s).toLocaleString() + "원" : ""}\n`;
    });

    if (services.length > 1) {
      const totalQuote = services.reduce((sum, s) => sum + getQuoteAfterDiscount(s), 0);
      const totalDeposit = services.reduce((sum, s) => sum + getDepositAfterDiscount(s), 0);
      const totalBalance = totalQuote - totalDeposit;
      text += `────────────\n`;
      text += `총 견적금액 : ${totalQuote > 0 ? totalQuote.toLocaleString() + "원" : ""}\n`;
      text += `총 예약금 : ${totalDeposit > 0 ? totalDeposit.toLocaleString() + "원" : ""}\n`;
      text += `총 잔금 : ${totalBalance > 0 ? totalBalance.toLocaleString() + "원" : ""}\n`;
    }

    text += `11)상담사 특이사항 : ${salesNote || ""}\n`;
    text += `\n확인 차원에서 1~5번까지\n체크사항 보내주시면\n예약 빠르게 도와 드리겠습니다.\n감사합니다.\n`;
    text += `\n*예약금은 본사 확정 비용, 잔금과 세금 증빙은 당일 관리점에서 작업 마무리 후 처리됩니다.\n`;
    text += `*최종 정산은 현장 작업 완료 후 공급가액과 부가세를 구분하여 안내드립니다.`;
    return text;
  }

  // 예약금 안내 텍스트 — 일반(개인 계좌) / 법인(주식회사 새집느낌) 계좌만 다르고 나머지 문구는 같음
  function getDepositText(kind: "personal" | "corp") {
    const totalDeposit = services.reduce((sum, s) => sum + getDepositAfterDiscount(s), 0); // 할인 뒤 예약금
    const account = kind === "personal" ? "카카오뱅크 33333 038 74794 권선우" : "우리은행1005 504 852384 주식회사 새집느낌";
    return `${account} 여기로 \n\n예약금 ${totalDeposit > 0 ? totalDeposit.toLocaleString() : ""}원\n\n보내주시면 예약 확정 도와드리겠습니다 :)\n\n예약자 성함으로 입금부탁드립니다, 예약자 성함이 아닌 경우 입금자명 따로 기재부탁드립니다,\n\n-----------------------------\n\n번거롭고 바쁘시겠지만 양해 부탁드립니다^^\n\n주소 누락방지를 위해서 1~5번만 한번 더 체크 하고있습니다.\n성함 주소 연락처만 한번더 체크해서 작성해주시면 빠르게 예약 확정 도와드리겠습니다!`;
  }

  const [parsing, setParsing] = useState(false);
  const [parseDone, setParseDone] = useState(false);
  const [parseError, setParseError] = useState("");
  const parsedResultRef = useRef<HTMLDivElement>(null);
  const parseTargetIdRef = useRef<string | null>(null);

  // "31만원" → "310000", "82,000원" → "82000" 등 금액 문자열 파싱
  function parsePriceString(digits: string, unit?: string): string {
    const num = parseInt(digits.replace(/,/g, ""), 10);
    if (!num) return "";
    if (unit && unit.includes("만")) return String(num * 10000);
    return String(num);
  }

  // 견적금액 줄에서 금액 "뒤" 텍스트의 "(30,000원 할인 적용)" → "30000". 금액 뒤만 보므로 견적금액을 할인으로 읽지 않음.
  function discountAfterAmount(rest: string): string {
    const m = rest.match(/([\d,]+)\s*(만원|원)?\s*할인/);
    return m ? parsePriceString(m[1], m[2]) : "";
  }

  // 양식(서비스 종류·평수·► 항목·견적/예약금/잔금) 에서 서비스/평수/top-level 금액 추출 — 번호(6/7 등) 위치 무관
  function extractFormData(text: string): { services: ServiceEntry[]; pyeong: string; pyeongExtra: string; topQuote: string; topDeposit: string; topBalance: string; topDiscount: string } {
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    let svcFromText = "", pyeongFromText = "";
    for (const line of lines) {
      const m6 = line.match(/(?:^\d+[.)]\s*)?서비스\s*종류\s*[:：]\s*(.+)/); if (m6) svcFromText = m6[1].trim();
      const m7 = line.match(/(?:^\d+[.)]\s*)?평수\s*[:：]\s*(.+)/); if (m7) pyeongFromText = m7[1].trim();
    }
    let services: ServiceEntry[] = [];
    if (svcFromText) {
      const svcNames = svcFromText.split(/[,，\s]+/).filter(Boolean);
      services = svcNames.map((n) => {
        let quote = "", deposit = "", appliedDiscount = "";
        let inSvc = false;
        for (const line of lines) {
          if (line.includes(`► ${n}`)) { inSvc = true; continue; }
          if (inSvc && line.includes("►")) break;
          // ──── 구분선 또는 "총" 시작 (총 견적금액/예약금/잔금) 이면 마지막 서비스 블록 종료
          if (inSvc && (/^[─━\-=_\s]{3,}$/.test(line) || line.startsWith("총"))) break;
          if (inSvc) {
            const qm = line.match(/견적금액.*[:：]\s*([\d,]+)/);
            if (qm) { quote = qm[1].replace(/,/g, ""); appliedDiscount = discountAfterAmount(line.slice((qm.index ?? 0) + qm[0].length)); }
            const dm = line.match(/예\s*약\s*금.*[:：]\s*([\d,]+)/); if (dm) deposit = dm[1].replace(/,/g, "");
          }
        }
        return { name: n, quote, deposit, appliedDiscount };
      });
    }
    // Top-level 견적/예약금/잔금 — ► 서비스 블록 없이 번호만 있는 경우 지원 (박금진 케이스)
    // "31만원", "82000원", "228,000원" 모두 처리
    // "총 견적금액/예약금/잔금" 라인은 합계라서 top-level 값으로 쓰면 안 됨 (건너뜀)
    // [중요] 콜론(:) 필수 — 고객 특이사항에 '잔금시 010 ...' 같은 텍스트가 있어도
    // '10)잔 금 : 218,000원' 만 매칭되게. 콜론 없는 '잔금시' 는 매칭 안 됨.
    let topQuote = "", topDeposit = "", topBalance = "", topDiscount = "";
    for (const line of lines) {
      if (line.startsWith("총")) continue;
      if (!topQuote) {
        const m = line.match(/(?:^\d+[.)]\s*)?견적금액[^\d:：]*[:：][^\d]*([\d,]+)\s*(만원|원)?/);
        if (m) { topQuote = parsePriceString(m[1], m[2]); topDiscount = discountAfterAmount(line.slice((m.index ?? 0) + m[0].length)); }
      }
      if (!topDeposit) {
        const m = line.match(/(?:^\d+[.)]\s*)?예\s*약\s*금[^\d:：]*[:：][^\d]*([\d,]+)\s*(만원|원)?/);
        if (m) topDeposit = parsePriceString(m[1], m[2]);
      }
      if (!topBalance) {
        const m = line.match(/(?:^\d+[.)]\s*)?잔\s*금[^\d:：]*[:：][^\d]*([\d,]+)\s*(만원|원)?/);
        if (m) topBalance = parsePriceString(m[1], m[2]);
      }
    }
    // 평수: 숫자 부분과 나머지 (확장형/복층 등) 를 분리 저장.
    // 제곱미터/㎡ 형식이면 전체를 extra에 저장 (평 단위 아님)
    let pyeong = "", pyeongExtra = "";
    if (/제곱미터|㎡|m²/.test(pyeongFromText)) {
      pyeongExtra = pyeongFromText;
    } else {
      const pyeongNumMatch = pyeongFromText.match(/(\d+)\s*평?\s*(.*)/);
      pyeong = pyeongNumMatch ? pyeongNumMatch[1] : pyeongFromText;
      pyeongExtra = pyeongNumMatch ? (pyeongNumMatch[2] || "").trim() : "";
    }
    return { services, pyeong, pyeongExtra, topQuote, topDeposit, topBalance, topDiscount };
  }

  // AI 파싱 - Claude API 우선, 실패시 regex fallback
  async function parseCustomer() {
    if (!customerText.trim()) {
      setParseError("고객 답장을 먼저 붙여넣어 주세요");
      setTimeout(() => setParseError(""), 3000);
      return;
    }

    const textSnapshot = customerText;
    const prevActiveId = activeConfirmId;

    // 같은 내용이면 파싱은 한 번만 (2026-12-29 대표님: "똑같은 내용 넣어도 계속 파싱되는 증상이 있는데 똑같은 내용이면 1회만 되게끔")
    //   전에는 이미 파싱된 탭에서 단추를 또 누르면 같은 내용으로 확정2·확정3 탭이 계속 생겼음 (AI 도 매번 다시 부름).
    //   열려 있는 탭 중 같은 내용으로 이미 파싱된 탭이 있으면 그 탭을 보여 주고 끝냄 — 파싱에 실패한 탭·닫은 탭의 내용은 다시 할 수 있음.
    //   비교는 '그 탭에 실제로 파싱해 넣은 내용'(parsedTextKey)으로 함. 붙여넣기 칸의 글로 비교하면, 파싱된 탭에 다음 손님 글을 붙여넣었을 때 막혀 버림.
    const textKey = sameTextKey(textSnapshot);
    const already = confirmSessions.find(s => !!s.parsedTextKey && s.parsedTextKey === textKey && !!(s.parsedName || s.parsedAddr || s.parsedPhone || s.confirmed)); // 손으로 다 비운 탭은 다시 파싱할 수 있게
    if (already) {
      if (already.id !== activeConfirmId) setActiveConfirmId(already.id);
      setParseDone(false);
      setParseError(`⚠️ 이미 파싱한 내용이에요 (${already.name}${already.parsedName ? " · " + already.parsedName : ""}) — 같은 내용은 한 번만 파싱돼요.\n다시 하려면 내용을 고치거나 그 탭을 닫고 눌러 주세요`);
      setTimeout(() => setParseError(""), 6000);
      setTimeout(() => parsedResultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
      return;
    }

    // 현재 세션이 비어있으면 재사용, 데이터 있으면 새 세션 생성
    const isCurrentEmpty = !activeConfirm.parsedName && !activeConfirm.parsedAddr && !activeConfirm.parsedPhone && !activeConfirm.confirmed;
    let newSession: ReturnType<typeof makeConfirmSession> | null = null;

    if (isCurrentEmpty) {
      parseTargetIdRef.current = activeConfirmId;
      setConfirmSessions(prev => prev.map(s => s.id === activeConfirmId ? { ...s, customerText: textSnapshot } : s));
    } else {
      newSession = makeConfirmSession(`확정${confirmSessions.length + 1}`);
      parseTargetIdRef.current = newSession.id;
      setConfirmSessions(prev => renumberConfirm([...prev, { ...newSession!, customerText: textSnapshot }]));
      setActiveConfirmId(newSession.id);
    }

    setParsing(true);
    setParseDone(false);
    setParseError("");
    const formData = extractFormData(textSnapshot);
    const confirmServices = formData.services;

    // 파싱 성공 시 양식발송 탭 데이터 초기화 (다음 고객용으로 깨끗하게).
    const resetForm = () => updateForm({ services: [], pyeong: "", buildType: "선택", pyeongNote: "", salesNote: "", copied: new Set() });

    const targetId = parseTargetIdRef.current;
    const finishSuccess = () => {
      setConfirmSessions(prev => prev.map(s => s.id === targetId ? { ...s, parsedTextKey: textKey } : s)); // 이 내용은 파싱 끝 — 같은 내용으로 또 누르면 이 탭을 보여 줌
      parseTargetIdRef.current = null;
      resetForm();
      setParsing(false);
      setParseDone(true);
      setTimeout(() => parsedResultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
      setTimeout(() => setParseDone(false), 2500);
    };
    const finishError = (msg: string) => {
      parseTargetIdRef.current = null;
      // 실패 시 새로 만든 세션이 있으면 제거 후 이전 복원
      if (newSession) {
        setConfirmSessions(prev => {
          const filtered = prev.filter(s => s.id !== newSession!.id);
          return filtered.length > 0 ? renumberConfirm(filtered) : [makeConfirmSession("확정1")];
        });
        setActiveConfirmId(prevActiveId);
      }
      setParsing(false);
      setParseDone(false);
      setParseError(msg);
      setTimeout(() => setParseError(""), 12000);
    };

    // 1차: Claude API 시도
    // AI 가 응답을 못 하면(모델 종료·과부하·네트워크) 예비 파싱으로 넘어가고, 직원이 꼭 확인하도록 안내를 띄움
    let aiFailed = false;
    try {
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: textSnapshot }),
      });
      const data = await res.json();
      if (!data.success) aiFailed = true;
      if (data.success) {
        // API 결과가 비어있는 필드는 내용 기반 탐지로 보완 (비표준 번호 포맷도 지원)
        let rName = data.name || "", rPhone = data.phone || "", rAddr = data.addr || "", rWish = data.date || "", rNote = data.note || "", rSalesNote = data.salesNote || "";
        if (!rName || !rPhone || !rAddr || !rWish || !rNote) {
          const detected = detectFields(textSnapshot, { name: rName, phone: rPhone, addr: rAddr, wish: rWish, note: rNote });
          rName = detected.name; rPhone = detected.phone; rAddr = detected.addr; rWish = detected.wish; rNote = detected.note;
        }
        // "010. 1234.5678" 처럼 온 번호는 "010-1234-5678" 로 통일
        rPhone = normalizePhone(rPhone);
        // 상담사 특이사항은 여러 줄일 수 있음 — 전체 텍스트에서 추출해서 더 긴 쪽 채택
        const fullSales = extractSalesNote(textSnapshot);
        if (fullSales && fullSales.length > rSalesNote.length) rSalesNote = fullSales;

        // 고객 특이사항도 동일 — AI가 다음 줄 content 놓치거나 ":" 만 반환하면 regex로 보완
        // ":" / 공백 만 있는 AI 응답은 비어있는 것으로 취급
        const cleanAiNote = rNote.replace(/^[:：\s]+/, "").trim();
        if (!cleanAiNote) rNote = "";
        else rNote = cleanAiNote;
        const fullNote = extractCustomerNote(textSnapshot);
        if (fullNote && fullNote.length > rNote.length) rNote = fullNote;
        const hasInfo = !!(rName || rPhone || rAddr || rWish);
        if (!hasInfo) {
          finishError(`❌ 파싱 실패 — 주요 항목 모두 못 찾음\n인식 실패 항목: 1)성함, 2)주소, 3)연락처, 4)날짜\n형식 예) "1)이름" "2)주소" "3)연락처" "4)날짜" 로 작성해주세요`);
          return;
        }
        // 부분 성공: 누락 필드 경고 표시 (에러는 아니고 주의 메시지)
        const apiMissing: string[] = [];
        if (!rName) apiMissing.push("1)성함");
        if (!rAddr) apiMissing.push("2)주소");
        if (!rPhone) apiMissing.push("3)연락처");
        if (!rWish) apiMissing.push("4)날짜");
        if (apiMissing.length > 0) {
          setParseError(`⚠️ 일부 항목 누락: ${apiMissing.join(", ")} — 예약확정 탭에서 직접 입력해주세요`);
          setTimeout(() => setParseError(""), 12000);
        }
        // 예약확정 fresh 하게 덮어씀 — top-level 금액(박금진처럼 ► 블록 없는 케이스) 도 parsedQuote/Deposit/Balance 로 보존.
        updateConfirm({
          parsedName: rName,
          parsedPhone: rPhone,
          parsedAddr: rAddr,
          parsedWishDate: rWish,
          parsedNote: rNote,
          parsedSalesNote: rSalesNote,
          parsedPyeong: formData.pyeong || "",
          parsedPyeongExtra: formData.pyeongExtra || "",
          parsedQuote: formData.topQuote || "",
          parsedDeposit: formData.topDeposit || "",
          parsedBalance: formData.topBalance || "",
          parsedDiscount: formData.topDiscount || "",
          services: confirmServices,
          schedules: confirmServices.map((s) => ({ service: s.name, date: wishDateToISO(rWish), time: "선택" })),
        });
        generateConfirmMsg(rName, rAddr, rPhone, rWish, rNote, confirmServices, formData.pyeong, undefined, formData.pyeongExtra, rSalesNote, formData.topQuote, formData.topDeposit, formData.topBalance, formData.topDiscount);
        finishSuccess();
        return;
      }
    } catch { aiFailed = true; }

    // 2차: regex fallback
    const aiNote = aiFailed ? "\n(AI 자동 인식이 안 돼서 기본 방식으로 읽었어요 — 내용 꼭 확인해주세요)" : "";
    const { ok, missing } = regexParse(textSnapshot);
    if (!ok) {
      const missingStr = missing.length > 0 ? `\n인식 실패 항목: ${missing.join(", ")}` : "";
      finishError(`❌ 파싱 실패 — 주요 항목을 찾지 못했습니다${missingStr}\n형식 예) "1)이름" "2)주소" "3)연락처" "4)날짜" (또는 "1. 이름") 로 작성해주세요${aiNote}`);
    } else {
      // 부분 성공: 누락 필드 경고 표시 / 다 읽었어도 AI 가 안 됐으면 확인 안내
      if (missing.length > 0) {
        setParseError(`⚠️ 일부 항목 누락: ${missing.join(", ")} — 예약확정 탭에서 직접 입력해주세요${aiNote}`);
        setTimeout(() => setParseError(""), 12000);
      } else if (aiFailed) {
        setParseError(`⚠️ AI 자동 인식이 안 돼서 기본 방식으로 읽었어요 — 이름·주소·연락처·날짜 맞는지 한 번 확인해주세요`);
        setTimeout(() => setParseError(""), 12000);
      }
      finishSuccess();
    }
  }

  function regexParse(textSnapshot?: string): { ok: boolean; missing: string[] } {
    const t = textSnapshot ?? customerText;

    // 이름·연락처·주소·날짜·특이사항 읽기 (화면 밖 함수 — 아래 regexExtract)
    const { name, phone, addr, wish, note, salesNote } = regexExtract(t);

    // 서비스/평수 추출
    const formData = extractFormData(t);
    const svcList: ServiceEntry[] = formData.services;
    const pyeongToUse = formData.pyeong || "";

    const missing: string[] = [];
    if (!name) missing.push("1)성함");
    if (!addr) missing.push("2)주소");
    if (!phone) missing.push("3)연락처");
    if (!wish) missing.push("4)날짜");

    const hasInfo = !!(name || phone || addr || wish);
    if (!hasInfo) return { ok: false, missing };

    updateConfirm({
      parsedName: name,
      parsedPhone: phone,
      parsedAddr: addr,
      parsedWishDate: wish,
      parsedNote: note,
      parsedSalesNote: salesNote,
      parsedPyeong: pyeongToUse,
      parsedPyeongExtra: formData.pyeongExtra || "",
      parsedQuote: formData.topQuote || "",
      parsedDeposit: formData.topDeposit || "",
      parsedBalance: formData.topBalance || "",
      parsedDiscount: formData.topDiscount || "",
      services: svcList,
      schedules: svcList.map((s) => ({ service: s.name, date: wishDateToISO(wish), time: "선택" })),
    });

    // 확정 메시지 생성
    generateConfirmMsg(name, addr, phone, wish, note, svcList, pyeongToUse, undefined, formData.pyeongExtra, salesNote, formData.topQuote, formData.topDeposit, formData.topBalance, formData.topDiscount);
    return { ok: true, missing };
  }

  function generateConfirmMsg(name?: string, addr?: string, phone?: string, _wish?: string, note?: string, overrideServices?: ServiceEntry[], overridePyeong?: string, overrideSchedules?: ParsedSchedule[], overridePyeongExtra?: string, overrideSalesNote?: string, overrideTopQuote?: string, overrideTopDeposit?: string, overrideTopBalance?: string, overrideTopDiscount?: string) {
    const n = name || parsedName;
    const svcs = overrideServices || activeConfirm.services;
    const schedsRaw = overrideSchedules || activeConfirm.schedules;
    const schedsArr = schedsRaw.length > 0 ? schedsRaw : svcs.map(s => ({ service: s.name, date: "", time: "선택" }));
    const pyeongVal = overridePyeong || parsedPyeong;
    const pyeongExtraVal = overridePyeongExtra !== undefined ? overridePyeongExtra : parsedPyeongExtra;
    const topQ = overrideTopQuote !== undefined ? overrideTopQuote : activeConfirm.parsedQuote;
    const topD = overrideTopDeposit !== undefined ? overrideTopDeposit : activeConfirm.parsedDeposit;
    const topB = overrideTopBalance !== undefined ? overrideTopBalance : activeConfirm.parsedBalance;
    const topDisc = overrideTopDiscount !== undefined ? overrideTopDiscount : (activeConfirm.parsedDiscount || "");
    const svcList = svcs.map((s) => s.name).join(", ");
    const timeDesc: Record<string, string> = {
      "오전": " 오전(7~9시 사이 방문)",
      "오후": " 오후(13시~15시 사이 방문)",
      "시무": " 시무(별도협의)",
      "사이": " 사이(별도협의)",
    };
    const fallbackLabel = getDateLabel(svcs.map(s => s.name));
    const schedLines = schedsArr.filter(s => s.date).map(s => {
      const lbl = getDateLabel([s.service || ""]);
      const timeStr = s.time && s.time !== "선택" ? timeDesc[s.time] || ` ${s.time}` : "";
      const dow = weekdayOf(s.date); // 날짜 옆 요일 — "2026-11-30(월) 오전(7~9시 사이 방문)"
      return `4)${lbl} : ${s.date}${dow ? `(${dow})` : ""}${timeStr}`;
    });
    const dateBlock = schedLines.length > 0 ? schedLines.join("\n") : `4)${fallbackLabel} : ${_wish || parsedWishDate}`;
    let msg = `안녕하세요 ${n}님 😊\n예약이 확정되었습니다!\n\n`;
    msg += `1)성함 : ${n}\n2)주소 : ${addr || parsedAddr}\n3)연락처 : ${phone || parsedPhone}\n`;
    msg += `${dateBlock}\n`;
    // 선행 콜론/공백 제거 — AI가 ":" 만 뱉은 경우 "5)고객님 특이사항 : :" 처럼 되는 것 방어
    const displayNote = (note || parsedNote || "").replace(/^[:：\s]+/, "").trim();
    msg += `5)고객님 특이사항 : ${displayNote}\n\n`;
    msg += `────────────\n`;
    msg += `6)서비스 종류 : ${svcList}\n7)평수 : ${pyeongVal ? pyeongVal + "평" : ""}${pyeongExtraVal ? " " + pyeongExtraVal : ""}\n`;

    svcs.forEach((s) => {
      msg += `► ${s.name}\n`;
      // 서비스 1개고 per-service 금액이 비어있으면 top-level 값으로 보강
      // (예: "6)서비스 종류 : 입주청소" + ► 블록 없이 8/9/10만 작성한 케이스)
      const useQuote = s.quote || (svcs.length === 1 ? topQ : "") || "";
      const useDeposit = s.deposit || (svcs.length === 1 ? topD : "") || "";
      const qNum = parseInt(useQuote) || 0;
      const dNum = parseInt(useDeposit) || 0;
      // 잔금: 명시된 topB(단일 서비스 한정) > getBalance(s) > qNum-dNum 자동 계산
      const useBalance = (svcs.length === 1 && topB)
        ? parseInt(topB) || 0
        : (s.quote && s.deposit ? getBalance(s) : (qNum > 0 && dNum > 0 ? qNum - dNum : 0));
      // 양식에 있던 "(N원 할인 적용)" 그대로 다시 적음 — 금액은 이미 할인 뒤 값이라 빼지 않음
      const useDiscount = parseInt((s.quote ? s.appliedDiscount : (svcs.length === 1 ? topDisc : "")) || "") || 0;
      msg += `8)견적금액(공급가액) : ${qNum > 0 ? qNum.toLocaleString() + "원" + discountNote(useDiscount) : ""}\n`;
      msg += `9)예 약 금 : ${dNum > 0 ? dNum.toLocaleString() + "원" : ""}\n`;
      msg += `10)잔 금 : ${useBalance > 0 ? useBalance.toLocaleString() + "원" : ""}\n`;
    });

    // 서비스 블록 없지만 top-level 금액이 있으면 단독 블록으로 출력 (박금진 케이스 등)
    if (svcs.length === 0 && (topQ || topD || topB)) {
      const qNum = parseInt(topQ) || 0;
      const dNum = parseInt(topD) || 0;
      const bNum = parseInt(topB) || (qNum && dNum ? qNum - dNum : 0);
      msg += `8)견적금액(공급가액) : ${qNum > 0 ? qNum.toLocaleString() + "원" + discountNote(parseInt(topDisc) || 0) : ""}\n`;
      msg += `9)예 약 금 : ${dNum > 0 ? dNum.toLocaleString() + "원" : ""}\n`;
      msg += `10)잔 금 : ${bNum > 0 ? bNum.toLocaleString() + "원" : ""}\n`;
    }

    if (svcs.length > 1) {
      const totalQuote = svcs.reduce((sum, s) => sum + (parseInt(s.quote) || 0), 0);
      const totalDeposit = svcs.reduce((sum, s) => sum + (parseInt(s.deposit) || 0), 0);
      const totalBalance = totalQuote - totalDeposit;
      msg += `────────────\n`;
      msg += `총 견적금액 : ${totalQuote > 0 ? totalQuote.toLocaleString() + "원" : ""}\n`;
      msg += `총 예약금 : ${totalDeposit > 0 ? totalDeposit.toLocaleString() + "원" : ""}\n`;
      msg += `총 잔금 : ${totalBalance > 0 ? totalBalance.toLocaleString() + "원" : ""}\n`;
    }

    const salesNoteVal = overrideSalesNote !== undefined ? overrideSalesNote : activeConfirm.parsedSalesNote;
    msg += `11)상담사 특이사항 : ${salesNoteVal || ""}\n`;
    msg += `\n*예약금은 본사 확정 비용, 잔금과 세금 증빙은 당일 관리점에서 작업 마무리 후 처리됩니다.\n`;
    msg += `*최종 정산은 현장 작업 완료 후 공급가액과 부가세를 구분하여 안내드립니다.`;
    setConfirmMsg(msg);
  }

  // 라벨 접두사로 어느 세션의 copied 에 저장할지 결정
  function copiedHas(label: string) {
    if (isFormCopyLabel(label)) return activeForm.copied.has(label);
    if (label.startsWith("tpl")) return globalCopied.has(label);
    return activeConfirm.copied.has(label); // post*, 그 외
  }
  function copiedToggle(label: string, add: boolean) {
    if (isFormCopyLabel(label)) {
      const next = new Set(activeForm.copied);
      if (add) next.add(label); else next.delete(label);
      updateForm({ copied: next });
    } else if (label.startsWith("tpl")) {
      setGlobalCopied(prev => { const n = new Set(prev); if (add) n.add(label); else n.delete(label); return n; });
    } else {
      const next = new Set(activeConfirm.copied);
      if (add) next.add(label); else next.delete(label);
      updateConfirm({ copied: next });
    }
  }

  async function writeClipboard(text: string) {
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); document.body.removeChild(ta);
    }
  }

  async function handleCopy(text: string, label: string) {
    if (copiedHas(label)) { copiedToggle(label, false); return; }
    await writeClipboard(text);
    copiedToggle(label, true);
  }

  // 예약금 안내 드롭다운 — 고른 계좌 문구를 복사하고, 버튼에는 마지막에 복사한 쪽만 표시
  async function copyDeposit(kind: "corp" | "personal") {
    setDepositMenuOpen(false);
    await writeClipboard(getDepositText(kind));
    const next = new Set(activeForm.copied);
    next.delete(kind === "corp" ? "dep" : "depCorp");
    next.add(kind === "corp" ? "depCorp" : "dep");
    updateForm({ copied: next });
  }

  // "1. 양식 복사" 전용 - 같은 인덱스의 확정 세션 customerText 에 자동 기입
  async function handleCopyFormAndFill() {
    const formText = activeForm.formText || getFormText();
    await handleCopy(formText, "form");
  }

  // "STEP 2 · 파싱으로 이동" 버튼 - 확정 세션 생성/재사용 후 step 2 이동
  function goToParseStep() {
    const formText = activeForm.formText || getFormText();
    // 예약금 안내에서 고른 계좌를 확정 세션으로 넘김 (아래에서 양식 세션 복사 표시가 초기화되기 전에 읽음)
    const depositAccount: ConfirmSession["depositAccount"] =
      activeForm.copied.has("depCorp") ? "corp" : activeForm.copied.has("dep") ? "personal" : undefined;
    const carry = depositAccount ? { depositAccount } : {};
    // 파싱된 실제 고객 데이터가 있는 경우에만 "사용된" 세션으로 판단
    const isCurrentEmpty = !activeConfirm.parsedName && !activeConfirm.parsedAddr && !activeConfirm.parsedPhone && !activeConfirm.confirmed;
    if (isCurrentEmpty) {
      updateConfirm({ customerText: formText, ...carry });
    } else {
      const newSession = makeConfirmSession(`확정${confirmSessions.length + 1}`);
      setConfirmSessions(prev => renumberConfirm([...prev, { ...newSession, customerText: formText, ...carry }]));
      setActiveConfirmId(newSession.id);
    }
    // 양식발송 현재 세션 내용 초기화 (예약확정 탭은 그대로 유지)
    updateForm({ services: [], pyeong: "", buildType: "선택", pyeongNote: "", salesNote: "", copied: new Set(), formText: "" });
    setStep(2);
  }

  // 양식 발송 '초기화' 버튼 — 서비스·평수·타입·구조·지역·금액·할인·상담사 특이사항·양식 미리보기·복사 표시까지
  // 화면을 처음 연 상태 그대로 (예약확정 탭은 건드리지 않음)
  function resetWholeForm() {
    const formId = activeForm.id;
    setResetUndo(activeForm);
    setDepositMenuOpen(false);
    setFormSessions(prev => prev.map(s => s.id === formId ? { ...makeFormSession(s.name), id: s.id } : s));
  }
  function undoResetWholeForm() {
    const snapshot = resetUndo;
    if (!snapshot) return;
    setFormSessions(prev => prev.map(s => s.id === snapshot.id ? snapshot : s));
    setResetUndo(null);
  }

  // 영업탭 예약확정에서는 "최종 확정 예약 양식" 만 복사하면 캘린더 저장 활성화.
  // 사전 고지사항/예약·변경·취소/확인/인터넷할인 안내 4종은 입금이 확인된 후
  // 배정탭의 해당 일정 → 입금확인 버튼을 누를 때 팝업으로 띄워서 복사하도록 이동.
  // (src/lib/customerMessages.ts 의 POST_PAYMENT_MESSAGES 참고)
  const POST_MSGS = [
    { label: "1. 최종 확정 예약 양식", getText: () => confirmMsg },
  ];

  // 일정 수동 추가/삭제/서비스 변경 — 서비스가 자동 감지되지 않거나 후 변경할 때 사용
  function addScheduleRow() {
    const newSched: ParsedSchedule = { service: "선택", date: wishDateToISO(parsedWishDate), time: "선택" };
    // 첫 번째 추가 & top-level 금액이 있으면 (박금진 케이스) 기본 견적/예약금으로 사용
    const isFirst = activeConfirm.services.length === 0;
    const newSvc: ServiceEntry = isFirst
      ? { name: "선택", quote: activeConfirm.parsedQuote || "", deposit: activeConfirm.parsedDeposit || "", appliedDiscount: activeConfirm.parsedDiscount || "" }
      : { name: "선택", quote: "", deposit: "" };
    const newSchedules = [...schedules, newSched];
    const newServices = [...activeConfirm.services, newSvc];
    updateConfirm({ schedules: newSchedules, services: newServices });
    generateConfirmMsg(undefined, undefined, undefined, undefined, undefined, newServices, undefined, newSchedules);
  }
  function removeScheduleRow(idx: number) {
    const newSchedules = schedules.filter((_, i) => i !== idx);
    const newServices = activeConfirm.services.filter((_, i) => i !== idx);
    updateConfirm({ schedules: newSchedules, services: newServices });
    generateConfirmMsg(undefined, undefined, undefined, undefined, undefined, newServices, undefined, newSchedules);
  }
  function updateScheduleService(idx: number, newName: string) {
    const newSchedules = schedules.map((s, i) => i === idx ? { ...s, service: newName } : s);
    const newServices = activeConfirm.services.map((s, i) => i === idx ? { ...s, name: newName } : s);
    updateConfirm({ schedules: newSchedules, services: newServices });
    generateConfirmMsg(undefined, undefined, undefined, undefined, undefined, newServices, undefined, newSchedules);
  }

  // 예약확정 유효성 검사 — "예약 확정" 버튼과 "캘린더 저장" 버튼 양쪽에서 공유.
  // 사용자가 복사 끝낸 뒤에야 막히는 것 방지하려고 가장 앞단에서도 호출함.
  // 유효하면 true, 알럿 띄우고 false 반환.
  async function validateSchedules(): Promise<boolean> {
    if (schedules.length === 0) {
      await showAlert("일정이 없습니다.\n우측 \"+ 일정 추가\" 버튼으로 일정을 추가해주세요.");
      return false;
    }
    const validTimeSlots = ["오전", "오후", "시무", "사이"];
    for (let i = 0; i < schedules.length; i++) {
      const s = schedules[i];
      const svc = (s.service || "").trim();
      const date = (s.date || "").trim();
      const time = (s.time || "").trim();
      if (!svc || svc === "선택") {
        await showAlert(`${i + 1}번째 일정의 서비스가 선택되지 않았습니다.`);
        return false;
      }
      if (!date) {
        await showAlert(`${i + 1}번째 일정의 날짜가 설정되지 않았습니다.`);
        return false;
      }
      // 시간대는 정확히 4개 값 중 하나여야 함 — "선택" 또는 빈값, 그 외 이상값 모두 거부
      if (!validTimeSlots.includes(time)) {
        await showAlert(`${i + 1}번째 일정의 시간대(오전/오후/시무/사이)가 선택되지 않았습니다.`);
        return false;
      }
    }
    return true;
  }

  // 고객 기본 정보 검사 — 성함·주소·연락처가 빠진 채로는 "예약 확정"·"캘린더 저장" 둘 다 막는다.
  // 유효하면 true, 알럿 띄우고 false 반환.
  async function validateCustomerInfo(): Promise<boolean> {
    const missing = missingCustomerInfo({ name: parsedName, addr: parsedAddr, phone: parsedPhone });
    if (missing.length === 0) return true;
    await showAlert(`아래 항목이 비어 있어 저장할 수 없습니다.\n\n${missing.join("\n")}\n\n"파싱 결과 확인 · 수정" 칸에 입력한 뒤 다시 눌러주세요.`);
    return false;
  }

  // 일정 본문에 들어갈 최종 확정 메시지 — 칸에는 적었는데 메시지의 성함·주소·연락처 줄이 비어 있으면 채워서 돌려준다
  // (칸을 고쳐도 메시지는 "↻ 갱신" 전엔 안 바뀌어서, 칸만 채우고 저장하면 본문엔 빈칸으로 남던 것 방지).
  // 그 줄 자체가 메시지에 없으면 알럿 띄우고 null.
  async function finalConfirmMsg(): Promise<string | null> {
    const { text, absent } = fillCustomerLines(confirmMsg, { name: parsedName, addr: parsedAddr, phone: parsedPhone });
    if (absent.length > 0) {
      await showAlert(`최종 확정 메시지에 아래 줄이 없어 저장할 수 없습니다.\n\n${absent.join("\n")}\n\n메시지 위 "↻ 갱신"을 눌러 다시 만든 뒤 진행해주세요.`);
      return null;
    }
    if (text !== confirmMsg) setConfirmMsg(text);
    return text;
  }

  async function handleConfirm() {
    // 캘린더 저장 직전에 다시 한 번 검증 (위 "예약 확정" 버튼에서 이미 통과했어도
    // 사용자가 copy 5단계 도중에 시간대/날짜를 다시 "선택"으로 돌릴 수 있으므로)
    if (!(await validateCustomerInfo())) return;
    if (!(await validateSchedules())) return;
    const finalMsg = await finalConfirmMsg();
    if (finalMsg === null) return;

    // 날짜 검증: 확정 메시지의 날짜와 일정 날짜 비교
    if (parsedWishDate && schedules.length > 0) {
      const wishNums = parsedWishDate.replace(/[^0-9]/g, "");
      const schedDates = schedules.map(s => s.date.replace(/-/g, ""));
      const hasMatch = schedDates.some(d => d.includes(wishNums.slice(-4)) || wishNums.includes(d.slice(-4)));
      if (!hasMatch && wishNums.length >= 4) {
        const ok = await showConfirm(`청소희망날짜(${parsedWishDate})와 일정 날짜(${schedules.map(s => s.date).join(", ")})가 다릅니다.\n\n그래도 저장하시겠습니까?`);
        if (!ok) return;
      }
    }

    setSaving(true);
    const confirmSvcs = activeConfirm.services;
    const failedSaves: string[] = [];
    for (let i = 0; i < schedules.length; i++) {
      const sched = schedules[i];
      const svc = confirmSvcs[i];
      if (!svc) continue;
      const noteExtra = calendarNote ? `/${calendarNote}` : "";
      const originalTitle = `U${parsedName}/${parsedAddr?.split(" ").slice(0, 2).join("")}/${userName} [${i + 1}/${schedules.length}]/${svc.name}${noteExtra}`;
      const calOriginal = sched.time && sched.time !== "선택" ? `[${sched.time}] ${originalTitle}` : originalTitle;
      // 같은 고객 같은 날 여러 건(예: 입주청소+에어컨청소) 일 때 title 이 동일하면
      // addUnassignedSchedule 의 중복 체크(title+date) 에 걸려 2번째가 저장 안 되는 버그.
      // multi-service 이면 서비스명 suffix 붙여 캘린더에서도 구분 가능하게 + 저장도 보장.
      const serviceSuffix = schedules.length > 1 ? `/${svc.name}` : "";
      const displayTitle = `u${userName}/미입금/${parsedName}${serviceSuffix}`;

      const created = await addUnassignedSchedule({
        title: displayTitle,
        date: sched.date,
        startTime: sched.time === "오전" ? "07:00" : sched.time === "오후" ? "13:00" : "09:00",
        endTime: sched.time === "오전" ? "12:00" : sched.time === "오후" ? "18:00" : "18:00",
        note: `원래제목: ${calOriginal}\n${finalMsg}`,
        depositAccount: activeConfirm.depositAccount, // 예약금 안내에서 고른 계좌 (CRM 세무조회 표시용)
      });
      // 중복/실패로 저장 안 된 건 사용자에게 알림 (이전엔 조용히 넘어가서 "저장했는데 안 보임" 발생)
      if (!created || !(created as { id?: string }).id) failedSaves.push(`${sched.date} ${svc.name}`);
    }
    setSaving(false);
    if (failedSaves.length > 0) {
      showAlert(`⚠️ 아래 일정은 저장되지 않았습니다 (같은 제목·날짜 일정이 이미 있음):\n\n${failedSaves.join("\n")}\n\n배정탭에서 기존 일정을 확인해주세요.`);
    }
    setConfirmed(true);
    setSavedDone(true);
    setConfirmedToast(true);
    setTimeout(() => setConfirmedToast(false), 2000);
    onCreated();
  }

  // 양식 발송 화면이 처음 상태인지 — 지울 게 없으면 '초기화' 버튼 흐리게
  const formIsBlank = services.length === 0 && !pyeong && buildType === "선택" && !pyeongNote && !salesNote
    && !activeForm.formText && activeForm.copied.size === 0 && activeForm.region === "default";

  return (
    <div className="h-full flex flex-col bg-white">
      {/* 예약 확정 토스트 */}
      {confirmedToast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] bg-green-600 text-white px-5 py-3 rounded-xl shadow-xl text-sm font-bold animate-[fadeIn_0.2s_ease-out]">
          ✅ 예약 확정되었습니다!
        </div>
      )}
      {/* 탭 */}
      <div className="flex border-b border-gray-200 bg-white z-10 shrink-0">
        <button onClick={() => setStep(1)} className={`flex-1 py-2.5 text-xs font-bold text-center ${step === 1 ? "text-green-700 border-b-2 border-green-700 bg-green-50" : "text-gray-400"}`}>
          양식 발송
        </button>
        <button onClick={() => setStep(2)} className={`flex-1 py-2.5 text-xs font-bold text-center ${step === 2 ? "text-green-700 border-b-2 border-green-700 bg-green-50" : "text-gray-400"}`}>
          예약 확정
        </button>
        <button onClick={() => setStep(3)} className={`flex-1 py-2.5 text-xs font-bold text-center ${step === 3 ? "text-green-700 border-b-2 border-green-700 bg-green-50" : "text-gray-400"}`}>
          안내 양식
        </button>
      </div>

      {/* Scrollable content area */}
      <div className="flex-1 overflow-y-auto pb-6">
      {/* ===== STEP 1 ===== */}
      {step === 1 && (
        <>
        {/* 양식발송은 단일 세션 — 탭 바 제거. 파싱할 때마다 자동 초기화되어 다음 고객에 재사용. */}
        <div className="p-3 flex flex-col md:flex-row md:gap-6">
        <div className="space-y-3 md:flex-1">
          {/* 서비스 선택 (복수) */}
          <div>
            <label className="text-xs font-bold text-green-700 mb-2 block">서비스 종류 (복수 선택 가능)</label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_SERVICES.map((s) => (
                <button key={s} onClick={() => toggleService(s)}
                  className={`px-2 py-1 rounded-lg text-xs font-medium border transition-colors ${services.find((x) => x.name === s) ? "bg-green-700 text-white border-green-700" : "bg-white text-gray-600 border-gray-200 active:bg-gray-50"}`}>
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* 서비스 순서 */}
          {services.length > 0 && (
            <div>
              <label className="text-xs font-bold text-gray-500 mb-2 block">서비스 순서</label>
              <div className="space-y-1.5">
                {services.map((s, i) => (
                  <div key={s.name} className="flex items-center gap-2 bg-gray-50 rounded-lg px-3 py-2">
                    <span className="w-5 h-5 bg-green-700 text-white rounded-full text-xs font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                    <span className="text-xs font-medium flex-1">{s.name}</span>
                    <button onClick={() => removeService(s.name)} className="text-red-400 text-sm font-bold">✕</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 견적 정보 */}
          <div>
            <label className="text-xs font-bold text-green-700 mb-2 block">견적 정보</label>
            <div className="flex gap-2 mb-3">
              <div className="flex-1">
                <label className="text-xs text-gray-400 mb-0.5 block">평수</label>
                <input value={pyeong} onChange={(e) => setPyeong(e.target.value)} placeholder="예) 34평" type="tel"
                  style={{ fontSize: "12px" }} className="w-full px-3 py-2 border border-gray-200 rounded-lg outline-none focus:border-green-500" />
              </div>
              <div className="flex-1">
                <label className="text-xs text-gray-400 mb-0.5 block">타입</label>
                <select value={buildType} onChange={(e) => setBuildType(e.target.value)}
                  style={{ fontSize: "12px" }} className="w-full px-3 py-2 border border-gray-200 rounded-lg outline-none bg-white focus:border-green-500">
                  <option value="선택">선택</option>
                  {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            </div>
            <div className="mb-3">
              <label className="text-xs text-gray-400 mb-0.5 block">구조 추가 (선택)</label>
              <input value={pyeongNote} onChange={(e) => setPyeongNote(e.target.value)} placeholder="예) 복층, 펜트하우스, 복도식"
                style={{ fontSize: "12px" }} className="w-full px-3 py-2 border border-gray-200 rounded-lg outline-none focus:border-green-500" />
            </div>

            {/* 지역별 예약금 가산금 (컴팩트) — 부산·대구·울산은 +1만, 그 외 +2만. 견적금액 위. */}
            <div className="flex items-center gap-2 flex-wrap mb-3">
              <span className="text-[11px] text-gray-400 shrink-0">지역별 예약금</span>
              {([
                { key: "default" as SalesRegion, label: "수도권 +2만" },
                { key: "south" as SalesRegion, label: "부산·대구·울산 +1만" },
              ]).map((opt) => {
                const selected = activeForm.region === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => changeRegion(opt.key)}
                    className={`px-2 py-1 rounded-md border text-[11px] font-bold transition-colors ${
                      selected
                        ? "bg-green-700 text-white border-green-700"
                        : "bg-white text-gray-500 border-gray-200 active:bg-gray-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* 서비스별 견적 */}
            {services.map((s, i) => (
              <div key={s.name} className="border border-gray-200 rounded-xl p-3 mb-2">
                <div className="flex items-center gap-2 mb-2">
                  <span className="w-5 h-5 bg-green-700 text-white rounded-full text-xs font-bold flex items-center justify-center">{i + 1}</span>
                  <span className="text-sm font-bold text-green-800">{s.name}</span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 block">견적금액</label>
                    <input value={s.quote} onChange={(e) => updateService(s.name, "quote", e.target.value)} placeholder="예) 418000원" type="tel"
                      style={{ fontSize: "12px" }} className="w-full px-2 py-1.5 border border-gray-200 rounded outline-none focus:border-green-500" />
                    {getDiscount(s) > 0 && (
                      <div className="text-[11px] text-orange-600 font-bold mt-0.5">할인가 {getQuoteAfterDiscount(s).toLocaleString()}원</div>
                    )}
                  </div>
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 block whitespace-nowrap">예약금 <span className="text-green-600">(자동·수정)</span></label>
                    <input value={s.deposit} onChange={(e) => updateService(s.name, "deposit", e.target.value)} placeholder="견적금액 입력 시 자동계산" type="tel"
                      style={{ fontSize: "12px" }} className="w-full px-2 py-1.5 border border-gray-200 rounded outline-none focus:border-green-500" />
                    {getDiscount(s) > 0 && (
                      <div className="text-[11px] text-orange-600 font-bold mt-0.5">할인 후 {getDepositAfterDiscount(s).toLocaleString()}원</div>
                    )}
                  </div>
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 block">잔금 (자동)</label>
                    <div className="px-2 py-1.5 bg-gray-50 rounded text-xs text-blue-700 font-bold">
                      {getBalance(s) > 0 ? getBalance(s).toLocaleString() : "0"}
                    </div>
                  </div>
                  {/* 할인 — 견적금액·예약금에서 같은 금액을 빼서 잔금은 그대로 */}
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 block whitespace-nowrap">할인 <span className="text-orange-500">(예약금 차감)</span></label>
                    <input value={s.discount || ""} onChange={(e) => updateService(s.name, "discount", e.target.value.replace(/[^\d]/g, ""))} placeholder="예) 30000" type="tel"
                      style={{ fontSize: "12px" }} className="w-full px-2 py-1.5 border border-gray-200 rounded outline-none focus:border-orange-400" />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* 상담사 특이사항 */}
          <div>
            <label className="text-xs font-bold text-gray-500 mb-1 block">상담사 특이사항</label>
            <textarea value={salesNote} onChange={(e) => setSalesNote(e.target.value)} rows={1}
              placeholder="외부유리창, 에어컨, 세탁기, 곰팡이, 니코틴 등"
              style={{ fontSize: "12px" }} className="w-full px-3 py-2 border border-gray-200 rounded-lg outline-none focus:border-green-500 resize-none" />
          </div>

        </div>

        {/* 오른쪽: 미리보기 (PC) */}
        <div className="space-y-4 mt-4 md:mt-0 md:flex-1 md:sticky md:top-0 md:self-start">
          {/* 캘린더 제목 미리보기 + 오른쪽 '초기화' (입력한 내용 전부 지움 → 10초 동안 같은 자리 '되돌리기') */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-xs font-bold text-gray-500">캘린더 저장 제목 미리보기</label>
              {resetUndo && formIsBlank ? (
                <button
                  type="button"
                  onClick={undoResetWholeForm}
                  className="shrink-0 px-2.5 py-1 rounded-md border border-blue-300 bg-blue-50 text-[11px] font-bold text-blue-600 active:bg-blue-100"
                  title="방금 지운 내용 다시 불러오기"
                >↶ 되돌리기</button>
              ) : (
                <button
                  type="button"
                  onClick={resetWholeForm}
                  disabled={formIsBlank}
                  className="shrink-0 px-2.5 py-1 rounded-md border border-red-200 bg-white text-[11px] font-bold text-red-500 active:bg-red-50 disabled:border-gray-200 disabled:text-gray-300"
                  title="입력한 내용을 모두 지우고 처음 상태로"
                >↺ 초기화</button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {services.length > 0 ? services.map((s, i) => (
                <span key={s.name} className="text-xs px-2 py-1 bg-green-100 text-green-800 rounded-lg font-medium">
                  {getCalTitle(s.name, i)}
                </span>
              )) : (
                <span className="text-xs px-2 py-1 bg-gray-50 text-gray-400 rounded-lg">서비스를 선택하면 표시됩니다</span>
              )}
            </div>
          </div>
          {/* 미리보기 */}
          <div className="bg-green-50 border border-green-200 rounded-xl p-2">
            <div className="flex items-center justify-between mb-1 min-h-[22px]">
              <div className="text-xs font-bold text-green-700">양식 미리보기</div>
              {/* 미리보기 글을 직접 고쳤을 때만 보임 — 고친 글을 버리고 위 입력값으로 만든 양식으로 돌아감 (입력값은 그대로) */}
              {activeForm.formText && activeForm.formText !== getFormText() && (
                <button
                  onClick={() => setFormText("")}
                  className="text-[10px] px-1.5 py-0.5 rounded border border-green-400 text-green-700 active:bg-green-100"
                  title="직접 고친 글 대신 입력한 내용으로 만든 양식으로"
                >↺ 자동 양식으로</button>
              )}
            </div>
            <textarea
              value={activeForm.formText || getFormText()}
              onChange={(e) => setFormText(e.target.value)}
              rows={12}
              style={{ fontSize: "12px" }}
              className="w-full text-gray-700 leading-relaxed rounded-lg p-2 outline-none resize-y bg-white border border-green-200 focus:border-green-500"
            />
          </div>

          {/* 버튼 */}
          <div className="flex gap-2">
            <button onClick={handleCopyFormAndFill}
              className="flex-1 py-2 rounded-lg text-xs font-bold text-white" style={{ background: "#1a6b3c" }}>
              {copied.has("form") ? "✅ 복사됨 + 파싱 기입" : "1. 양식 복사"}
            </button>
            {/* 예약금 안내 — 드롭다운에서 법인 / 일반 계좌를 골라 복사 */}
            <div className="relative flex-1">
              <button onClick={() => setDepositMenuOpen((v) => !v)}
                className="w-full py-2 rounded-lg text-xs font-bold border border-green-700 text-green-700 flex items-center justify-center gap-1">
                {copied.has("depCorp") ? "✅ 법인 복사됨" : copied.has("dep") ? "✅ 일반 복사됨" : "2. 예약금 안내"}
                <svg className={`w-3 h-3 transition-transform ${depositMenuOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" /></svg>
              </button>
              {depositMenuOpen && (
                <>
                  {/* 바깥 누르면 닫기 */}
                  <div className="fixed inset-0 z-40" onClick={() => setDepositMenuOpen(false)} />
                  <div className="absolute right-0 top-full mt-1 z-50 w-full min-w-[170px] bg-white border border-green-200 rounded-lg shadow-lg overflow-hidden">
                    {([
                      ["corp", "법인", "우리은행 · 주식회사 새집느낌", "depCorp"],
                      ["personal", "일반", "카카오뱅크 · 권선우", "dep"],
                    ] as const).map(([kind, name, account, label]) => (
                      <button key={kind} onClick={() => copyDeposit(kind)}
                        className="w-full px-3 py-2 text-left border-b last:border-b-0 border-green-100 active:bg-green-50 hover:bg-green-50">
                        <div className="text-xs font-bold text-green-800">{name}{copied.has(label) ? " ✅" : ""}</div>
                        <div className="text-[10px] text-gray-500">{account}</div>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          <button onClick={goToParseStep}
            className="w-full py-2 rounded-lg text-xs font-bold text-white" style={{ background: "#1a6b3c" }}>
            STEP 2 · 파싱으로 이동 →
          </button>
          <div className="h-8" />
        </div>
        </div>
        </>
      )}

      {/* ===== STEP 2 ===== */}
      {step === 2 && (
        <>
        {/* 예약확정 세션 탭 바 — 여러 고객 병렬로 관리 */}
        <div className="flex items-center gap-1 px-2 py-2 border-b border-gray-100 overflow-x-auto bg-gray-50">
          <button onClick={addConfirmSession} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white border border-dashed border-green-400 text-green-700 shrink-0 active:bg-green-50 sticky left-0 z-10" title="예약확정 추가">+</button>
          {confirmSessions.map(s => {
            const displayName = s.parsedName ? `${s.name} · ${s.parsedName}` : s.name;
            return (
              <div key={s.id} className={`flex items-center gap-1 rounded-lg shrink-0 ${activeConfirmId === s.id ? "bg-green-700 text-white" : "bg-white text-gray-600 border border-gray-200"}`}>
                <button onClick={() => setActiveConfirmId(s.id)} className="px-3 py-1.5 text-xs font-bold">
                  {displayName}
                </button>
                {confirmSessions.length > 1 && (
                  <button onClick={() => removeConfirmSession(s.id)} className={`pr-2 text-xs font-bold ${activeConfirmId === s.id ? "opacity-80 hover:opacity-100" : "opacity-50"}`}>✕</button>
                )}
              </div>
            );
          })}
        </div>
        <div className="p-3 flex flex-col md:flex-row md:gap-6">
        <div className="space-y-3 md:flex-1">
          {/* 고객 답장 붙여넣기 */}
          <div>
            <label className="text-xs font-bold text-green-700 mb-1 block">고객 답장 붙여넣기</label>
            <textarea value={customerText} onChange={(e) => setCustomerText(e.target.value)} rows={8}
              placeholder="고객이 보낸 1~5번 내용을 그대로 복사해서 붙여넣기"
              style={{ fontSize: "12px" }} className="w-full px-3 py-2.5 border border-gray-200 rounded-lg outline-none focus:border-green-500 resize-y min-h-[300px]" />
            <button onClick={parseCustomer} disabled={parsing}
              className="mt-2 w-full py-3.5 rounded-xl text-sm font-bold text-white disabled:opacity-70 transition-colors"
              style={{ background: parseError ? (parseError.startsWith("⚠️") ? "#d97706" : "#dc2626") : parseDone ? "#00a35e" : "#1c1c1e" }}>
              {parsing ? "🔄 AI 파싱 처리중..." : parseError ? (parseError.startsWith("⚠️") ? (parseError.includes("이미 파싱") ? "⚠️ 이미 파싱한 내용" : parseError.includes("누락") ? "⚠️ 일부 누락" : "⚠️ 확인 필요") : "❌ 파싱 실패") : parseDone ? "✅ 자동파싱 완료!" : "🤖 AI 자동 파싱"}
            </button>
            {parseError && (
              <div className={`mt-2 p-2.5 border rounded-lg text-xs font-medium whitespace-pre-line ${
                parseError.startsWith("⚠️")
                  ? "bg-amber-50 border-amber-200 text-amber-700"
                  : "bg-red-50 border-red-200 text-red-600"
              }`}>
                {parseError}
              </div>
            )}
          </div>

          {/* 파싱 결과 — 이름/전화/주소/날짜 중 하나라도 있거나, 일정이 이미 추가됐거나, 고객 답장이 붙여넣어진 경우 표시
              (파싱 실패해도 수동 입력 가능하도록) */}
          {(parsedName || parsedPhone || parsedAddr || parsedWishDate || schedules.length > 0 || customerText.trim().length > 0) && (
            <div ref={parsedResultRef} className="flex flex-col md:flex-row md:gap-6">
            <div className="space-y-4 md:flex-1">
              <div className="border border-green-200 rounded-xl p-3 space-y-2">
                <div className="text-xs font-bold text-green-700 mb-1">파싱 결과 확인 · 수정</div>
                <div className="flex gap-2">
                  <div className="flex-1"><label className="text-xs text-gray-400">1) 성함</label><input value={parsedName} onChange={(e) => setParsedName(e.target.value)} className="w-full px-2 py-1.5 border border-gray-200 rounded outline-none" style={{ fontSize: "12px" }} /></div>
                  <div className="flex-1"><label className="text-xs text-gray-400">3) 연락처</label><input value={parsedPhone} onChange={(e) => setParsedPhone(e.target.value)} className="w-full px-2 py-1.5 border border-gray-200 rounded outline-none" style={{ fontSize: "12px" }} /></div>
                </div>
                <div><label className="text-xs text-gray-400">2) 주소</label><input value={parsedAddr} onChange={(e) => setParsedAddr(e.target.value)} className="w-full px-2 py-1.5 border border-gray-200 rounded outline-none" style={{ fontSize: "12px" }} /></div>
                <div className="flex gap-2">
                  <div className="flex-1"><label className="text-xs text-gray-400">4) 청소희망날짜</label><input value={parsedWishDate} onChange={(e) => setParsedWishDate(e.target.value)} className="w-full px-2 py-1.5 border border-gray-200 rounded outline-none" style={{ fontSize: "12px" }} /></div>
                  <div className="flex-1"><label className="text-xs text-gray-400">7) 평수</label><input value={parsedPyeong} onChange={(e) => setParsedPyeong(e.target.value)} className="w-full px-2 py-1.5 border border-gray-200 rounded outline-none" style={{ fontSize: "12px" }} /></div>
                </div>
                <div>
                  <label className="text-xs text-gray-400">구조 (확장형/복층 등)</label>
                  <input value={parsedPyeongExtra} onChange={(e) => setParsedPyeongExtra(e.target.value)} placeholder="예) 확장형 복층" className="w-full px-2 py-1.5 border border-gray-200 rounded outline-none" style={{ fontSize: "12px" }} />
                </div>
                <div>
                  <label className="text-xs text-gray-400">5) 고객님 특이사항</label>
                  <textarea value={parsedNote} onChange={(e) => setParsedNote(e.target.value)} rows={2} style={{ fontSize: "12px" }} className="w-full px-2 py-1.5 border border-gray-200 rounded outline-none resize-none" />
                </div>
                <div>
                  <label className="text-xs text-gray-400">11) 상담사 특이사항</label>
                  <textarea value={parsedSalesNote} onChange={(e) => { setParsedSalesNote(e.target.value); generateConfirmMsg(); }} rows={2} placeholder="외부유리창, 에어컨, 세탁기, 곰팡이, 니코틴 등" style={{ fontSize: "12px" }} className="w-full px-2 py-1.5 border border-gray-200 rounded outline-none resize-none" />
                </div>
              </div>

              {/* 서비스별 날짜+시간대 */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-green-700 block">일정별 날짜 <span className="text-gray-400 font-normal">캘린더에 각각 저장됩니다</span></label>
                  <button onClick={addScheduleRow} className="text-[10px] px-2 py-1 rounded-lg border border-green-400 text-green-700 font-bold active:bg-green-50" title="일정 추가">
                    + 일정 추가
                  </button>
                </div>
                {schedules.length === 0 && (
                  <div className="p-3 border border-dashed border-gray-300 rounded-xl text-xs text-gray-500 text-center">
                    서비스가 감지되지 않았습니다.<br />
                    우측 상단 <b className="text-green-700">&quot;+ 일정 추가&quot;</b>를 눌러 직접 추가해주세요.
                  </div>
                )}
                {schedules.map((sched, i) => (
                  <div key={i} className="border border-gray-200 rounded-xl p-3 mb-2">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="w-5 h-5 bg-green-700 text-white rounded-full text-xs font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                      <select
                        value={sched.service}
                        onChange={(e) => updateScheduleService(i, e.target.value)}
                        style={{ fontSize: "12px" }}
                        className="flex-1 px-2 py-1 border border-gray-200 rounded outline-none bg-white focus:border-green-500 text-green-800 font-bold"
                      >
                        <option value="선택">서비스 선택</option>
                        {ALL_SERVICES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                      <button onClick={() => removeScheduleRow(i)} className="text-red-400 text-lg font-bold px-2 active:text-red-600" title="이 일정 삭제">×</button>
                    </div>
                    <div className="flex gap-2">
                      <input type="date" value={sched.date} onChange={(e) => {
                        const updated = [...schedules]; updated[i] = { ...sched, date: e.target.value }; setSchedules(updated);
                        generateConfirmMsg(undefined, undefined, undefined, undefined, undefined, undefined, undefined, updated);
                      }} style={{ fontSize: "12px" }} className="flex-1 min-w-0 px-3 py-2 border border-gray-200 rounded-lg outline-none focus:border-green-500" />
                      <WeekdayChip iso={sched.date} />
                      <select value={sched.time} onChange={(e) => {
                        const updated = [...schedules]; updated[i] = { ...sched, time: e.target.value }; setSchedules(updated);
                        generateConfirmMsg(undefined, undefined, undefined, undefined, undefined, undefined, undefined, updated);
                      }} style={{ fontSize: "12px" }} className="px-3 py-2 border border-gray-200 rounded-lg outline-none bg-white focus:border-green-500">
                        <option value="선택">시간대</option>
                        {TIME_SLOTS.map((t) => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </div>
                  </div>
                ))}
              </div>

            </div>
            {/* 오른쪽: 미리보기 (PC) */}
            <div className="space-y-4 mt-4 md:mt-0 md:flex-1 md:sticky md:top-0 md:self-start">
              {/* 캘린더 제목 */}
              <div>
                <label className="text-xs font-bold text-green-700 mb-1 block">캘린더 저장 제목</label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {activeConfirm.services.map((s, i) => (
                    <span key={s.name} className="text-xs px-2 py-1 bg-green-700 text-white rounded-lg font-medium">
                      U{parsedName}/{parsedAddr?.split(" ")[0]}/{userName} [{i + 1}/{activeConfirm.services.length}]/{s.name}
                    </span>
                  ))}
                </div>
                <input value={calendarNote} onChange={(e) => setCalendarNote(e.target.value)} placeholder="캘린더 제목 특이사항 (선택) 예) 카톡(아이디),영업폰"
                  style={{ fontSize: "12px" }} className="w-full px-3 py-2 border border-gray-200 rounded-lg outline-none focus:border-green-500" />
              </div>

              {/* 제목 예시 미리보기 */}
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 mb-2">
                <span className="text-xs font-bold text-gray-600 block mb-1.5">저장될 제목 예시</span>
                <div className="space-y-1">
                  <div className="text-xs text-red-500 font-medium">미입금: u{userName}/미입금/{parsedName || "고객이름"}</div>
                  {activeConfirm.services.map((s, i) => {
                    const noteExtra = calendarNote ? `/${calendarNote}` : "";
                    const time = schedules[i]?.time;
                    const timePrefix = time && time !== "선택" ? `[${time}] ` : "";
                    return (
                      <div key={s.name} className="text-xs text-green-700 font-medium">
                        입금완료: {timePrefix}U{parsedName || "이름"}/{parsedAddr?.split(" ").slice(0, 2).join("") || "지역"}/{userName} [{i + 1}/{activeConfirm.services.length}]/{s.name}{noteExtra}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 확정 메시지 미리보기 */}
              <div className="bg-green-50 border border-green-200 rounded-xl p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-green-700">최종 확정 메시지 미리보기</span>
                  <button onClick={() => generateConfirmMsg()} className="text-xs text-green-600 font-bold">↻ 갱신</button>
                </div>
                <textarea value={confirmMsg} onChange={(e) => setConfirmMsg(e.target.value)} rows={6}
                  style={{ fontSize: "12px" }}
                  className="w-full text-gray-700 font-sans leading-relaxed bg-transparent outline-none resize-y min-h-[120px] md:min-h-[400px]" />
              </div>

              {/* 버튼: 예약 확정 → 양식 복사 → 캘린더 저장 */}
              {!confirmed ? (
                <div className="space-y-2">
                  <button onClick={async () => {
                    // "예약 확정" 버튼 눌렀을 때도 먼저 검증 — 복사 단계까지 간 뒤에야
                    // 막혀서 당황하는 상황 방지.
                    if (!(await validateCustomerInfo())) return; // 성함·주소·연락처 누락이면 여기서 막음
                    if (!(await validateSchedules())) return;
                    if ((await finalConfirmMsg()) === null) return; // 고객에게 복사해 보낼 메시지에도 빠진 줄이 없게
                    setConfirmed(true); setPostDone([]);
                  }}
                    className="w-full py-3 rounded-xl text-sm font-bold text-white" style={{ background: "linear-gradient(135deg, #1a6b3c, #22874c)" }}>
                    예약 확정
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-xs font-bold text-green-700">고객 전송 (순서대로 📋 복사 → 붙여넣기)</div>

                  <div className="text-xs font-bold text-green-700 mb-1">고객 전송 (순서대로 복사 → 붙여넣기)</div>
                  {POST_MSGS.map((msg, i) => (
                    <div key={i} className={`border rounded-xl p-3 ${postDone.includes(i) ? "border-green-300 bg-green-50" : "border-gray-200"}`}>
                      <div className="flex items-center justify-between">
                        <span className={`text-xs font-bold ${postDone.includes(i) ? "text-green-600" : "text-green-800"}`}>
                          {postDone.includes(i) ? "✅ " : ""}{msg.label}
                        </span>
                        <button onClick={() => {
                          handleCopy(msg.getText(), `post${i}`);
                          if (!postDone.includes(i)) setPostDone((p) => [...p, i]);
                        }} className="px-3 py-1 bg-green-700 text-white rounded-lg text-xs font-bold active:bg-green-800">
                          {copied.has(`post${i}`) ? "✅" : "📋 복사"}
                        </button>
                      </div>
                    </div>
                  ))}

                  {/* 2. 캘린더 저장 - "최종 확정 예약 양식" 복사 후 활성화, 저장 완료 시 회색 */}
                  <div className={`border rounded-xl p-3 ${savedDone ? "border-gray-300 bg-gray-100" : postDone.length >= POST_MSGS.length ? "border-blue-300 bg-blue-50" : "border-gray-200 opacity-50"}`}>
                    <button onClick={handleConfirm} disabled={saving || savedDone || postDone.length < POST_MSGS.length}
                      className="w-full py-2.5 rounded-lg text-sm font-bold text-white disabled:opacity-100"
                      style={{ background: savedDone ? "#9ca3af" : "linear-gradient(135deg, #0f4c81, #1a6bb5)" }}>
                      {savedDone ? "✅ 저장 완료" : saving ? "저장 중..." : `2. 📅 캘린더 저장 (${schedules.length}건)`}
                    </button>
                    {!savedDone && postDone.length < POST_MSGS.length && <p className="text-xs text-gray-400 text-center mt-1">위 항목을 복사해야 저장이 활성화됩니다</p>}
                  </div>

                  {savedDone && (
                    <div className="text-center text-xs text-green-600 font-bold py-2">
                      🎉 캘린더 저장 완료!
                    </div>
                  )}
                </div>
              )}
            </div>
            </div>
          )}
          <div className="h-8" />
        </div>
        </div>
        </>
      )}

      {/* ===== STEP 3 · 안내 양식 ===== */}
      {step === 3 && (
        <div className="p-3 flex flex-col md:flex-row md:gap-4">
          <div className="space-y-1.5 md:flex-1 md:max-w-md">
            <div className="flex items-center justify-between mb-1">
              <div className="text-[11px] font-bold text-green-700">
                안내 양식 모음{(isAdmin || canEditTemplates) ? "" : " (관리자만 수정 가능)"}
              </div>
              {canEditTemplates && (
                <button onClick={addTemplate} className="text-[11px] font-bold px-2 py-1 bg-green-700 text-white rounded-lg active:bg-green-800">+ 양식 추가</button>
              )}
            </div>
            {/* 카테고리 탭 */}
            <div className="flex rounded-lg overflow-hidden border border-gray-200 mb-1.5">
              {TEMPLATE_CATEGORIES.map((cat) => {
                const count = templates.filter(t => (t.category || inferCategory(t.title)) === cat).length;
                const active = tplCategory === cat;
                return (
                  <button
                    key={cat}
                    onClick={() => setTplCategory(cat)}
                    className={`flex-1 py-1.5 text-[11px] font-bold transition-colors ${active ? "bg-green-700 text-white" : "bg-white text-gray-500 active:bg-gray-50"}`}
                  >
                    {cat} <span className={active ? "text-green-200" : "text-gray-400"}>{count}</span>
                  </button>
                );
              })}
            </div>
            {templates
              .map((tpl, gi) => ({ tpl, gi }))
              .filter(({ tpl }) => (tpl.category || inferCategory(tpl.title)) === tplCategory)
              .map(({ tpl, gi }) => (
              <TemplateCard
                key={tpl.id}
                id={tpl.id}
                title={tpl.title}
                content={tpl.content}
                category={tpl.category || inferCategory(tpl.title)}
                onCopy={(text) => handleCopy(text, `tpl${gi}`)}
                copied={copied.has(`tpl${gi}`)}
                isAdmin={isAdmin}
                canEdit={canEditTemplates}
                isSelected={selectedTplId === tpl.id}
                onSelect={() => setSelectedTplId(tpl.id)}
                canMoveUp={false}
                canMoveDown={false}
                onMoveUp={() => {}}
                onMoveDown={() => {}}
                onChangeTitle={(v) => updateTemplateField(tpl.id, "title", v)}
                onChangeContent={(v) => updateTemplateField(tpl.id, "content", v)}
                onChangeCategory={(v) => updateTemplateField(tpl.id, "category", v)}
                onDelete={() => deleteTemplate(tpl.id)}
                isDragging={dragTplId === tpl.id}
                isDragOver={dragOverTplId === tpl.id && dragTplId !== tpl.id}
                onDragStart={() => setDragTplId(tpl.id)}
                onDragEnd={() => { setDragTplId(null); setDragOverTplId(null); }}
                onDragOver={() => { if (dragTplId && dragTplId !== tpl.id) setDragOverTplId(tpl.id); }}
                onDrop={() => {
                  if (!dragTplId || dragTplId === tpl.id) return;
                  const fromIdx = templates.findIndex(t => t.id === dragTplId);
                  const toIdx = templates.findIndex(t => t.id === tpl.id);
                  moveTemplateToIdx(fromIdx, toIdx);
                  setDragTplId(null);
                  setDragOverTplId(null);
                }}
              />
            ))}
            {templates.filter(t => (t.category || inferCategory(t.title)) === tplCategory).length === 0 && (
              <div className="py-8 text-center text-xs text-gray-400">이 카테고리에 양식이 없습니다</div>
            )}
          </div>

          {/* PC 전용 오른쪽 미리보기 패널 */}
          <div className="hidden md:block md:flex-1 md:sticky md:top-2 md:self-start">
            {(() => {
              const sel = templates.find(t => t.id === selectedTplId);
              if (!sel) {
                return (
                  <div className="p-8 border border-dashed border-gray-200 rounded-xl text-center text-xs text-gray-400">
                    왼쪽에서 양식을 선택하면 여기에 내용이 표시됩니다
                  </div>
                );
              }
              const selIdx = templates.findIndex(t => t.id === sel.id);
              return (
                <div className="border border-green-200 rounded-xl overflow-hidden bg-white">
                  <div className="px-3 py-2 bg-green-50 border-b border-green-100">
                    <span className="text-sm font-bold text-green-800">{sel.title}</span>
                  </div>
                  <div className="p-3">
                    <textarea
                      value={sel.content}
                      readOnly={!(isAdmin || canEditTemplates)}
                      onChange={(e) => (isAdmin || canEditTemplates) && updateTemplateField(sel.id, "content", e.target.value)}
                      rows={20}
                      style={{ fontSize: "13px" }}
                      className={`w-full text-gray-700 leading-relaxed rounded-lg p-2 outline-none resize-y ${(isAdmin || canEditTemplates) ? "bg-white border border-gray-200 focus:border-green-500" : "bg-gray-50"}`}
                    />
                    <button onClick={() => handleCopy(sel.content, `tpl${selIdx}`)} className="mt-2 w-full py-2 bg-green-700 text-white rounded-lg text-sm font-bold active:bg-green-800">
                      {copied.has(`tpl${selIdx}`) ? "복사됨!" : "복사"}
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
      </div>{/* end scrollable content */}
    </div>
  );
}

// ===== 안내 양식 데이터 =====
type TemplateCategory = "입주청소" | "거주청소" | "기타";
const TEMPLATE_CATEGORIES: TemplateCategory[] = ["입주청소", "거주청소", "기타"];
type Template = { id: string; title: string; content: string; category?: TemplateCategory };

// 안내 양식 버전 — 올리면 기존 localStorage 양식을 새 기본값으로 1회 강제 교체.
// (사무실 공유폴더 예약양식 메모장 기준으로 전면 교체 — 2026-06)
const TEMPLATE_VERSION = "2026-06-09-office-memo";

const DEFAULT_TEMPLATES: { title: string; content: string; category: TemplateCategory }[] = [
  // ===== 입주청소 =====
  { category: "입주청소", title: "견적질문 - 입주청소", content: `문의주셔서 감사합니다.

이사가시는 곳 지역 :

이사 날짜:

청소 원하시는 날짜 :

이사가시는 곳 구조( 예 : 아파트,빌라,오피스텔,단독주택 ) :

이사가시는 곳 평수 (공급면적):

인테리어 여부 :
(새로 인테리어 하고 들어가는 부분이 있다면 기재부탁드립니다)

곰팡이 니코틴 스티커 여부 :

거실에 베란다 있는지 여부 :

말씀해주시면 견적안내드리겠습니다^^` },
  { category: "입주청소", title: "견적답변 - 입주청소", content: `네! 총 비용은 418000원에 진행 가능하시구요.

여기에 스팀살균 피톤치드 모두 포함된 금액이라고 보시면 되세요.

오늘 당일 예약 서비스로 욕실 세면대,거울에 오염방지 코팅도 함께 진행해드리고 있습니다!

인원은 3명정도 방문드리고 있구요 소요시간은 보통 4~6시간 예상되세요.

작업 범위는 외부유리창을 제외한 내부에서 보이는 모든 공간이 청소 범위이시구요, 형광등커버, 서랍장,선반 이런것들도 탈거할 수 있는 모든 것들을 빼내서 안쪽까지 꼼꼼하게 청소해드리고 있어요.

또한 웬만하면 완벽하게 작업해드리려고하지만 혹시라도 미흡한 부분이 나올 경우 AS는 기간없이 언제든 가능합니다!

입주청소 비용 인원

https://blog.naver.com/newhousefeeling/223288427070

입주청소

https://blog.naver.com/newhousefeeling/223116032099` },

  // ===== 거주청소 =====
  { category: "거주청소", title: "견적질문 - 거주청소", content: `문의주셔서 감사합니다.

지역 :

청소 원하시는 날짜 :

구조( 예 : 아파트,빌라,오피스텔,단독주택 ) :

평수 (공급면적):

인테리어 여부 :
(새로 인테리어 하고 들어가는 부분이 있다면 기재부탁드립니다)

집 내부 곰팡이 니코틴 스티커 여부 :

거실에 베란다 있는지 여부 :

반려동물 키우는지 여부 :

거주청소를 원하는 이유 (예 하자보수로 인한 청소, 대청소, 출산맞이 청소 등 ) :

짐을빼는 전체 탈거 거주청소 or 짐을안빼는 일반 거주청소 유형 선택 :

말씀해주시면 견적안내드리겠습니다^^` },
  { category: "거주청소", title: "견적답변 - 일반거주청소", content: `네! 거주청소 총 비용은 450000원에 진행 가능하시구요.

여기에 스팀살균 피톤치드 모두 포함된 금액이라고 보시면 되세요.

오늘 당일 예약 서비스로 욕실 세면대,거울에 오염방지 코팅도 함께 진행해드리고 있습니다!

인원은 3명정도 방문드리고 있구요 소요시간은 보통 4~6시간 예상되세요.

작업 범위는 외부유리창을 제외한 내부에서 보이는 모든 공간이 청소 범위이시구요, 형광등커버, 배수구 시설물들 등 탈거할 수 있는 모든 것들을 빼내서 안쪽까지 꼼꼼하게 청소해드리고 있어요.

서랍장 내부는 짐이 없는 곳들은 모두 탈거해서 청소가 진행되시구요, 짐이 있을경우 개인용품 방지 차원에서 그대로 둔 상태에서 문짝 앞뒷쪽까지 모두 청소들어가며, 가전청소는 겉면까지 작업들어가고 있습니다!

저희 새집느낌 거주 대청소는 경력 5년이상 베테랑 전문 관리사가 방문드립니다.

또한 웬만하면 완벽하게 작업해드리려고하지만 혹시라도 미흡한 부분이 나올 경우 AS는 기간없이 언제든 가능합니다!

청소 비용 인원

https://blog.naver.com/newhousefeeling/223288427070` },
  { category: "거주청소", title: "견적답변 - 탈거거주청소", content: `네! 거주청소 총 비용은 970000원에 진행 가능하시구요.

여기에 스팀살균 피톤치드 모두 포함된 금액이라고 보시면 되세요.

오늘 당일 예약 서비스로 욕실 세면대,거울에 오염방지 코팅도 함께 진행해드리고 있습니다!

인원은 3명정도 방문드리고 있구요 소요시간은 보통 6~8시간 예상되세요.

작업 범위는 외부유리창을 제외한 내부에서 보이는 모든 공간이 청소 범위이시구요, 형광등커버, 서랍장,선반 이런것들도 탈거할 수 있는 모든 것들을 빼내서 안쪽까지 꼼꼼하게 청소해드리고 있어요.

서랍장 내부 모두 탈거해서 청소가 진행되시구요

저희 새집느낌 거주 대청소는 하루 한집만 운영하고 있으며 경력 5년이상 베테랑 전문 관리사가 방문드립니다.

또한 웬만하면 완벽하게 작업해드리려고하지만 혹시라도 미흡한 부분이 나올 경우 AS는 기간없이 언제든 가능합니다!

청소 비용 인원

https://blog.naver.com/newhousefeeling/223288427070` },

  // ===== 기타 =====
  { category: "기타", title: "예약 양식", content: `<예약 양식>

안녕하세요 고객님
예약 양식 전달드립니다^^

1)성함 :
2)주소 :
3)연락처 :
4)청소희망날짜:
(오전: 7시~9시, 오후: 1시~3시 사이 방문 선택)
5)신경쓰고 싶은곳 및 특이사항 :
------------------------------
6)평수 : 평
7)견적금액(공급가액) : 원
8)예 약 금 : 원
9)잔 금 : 원
10)상담사 특이사항:

확인 차원에서 1~5번까지
체크사항 보내주시면
예약 빠르게 도와 드리겠습니다.
감사합니다.

*예약금은 본사 확정 비용, 잔금과 세금 증빙은 당일 관리점에서 작업 마무리 후 처리됩니다.
*최종 정산은 현장 작업 완료 후 공급가액과 부가세를 구분하여 안내드립니다.` },
  { category: "기타", title: "예약금 양식", content: `우리은행1005 504 852384 주식회사 새집느낌 여기로

예약금 63000원

보내주시면 예약 확정 도와드리겠습니다 :)

예약자 성함으로 입금부탁드립니다, 예약자 성함이 아닌 경우 입금자명 따로 기재부탁드립니다,

-----------------------------

1번~5번 성함 주소 연락처만 한번더 체크해서 작성해주시면 예약 확정 해드리겠습니다 감사합니다 ^^` },
  { category: "기타", title: "예약 마무리", content: `확인했습니다!

해피콜은 보통 1일전 오후 12시~18시 사이 드리고 있으니 참고 부탁드리며,
방문에 필요한 집 비밀번호, 임시 방문증 등은 1일 전 해피콜 드린 관리사님께 전달주시면 감사드리겠습니다.` },
  { category: "기타", title: "상담지원", content: `<비용안내>
안녕하세요.새집느낌입니다^^ 문의주셔서 감사합니다.

상담 안내 받으신 비용은 32평 / 확장형 / 인테리어 / 490000원 / 3명 / 5~6시간 / 피톤치드무료입니다.

당일 예약자에 한해 50000원 상당의
3가지 서비스가 진행됩니다!

(고객님께만 드리는 특별한 혜택)
1.피톤치드 2.스팀청소 3.욕실발수코팅(수전,세면대,거울)

"저희는 프랜차이즈 업체가 아닙니다"
집청소 한가지만 연구해온 홈케어 전문업체입니다!

3500건 세대 이상 진행한 경력으로 저희 새집느낌에서
"안심" "신뢰" 드리도록 하겠습니다.

----------------------------

혹시 뉴스에 나오는 입주청소 업체들의 보복, 피해사례 알고계시나요?

입주청소 비용 인원(입주청소 피해 당하지 않으려면 필독)
https://blog.naver.com/newhousefeeling/223288427070

입주청소
https://blog.naver.com/newhousefeeling/223116032099

새집증후군
https://blog.naver.com/newhousefeeling/223414718958

카톡 문의하기 :http://pf.kakao.com/_drMZxj/chat` },
  { category: "기타", title: "비용·청소범위", content: `총 견적비용은 xx만원에 진행 가능하시구요.

작업은 다음과 같습니다^^

브랜드친환경세제
공간별 구분 걸레 사용
스팀 살균 청소

범위
(전체 공통 사항)
내부 유리창 포함(외창 범위는 제외), 창틀, 몰딩,천장, 벽면, 바닥, 걸레받이,문짝 앞뒤,서랍장 및 내부 레일,방충망

(주방)
세탁실,싱크대 서랍장, 배수구,후드 및 후드필터,형광등커버,천장, 벽면, 바닥, 걸레받이 내부

(거실)
형광등커버,콘센트,아트월

(안방)
형광등커버,콘센트,화장대,서랍장, 선반,방충망,실외기실

(화장실)
천장, 벽면, 바닥,환풍기커버,수건서랍장,세면대, 변기,욕조, 샤워부스,배수구, 배수구드레인

(베란다)
유리창, 창틀,배수구, 배수구드레인,빨래건조대,방충망

(현관)
신발장 및 시설물 전체

(서비스)
30000원 상당의 피톤치드 탈취 살균 서비스 무료 제공` },
  { category: "기타", title: "추가비용 Q&A 고지사항", content: `고객님들과의 원활한 소통을 위해 드리는 추가비용 안내

QnA 고지사항이니, 반드시 읽어주세요.

웬만한 적은 오염은 서비스로 모두 진행해 드리지만, 범위가 너무 넓고 심한 경우에만 해당되는 내용이오니 참고 부탁드립니다. ^^

Q. 외창 청소는 기본인가요?

A. 입주청소는 기본적으로 내부 공간 케어를 진행하기 때문에 외창은 추가 비용이 발생 되는 부분입니다. 나노코팅, 탄성코트, 줄눈 시공과 같은 추가 서비스 사항입니다.

Q. 빌트인 가전, 블라인드 커튼 청소도 해주시나요?

A. 입주청소는 비어져있는 공간을 청소하는 것이기 때문에, 가전과 커튼 블라인드가 있는 상태에서 내부까지 청소하게 되는것은 거주 청소로 분류 됩니다. 따라서 평 단가에 변화가 있거나 추가 비용으로 대체 하고 있습니다.

Q. 입주청소에 곰팡이도 포함되나요?

A. 곰팡이 같은 특수 오염은 사용되는 세제와, 기본 홈케어에 사용되는 세제가 아닌 차아염소산 나트륨 즉, 락스 성분이 있는 세제를 사용해야 하기 때문에 담당자의 몸에 유해 물질이 닿게 되며, 건강을 헤치게 됩니다.

따라서 건강을 헤치는 요소의 경우 추가 비용에 의한 서비스 사항으로 시공으로 분류한다고 생각하시면 되겠습니다.

Q. 입주청소에 니코틴 제거도 포함되나요?

A. 니코틴 같은 특수 오염 또한 곰팡이와 마찬가지로 특수한 성분이 들어간 전문가용 세제를 사용하게 됩니다. 니코틴을 녹여내는 과정에서 담당자의 몸에 유해 물질이 닿게 되고 호흡하기 때문에 건강을 헤치는 요소로 분류되어 추가, 및 시공 비용이 생기게 됩니다.

Q. 전 집주인이 남기고 간 스티커, 끈끈이도 입주청소 시 함께 제거해 주시나요?

A. 스티커와 끈끈이 제거는 기본적으로 스크래퍼 또는 칼날을 사용하여 제거하거나, 특수 장비를 통한 전문 작업을 필요로 합니다. 따라서 손상을 시키며 구조물들을 케어하기 때문에, 파손 시 생기는 배상금이 우려되기 때문에, 전문 기술에 의한 추가 비용이 발생하게 됩니다` },
  { category: "기타", title: "추가비용 안내", content: `<추가 견적 안내 사항>
저희 업체는 현장 추가비용은 만들지 않으려고 노력하고 있습니다.
웬만한 적은 범위들은 서비스로 진행되시며
추가 견적이 나올 수 있는 상황은 다음과 같습니다.^^

-상담때 확인이 안된 인테리어로 인한 심각한 분진 및 먼지
-가전 내부청소
-천장, 몰딩의 심각한 니코틴 오염
-별도로 설치한 서랍장, 붙박이장(안방 화장대,작은방 1개 까지 기본 옵션)
-3층 이상으로 엘리베이터가 없을경우
-다량의 심각한 곰팡이
-다량의 심각한 스티커 및 시트지
-주차비가 별도로 필요할 경우
-이사지연,기타시공으로 인한 작업대기시간 생길 경우
-반려동물 털,배설물 오염이 심할 경우` },
  { category: "기타", title: "추가비용 (곰팡이/니코틴/스티커)", content: `곰팡이 니코틴 스티커 같은경우 범위가 적으면 저희가 웬만하면 서비스로 진행해드리고 범위가 넓을경우에만 보통 3~6만원 정도 예상해주시면 되십니다^^` },
  { category: "기타", title: "마무리", content: `다음에 꼭 연락주세요 감사합니다!^^

입주청소 비용 인원

https://blog.naver.com/newhousefeeling/223288427070

입주청소

https://blog.naver.com/newhousefeeling/223116032099

새집증후군

https://blog.naver.com/newhousefeeling/223414718958


공식 홈페이지

https://www.newhousecare.com/` },
  { category: "기타", title: "인원 안내", content: `한국인 외국인 혼성으로 섞여있습니다^^

그리고 한국인 외국인을 떠나서 모두 정기적으로 청소교육을 실시하고 있으며 검수도 2차 검수로 1차 업체 자체 검수, 2차 고객검수로 진행하고 있으며

추후 미흡한 부분이 발견되어도 무상으로 as해드리고 있습니다^-^

네 고객님 저희는 부분적으로 해외 인원도 있긴하구요. 하지만 저희 팀원은 모두 용모 단정하고 한국어등급 3~4등급 이상만 채용을 하고 있구요. 게다가 저희랑 1~2년 이상 함께 호흡을 맞춘 팀원들만 같이 방문을 드리고 있기 때문에 전혀 걱정 안하셔도 됩니다. ` },
  { category: "기타", title: "일반 vs 고퀄리티 청소", content: `고퀄리티청소와 일반청소의 차이점은 사실 한끗 차이에 있습니다.

모서리나 틈사이에 먼지들을 얼마나 잘 제거해주는지, 얼마나 실수를 최소화 하는지에 따라 비용 차이가 있다고 보시면됩니다.

만약 입주청소 후에도 어느정도는 내가 닦아내면서 살지뭐.. 라고 생각하시는분들은 일반청소가 적당하시며 모든 공간을 완벽하게 닦아내고 입주하고 싶다고 하시면 고퀄리티 청소가 적당합니다.

하지만 그동안 여러 업체에 청소를 맡겨본 결과 하루 한집만 청소하는 업체도 100퍼센트 완벽한 청소를 해내는건 어려웠다는 의견입니다.

또한 고가의 장비, 성능 좋은 도구들도 직접 사용하고 연구해본결과 세제,타올을 제외하고는 청소를 하는 시공자들의 편의가 좋아질뿐 청소 퀄리티에 영향을 주진 않았습니다

결국엔 약간의 손을 조금씩 봐야하고 이 부분을 고려해서 청소업체를 선정하시면 많은 도움이 되실거라 생각합니다.` },
  { category: "기타", title: "견적질문 - 상가청소", content: `1)상가청소 양식

지역 :
업종 :
연락처 :

남겨주시면 베테랑 종합청소 전문가분을 통해서 바로 상담 받으실 수 있도록 전화드리겠습니다.` },
  { category: "기타", title: "견적질문 - 줄눈시공", content: `줄눈시공 문의주셔서 감사합니다.

줄눈 시공 희망날짜 :

시공받으시는 곳 집 평수 (공급면적):

희망 하시는 시공 범위 : ( 예시 : 화장실1개, 현관, 안방베란다or세탁실 ) :

말씀해주시면 견적안내드리겠습니다^^` },
  { category: "기타", title: "견적답변 - 줄눈시공", content: `네! 총 비용은 418000원에 진행 가능하시구요.

여기에 스팀살균 피톤치드 모두 포함된 금액이라고 보시면 되세요.

오늘 당일 예약 서비스로 욕실 세면대,거울에 오염방지 코팅도 함께 진행해드리고 있습니다!

인원은 3명정도 방문드리고 있구요 소요시간은 보통 4~6시간 예상되세요.

작업 범위는 외부유리창을 제외한 내부에서 보이는 모든 공간이 청소 범위이시구요, 형광등커버, 서랍장,선반 이런것들도 탈거할 수 있는 모든 것들을 빼내서 안쪽까지 꼼꼼하게 청소해드리고 있어요.

또한 웬만하면 완벽하게 작업해드리려고하지만 혹시라도 미흡한 부분이 나올 경우 AS는 기간없이 언제든 가능합니다!

입주청소 비용 인원

https://blog.naver.com/newhousefeeling/223288427070

입주청소

https://blog.naver.com/newhousefeeling/223116032099` },
  { category: "기타", title: "견적질문 - 포장이사", content: `문의주셔서 감사합니다.

출발 주소지 :

도착 주소지 :

희망날짜 :

이사가시는 곳 구조( 예 : 아파트,빌라,오피스텔,단독주택 ) :

이사가시는 곳 평수 (공급면적):

말씀해주시면 견적안내드리겠습니다^^` },
  { category: "기타", title: "가전청소 비용안내", content: `네, 고객님 😊
가전 청소의 경우 완전 분해 세척은 아닌 점 참고 부탁드립니다.
가전 전용 세척제와 스팀 청소를 기반으로, 외관 및 분해하지 않는 범위 내에서 최대한 꼼꼼하게 진행됩니다.

가전 청소 비용 안내

-에어컨 청소: 1대당 15,000원
-냉장고 청소: 30,000원 ~ 50,000원
-세탁기 청소: 20,000원 ~ 50,000원
-김치냉장고 청소: 30,000원 ~ 50,000원
-스타일러 청소: 30,000원 ~ 50,000원

세트 상품 안내

-에어컨 + 냉장고 + 세탁기 세트: 50,000원
(원룸·투룸 고객님 전용)` },
  { category: "기타", title: "에어컨청소 안내 (분해/간단)", content: `넵 고객님 😊
에어컨 청소 비용은 이미 사용하신 에어컨 기준으로 아래와 같습니다.

-벽걸이 에어컨: 7만 원
-스탠드 에어컨: 13만 원
-천장형 1way 에어컨: 10만 원

또한 새 에어컨의 경우에는
-1대당 15,000원으로 진행됩니다.

청소 방식도 안내드리면,

이미 사용한 에어컨은 내부 부속품을 모두 분리하여 진행하는 완전 분해 청소로 진행되며
새 에어컨은 필터 및 외부 커버 위주 청소로 진행됩니다.

추가로 궁금하신 점 있으시면 편하게 문의 주세요!` },
  { category: "기타", title: "에어컨청소 견적 안내", content: `네 고객님 에어컨청소 같은경우 저희 기사님께서 직접 연락드려서 견적 안내드릴 도와드리고 있습니다!

아래 양식에 맞춰서 간단히 성함 주소 연락처만 작성해주시면 빠르게 안내 도와드리겠습니다!

<에어컨 청소 문의 양식>

이름 :
주소 :
연락처 : ` },
  { category: "기타", title: "붙박이장 비용안내", content: `새로 설치한 부분이시라면 비용이 따로 발생되고 사이즈에 따라 달라지세용 ^^

기본 옵션 외 붙박이장 가격표 안내드립니다.

(작은방1개, 안방 화장대,전체 펜트리 기본)

그외 별도로 설치된 옵션장 가격표

1자~5자 30000원

6자~15자 50000원

16자~30자 70000원이상 예상해주시면 되세요😊` },
  { category: "기타", title: "날짜 변경 안내", content: `안녕하세요! 가능하십니다! 근데 죄송하지만, 저희가 날짜 변경 담당자가 평일만 근무를 하고 있어서 월요일에 연락 다시 주시면 빠르게 변경 도와드리겠습니다!` },
  { category: "기타", title: "일정 변경 양식", content: `<< 일정 변경 양식 >>

변경 전 날짜:
변경 원하는 날짜 :
성함 :
연락처 :
변경 사유 :

위 간단히 작성해주시면 빠르게 변경 도와드리겠습니다.^^

누락 및 오류 방지 차원에서 작성을 부탁드리고 있습니다 불편하시겠지만 양해 부탁드립니다!

감사합니다.` },
  { category: "기타", title: "일정 취소 양식", content: `<< 일정 취소 양식 >>

성함 :
연락처 :
청소 날짜 :
결제하신 예약금 :
취소 사유 :
환불 은행 및 계좌 :

누락 및 오류 방지 차원에서 작성을 부탁드리고 있습니다 불편하시겠지만 양해 부탁드립니다!

환불까지는 최대 48시간까지 걸릴 수 있으며, 예약금 반환 금액은 예약 고지 기준대로 반환 해드립니다.  참고 부탁드립니다.

감사합니다.` },
  { category: "기타", title: "AS 고지사항", content: `안녕하세요 고객님 불편함 드려서 먼저 고개 숙여 사과드립니다.

해당 부분 확인 후 저희가 할 수 있는 모든 조치는 다해드릴 수 있도록 빠르게 움직여 보도록 하겠습니다.

다시 한번 죄송합니다. 잠시만 기다려주세요.` },
  { category: "기타", title: "불만접수 고객 양식", content: `!!!!!!!!!!AS접수양식!!!!!!!!!!!!

AS 발생 팀 :
고객 성함 :
연락처 :
청소일 :
접수내용: ` },
  { category: "기타", title: "청소 완료 고객 문의 양식", content: `<<청소 완료 고객 문의 양식>>

고객 이름 :
고객 연락처 :
진행했던 관리점 : 성원 관리점 OR 상태 관리점
특이사항 : 사유 확인안됨 OR 문자 연락 OR 카톡연락 OR 전화연락

고객과의 이중 소통으로 인한 불만 및 오류가 자주 발생하여
오류가 발생함을 방지하기 위한 목적입니다.

이부분 참고하셔서 고객님께
최대한 긴급으로 연락 부탁드립니다.` },
  { category: "기타", title: "인터넷 상담", content: `안녕하세요 고객님

1.성함
2.연락처
3.기존에 사용 중이신 통신사

알려주시면 친절하게 이어서 상담 도와드리겠습니다!` },
  { category: "기타", title: "인터넷 안내", content: `아참 그리구요 이번에 이사하실때 인터넷도 알아보고 계시다면 1644-0199로 연락주시면

저희 새집느낌 인터넷 센터 통해서 48만원 지원금도 받고 청소 비용도 10~20만원 할인받을 수 있으셔서 참고하시면 좋으실거 같으세용

참고해보세요 고객님^^
오늘도 좋은 하루되세요!` },
  { category: "기타", title: "인터넷 접수완료 1", content: `<접수완료>

고객님 상담도와드린 새집느낌통신 권선우 상담사입니다.

소중한 시간 내어주셔서 감사드립니다.

요청주신 개통 정보 안내도와드리겠습니다.

고객님께서 가입하신 상품은

인터넷 설치비 56100 원 익월 청구서에 합산될 예정입니다! 미리 참고 부탁드립니다 (지원금 송금을 위해 설치되면 연락한번 주세요!!)

기존 사용중이신 타사서비스가 있을 경우 이중 요금 청구 될 수 있으므로 설치 완료 후 기존통신사는
고객님께서
직접 해지신청 해주셔야 하며 약정기간 내 이전하시게 되면 이전설치비가 부과됩니다.

인터넷은 가정용이라 PC 2대를 초과해서 사용할 경우 추가요금 발생될수 있습니다.
(TV가입시 : 티비는 셋탑 1대당 1대의 TV만 시청이 가능합니다.)

신청해드린 상품의 약정기간은 3년이며, 3년내 해지시 본사기준 위약금이 부과됩니다.

저희가 드리는 사은품은 1년이상 이 계약조건 그대로 정상사용 하시는 조건으로 사은품이 지급되기에 1년안에, 해지, 정지, 위약금면제해지, 자동이체 해지, 복지할인 , 교육청 할인, 다자녀할인,
상품하향 및 상품변경등 하게 될 경우 사은품 전액 저희쪽으로 돌려주셔야 하며 본사에서 편법 재가입 방지차 여러 가지로 사용이력을 확인하게 되고 가입자나 납부자, 휴대폰 결합구성원 설치주소,
사용중인 PC의 MAC주소까지 하나라도 중복 확인될 경우 동일고객이 편법 재가입한 것으로 간주하고 마찬가지 받으신 사은품은 전액 환수되니 꼭 확인부탁드립니다.

- 전화번호이동 - 기존 사용하시던 전화는 자동으로 해지되니 절~대 해지하는일 없도록 주의 부탁드리며, 이번에 인터넷 설치후에 기존에 있던 인터넷만(인터넷과 티비만) 해지 부탁드립니다.^^` },
  { category: "기타", title: "인터넷 접수완료 2", content: `<접수완료-2>
결합에 대한 안내사항입니다! 설치 후 KT100, LG101, SK106 전화하셔서 30일내로 본인폰과 별도로 결합 해주셔야합니다!

꼭 부탁드립니다 ^^` },
];

// ===== 안내 양식 카드 =====
function TemplateCard({
  id, title, content, category, onCopy, copied, isAdmin, canEdit,
  isSelected, onSelect,
  canMoveUp, canMoveDown, onMoveUp, onMoveDown,
  onChangeTitle, onChangeContent, onChangeCategory, onDelete,
  isDragging, isDragOver, onDragStart, onDragEnd, onDragOver, onDrop,
}: {
  id: string; title: string; content: string; category?: TemplateCategory; onCopy: (text: string) => void; copied: boolean;
  isAdmin: boolean; canEdit?: boolean;
  isSelected?: boolean; onSelect?: () => void;
  canMoveUp?: boolean; canMoveDown?: boolean; onMoveUp?: () => void; onMoveDown?: () => void;
  onChangeTitle?: (v: string) => void; onChangeContent?: (v: string) => void; onChangeCategory?: (v: string) => void; onDelete?: () => void;
  isDragging?: boolean; isDragOver?: boolean;
  onDragStart?: () => void; onDragEnd?: () => void; onDragOver?: () => void; onDrop?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(title);

  return (
    <div
      data-tplid={id}
      className={`border rounded-xl overflow-hidden transition-all ${isDragOver ? "border-green-500 border-dashed bg-green-50/40" : isDragging ? "opacity-40 scale-95 border-gray-200" : isSelected ? "border-green-500 bg-green-50/30 md:ring-1 md:ring-green-300" : "border-gray-200"}`}
      onDragOver={(e) => { e.preventDefault(); onDragOver?.(); }}
      onDrop={(e) => { e.preventDefault(); onDrop?.(); }}
    >
      <div className="w-full px-2 py-1 flex items-center gap-1.5">
        {(isAdmin || canEdit) && (
          <div
            draggable
            onDragStart={() => onDragStart?.()}
            onDragEnd={() => onDragEnd?.()}
            onTouchStart={() => onDragStart?.()}
            onTouchMove={(e) => {
              const touch = e.touches[0];
              const els = document.elementsFromPoint(touch.clientX, touch.clientY);
              for (const el of els) {
                const card = (el as HTMLElement).closest("[data-tplid]");
                if (card) {
                  const overId = card.getAttribute("data-tplid");
                  if (overId && overId !== id) onDragOver?.();
                  break;
                }
              }
            }}
            onTouchEnd={() => onDrop?.()}
            className="flex items-center justify-center w-4 h-5 cursor-grab active:cursor-grabbing shrink-0 touch-none"
            title="드래그로 순서 이동"
          >
            <svg className="w-3 h-3.5 text-gray-300" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>
          </div>
        )}
        {(isAdmin || canEdit) && (
          <div className="flex flex-col gap-0 shrink-0">
            <button disabled={!canMoveUp} onClick={() => onMoveUp?.()} className="p-0 rounded active:bg-gray-200 disabled:opacity-20 leading-none">
              <svg className="w-2.5 h-2.5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 15l7-7 7 7" /></svg>
            </button>
            <button disabled={!canMoveDown} onClick={() => onMoveDown?.()} className="p-0 rounded active:bg-gray-200 disabled:opacity-20 leading-none">
              <svg className="w-2.5 h-2.5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" /></svg>
            </button>
          </div>
        )}
        {(isAdmin || canEdit) && editingTitle ? (
          <input
            value={titleDraft}
            autoFocus
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => { if (titleDraft.trim()) onChangeTitle?.(titleDraft.trim()); setEditingTitle(false); }}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setTitleDraft(title); setEditingTitle(false); } }}
            className="flex-1 text-[12px] font-medium text-gray-800 border-b-2 border-green-400 outline-none bg-transparent px-1 py-0"
          />
        ) : (
          <>
            <button
              onClick={() => { setOpen(!open); onSelect?.(); }}
              className="flex-1 flex items-center justify-between text-left active:bg-gray-50 rounded px-1 py-0.5 min-w-0"
            >
              <span className="text-[12px] font-medium text-gray-800 truncate">{title}</span>
              <svg className={`w-3 h-3 text-gray-400 transition-transform shrink-0 ${open ? "rotate-90" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>
            {(isAdmin || canEdit) && (
              <button
                onClick={() => { setTitleDraft(title); setEditingTitle(true); }}
                className="p-1 text-gray-300 active:text-green-500 shrink-0"
                title="제목 수정"
              >
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536M9 13l6.586-6.586a2 2 0 112.828 2.828L11.828 15.828a2 2 0 01-1.415.586H9v-2a2 2 0 01.586-1.414z" /></svg>
              </button>
            )}
          </>
        )}
        {canEdit && (
          <button onClick={() => onDelete?.()} className="p-1 text-gray-300 active:text-red-500 shrink-0" title="삭제">
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        )}
      </div>
      {open && (
        <div className="px-3 pb-2.5 border-t border-gray-100 md:hidden">
          {/* 카테고리 변경 (편집 권한자만) */}
          {(isAdmin || canEdit) && (
            <div className="flex items-center gap-2 mt-2">
              <span className="text-[11px] text-gray-400 shrink-0">카테고리</span>
              <select
                value={category || "기타"}
                onChange={(e) => onChangeCategory?.(e.target.value)}
                className="flex-1 text-[12px] border border-gray-200 rounded-lg px-2 py-1 outline-none bg-white"
              >
                {TEMPLATE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          )}
          <textarea
            value={content}
            readOnly={!(isAdmin || canEdit)}
            onChange={(e) => (isAdmin || canEdit) && onChangeContent?.(e.target.value)}
            rows={8}
            style={{ fontSize: "12px" }}
            className={`w-full mt-2 text-gray-700 leading-relaxed rounded-lg p-2 outline-none resize-y ${(isAdmin || canEdit) ? "bg-white border border-gray-200 focus:border-green-500" : "bg-gray-50"}`}
          />
          <button onClick={() => onCopy(content)} className="mt-1.5 w-full py-1.5 bg-green-700 text-white rounded-lg text-xs font-bold active:bg-green-800">
            {copied ? "복사됨!" : "복사"}
          </button>
        </div>
      )}
    </div>
  );
}

// ===== 예약 보관함 =====
interface BookingData {
  services: ServiceEntry[];
  parsedName: string;
  parsedPhone: string;
  parsedAddr: string;
  parsedWishDate?: string;
  confirmMsg: string;
  userName: string;
  customerText?: string;
  pyeong?: string;
  savedAt: string;
}

function SavedBookings({ onLoad, onSave }: {
  onLoad: (data: BookingData) => void;
  onSave: () => Omit<BookingData, "savedAt">;
}) {
  const [items, setItems] = useState<BookingData[]>([]);
  const [showList, setShowList] = useState(false);

  function loadItems() {
    try {
      const saved = localStorage.getItem("savedBookings");
      if (saved) setItems(JSON.parse(saved));
    } catch {}
  }

  function saveCurrentBooking() {
    const currentData = onSave();
    if (!currentData.parsedName && !currentData.confirmMsg) {
      showAlert("저장할 예약 내용이 없습니다. 파싱 후 저장해주세요.");
      return;
    }
    const newItem: BookingData = { ...currentData, savedAt: new Date().toISOString() };
    loadItems();
    const updated = [newItem, ...items].slice(0, 50);
    setItems(updated);
    localStorage.setItem("savedBookings", JSON.stringify(updated));
    showAlert("임시 저장 완료!");
  }

  function deleteItem(idx: number) {
    const updated = items.filter((_, i) => i !== idx);
    setItems(updated);
    localStorage.setItem("savedBookings", JSON.stringify(updated));
  }

  return (
    <div>
      <div className="flex gap-2 mb-2">
        <button onClick={saveCurrentBooking} className="flex-1 py-2 bg-blue-50 text-blue-700 rounded-lg text-xs font-bold active:bg-blue-100">
          💾 현재 예약 저장
        </button>
        <button onClick={() => { setShowList(!showList); if (!showList) loadItems(); }} className="flex-1 py-2 bg-gray-100 text-gray-700 rounded-lg text-xs font-bold active:bg-gray-200">
          📂 보관함 ({items.length || "불러오기"})
        </button>
      </div>

      {showList && (
        <div className="space-y-1.5 max-h-[300px] overflow-y-auto">
          {items.length === 0 ? (
            <div className="py-4 text-center text-xs text-gray-400">저장된 예약이 없습니다</div>
          ) : items.map((item, i) => (
            <div key={i} className="flex items-center gap-2 bg-gray-50 rounded-lg px-3 py-2">
              <div className="flex-1 min-w-0 cursor-pointer" onClick={() => onLoad(item)}>
                <div className="text-sm font-medium text-gray-800 truncate">{item.parsedName || "이름없음"} · {item.parsedAddr || "주소없음"}</div>
                <div className="text-xs text-gray-400">{item.services?.map((s) => s.name).join(", ")} · {new Date(item.savedAt).toLocaleDateString("ko")}</div>
              </div>
              <button onClick={() => deleteItem(i)} className="text-red-400 text-xs shrink-0">✕</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
