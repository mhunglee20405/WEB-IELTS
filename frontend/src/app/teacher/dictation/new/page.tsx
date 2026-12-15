"use client";

import { DictationExerciseEditor } from "@/components/teacher/dictation-exercise-editor";
import { PageHeader } from "@/components/ui";

export default function TeacherCreateDictationPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        lead="Nghe chép chính tả"
        title="Tạo bài Dictation mới"
        subtitle="Nhập danh sách câu tiếng Anh (hoặc dán đoạn văn để tách tự động), tải lên tệp audio nếu có và xuất bản cho học viên."
      />
      <DictationExerciseEditor />
    </div>
  );
}
