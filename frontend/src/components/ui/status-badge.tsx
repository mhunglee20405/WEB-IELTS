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

interface StatusConfig {
  label: string;
  dot: string;
}

const MONOCHROME_BADGE_SURFACE =
  "border-black/15 bg-white text-[#0A0A0A] dark:border-white/15 dark:bg-[#141414] dark:text-white";

const DEFAULT_STATUS_CONFIG: StatusConfig = {
  label: "Không xác định",
  dot: "bg-[#525252] dark:bg-[#A3A3A3]",
};

const STATUS_MAP: Record<string, StatusConfig> = {
  not_started: { label: "Chưa làm", dot: "bg-black dark:bg-white" },
  in_progress: { label: "Đang làm", dot: "bg-black dark:bg-white" },
  submitted: { label: "Đã nộp", dot: "bg-black dark:bg-white" },
  passed: { label: "Đạt (>=70%)", dot: "bg-[#16A34A]" },
  overdue: { label: "Quá hạn", dot: "bg-[#DC2626]" },
  extended: { label: "Đã gia hạn", dot: "bg-[#D97706]" },
  pending: { label: "Chờ duyệt", dot: "bg-[#D97706]" },
  pending_approval: { label: "Chờ quản trị phê duyệt", dot: "bg-[#D97706]" },
  approved: { label: "Đã duyệt", dot: "bg-[#16A34A]" },
  rejected: { label: "Từ chối", dot: "bg-[#DC2626]" },
  needs_revision: { label: "Cần sửa lại", dot: "bg-[#D97706]" },
  draft: { label: "Bản nháp", dot: "bg-black dark:bg-white" },
  published: { label: "Đã xuất bản", dot: "bg-[#16A34A]" },
  archived: { label: "Lưu trữ", dot: "bg-black dark:bg-white" },
  active: { label: "Đang hoạt động", dot: "bg-[#16A34A]" },
  upcoming: { label: "Sắp mở", dot: "bg-black dark:bg-white" },
  available: { label: "Đang mở", dot: "bg-[#16A34A]" },
  expired: { label: "Đã hết hạn", dot: "bg-[#DC2626]" },
  closed: { label: "Đã đóng", dot: "bg-black dark:bg-white" },
  reviewed: { label: "Đã chấm", dot: "bg-[#16A34A]" },
  excused: { label: "Được miễn", dot: "bg-[#16A34A]" },
  inactive: { label: "Tạm ngưng", dot: "bg-black dark:bg-white" },
  suspended: { label: "Bị khóa", dot: "bg-[#DC2626]" },
  reversed: { label: "Đã hoàn tác", dot: "bg-[#16A34A]" },
  withdrawn: { label: "Đã rút khỏi lớp", dot: "bg-black dark:bg-white" },
  dropped: { label: "Đã rút khỏi lớp", dot: "bg-black dark:bg-white" },
  scheduled: { label: "Sắp diễn ra", dot: "bg-black dark:bg-white" },
  live: { label: "Đang diễn ra", dot: "bg-[#16A34A]" },
  completed: { label: "Đã kết thúc", dot: "bg-black dark:bg-white" },
  cancelled: { label: "Đã hủy", dot: "bg-[#DC2626]" },
};

export interface StatusBadgeProps {
  status: BadgeStatus;
  labelOverride?: string;
  className?: string;
}

/**
 * RISE IELTS Monochrome Status Pill:
 * High-contrast 1px solid border, uppercase wide tracking, with semantic color
 * restricted strictly to the 8px status dot (`#16A34A`, `#DC2626`, `#D97706`).
 */
export function StatusBadge({ status, labelOverride, className }: StatusBadgeProps) {
  const config = STATUS_MAP[status] ?? {
    ...DEFAULT_STATUS_CONFIG,
    label: labelOverride ?? status ?? "Không xác định",
  };
  const isLivePulse =
    status === "live" || status === "in_progress" || status === "available";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-semibold tracking-[0.15em] uppercase leading-5 whitespace-nowrap",
        MONOCHROME_BADGE_SURFACE,
        className,
      )}
    >
      <span className="relative inline-flex h-2 w-2 shrink-0" aria-hidden={true}>
        {isLivePulse ? (
          <span
            className={cn(
              "lms-status-ping absolute inline-flex h-full w-full rounded-full opacity-70",
              config.dot,
            )}
          />
        ) : null}
        <span className={cn("relative inline-flex h-2 w-2 rounded-full", config.dot)} />
      </span>
      <span>{labelOverride ?? config.label}</span>
    </span>
  );
}
