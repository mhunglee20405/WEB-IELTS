"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { getDefaultHomeForUser, sanitizeNextPath } from "@/lib/auth/roles";

export default function HomePage() {
  const { status, user, recovery } = useAuth();
  const router = useRouter();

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
      return;
    }

    if (status === "unauthenticated" || recovery) {
      router.replace("/login");
    }
  }, [status, user, recovery, router]);

  return (
    <main
      id="main-content"
      className="flex min-h-dvh w-full items-center justify-center bg-[#0B0B0F] text-[#F6F3F4]"
    >
      <span className="sr-only">Đang chuyển đến trang đăng nhập RISE IELTS...</span>
    </main>
  );
}
