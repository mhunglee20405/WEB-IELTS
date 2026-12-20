"use client";

import { RiseLogo } from "@/components/ui/rise-logo";

import { PublicPage } from "@/components/layout/public-page";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Lock,
  Mail,
  User,
  Phone,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
} from "lucide-react";
import { systemApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { buttonVariants, QueryState } from "@/components/ui";

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d\s]).{8,128}$/;

export default function SetupPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const statusQuery = useQuery({
    queryKey: ["system", "setup-status"],
    queryFn: () => systemApi.getSetupStatus(),
  });

  const bootstrapMutation = useMutation({
    mutationFn: systemApi.bootstrapAdmin,
    onSuccess: async (data) => {
      setSuccessMessage(data.message || "Khởi tạo Quản trị viên thành công!");
      await queryClient.invalidateQueries({ queryKey: ["system", "setup-status"] });
    },
  });

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setValidationError(null);

    if (!fullName.trim() || fullName.trim().length < 2) {
      setValidationError("Họ và tên Quản trị viên phải có ít nhất 2 ký tự.");
      return;
    }

    if (!email.trim() || !email.includes("@")) {
      setValidationError("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }

    if (!PASSWORD_REGEX.test(password)) {
      setValidationError(
        "Mật khẩu phải có ít nhất 8 ký tự, gồm chữ hoa, chữ thường, chữ số và ít nhất một ký tự đặc biệt (@$!%*?&#^_-).",
      );
      return;
    }

    if (password !== confirmPassword) {
      setValidationError("Mật khẩu xác nhận không khớp.");
      return;
    }

    if (!setupToken.trim()) {
      setValidationError("Vui lòng nhập Mã thiết lập (Setup Token) từ tệp .bootstrap-token trên máy chủ.");
      return;
    }

    bootstrapMutation.mutate({
      fullName: fullName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim() || undefined,
      password,
      setupToken: setupToken.trim(),
    });
  };

  const isAlreadyInitialized = statusQuery.data?.isInitialized;

  return (
    <PublicPage>
      <main id="main-content" className="flex min-h-[calc(100dvh-4rem)] flex-col items-center justify-center bg-[#F5F5F5] px-4 py-12 sm:px-6 lg:px-8 dark:bg-black">
        <div className="w-full max-w-md space-y-6">
          <div className="text-center">
            <RiseLogo variant="full-slogan" className="mx-auto max-w-[280px]" />
            <h1 className="mt-5 text-[28px] font-semibold tracking-tight text-[#17161C] dark:text-[#F5F5F5]">
              Khởi tạo Hệ thống
            </h1>
            <p className="mt-2 text-sm text-[#66636F] dark:text-[#A39FB0]">
              Thiết lập tài khoản Quản trị viên Tối cao (Super Admin) đầu tiên cho RISE IELTS.
            </p>
          </div>

          <QueryState
            isLoading={statusQuery.isLoading}
            isError={statusQuery.isError}
            error={statusQuery.error}
            onRetry={() => void statusQuery.refetch()}
            loadingLabel="Đang kiểm tra trạng thái hệ thống..."
          >
            {successMessage ? (
              <div className="lms-card space-y-4 p-8 text-center">
                <div className="rise-chamfer-sm mx-auto flex h-12 w-12 items-center justify-center bg-[#E3F3EC] text-[#0B6E4F] dark:bg-[#0E2E24] dark:text-[#5FD3A6]">
                  <CheckCircle2 className="h-6 w-6" aria-hidden={true} />
                </div>
                <h2 className="text-lg font-bold text-[#17161C] dark:text-[#F5F5F5]">Khởi tạo Thành công!</h2>
                <p className="text-sm text-[#47454F] dark:text-[#C9C7D1]">{successMessage}</p>
                <p className="font-mono text-xs text-[#66636F] dark:text-[#A39FB0]">Tài khoản: {email}</p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => router.push("/login")}
                    className={buttonVariants({ variant: "primary", size: "md", fullWidth: true })}
                  >
                    Đăng nhập với Quản trị viên mới
                    <ArrowRight className="h-4 w-4" aria-hidden={true} />
                  </button>
                </div>
              </div>
            ) : isAlreadyInitialized ? (
              <div className="lms-card space-y-4 p-8 text-center">
                <div className="rise-chamfer-sm mx-auto flex h-12 w-12 items-center justify-center bg-[#E3F3EC] text-[#0B6E4F] dark:bg-[#0E2E24] dark:text-[#5FD3A6]">
                  <CheckCircle2 className="h-6 w-6" aria-hidden={true} />
                </div>
                <h2 className="text-lg font-bold text-[#17161C] dark:text-[#F5F5F5]">Hệ thống đã được khởi tạo</h2>
                <p className="text-sm text-[#47454F] dark:text-[#C9C7D1]">
                  Hệ thống đã có quản trị viên. Để đảm bảo an toàn, cổng thiết lập ban đầu đã được đóng vĩnh viễn.
                </p>
                <div className="pt-2">
                  <Link
                    href="/login"
                    className={buttonVariants({ variant: "primary", size: "md", fullWidth: true })}
                  >
                    Đi tới trang Đăng nhập
                    <ArrowRight className="h-4 w-4" aria-hidden={true} />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="lms-card p-8">
                <form onSubmit={handleSubmit} className="space-y-4">
                  {validationError ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] p-3.5 text-xs font-medium text-[#B3261E] dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
                      <span>{validationError}</span>
                    </div>
                  ) : null}

                  {bootstrapMutation.isError ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] p-3.5 text-xs font-medium text-[#B3261E] dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
                      <span>{getFriendlyErrorMessage(bootstrapMutation.error)}</span>
                    </div>
                  ) : null}

                  <div>
                    <label htmlFor="setup-fullname" className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]">
                      Họ và tên Quản trị viên <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
                    </label>
                    <div className="relative mt-1.5">
                      <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" aria-hidden={true} />
                      <input
                        id="setup-fullname"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Nguyễn Văn Quản Trị"
                        className="lms-input h-11 w-full pl-10 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="setup-email" className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]">
                      Địa chỉ Email Quản trị viên <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
                    </label>
                    <div className="relative mt-1.5">
                      <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" aria-hidden={true} />
                      <input
                        id="setup-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="admin@yourdomain.com"
                        className="lms-input h-11 w-full pl-10 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="setup-phone" className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]">
                      Số điện thoại liên hệ
                    </label>
                    <div className="relative mt-1.5">
                      <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" aria-hidden={true} />
                      <input
                        id="setup-phone"
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="0901234567"
                        className="lms-input h-11 w-full pl-10 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="setup-password" className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]">
                      Mật khẩu quản trị <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
                    </label>
                    <div className="relative mt-1.5">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" aria-hidden={true} />
                      <input
                        id="setup-password"
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="lms-input h-11 w-full pl-10 text-sm"
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-[#66636F] dark:text-[#A39FB0]">
                      Tối thiểu 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="setup-confirm-password" className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]">
                      Xác nhận mật khẩu <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
                    </label>
                    <div className="relative mt-1.5">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" aria-hidden={true} />
                      <input
                        id="setup-confirm-password"
                        type="password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="lms-input h-11 w-full pl-10 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="setup-token" className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]">
                      Mã thiết lập (Setup Token) <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
                    </label>
                    <div className="relative mt-1.5">
                      <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" aria-hidden={true} />
                      <input
                        id="setup-token"
                        type="password"
                        required
                        value={setupToken}
                        onChange={(e) => setSetupToken(e.target.value)}
                        placeholder="Nhập mã từ tệp .bootstrap-token trên máy chủ"
                        className="lms-input h-11 w-full pl-10 text-sm"
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-[#66636F] dark:text-[#A39FB0]">
                      Mã kích hoạt một lần được tạo tự động trong tệp <code className="rounded-[2px] bg-[#F5F5F5] px-1 py-0.5 font-mono text-[10px] text-[#17161C] dark:bg-[#22202B] dark:text-[#E2E0E8]">.bootstrap-token</code> hoặc biến môi trường <code className="rounded-[2px] bg-[#F5F5F5] px-1 py-0.5 font-mono text-[10px] text-[#17161C] dark:bg-[#22202B] dark:text-[#E2E0E8]">SETUP_TOKEN</code>.
                    </p>
                  </div>

                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={bootstrapMutation.isPending}
                      className={buttonVariants({ variant: "primary", size: "md", fullWidth: true })}
                    >
                      {bootstrapMutation.isPending ? "Đang thiết lập..." : "Khởi tạo Quản trị viên"}
                      <ArrowRight className="h-4 w-4" aria-hidden={true} />
                    </button>
                  </div>

                  <div className="pt-2 text-center">
                    <Link href="/login" className="rise-link text-xs font-semibold text-[#5538EE] dark:text-[#A998FF]">
                      Quay lại trang Đăng nhập
                    </Link>
                  </div>
                </form>
              </div>
            )}
          </QueryState>
        </div>
      </main>
    </PublicPage>
  );
}
