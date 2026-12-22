"use client";

import { useContext, useEffect, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import type { NavItem } from "./sidebar";

async function loadItems(role: "teacher" | "student"): Promise<NavItem[]> {
  const { coursesApi, assignmentsApi } = await import("@/lib/api/endpoints");
  const { collectPages } = await import("@/lib/api/collect-pages");
  if (role === "teacher") {
    const { fetchAllCourses, fetchAllTeacherAssignments } = await import("@/lib/teacher/data-helpers");
    const courses = await fetchAllCourses();
    const assignments = await fetchAllTeacherAssignments(courses);
    return [
      ...courses.map(c => ({ group: "Khóa học", label: c.code + " · " + c.title, href: "/teacher/courses/" + encodeURIComponent(c.id) })),
      ...assignments.map(a => ({ group: "Bài tập", label: a.title || a.exerciseTitle || a.id, href: "/teacher/assignments/" + encodeURIComponent(a.id) + "/results" })),
    ];
  }
  const [courses, assignments] = await Promise.all([
    collectPages(page => coursesApi.listMine({ page, limit: 50 })),
    assignmentsApi.listAllMine(),
  ]);
  return [
    ...courses.items.map(c => ({ group: "Khóa học", label: c.code + " · " + c.title, href: "/student/courses#course-" + encodeURIComponent(c.id) })),
    ...assignments.items.map(a => ({
      group: a.answerReviewUnlocked ? "Xem đáp án" : "Bài tập",
      label: a.title,
      href: "/student/assignments/" + encodeURIComponent(a.studentAssignmentId) + (a.answerReviewUnlocked ? "/review" : ""),
    })),
  ];
}

const empty: NavItem[] = [];
export function usePortalSearch(path: string, enabled: boolean) {
  const client = useContext(QueryClientContext);
  const role = path.startsWith("/teacher/") ? "teacher" : path.startsWith("/student/") ? "student" : null;
  const [result, setResult] = useState<{ role: string; items: NavItem[] }>();
  useEffect(() => {
    if (!enabled || !role || !client) return;
    let current = true;
    const timer = window.setTimeout(() => {
      client.fetchQuery({
        queryKey: [role, "portal-search"],
        queryFn: () => loadItems(role),
        staleTime: 30_000,
        retry: false,
      }).then(items => {
        if (current) setResult({ role, items });
      }).catch(() => {
        if (current) setResult({ role, items: empty });
      });
    }, 180);
    return () => { current = false; window.clearTimeout(timer); };
  }, [client, role, enabled]);
  return enabled && result?.role === role ? result.items : empty;
}
