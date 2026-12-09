import { apiRequest, buildQueryString } from "../client";
import type { NotificationItem, NotificationType, PaginatedResponse } from "../types";

export interface ListNotificationsQuery {
  page?: number;
  limit?: number;
  read?: boolean;
  isRead?: boolean;
}

interface RawNotificationRecord {
  id?: string;
  _id?: string;
  type?: NotificationType;
  title?: string;
  message?: string;
  body?: string;
  read?: boolean;
  isRead?: boolean;
  targetUrl?: string;
  payload?: { targetUrl?: string; [key: string]: unknown };
  createdAt?: string;
}

function normalizeNotificationItem(raw: RawNotificationRecord): NotificationItem {
  return {
    id: String(raw.id ?? raw._id ?? ""),
    type: (raw.type ?? "other") as NotificationType,
    title: raw.title ?? "Thông báo hệ thống",
    message: raw.message ?? raw.body ?? "",
    read: raw.read !== undefined ? Boolean(raw.read) : Boolean(raw.isRead),
    targetUrl:
      raw.targetUrl ??
      (raw.payload && typeof raw.payload.targetUrl === "string"
        ? raw.payload.targetUrl
        : undefined),
    createdAt: raw.createdAt ?? new Date().toISOString(),
  };
}

export const notificationsApi = {
  async list(
    query: ListNotificationsQuery = {},
  ): Promise<PaginatedResponse<NotificationItem>> {
    const isRead = query.isRead !== undefined ? query.isRead : query.read;
    const params: Record<string, string | number | boolean | undefined> = { ...query };
    if (isRead !== undefined) {
      params.isRead = isRead;
      params.read = isRead;
    }
    const qs = buildQueryString(params);
    const raw = await apiRequest<{
      items?: RawNotificationRecord[];
      page?: number;
      limit?: number;
      total?: number;
      totalPages?: number;
    }>({
      method: "GET",
      path: `/notifications${qs}`,
    });

    const items = (raw.items ?? []).map(normalizeNotificationItem);
    const limit = raw.limit ?? query.limit ?? 20;
    const total = raw.total ?? items.length;
    const page = raw.page ?? query.page ?? 1;
    const totalPages = raw.totalPages ?? Math.max(1, Math.ceil(total / Math.max(1, limit)));

    return {
      items,
      page,
      limit,
      total,
      totalPages,
    };
  },

  async markAsRead(id: string): Promise<NotificationItem> {
    const raw = await apiRequest<RawNotificationRecord>({
      method: "PATCH",
      path: `/notifications/${encodeURIComponent(id)}/read`,
    });
    return normalizeNotificationItem(raw);
  },

  markAllAsRead(): Promise<{ modifiedCount: number }> {
    return apiRequest<{ modifiedCount: number }>({
      method: "PATCH",
      path: "/notifications/read-all",
    });
  },
};

