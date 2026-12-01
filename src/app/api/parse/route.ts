import Anthropic from "@anthropic-ai/sdk";
import { NextRequest } from "next/server";

// AI 응답을 기다리는 최대 시간(초) — 플랜 기본값이 짧으면 중간에 끊길 수 있어서 넉넉히
export const maxDuration = 60;

// [중요] Claude 모델은 종료일이 있음.
// 예전 모델(claude-sonnet-4-5-20250929)이 2026-11-30 에 종료돼서, 그날부터 AI 파싱이 전부 실패하고
// 영업탭은 예비(정규식) 파싱으로만 돌았음 — 콜론 없이 쓴 답장("이름 홍길동 / 주소 … / 번호 …")을 못 읽은 원인.
// 다음에 또 종료되면 여기 이름만 새 모델로 바꾸면 됨. 실패하면 영업탭에 "AI 자동 인식이 안 돼서…" 안내가 뜸.
const MODEL = "claude-sonnet-5-5";

function buildPrompt(text: string): string {
  return `다음 텍스트에서 고객 정보를 추출해주세요. 예약 양식과 함께 고객이 답변한 내용이 섞여있을 수 있습니다.

중요 구분:
- "5)고객님 특이사항" 또는 "5)신경쓰고 싶은 곳 및 특이사항" 항목의 내용은 "note" 로 추출 (고객이 요청한 것)
- "11)상담사 특이사항" 또는 "상담사 특이사항" 항목의 내용은 "salesNote" 로 추출 (상담사가 남긴 메모)
- 두 항목을 절대 섞지 말고, 해당 항목이 비어있으면 빈 문자열로 두세요
- 양식 뒤 자유 서술은 note 쪽으로

중요! 양식 뒤에 번호로 답변한 경우 (많이 나오는 케이스):
- 양식에 "1)성함 :", "2)주소 :" 등이 비어있고, 양식 뒤쪽에 "1. 홍길동", "2. 서울시...", "3. 01012345678", "4. 5월1일", "5. 꼼꼼히 청소 부탁" 식으로 답변이 오는 경우가 매우 많습니다.
- 이런 경우 반드시 그 번호별 답변을 각 항목으로 추출하세요:
  · 1. XXX → name
  · 2. XXX → addr
  · 3. XXX → phone
  · 4. XXX → date
  · 5. XXX → note
- 양식의 빈 값("1)성함 :")만 보고 빈 문자열을 반환하지 마세요. 양식 뒤의 번호 답변을 반드시 함께 보세요.
- 번호 없이 "이름 홍길동", "주소 서울시...", "번호 010...", "1월3일 7~9시 부탁드립니다" 처럼 라벨만 붙이거나 그냥 적어서 답한 경우도 많습니다. 이것도 각각 name / addr / phone / date 입니다.

중요! 날짜(date) 처리:
- 날짜는 원문에 적힌 그대로 추출하세요 (예: "5월 5일" → "5월 5일", "5/5" → "5/5").
- 원문에 연도가 없으면 절대 연도를 임의로 추가하거나 추측하지 마세요. "5월 5일" 을 "2027-05-05" 처럼 바꾸지 마세요.
- 원문에 연도가 적혀 있을 때만 그 연도를 포함하세요.

중요! 여러 줄 처리:
- "5)고객님 특이사항 :" 라벨 바로 다음 줄부터 내용이 적혀있는 경우도 있습니다 (콜론 뒤 줄바꿈). 다음 줄들의 내용을 반드시 "note" 에 포함시켜 주세요.
- note/salesNote 는 다음 섹션 라벨(──── 구분선, ► 서비스, 6)서비스, *예약금은 등)을 만나기 전까지 모든 줄을 합쳐서 주세요.
- 콜론(:) 자체만 뽑지 말고 ──── 구분선도 내용이 아닙니다. 내용이 진짜 없으면 빈 문자열("")로 주세요.

반드시 아래 JSON 형식으로만 응답하세요 (다른 텍스트 없이):
{"name":"성함","phone":"전화번호","addr":"주소","date":"희망날짜","note":"고객 특이사항","salesNote":"상담사 특이사항"}

빈 값은 빈 문자열로 두세요.

텍스트:
${text}`;
}

export async function POST(req: NextRequest) {
  const { text } = await req.json();
  if (!text) return Response.json({ error: "text required" }, { status: 400 });

  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: "no_api_key", message: "ANTHROPIC_API_KEY not set" }, { status: 200 });
  }

  // 공식 SDK — 일시적인 과부하(429/5xx)는 1번 자동 재시도, 한 번에 25초 넘으면 끊고 화면의 예비 파싱으로 넘어감
  const client = new Anthropic({ timeout: 25_000, maxRetries: 1 });

  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4096,
      // 안전 필터가 잘못 판단해서 거절하면 서버가 대체 모델로 자동 재시도
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      // 단순 추출이라 생각을 짧게 → 빠르게 응답
      output_config: { effort: "low" },
      messages: [{ role: "user", content: buildPrompt(text) }],
    });

    if (response.stop_reason === "refusal") {
      console.error("[parse] 모델이 거절함");
      return Response.json({ error: "refused" }, { status: 200 });
    }

    // 응답 앞쪽에 '생각' 블록이 붙어 오므로 글자(text) 블록만 모아서 JSON 을 찾음
    const content = response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        return Response.json({ success: true, ...parsed });
      } catch {}
    }
    console.error(`[parse] 응답에 JSON 없음 (stop_reason=${response.stop_reason})`);
    return Response.json({ error: "parse_failed" }, { status: 200 });
  } catch (error) {
    // 고객 정보(text)는 절대 로그에 남기지 않음 — 상태코드·오류 문구만
    if (error instanceof Anthropic.APIError) {
      console.error(`[parse] Anthropic API 오류 ${error.status}: ${error.message}`);
      return Response.json(
        { error: "api_error", status: error.status ?? null, message: String(error.message || "").slice(0, 300) },
        { status: 200 },
      );
    }
    console.error("[parse] 요청 실패:", error instanceof Error ? error.message : String(error));
    return Response.json({ error: "fetch_failed" }, { status: 200 });
  }
}
