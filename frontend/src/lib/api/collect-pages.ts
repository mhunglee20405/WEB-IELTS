import type { PaginatedResponse } from "./types";

const MAX_PAGES = 50;

/** Avoid acting on a partial batch when a page is missing or pagination goes off the rails. */
export async function collectPages<T extends { id: string }>(
  load: (page: number) => Promise<PaginatedResponse<T>>,
): Promise<PaginatedResponse<T>> {
  const first = await load(1);
  const items = new Map(first.items.map((item) => [item.id, item]));
  if (!Number.isInteger(first.totalPages) || first.totalPages > MAX_PAGES) {
    throw new Error("Không thể tải đầy đủ danh sách. Vui lòng thử lại.");
  }
  for (let page = 2; page <= first.totalPages; page++) {
    const next = await load(page);
    if (!next.items.length) throw new Error("Danh sách đã thay đổi. Vui lòng tải lại.");
    for (const item of next.items) items.set(item.id, item);
  }
  return { ...first, items: Array.from(items.values()) };
}
