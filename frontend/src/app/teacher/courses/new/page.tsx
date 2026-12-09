"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { CourseForm } from "@/components/teacher/course-form";
import { buttonVariants, PageHeader } from "@/components/ui";
import { coursesApi } from "@/lib/api/endpoints";
import { teacherKeys } from "@/lib/api/query-keys";

export default function TeacherNewCoursePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const createMutation = useMutation({
    mutationFn: (payload: Parameters<typeof coursesApi.create>[0]) =>
      coursesApi.create(payload),
    onSuccess: async (created) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teacherKeys.coursesRoot }),
        queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard }),
        queryClient.invalidateQueries({ queryKey: ["teacher", "lessons"] }),
      ]);
      router.push(`/teacher/courses/${encodeURIComponent(created.id)}/students`);
    },
  });

  return (
    <div className="w-full space-y-6">
      <PageHeader
        lead="Tạo"
        title="khóa học mới"
        subtitle="Thiết lập lớp 1:1 hoặc lớp nhóm, lịch dạy cố định hàng tuần và gửi Quản trị viên phê duyệt."
        actions={
          <Link
            href="/teacher/courses"
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden={true} />
            Danh sách khóa học
          </Link>
        }
      />

      <div className="lms-card mx-auto w-full max-w-4xl p-6">
        <CourseForm
          mode="create"
          actorRole="teacher"
          defaultTeacherId={user?.id ?? "tch-01"}
          currentUserCard={
            user
              ? {
                  id: user.id,
                  fullName: user.fullName,
                  email: user.email,
                  roles: user.roles,
                }
              : undefined
          }
          isPending={createMutation.isPending}
          serverError={createMutation.error}
          submitLabel="Tạo khóa học"
          onCancel={() => router.push("/teacher/courses")}
          onSubmit={async (values) => {
            await createMutation.mutateAsync({
              code: values.code,
              title: values.title,
              description: values.description,
              courseType: values.courseType,
              startBand: values.startBand,
              targetBand: values.targetBand,
              status: values.status,
              teacherId: values.teacherId,
              timezone: values.timezone,
              startDate: values.startDate,
              endDate: values.endDate,
              defaultMeetUrl: values.defaultMeetUrl,
              weeklySchedule: values.weeklySchedule,
            });
          }}
        />
      </div>
    </div>
  );
}
