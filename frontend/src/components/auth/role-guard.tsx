"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { UserRole } from "@/lib/api/types";
import { canAccessRoles } from "@/lib/auth/roles";
import { useAuth } from "./auth-provider";

export interface RoleGuardProps {
  allowedRoles: UserRole[];
  children: ReactNode;
}

/**
 * Blocks unauthenticated sessions, mandatory one-time password resets, and mismatched role portals
 * before mounting protected feature components or triggering their queries.
 */
export function RoleGuard({ allowedRoles, children }: RoleGuardProps) {
  const { status, user, recovery, logout, isLoggingOut = false } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const isAuthorized =
    status === "authenticated" &&
    user !== null &&
    user.status === "active" &&
    canAccessRoles(user.roles, allowedRoles);

  const mustForcePasswordChange =
    status === "authenticated" &&
    user !== null &&
    user.status === "active" &&
    user.mustChangePassword === true &&
    pathname !== "/change-password";

  useEffect(() => {
    if (status === "unauthenticated") {
      if (isLoggingOut) {
        return;
      }
      const search = typeof window !== "undefined" ? window.location.search : "";
      const fullTarget = pathname ? `${pathname}${search}` : "";
      const nextQuery = fullTarget ? `?next=${encodeURIComponent(fullTarget)}` : "";
      router.replace(`/login${nextQuery}`);
      return;
    }

    if (mustForcePasswordChange) {
      router.replace("/change-password");
      return;
    }

    if (status === "authenticated" && !isAuthorized) {
      router.replace("/unauthorized");
    }
  }, [status, isAuthorized, isLoggingOut, mustForcePasswordChange, pathname, router]);

  if (status === "loading" && recovery) {
    return (
      <main id="main-content" className="flex min-h-dvh items-center justify-center bg-[var(--surface-muted)] p-4">
        <section className="w-full max-w-md space-y-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)]">
          <div role="alert">
            <h1 className="text-xl font-semibold">Tạm thời chưa thể xác thực phiên làm việc</h1>
          </div>
          <p>Hãy kiểm tra kết nối và thử lại. Bạn cũng có thể đăng nhập bằng tài khoản khác.</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Button variant="primary" disabled={recovery.waitSeconds > 0 || isLoggingOut} onClick={recovery.retry}>
              {recovery.waitSeconds > 0 ? "Thử lại sau " + recovery.waitSeconds + " giây" : "Thử lại"}
            </Button>
            <Button loading={isLoggingOut} onClick={() => void logout()}>Đăng nhập lại</Button>
          </div>
        </section>
      </main>
    );
  }

  if (status === "loading" || !isAuthorized || mustForcePasswordChange) {
    return (
      <main
        id="main-content"
        aria-busy="true"
        className="flex min-h-screen items-center justify-center bg-zinc-50 p-6 dark:bg-zinc-950"
      >
        <div className="w-full max-w-md space-y-3 rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
          <span className="sr-only">Đang xác thực phiên làm việc...</span>
          <div className="h-5 w-40 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" aria-hidden={true} />
          <div className="h-16 w-full animate-pulse rounded-lg bg-zinc-200 dark:bg-zinc-800" aria-hidden={true} />
          <div className="h-10 w-32 animate-pulse rounded-lg bg-zinc-200 dark:bg-zinc-800" aria-hidden={true} />
        </div>
      </main>
    );
  }

  return <>{children}</>;
}
