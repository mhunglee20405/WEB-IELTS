"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { DictationExerciseEditor } from "@/components/teacher/dictation-exercise-editor";
import { PageHeader } from "@/components/ui";
import type { DictationKind } from "@/lib/api/types";

function TeacherCreateDictationInner() {
  const searchParams = useSearchParams();
  const rawKind = searchParams.get("kind");
  const initialKind: DictationKind =
    rawKind === "SHORT_DRILL" || rawKind === "FULL_TEST" || rawKind === "LISTENING_SECTION"
      ? rawKind
      : "LISTENING_SECTION";

  return (
    <div className="space-y-5">
      <PageHeader
        lead="Nghe chép chính tả"
        title={
          initialKind === "SHORT_DRILL"
            ? "Tạo bài câu ngắn (Short Drill)"
            : "Tạo bài Dictation mới"
        }
        subtitle="Nhập danh sách câu tiếng Anh (hoặc dán đoạn văn để tách tự động), tải lên tệp audio nếu có và xuất bản cho học viên."
      />
      <DictationExerciseEditor initialKind={initialKind} />
    </div>
  );
}

export default function TeacherCreateDictationPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
          Đang tải trình soạn thảo Dictation...
        </div>
      }
    >
      <TeacherCreateDictationInner />
    </Suspense>
  );
}
