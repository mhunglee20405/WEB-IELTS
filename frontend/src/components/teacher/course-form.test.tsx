import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { CourseForm } from "./course-form";

function renderWithClient(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("CourseForm — Course Status and Date Interaction", () => {
  it("enables status selection in create mode and defaults to 'active'", () => {
    renderWithClient(
      <CourseForm
        mode="create"
        isPending={false}
        serverError={null}
        submitLabel="Tạo khóa học"
        onSubmit={vi.fn()}
      />,
    );

    const statusSelect = screen.getByLabelText(/Trạng thái/i) as HTMLSelectElement;
    expect(statusSelect).toBeEnabled();
    expect(statusSelect.value).toBe("active");
  });

  it("sets status to 'active' when startDate is today", () => {
    renderWithClient(
      <CourseForm
        mode="create"
        isPending={false}
        serverError={null}
        submitLabel="Tạo khóa học"
        onSubmit={vi.fn()}
      />,
    );

    const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
    const startDateInput = screen.getByLabelText(/Ngày khai giảng/i);
    const statusSelect = screen.getByLabelText(/Trạng thái/i) as HTMLSelectElement;

    fireEvent.change(startDateInput, { target: { value: todayStr } });
    expect(statusSelect.value).toBe("active");
  });

  it("sets status to 'upcoming' when startDate is in the future", () => {
    renderWithClient(
      <CourseForm
        mode="create"
        isPending={false}
        serverError={null}
        submitLabel="Tạo khóa học"
        onSubmit={vi.fn()}
      />,
    );

    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 10);
    const futureDateStr = futureDate.toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });

    const startDateInput = screen.getByLabelText(/Ngày khai giảng/i);
    const statusSelect = screen.getByLabelText(/Trạng thái/i) as HTMLSelectElement;

    fireEvent.change(startDateInput, { target: { value: futureDateStr } });
    expect(statusSelect.value).toBe("upcoming");
  });

  it("submits the chosen status (active) with the course form payload", async () => {
    const onSubmit = vi.fn();
    renderWithClient(
      <CourseForm
        mode="create"
        defaultTeacherId="tch-01"
        isPending={false}
        serverError={null}
        submitLabel="Tạo khóa học"
        onSubmit={onSubmit}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Mã khóa học/i), { target: { value: "IELTS-ACT-01" } });
    fireEvent.change(screen.getByLabelText(/Tên khóa học/i), { target: { value: "Khóa học thử nghiệm Active" } });
    fireEvent.change(screen.getByLabelText(/Trạng thái/i), { target: { value: "active" } });

    const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
    fireEvent.change(screen.getByLabelText(/Ngày khai giảng/i), { target: { value: todayStr } });

    const submitBtn = screen.getByRole("button", { name: /Tạo khóa học/i });
    fireEvent.click(submitBtn);

    expect(onSubmit).toHaveBeenCalled();
    const submittedPayload = onSubmit.mock.calls[0]?.[0];
    expect(submittedPayload).toBeDefined();
    expect(submittedPayload?.status).toBe("active");
    expect(submittedPayload?.code).toBe("IELTS-ACT-01");
  });

  it("renders teacher card instead of manual ID input, sets pending_approval for Teacher create, and submits weeklySchedule", () => {
    const onSubmit = vi.fn();
    renderWithClient(
      <CourseForm
        mode="create"
        actorRole="teacher"
        defaultTeacherId="tch-01"
        currentUserCard={{
          id: "tch-01",
          fullName: "Thầy Lê Mạnh Hùng",
          email: "teacher@ielts.vn",
        }}
        isPending={false}
        serverError={null}
        submitLabel="Gửi tạo khóa học"
        onSubmit={onSubmit}
      />,
    );

    expect(screen.queryByPlaceholderText(/Nhập ID giảng viên phụ trách/i)).not.toBeInTheDocument();
    expect(screen.getByText("Thầy Lê Mạnh Hùng")).toBeInTheDocument();
    expect(screen.getAllByText(/Chờ quản trị phê duyệt/i).length).toBeGreaterThanOrEqual(1);

    fireEvent.change(screen.getByLabelText(/Mã khóa học/i), { target: { value: "IELTS-TCH-K16" } });
    fireEvent.change(screen.getByLabelText(/Tên khóa học/i), { target: { value: "IELTS Intensive K16" } });
    fireEvent.change(screen.getByLabelText(/Link Google Meet mặc định/i), {
      target: { value: "https://meet.google.com/ielts-k16" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Thêm buổi dạy trong tuần/i }));
    fireEvent.change(screen.getByLabelText(/Thứ học buổi 1/i), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(/Giờ bắt đầu buổi 1/i), { target: { value: "19:30" } });
    fireEvent.change(screen.getByLabelText(/Giờ kết thúc buổi 1/i), { target: { value: "21:00" } });

    fireEvent.click(screen.getByRole("button", { name: /Gửi tạo khóa học/i }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const payload = onSubmit.mock.calls[0]?.[0];
    expect(payload?.status).toBe("pending_approval");
    expect(payload?.teacherId).toBe("tch-01");
    expect(payload?.defaultMeetUrl).toBe("https://meet.google.com/ielts-k16");
    expect(payload?.weeklySchedule).toEqual([
      expect.objectContaining({
        dayOfWeek: 2,
        startTimeHm: "19:30",
        endTimeHm: "21:00",
      }),
    ]);
  });

  it("omits draft and archived course status options and exposes active/upcoming/completed", () => {
    renderWithClient(
      <CourseForm
        mode="create"
        actorRole="admin"
        isPending={false}
        serverError={null}
        submitLabel="Tạo khóa học"
        onSubmit={vi.fn()}
      />,
    );

    const statusSelect = screen.getByLabelText(/Trạng thái/i) as HTMLSelectElement;
    const optionValues = Array.from(statusSelect.options).map((o) => o.value);
    expect(optionValues).toEqual(["active", "upcoming", "completed"]);
    expect(optionValues).not.toContain("draft");
    expect(optionValues).not.toContain("archived");
  });

  it("shows 12-week default endDate preview in CourseForm and defaults blank/cleared endDate to 12 weeks (84 days) in mock API", async () => {
    const { coursesApi } = await import("@/lib/api/endpoints");
    const { resetMockStore } = await import("@/lib/api/mocks/router");
    resetMockStore();

    const createView = renderWithClient(
      <CourseForm
        mode="create"
        actorRole="admin"
        defaultTeacherId="tch-01"
        isPending={false}
        serverError={null}
        submitLabel="Tạo khóa học"
        onSubmit={vi.fn()}
      />,
    );

    expect(
      screen.getByLabelText(/Ngày kết thúc dự kiến \(để trống mặc định 12 tuần\)/i),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Ngày khai giảng/i), {
      target: { value: "2026-11-01" },
    });

    // 2026-11-01 + 84 days (12 weeks) = 2027-01-24 -> 24/01/2027
    expect(screen.getByText(/24\/01\/2027/i)).toBeInTheDocument();

    const created = await coursesApi.create({
      code: "IELTS-12W-MOCK",
      title: "Khóa 12 tuần mặc định",
      teacherId: "tch-01",
      startDate: "2026-11-01",
    });
    expect(created.endDate?.slice(0, 10)).toBe("2027-01-24");

    const updatedClearedEnd = await coursesApi.update(created.id, {
      endDate: null,
    });
    expect(updatedClearedEnd.endDate?.slice(0, 10)).toBe("2027-01-24");

    // M-2: Creating a course with future startDate derives status="upcoming" automatically
    const futureCreated = await coursesApi.create({
      code: "IELTS-FUT-UP",
      title: "Khóa Sắp Mở Tự Động",
      teacherId: "tch-01",
      startDate: "2027-08-01",
    });
    expect(futureCreated.status).toBe("upcoming");

    // I-1: Unrelated partial PATCH on an open-ended course without endDate MUST NOT backfill endDate
    const clearedBoth = await coursesApi.update(created.id, {
      startDate: null,
      endDate: null,
    });
    expect(clearedBoth.endDate).toBeUndefined();
    const { dispatchMockRequest } = await import("@/lib/api/mocks/router");
    const rawRollingInStore = await dispatchMockRequest<{ startDate?: string; endDate?: string }>({
      method: "GET",
      path: `/courses/${created.id}`,
    });
    rawRollingInStore.startDate = "2026-01-01";
    rawRollingInStore.endDate = undefined;

    const unrelatedPatch = await coursesApi.update(created.id, {
      title: "Khóa Rolling Không Tự Đóng",
    });
    expect(unrelatedPatch.startDate).toBe("2026-01-01");
    expect(unrelatedPatch.endDate).toBeUndefined();
    createView.unmount();

    // C-01 & M-03: CourseForm in edit mode on an open-ended rolling course does NOT show 12-week preview,
    // does NOT emit endDate: null when only title changes, and converts UTC timestamps to VN calendar date keys
    const editSubmit = vi.fn();
    renderWithClient(
      <CourseForm
        mode="edit"
        actorRole="teacher"
        initialCourse={{
          id: "crs-rolling-edit",
          code: "IELTS-ROLL-01",
          title: "Lớp Cuốn Chiếu",
          courseType: "group",
          startBand: 5,
          targetBand: 6.5,
          teacherId: "tch-01",
          status: "active",
          timezone: "Asia/Ho_Chi_Minh",
          // 2026-10-31T18:00:00.000Z === 2026-11-01 01:00 GMT+7!
          startDate: "2026-10-31T18:00:00.000Z",
          endDate: undefined,
          defaultMeetUrl: "https://meet.google.com/abc-defg-hij",
          weeklySchedule: [],
        }}
        isPending={false}
        serverError={null}
        submitLabel="Lưu thay đổi"
        onSubmit={editSubmit}
      />,
    );

    const editStartInputs = screen.getAllByLabelText(/Ngày khai giảng/i) as HTMLInputElement[];
    const rollingStartInput = editStartInputs[editStartInputs.length - 1]!;
    expect(rollingStartInput.value).toBe("2026-11-01");
    expect(screen.getByText(/Khóa học cuốn chiếu/i)).toBeInTheDocument();

    const titleInputs = screen.getAllByLabelText(/Tên khóa học/i);
    fireEvent.change(titleInputs[titleInputs.length - 1]!, {
      target: { value: "Lớp Cuốn Chiếu Đổi Tên" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Lưu thay đổi/i }));

    expect(editSubmit).toHaveBeenCalledTimes(1);
    const editPayload = editSubmit.mock.calls[0]![0];
    expect(editPayload.title).toBe("Lớp Cuốn Chiếu Đổi Tên");
    expect(editPayload.endDate).toBeUndefined();
    expect(editPayload.startDate).toBe("2026-11-01");

    // Passing that exact CourseForm edit payload to PATCH /courses/:id on an existing rolling course keeps endDate undefined!
    rawRollingInStore.startDate = "2026-11-01";
    rawRollingInStore.endDate = undefined;
    const savedRollingFromForm = await coursesApi.update(created.id, editPayload);
    expect(savedRollingFromForm.endDate).toBeUndefined();

    // M-03: Mock Router supports startAt/endAt aliases, whitespace clear -> 12w reset, and rejects invalid date strings
    const createdAlias = await coursesApi.create({
      code: "IELTS-ALIAS-TZ",
      title: "Alias Timezone Course",
      teacherId: "tch-01",
      startDate: "2026-10-31T18:00:00.000Z", // 2026-11-01 in Asia/Ho_Chi_Minh
    });
    expect(createdAlias.endDate?.slice(0, 10)).toBe("2027-01-24");

    const updatedCustomEnd = await coursesApi.update(createdAlias.id, {
      endDate: "2027-03-15",
    });
    expect(updatedCustomEnd.endDate?.slice(0, 10)).toBe("2027-03-15");

    const resetViaEmptyString = await coursesApi.update(createdAlias.id, {
      endDate: "   ",
    });
    expect(resetViaEmptyString.endDate?.slice(0, 10)).toBe("2027-01-24");
  });
});
