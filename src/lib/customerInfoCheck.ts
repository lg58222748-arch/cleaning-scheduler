// 영업탭 예약확정 — 고객 기본 정보(성함·주소·연락처) 누락 검사.
//
// 성함·주소·연락처가 빠진 채로 캘린더에 저장되면 팀장이 고객에게 연락할 수 없고,
// CRM 쪽 예약확정 표시·만족도 문자(전화번호로 맞춤)도 안 된다. → 빠져 있으면 저장을 막는다.
// (대표님 2026-12-29: "파싱하고 나서 연락처나 이름 이런 거 누락 있으면 캘린더 저장 안 되게끔")

export type CustomerInfo = { name: string; addr: string; phone: string };

// '파싱 결과 확인 · 수정' 칸 기준으로 빠진 항목 이름 목록 (없으면 빈 배열)
export function missingCustomerInfo(v: CustomerInfo): string[] {
  const missing: string[] = [];
  if (!v.name.trim()) missing.push("1) 성함");
  if (!v.addr.trim()) missing.push("2) 주소");
  const phone = v.phone.trim();
  // 숫자가 9자리는 돼야 전화번호 (지역번호 일반전화 9자리 ~ 휴대폰 11자리 ~ 안심번호 12자리)
  if (phone.replace(/\D/g, "").length < 9) missing.push(phone ? "3) 연락처 (번호 자릿수가 모자람)" : "3) 연락처");
  return missing;
}

// 일정 본문에 실제로 들어가는 건 '최종 확정 메시지'다. 칸에는 적었는데 메시지의 해당 줄이 비어 있으면
// (파싱 때 못 읽어서 나중에 칸에 직접 적은 경우 — 메시지는 자동으로 안 바뀜) 그 줄만 채운다.
// 이미 적혀 있는 줄은 건드리지 않는다. absent = 줄 자체가 메시지에 없는 항목.
export function fillCustomerLines(msg: string, v: CustomerInfo): { text: string; absent: string[] } {
  const items: [RegExp, string, string][] = [
    [/^([ \t]*1\)[ \t]*성함[ \t]*[:：])[ \t]*(.*)$/m, v.name.trim(), "1) 성함"],
    [/^([ \t]*2\)[ \t]*주소[ \t]*[:：])[ \t]*(.*)$/m, v.addr.trim(), "2) 주소"],
    [/^([ \t]*3\)[ \t]*연락처[ \t]*[:：])[ \t]*(.*)$/m, v.phone.trim(), "3) 연락처"],
  ];
  let text = msg;
  const absent: string[] = [];
  for (const [re, value, label] of items) {
    const m = text.match(re);
    if (!m) { absent.push(label); continue; }
    if (!m[2].trim()) text = text.replace(re, (_all, head: string) => `${head} ${value}`);
  }
  // 첫 인사 '안녕하세요 님' (이름을 못 읽은 채 만들어진 메시지) → 이름 넣기
  if (v.name.trim()) text = text.replace(/^안녕하세요[ \t]*님(?![가-힣])/m, `안녕하세요 ${v.name.trim()}님`);
  return { text, absent };
}
