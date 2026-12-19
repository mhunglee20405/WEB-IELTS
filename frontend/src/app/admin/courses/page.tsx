"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Pencil, Plus, Users } from "lucide-react";
import { CourseForm } from "@/components/teacher/course-form";
import { CourseStudentsPanel } from "@/components/teacher/course-students-panel";
import {
  buttonVariants,
  DataTable,
  ModalDialog,
  PageHeader,
  Pagination,
  QueryState,
  SearchInput,
  StatusBadge,
  Toolbar,
  type DataTableColumn,
} from "@/components/ui";
import { coursesApi } from "@/lib/api/endpoints";
import { adminKeys, teacherKeys } from "@/lib/api/query-keys";
import type { Course } from "@/lib/api/types";

export default function AdminCoursesPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [viewingStudentsCourse, setViewingStudentsCourse] = useState<Course | null>(null);
  const [isCreatingCourse, setIsCreatingCourse] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const trimmedSearch = searchTerm.trim();

  const query = useQuery({
    queryKey: adminKeys.courses(statusFilter, trimmedSearch, page),
    queryFn: () =>
      coursesApi.list({
        status: statusFilter === "all" ? undefined : statusFilter,
        search: trimmedSearch || undefined,
        page,
        limit: 15,
      }),
    placeholderData: keepPreviousData,
  });

  const createMutation = useMutation({
    mutationFn: (payload: Parameters<typeof coursesApi.create>[0]) =>
      coursesApi.create(payload),
    onSuccess: async (created) => {
      setFeedback(`Đã tạo khóa học mới "${created.title}".`);
      setIsCreatingCourse(false);
      await queryClient.invalidateQueries({ queryKey: adminKeys.coursesRoot });
      await queryClient.invalidateQueries({ queryKey: teacherKeys.coursesRoot });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Parameters<typeof coursesApi.update>[1] }) =>
      coursesApi.update(id, payload),
    onSuccess: async (updated) => {
      setFeedback(`Đã cập nhật khóa học "${updated.title}".`);
      setEditingCourse(null);
      await queryClient.invalidateQueries({ queryKey: adminKeys.coursesRoot });
      await queryClient.invalidateQueries({ queryKey: teacherKeys.coursesRoot });
    },
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => coursesApi.approve(id),
    onSuccess: async (approved) => {
      setFeedback(`Đã phê duyệt khóa học "${approved.title}" (${approved.code}).`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.coursesRoot }),
        queryClient.invalidateQueries({ queryKey: teacherKeys.coursesRoot }),
      ]);
    },
  });

  const courses = query.data?.items ?? [];

  const columns: DataTableColumn<Course>[] = [
    {
      key: "title",
      header: "Khóa học",
      renderCell: (row) => (
        <div className="leading-tight">
          <button
            type="button"
            onClick={() => setViewingStudentsCourse(row)}
            className="rise-link text-left text-sm font-semibold text-[var(--semantic-info)] hover:text-[var(--brand-primary)]"
          >
            {row.title}
          </button>
          <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">{row.code}</p>
        </div>
      ),
    },
    {
      key: "teacher",
      header: "Giảng viên phụ trách",
      renderCell: (row) => {
        const teacherObj =
          typeof row.teacherId === "object" && row.teacherId !== null
            ? (row.teacherId as Record<string, unknown>)
            : null;
        const displayName =
          row.teacherName ||
          (teacherObj?.fullName as string | undefined) ||
          (typeof row.teacherId === "string" ? row.teacherId : "—");
        const displayId =
          (teacherObj?._id as string | undefined) ||
          (teacherObj?.id as string | undefined) ||
          (typeof row.teacherId === "string" ? row.teacherId : "");
        return (
          <div className="leading-tight">
            <p className="text-xs font-medium text-[var(--text-primary)] sm:text-sm">{displayName}</p>
            {displayId ? (
              <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">{displayId}</p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "type",
      header: "Hình thức / Band",
      renderCell: (row) => (
        <div className="leading-tight text-xs">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.courseType === "1:1" ? "Lớp 1:1" : "Lớp nhóm"}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Band {row.startBand ?? "—"} → {row.targetBand ?? "—"}
          </p>
        </div>
      ),
    },
    {
      key: "students",
      header: "Sĩ số",
      renderCell: (row) => (
        <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)] sm:text-sm">
          {row.studentCount ?? 0}
          {row.courseType === "1:1" ? " / 1" : ""}
        </span>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      renderCell: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: "actions",
      header: "Điều phối",
      align: "end",
      renderCell: (row) => (
        <div className="flex flex-wrap justify-end gap-1.5">
          {row.status === "pending_approval" ? (
            <button
              type="button"
              disabled={approveMutation.isPending && approveMutation.variables === row.id}
              onClick={() => approveMutation.mutate(row.id)}
              aria-label={`Phê duyệt khóa ${row.code}`}
              className="rise-chamfer-btn rise-chamfer-btn--pass rise-chamfer-8 inline-flex min-h-9 items-center gap-1 rounded-none px-3 py-1 text-xs font-semibold whitespace-nowrap select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden={true} />
              Phê duyệt
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setViewingStudentsCourse(row)}
            className={buttonVariants({ variant: "soft", size: "sm" })}
          >
            <Users className="h-3.5 w-3.5" aria-hidden={true} />
            Học viên ({row.studentCount ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setEditingCourse(row)}
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden={true} />
            Chỉnh sửa / Đổi GV
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Giám sát"
        title="khóa học toàn hệ thống"
        subtitle="Theo dõi phân công giảng viên, sĩ số lớp và trạng thái vận hành."
        actions={
          <button
            type="button"
            onClick={() => setIsCreatingCourse(true)}
            className={buttonVariants({ variant: "primary", size: "md" })}
          >
            <Plus className="h-4 w-4" aria-hidden={true} />
            Tạo khóa học mới
          </button>
        }
      />

      {feedback ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-none border border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)] px-4 py-3 text-sm font-medium text-[var(--semantic-pass)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{feedback}</span>
        </div>
      ) : null}

      <Toolbar>
        <select
          aria-label="Lọc trạng thái khóa học"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="lms-input h-11 w-full text-sm sm:w-48"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="pending_approval">Chờ quản trị phê duyệt</option>
          <option value="active">Đang hoạt động</option>
          <option value="upcoming">Sắp mở</option>
          <option value="completed">Đã kết thúc</option>
        </select>

        <SearchInput
          id="admin-course-search"
          label="Tìm khóa học hoặc giảng viên"
          placeholder="Tìm mã, tên lớp hoặc giảng viên..."
          value={searchTerm}
          onChange={(next) => {
            setSearchTerm(next);
            setPage(1);
          }}
          className="sm:w-64"
        />
      </Toolbar>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        loadingLabel="Đang tải danh sách khóa học..."
      >
        <DataTable
          caption={`Tổng hợp khóa học (${query.data?.total ?? courses.length})`}
          columns={columns}
          rows={courses}
          getRowKey={(row) => row.id}
          emptyTitle="Chưa có khóa học nào được tạo"
          emptyDescription="Bắt đầu vận hành học tập bằng cách tạo khóa học mới và phân công giảng viên phụ trách."
        />

        {query.data ? (
          <Pagination
            page={query.data.page}
            totalPages={query.data.totalPages}
            totalItems={query.data.total}
            onPageChange={setPage}
          />
        ) : null}
      </QueryState>

      <ModalDialog
        open={isCreatingCourse}
        onClose={() => setIsCreatingCourse(false)}
        size="lg"
        title="Tạo khóa học mới"
      >
        <CourseForm
          mode="create"
          actorRole="admin"
          isPending={createMutation.isPending}
          serverError={createMutation.error}
          submitLabel="Tạo khóa học"
          onCancel={() => setIsCreatingCourse(false)}
          onSubmit={async (values) => {
            await createMutation.mutateAsync({
              title: values.title,
              code: values.code || `CRS-${Date.now().toString(36).toUpperCase()}`,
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
      </ModalDialog>

      <ModalDialog
        open={Boolean(editingCourse)}
        onClose={() => setEditingCourse(null)}
        size="lg"
        title="Điều phối khóa học"
      >
        {editingCourse ? (
          <CourseForm
            key={editingCourse.id}
            mode="edit"
            actorRole="admin"
            initialCourse={editingCourse}
            isPending={updateMutation.isPending}
            serverError={updateMutation.error}
            submitLabel="Lưu điều phối"
            onCancel={() => setEditingCourse(null)}
            onSubmit={async (values) => {
              await updateMutation.mutateAsync({
                id: editingCourse.id,
                payload: {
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
                },
              });
            }}
          />
        ) : null}
      </ModalDialog>
      <ModalDialog
        open={Boolean(viewingStudentsCourse)}
        onClose={() => setViewingStudentsCourse(null)}
        size="lg"
        title={
          viewingStudentsCourse
            ? `Học viên khóa ${viewingStudentsCourse.code}`
            : "Danh sách học viên"
        }
      >
        {viewingStudentsCourse ? (
          <CourseStudentsPanel
            courseId={viewingStudentsCourse.id}
            courseTitle={viewingStudentsCourse.title}
            courseType={viewingStudentsCourse.courseType}
            portal="admin"
            compact
          />
        ) : null}
      </ModalDialog>
    </div>
  );
}
