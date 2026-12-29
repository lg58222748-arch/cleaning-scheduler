"use client";

// /tax — 로그인 없이 여는 세무 신청 화면. 앱 세무 탭의 폼(TaxTab)을 user 없이 그대로 씀.
import TaxTab from "@/components/TaxTab";
import type { TaxRequestType } from "@/lib/taxRequestRules";

export default function TaxPublic({ initialType }: { initialType?: TaxRequestType }) {
  return (
    <div style={{ height: "100dvh" }}>
      <TaxTab user={null} active initialType={initialType} />
    </div>
  );
}
