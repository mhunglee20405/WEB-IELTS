"use client";

import { ExamTestBuilder } from "@/components/teacher/exam-test-builder";
import { PageHeader } from "@/components/ui";

export default function TeacherCreateExamTestPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Tạo đề thi mới"
        subtitle="Chọn kỹ năng (Reading, Listening, Vocabulary, Grammar), mục đích đề (Bài tập / Đề luyện tập / Đề dự đoán / Đề thi thử), soạn nội dung và xuất bản."
      />
      <ExamTestBuilder />
    </div>
  );
}
