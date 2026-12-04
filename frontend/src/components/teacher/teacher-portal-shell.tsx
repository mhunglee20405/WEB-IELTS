"use client";

import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { PortalShell } from "@/components/layout/portal-shell";
import { notificationsApi } from "@/lib/api/endpoints/notifications";
import { teacherKeys } from "@/lib/api/query-keys";

export function TeacherPortalShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isFocusedPreviewSession =
    /^\/teacher\/question-bank\/[^/]+\/preview\/?$/.test(pathname);

  const unreadQuery = useQuery({
    queryKey: teacherKeys.notificationsUnreadCount,
    queryFn: () => notificationsApi.list({ read: false, page: 1, limit: 1 }),
    staleTime: 30_000,
    enabled: !isFocusedPreviewSession,
  });

  const unreadCount = unreadQuery.data?.total ?? 0;

  return (
    <PortalShell portal="teacher" unreadNotificationsCount={unreadCount}>
      {children}
    </PortalShell>
  );
}
