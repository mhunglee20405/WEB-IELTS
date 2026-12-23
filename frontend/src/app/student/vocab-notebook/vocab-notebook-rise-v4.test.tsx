import { notebookCsv } from "./notebook-export";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentVocabNotebookPage from "@/app/student/vocab-notebook/page";
import { vocabularyApi } from "@/lib/api/endpoints/vocabulary";
import type { UserVocabNotebookListResponse } from "@/lib/api/types";

vi.mock("next/script", async () => {
  const { useEffect } = await import("react");
  return { default: function GoogleScript({ onReady }: { onReady: () => void }) {
    useEffect(() => { onReady(); }, [onReady]);
    return null;
  } };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function mockGoogle(approved: boolean) {
  vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "test.apps.googleusercontent.com");
  const initTokenClient = vi.fn(options => ({
    requestAccessToken: () => options.callback(approved
      ? { access_token: "test-token", scope: "https://www.googleapis.com/auth/drive.file" }
      : { error: "access_denied" }),
  }));
  vi.stubGlobal("google", { accounts: { oauth2: { initTokenClient } } });
  return initTokenClient;
}

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const NOW_VN_ISO = "2026-12-19T08:30:00.000Z"; // 15:30 VN on 19/12/2026
const YESTERDAY_VN_ISO = "2026-12-18T02:15:00.000Z"; // 09:15 VN on 18/12/2026

function buildMockNotebookResponse(): UserVocabNotebookListResponse {
  return {
    items: [
      {
        id: "v-1",
        userId: "stu-01",
        passageId: "part-r1-p1",
        testId: "exam-read-full-01",
        sourcePassageTitle: "Urban Microclimates",
        sourceTestTitle: "Cambridge 19 Reading Test 1",
        word: "mitigation",
        partOfSpeech: "n",
        ipa: "/ˌmɪt.ɪˈɡeɪ.ʃən/",
        meaningVi: "sự giảm nhẹ",
        contextSentence: "Heat mitigation strategies reduce urban energy peaks.",
        status: "learning",
        createdAt: NOW_VN_ISO,
        updatedAt: NOW_VN_ISO,
      },
      {
        id: "v-2",
        userId: "stu-01",
        passageId: "part-r1-p2",
        testId: "exam-read-full-01",
        sourcePassageTitle: "Tidal Lagoons",
        sourceTestTitle: "Cambridge 19 Reading Test 1",
        word: "estuary",
        partOfSpeech: "n",
        ipa: "/ˈes.tʃu.ə.ri/",
        meaningVi: "cửa sông",
        contextSentence: "Birds feed along the shallow estuary at low tide.",
        status: "mastered",
        createdAt: YESTERDAY_VN_ISO,
        updatedAt: YESTERDAY_VN_ISO,
      },
    ],
    total: 2,
    page: 1,
    limit: 15,
    totalPages: 1,
    stats: { total: 2, learningCount: 1, masteredCount: 1 },
    summary: {
      totalCount: 2,
      learningCount: 1,
      masteredCount: 1,
      savedTodayCount: 1,
    },
    sources: [
      { passageId: "part-r1-p1", passageTitle: "Urban Microclimates", count: 1 },
      { passageId: "part-r1-p2", passageTitle: "Tidal Lagoons", count: 1 },
    ],
  };
}

describe("Screen 5 SoTuVung — Web-Native RISE 4.0 Vocabulary Notebook", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders RISE 4.0 summary stats, groups entries by Vietnam saved date, toggles learning↔mastered, filters by search, and offers CSV export without claiming a sync", async () => {
    const listSpy = vi
      .spyOn(vocabularyApi, "listNotebook")
      .mockResolvedValue(buildMockNotebookResponse());
    const toggleSpy = vi
      .spyOn(vocabularyApi, "updateNotebookStatus")
      .mockImplementation(async (id, nextStatus) => {
        const found = buildMockNotebookResponse().items.find((i) => i.id === id)!;
        return { ...found, status: nextStatus };
      });

    renderWithQuery(<StudentVocabNotebookPage />);

    // Summary stats labels required by RISE 4.0 SoTuVung spec
    expect(await screen.findByText("Từ bạn đã lưu")).toBeInTheDocument();
    expect(screen.getByText("Lưu hôm nay")).toBeInTheDocument();
    expect(screen.getAllByText("Đang học").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Đã thuộc").length).toBeGreaterThanOrEqual(1);

    expect(screen.getByRole("button", { name: /Tải CSV/i })).toBeInTheDocument();
    expect(screen.queryByText(/Đã xuất/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Xuất Google|Thêm từ thủ công/i })).not.toBeInTheDocument();

    // Grouped by Vietnam saved date (Theo ngày lưu)
    expect(await screen.findByText(/Theo ngày lưu/i)).toBeInTheDocument();
    expect(screen.getByText(/19\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/18\/12\/2026/)).toBeInTheDocument();

    // Vietnam saved time HH:mm shown
    expect(screen.getByText("15:30")).toBeInTheDocument();
    expect(screen.getByText("09:15")).toBeInTheDocument();

    // 1-click clickable passage link
    expect(screen.getByRole("link", { name: /Urban Microclimates/i })).toHaveAttribute(
      "href",
      "/student/practice/exam-read-full-01?partId=part-r1-p1",
    );

    // 1-click Đang học ↔ Đã thuộc toggle
    const toggleButtons = screen.getAllByTitle(/Bấm để chuyển nhanh trạng thái/i);
    fireEvent.click(toggleButtons[0]!);
    await waitFor(() => {
      expect(toggleSpy).toHaveBeenCalledWith("v-1", "mastered");
    });

    // Filter by search
    const searchInput = screen.getByPlaceholderText(/Tìm từ vựng/i);
    fireEvent.change(searchInput, { target: { value: "estuary" } });
    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({ search: "estuary" }),
      );
    });
  });
});

it("creates a new Google Sheet with all notebook pages and literal text cells", async () => {
  const init = mockGoogle(true);
  const data = buildMockNotebookResponse();
  data.items[0]!.personalNote = "=1+2";
  vi.spyOn(vocabularyApi, "listNotebook").mockImplementation(async query =>
    query?.limit === 100 ? { ...data, totalPages: 2, items: [data.items[query.page! - 1]!] } : data);
  const send = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ spreadsheetId: "sheet-1" }) });
  vi.stubGlobal("fetch", send);
  renderWithQuery(<StudentVocabNotebookPage />);
  await screen.findAllByText("mitigation");
  fireEvent.click(screen.getByRole("button", { name: "Tạo Google Sheets" }));
  expect(await screen.findByRole("link", { name: "Mở Google Sheets" })).toHaveAttribute(
    "href", "https://docs.google.com/spreadsheets/d/sheet-1/edit",
  );
  expect(init).toHaveBeenCalledWith(expect.objectContaining({
    client_id: "test.apps.googleusercontent.com", scope: "https://www.googleapis.com/auth/drive.file",
  }));
  expect(send).toHaveBeenCalledTimes(1);
  const [url, request] = send.mock.calls[0]!;
  expect(url).toBe("https://sheets.googleapis.com/v4/spreadsheets?fields=spreadsheetId");
  expect(request.headers.Authorization).toBe("Bearer test-token");
  const rows = JSON.parse(request.body).sheets[0].data[0].rowData;
  expect(rows).toHaveLength(3);
  expect(rows[1].values[5].userEnteredValue).toEqual({ stringValue: "=1+2" });
  expect(rows[2].values[0].userEnteredValue.stringValue).toBe("estuary");
});

it("leaves CSV available and sends nothing when consent is refused", async () => {
  mockGoogle(false);
  vi.spyOn(vocabularyApi, "listNotebook").mockResolvedValue(buildMockNotebookResponse());
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  renderWithQuery(<StudentVocabNotebookPage />);
  await screen.findAllByText("mitigation");
  fireEvent.click(screen.getByRole("button", { name: "Tạo Google Sheets" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Chưa được cấp quyền");
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Tải CSV" })).toBeEnabled();
});

it("quotes exported vocabulary and protects spreadsheet cells", () => {
  const entry = buildMockNotebookResponse().items[0]!;
  const csv = notebookCsv([{ ...entry, word: "=1+2", meaningVi: 'Ví dụ, "câu"' }]);
  expect(csv).toContain(`"'=1+2"`);
  expect(csv).toContain('"Ví dụ, ""câu"""');
});
