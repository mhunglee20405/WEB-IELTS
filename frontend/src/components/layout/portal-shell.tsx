"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Bell,
  BookMarked,
  BookOpen,
  Calendar,
  ClipboardCheck,
  Clock,
  FileText,
  GraduationCap,
  Headphones,
  LayoutDashboard,
  Languages,
  LogOut,
  MessageSquarePlus,
  MessageSquareText,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { useDocumentTitle } from "@/components/layout/use-document-title";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  getDefaultHomeForRole,
  getDocumentTitleForPathname,
  getPortalNavItems,
  getRoleLabelVi,
  type PortalRole,
} from "@/lib/auth/roles";
import { cn } from "@/lib/utils/cn";

function renderNavIcon(href: string, icon?: string): ReactNode {
  if (icon === "languages" || href.endsWith("/translations")) {
    return <Languages className="h-4 w-4" />;
  }
  if (icon === "user" || href.endsWith("/profile")) {
    return <UserCheck className="h-4 w-4" />;
  }
  if (href.endsWith("/dashboard")) return <LayoutDashboard className="h-4 w-4" />;
  if (href.endsWith("/calendar")) return <Calendar className="h-4 w-4" />;
  if (href.endsWith("/courses")) return <BookOpen className="h-4 w-4" />;
  if (href.endsWith("/assignments")) return <ClipboardCheck className="h-4 w-4" />;
  if (href.endsWith("/practice")) return <BookOpen className="h-4 w-4" />;
  if (href.endsWith("/dictation")) return <Headphones className="h-4 w-4" />;
  if (href.endsWith("/vocab-notebook")) return <BookMarked className="h-4 w-4" />;
  if (href.endsWith("/extensions")) return <Clock className="h-4 w-4" />;
  if (href.endsWith("/penalties")) return <AlertTriangle className="h-4 w-4" />;
  if (href.endsWith("/notifications")) return <Bell className="h-4 w-4" />;
  if (href.endsWith("/feedback")) return <MessageSquarePlus className="h-4 w-4" />;
  if (href.endsWith("/feedbacks")) return <MessageSquareText className="h-4 w-4" />;
  if (href.endsWith("/students")) return <GraduationCap className="h-4 w-4" />;
  if (href.endsWith("/question-bank")) return <FileText className="h-4 w-4" />;
  if (href.endsWith("/exercises")) return <FileText className="h-4 w-4" />;
  if (href.endsWith("/users")) return <Users className="h-4 w-4" />;
  if (href.endsWith("/audit")) return <ShieldCheck className="h-4 w-4" />;
  if (href.endsWith("/settings")) return <Settings className="h-4 w-4" />;
  return <LayoutDashboard className="h-4 w-4" />;
}

function resolveNavGroup(portal: PortalRole, href: string): string | undefined {
  if (portal === "student") {
    if (
      href.endsWith("/dashboard") ||
      href.endsWith("/calendar") ||
      href.endsWith("/courses") ||
      href.endsWith("/assignments")
    ) {
      return "Học tập";
    }
    if (
      href.endsWith("/practice") ||
      href.endsWith("/dictation") ||
      href.endsWith("/vocab-notebook")
    ) {
      return "Luyện thi";
    }
    return "Tiện ích & Hồ sơ";
  }

  if (portal === "teacher") {
    if (
      href.endsWith("/dashboard") ||
      href.endsWith("/calendar") ||
      href.endsWith("/courses") ||
      href.endsWith("/students")
    ) {
      return "Lớp học & Lịch dạy";
    }
    return "Đề thi & Bài tập";
  }

  if (portal === "admin") {
    if (href.endsWith("/users") || href.endsWith("/courses") || href.endsWith("/feedbacks")) {
      return "Vận hành";
    }
    return "Hệ thống";
  }

  return undefined;
}

export interface PortalShellProps {
  portal: PortalRole;
  unreadNotificationsCount?: number;
  children: ReactNode;
}

export function PortalShell({
  portal,
  unreadNotificationsCount = 0,
  children,
}: PortalShellProps) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const isFocusedPreviewSession =
    portal === "teacher" && /^\/teacher\/question-bank\/[^/]+\/preview\/?$/.test(pathname);

  useDocumentTitle(getDocumentTitleForPathname(pathname));

  if (isFocusedPreviewSession) {
    return <>{children}</>;
  }

  const navItems: NavItem[] = getPortalNavItems(portal).map((entry) => ({
    href: entry.href,
    label: entry.label,
    icon: renderNavIcon(entry.href, entry.icon),
    group: resolveNavGroup(portal, entry.href),
  }));

  const userRoles = user?.roles ?? [portal];

  return (
    <>
      <AppShell
        roleLabel={`Cổng ${getRoleLabelVi(portal)}`}
        userName={user?.fullName}
        navItems={navItems}
        unreadNotificationsCount={unreadNotificationsCount}
        notificationsHref={
          portal === "student"
            ? "/student/notifications"
            : portal === "teacher"
              ? "/teacher/notifications"
              : undefined
        }
        showFooter={false}
        headerActions={
          <div className="flex items-center gap-1.5">
            {userRoles.length > 1 ? (
              <nav aria-label="Chuyển cổng vai trò" className="hidden items-center gap-1 sm:flex">
                {userRoles.map((role) => {
                  const isCurrent = role === portal;
                  return (
                    <Link
                      key={role}
                      href={getDefaultHomeForRole(role)}
                      aria-current={isCurrent ? "true" : undefined}
                      className={cn(
                        "inline-flex h-9 items-center rounded-[2px] border px-3 text-xs font-medium transition-colors",
                        isCurrent
                          ? "border-[#5538EE] bg-[#5538EE] text-white"
                          : "border-[#C9C7D1] bg-white text-[#47454F] hover:border-black hover:bg-[#ECE9FD] hover:text-black dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-[#C9C7D1] dark:hover:border-[#A998FF] dark:hover:text-white",
                      )}
                    >
                      {getRoleLabelVi(role)}
                    </Link>
                  );
                })}
              </nav>
            ) : null}

            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(true)}
              className="inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-[2px] border border-[#C9C7D1] bg-white px-3 text-xs font-medium text-black transition-colors hover:border-black hover:bg-[#ECE9FD] dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-white dark:hover:border-[#A998FF] dark:hover:bg-[#22202B]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden={true} />
              <span className="sr-only sm:not-sr-only">Đăng xuất</span>
            </button>
          </div>
        }
      >
        {userRoles.length > 1 ? (
          <nav
            aria-label="Chuyển cổng vai trò di động"
            className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-2.5 sm:hidden"
          >
            <span className="text-xs font-semibold text-slate-600">Chuyển vai trò:</span>
            {userRoles.map((role) => {
              const isCurrent = role === portal;
              return (
                <Link
                  key={role}
                  href={getDefaultHomeForRole(role)}
                  aria-current={isCurrent ? "true" : undefined}
                  className={cn(
                    "inline-flex min-h-9 items-center rounded-[2px] border px-3 text-xs font-medium",
                    isCurrent
                      ? "border-[#5538EE] bg-[#5538EE] text-white"
                      : "border-[#C9C7D1] bg-white text-black dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-white",
                  )}
                >
                  {getRoleLabelVi(role)}
                </Link>
              );
            })}
          </nav>
        ) : null}

        {children}
      </AppShell>

      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Đăng xuất khỏi hệ thống?"
        description="Phiên làm việc hiện tại sẽ bị đóng và thông tin truy cập cục bộ sẽ được xóa."
        confirmLabel="Đăng xuất"
        cancelLabel="Ở lại"
        lightDismiss={true}
        onConfirm={() => {
          setLogoutConfirmOpen(false);
          void logout();
        }}
        onClose={() => setLogoutConfirmOpen(false)}
      />
    </>
  );
}

