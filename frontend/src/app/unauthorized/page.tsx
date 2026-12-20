"use client";

import { RiseLogo } from "@/components/ui/rise-logo";

import { PublicPage } from "@/components/layout/public-page";

import Link from "next/link";
import { Home, LogIn, LogOut, ShieldX } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { useDocumentTitle } from "@/components/layout/use-document-title";
import { buttonVariants } from "@/components/ui";
import {
  getDefaultHomeForUser,
  getDocumentTitleForPathname,
  getRoleLabelVi,
} from "@/lib/auth/roles";

export default function UnauthorizedPage() {
  const { status, user, logout } = useAuth();
  const homeHref = user ? getDefaultHomeForUser(user.roles) : "/login";

  useDocumentTitle(getDocumentTitleForPathname("/unauthorized"));

  return (
    <PublicPage>
      <div className="flex min-h-[calc(100dvh-4rem)] items-center justify-center bg-[#F5F5F5] px-4 py-12 sm:px-6 dark:bg-black">
        <main id="main-content" className="w-full max-w-lg">
          <div className="lms-card p-6 sm:p-8">
            <RiseLogo variant="main" className="mb-6" />
            <div className="flex items-start gap-4">
              <span className="rise-chamfer-sm flex h-12 w-12 shrink-0 items-center justify-center bg-[#FCE9E7] text-[#B3261E] dark:bg-[#361515] dark:text-[#FF9389]">
                <ShieldX className="h-6 w-6" aria-hidden={true} />
              </span>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#B3261E] dark:text-[#FF9389]">
                  Mã lỗi 403 · Không đủ quyền truy cập
                </p>
                <h1 className="text-2xl font-bold text-[#17161C] dark:text-[#F5F5F5]">
                  Bạn không có quyền truy cập trang này
                </h1>
                <p className="text-sm leading-relaxed text-[#66636F] dark:text-[#A39FB0]">
                  Trang bạn yêu cầu thuộc cổng vai trò khác với quyền hạn hiện tại của tài khoản.
                </p>
              </div>
            </div>

            {status === "authenticated" && user ? (
              <div className="mt-5 rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5] p-4 text-sm text-[#47454F] dark:border-[#2B2936] dark:bg-[#22202B] dark:text-[#C9C7D1]">
                <p>
                  Tài khoản hiện tại:{" "}
                  <strong className="text-[#17161C] dark:text-[#F5F5F5]">{user.fullName}</strong> ({user.email})
                </p>
                <p className="mt-1">
                  Vai trò được cấp:{" "}
                  <strong className="text-[#17161C] dark:text-[#F5F5F5]">
                    {user.roles.map(getRoleLabelVi).join(", ")}
                  </strong>
                </p>
              </div>
            ) : null}

            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href={homeHref}
                className={buttonVariants({ variant: "primary", size: "md" })}
              >
                {user ? (
                  <>
                    <Home className="h-4 w-4" aria-hidden={true} />
                    <span>Về trang chính của tôi</span>
                  </>
                ) : (
                  <>
                    <LogIn className="h-4 w-4" aria-hidden={true} />
                    <span>Đăng nhập</span>
                  </>
                )}
              </Link>

              {user ? (
                <button
                  type="button"
                  onClick={() => void logout()}
                  className={buttonVariants({ variant: "secondary", size: "md" })}
                >
                  <LogOut className="h-4 w-4" aria-hidden={true} />
                  <span>Đăng xuất & đổi tài khoản</span>
                </button>
              ) : null}
            </div>
          </div>
        </main>
      </div>
    </PublicPage>
  );
}

