import { cn } from "@/lib/utils/cn";

export type BadgeStatus =
  | "not_started"
  | "in_progress"
  | "submitted"
  | "passed"
  | "overdue"
  | "extended"
  | "pending"
  | "pending_approval"
  | "approved"
  | "rejected"
  | "needs_revision"
  | "draft"
  | "published"
  | "archived"
  | "active"
  | "upcoming"
  | "inactive"
  | "suspended"
  | "reversed"
  | "scheduled"
  | "live"
  | "completed"
  | "cancelled"
  | "available"
  | "expired"
  | "closed"
  | "reviewed"
  | "excused"
  | "withdrawn"
  | "dropped"
  | string;

type StatusTone = "pass" | "warn" | "error" | "info" | "muted";

interface StatusConfig {
  label: string;
  tone: StatusTone;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  pass: "bg-[#E3F3EC] text-[#0B6E4F] dark:bg-[#0B6E4F]/25 dark:text-[#5FD3A6]",
  warn: "bg-[#FBF0D9] text-[#855400] dark:bg-[#855400]/28 dark:text-[#F2BD55]",
  error: "bg-[#FCE9E7] text-[#B3261E] dark:bg-[#B3261E]/26 dark:text-[#FF9389]",
  info: "bg-[#ECE9FD] text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]",
  muted: "bg-[#E2E0E8] text-[#47454F] dark:bg-[#2B2936] dark:text-[#C9C7D1]",
};

const DEFAULT_STATUS_CONFIG: StatusConfig = {
  label: "Không xác định",
  tone: "muted",
};

const STATUS_MAP: Record<string, StatusConfig> = {
  not_started: { label: "Chưa mở", tone: "muted" },
  in_progress: { label: "Đang làm", tone: "info" },
  submitted: { label: "Đã nộp", tone: "info" },
  passed: { label: "Đã đạt", tone: "pass" },
  overdue: { label: "Quá hạn", tone: "error" },
  extended: { label: "Đã gia hạn", tone: "warn" },
  pending: { label: "Chờ duyệt", tone: "warn" },
  pending_approval: { label: "Chờ quản trị phê duyệt", tone: "warn" },
  approved: { label: "Đã duyệt", tone: "pass" },
  rejected: { label: "Từ chối", tone: "error" },
  needs_revision: { label: "Cần sửa lại", tone: "warn" },
  draft: { label: "Bản nháp", tone: "muted" },
  published: { label: "Đã xuất bản", tone: "pass" },
  archived: { label: "Lưu trữ", tone: "muted" },
  active: { label: "Đang hoạt động", tone: "pass" },
  upcoming: { label: "Sắp mở", tone: "muted" },
  available: { label: "Đang mở", tone: "info" },
  expired: { label: "Đã hết hạn", tone: "error" },
  closed: { label: "Đã đóng", tone: "muted" },
  reviewed: { label: "Đã chấm", tone: "pass" },
  excused: { label: "Được miễn", tone: "pass" },
  inactive: { label: "Tạm ngưng", tone: "muted" },
  suspended: { label: "Bị khóa", tone: "error" },
  reversed: { label: "Đã hoàn tác", tone: "pass" },
  withdrawn: { label: "Đã rút khỏi lớp", tone: "muted" },
  dropped: { label: "Đã rút khỏi lớp", tone: "muted" },
  scheduled: { label: "Sắp diễn ra", tone: "warn" },
  live: { label: "Đang diễn ra", tone: "info" },
  completed: { label: "Đã kết thúc", tone: "muted" },
  cancelled: { label: "Đã hủy", tone: "error" },
};

export interface StatusBadgeProps {
  status: BadgeStatus;
  labelOverride?: string;
  className?: string;
}

export function StatusBadge({ status, labelOverride, className }: StatusBadgeProps) {
  const config = STATUS_MAP[status] ?? {
    ...DEFAULT_STATUS_CONFIG,
    label: labelOverride ?? status ?? "Không xác định",
  };

  return (
    <span
      data-status-tone={config.tone}
      className={cn(
        "rise-chamfer-6 inline-flex min-w-24 items-center justify-center rounded-none px-2 py-1 text-center text-xs font-semibold leading-4 whitespace-nowrap",
        TONE_CLASSES[config.tone],
        className,
      )}
    >
      <span>{labelOverride ?? config.label}</span>
    </span>
  );
}
