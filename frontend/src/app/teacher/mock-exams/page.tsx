import Link from "next/link";
import { ArrowRight, Timer } from "lucide-react";
import { buttonVariants, Card, MetaTag, PageHeader } from "@/components/ui";

export default function TeacherMockExamsPlaceholderPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        lead="Quản lý"
        title="Đề thi thử IELTS"
        subtitle="Thiết lập kỳ thi thử kết hợp Listening + Reading 90 phút và theo dõi trực tiếp tiến độ làm bài của học viên."
        actions={
          <>
            <Link
              href="/teacher/question-bank"
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              Đề Reading, Listening
            </Link>
            <Link
              href="/teacher/assignments"
              className={buttonVariants({ variant: "primary", size: "md" })}
            >
              Giao bài tập
              <ArrowRight className="h-4 w-4" aria-hidden={true} />
            </Link>
          </>
        }
      />

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="rise-chamfer-8 inline-flex h-10 w-10 items-center justify-center bg-[var(--brand-primary)] text-white">
            <Timer className="h-5 w-5" aria-hidden={true} />
          </span>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                Đề thi thử 90 phút &amp; Giám sát trực tiếp
              </h2>
              <MetaTag variant="accent">Đang hoàn thiện</MetaTag>
            </div>
            <p className="max-w-2xl text-sm text-[var(--text-secondary)]">
              Trang này đang sẵn sàng trong thanh điều hướng RISE 4.0. Tính năng tạo kỳ thi thử
              Đầu vào / Định kỳ / Cuối khóa, khóa đáp án theo lịch và bảng Live Monitor sẽ được kích
              hoạt ở đợt triển khai kế tiếp.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
