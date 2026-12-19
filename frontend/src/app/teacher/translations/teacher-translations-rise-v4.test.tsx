import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TeacherTranslationsPage from "@/app/teacher/translations/page";
import {
  readingTranslationsApi,
  studentAssignmentsApi,
  translationsApi,
} from "@/lib/api/endpoints";

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("Screen 18 GVChamDich — Bilingual A-B-C Translation Grader", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders Chờ chấm / Đã chấm tabs, side-by-side A, B, C bilingual table, and submits Đạt / Cần dịch lại verdict", async () => {
    vi.spyOn(translationsApi, "getTeacherQueue").mockResolvedValue({
      items: [],
      page: 1,
      limit: 50,
      total: 0,
      totalPages: 1,
    });

    const listSpy = vi.spyOn(readingTranslationsApi, "listTeacherQueue").mockResolvedValue({
      items: [
        {
          translationId: "tr-v2-abc-1",
          studentId: "stu-01",
          studentName: "Nguyễn Minh Anh",
          testId: "test-r-1",
          testTitle: "Cambridge 19 Reading Test 1",
          passageId: "p-1",
          partNumber: 1,
          passageTitle: "Coastal Dunes & Lagoons",
          passageHtml:
            "<p>Paragraph alpha about coastal dunes.</p><p>Paragraph beta about mangrove roots.</p><p>Paragraph gamma about tidal lagoons.</p>",
          segments: [
            {
              key: "A",
              sourceHtml: "<p>Paragraph alpha about coastal dunes.</p>",
              translatedText: "Đoạn A về cồn cát ven biển.",
              status: "SUBMITTED",
            },
            {
              key: "B",
              sourceHtml: "<p>Paragraph beta about mangrove roots.</p>",
              translatedText: "Đoạn B về rễ rừng ngập mặn.",
              status: "SUBMITTED",
            },
            {
              key: "C",
              sourceHtml: "<p>Paragraph gamma about tidal lagoons.</p>",
              translatedText: "Đoạn C về đầm phá thủy triều.",
              status: "SUBMITTED",
            },
          ],
          status: "SUBMITTED",
          textVi: "Đoạn A...\n\nĐoạn B...\n\nĐoạn C...",
          submittedAt: "2026-12-19T08:00:00.000Z",
        },
      ],
      page: 1,
      limit: 50,
      total: 1,
      totalPages: 1,
    });

    const reviewSpy = vi
      .spyOn(readingTranslationsApi, "reviewTranslation")
      .mockResolvedValue({
        translationId: "tr-v2-abc-1",
        studentId: "stu-01",
        studentName: "Nguyễn Minh Anh",
        testId: "test-r-1",
        testTitle: "Cambridge 19 Reading Test 1",
        passageId: "p-1",
        partNumber: 1,
        passageTitle: "Coastal Dunes & Lagoons",
        passageHtml: "",
        status: "DRAFT",
        verdict: "NEEDS_REVISION",
        textVi: "",
        teacherFeedback: "Cần dịch rõ nghĩa hơn ở đoạn B.",
      });

    vi.spyOn(studentAssignmentsApi, "reviewTranslation");

    renderWithQuery(<TeacherTranslationsPage />);

    // Tabs: Chờ chấm / Đã chấm
    expect(await screen.findByRole("tab", { name: /Chờ chấm/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Đã chấm/i })).toBeInTheDocument();

    // Side-by-side bilingual table headers
    expect(await screen.findByText("Đoạn gốc")).toBeInTheDocument();
    expect(screen.getByText("Bản dịch của học viên")).toBeInTheDocument();

    // Labeled paragraphs A, B, C
    expect(screen.getByText("A")).toBeInTheDocument();
    expect(screen.getByText("B")).toBeInTheDocument();
    expect(screen.getByText("C")).toBeInTheDocument();
    expect(await screen.findByText(/Paragraph beta about mangrove roots/i)).toBeInTheDocument();
    expect(screen.getByText(/Đoạn B về rễ rừng ngập mặn/i)).toBeInTheDocument();

    // Verdict radios/buttons: Đạt / Cần dịch lại
    const needsRevisionRadio = screen.getByRole("radio", { name: /Cần dịch lại/i });
    fireEvent.click(needsRevisionRadio);

    // Optional comment + submit CTA
    const commentBox = screen.getByLabelText(/Nhận xét/i);
    fireEvent.change(commentBox, { target: { value: "Cần dịch rõ nghĩa hơn ở đoạn B." } });
    fireEvent.click(screen.getByRole("button", { name: /Gửi kết quả/i }));

    await waitFor(() => {
      expect(reviewSpy).toHaveBeenCalledWith(
        "tr-v2-abc-1",
        expect.objectContaining({
          decision: "NEEDS_REVISION",
          verdict: "NEEDS_REVISION",
          feedback: "Cần dịch rõ nghĩa hơn ở đoạn B.",
        }),
      );
    });

    // Server-side tab filter: initial pending call & switching to Đã chấm triggers queueTab: "reviewed"
    expect(listSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queueTab: "pending" }),
    );
    fireEvent.click(screen.getByRole("tab", { name: /Đã chấm/i }));
    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queueTab: "reviewed" }),
      );
    });
  });
});
