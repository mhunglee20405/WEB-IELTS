import type { ReactNode } from "react";
import { RoleGuard } from "@/components/auth/role-guard";
import { TeacherPortalShell } from "@/components/teacher/teacher-portal-shell";

export default function TeacherPortalLayout({ children }: { children: ReactNode }) {
  return (
    <RoleGuard allowedRoles={["teacher"]}>
      <TeacherPortalShell>{children}</TeacherPortalShell>
    </RoleGuard>
  );
}

