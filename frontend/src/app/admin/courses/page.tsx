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

  const query = useQuery({
    queryKey: adminKeys.courses(statusFilter, searchTerm, page),
    queryFn: () =>
      coursesApi.list({
        status: statusFilter === "all" ? undefined : statusFilter,
        search: searchTerm || undefined,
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

  const courses = query.data?.items ?? [];

  const columns: DataTableColumn<Course>[] = [
    {
      key: "title",
      header: "Khóa học",
      renderCell: (row) => (
        <div>
          <button
            type="button"
            onClick={() => setViewingStudentsCourse(row)}
            className="text-left font-semibold text-blue-800 hover:underline"
          >
            {row.title}
          </button>
          <p className="font-mono text-xs text-slate-600">{row.code}</p>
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
          <div>
            <p className="text-sm font-medium text-slate-900">{displayName}</p>
            {displayId ? (
              <p className="font-mono text-xs text-slate-700">{displayId}</p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "type",
      header: "Hình thức / Band",
      renderCell: (row) => (
        <div className="text-xs">
          <p className="font-semibold text-slate-900">
            {row.courseType === "1:1" ? "Lớp 1:1" : "Lớp nhóm"}
          </p>
          <p className="text-slate-600">
            Band {row.startBand ?? "—"} → {row.targetBand ?? "—"}
          </p>
        </div>
      ),
    },
    {
      key: "students",
      header: "Sĩ số",
      renderCell: (row) => (
        <span className="font-semibold tabular-nums">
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
        <div className="flex flex-wrap justify-end gap-2">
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
        title="Giám sát khóa học toàn hệ thống"
        subtitle="Theo dõi phân công giảng viên, sĩ số lớp 1:1 / nhóm và trạng thái vận hành."
        actions={
          <button
            type="button"
            onClick={() => setIsCreatingCourse(true)}
            className={buttonVariants({ variant: "primary" })}
          >
            <Plus className="h-4 w-4" aria-hidden={true} />
            Tạo khóa học mới
          </button>
        }
      />

      {feedback ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm font-medium text-emerald-900"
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
          className="h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="active">Đang hoạt động</option>
          <option value="upcoming">Sắp mở</option>
          <option value="draft">Bản nháp</option>
          <option value="archived">Lưu trữ</option>
        </select>

        <SearchInput
          id="admin-course-search"
          label="Tìm khóa học hoặc giảng viên"
          placeholder="Tìm mã, tên lớp hoặc giảng viên..."
          value={searchTerm}
          onChange={(next) => {
            setSearchTerm(next.trim());
            setPage(1);
          }}
          className="sm:w-72"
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
