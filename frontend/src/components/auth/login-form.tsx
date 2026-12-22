"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useForm } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import { z } from "@/lib/zod";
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
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [loginSuccess, setLoginSuccess] = useState(false);
  const [errorSeq, setErrorSeq] = useState(0);
  const [serverError, setServerError] = useState<{
    message: string;
    requestId?: string;
  } | null>(null);

  const emailElRef = useRef<HTMLInputElement | null>(null);
  const userInteractedRef = useRef(false);

  const setupStatusQuery = useQuery({
    queryKey: ["system", "setup-status"],
    queryFn: () => systemApi.getSetupStatus(),
    staleTime: 60_000,
    retry: false,
  });
  const isUninitialized = setupStatusQuery.data && !setupStatusQuery.data.isInitialized;

  const loginTitleId = useId();
  const toggleWarningId = useId();

  // 1:1 Option2.dc.html post-choreography auto-focus (2950ms) when user has not interacted yet
  useEffect(() => {
    const markInteracted = () => {
      userInteractedRef.current = true;
    };
    window.addEventListener("pointerdown", markInteracted, { passive: true });
    window.addEventListener("keydown", markInteracted, { passive: true });

    const timer = window.setTimeout(() => {
      const active = document.activeElement;
      if (
        !userInteractedRef.current &&
        emailElRef.current &&
        (!active || active === document.body)
      ) {
        emailElRef.current.focus({ preventScroll: true });
      }
    }, 2950);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", markInteracted);
      window.removeEventListener("keydown", markInteracted);
    };
  }, []);

  useEffect(() => {
    if (status === "authenticated" && user) {
      const safeNext = sanitizeNextPath(nextParam, user.roles);
      if (user.mustChangePassword) {
        const changePwHref =
          safeNext && safeNext !== "/change-password"
            ? `/change-password?next=${encodeURIComponent(safeNext)}`
            : "/change-password";
        router.replace(changePwHref);
        return;
      }
      router.replace(safeNext ?? getDefaultHomeForUser(user.roles));
    }
  }, [status, user, nextParam, router]);

  const loginForm = useForm<LoginValues>({
    resolver: zodResolver(LoginFormSchema),
    mode: "onBlur",
    reValidateMode: "onChange",
    defaultValues: { email: "", password: "" },
  });

  const emailRegister = loginForm.register("email");

  const handleLoginSubmit = async (values: LoginValues) => {
    setServerError(null);
    try {
      const signedInUser = await login(values);
      setLoginSuccess(true);
      const safeNext = sanitizeNextPath(nextParam, signedInUser.roles);
      if (signedInUser.mustChangePassword) {
        const changePwHref =
          safeNext && safeNext !== "/change-password"
            ? `/change-password?next=${encodeURIComponent(safeNext)}`
            : "/change-password";
        router.replace(changePwHref);
        return;
      }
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

  const handlePasswordKeyUp = (event: KeyboardEvent<HTMLInputElement>) => {
    if (typeof event.getModifierState === "function") {
      const nextCaps = event.getModifierState("CapsLock");
      if (nextCaps !== capsLockOn) {
        setCapsLockOn(nextCaps);
      }
    }
  };

  const emailError = loginForm.formState.errors.email;
  const passwordError = loginForm.formState.errors.password;
  const isSubmitting = loginForm.formState.isSubmitting;

  const titleText = loginSuccess ? "Chào mừng bạn" : "Đăng nhập";
  const subtitleText = loginSuccess
    ? "Đăng nhập thành công."
    : "Chào mừng bạn quay lại. Tiếp tục lộ trình IELTS của mình.";

  return (
    <div className="flex w-full flex-col gap-8 text-[#0B0B0F]">
      {/* Option 2 Monogram Header: Slanted Iris Accent + 40px SemiBold Title */}
      <div className="opt2-in opt2-in-1 flex flex-col gap-3">
        <span
          aria-hidden="true"
          className="h-2 w-10 bg-[#4B32D6]"
          style={{ clipPath: "polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%)" }}
        />
        <h1
          id={loginTitleId}
          className="mt-2 text-[36px] leading-[1.15] font-semibold tracking-[-0.025em] text-[#0B0B0F] sm:text-[40px]"
        >
          {titleText}
        </h1>
        <p className="m-0 text-[15px] leading-[1.6] text-[#55526A]">{subtitleText}</p>
      </div>

      {isUninitialized && !loginSuccess ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 border border-[#4B32D6]/25 bg-[#ECE9FD] p-3.5 text-xs text-[#3A22C4]"
        >
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <div className="flex-1 space-y-1">
            <p className="font-semibold">Hệ thống chưa có Quản trị viên ban đầu</p>
            <p className="text-[#47454F]">
              Đây là cài đặt mới. Vui lòng thiết lập tài khoản Quản trị viên Tối cao để bắt đầu vận hành.
            </p>
            <Link
              href="/setup"
              className="inline-flex items-center gap-1 pt-0.5 font-semibold text-[#4B32D6] underline underline-offset-4"
            >
              Khởi tạo Quản trị viên ngay →
            </Link>
          </div>
        </div>
      ) : null}

      {serverError && !loginSuccess ? (
        <div
          key={errorSeq}
          role="alert"
          className="lms-shake flex items-start gap-2.5 border border-[#B3202F]/30 bg-[#FCE9E7] p-3.5 text-sm text-[#B3202F]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <div className="space-y-0.5">
            <p className="font-medium">{serverError.message}</p>
          </div>
        </div>
      ) : null}

      {loginSuccess ? (
        <div
          role="status"
          className="relative flex flex-col gap-4 overflow-hidden bg-[#0B0B0F] p-6 text-white"
          style={{
            clipPath:
              "polygon(0 0, 100% 0, 100% calc(100% - 18px), calc(100% - 18px) 100%, 0 100%)",
          }}
        >
          <p className="m-0 text-[15px] leading-[1.6]">Đang mở lớp học của bạn…</p>
          <span
            aria-hidden="true"
            className="opt2-loadline absolute bottom-0 left-0 h-[3px] w-[40%] bg-[#A797FF]"
          />
        </div>
      ) : (
        <form
          method="post"
          aria-labelledby={loginTitleId}
          noValidate
          onSubmit={loginForm.handleSubmit(handleLoginSubmit)}
          className="flex flex-col gap-5"
        >
          <div className="opt2-in opt2-in-2 flex flex-col gap-2">
            <label htmlFor="email" className="text-sm font-semibold text-[#0B0B0F]">
              Email đăng nhập
            </label>
            <input
              id="email"
              type="email"
              placeholder="tenban@gmail.com"
              autoComplete="username"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              enterKeyHint="next"
              required
              aria-invalid={emailError ? "true" : "false"}
              aria-describedby={emailError ? "email-hint email-error" : "email-hint"}
              className="opt2-field"
              {...emailRegister}
              ref={(el) => {
                emailRegister.ref(el);
                emailElRef.current = el;
              }}
            />
            <span id="email-hint" className="sr-only">
              Nhập địa chỉ email tài khoản học tập hoặc giảng dạy của bạn.
            </span>
            {emailError ? (
              <p id="email-error" className="m-0 text-[13px] leading-[1.4] text-[#B3202F]">
                <span aria-hidden="true">Lỗi: </span>
                {emailError.message}
              </p>
            ) : null}
          </div>

          <div className="opt2-in opt2-in-3 flex flex-col gap-2">
            <label htmlFor="password" className="text-sm font-semibold text-[#0B0B0F]">
              Mật khẩu
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                placeholder="Nhập mật khẩu"
                autoComplete="current-password"
                enterKeyHint="done"
                required
                minLength={6}
                onKeyUp={handlePasswordKeyUp}
                aria-invalid={passwordError ? "true" : "false"}
                aria-describedby={
                  passwordError ? "password-hint password-error" : "password-hint"
                }
                className="opt2-field pr-[72px]"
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
                className="opt2-eye absolute top-1.5 right-1.5 inline-flex h-11 min-w-[52px] cursor-pointer items-center justify-center border-0 bg-transparent text-[13px] font-semibold text-[#55526A] transition-colors hover:text-[#0B0B0F]"
              >
                {showPassword ? "Ẩn" : "Hiện"}
              </button>
              <span id={toggleWarningId} className="visually-hidden">
                Lưu ý: bật hiển thị sẽ hiện rõ mật khẩu trên màn hình.
              </span>
            </div>
            {passwordError ? (
              <p id="password-error" className="m-0 text-[13px] leading-[1.4] text-[#B3202F]">
                <span aria-hidden="true">Lỗi: </span>
                {passwordError.message}
              </p>
            ) : null}
            {capsLockOn ? (
              <p role="status" className="m-0 text-[13px] text-[#55526A]">
                Caps Lock đang bật.
              </p>
            ) : null}
          </div>

          <div className="opt2-in opt2-in-4 pt-1">
            <button
              type="submit"
              disabled={isSubmitting}
              aria-busy={isSubmitting ? "true" : "false"}
              className="opt2-btn"
            >
              <span>{isSubmitting ? "Đang đăng nhập…" : "Đăng nhập"}</span>
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <path d="M4 12h16M14 6l6 6-6 6" />
              </svg>
              {isSubmitting ? (
                <span
                  aria-hidden="true"
                  className="opt2-loadline absolute bottom-0 left-0 h-[3px] w-[40%] bg-[#A797FF]"
                />
              ) : null}
            </button>
          </div>
        </form>
      )}

      {/* Footer note matching Option 2 visual baseline */}
      <div className="opt2-in opt2-in-5 border-t border-[#D9D5DD] pt-5 text-sm leading-[1.7] text-[#55526A]">
        <p className="m-0 text-xs">
          Tài khoản học viên &amp; giảng viên được cấp bởi quản trị hệ thống RISE IELTS.
        </p>
      </div>

      {isMockApiMode() && !loginSuccess ? (
        <aside
          aria-label="Tài khoản thử nghiệm chế độ Mock"
          className="opt2-in opt2-in-6 border border-[#D9D5DD] bg-[#FFFFFF] p-4 text-xs"
        >
          <p className="mb-2 text-xs font-medium text-[#55526A]">
            Chế độ thử nghiệm — chọn nhanh vai trò:
          </p>
          <div className="flex flex-wrap gap-2">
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
                className="inline-flex min-h-9 items-center border border-[#C9C7D1] bg-[#F6F3F4] px-2.5 py-1 font-medium text-[#0B0B0F] hover:border-[#4B32D6] hover:bg-[#ECE9FD] hover:text-[#4B32D6]"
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
