"use client";

import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { DictationExerciseEditor } from "@/components/teacher/dictation-exercise-editor";
import { PageHeader, QueryState } from "@/components/ui";
import { dictationApi } from "@/lib/api/endpoints";
import { dictationKeys } from "@/lib/api/query-keys";

export default function TeacherEditDictationPage() {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(params.id);

  const detailQuery = useQuery({
    queryKey: dictationKeys.teacherDetail(id),
    queryFn: () => dictationApi.teacherGetById(id),
    staleTime: 0,
  });

  return (
    <div className="space-y-5">
      <PageHeader
        lead="Nghe chép chính tả"
        title="Chỉnh sửa bài Dictation"
        subtitle="Cập nhật danh sách câu, mốc thời gian audio hoặc bản dịch tham khảo."
      />
      <QueryState
        isLoading={detailQuery.isLoading}
        isError={detailQuery.isError}
        error={detailQuery.error}
        isEmpty={!detailQuery.data}
        emptyTitle="Không tìm thấy bài nghe chép chính tả"
        emptyDescription="Bài luyện không tồn tại hoặc bạn không có quyền chỉnh sửa."
        onRetry={() => void detailQuery.refetch()}
      >
        {detailQuery.data && (
          <DictationExerciseEditor
            key={detailQuery.data.id}
            initialExercise={detailQuery.data}
          />
        )}
      </QueryState>
    </div>
  );
}
