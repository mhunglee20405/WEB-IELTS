import { apiRequest, buildQueryString } from "../client";
import type { AuditLogItem, ListAuditLogsQuery, PaginatedResponse } from "../types";

interface RawAuditActorObject {
  _id?: string;
  id?: string;
  fullName?: string;
  name?: string;
  email?: string;
}

interface RawAuditLogRecord {
  _id?: string;
  id?: string;
  action?: string;
  actor?: string | RawAuditActorObject | null;
  actorId?: string | RawAuditActorObject | null;
  actorName?: string;
  actorEmail?: string;
  performedBy?: string;
  entityType?: string;
  targetType?: string;
  resourceType?: string;
  entityId?: string;
  targetId?: string;
  resourceId?: string;
  metadata?: Record<string, unknown> | null;
  details?: Record<string, unknown> | null;
  createdAt?: string | Date;
  timestamp?: string | Date;
  occurredAt?: string | Date;
}

function normalizeAuditLogItem(raw: RawAuditLogRecord, idx: number): AuditLogItem {
  let actor = "Hệ thống";
  let actorEmail: string | undefined = raw.actorEmail;

  if (typeof raw.actor === "string" && raw.actor.trim()) {
    actor = raw.actor.trim();
  } else if (raw.actor && typeof raw.actor === "object") {
    actor =
      raw.actor.fullName ||
      raw.actor.name ||
      raw.actor.email ||
      raw.actor.id ||
      raw.actor._id ||
      "Hệ thống";
    actorEmail = actorEmail ?? raw.actor.email;
  } else if (raw.actorId && typeof raw.actorId === "object") {
    actor =
      raw.actorId.fullName ||
      raw.actorId.name ||
      raw.actorId.email ||
      raw.actorId.id ||
      raw.actorId._id ||
      "Hệ thống";
    actorEmail = actorEmail ?? raw.actorId.email;
  } else if (raw.actorName?.trim()) {
    actor = raw.actorName.trim();
  } else if (raw.performedBy?.trim()) {
    actor = raw.performedBy.trim();
  } else if (raw.actorEmail?.trim()) {
    actor = raw.actorEmail.trim();
  } else if (typeof raw.actorId === "string" && raw.actorId.trim()) {
    actor = raw.actorId.trim();
  }

  const rawDate = raw.createdAt ?? raw.timestamp ?? raw.occurredAt;
  const createdAt =
    rawDate instanceof Date
      ? rawDate.toISOString()
      : typeof rawDate === "string" && rawDate.trim()
        ? new Date(rawDate).toISOString()
        : new Date().toISOString();

  const rawEntityId = raw.entityId ?? raw.targetId ?? raw.resourceId;
  const rawMetadata =
    raw.metadata && typeof raw.metadata === "object"
      ? raw.metadata
      : raw.details && typeof raw.details === "object"
        ? raw.details
        : undefined;

  return {
    id: String(raw.id ?? raw._id ?? `audit-${idx + 1}`),
    action: String(raw.action ?? "UNKNOWN_ACTION"),
    actor,
    actorEmail,
    entityType: String(raw.entityType ?? raw.targetType ?? raw.resourceType ?? "system"),
    entityId: rawEntityId ? String(rawEntityId) : undefined,
    metadata: rawMetadata,
    createdAt,
  };
}

export const auditApi = {
  async list(params: ListAuditLogsQuery = {}): Promise<PaginatedResponse<AuditLogItem>> {
    const qs = buildQueryString({ ...params });
    const raw = await apiRequest<unknown>({
      method: "GET",
      path: `/audit-logs${qs}`,
    });

    if (Array.isArray(raw)) {
      const items = raw.map((entry, idx) =>
        normalizeAuditLogItem((entry ?? {}) as RawAuditLogRecord, idx),
      );
      const limit = params.limit ?? Math.max(1, items.length);
      return {
        items,
        page: params.page ?? 1,
        limit,
        total: items.length,
        totalPages: 1,
      };
    }

    const obj = (raw ?? {}) as {
      items?: RawAuditLogRecord[];
      data?: RawAuditLogRecord[];
      page?: number;
      limit?: number;
      total?: number;
      totalPages?: number;
    };
    const rawList = Array.isArray(obj.items)
      ? obj.items
      : Array.isArray(obj.data)
        ? obj.data
        : [];
    const items = rawList.map((entry, idx) => normalizeAuditLogItem(entry ?? {}, idx));
    const page = Number(obj.page ?? params.page ?? 1);
    const limit = Number(obj.limit ?? params.limit ?? 20);
    const total = Number(obj.total ?? items.length);
    const totalPages = Number(
      obj.totalPages ?? Math.max(1, Math.ceil(total / Math.max(1, limit))),
    );

    return {
      items,
      page,
      limit,
      total,
      totalPages,
    };
  },
};
