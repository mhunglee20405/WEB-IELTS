import { beforeEach, describe, expect, it } from "vitest";
import type { Assignment, ExtensionRequestItem, PaginatedResponse, PenaltyRecord } from "../types";
import { dispatchMockRequest as dispatch, resetMockStore } from "./router";

describe("mock delivery and batch review contracts", () => {
  beforeEach(resetMockStore);
  const login = (role: string) => dispatch({ method: "POST", path: "/auth/login",
    body: { email: role + "@ielts.vn", password: "mock-password" } });
  const dateVn = "2035-01-15";
  const create = (title: string) => dispatch<Assignment>({ method: "POST", path: "/assignments",
    body: { courseId: "crs-01", exerciseId: "ex-read-01", title, assignedDate: dateVn,
      dueAt: dateVn + "T17:00:00+07:00", idempotencyKey: "retry" } });

  it("replays an identical assignment only and rejects a changed payload", async () => {
    await login("teacher");
    const initial = await create("English");
    expect((await create("English")).id).toBe(initial.id);
    await expect(create("New title")).rejects.toMatchObject({ statusCode: 409 });
  });

  it("rejects missing or stale expected items before applying the teacher decision", async () => {
    await login("teacher");
    await create("Reading");
    await login("student");
    const { batchGroupId } = await dispatch<{ batchGroupId: string }>({ method: "POST", path: "/extensions/day",
      body: { dateVn, requestManualReview: true, extendDays: 1, reason: "Family vacation" } });
    await login("teacher");
    const { items } = await dispatch<PaginatedResponse<ExtensionRequestItem>>({ method: "GET", path: "/extensions/pending" });
    const expected = items.filter((row) => row.batchGroupId === batchGroupId).map((row) => row.reviewItem);
    expect(expected).toHaveLength(1);
    const review = (expectedItems?: unknown[]) => dispatch({ method: "PATCH",
      path: "/extensions/batch/" + batchGroupId + "/review", body: { status: "approved", expectedItems } });
    await expect(review()).rejects.toMatchObject({ statusCode: 400 });
    await expect(review(["outdated"])).rejects.toMatchObject({ statusCode: 409 });
    await expect(review(expected)).resolves.toMatchObject({ reviewedCount: 1 });
    await expect(review(expected)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("disables attempts for penalties with no remaining assignment", async () => {
    await login("student");
    const summary = await dispatch<{ transactions: PenaltyRecord[] }>({
      method: "GET", path: "/penalties/my-summary?month=2026-11",
    });
    expect(summary.transactions[0]?.canAttempt).toBe(false);
  });
});
