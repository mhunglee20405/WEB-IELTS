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
  Timer,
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
  resolveNavGroup,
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
  if (href.endsWith("/mock-exams")) return <Timer className="h-4 w-4" />;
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
  const profileHref =
    portal === "student"
      ? "/student/profile"
      : portal === "teacher"
        ? "/teacher/profile"
        : "/admin/profile";

  return (
    <>
      <AppShell
        roleLabel={`Cổng ${getRoleLabelVi(portal)}`}
        userName={user?.fullName}
        profileHref={profileHref}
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
        sidebarFooterActions={
          <button
            type="button"
            onClick={() => setLogoutConfirmOpen(true)}
            aria-label="Đăng xuất"
            title="Đăng xuất"
            className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-none border border-white/15 bg-white/5 px-3 text-xs font-medium text-[#C9C7D1] transition-colors hover:border-white/35 hover:bg-white/10 hover:text-white group-data-[collapsed=true]/sidebar:w-9 group-data-[collapsed=true]/sidebar:px-0"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
            <span className="truncate group-data-[collapsed=true]/sidebar:hidden">Đăng xuất</span>
          </button>
        }
        headerActions={
          userRoles.length > 1 ? (
            <nav aria-label="Chuyển cổng vai trò" className="hidden items-center gap-1 sm:flex">
              {userRoles.map((role) => {
                const isCurrent = role === portal;
                return (
                  <Link
                    key={role}
                    href={getDefaultHomeForRole(role)}
                    aria-current={isCurrent ? "true" : undefined}
                    className={cn(
                      "inline-flex h-9 items-center rounded-none border px-3 text-xs font-medium transition-colors",
                      isCurrent
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                        : "border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--text-primary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    {getRoleLabelVi(role)}
                  </Link>
                );
              })}
            </nav>
          ) : null
        }
      >
        {userRoles.length > 1 ? (
          <nav
            aria-label="Chuyển cổng vai trò di động"
            className="mb-4 flex flex-wrap items-center gap-2 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5 sm:hidden"
          >
            <span className="text-xs font-semibold text-[var(--text-secondary)]">Chuyển vai trò:</span>
            {userRoles.map((role) => {
              const isCurrent = role === portal;
              return (
                <Link
                  key={role}
                  href={getDefaultHomeForRole(role)}
                  aria-current={isCurrent ? "true" : undefined}
                  className={cn(
                    "inline-flex min-h-9 items-center rounded-none border px-3 text-xs font-medium",
                    isCurrent
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                      : "border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)]",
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

