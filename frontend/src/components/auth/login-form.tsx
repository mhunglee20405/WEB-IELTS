"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { useForm } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, getFriendlyErrorMessage } from "@/lib/api/error";
import { systemApi } from "@/lib/api/endpoints";
import { LoginFormSchema } from "@/lib/api/schemas";
import { getDefaultHomeForUser, sanitizeNextPath } from "@/lib/auth/roles";
import { isMockApiMode } from "@/lib/env";
import { useAuth } from "./auth-provider";

type LoginValues = z.infer<typeof LoginFormSchema>;

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = searchParams.get("next");
  const { status, user, login } = useAuth();

  const [showPassword, setShowPassword] = useState(false);
  const [errorSeq, setErrorSeq] = useState(0);
  const [serverError, setServerError] = useState<{
    message: string;
    requestId?: string;
  } | null>(null);

  const setupStatusQuery = useQuery({
    queryKey: ["system", "setup-status"],
    queryFn: () => systemApi.getSetupStatus(),
    staleTime: 60_000,
    retry: false,
  });
  const isUninitialized = setupStatusQuery.data && !setupStatusQuery.data.isInitialized;

  const loginTitleId = useId();
  const toggleWarningId = useId();

  useEffect(() => {
    if (status === "authenticated" && user) {
      const safeNext = sanitizeNextPath(nextParam, user.roles);
      router.replace(safeNext ?? getDefaultHomeForUser(user.roles));
    }
  }, [status, user, nextParam, router]);

  const loginForm = useForm<LoginValues>({
    resolver: zodResolver(LoginFormSchema),
    mode: "onBlur",
    reValidateMode: "onChange",
    defaultValues: { email: "", password: "" },
  });

  const handleLoginSubmit = async (values: LoginValues) => {
    setServerError(null);
    try {
      const signedInUser = await login(values);
      const safeNext = sanitizeNextPath(nextParam, signedInUser.roles);
      router.replace(safeNext ?? getDefaultHomeForUser(signedInUser.roles));
    } catch (error) {
      const apiErr = error instanceof ApiError ? error : null;
      const friendly =
        apiErr?.statusCode === 401
          ? "Email hoặc mật khẩu không đúng. Vui lòng kiểm tra lại."
          : getFriendlyErrorMessage(error);
      setErrorSeq((n) => n + 1);
      setServerError({
        message: friendly,
        requestId: apiErr?.requestId,
      });
    }
  };

  const emailError = loginForm.formState.errors.email;
  const passwordError = loginForm.formState.errors.password;

  return (
    <div className="flex w-full flex-1 flex-col items-center justify-center">
      <div className="w-full max-w-md rounded-lg border border-black/10 bg-white p-6 sm:p-8 dark:border-white/12 dark:bg-[#141414]">
        <div className="mb-6 flex items-center gap-3 border-b border-black/10 pb-5 dark:border-white/12">
          <span
            aria-hidden={true}
            className="flex h-10 w-10 shrink-0 items-center justify-center bg-[#CCFF00] text-[#0A0A0A]"
            style={{ clipPath: "polygon(0 0, 100% 0, 86% 100%, 0% 100%)" }}
          >
            <span className="rise-emblem text-lg font-bold">R</span>
          </span>
          <div>
            <p className="text-[11px] font-semibold tracking-[0.15em] text-[#525252] uppercase dark:text-[#A3A3A3]">
              RISE IELTS · PORTAL
            </p>
            <h1 id={loginTitleId} className="text-2xl font-bold tracking-tight text-[#0A0A0A] dark:text-white">
              Đăng nhập hệ thống
            </h1>
          </div>
        </div>

        {isUninitialized ? (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 border border-black bg-[#F5F5F5] p-3.5 text-xs text-black shadow-[inset_3px_0_0_0_#000000] dark:border-white dark:bg-[#141414] dark:text-white"
          >
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
            <div className="flex-1 space-y-1">
              <p className="font-bold">Hệ thống chưa có Quản trị viên ban đầu</p>
              <p>
                Đây là cài đặt mới. Vui lòng thiết lập tài khoản Quản trị viên Tối cao để bắt đầu vận hành.
              </p>
              <Link
                href="/setup"
                className="inline-flex items-center gap-1 pt-0.5 font-bold underline underline-offset-4"
              >
                Khởi tạo Quản trị viên ngay →
              </Link>
            </div>
          </div>
        ) : null}

        {serverError ? (
          <div
            key={errorSeq}
            role="alert"
            className="lms-shake mb-5 flex items-start gap-2.5 border border-black bg-white p-3.5 text-sm text-black shadow-[inset_3px_0_0_0_#DC2626] dark:border-white dark:bg-[#0A0A0A] dark:text-white"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden={true} />
            <div className="space-y-0.5">
              <p className="font-semibold">{serverError.message}</p>
              {serverError.requestId ? (
                <p className="font-mono text-xs">
                  Mã tra cứu: {serverError.requestId}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        <form
          method="post"
          aria-labelledby={loginTitleId}
          noValidate
          onSubmit={loginForm.handleSubmit(handleLoginSubmit)}
          className="space-y-4"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="email" className="text-xs font-semibold tracking-[0.12em] text-black uppercase dark:text-white">
              Email đăng nhập <span aria-hidden="true" className="text-[#DC2626]">*</span>
            </label>
            <input
              id="email"
              type="email"
              placeholder="hocvien@rise-ielts.edu.vn"
              autoComplete="username"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              enterKeyHint="next"
              required
              aria-invalid={emailError ? "true" : "false"}
              aria-describedby={emailError ? "email-hint email-error" : "email-hint"}
              className="lms-input"
              {...loginForm.register("email")}
            />
            <span id="email-hint" className="sr-only">
              Nhập địa chỉ email tài khoản học tập hoặc giảng dạy của bạn.
            </span>
            {emailError ? (
              <p id="email-error" className="text-xs font-semibold text-[#DC2626]">
                <span aria-hidden="true">Lỗi: </span>
                {emailError.message}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="password" className="text-xs font-semibold tracking-[0.12em] text-black uppercase dark:text-white">
              Mật khẩu <span aria-hidden="true" className="text-[#DC2626]">*</span>
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                placeholder="••••••••"
                autoComplete="current-password"
                enterKeyHint="done"
                required
                minLength={6}
                aria-invalid={passwordError ? "true" : "false"}
                aria-describedby={
                  passwordError ? "password-hint password-error" : "password-hint"
                }
                className="lms-input pr-12"
                {...loginForm.register("password")}
              />
              <span id="password-hint" className="sr-only">
                Mật khẩu tối thiểu 6 ký tự.
              </span>
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-pressed={showPassword}
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                aria-describedby={toggleWarningId}
                className="absolute inset-y-1 right-1 inline-flex w-10 items-center justify-center text-black hover:bg-[#EBEBEB] dark:text-white dark:hover:bg-[#171717]"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden={true} />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden={true} />
                )}
              </button>
              <span id={toggleWarningId} className="visually-hidden">
                Lưu ý: bật hiển thị sẽ hiện rõ mật khẩu trên màn hình.
              </span>
            </div>
            {passwordError ? (
              <p id="password-error" className="text-xs font-semibold text-[#DC2626]">
                <span aria-hidden="true">Lỗi: </span>
                {passwordError.message}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={loginForm.formState.isSubmitting}
            className="rise-btn-diagonal mt-2 inline-flex min-h-12 w-full items-center justify-center gap-2 border border-black bg-black px-5 py-2.5 text-sm font-bold tracking-[0.12em] text-white uppercase hover:bg-[#1A1A1A] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white dark:bg-white dark:text-black dark:hover:bg-[#E5E5E5]"
          >
            {loginForm.formState.isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden={true} />
            ) : null}
            <span>
              {loginForm.formState.isSubmitting ? "Đang đăng nhập..." : "Đăng nhập"}
            </span>
            {!loginForm.formState.isSubmitting ? (
              <ArrowRight className="h-4 w-4" aria-hidden={true} />
            ) : null}
          </button>
        </form>
      </div>

      {isMockApiMode() ? (
        <aside
          aria-label="Tài khoản thử nghiệm chế độ Mock"
          className="mt-5 w-full max-w-md rounded-lg border border-black/10 bg-white p-3.5 text-xs text-[#0A0A0A] dark:border-white/12 dark:bg-[#141414] dark:text-white"
        >
          <p className="mb-2 text-[11px] font-semibold tracking-[0.15em] text-[#525252] uppercase dark:text-[#A3A3A3]">
            MOCK DEMO — CHỌN NHANH VAI TRÒ:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: "Học viên", email: "student@ielts.vn" },
              { label: "Giảng viên", email: "teacher@ielts.vn" },
              { label: "Admin + GV", email: "admin@ielts.vn" },
            ].map((demo) => (
              <button
                key={demo.email}
                type="button"
                onClick={() => {
                  loginForm.setValue("email", demo.email, { shouldValidate: true });
                  loginForm.setValue("password", "demo1234", { shouldValidate: true });
                }}
                className="inline-flex min-h-8 items-center border border-black bg-[#F5F5F5] px-2.5 py-1 font-semibold text-black hover:bg-black hover:text-white dark:border-white dark:bg-[#141414] dark:text-white dark:hover:bg-white dark:hover:text-black"
              >
                {demo.label} ({demo.email})
              </button>
            ))}
          </div>
        </aside>
      ) : null}
    </div>
  );
}
