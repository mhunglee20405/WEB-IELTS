/**
 * Safely chains `.lean()` onto a Mongoose query when available.
 * Preserves compatibility with lightweight Jest query mocks that omit `.lean()`.
 */
export function leanIfAvailable<T = any>(query: T): T {
  return query && typeof (query as any).lean === 'function'
    ? (query as any).lean()
    : query;
}
