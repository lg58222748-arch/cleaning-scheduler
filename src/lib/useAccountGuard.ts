"use client";

import { useEffect, useRef } from "react";
import { checkAccountApi } from "@/lib/api";

// 탈퇴 처리·삭제된 계정으로 로그인돼 있는 폰을 로그인 화면으로 내보내기 위한 확인.
//
// 앱은 로그인 정보를 폰에 저장해 두고 다시 묻지 않아서, 예전엔 탈퇴시킨 사람 폰에서도 앱이 계속 열렸다.
// 이 훅이 '내 계정을 아직 쓸 수 있나'를 서버에 물어보고, 서버가 그 계정에 대해
// "탈퇴 처리됨" 또는 "계정 없음"이라고 **분명히** 답했을 때만 onRevoked 를 부른다.
//
// 절대 원칙 — 잘못 로그아웃시키지 않는다 (현장에서 일정이 안 보이면 안 됨):
//  - 통신 실패·서버 오류·옛 서버·예상 밖 응답은 전부 '모름' → 아무 일도 하지 않고 다음 기회에 다시 확인.
//  - "계정 없음"은 '없다'는 것에서 미루어 아는 답이라, 2초 뒤 한 번 더 같은 답이 와야 인정.
//    ("탈퇴 처리됨"은 계정에 그렇게 적혀 있는 것이라 한 번으로 충분)
//
// 확인 시점: 앱 시작·로그인 직후 / 앱으로 돌아올 때 / 켜 둔 채로 5분마다 / 계정 표가 바뀌었다는 실시간 신호가 올 때.

export type RevokedReason = "withdrawn" | "deleted";

const RESUME_GAP_MS = 20_000; // 앱으로 돌아올 때 — 마지막으로 답을 받은 지 20초 지났으면 다시 확인
const PERIODIC_GAP_MS = 5 * 60_000; // 켜 둔 채로 있을 때 — 5분마다
const TICK_MS = 60_000; // 위 5분을 재는 주기. 확인에 실패(통신 끊김 등)한 동안에는 1분마다 다시 시도하게 됨
const BURST_GAP_MS = 5_000; // 복귀할 때 화면·포커스·온라인 신호가 한꺼번에 와도 한 번만
const CONFIRM_DELAY_MS = 2_000; // "계정 없음" 재확인까지 기다리는 시간

// 지금 로그인된 계정의 '바로 확인' 함수 — 한 화면에 로그인은 하나뿐이라 모듈에 하나만 둔다.
let activeTrigger: (() => void) | null = null;

/** 계정 표가 바뀌었다는 실시간 신호를 받았을 때 호출 — 내 계정이 방금 탈퇴 처리됐으면 바로 알 수 있게. */
export function requestAccountCheck(): void {
  activeTrigger?.();
}

export function useAccountGuard(
  userId: string | undefined,
  onRevoked: (userId: string, reason: RevokedReason) => void,
): void {
  const onRevokedRef = useRef(onRevoked);
  useEffect(() => {
    onRevokedRef.current = onRevoked;
  }, [onRevoked]);

  useEffect(() => {
    if (!userId) return;
    const id = userId;
    let stopped = false; // 로그아웃·계정 전환(정리) 또는 이미 내보낸 뒤
    let running = false;
    let rerun = false; // 확인하는 도중에 또 신호가 왔으면 끝나고 한 번 더
    let lastTryAt = 0;
    let lastAnswerAt = 0; // 서버가 분명히 답한 마지막 시각 ('모름'은 포함 안 함 → 곧 다시 시도)

    async function checkOnce(): Promise<void> {
      lastTryAt = Date.now();
      const first = await checkAccountApi(id);
      if (stopped || first === null) return;
      lastAnswerAt = Date.now();
      if (first === "active") return;
      if (first === "deleted") {
        await new Promise((resolve) => setTimeout(resolve, CONFIRM_DELAY_MS));
        if (stopped) return;
        const second = await checkAccountApi(id);
        if (stopped || second !== "deleted") return;
      }
      stopped = true; // 한 번만 알림
      onRevokedRef.current(id, first);
    }

    async function run(): Promise<void> {
      if (stopped) return;
      if (running) {
        rerun = true;
        return;
      }
      running = true;
      try {
        do {
          rerun = false;
          await checkOnce();
        } while (rerun && !stopped);
      } finally {
        running = false;
      }
    }

    const onResume = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastTryAt < BURST_GAP_MS || now - lastAnswerAt < RESUME_GAP_MS) return;
      void run();
    };
    const tick = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastAnswerAt < PERIODIC_GAP_MS) return;
      void run();
    }, TICK_MS);
    const trigger = () => {
      void run();
    };
    activeTrigger = trigger;
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);
    window.addEventListener("online", onResume);
    void run(); // 앱 시작·로그인 직후

    return () => {
      stopped = true;
      clearInterval(tick);
      if (activeTrigger === trigger) activeTrigger = null;
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("online", onResume);
    };
  }, [userId]);
}
