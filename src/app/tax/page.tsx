// /tax — 앱(로그인) 없이 여는 세무 신청 화면: 현금영수증 신청 · 세금계산서 발행 · 페이백 신청
//   2026-12-29 대표님: "청소앱 없는 사람을 위해서 그냥 링크도 만들어 줄 수 있어?"
//   /tax = 메뉴 세 개 · /tax?type=cash | invoice | payback = 그 폼이 바로 열림. 폼은 앱 세무 탭과 같은 것(components/TaxTab).
//   넣기만 되는 화면 — 서버 /api/tax-requests/public. 검색에는 안 잡히게 해 둠.
//   같은 날 대표님: "아니다 됐어, 일단 앱으로 할게" → 닫아 둠(TAX_LINK_OPEN = false). 닫힌 동안엔 안내 글만 보임.
import type { Metadata } from "next";
import TaxPublic from "@/components/TaxPublic";
import { TAX_LINK_CLOSED_TEXT, TAX_LINK_OPEN, type TaxRequestType } from "@/lib/taxRequestRules";

export const metadata: Metadata = {
  title: "새집느낌 세무 신청",
  description: "현금영수증 · 세금계산서 · 페이백 신청",
  robots: { index: false, follow: false },
  openGraph: { title: "새집느낌 세무 신청", description: "현금영수증 · 세금계산서 · 페이백 신청" },
};

const TYPE_OF: Record<string, TaxRequestType> = { cash: "cash_receipt", invoice: "tax_invoice", payback: "payback" };

export default async function TaxPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  if (!TAX_LINK_OPEN) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
        <div className="max-w-sm rounded-2xl border border-gray-200 bg-white p-6 text-center">
          <div className="text-base font-bold text-gray-900">새집느낌 세무 신청</div>
          <p className="mt-2 text-sm leading-relaxed text-gray-600">{TAX_LINK_CLOSED_TEXT}</p>
        </div>
      </div>
    );
  }
  const raw = (await searchParams).type;
  const type = TYPE_OF[String(Array.isArray(raw) ? raw[0] : raw ?? "")];
  return <TaxPublic initialType={type} />;
}
