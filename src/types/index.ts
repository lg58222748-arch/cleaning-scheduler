export interface Member {
  id: string;
  name: string;
  color: string;
  phone?: string;
  availableDays: number[]; // 0=일, 1=월, ..., 6=토
  active: boolean;
  linkedUsername?: string; // 연결된 로그인 아이디
}

export interface Schedule {
  id: string;
  memberId: string;
  memberName: string;
  title: string;
  location: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  status: "confirmed" | "pending" | "swapRequested" | "unassigned" | "completed" | "deleted";
  assignedTo?: string; // 배정된 팀장 ID (미배정이면 빈값)
  assignedToName?: string; // 배정된 팀장 이름
  googleEventId?: string;
  note?: string;
  color?: string; // 일정 색상 (#FDDCCC, #DBEAFE, #D1FAE5, #E9D5FF, #FEF3C7)
  assignedAt?: string; // 배정탭 → 달력으로 배정된 시각 (ISO). 미배정인데 값이 있으면 = 반환된 일정 (반환 때 지우지 않음)
  createdAt?: string; // 일정이 등록(영업 파싱→배정으로 넘김)된 시각 (ISO). 과거 건은 없음
  deletedAt?: string; // 휴지통으로 삭제된 시각 (ISO). 기록 시작 전 삭제분은 없음
  sortOrder?: number; // 같은 날 일정 표시 순서 (직접 정한 경우만). 없으면 시간대·등록순
  depositAccount?: "corp" | "personal"; // 예약금 받은 계좌 — corp=법인, personal=일반. 기록 전 일정은 없음
}

export interface SwapRequest {
  id: string;
  fromScheduleId: string;
  toScheduleId: string;
  fromMemberId: string;
  toMemberId: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
}

export type NotificationType =
  | "schedule_created"
  | "schedule_cancelled"
  | "schedule_updated"
  | "schedule_returned"
  | "happy_call_reminder"
  | "swap_requested"
  | "swap_approved"
  | "swap_rejected"
  | "system_notice";

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  scheduleId?: string;
  read: boolean;
  createdAt: string;
}

export interface Comment {
  id: string;
  scheduleId: string;
  authorName: string;
  content: string;
  createdAt: string;
}

// ===== 회원/관리사 =====
export type UserRole = "ceo" | "admin" | "scheduler" | "sales" | "field" | "pending";
// withdrawn = 탈퇴 처리. 완전 삭제가 아니라 계정 정보가 그대로 남아 사용자 탭 '탈퇴' 목록에서 복원할 수 있음.
export type UserStatus = "pending" | "approved" | "rejected" | "withdrawn";

export interface User {
  id: string;
  username: string; // 로그인 아이디
  password: string; // 비밀번호 (프로토타입: 평문)
  name: string;
  phone: string;
  address: string;
  residentNumber: string; // 주민등록번호
  businessLicenseFile: string; // 파일명만 저장
  branch: string; // 관리점 (예: "서울[관리점]")
  role: UserRole;
  status: UserStatus;
  createdAt: string;
}

// ===== 체크리스트 =====
export interface ChecklistItem {
  id: string;
  label: string;
  checked: boolean;
}

export interface ChecklistCategory {
  id: string;
  name: string;
  icon: string;
  items: ChecklistItem[];
}

export interface ScheduleChecklist {
  id: string;
  scheduleId: string;
  categories: ChecklistCategory[];
  completedCount: number;
  totalCount: number;
  submittedAt?: string;
}

// ===== 정산 =====
export type PaymentMethod = "transfer" | "cash" | "card";

export interface Settlement {
  id: string;
  scheduleId: string;
  quote: number; // 견적금액 (공급가액)
  deposit: number; // 예약금
  balance: number; // 잔금 = 견적 - 예약금
  extraCharge: number; // 현장 특이사항 비용
  subtotal: number; // 세전합계 = 잔금 + 현장 특이사항 비용
  vat: number; // 부가세 = 세전합계 × 0.1
  totalAmount: number; // 최종결제 = 세전합계 + 부가세
  paymentMethod: PaymentMethod;
  cashReceipt: boolean;
  bankInfo: string;
  customerName: string;
  customerPhone: string;
  note: string;
  status: "draft" | "completed";
  createdAt: string;
}
