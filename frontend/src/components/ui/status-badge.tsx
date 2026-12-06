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
  symbol?: string;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  pass: "bg-[#E3F3EC] text-[#0B6E4F] dark:bg-[#0B6E4F]/25 dark:text-[#5FD3A6]",
  warn: "bg-[#FBF0D9] text-[#855400] dark:bg-[#855400]/28 dark:text-[#F2BD55]",
  error: "bg-[#FCE9E7] text-[#B3261E] dark:bg-[#B3261E]/26 dark:text-[#FF9389]",
  info: "bg-[#ECE9FD] text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]",
  muted: "bg-[#E2E0E8] text-[#66636F] dark:bg-[#2B2936] dark:text-[#C9C7D1]",
};

const DEFAULT_STATUS_CONFIG: StatusConfig = {
  label: "Không xác định",
  tone: "muted",
};

const STATUS_MAP: Record<string, StatusConfig> = {
  not_started: { label: "Chưa mở", tone: "muted" },
  in_progress: { label: "Đang làm", tone: "info", symbol: "▸" },
  submitted: { label: "Đã nộp", tone: "info", symbol: "▸" },
  passed: { label: "Đạt (>=70%)", tone: "pass", symbol: "✓" },
  overdue: { label: "Quá hạn", tone: "error", symbol: "✕" },
  extended: { label: "Đã gia hạn", tone: "warn", symbol: "!" },
  pending: { label: "Chờ duyệt", tone: "warn", symbol: "!" },
  pending_approval: { label: "Chờ quản trị phê duyệt", tone: "warn", symbol: "!" },
  approved: { label: "Đã duyệt", tone: "pass", symbol: "✓" },
  rejected: { label: "Từ chối", tone: "error", symbol: "✕" },
  needs_revision: { label: "Cần sửa lại", tone: "warn", symbol: "!" },
  draft: { label: "Bản nháp", tone: "muted" },
  published: { label: "Đã xuất bản", tone: "pass", symbol: "✓" },
  archived: { label: "Lưu trữ", tone: "muted" },
  active: { label: "Đang hoạt động", tone: "pass", symbol: "✓" },
  upcoming: { label: "Sắp mở", tone: "muted" },
  available: { label: "Đang mở", tone: "info", symbol: "▸" },
  expired: { label: "Đã hết hạn", tone: "error", symbol: "✕" },
  closed: { label: "Đã đóng", tone: "muted" },
  reviewed: { label: "Đã chấm", tone: "pass", symbol: "✓" },
  excused: { label: "Được miễn", tone: "pass", symbol: "✓" },
  inactive: { label: "Tạm ngưng", tone: "muted" },
  suspended: { label: "Bị khóa", tone: "error", symbol: "✕" },
  reversed: { label: "Đã hoàn tác", tone: "pass", symbol: "✓" },
  withdrawn: { label: "Đã rút khỏi lớp", tone: "muted" },
  dropped: { label: "Đã rút khỏi lớp", tone: "muted" },
  scheduled: { label: "Sắp diễn ra", tone: "warn", symbol: "!" },
  live: { label: "Đang diễn ra", tone: "info", symbol: "▸" },
  completed: { label: "Đã kết thúc", tone: "muted" },
  cancelled: { label: "Đã hủy", tone: "error", symbol: "✕" },
};

export interface StatusBadgeProps {
  status: BadgeStatus;
  labelOverride?: string;
  className?: string;
}

/**
 * RISE IELTS Brand Identity 2.0 Status Tag (Page 3 & Page 6).
 * WCAG-verified semantic tint + symbol + text label; never relies on color alone.
 */
export function StatusBadge({ status, labelOverride, className }: StatusBadgeProps) {
  const config = STATUS_MAP[status] ?? {
    ...DEFAULT_STATUS_CONFIG,
    label: labelOverride ?? status ?? "Không xác định",
  };

  return (
    <span
      data-status-tone={config.tone}
      className={cn(
        "inline-flex items-center gap-1 rounded-[2px] px-2.5 py-0.5 text-xs font-medium leading-[18px] whitespace-nowrap",
        TONE_CLASSES[config.tone],
        className,
      )}
    >
      {config.symbol ? (
        <span aria-hidden={true} className="text-[11px] leading-none">
          {config.symbol}
        </span>
      ) : null}
      <span>{labelOverride ?? config.label}</span>
    </span>
  );
}
