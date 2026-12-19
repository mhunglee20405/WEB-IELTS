"use client";

import { useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Check, CheckCircle2, Copy, KeyRound, Pencil, UserPlus } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import {
  buttonVariants,
  DataTable,
  MetaTag,
  ModalDialog,
  PageHeader,
  Pagination,
  QueryState,
  SearchInput,
  StatusBadge,
  Toolbar,
  type DataTableColumn,
} from "@/components/ui";
import { usersApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { adminKeys } from "@/lib/api/query-keys";
import {
  AdminResetPasswordFormSchema,
  CreateUserFormSchema,
  UpdateUserFormSchema,
} from "@/lib/api/schemas";
import type {
  AdminResetPasswordResponse,
  AuthUser,
  CreateUserRequest,
  UserRole,
  UserStatus,
} from "@/lib/api/types";
import { getRoleLabelVi } from "@/lib/auth/roles";
import { DEFAULT_TIMEZONE } from "@/lib/time/vn-time";

const ALL_ROLES: UserRole[] = ["student", "teacher", "admin"];

function getEffectiveUserRoles(user: AuthUser): UserRole[] {
  if (Array.isArray(user.roles) && user.roles.length > 0) {
    return Array.from(new Set(user.roles));
  }
  const fallbackRole = (user as unknown as { role?: UserRole }).role;
  return fallbackRole ? [fallbackRole] : [];
}

function getTargetRoleSummary(user: AuthUser): string {
  const roles = getEffectiveUserRoles(user);
  if (roles.length === 0) return "Người dùng";
  return roles.map((r) => getRoleLabelVi(r)).join(", ");
}

function CreateUserForm({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("student");
  const [fieldError, setFieldError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: CreateUserRequest) => usersApi.create(payload),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.usersRoot });
      onSuccess(`Đã tạo tài khoản "${created.fullName}" (${created.email}).`);
      onClose();
    },
  });

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = CreateUserFormSchema.safeParse({
      email,
      fullName,
      password,
      roles: [role],
      timezone: DEFAULT_TIMEZONE,
    });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? "Thông tin tài khoản chưa hợp lệ.");
      return;
    }
    setFieldError(null);
    mutation.mutate(parsed.data);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {fieldError ? (
        <div role="alert" className="rounded-none border border-[var(--semantic-error)]/30 bg-[var(--semantic-error-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--semantic-error)] sm:text-sm">
          {fieldError}
        </div>
      ) : null}

      {mutation.isError ? (
        <div role="alert" className="rounded-none border border-[var(--semantic-error)]/30 bg-[var(--semantic-error-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--semantic-error)] sm:text-sm">
          {getFriendlyErrorMessage(mutation.error)}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="new-user-name" className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
            Họ và tên <span className="text-[var(--semantic-error)]">*</span>
          </label>
          <input
            id="new-user-name"
            type="text"
            autoFocus
            autoComplete="off"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Nguyễn Văn A"
            className="lms-input mt-1.5 h-11 rounded-none"
          />
        </div>

        <div>
          <label htmlFor="new-user-email" className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
            Email đăng nhập <span className="text-[var(--semantic-error)]">*</span>
          </label>
          <input
            id="new-user-email"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nguoidung@ielts.vn"
            className="lms-input mt-1.5 h-11 rounded-none"
          />
        </div>
      </div>

      <div>
        <label htmlFor="new-user-pass" className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
          Mật khẩu ban đầu <span className="text-[var(--semantic-error)]">*</span>
        </label>
        <input
          id="new-user-pass"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Tối thiểu 8 ký tự"
          className="lms-input mt-1.5 h-11 rounded-none"
        />
      </div>

      <fieldset className="space-y-1.5">
        <legend className="text-xs font-semibold text-[var(--text-primary)] sm:text-sm">Vai trò truy cập</legend>
        <div className="flex flex-wrap gap-2.5">
          {ALL_ROLES.map((r) => (
            <label key={r} className="lms-choice-label rounded-none">
              <input
                type="radio"
                name="create-user-role"
                value={r}
                checked={role === r}
                onChange={() => setRole(r)}
              />
              <span className="text-sm font-medium text-[var(--text-primary)]">
                {getRoleLabelVi(r)}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-4">
        <button
          type="button"
          onClick={onClose}
          className={buttonVariants({ variant: "secondary", size: "md" })}
        >
          Hủy
        </button>
        <button
          type="submit"
          disabled={mutation.isPending}
          className={buttonVariants({ variant: "primary", size: "md" })}
        >
          {mutation.isPending ? "Đang tạo..." : "Tạo tài khoản"}
        </button>
      </div>
    </form>
  );
}

function EditUserForm({
  target,
  onClose,
  onSuccess,
}: {
  target: AuthUser;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const isSelf = Boolean(currentUser?.id && target.id === currentUser.id);

  const [fullName, setFullName] = useState(target.fullName);
  const [roles, setRoles] = useState<UserRole[]>(() => {
    const effective = getEffectiveUserRoles(target);
    return effective.length > 0 ? effective : ["student"];
  });
  const [status, setStatus] = useState<UserStatus>(target.status);
  const [fieldError, setFieldError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: Parameters<typeof usersApi.update>[1]) =>
      usersApi.update(target.id, payload),
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.usersRoot });
      onSuccess(`Đã cập nhật tài khoản "${updated.fullName}".`);
      onClose();
    },
  });

  const toggleRole = (r: UserRole) => {
    if (isSelf && r === "admin") {
      return;
    }
    setRoles((prev) =>
      prev.includes(r) ? prev.filter((item) => item !== r) : [...prev, r],
    );
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSelf && status !== "active") {
      setFieldError("Không thể tự khóa hoặc tạm ngưng tài khoản quản trị đang đăng nhập.");
      return;
    }
    if (isSelf && !roles.includes("admin")) {
      setFieldError("Không thể tự gỡ quyền Quản trị viên của chính bạn.");
      return;
    }
    const parsed = UpdateUserFormSchema.safeParse({
      fullName,
      roles,
      status,
      timezone: target.timezone || DEFAULT_TIMEZONE,
    });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? "Dữ liệu cập nhật chưa hợp lệ.");
      return;
    }
    setFieldError(null);
    mutation.mutate(parsed.data);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {fieldError ? (
        <div role="alert" className="rounded-none border border-[var(--semantic-error)]/30 bg-[var(--semantic-error-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--semantic-error)] sm:text-sm">
          {fieldError}
        </div>
      ) : null}

      {mutation.isError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-none border border-[var(--semantic-error)]/30 bg-[var(--semantic-error-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--semantic-error)] sm:text-sm"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{getFriendlyErrorMessage(mutation.error)}</span>
        </div>
      ) : null}

      <p className="text-xs font-medium text-[var(--text-muted)]">
        Email: <span className="font-semibold text-[var(--text-primary)]">{target.email}</span>
      </p>

      {isSelf ? (
        <div className="rounded-none border border-[var(--semantic-warn)]/30 bg-[var(--semantic-warn-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--semantic-warn)]">
          Bạn đang chỉnh sửa tài khoản của chính mình: hệ thống khóa thao tác tự tạm ngưng/khóa tài khoản và tự gỡ quyền Quản trị viên để tránh mất quyền quản trị.
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="edit-user-name" className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
            Họ và tên <span className="text-[var(--semantic-error)]">*</span>
          </label>
          <input
            id="edit-user-name"
            type="text"
            autoFocus
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="lms-input mt-1.5 h-11 rounded-none"
          />
        </div>

        <div>
          <label htmlFor="edit-user-status" className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
            Trạng thái tài khoản
          </label>
          <select
            id="edit-user-status"
            disabled={isSelf}
            value={status}
            onChange={(e) => setStatus(e.target.value as UserStatus)}
            className="lms-input mt-1.5 h-11 rounded-none disabled:cursor-not-allowed disabled:bg-[var(--surface-page)] disabled:text-[var(--text-muted)]"
          >
            <option value="active">Đang hoạt động</option>
            <option value="inactive">Tạm ngưng</option>
            <option value="suspended">Bị khóa</option>
          </select>
        </div>
      </div>

      <fieldset className="space-y-1.5">
        <legend className="text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
          Vai trò truy cập (có thể chọn nhiều vai trò)
        </legend>
        <div className="flex flex-wrap gap-2.5">
          {ALL_ROLES.map((r) => {
            const lockedAdminSelf = isSelf && r === "admin";
            return (
              <label key={r} className="lms-choice-label rounded-none">
                <input
                  type="checkbox"
                  name={`edit-user-role-${target.id}`}
                  value={r}
                  disabled={lockedAdminSelf}
                  checked={roles.includes(r)}
                  onChange={() => toggleRole(r)}
                />
                <span className="text-sm font-medium text-[var(--text-primary)]">
                  {getRoleLabelVi(r)}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-4">
        <button
          type="button"
          onClick={onClose}
          className={buttonVariants({ variant: "secondary", size: "md" })}
        >
          Hủy
        </button>
        <button
          type="submit"
          disabled={mutation.isPending}
          className={buttonVariants({ variant: "primary", size: "md" })}
        >
          {mutation.isPending ? "Đang lưu..." : "Lưu thay đổi"}
        </button>
      </div>
    </form>
  );
}

function ResetUserPasswordForm({
  target,
  onClose,
  onSuccess,
}: {
  target: AuthUser;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [newPassword, setNewPassword] = useState("");
  const [requirePasswordChange, setRequirePasswordChange] = useState(true);
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [result, setResult] = useState<AdminResetPasswordResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const targetRoles = getEffectiveUserRoles(target);
  const roleSummary = getTargetRoleSummary(target);
  const roleSummaryLower = roleSummary.toLowerCase();
  const isTeacherTarget = targetRoles.includes("teacher") && !targetRoles.includes("student");

  const mutation = useMutation({
    mutationFn: (payload: {
      newPassword?: string;
      requirePasswordChange?: boolean;
      reason?: string;
    }) => usersApi.resetUserPassword(target.id, payload),
    onSuccess: async (data) => {
      setResult(data);
      await queryClient.invalidateQueries({ queryKey: adminKeys.usersRoot });
      onSuccess(
        `Đã cấp mật khẩu mới cho ${roleSummaryLower} "${target.fullName}" (${target.email}).`,
      );
    },
  });

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = AdminResetPasswordFormSchema.safeParse({
      newPassword,
      requirePasswordChange,
      reason,
    });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? "Thông tin cấp lại mật khẩu chưa hợp lệ.");
      return;
    }
    setFieldError(null);
    const trimmedPw = parsed.data.newPassword.trim();
    const trimmedReason = parsed.data.reason?.trim();
    mutation.mutate({
      ...(trimmedPw ? { newPassword: trimmedPw } : {}),
      requirePasswordChange: parsed.data.requirePasswordChange,
      ...(trimmedReason ? { reason: trimmedReason } : {}),
    });
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard?.writeText(result.temporaryPassword);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  if (result) {
    return (
      <div className="space-y-3">
        <div
          role="status"
          className="rounded-none border border-[var(--semantic-warn)]/35 bg-[var(--semantic-warn-bg)] px-3 py-2 text-xs font-medium text-[var(--semantic-warn)] sm:text-sm"
        >
          Chỉ hiển thị 1 lần — hãy sao chép và gửi cho {roleSummaryLower}. Toàn bộ phiên đăng nhập
          cũ đã bị thu hồi.
        </div>

        <div>
          <label htmlFor="temp-password-box" className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
            Mật khẩu tạm thời
          </label>
          <div className="mt-1 flex items-center gap-2">
            <input
              id="temp-password-box"
              type="text"
              readOnly
              value={result.temporaryPassword}
              className="lms-input rounded-none font-mono font-semibold"
            />
            <button
              type="button"
              onClick={() => void handleCopy()}
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-[var(--semantic-pass)]" aria-hidden={true} />
                  Đã sao chép
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden={true} />
                  Sao chép
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            onClick={onClose}
            className={buttonVariants({ variant: "primary", size: "sm" })}
          >
            Đóng
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3">
      {fieldError ? (
        <div role="alert" className="rounded-none border border-[var(--semantic-error)]/35 bg-[var(--semantic-error-bg)] px-3 py-2 text-xs font-medium text-[var(--semantic-error)] sm:text-sm">
          {fieldError}
        </div>
      ) : null}

      {mutation.isError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-none border border-[var(--semantic-error)]/35 bg-[var(--semantic-error-bg)] px-3 py-2 text-xs font-medium text-[var(--semantic-error)] sm:text-sm"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{getFriendlyErrorMessage(mutation.error)}</span>
        </div>
      ) : null}

      <div className="space-y-0.5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3 py-2 text-xs text-[var(--text-secondary)]">
        <p>
          {roleSummary}: <strong className="text-[var(--text-primary)]">{target.fullName}</strong> ({target.email})
        </p>
        <p>
          Thao tác này sẽ thu hồi toàn bộ phiên đăng nhập hiện tại của {roleSummaryLower} và ghi nhật ký kiểm
          toán (không lưu mật khẩu).
        </p>
      </div>

      <div>
        <label htmlFor="reset-user-pw" className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
          Mật khẩu mới tùy chọn (để trống để tự sinh)
        </label>
        <input
          id="reset-user-pw"
          type="text"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder="Để trống để hệ thống tự sinh mật khẩu an toàn..."
          className="lms-input mt-1 rounded-none"
        />
      </div>

      <div>
        <label htmlFor="reset-user-reason" className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
          Lý do cấp lại mật khẩu (tùy chọn)
        </label>
        <input
          id="reset-user-reason"
          type="text"
          maxLength={300}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={
            isTeacherTarget
              ? "Ví dụ: Giảng viên báo quên mật khẩu..."
              : "Ví dụ: Học viên báo quên mật khẩu..."
          }
          className="lms-input mt-1 rounded-none"
        />
      </div>

      <label className="lms-choice-label rounded-none">
        <input
          type="checkbox"
          checked={requirePasswordChange}
          onChange={(e) => setRequirePasswordChange(e.target.checked)}
        />
        <span className="text-sm font-medium text-[var(--text-primary)]">
          Yêu cầu {roleSummaryLower} đổi mật khẩu ở lần đăng nhập kế tiếp
        </span>
      </label>

      <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
        <button
          type="button"
          onClick={onClose}
          className={buttonVariants({ variant: "secondary", size: "sm" })}
        >
          Hủy
        </button>
        <button
          type="submit"
          disabled={mutation.isPending}
          className={buttonVariants({ variant: "primary", size: "sm" })}
        >
          <KeyRound className="h-3.5 w-3.5" aria-hidden={true} />
          {mutation.isPending ? "Đang cấp lại..." : "Xác nhận cấp lại mật khẩu"}
        </button>
      </div>
    </form>
  );
}

export default function AdminUsersPage() {
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [createNonce, setCreateNonce] = useState(0);
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [resettingUser, setResettingUser] = useState<AuthUser | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const trimmedSearch = searchTerm.trim();

  const query = useQuery({
    queryKey: adminKeys.users(roleFilter, statusFilter, trimmedSearch, page),
    queryFn: () =>
      usersApi.list({
        role: roleFilter === "all" ? undefined : roleFilter,
        status: statusFilter === "all" ? undefined : statusFilter,
        search: trimmedSearch || undefined,
        page,
        limit: 15,
      }),
    placeholderData: keepPreviousData,
  });

  const users = query.data?.items ?? [];

  const columns: DataTableColumn<AuthUser>[] = [
    {
      key: "fullName",
      header: "Người dùng",
      renderCell: (row) => (
        <div className="leading-tight">
          <p className="text-sm font-semibold text-[var(--text-primary)]">{row.fullName}</p>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">{row.email}</p>
        </div>
      ),
    },
    {
      key: "roles",
      header: "Vai trò",
      renderCell: (row) => (
        <div className="flex flex-wrap gap-1">
          {(row.roles ?? ((row as { role?: UserRole }).role ? [(row as { role?: UserRole }).role!] : [])).map((r) => (
            <MetaTag key={r} variant="neutral">
              {getRoleLabelVi(r)}
            </MetaTag>
          ))}
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      renderCell: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: "timezone",
      header: "Múi giờ",
      renderCell: (row) => <span className="text-xs text-[var(--text-secondary)]">{row.timezone}</span>,
    },
    {
      key: "actions",
      header: "Thao tác",
      align: "end",
      renderCell: (row) => {
        const rowRoles = getEffectiveUserRoles(row);
        const canResetPassword =
          !rowRoles.includes("admin") &&
          (rowRoles.includes("student") || rowRoles.includes("teacher"));
        return (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {canResetPassword ? (
              <button
                type="button"
                onClick={() => setResettingUser(row)}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden={true} />
                Cấp mật khẩu mới
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setEditingUser(row)}
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden={true} />
              Sửa quyền / Trạng thái
            </button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Quản lý"
        title="tài khoản & Phân quyền"
        subtitle="Cấp phát tài khoản, phân quyền RBAC và trạng thái truy cập."
        actions={
          <button
            type="button"
            onClick={() => {
              setCreateNonce((n) => n + 1);
              setCreateOpen(true);
            }}
            className={buttonVariants({ variant: "primary", size: "md" })}
          >
            <UserPlus className="h-4 w-4" aria-hidden={true} />
            Tạo tài khoản mới
          </button>
        }
      />

      {feedback ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-none border border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)] px-4 py-3 text-sm font-medium text-[var(--semantic-pass)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{feedback}</span>
        </div>
      ) : null}

      <Toolbar>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Lọc theo vai trò"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="lms-input h-11 w-full text-sm sm:w-40"
          >
            <option value="all">Tất cả vai trò</option>
            <option value="student">Học viên</option>
            <option value="teacher">Giảng viên</option>
            <option value="admin">Quản trị viên</option>
          </select>

          <select
            aria-label="Lọc theo trạng thái tài khoản"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="lms-input h-11 w-full text-sm sm:w-44"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="active">Đang hoạt động</option>
            <option value="inactive">Tạm ngưng</option>
            <option value="suspended">Bị khóa</option>
          </select>
        </div>

        <SearchInput
          id="admin-user-search"
          label="Tìm tài khoản theo tên hoặc email"
          placeholder="Tìm theo tên hoặc email..."
          value={searchTerm}
          onChange={(next) => {
            setSearchTerm(next);
            setPage(1);
          }}
        />
      </Toolbar>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        loadingLabel="Đang tải danh sách tài khoản..."
      >
        <DataTable
          caption={`Danh sách tài khoản (${query.data?.total ?? users.length})`}
          columns={columns}
          rows={users}
          getRowKey={(row) => row.id}
          emptyTitle="Không tìm thấy tài khoản nào"
          emptyDescription="Thay đổi bộ lọc tìm kiếm hoặc tạo tài khoản mới."
        />

        {query.data ? (
          <Pagination
            page={query.data.page}
            totalPages={query.data.totalPages}
            totalItems={query.data.total}
            onPageChange={setPage}
          />
        ) : null}
      </QueryState>

      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tạo tài khoản người dùng mới"
      >
        <CreateUserForm
          key={createNonce}
          onClose={() => setCreateOpen(false)}
          onSuccess={setFeedback}
        />
      </ModalDialog>

      <ModalDialog
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title="Chỉnh sửa vai trò & trạng thái"
      >
        {editingUser ? (
          <EditUserForm
            key={editingUser.id}
            target={editingUser}
            onClose={() => setEditingUser(null)}
            onSuccess={setFeedback}
          />
        ) : null}
      </ModalDialog>

      <ModalDialog
        open={Boolean(resettingUser)}
        onClose={() => setResettingUser(null)}
        title={
          resettingUser
            ? `Cấp mật khẩu mới cho ${getTargetRoleSummary(resettingUser).toLowerCase()}`
            : "Cấp mật khẩu mới"
        }
      >
        {resettingUser ? (
          <ResetUserPasswordForm
            key={resettingUser.id}
            target={resettingUser}
            onClose={() => setResettingUser(null)}
            onSuccess={setFeedback}
          />
        ) : null}
      </ModalDialog>
    </div>
  );
}
