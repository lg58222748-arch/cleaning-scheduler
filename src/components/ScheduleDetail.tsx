"use client";

import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { Schedule, Member, Comment } from "@/types";
import { fetchComments, createComment, deleteCommentApi, updateSchedule as apiUpdateSchedule, fetchSchedule } from "@/lib/api";
import { showConfirm, showAlert } from "@/lib/dialog";
import { POST_PAYMENT_MESSAGES } from "@/lib/customerMessages";
import { registrantName } from "@/lib/registrant";
import ScheduleChecklist from "./ScheduleChecklist";
import ScheduleSettlement from "./ScheduleSettlement";

interface ScheduleDetailProps {
  schedule: Schedule;
  members: Member[];
  isAdmin?: boolean;
  canAssignMember?: boolean; // 배정 버튼 노출 여부 (영업은 false, 관리자/대표/일정관리자는 true)
  mode?: "calendar" | "assign";
  currentUserName?: string;
  allUsers?: { id?: string; name: string; username?: string; role?: string }[];
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
  memberBranch?: string;
  onEdit: (schedule: Schedule) => void;
  onDelete: (id: string) => void;
  onUnassign?: (id: string, reason: string) => void;
  onAssign?: (scheduleId: string, memberId: string, memberName: string) => void;
  // 이미 배정된 일정의 담당 바꾸기 (달력 탭 상세, 대표·관리자·일정관리자) — 없으면 버튼 안 보임
  onReassign?: (scheduleId: string, memberId: string, memberName: string) => void;
  onClose: () => void;
  onUpdated?: (patch?: Partial<Schedule>) => void;
}

type DetailTab = "info" | "checklist" | "settlement";

// 선택 상자·입력칸을 쓰는 중인지 — 이때 생긴 스와이프/배경 클릭은 창 닫기로 보지 않는다.
function isEditingControl(el: HTMLElement | null): boolean {
  if (!el || typeof el.closest !== "function") return false;
  return !!el.closest("select, input, textarea, [contenteditable='true']");
}

// 첨부파일 목록 캐시 — 같은 일정을 다시 열면 목록이 즉시 뜨고, 백그라운드로 최신화.
// (서명 URL 은 1시간 유효라 세션 내 재사용 안전)
type AttachedFile = { path: string; displayName: string; size: number; url: string };
const attachedFilesCache = new Map<string, AttachedFile[]>();

// 첨부 이미지 뷰어용 줌 이미지 — 앱은 viewport 에서 핀치줌이 막혀있어 자체 구현.
// 핀치(두 손가락) 확대/축소 · 한 손가락 이동(확대 상태) · 더블탭 확대/원복 · 마우스 휠 줌.
function ZoomableImage({ src, alt }: { src: string; alt: string }) {
  const [t, setT] = useState({ scale: 1, x: 0, y: 0 });
  const [imgLoaded, setImgLoaded] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef({ scale: 1, x: 0, y: 0, dist: 0, cx: 0, cy: 0 });
  const lastTap = useRef(0);

  function onPointerDown(e: React.PointerEvent) {
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = Array.from(pointers.current.values());
    if (pts.length === 2) {
      start.current = {
        scale: t.scale, x: t.x, y: t.y,
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        cx: (pts[0].x + pts[1].x) / 2, cy: (pts[0].y + pts[1].y) / 2,
      };
    } else if (pts.length === 1) {
      start.current = { scale: t.scale, x: t.x, y: t.y, dist: 0, cx: pts[0].x, cy: pts[0].y };
      const now = Date.now();
      if (now - lastTap.current < 300) {
        // 더블탭: 2.5배 ↔ 원복
        setT((prev) => (prev.scale > 1 ? { scale: 1, x: 0, y: 0 } : { scale: 2.5, x: 0, y: 0 }));
        lastTap.current = 0;
      } else {
        lastTap.current = now;
      }
    }
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = Array.from(pointers.current.values());
    if (pts.length === 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const cx = (pts[0].x + pts[1].x) / 2;
      const cy = (pts[0].y + pts[1].y) / 2;
      const scale = Math.min(6, Math.max(1, start.current.scale * (dist / (start.current.dist || 1))));
      setT({ scale, x: start.current.x + (cx - start.current.cx), y: start.current.y + (cy - start.current.cy) });
    } else if (pts.length === 1 && t.scale > 1) {
      // 확대 상태에서 드래그 이동
      setT((prev) => ({ ...prev, x: start.current.x + (pts[0].x - start.current.cx), y: start.current.y + (pts[0].y - start.current.cy) }));
    }
  }
  function onPointerUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    // 축소해서 1배 이하가 되면 원위치로 스냅
    setT((prev) => (prev.scale <= 1.02 ? { scale: 1, x: 0, y: 0 } : prev));
  }
  function onWheel(e: React.WheelEvent) {
    const next = Math.min(6, Math.max(1, t.scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
    setT((prev) => (next === 1 ? { scale: 1, x: 0, y: 0 } : { ...prev, scale: next }));
  }

  return (
    <div
      className="relative w-full h-full flex items-center justify-center overflow-hidden"
      style={{ touchAction: "none" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
      onClick={(e) => e.stopPropagation()}
    >
      {!imgLoaded && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 pointer-events-none">
          <div className="w-8 h-8 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          <span className="text-white/60 text-xs">이미지 불러오는 중...</span>
        </div>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        draggable={false}
        onLoad={() => setImgLoaded(true)}
        className="max-w-full max-h-full object-contain rounded-lg select-none"
        style={{
          transform: `translate(${t.x}px, ${t.y}px) scale(${t.scale})`,
          transition: pointers.current.size > 0 ? "none" : "transform 0.15s ease-out",
          opacity: imgLoaded ? 1 : 0,
        }}
      />
    </div>
  );
}

export default function ScheduleDetail({
  schedule,
  members,
  isAdmin,
  canAssignMember = true,
  mode = "calendar",
  currentUserName = "",
  allUsers = [],
  onRegisterBackHandler,
  memberBranch = "",
  onEdit,
  onDelete,
  onUnassign,
  onAssign,
  onReassign,
  onClose,
  onUpdated,
}: ScheduleDetailProps) {
  const [activeTab, setActiveTab] = useState<DetailTab>("info");
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState("");
  const [authorName, setAuthorName] = useState(currentUserName || "팀장");
  const [loading, setLoading] = useState(false);
  const [preloadChecklist, setPreloadChecklist] = useState(false);
  const [preloadSettlement, setPreloadSettlement] = useState(false);
  // 댓글 펼치기 — 펼치면 아래 칸이 상세창 높이의 80% 까지 커지고 전체 댓글을 큰 글씨로 보여줌
  const [showAllComments, setShowAllComments] = useState(false);
  // 담당 변경 (달력 탭 상세) — 펼치면 새 담당 고르는 칸이 나옴
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignTo, setReassignTo] = useState("");

  // 인라인 편집 상태
  const [editingNote, setEditingNote] = useState(false);
  const [noteText, setNoteText] = useState(schedule.note || "");
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleText, setTitleText] = useState(schedule.title);
  const [saving, setSaving] = useState(false);
  const [noteChanged, setNoteChanged] = useState(false);
  // 예약 본문 로딩 상태 — 목록은 본문 없이 오므로(note=undefined) 열 때 이 일정만 받아온다.
  // 받기 전엔 본문을 읽기 전용으로 두고 모든 저장 경로에서도 막아, 빈 값이 저장되는 일이 없게 한다.
  const [noteLoaded, setNoteLoaded] = useState(schedule.note !== undefined);
  const [noteLoadFailed, setNoteLoadFailed] = useState(false);
  const noteChangedRef = useRef(false);
  noteChangedRef.current = noteChanged;
  // 본문을 받은 뒤 사람이 직접 전부 지웠는지 — 저장할 때 한 번 묻고, 서버엔 noteCleared 표시를 같이 보냄.
  //   서버는 본문이 있던 일정에 빈 값이 오면 무시함(본문 못 받은 화면의 실수 방지) → 직접 지운 것까지 안 지워졌음
  //   (대표님 2026-12-30 "내용 삭제하고 저장 누르는데 내용 삭제가 안된다"). 표시는 이 조건일 때만 보낼 것.
  const noteWiped = noteChanged && noteLoaded && !noteText.trim() && !!(schedule.note || "").trim();
  const NOTE_WIPE_ASK = "내용을 모두 지우고 저장할까요?\n\n지운 내용은 되돌릴 수 없습니다.";
  const aliveRef = useRef(true);
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);

  async function loadFullNote() {
    if (schedule.id.startsWith("temp-")) { setNoteLoaded(true); return; }
    setNoteLoadFailed(false);
    const fresh = await fetchSchedule(schedule.id);
    if (!aliveRef.current) return;
    if (!fresh) {
      // 캐시 등으로 이미 본문을 가지고 열렸으면 그대로 편집 허용, 아니면 읽기 전용 유지
      if (schedule.note === undefined) setNoteLoadFailed(true);
      return;
    }
    const freshNote = fresh.note ?? "";
    schedule.note = freshNote; // 공유 객체 갱신 — 입금완료(원래제목)·정산·수정 폼이 최신 본문을 쓰도록
    // 사용자가 이미 고치기 시작했으면 덮어쓰지 않음
    if (!noteChangedRef.current) setNoteText(freshNote);
    setNoteLoaded(true);
  }
  const [schedColor, setSchedColor] = useState(schedule.color || "#FDDCCC");
  const [localDate, setLocalDate] = useState(schedule.date);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnReason, setReturnReason] = useState("");
  const [assignMemberId, setAssignMemberId] = useState("");
  // 입금확인 버튼 누르면 뜨는 안내 메시지 복사 팝업
  const [showPostPaymentModal, setShowPostPaymentModal] = useState(false);
  const [copiedPostMsgs, setCopiedPostMsgs] = useState<Set<number>>(new Set());

  // 첨부파일 (견적서 등) — schedule-files 버킷. 캐시 있으면 즉시 표시 후 백그라운드 갱신.
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>(() => attachedFilesCache.get(schedule.id) || []);
  const [uploadingFile, setUploadingFile] = useState(false);
  // 이미지 첨부는 새창(원본 크기) 대신 앱 안 뷰어로 화면에 맞춰 표시
  const [viewerFile, setViewerFile] = useState<AttachedFile | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isTempSchedule = schedule.id.startsWith("temp-");

  const isImageFile = (f: AttachedFile) => /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(f.displayName) || /\.(jpe?g|png|webp|heic|heif|gif)(\?|$)/i.test(f.path);

  function openAttachedFile(f: AttachedFile) {
    if (!f.url) return;
    if (isImageFile(f)) setViewerFile(f); // 이미지: 화면 맞춤 뷰어
    else window.open(f.url, "_blank");    // PDF 등: 새 창
  }

  async function loadAttachedFiles() {
    if (isTempSchedule) return;
    try {
      const res = await fetch(`/api/schedule-files?scheduleId=${schedule.id}`);
      const data = await res.json();
      if (Array.isArray(data.files)) {
        attachedFilesCache.set(schedule.id, data.files); // 다음에 열 때 즉시 표시용
        setAttachedFiles(data.files);
      }
    } catch { /* 목록 실패는 조용히 — 다음 열람 때 재시도 */ }
  }

  // 이미지 자동 압축 — 폰 원본(4~8MB)을 그대로 올리면 열람이 너무 느림.
  // 최대 1800px / JPEG 82% 로 축소 (견적서 글씨 읽기에 충분). 실패하면 원본 그대로.
  async function compressImage(file: File): Promise<{ blob: Blob; name: string; type: string }> {
    const asIs = { blob: file as Blob, name: file.name, type: file.type };
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || file.size < 600 * 1024) return asIs;
    try {
      const bmp = await createImageBitmap(file);
      const MAX = 1800;
      const ratio = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
      const w = Math.round(bmp.width * ratio);
      const h = Math.round(bmp.height * ratio);
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return asIs;
      ctx.drawImage(bmp, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
      if (blob && blob.size < file.size) {
        return { blob, name: file.name.replace(/\.\w+$/, "") + ".jpg", type: "image/jpeg" };
      }
      return asIs;
    } catch { return asIs; } // HEIC 미지원 브라우저 등 — 원본 업로드
  }

  async function handleFileUpload(rawFile: File) {
    if (uploadingFile) return;
    setUploadingFile(true);
    try {
      const { blob, name, type } = await compressImage(rawFile);
      const file = { size: blob.size, name, type } ;
      if (file.size > 10 * 1024 * 1024) {
        showAlert("파일은 10MB 이하만 가능합니다.");
        return;
      }
      // 1) 서명 업로드 URL 발급 (JSON — 작은 요청이라 크기 제한 무관)
      const signRes = await fetch("/api/schedule-files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sign-upload", scheduleId: schedule.id, fileName: file.name, fileType: file.type, size: file.size }),
      });
      const sign = await signRes.json().catch(() => ({}));
      if (!sign.signedUrl) {
        showAlert(sign.message || `업로드 준비에 실패했습니다 (${signRes.status}). 다시 시도해주세요.`);
        return;
      }
      // 2) Storage 로 직접 업로드 — Vercel 을 안 거쳐서 대용량(10MB)도 OK
      const putRes = await fetch(sign.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: blob,
      });
      if (!putRes.ok) {
        showAlert(`업로드에 실패했습니다 (HTTP ${putRes.status}). 다시 시도해주세요.`);
        return;
      }
      // 3) 목록 재조회 (서명 열람 URL 포함해서 받아옴)
      await loadAttachedFiles();
    } catch (e) {
      console.error("[첨부파일 업로드]", e);
      showAlert("업로드에 실패했습니다. 네트워크를 확인해주세요.");
    } finally {
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleFileDelete(f: AttachedFile) {
    const ok = await showConfirm(`"${f.displayName}"\n\n첨부파일을 삭제하시겠습니까?`);
    if (!ok) return;
    setAttachedFiles((prev) => {
      const next = prev.filter((x) => x.path !== f.path);
      attachedFilesCache.set(schedule.id, next);
      return next;
    });
    fetch("/api/schedule-files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", path: f.path }),
    }).catch(() => { /* 실패해도 다음 목록 로드 때 되살아남 */ });
  }

  // 탭 히스토리 (뒤로가기 지원)
  const tabHistoryRef = useRef<DetailTab[]>([]);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const noteTextareaRef = useRef<HTMLTextAreaElement>(null);

  // textarea 자동 높이 조정 — 스크롤 컨테이너 위치 보존.
  // height='auto' 로 잠깐 줄이면 부모 overflow 컨테이너의 max scrollTop 이 작아져
  // scrollTop 이 0(맨 위)으로 클램프됨 → 다시 늘려도 0 그대로라 '맨 위로 튕김'.
  // 조정 전 scrollTop 기억 → 조정 후 복원해서 그 자리 유지.
  const adjustNoteHeight = useCallback(() => {
    const el = noteTextareaRef.current;
    if (!el) return;
    // 스크롤 부모 찾기 (overflow auto/scroll 이고 실제 스크롤 있는 첫 조상)
    let sp: HTMLElement | null = el.parentElement;
    while (sp) {
      const oy = getComputedStyle(sp).overflowY;
      if ((oy === "auto" || oy === "scroll") && sp.scrollHeight > sp.clientHeight) break;
      sp = sp.parentElement;
    }
    const prev = sp ? sp.scrollTop : 0;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
    if (sp) sp.scrollTop = prev; // 위치 복원 → 튕김 방지
  }, []);

  // [1] 타이핑 시 높이 조정 (동기 1회 + 스크롤 보존)
  useEffect(() => {
    adjustNoteHeight();
  }, [noteText, adjustNoteHeight]);

  // [2] 정보 탭 복귀(remount) 시 RAF 로 1회 재측정 — 검수/정산 갔다 오면 레이아웃 전이라
  //     scrollHeight 작게 나와 짤리던 것 보정.
  useEffect(() => {
    if (activeTab !== "info") return;
    const raf = requestAnimationFrame(() => adjustNoteHeight());
    return () => cancelAnimationFrame(raf);
  }, [activeTab, adjustNoteHeight]);

  // 날짜 input native touch 이벤트 stopPropagation.
  // Hammer.js(모달 root native 리스너)가 swipe 감지에 touch 이벤트를 씀.
  // React synthetic stopPropagation 은 native 리스너보다 늦게 받아 못 막으므로
  // 직접 DOM 리스너로 붙여 bubble 단계에서 차단.
  //
  // [중요] touch 이벤트만 차단한다. click/mousedown/pointerdown/pointerup 까지
  // stopPropagation 하면 브라우저가 native date picker 기본 동작을 취소해버려서
  // picker 가 열리지 않는 현상 발생 (PC/모바일 간헐적 먹통의 근본 원인).
  // Hammer 는 touch 만 쓰고, click/pointer/mouse 는 picker 기본 동작에 필요.
  //
  // useLayoutEffect: paint 전에 동기적으로 listener 부착 → 첫 user interaction 전에
  // 확실히 attach 보장. concurrent render 에서 effect 가 지연 실행되어 listener
  // 미부착 상태로 클릭이 들어오는 race condition 방지.
  //
  // [schedule.id] deps: 반환 후 배정탭 재진입 같은 플로우에서 schedule 이 바뀌어도
  // listener 재부착. (상위에 key={schedule.id} 도 있지만 이중 안전망.)
  useLayoutEffect(() => {
    const el = dateInputRef.current;
    if (!el) return;
    const stop = (e: Event) => { e.stopPropagation(); };
    el.addEventListener("touchstart", stop, { passive: true });
    el.addEventListener("touchend", stop, { passive: true });
    el.addEventListener("touchmove", stop, { passive: true });
    return () => {
      el.removeEventListener("touchstart", stop);
      el.removeEventListener("touchend", stop);
      el.removeEventListener("touchmove", stop);
    };
  }, [schedule.id]);

  useEffect(() => {
    const handler = (): boolean => {
      if (tabHistoryRef.current.length > 0) {
        const prevTab = tabHistoryRef.current.pop()!;
        setActiveTab(prevTab);
        return true;
      }
      return false;
    };
    onRegisterBackHandler?.(handler);
    return () => onRegisterBackHandler?.(null);
  }, [onRegisterBackHandler]);

  // 시간대 (제목 앞에 [오전] 등)
  const TIME_SLOTS = ["오전", "오후", "시무", "사이"] as const;
  const extractTimeSlot = () => {
    const m = schedule.title.match(/^\[(.+?)\]/);
    return m ? m[1] : "";
  };
  const [timeSlot, setTimeSlot] = useState(extractTimeSlot());

  // 배정된 시각(배정탭 → 달력으로 옮겨진 시각) 라벨. 미배정/기록없음이면 빈 문자열.
  const assignedAtLabel = (() => {
    if (!schedule.assignedAt || schedule.memberName === "미배정") return "";
    const d = new Date(schedule.assignedAt);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "long", day: "numeric",
      hour: "numeric", minute: "2-digit",
    });
  })();

  // 등록 시각 — 일정이 처음 저장된 때 (영업 실장이 캘린더 저장 → 배정탭으로 넘긴 시각). 기록 없는 예전 건은 빈 문자열.
  // 요일까지 넣으면 폰/브라우저마다 "PM 3:12" 처럼 섞여 나와서 한국 시간으로 직접 조립 (한국은 서머타임 없음)
  const createdAtLabel = (() => {
    if (!schedule.createdAt) return "";
    const t = new Date(schedule.createdAt).getTime();
    if (isNaN(t)) return "";
    const k = new Date(t + 9 * 3600e3);
    const h = k.getUTCHours();
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 (${"일월화수목금토"[k.getUTCDay()]}) ${h < 12 ? "오전" : "오후"} ${h12}:${String(k.getUTCMinutes()).padStart(2, "0")}`;
  })();

  // 등록한 실장 이름 — 본문 '원래제목' 먼저, 없으면 제목에서 (src/lib/registrant.ts).
  // 영업탭을 거치지 않은 일정(직접 추가·휴무 등)은 이름 없음 → 시각만 표시.
  const registrant = registrantName(schedule.title, noteText);
  // 담당 변경 버튼 — 달력 탭에서 배정된 일정을 열었을 때, 대표·관리자·일정관리자만 (방금 만들어 저장 중인 일정 제외)
  const canChangeMember = mode === "calendar" && canAssignMember && !!onReassign
    && schedule.status !== "unassigned" && !schedule.id.startsWith("temp-");
  const reassignCandidates = (allUsers || []).filter((u) => u.role === "field" && !!u.id && u.name !== schedule.memberName);
  function confirmReassign() {
    const u = reassignCandidates.find((x) => x.id === reassignTo);
    if (!u?.id || !onReassign) return;
    if (titleText.includes("/미입금")) {
      showAlert("미입금 일정은 담당을 바꿀 수 없습니다.\n먼저 입금확인 해주세요.");
      return;
    }
    onReassign(schedule.id, u.id, u.name);
    setReassignOpen(false);
    setReassignTo("");
  }

  const SCHEDULE_COLORS = [
    { name: "살몬", value: "#FDDCCC" },
    { name: "하늘", value: "#DBEAFE" },
    { name: "연두", value: "#D1FAE5" },
    { name: "보라", value: "#E9D5FF" },
    { name: "노랑", value: "#FEF3C7" },
  ];

  const memberColor = members.find((m) => m.id === schedule.memberId)?.color || "#6B7280";

  useEffect(() => {
    loadComments();
    loadAttachedFiles();
    loadFullNote();
    const t = setTimeout(() => {
      setPreloadChecklist(true);
      setPreloadSettlement(true);
    }, 100);
    return () => { clearTimeout(t); };
  }, [schedule.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadComments() {
    const data = await fetchComments(schedule.id);
    setComments(data);
  }

  // 댓글 입력칸 — 여러 줄 입력·붙여넣기 시 줄바꿈 유지, 내용만큼 늘어남(최대 4줄 정도 후 스크롤)
  const commentInputRef = useRef<HTMLTextAreaElement>(null);
  const commentListRef = useRef<HTMLDivElement>(null); // 펼친 댓글 목록(스크롤)
  function fitCommentInput(el: HTMLTextAreaElement | null) {
    if (!el) return;
    el.style.height = "auto";
    // scrollHeight 는 테두리를 빼고 재므로 테두리 두께를 더해야 한 줄일 때 스크롤바가 안 생김
    el.style.height = `${Math.min(el.scrollHeight + el.offsetHeight - el.clientHeight, 110)}px`;
  }

  function handleAddComment() {
    if (!newComment.trim()) return;
    // 낙관적: 즉시 표시
    const tempComment: Comment = {
      id: "temp-" + Date.now(),
      scheduleId: schedule.id,
      authorName,
      content: newComment.trim(),
      createdAt: new Date().toISOString(),
    };
    setComments((prev) => [...prev, tempComment]);
    const text = newComment.trim();
    setNewComment("");
    requestAnimationFrame(() => {
      fitCommentInput(commentInputRef.current);
      commentListRef.current?.scrollTo({ top: 0 }); // 펼친 목록은 최신 댓글이 맨 위 — 방금 쓴 댓글이 바로 보이게
    });
    // API 백그라운드
    createComment(schedule.id, authorName, text);
  }

  // PC: Enter 등록 · Shift+Enter 줄바꿈 / 폰: Enter 는 줄바꿈(등록 버튼으로 등록). 한글 조합 중 Enter 는 무시.
  function handleCommentKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    handleAddComment();
  }

  function handleDeleteComment(id: string) {
    // 즉시 UI 제거
    setComments((prev) => prev.filter((c) => c.id !== id));
    deleteCommentApi(id);
  }

  // 펼친 목록의 삭제 — 버튼이 커서 잘못 누르기 쉬움 → 한 번 더 확인
  function confirmDeleteComment(c: Comment) {
    const preview = c.content.length > 40 ? c.content.slice(0, 40) + "…" : c.content;
    showConfirm(`이 댓글을 삭제할까요?\n\n"${preview}"`).then((ok) => {
      if (ok) handleDeleteComment(c.id);
    });
  }

  // 인라인 저장
  // 로컬 UI 는 즉시, 부모 상태/서버 동기화는 setTimeout(0) 으로 다음 tick 에 처리
  // (리스트 수백 개 재렌더가 현재 상호작용을 블로킹하지 않게)
  async function handleSaveNote() {
    if (!noteLoaded) return; // 본문을 받기 전엔 저장 금지 (데이터 보호)
    schedule.note = noteText;
    setNoteChanged(false);
    setTimeout(() => {
      onUpdated?.({ id: schedule.id, note: noteText });
      apiUpdateSchedule(schedule.id, { note: noteText })
        .catch((err) => { console.error("[note] 저장 실패:", err); });
    }, 0);
  }

  async function handleSaveTitle() {
    schedule.title = titleText;
    setEditingTitle(false);
    setTimeout(() => {
      onUpdated?.({ id: schedule.id, title: titleText });
      apiUpdateSchedule(schedule.id, { title: titleText })
        .catch((err) => { console.error("[title] 저장 실패:", err); });
    }, 0);
  }

  async function handleTimeSlotChange(slot: string) {
    const newSlot = timeSlot === slot ? "" : slot; // 토글
    setTimeSlot(newSlot);
    const bare = schedule.title.replace(/^\[.+?\]\s*/, "");
    const newTitle = newSlot ? `[${newSlot}] ${bare}` : bare;
    schedule.title = newTitle;
    setTitleText(newTitle);
    setTimeout(() => {
      onUpdated?.({ id: schedule.id, title: newTitle });
      apiUpdateSchedule(schedule.id, { title: newTitle })
        .catch((err) => { console.error("[timeSlot] 저장 실패:", err); });
    }, 0);
  }

  async function handleColorChange(color: string) {
    setSchedColor(color);
    schedule.color = color;
    // 부모 state 즉시 갱신 (달력 셀 색상 반영) + realtime 리로드 suppress 트리거
    onUpdated?.({ id: schedule.id, color });
    apiUpdateSchedule(schedule.id, { color })
      .catch((err) => { console.error("[color] 저장 실패:", err); });
  }

  function formatTime(dateStr: string): string {
    const d = new Date(dateStr);
    const h = d.getHours();
    const m = d.getMinutes().toString().padStart(2, "0");
    const ampm = h < 12 ? "오전" : "오후";
    return `${ampm} ${h % 12 || 12}:${m}`;
  }
  // 댓글 시각 — 오늘 쓴 건 시간만, 그 전 건 날짜도 (펼쳐서 여러 날 댓글을 볼 때 구분되게)
  function formatCommentTime(dateStr: string): string {
    const d = new Date(dateStr);
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    return sameDay ? formatTime(dateStr) : `${d.getMonth() + 1}/${d.getDate()} ${formatTime(dateStr)}`;
  }

  // 상태 표시 — 미배정은 반환된 적 있으면 '교환요청'(다른 팀장에게 다시 배정), 처음부터 미배정이면 '배정요청'.
  // (반환돼도 배정 시각은 남겨두므로 '미배정 + 배정 시각 있음' = 반환된 일정 — store.ts unassignSchedule)
  // 예전엔 확정·대기가 아니면 전부 '교환요청'으로 떠서 미배정·완료 일정도 교환요청으로 보였음.
  const isUnassignedNow = schedule.status === "unassigned" || schedule.memberName === "미배정";
  const [statusLabel, statusClass]: [string, string] = isUnassignedNow
    ? (schedule.assignedAt ? ["교환요청", "bg-orange-100 text-orange-700"] : ["배정요청", "bg-blue-100 text-blue-700"])
    : schedule.status === "confirmed" ? ["확정", "bg-green-100 text-green-700"]
    : schedule.status === "pending" ? ["대기", "bg-yellow-100 text-yellow-700"]
    : schedule.status === "swapRequested" ? ["교환요청", "bg-orange-100 text-orange-700"]
    : schedule.status === "completed" ? ["완료", "bg-teal-100 text-teal-700"]
    : schedule.status === "deleted" ? ["삭제됨", "bg-gray-100 text-gray-500"]
    : [String(schedule.status || ""), "bg-gray-100 text-gray-600"];

  const dayNames = ["일", "월", "화", "수", "목", "금", "토"];
  const schedDate = new Date(localDate + "T00:00:00");
  const dayName = dayNames[schedDate.getDay()];
  const month = schedDate.getMonth() + 1;
  const day = schedDate.getDate();
  const dateDisplay = `${month}월 ${day}일 (${dayName})`;

  // 스와이프 뒤로가기 (오른쪽 스와이프 → 닫기)
  const detailRef = useRef<HTMLDivElement>(null);
  // backdrop 닫기: 드래그(텍스트 선택)와 진짜 클릭 구분용 — mousedown 이 backdrop 에서 시작했는지 기록
  const backdropMouseDownRef = useRef(false);
  useEffect(() => {
    if (!detailRef.current) return;
    let mc: InstanceType<typeof import("hammerjs")> | null = null;
    import("hammerjs").then((Hammer) => {
      if (!detailRef.current) return;
      // [중요] TouchInput 강제 — 기본값은 마우스 드래그도 swipe 로 인식해서
      // PC 에서 본문 텍스트 드래그 선택 시 'swiperight = 닫기' 로 오인되어 창이 꺼지던 버그.
      // 터치 제스처만 닫기 트리거가 되도록 제한.
      mc = new Hammer.default(detailRef.current, { inputClass: Hammer.default.TouchInput });
      mc.get("swipe").set({ direction: Hammer.default.DIRECTION_RIGHT });
      mc.on("swiperight", (ev) => {
        // 선택 상자(배정 팀장 등)·입력칸을 손가락으로 끌다가 옆으로 움직임이 섞인 건 닫기로 보지 않음
        if (isEditingControl(ev.target as HTMLElement | null)) return;
        if (tabHistoryRef.current.length > 0) {
          const prev = tabHistoryRef.current.pop()!;
          setActiveTab(prev);
        } else {
          onClose();
        }
      });
    });
    return () => { mc?.destroy(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={detailRef}
      className="fixed inset-0 z-50 md:flex md:items-center md:justify-center md:bg-black/30 animate-[modalIn_0.15s_ease-out]"
      style={{ paddingTop: "var(--safe-top)", paddingBottom: "var(--safe-bottom)" }}
      // 빈 backdrop 영역을 '진짜로 클릭'했을 때만 닫기.
      // mousedown 과 mouseup(=click) 둘 다 backdrop(currentTarget) 에서 일어나야 함.
      // → 본문에서 드래그 시작해 backdrop 에서 뗀 경우(텍스트 선택) 는 닫지 않음.
      onMouseDown={(e) => { backdropMouseDownRef.current = e.target === e.currentTarget; }}
      onClick={(e) => {
        const fromBackdrop = e.target === e.currentTarget && backdropMouseDownRef.current;
        backdropMouseDownRef.current = false;
        if (!fromBackdrop) return;
        // 드롭다운 목록을 끌다가 목록 밖에서 손을 떼면 브라우저가 배경에 클릭을 보내는 경우가 있음.
        // 선택 상자·입력칸을 쓰던 중이면 창을 닫지 않고 포커스만 해제 (한 번 더 누르면 닫힘)
        if (isEditingControl(document.activeElement as HTMLElement | null)) {
          (document.activeElement as HTMLElement).blur();
          return;
        }
        onClose();
      }}
    >
      <div className="h-full w-full md:h-[85vh] md:w-[480px] md:rounded-2xl md:shadow-2xl bg-white flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-1.5 border-b border-gray-100 flex items-center justify-between">
          <button onClick={onClose} className="p-1.5 active:bg-gray-100 rounded-lg">
            <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          {editingTitle ? (
            <div className="flex-1 mx-2">
              <textarea
                value={titleText}
                onChange={(e) => {
                  setTitleText(e.target.value);
                  setNoteChanged(true);
                  // 자동 높이 조정 — 내용에 맞춰 줄 수 늘어남
                  const t = e.target;
                  t.style.height = "auto";
                  t.style.height = t.scrollHeight + "px";
                }}
                ref={(el) => {
                  if (el) {
                    el.style.height = "auto";
                    el.style.height = el.scrollHeight + "px";
                  }
                }}
                onKeyDown={(e) => {
                  // Enter 누르면 줄바꿈 대신 저장 (blur)
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                rows={1}
                className="w-full text-sm font-bold text-gray-800 text-left border-b-2 border-blue-400 outline-none bg-transparent resize-none overflow-hidden leading-snug py-1"
                autoFocus
                onBlur={() => setEditingTitle(false)}
              />
            </div>
          ) : (
            <h3
              className="text-sm font-bold text-gray-800 flex-1 text-center cursor-pointer active:text-blue-600 break-all leading-tight"
              onClick={() => { setTitleText(schedule.title); setEditingTitle(true); }}
            >
              {timeSlot ? `[${timeSlot}] ` : ""}{titleText.replace(/^\[.+?\]\s*/, "")}
            </h3>
          )}
          <button
            onClick={() => {
              showConfirm(`"${schedule.title}"\n\n정말 삭제하시겠습니까?\n(휴지통으로 이동되며 복원 가능합니다)`).then((ok) => {
                if (ok) { onDelete(schedule.id); onClose(); }
              });
            }}
            className="p-1.5 active:bg-red-50 rounded-lg"
          >
            <svg className="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-gray-200">
          {([
            ["info", "정보"],
            ["checklist", "검수"],
            ["settlement", "정산"],
          ] as [DetailTab, string][]).map(([tab, label]) => (
            <button
              key={tab}
              onClick={() => {
                if (tab !== activeTab) {
                  tabHistoryRef.current.push(activeTab);
                }
                setActiveTab(tab);
              }}
              className={`flex-1 py-3 text-sm font-medium text-center transition-colors ${
                activeTab === tab
                  ? "text-blue-500 border-b-2 border-blue-500"
                  : "text-gray-400"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div className="flex-1 overflow-y-auto">
          {/* 고객/관리사 정보 - 검수/정산 탭에서만 */}
          {activeTab !== "info" && (
          <div className="px-4 pt-3 pb-1 space-y-2">
            {(() => {
              const note = schedule.note || "";
              const titleParts = schedule.title.replace(/^\[.+?\]\s*/, "").split("/");
              // note에서 성함/고객명 우선, 없으면 제목에서 파싱
              const customerName =
                note.match(/1\)성함\s*[:：]\s*(.+)/)?.[1]?.trim()
                || note.match(/고객명\s*[:：]\s*(.+)/)?.[1]?.trim()
                || note.match(/성함\s*[:：]\s*(.+)/)?.[1]?.trim()
                || titleParts.find(p => /^U.+$/.test(p))?.replace(/^U/, "")
                || titleParts[0]
                || "";
              const phoneMatch = note.match(/(01[0-9][-.\s]?\d{3,4}[-.\s]?\d{4})/);
              const customerPhone = phoneMatch ? phoneMatch[1] : "";
              const locationPart = titleParts.find(p => /[시구동]/.test(p)) || schedule.location || "";
              if (customerName || customerPhone) {
                return (
                  <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 space-y-1.5">
                    <div className="flex items-center gap-2 text-sm">
                      <svg className="w-4 h-4 text-blue-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                      </svg>
                      <span className="font-bold text-blue-800">고객: {customerName}</span>
                      {customerPhone && <span className="text-blue-600 text-xs ml-auto">{customerPhone}</span>}
                    </div>
                    {locationPart && (
                      <div className="flex items-center gap-2 text-xs text-blue-600">
                        <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                        </svg>
                        <span>{locationPart}</span>
                      </div>
                    )}
                  </div>
                );
              }
              return null;
            })()}
            {schedule.memberName && schedule.memberName !== "미배정" && (
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-1">
                <div className="flex items-center gap-2 text-sm">
                  <div className="w-6 h-6 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0" style={{ backgroundColor: memberColor }}>
                    {schedule.memberName[0]}
                  </div>
                  <span className="font-medium text-gray-800">{memberBranch ? `${memberBranch} 관리점` : ""} {schedule.memberName}</span>
                </div>
                {(() => {
                  const member = members.find(m => m.id === schedule.memberId);
                  const phone = member?.phone;
                  return phone ? (
                    <div className="text-xs text-gray-500 ml-8">{phone}</div>
                  ) : null;
                })()}
              </div>
            )}
          </div>
          )}

          {activeTab === "info" && (
            <>
              <div className="px-4 py-3 space-y-3">
                {/* 시간대 선택 — 작은 묶음 버튼 (예전엔 가로 꽉 찬 큰 버튼 4개라 쓸데없이 컸음). 다시 누르면 해제 */}
                <div className="flex items-center gap-3">
                  <svg className="w-5 h-5 text-gray-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <div className="inline-flex gap-0.5 p-0.5 bg-gray-100 rounded-lg">
                    {TIME_SLOTS.map((slot) => (
                      <button
                        key={slot}
                        onClick={() => handleTimeSlotChange(slot)}
                        className={`px-3.5 py-1 rounded-md text-xs font-bold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${
                          timeSlot === slot ? "bg-blue-500 text-white shadow-sm" : "text-gray-500 active:bg-gray-200"
                        }`}
                      >
                        {slot}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 날짜 + 상태 - 모든 사용자 변경 가능 */}
                {/* [iPhone Safari tap 묵음 버그 최종 수정]
                    기존: button onClick → showPicker() 호출 + input 은 pointer-events-none
                    문제:
                     1. Hammer.js swipe 리스너가 모달 root(detailRef) 에 native addEventListener
                        로 붙어있어, React synthetic stopPropagation 보다 먼저 touch 이벤트를
                        먹음 → iOS "user activation" 컨텍스트 손실 → showPicker() 조용히 실패
                     2. iOS 15 이하는 showPicker 자체가 없어 fallback(input.click) 으로 가는데
                        pointer-events-none input 은 프로그램 click 으로 picker 안 열림
                    해결: 투명 <input type="date"> 를 직접 탭 타겟으로 사용. native picker 가
                    OS 레벨에서 뜨므로 JS API 의존도 0. Hammer 간섭은 useEffect 에서 native
                    listener 로 capture 단계 stopPropagation → 원천 차단. */}
                <div className="flex items-center gap-3 text-xs text-gray-700">
                  <svg className="w-5 h-5 text-gray-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <label
                    // label 여백 (input overlay 벗어난 영역) 을 탭했을 때도 Hammer.js
                    // 가 먹지 못하도록 추가 차단. input 에 붙은 native listener 와 병행.
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    className="relative inline-flex items-center font-medium cursor-pointer text-blue-600 hover:bg-blue-50 active:bg-blue-50 active:text-blue-800 underline underline-offset-2 decoration-dotted text-sm px-2 py-1.5 -my-1 rounded-md touch-manipulation"
                  >
                    {dateDisplay}
                    <input
                      ref={dateInputRef}
                      type="date"
                      value={localDate}
                      onClick={(e) => {
                        // 투명 input 탭만으로 picker 가 안 뜨는 브라우저 (iOS 15 이하 Safari,
                        // opacity:0 input 에 picker UI anchor 실패하는 Chrome 구버전 등) 대비.
                        // 정상 동작하는 브라우저에선 default 와 중복 호출되지만 두 번째는 no-op.
                        const el = e.currentTarget as HTMLInputElement & { showPicker?: () => void };
                        if (typeof el.showPicker === "function") {
                          try { el.showPicker(); } catch { /* 이미 열렸거나 gesture 손실 — 무시 */ }
                        }
                      }}
                      onChange={(e) => {
                        const newDate = e.target.value;
                        if (!newDate || newDate === localDate) return;
                        // 즉시 반영: 로컬/공유 객체/부모 상태 모두 먼저 업데이트, API 는 백그라운드
                        setLocalDate(newDate);
                        schedule.date = newDate;
                        onUpdated?.({ id: schedule.id, date: newDate });
                        apiUpdateSchedule(schedule.id, { date: newDate }).catch((err) => {
                          console.error("[날짜 수정] 서버 동기화 실패:", err);
                        });
                      }}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      aria-label="날짜 변경"
                    />
                  </label>
                  <span className={`text-xs px-2 py-0.5 rounded-full ml-auto ${statusClass}`}>{statusLabel}</span>
                </div>

                {/* 담당자 */}
                <div className="flex items-center gap-3 text-xs text-gray-700">
                  <svg className="w-5 h-5 text-gray-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                  <span className="shrink-0">담당: <span className="font-medium">{schedule.memberName}</span></span>
                  {assignedAtLabel && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 whitespace-nowrap truncate min-w-0">
                      🕐 {assignedAtLabel} 배정
                    </span>
                  )}
                  {canChangeMember && !reassignOpen && (
                    <button
                      type="button"
                      onClick={() => { setReassignTo(""); setReassignOpen(true); }}
                      className="ml-auto shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full border border-blue-300 text-blue-600 active:bg-blue-50"
                    >
                      담당 변경
                    </button>
                  )}
                </div>
                {canChangeMember && reassignOpen && (
                  <div className="flex items-center gap-2 pl-8">
                    <select
                      value={reassignTo}
                      onChange={(e) => setReassignTo(e.target.value)}
                      className="flex-1 min-w-0 px-2 py-1.5 border border-gray-300 rounded-lg text-xs outline-none bg-white focus:ring-2 focus:ring-blue-400"
                    >
                      <option value="">새 담당 선택</option>
                      {reassignCandidates.map((u) => (
                        <option key={u.id} value={u.id}>{u.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={confirmReassign}
                      disabled={!reassignTo}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-blue-500 text-white text-xs font-bold active:bg-blue-600 disabled:bg-gray-300"
                    >
                      변경
                    </button>
                    <button
                      type="button"
                      onClick={() => { setReassignOpen(false); setReassignTo(""); }}
                      className="shrink-0 px-2 py-1.5 text-xs text-gray-500 active:text-gray-700"
                    >
                      취소
                    </button>
                  </div>
                )}

                {/* 등록 — 일정을 등록(캘린더 저장)한 실장 이름 · 시각 */}
                {(registrant || createdAtLabel) && (
                  <div className="flex items-center gap-3 text-xs text-gray-700">
                    <svg className="w-5 h-5 text-gray-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                    </svg>
                    <span>
                      등록:{" "}
                      {registrant && <span className="font-semibold text-gray-900">{registrant}</span>}
                      {registrant && createdAtLabel && <span className="text-gray-400"> · </span>}
                      {createdAtLabel && <span className="font-medium">{createdAtLabel}</span>}
                    </span>
                  </div>
                )}

                {/* 위치 */}
                {schedule.location && (
                  <div className="flex items-center gap-3 text-xs text-gray-700">
                    <svg className="w-5 h-5 text-gray-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                    <span>{schedule.location}</span>
                  </div>
                )}

                {/* 일정 색상 */}
                <div className="flex items-center gap-2">
                  <svg className="w-4 h-4 text-gray-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01" />
                  </svg>
                  <div className="flex gap-1">
                    {SCHEDULE_COLORS.map((c) => (
                      <button
                        key={c.value}
                        onClick={() => handleColorChange(c.value)}
                        className={`w-4 h-4 rounded-full border transition-all ${
                          schedColor === c.value ? "border-gray-700 scale-125" : "border-gray-300"
                        }`}
                        style={{ backgroundColor: c.value }}
                      />
                    ))}
                  </div>
                </div>

                {/* 첨부파일 (견적서 등) — temp 일정(저장 전)에는 비노출 */}
                {!isTempSchedule && (
                  <div className="flex items-start gap-3">
                    <svg className="w-5 h-5 text-gray-400 shrink-0 mt-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                    </svg>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-gray-500 font-medium">첨부파일 {attachedFiles.length > 0 && `(${attachedFiles.length})`}</span>
                        <button
                          onClick={() => fileInputRef.current?.click()}
                          disabled={uploadingFile}
                          className="text-xs px-3 py-1.5 rounded-lg bg-blue-500 text-white font-bold active:bg-blue-600 disabled:opacity-60 shadow-sm"
                        >
                          {uploadingFile ? "⏳ 업로드 중..." : "📎 파일 첨부"}
                        </button>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFileUpload(f); }}
                        />
                      </div>
                      {attachedFiles.length === 0 && !uploadingFile && (
                        <div className="mt-1 text-[10px] text-gray-400">견적서 등 사진·PDF 첨부 (10MB 이하)</div>
                      )}
                      {attachedFiles.length > 0 && (
                        <div className="mt-2 space-y-1.5">
                          {attachedFiles.map((f) => (
                            <div key={f.path} className="flex items-center gap-2 bg-blue-50/60 border border-blue-100 rounded-lg px-2.5 py-2">
                              <button
                                onClick={() => openAttachedFile(f)}
                                className="flex-1 min-w-0 text-left flex items-center gap-1.5 active:opacity-70"
                              >
                                <span className="shrink-0">📄</span>
                                <span className="text-xs text-blue-800 font-medium truncate">{f.displayName}</span>
                                <span className="text-[10px] text-blue-500 font-bold shrink-0 ml-auto pl-2">열기 ›</span>
                              </button>
                              <span className="text-[10px] text-gray-400 shrink-0">
                                {f.size > 0 ? `${(f.size / 1024 / 1024).toFixed(1)}MB` : ""}
                              </span>
                              <button onClick={() => handleFileDelete(f)} className="text-red-400 text-xs font-bold shrink-0 px-1.5 py-1">✕</button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 이미지 뷰어 — 화면 크기에 맞춰 표시 (원본 크기로 안 커짐) */}
                {viewerFile && (
                  <div
                    className="fixed inset-0 z-[80] bg-black/90 flex flex-col"
                    style={{ paddingTop: "var(--safe-top)", paddingBottom: "var(--safe-bottom)" }}
                    onClick={() => setViewerFile(null)}
                  >
                    <div className="flex items-center justify-between px-4 py-3 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <span className="text-white text-sm font-medium truncate pr-3">📄 {viewerFile.displayName}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => window.open(viewerFile.url, "_blank")}
                          className="text-[11px] px-2.5 py-1.5 rounded-lg bg-white/15 text-white font-bold active:bg-white/25"
                        >
                          원본 보기
                        </button>
                        <button
                          onClick={() => setViewerFile(null)}
                          className="w-9 h-9 rounded-full bg-white/15 text-white text-lg leading-none active:bg-white/25"
                          aria-label="닫기"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                    <div className="flex-1 min-h-0 px-3 pb-4" onClick={() => setViewerFile(null)}>
                      <ZoomableImage src={viewerFile.url} alt={viewerFile.displayName} />
                    </div>
                    <div className="text-center text-white/40 text-[11px] pb-3 shrink-0">두 손가락·더블탭으로 확대 · ✕ 로 닫기</div>
                  </div>
                )}

                {/* 본문 - 메모장처럼 항상 편집 가능, 화면 꽉 채움 */}
                <div className="flex items-start gap-3 flex-1">
                  <svg className="w-5 h-5 text-gray-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  <div className="flex-1 flex flex-col">
                    <textarea
                      ref={noteTextareaRef}
                      value={noteText}
                      readOnly={!noteLoaded}
                      onChange={(e) => { if (!noteLoaded) return; setNoteText(e.target.value); setNoteChanged(true); }}
                      // 본문 글씨 15px — 14px 은 작아서 잘 안 보인다는 현장 의견, 16px 은 너무 크다는 의견 사이
                      style={{ fontSize: "15px" }}
                      className={"w-full leading-relaxed bg-transparent outline-none resize-none min-h-[60px] " + (noteLoaded ? "text-gray-700" : "text-gray-400")}
                      placeholder={noteLoaded ? "내용을 입력하세요..." : noteLoadFailed ? "본문을 불러오지 못했습니다" : "본문 불러오는 중..."}
                    />
                    {noteLoadFailed && !noteLoaded && (
                      <button
                        onClick={() => loadFullNote()}
                        className="self-start mt-1 text-xs px-3 py-1.5 rounded-lg bg-blue-50 text-blue-600 font-bold active:bg-blue-100"
                      >
                        본문 다시 불러오기
                      </button>
                    )}
                  </div>
                </div>

              </div>
            </>
          )}

          <div style={{ display: activeTab === "checklist" ? "block" : "none" }}>
            {preloadChecklist && <ScheduleChecklist scheduleId={schedule.id} onComplete={() => setActiveTab("settlement")} />}
          </div>
          <div style={{ display: activeTab === "settlement" ? "block" : "none" }}>
            {preloadSettlement && (noteLoaded || noteLoadFailed) && <ScheduleSettlement
              scheduleId={schedule.id}
              scheduleTitle={schedule.title}
              scheduleNote={schedule.note}
              customerNameFromSchedule={
                schedule.note?.match(/1\)성함\s*[:：]\s*(.+)/)?.[1]?.trim()
                || schedule.note?.match(/고객명\s*[:：]\s*(.+)/)?.[1]?.trim()
                || schedule.title.replace(/^\[.+?\]\s*/, "").match(/^U(.+?)\//)?.[1]
                || ""
              }
              customerPhoneFromSchedule={
                schedule.note?.match(/3\)연락처\s*[:：]\s*(.+)/)?.[1]?.trim()
                || schedule.note?.match(/(01[0-9][-.\s]?\d{3,4}[-.\s]?\d{4})/)?.[1]
                || ""
              }
              memberName={schedule.memberName}
              memberBranch={memberBranch}
              onCompleted={() => { schedule.status = "completed"; }}
            />}
          </div>
        </div>

      {/* 하단 고정 - 정보탭에서만 표시 */}
      {/* 댓글을 펼치면 이 칸이 상세창 높이의 최대 80% 까지 커지고, 넘치는 댓글은 목록 안에서 스크롤.
          (% 기준이라 키보드가 올라와 화면이 줄어도 입력칸·버튼이 밀려 사라지지 않음) */}
      {activeTab === "info" && (
      <div className={`border-t border-gray-200 bg-white safe-area-bottom ${showAllComments && comments.length > 0 ? "flex flex-col min-h-0 max-h-[80%]" : ""}`}>
        {/* 댓글 — 접힘: 최근 2개(각 2줄까지, 누르면 펼침) / 펼침: 전체 댓글을 큰 글씨로 */}
        {comments.length > 0 && (showAllComments ? (
          <div className="border-b border-gray-100 flex flex-col min-h-0">
            <button
              onClick={() => setShowAllComments(false)}
              className="shrink-0 w-full flex items-center justify-between px-4 pt-2 pb-1.5 active:bg-gray-50"
            >
              <span className="text-[13px] font-semibold text-gray-600">댓글 {comments.length}개</span>
              <span className="flex items-center gap-0.5 text-[13px] font-bold text-blue-500">
                접기
                {/* 칸이 아래로 줄어드니 아래 화살표 */}
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" /></svg>
              </span>
            </button>
            <div ref={commentListRef} className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-2.5">
              <div className="space-y-3.5">
                {[...comments].reverse().map((c) => (
                  <div key={c.id} className="flex items-start gap-2">
                    <div className="w-7 h-7 bg-gray-200 rounded-full flex items-center justify-center text-xs font-bold text-gray-600 shrink-0">{c.authorName[0]}</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline gap-1.5 flex-wrap">
                        <span className="text-sm font-bold text-gray-900">{c.authorName}</span>
                        <span className="text-xs text-gray-400">{formatCommentTime(c.createdAt)}</span>
                      </div>
                      {/* 입력한 줄바꿈·띄어쓰기 그대로, 줄은 단어(띄어쓰기) 단위로 넘김 */}
                      <p className="text-[15px] leading-relaxed text-gray-800 whitespace-pre-wrap break-keep [overflow-wrap:anywhere]">{c.content}</p>
                    </div>
                    <button onClick={() => confirmDeleteComment(c)} className="shrink-0 px-2 py-1 -mr-2 text-xs text-gray-400 rounded-md active:bg-red-50 active:text-red-500">삭제</button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div
            role="button"
            tabIndex={0}
            onClick={() => setShowAllComments(true)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setShowAllComments(true); } }}
            className="border-b border-gray-100 px-4 pt-2 pb-2 cursor-pointer active:bg-gray-50"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-[13px] font-semibold text-gray-600">댓글 {comments.length}개</span>
              <span className="flex items-center gap-0.5 text-[13px] font-bold text-blue-500">
                펼치기
                {/* 아래 칸이 위로 커지니 위 화살표 */}
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 15l7-7 7 7" /></svg>
              </span>
            </div>
            <div className="space-y-1">
              {[...comments].reverse().slice(0, 2).map((c) => (
                // 이름·시각·내용을 한 흐름으로, 길면 2줄에서 … 처리 (전체는 펼쳐서 보기)
                <p key={c.id} className="text-sm leading-snug text-gray-700 line-clamp-2 whitespace-pre-wrap break-keep [overflow-wrap:anywhere]">
                  <span className="font-bold text-gray-900">{c.authorName}</span>
                  <span className="text-xs text-gray-400 ml-1.5 mr-1.5">{formatCommentTime(c.createdAt)}</span>
                  {c.content}
                </p>
              ))}
            </div>
          </div>
        ))}
        {/* 댓글 입력 */}
        <div className="shrink-0 flex items-end gap-2 px-4 py-2">
          <textarea
            ref={commentInputRef}
            rows={1}
            value={newComment}
            onChange={(e) => { setNewComment(e.target.value); fitCommentInput(e.target); }}
            onKeyDown={handleCommentKeyDown}
            placeholder="댓글 입력..."
            className="flex-1 px-3 py-1.5 border border-gray-200 rounded-lg text-sm leading-snug outline-none focus:ring-2 focus:ring-blue-400 resize-none overflow-y-auto"
          />
          <button onClick={handleAddComment} disabled={loading || !newComment.trim()} className="px-3 py-1.5 bg-blue-500 text-white rounded-lg text-xs font-medium active:bg-blue-600 disabled:opacity-50 shrink-0">등록</button>
        </div>
        {mode === "assign" && canAssignMember && (
          <>
            {/* 미입금 일정 경고 — 배정 차단 */}
            {titleText.includes("/미입금") && (
              <div className="px-4 pb-1">
                <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-lg">
                  ⚠️ 미입금 일정은 배정할 수 없습니다. 먼저 <b>입금확인</b> 후 배정해주세요.
                </div>
              </div>
            )}
            <div className="flex items-center gap-2 px-4 pb-1">
              <select
                value={assignMemberId}
                onChange={(e) => setAssignMemberId(e.target.value)}
                disabled={titleText.includes("/미입금")}
                className="flex-1 px-2 py-1.5 border border-gray-300 rounded-lg text-xs outline-none bg-white focus:ring-2 focus:ring-orange-400 disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed"
              >
                <option value="">배정 팀장 선택</option>
                {(allUsers || []).filter(u => u.role === "field").map((u) => (
                  <option key={u.id || u.name} value={`user:${u.id || ""}:${u.name}`}>{u.name}</option>
                ))}
              </select>
            </div>
          </>
        )}
        <div className="flex gap-2 px-4 py-2">
          {mode === "calendar" && schedule.status !== "unassigned" && onUnassign && (
            <button
              onClick={() => { setReturnReason(""); setShowReturnModal(true); }}
              className="flex-1 py-2 bg-orange-500 text-white rounded-xl text-xs font-bold active:bg-orange-600"
            >
              반환
            </button>
          )}
          {mode === "assign" && canAssignMember && (
            <button
              onClick={async () => {
                if (!assignMemberId || !onAssign) return;
                // 미입금 일정은 배정 차단 (이중 방어 — 위 UI 도 disabled 상태)
                if (titleText.includes("/미입금")) {
                  showAlert("미입금 일정은 배정할 수 없습니다.\n먼저 입금확인 후 배정해주세요.");
                  return;
                }

                // 본문을 전부 지운 채 배정 — 먼저 한 번 물음 (아니오면 아무것도 안 함)
                if (noteWiped && !(await showConfirm(NOTE_WIPE_ASK))) return;

                // 1) 펜딩 편집(제목/본문) 먼저 로컬 반영 — 부모가 새 제목으로 리스트 렌더하도록
                const updates: Partial<Schedule> = {};
                if (titleText !== schedule.title) { updates.title = titleText; schedule.title = titleText; setEditingTitle(false); }
                if (noteChanged && noteLoaded) { updates.note = noteText; schedule.note = noteText; setNoteChanged(false); }

                // 2) 배정 실행
                let assigned = false;
                if (assignMemberId.startsWith("user:")) {
                  const parts = assignMemberId.split(":");
                  const userId = parts[1];
                  const userName = parts.slice(2).join(":");
                  onAssign(schedule.id, userId, userName);
                  assigned = true;
                } else {
                  const member = members.find(m => m.id === assignMemberId);
                  if (member) { onAssign(schedule.id, member.id, member.name); assigned = true; }
                }
                if (!assigned) return;

                // 3) 모달 닫기 + 제목/본문 서버 동기화 (배정 API 와 다른 컬럼이라 충돌 없음)
                onClose();
                if (Object.keys(updates).length > 0) {
                  const patch = { ...updates, id: schedule.id } as Partial<Schedule>;
                  setTimeout(() => {
                    onUpdated?.(patch);
                    apiUpdateSchedule(schedule.id, noteWiped ? { ...updates, noteCleared: true } : updates).catch((err) => {
                      console.error("[배정+저장] 서버 동기화 실패:", err);
                    });
                  }, 0);
                }
              }}
              disabled={!assignMemberId || titleText.includes("/미입금")}
              className="flex-1 py-3 bg-orange-500 text-white rounded-xl text-sm font-bold active:bg-orange-600 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {titleText.includes("/미입금") ? "미입금(배정불가)" : "배정"}
            </button>
          )}
          {/* 입금확인 버튼 - 배정 모드에서만. 미입금/입금완료 선택은 5종 메시지 복사 후 모달 안에서 */}
          {mode === "assign" && (
            <>
              <button
                onClick={() => {
                  // 5종 메시지 모두 복사해야 미입금/입금완료 선택지 노출 (강제 가이드)
                  setCopiedPostMsgs(new Set());
                  setShowPostPaymentModal(true);
                }}
                className="flex-1 py-3 rounded-xl text-sm font-bold text-white active:opacity-90"
                style={{ background: "linear-gradient(135deg, #00c473, #00a35e)" }}
              >
                입금확인
              </button>
              {/* 미입금 즉시 토글 버튼 제거 — 모든 상태 변경은 입금확인 모달에서 5종 메시지 복사 후 진행 */}
            </>
          )}
          <button
            onClick={async () => {
              // 본문을 전부 지우고 저장 — 한 번 묻고(실수로 예약 내용이 날아가지 않게), 서버엔 '직접 지움' 표시를 같이 보냄
              if (noteWiped && !(await showConfirm(NOTE_WIPE_ASK))) return;
              const updates: Partial<Schedule> = {};
              if (titleText !== schedule.title) { updates.title = titleText; schedule.title = titleText; setEditingTitle(false); }
              if (noteChanged && noteLoaded) { updates.note = noteText; schedule.note = noteText; setNoteChanged(false); }
              // ★ UX 우선순위: 모달 즉시 닫기 → 리스트 갱신은 다음 tick → 서버는 백그라운드
              // 리스트 re-render 가 무겁기 때문에 (수백 개) 모달 close 부터 먼저 paint 해야 반응 느낌
              onClose();
              if (Object.keys(updates).length > 0) {
                const patch = { ...updates, id: schedule.id } as Partial<Schedule>;
                setTimeout(() => {
                  onUpdated?.(patch);
                  apiUpdateSchedule(schedule.id, noteWiped ? { ...updates, noteCleared: true } : updates).catch((err) => {
                    console.error("[저장] 서버 동기화 실패:", err);
                  });
                }, 0);
              }
            }}
            className="flex-1 py-2 bg-blue-500 text-white rounded-xl text-xs font-bold active:bg-blue-600"
          >
            저장
          </button>
          <button
            onClick={onClose}
            className="flex-1 py-2 bg-gray-100 text-gray-600 rounded-xl text-xs font-bold active:bg-gray-200"
          >
            취소
          </button>
        </div>
      </div>
      )}
      </div>
      {/* 입금확인 후 안내 메시지 복사 팝업 - 4종 메시지를 순서대로 복사해서 고객에게 전송 */}
      {showPostPaymentModal && (
        <div
          className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center px-4"
          onClick={(e) => { if (e.target === e.currentTarget) setShowPostPaymentModal(false); }}
        >
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[85vh] flex flex-col animate-[modalIn_0.15s_ease-out]">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-800">입금 확인 - 고객 안내 메시지 복사</h3>
              <button
                onClick={() => setShowPostPaymentModal(false)}
                className="p-1 -mr-1 active:bg-gray-100 rounded-lg"
                aria-label="닫기"
              >
                <svg className="w-5 h-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="overflow-y-auto px-5 py-4 space-y-3">
              <p className="text-xs text-gray-500 leading-relaxed">
                고객에게 순서대로 복사 → 붙여넣어 전송해주세요.
              </p>
              {POST_PAYMENT_MESSAGES.map((msg, i) => (
                <div
                  key={i}
                  className={`border rounded-xl p-3 ${copiedPostMsgs.has(i) ? "border-green-300 bg-green-50" : "border-gray-200"}`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-bold ${copiedPostMsgs.has(i) ? "text-green-600" : "text-green-800"}`}>
                      {copiedPostMsgs.has(i) ? "✅ " : ""}{msg.label}
                    </span>
                    <button
                      onClick={async () => {
                        try { await navigator.clipboard.writeText(msg.text); } catch {
                          const ta = document.createElement("textarea");
                          ta.value = msg.text;
                          document.body.appendChild(ta);
                          ta.select();
                          document.execCommand("copy");
                          document.body.removeChild(ta);
                        }
                        setCopiedPostMsgs((prev) => new Set(prev).add(i));
                      }}
                      className="px-3 py-1 bg-green-700 text-white rounded-lg text-xs font-bold active:bg-green-800"
                    >
                      {copiedPostMsgs.has(i) ? "✅" : "📋 복사"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="border-t border-gray-100 px-5 py-3 space-y-2">
              {/* 5종 메시지 모두 복사해야 입금완료/미입금 처리 가능 */}
              {copiedPostMsgs.size < POST_PAYMENT_MESSAGES.length ? (
                <>
                  <div className="w-full py-2.5 rounded-xl text-sm font-bold bg-gray-200 text-gray-500 text-center">
                    📋 메시지 모두 복사 후 선택지 표시 ({copiedPostMsgs.size}/{POST_PAYMENT_MESSAGES.length})
                  </div>
                  <button
                    onClick={() => setShowPostPaymentModal(false)}
                    className="w-full py-2 bg-gray-100 text-gray-600 rounded-xl text-xs font-bold active:bg-gray-200"
                  >
                    취소
                  </button>
                </>
              ) : (
                // 5종 다 복사함 → 입금완료 / 미입금 두 선택지 노출
                <>
                  <div className="text-[11px] text-gray-500 text-center pb-1">
                    고객 결제 상태에 맞춰 선택해주세요
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        // 본문 속 "원래제목" 으로 제목을 복원하므로, 본문을 받기 전엔 처리하면 잘못된 제목이 됨
                        if (!noteLoaded) { showAlert("일정 본문을 불러오는 중입니다. 잠시 후 다시 눌러주세요."); return; }
                        // 입금완료 처리 — title 에서 /미입금 제거 (없으면 변화 X)
                        const originalMatch = schedule.note?.match(/원래제목:\s*(.+)/);
                        const newTitle = originalMatch
                          ? originalMatch[1].trim()
                          : titleText.replace(/\/미입금/g, "");
                        if (newTitle !== titleText) {
                          schedule.title = newTitle;
                          setTitleText(newTitle);
                          setTimeout(() => {
                            onUpdated?.({ id: schedule.id, title: newTitle });
                            apiUpdateSchedule(schedule.id, { title: newTitle }).catch((err) => {
                              console.error("[입금완료] 저장 실패:", err);
                            });
                          }, 0);
                        }
                        setShowPostPaymentModal(false);
                      }}
                      className="flex-1 py-2.5 rounded-xl text-sm font-bold bg-green-600 text-white active:bg-green-700"
                    >
                      ✅ 입금완료
                    </button>
                    <button
                      onClick={() => {
                        // 미입금 처리 — title 끝에 /미입금 추가 (이미 있으면 변화 X)
                        if (!titleText.includes("/미입금")) {
                          const newTitle = `${titleText}/미입금`;
                          schedule.title = newTitle;
                          setTitleText(newTitle);
                          setTimeout(() => {
                            onUpdated?.({ id: schedule.id, title: newTitle });
                            apiUpdateSchedule(schedule.id, { title: newTitle }).catch((err) => {
                              console.error("[미입금] 저장 실패:", err);
                            });
                          }, 0);
                        }
                        setShowPostPaymentModal(false);
                      }}
                      className="flex-1 py-2.5 rounded-xl text-sm font-bold text-red-600 bg-red-50 border border-red-300 active:bg-red-100"
                    >
                      ⚠️ 미입금
                    </button>
                  </div>
                  <button
                    onClick={() => setShowPostPaymentModal(false)}
                    className="w-full py-1.5 text-xs text-gray-400 active:text-gray-600"
                  >
                    나중에 결정
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {/* 반환 사유 모달 */}
      {showReturnModal && (
        <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center px-6" onClick={(e) => { if (e.target === e.currentTarget) setShowReturnModal(false); }}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-5 space-y-3 animate-[modalIn_0.15s_ease-out]">
            <h3 className="text-sm font-bold text-gray-800">반환 사유를 입력하세요</h3>
            <input
              autoFocus
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setShowReturnModal(false);
                  onClose();
                  setTimeout(() => onUnassign?.(schedule.id, returnReason.trim() || "사유 없음"), 50);
                }
              }}
              placeholder="반환 사유를 입력하세요"
              className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-orange-400"
            />
            <div className="flex gap-2">
              <button onClick={() => setShowReturnModal(false)} className="flex-1 py-2.5 bg-gray-100 text-gray-600 rounded-xl text-xs font-bold active:bg-gray-200">취소</button>
              <button onClick={() => {
                setShowReturnModal(false);
                onClose();
                setTimeout(() => onUnassign?.(schedule.id, returnReason.trim() || "사유 없음"), 50);
              }} className="flex-1 py-2.5 bg-orange-500 text-white rounded-xl text-xs font-bold active:bg-orange-600">반환</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
