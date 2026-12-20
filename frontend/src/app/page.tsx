"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { ArrowRight } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { RiseMonogramBadge } from "@/components/auth/monogram-login-stage";
import { getDefaultHomeForUser, sanitizeNextPath } from "@/lib/auth/roles";

export default function HomePage() {
  const { status, user, recovery } = useAuth();
  const router = useRouter();

  const targetHref =
    status === "authenticated" && user
      ? user.mustChangePassword
        ? "/change-password"
        : getDefaultHomeForUser(user.roles)
      : "/login";

  useEffect(() => {
    if (status === "authenticated" && user) {
      const rawNext =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("next")
          : null;
      const safeNext = sanitizeNextPath(rawNext, user.roles);
      if (user.mustChangePassword) {
        const changePwHref =
          safeNext && safeNext !== "/change-password"
            ? `/change-password?next=${encodeURIComponent(safeNext)}`
            : "/change-password";
        router.replace(changePwHref);
      } else {
        router.replace(safeNext ?? getDefaultHomeForUser(user.roles));
      }
    } else if (status === "unauthenticated" || recovery) {
      router.replace("/login");
    }
  }, [status, user, router, recovery]);

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#0B0B0F] px-4 text-[#F6F3F4]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -bottom-16 h-72 w-[30rem] bg-[#4B32D6]/90"
        style={{ clipPath: "polygon(34% 0, 100% 0, 66% 100%, 0% 100%)" }}
      />

      <main
        id="main-content"
        data-enter
        className="relative z-10 w-full max-w-md border border-white/10 bg-[#14131B] p-8 text-left"
        style={{ clipPath: "polygon(0 0, 100% 0, 100% calc(100% - 28px), calc(100% - 28px) 100%, 0 100%)" }}
      >
        <div className="space-y-3">
          <RiseMonogramBadge className="h-11 text-[#F6F3F4]" />
          <p className="text-xs font-light tracking-[0.16em] text-[#A998FF]">
            Rise Beyond Limits.
          </p>
        </div>

        <p className="mt-6 text-sm leading-relaxed text-[#C9C7D1]">
          {status === "loading"
            ? "Đang kiểm tra phiên đăng nhập..."
            : "Đang chuyển hướng đến không gian RISE IELTS..."}
        </p>

        <div className="relative mt-4 h-1 w-full overflow-hidden bg-white/10" aria-hidden="true">
          <div className="opt2-loadline h-full w-2/5 bg-[#A797FF]" />
        </div>

        <div className="mt-7">
          <Link href={targetHref} className="opt2-btn">
            <span>{user ? "Vào không gian làm việc" : "Đến trang đăng nhập"}</span>
            <ArrowRight className="h-5 w-5" aria-hidden={true} />
          </Link>
        </div>
      </main>
    </div>
  );
}
