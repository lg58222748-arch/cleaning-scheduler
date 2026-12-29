"use client";
// 화면 키보드가 올라와 있는 동안 <html> 에 'kb-open' 을 붙임 (globals.css 가 하단 탭 줄을 숨김).
//   2026-12-29 대표님: "키패드 누르면 달력 세무 이 부분 같이 딸려오는데 버그 수정해줘"
//   — 키보드가 올라오면 화면 높이가 줄어서, 맨 아래 고정된 탭 줄이 키보드 바로 위로 올라와 적는 칸을 가렸음.
// 키보드가 열렸는지는 '적는 칸에 커서가 있고 + 화면 높이가 평소보다 많이 줄었는지'로 앎.
// 화면을 다시 그리지 않으려고 React 상태 대신 class 만 바꿈.
import { useEffect } from "react";

const SHRINK_PX = 120; // 주소창이 접히는 정도(50~60px)는 키보드로 안 봄

function isTypingField(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return !["radio", "checkbox", "file", "button", "submit", "reset", "range", "color", "image"].includes(el.type);
  return (el as HTMLElement).isContentEditable === true;
}

export default function KeyboardWatcher() {
  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    const height = () => vv?.height ?? window.innerHeight;
    let base = height(); // 키보드가 없을 때의 높이 (본 것 중 가장 큰 값)
    let width = window.innerWidth;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const set = (open: boolean) => root.classList.toggle("kb-open", open);
    const check = () => {
      const h = height();
      if (window.innerWidth !== width) { width = window.innerWidth; base = h; } // 화면을 돌리면 기준을 다시 잼
      if (h > base) base = h;
      const shrunk = base - h > SHRINK_PX;
      if (!shrunk) set(false);
      else if (isTypingField(document.activeElement)) set(true);
      // 줄어든 채로 커서만 빠진 순간은 키보드가 내려가는 중 — 그대로 두면 높이가 돌아올 때 풀림
    };
    const onFocusOut = () => {
      // 혹시 높이 신호가 안 오는 기기라도 탭 줄이 숨은 채로 남지 않게
      clearTimeout(timer);
      timer = setTimeout(() => { if (!isTypingField(document.activeElement)) set(false); }, 700);
    };
    vv?.addEventListener("resize", check);
    window.addEventListener("resize", check);
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      clearTimeout(timer);
      vv?.removeEventListener("resize", check);
      window.removeEventListener("resize", check);
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", onFocusOut);
      set(false);
    };
  }, []);
  return null;
}
