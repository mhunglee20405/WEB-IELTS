"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Clock, Send, Users } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { CourseForm } from "@/components/teacher/course-form";
import { CourseStudentsPanel } from "@/components/teacher/course-students-panel";
import { buttonVariants, PageHeader, QueryState } from "@/components/ui";
import { coursesApi } from "@/lib/api/endpoints";
import { teacherKeys } from "@/lib/api/query-keys";

export default function TeacherEditCoursePage() {
  const params = useParams<{ id: string }>();
  const courseId = decodeURIComponent(params.id);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [savedNotice, setSavedNotice] = useState(false);

  const courseQuery = useQuery({
    queryKey: teacherKeys.courseDetail(courseId),
    queryFn: () => coursesApi.getById(courseId),
  });

  const updateMutation = useMutation({
    mutationFn: (payload: Parameters<typeof coursesApi.update>[1]) =>
      coursesApi.update(courseId, payload),
    onSuccess: async () => {
      setSavedNotice(true);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teacherKeys.courseDetail(courseId) }),
        queryClient.invalidateQueries({ queryKey: teacherKeys.coursesRoot }),
        queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard }),
        queryClient.invalidateQueries({ queryKey: ["teacher", "lessons"] }),
      ]);
    },
  });

  return (
    <div className="w-full space-y-6">
      <PageHeader
        lead="Chỉnh sửa"
        title="khóa học"
        subtitle="Cập nhật thông tin lớp, mục tiêu band hoặc điều chỉnh lịch dạy cố định hàng tuần."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/teacher/courses"
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden={true} />
              Quay lại
            </Link>
            {courseQuery.data?.status === "active" ||
            courseQuery.data?.status === "upcoming" ? (
              <Link
                href={`/teacher/assignments/new?courseId=${encodeURIComponent(courseId)}`}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                <Send className="h-4 w-4" aria-hidden={true} />
                Giao bài tập
              </Link>
            ) : null}
            <Link
              href={`/teacher/courses/${encodeURIComponent(courseId)}/students`}
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              <Users className="h-4 w-4" aria-hidden={true} />
              Quản lý học viên
            </Link>
          </div>
        }
      />

      {savedNotice ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[2px] border border-[#0B6E4F]/30 bg-[#E3F3EC] px-4 py-3 text-sm font-medium text-[#0B6E4F] dark:border-[#5FD3A6]/30 dark:bg-[#0E2E24] dark:text-[#5FD3A6]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>Đã cập nhật thông tin khóa học thành công (đã đồng bộ lịch dạy hàng tuần).</span>
        </div>
      ) : null}

      <QueryState
        isLoading={courseQuery.isLoading}
        isError={courseQuery.isError}
        error={courseQuery.error}
        onRetry={() => void courseQuery.refetch()}
        loadingLabel="Đang tải thông tin khóa học..."
      >
        {courseQuery.data ? (
          <div className="space-y-5">
            {courseQuery.data.status === "pending_approval" ? (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-[2px] border border-[#855400]/30 bg-[#FBF0D9] px-4 py-3 text-xs text-[#855400] sm:text-sm dark:border-[#F2BD55]/30 dark:bg-[#33240C] dark:text-[#F2BD55]"
              >
                <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
                <div>
                  <p className="font-semibold">Khóa học đang chờ Quản trị viên phê duyệt</p>
                  <p className="mt-0.5 text-xs">
                    Bạn vẫn có thể điều chỉnh nội dung hoặc lịch dạy hàng tuần bên dưới. Khi Quản trị viên phê duyệt, khóa học sẽ tự động kích hoạt và gửi thông báo cho bạn.
                  </p>
                </div>
              </div>
            ) : null}

            <CourseStudentsPanel
              courseId={courseId}
              courseTitle={courseQuery.data.title}
              courseType={courseQuery.data.courseType}
              portal="teacher"
            />

            <div className="lms-card p-6">
              <h2 className="mb-4 text-[18px] font-semibold text-[#17161C] dark:text-[#F5F5F5]">
                Thông tin &amp; lịch dạy khóa học
              </h2>
              <CourseForm
                key={courseQuery.data.id}
                mode="edit"
                actorRole="teacher"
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
                initialCourse={courseQuery.data}
                isPending={updateMutation.isPending}
                serverError={updateMutation.error}
                submitLabel="Lưu thay đổi"
                onCancel={() => router.push("/teacher/courses")}
                onSubmit={async (values) => {
                  setSavedNotice(false);
                  await updateMutation.mutateAsync({
                    title: values.title,
                    description: values.description,
                    courseType: values.courseType,
                    startBand: values.startBand,
                    targetBand: values.targetBand,
                    status: values.status,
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
        ) : null}
      </QueryState>
    </div>
  );
}
