"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { DictationWorkspace } from "@/components/dictation/dictation-workspace";
import { QueryState } from "@/components/ui";
import { dictationApi } from "@/lib/api/endpoints";
import { dictationKeys } from "@/lib/api/query-keys";

export default function StudentDictationExercisePage() {
  const params = useParams<{ exerciseId: string }>();
  const exerciseId = decodeURIComponent(params.exerciseId);

  const detailQuery = useQuery({
    queryKey: dictationKeys.studentDetail(exerciseId),
    queryFn: () => dictationApi.getById(exerciseId),
    staleTime: 0,
  });

  if (detailQuery.data) {
    return <DictationWorkspace key={detailQuery.data.id} exercise={detailQuery.data} />;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <Link
        href="/student/dictation"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Quay lại danh sách bài Dictation
      </Link>
      <QueryState
        isLoading={detailQuery.isLoading}
        isError={detailQuery.isError}
        error={detailQuery.error}
        isEmpty={!detailQuery.data}
        emptyTitle="Không tìm thấy bài nghe chép chính tả"
        emptyDescription="Bài luyện không tồn tại hoặc chưa được xuất bản."
        onRetry={() => void detailQuery.refetch()}
      >
        <div />
      </QueryState>
    </div>
  );
}
