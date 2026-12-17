"use client";

import { useState } from "react";

// 신상정보 창의 '고칠 수 있는 한 줄' (비밀번호·연락처·주민등록번호).
// 값을 바꾸면 [저장] 버튼이 나타나고, 버튼(또는 엔터)을 눌러야 저장된다 —
// 칸을 벗어나기만 해도 저장되면 비밀번호가 실수로 바뀔 수 있어서.
// 쓰는 쪽은 key 에 현재 값을 넣어, 저장이 끝나 값이 바뀌면 새 값으로 다시 그려지게 한다.
export default function EditableInfoRow({ label, value, placeholder, inputMode, selectOnFocus, onSave }: {
  label: string;
  value: string;
  placeholder?: string;
  inputMode?: "text" | "tel" | "numeric";
  // 칸을 누르면 기존 값 전체가 선택됨 — 바로 새 값을 치면 통째로 바뀜 (비밀번호처럼 '새로 넣는' 칸용)
  selectOnFocus?: boolean;
  // 저장 시도. 실패·취소 안내는 쓰는 쪽에서 — 성공하면 쓰는 쪽이 value 를 새 값으로 바꾼다.
  onSave: (next: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const changed = draft.trim() !== value;

  async function save() {
    if (!changed || saving) return;
    setSaving(true);
    try {
      await onSave(draft.trim());
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-gray-500 w-20 shrink-0">{label}</span>
      <div className="flex-1 min-w-0 flex gap-1.5">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") save(); }}
          onFocus={selectOnFocus ? (e) => e.target.select() : undefined}
          inputMode={inputMode}
          placeholder={placeholder}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          className="flex-1 min-w-0 text-sm text-gray-800 border border-gray-200 rounded-lg px-2 py-1 outline-none focus:ring-1 focus:ring-blue-400"
        />
        {changed && (
          <button
            onClick={save}
            disabled={saving}
            className="shrink-0 px-2.5 py-1 bg-blue-500 text-white rounded-lg text-xs font-bold active:bg-blue-600 disabled:opacity-50"
          >
            {saving ? "저장 중" : "저장"}
          </button>
        )}
      </div>
    </div>
  );
}
