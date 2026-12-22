import { lessonsApi } from "@/lib/api/endpoints";
import type { Lesson } from "@/lib/api/types";

const MAX_LESSON_PAGES = 10;

export async function fetchAllLessonsForProgress(): Promise<Lesson[]> {
  const firstPage = await lessonsApi.list({ page: 1, limit: 100 });
  const items = [...firstPage.items];
  const totalPages = Math.min(firstPage.totalPages ?? 1, MAX_LESSON_PAGES);
  if (totalPages > 1) {
    const rest = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, i) =>
        lessonsApi.list({ page: i + 2, limit: 100 }),
      ),
    );
    for (const pageRes of rest) {
      items.push(...pageRes.items);
    }
  }
  return items;
}
