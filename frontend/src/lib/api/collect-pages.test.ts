import { describe, expect, it, vi } from "vitest";
import { collectPages } from "./collect-pages";

describe("collectPages", () => {
  const page = { items: [{ id: "one" }], page: 1, limit: 1, total: 2, totalPages: 2 };
  it("combines pages and removes duplicates", async () => {
    const load = vi.fn().mockResolvedValueOnce(page)
      .mockResolvedValueOnce({ ...page, items: [{ id: "one" }, { id: "two" }] });
    expect((await collectPages(load)).items).toEqual([{ id: "one" }, { id: "two" }]);
  });
  it("never exposes an incomplete batch after an empty page or excessive page count", async () => {
    const load = vi.fn().mockResolvedValueOnce({ ...page, totalPages: 51 })
      .mockResolvedValueOnce({ ...page, totalPages: 3 })
      .mockResolvedValueOnce({ ...page, items: [] });
    await expect(collectPages(load)).rejects.toThrow();
    expect(load).toHaveBeenCalledTimes(1);
    await expect(collectPages(load)).rejects.toThrow();
    expect(load).toHaveBeenCalledTimes(3);
  });
});
