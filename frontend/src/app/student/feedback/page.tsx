"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Lock, Send, Star } from "lucide-react";
import { PageHeader, buttonVariants } from "@/components/ui";
import { feedbacksApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { CreateFeedbackFormSchema } from "@/lib/api/schemas";
import type { FeedbackCategory } from "@/lib/api/types";
import { cn } from "@/lib/utils/cn";

const FEEDBACK_CATEGORY_OPTIONS: Array<{ value: FeedbackCategory; label: string }> = [
  { value: "CONTENT", label: "Nội dung bài học & đề thi" },
  { value: "SYSTEM_BUG", label: "Lỗi hệ thống / Giao diện" },
  { value: "TEACHING", label: "Chất lượng giảng dạy" },
  { value: "FEATURE_REQUEST", label: "Đề xuất tính năng mới" },
  { value: "OTHER", label: "Góp ý khác" },
];

export default function StudentFeedbackPage() {
  const [category, setCategory] = useState<FeedbackCategory>("CONTENT");
  const [rating, setRating] = useState<number | undefined>(undefined);
  const [content, setContent] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: { category: FeedbackCategory; rating?: number; content: string }) =>
      feedbacksApi.create(payload),
    onSuccess: () => {
      setFieldError(null);
      setContent("");
      setRating(undefined);
      setSubmittedNotice(
        "Đã gửi góp ý ẩn danh thành công. Cảm ơn đóng góp của bạn để hệ thống ngày càng tốt hơn!",
      );
    },
  });

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmittedNotice(null);

    const parsed = CreateFeedbackFormSchema.safeParse({
      category,
      rating,
      content,
    });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? "Thông tin góp ý chưa hợp lệ.");
      return;
    }

    setFieldError(null);
    mutation.mutate(parsed.data);
  };

  return (
    <div className="w-full space-y-6">
      <PageHeader
        lead="Góp ý"
        title="ẩn danh"
        subtitle="Chia sẻ thẳng thắn về nội dung bài học, giảng dạy hoặc lỗi kỹ thuật."
      />

      <div className="mx-auto w-full max-w-3xl space-y-5">
      <section
        aria-label="Cam kết bảo mật danh tính"
        className="flex items-center gap-3 rounded-[2px] border border-[#5538EE]/25 bg-[#ECE9FD]/75 px-4 py-3 text-xs text-[#17161C] dark:border-[#A998FF]/30 dark:bg-[#231C4A] dark:text-[#F5F5F5]"
      >
        <Lock className="h-4 w-4 shrink-0 text-[#5538EE] dark:text-[#A998FF]" aria-hidden={true} />
        <p className="font-semibold text-[#3A22C4] dark:text-[#A998FF]">
          Góp ý của bạn hoàn toàn ẩn danh
        </p>
      </section>

      <form
        noValidate
        onSubmit={handleSubmit}
        className="lms-card w-full space-y-5 p-6"
        aria-labelledby="anonymous-feedback-form-title"
      >
        <h2
          id="anonymous-feedback-form-title"
          className="text-[18px] font-semibold text-[#17161C] dark:text-[#F5F5F5]"
        >
          Biểu mẫu gửi góp ý
        </h2>

        {submittedNotice ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-[2px] border border-[#0B6E4F]/30 bg-[#E3F3EC] px-3.5 py-2.5 text-xs font-medium text-[#0B6E4F] sm:text-sm dark:border-[#5FD3A6]/30 dark:bg-[#0E2E24] dark:text-[#5FD3A6]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
            <span>{submittedNotice}</span>
          </div>
        ) : null}

        {fieldError ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-3.5 py-2.5 text-xs text-[#B3261E] sm:text-sm dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
            <span>{fieldError}</span>
          </div>
        ) : null}

        {mutation.isError ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-3.5 py-2.5 text-xs text-[#B3261E] sm:text-sm dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
            <span>{getFriendlyErrorMessage(mutation.error)}</span>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="feedback-category" className="block text-xs font-medium text-[#17161C] sm:text-sm dark:text-[#E2E0E8]">
              Phân loại góp ý <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
            </label>
            <select
              id="feedback-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
              className="lms-input h-11 text-sm"
            >
              {FEEDBACK_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <fieldset className="space-y-1.5">
            <legend className="text-xs font-medium text-[#17161C] sm:text-sm dark:text-[#E2E0E8]">
              Mức độ hài lòng (tùy chọn)
            </legend>
            <div className="flex flex-wrap items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((starValue) => {
                const selected = rating === starValue;
                const filled = rating !== undefined && starValue <= rating;
                return (
                  <button
                    key={starValue}
                    type="button"
                    aria-label={`${starValue} sao`}
                    aria-pressed={selected}
                    onClick={() => setRating(selected ? undefined : starValue)}
                    className={cn(
                      "inline-flex h-11 min-h-11 items-center gap-1 rounded-[2px] border px-3 text-xs font-medium transition-colors",
                      selected
                        ? "border-[#5538EE] bg-[#ECE9FD] text-[#3A22C4] dark:border-[#A998FF] dark:bg-[#231C4A] dark:text-[#A998FF]"
                        : "border-[#C9C7D1] bg-white text-[#47454F] hover:border-[#5538EE]/50 hover:bg-[#F5F5F5] dark:border-[#343242] dark:bg-[#17161C] dark:text-[#C9C7D1] dark:hover:bg-[#22202B]",
                    )}
                  >
                    <Star
                      className={cn(
                        "h-3.5 w-3.5",
                        filled ? "fill-[#5538EE] text-[#5538EE] dark:fill-[#A998FF] dark:text-[#A998FF]" : "text-[#C9C7D1] dark:text-[#66636F]",
                      )}
                      aria-hidden={true}
                    />
                    <span className="tabular-nums">{starValue}</span>
                  </button>
                );
              })}
              {rating !== undefined ? (
                <button
                  type="button"
                  onClick={() => setRating(undefined)}
                  className="rise-link ml-1 text-xs font-medium text-[#66636F] hover:text-[#17161C] dark:text-[#A39FB0] dark:hover:text-[#F5F5F5]"
                >
                  Bỏ chọn
                </button>
              ) : null}
            </div>
          </fieldset>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="feedback-content" className="block text-xs font-medium text-[#17161C] sm:text-sm dark:text-[#E2E0E8]">
              Nội dung góp ý <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
            </label>
            <span className="text-xs tabular-nums text-[#66636F] dark:text-[#A39FB0]">
              {content.trim().length} / 2000 ký tự
            </span>
          </div>
          <textarea
            id="feedback-content"
            rows={4}
            maxLength={2000}
            value={content}
            onChange={(e) => {
              setContent(e.target.value);
              if (fieldError) setFieldError(null);
            }}
            placeholder="Mô tả chi tiết góp ý của bạn (tối thiểu 10 ký tự, chỉ dùng văn bản thuần)..."
            className="lms-input min-h-[116px] text-sm"
          />
        </div>

        <div className="flex justify-end border-t border-[#E2E0E8] pt-4 dark:border-[#2B2936]">
          <button
            type="submit"
            disabled={mutation.isPending}
            className={buttonVariants({ variant: "primary", size: "md" })}
          >
            <Send className="h-4 w-4" aria-hidden={true} />
            {mutation.isPending ? "Đang gửi..." : "Gửi góp ý ẩn danh"}
          </button>
        </div>
      </form>
      </div>
    </div>
  );
}
