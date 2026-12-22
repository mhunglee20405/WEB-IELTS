import {
  assignmentsApi,
  coursesApi,
  mediaApi,
  penaltiesApi,
  studentAssignmentsApi,
  studySessionsApi,
  translationsApi,
  usersApi,
} from "@/lib/api/endpoints";
import { collectPages } from "@/lib/api/collect-pages";
import { resolveDirectUploadUrl } from "@/lib/api/client";
import { ApiError } from "@/lib/api/error";
import type {
  Assignment,
  Course,
  CourseStudent,
  PenaltyRecord,
  StudentAssignmentSummary,
  TeacherStudySummaryItem,
  TranslationQueueItem,
  TranslationWorkspace,
} from "@/lib/api/types";
import { isMockApiMode } from "@/lib/env";

export type { TranslationQueueItem };

export interface TeacherStudentEntry extends CourseStudent {
  courses: Array<{
    id: string;
    code: string;
    title: string;
    courseType?: "1:1" | "group";
  }>;
  totalStudySeconds: number;
  last7DaysStudySeconds: number;
  lastActiveAt: string | null;
}

export async function fetchAllCourses(): Promise<Course[]> {
  const res = await coursesApi.list({ limit: 100 });
  return res.totalPages > 1
    ? (await collectPages(page => page === 1 ? Promise.resolve(res) : coursesApi.list({ page, limit: 100 }))).items
    : res.items;
}

export async function fetchTeacherStudentDirectory(
  coursesInput?: Course[],
): Promise<TeacherStudentEntry[]> {
  const courses = coursesInput ?? (await fetchAllCourses());
  if (courses.length === 0) {
    return [];
  }

  const [rosters, studySummaryRes] = await Promise.all([
    Promise.all(
      courses.map(async (course) => {
        try {
          const res = await coursesApi.listStudents(course.id, { limit: 100 });
          return { course, students: res.items };
        } catch {
          return { course, students: [] as CourseStudent[] };
        }
      }),
    ),
    studySessionsApi
      .getTeacherSummary()
      .catch(() => ({ items: [] as TeacherStudySummaryItem[] })),
  ]);

  const studyMap = new Map<string, TeacherStudySummaryItem>();
  for (const item of studySummaryRes.items) {
    studyMap.set(item.studentId, item);
  }

  const map = new Map<string, TeacherStudentEntry>();
  for (const { course, students } of rosters) {
    for (const student of students) {
      const existing = map.get(student.studentId);
      const courseMeta = {
        id: course.id,
        code: course.code,
        title: course.title,
        courseType: course.courseType,
      };
      if (existing) {
        if (!existing.courses.some((c) => c.id === course.id)) {
          existing.courses.push(courseMeta);
        }
      } else {
        const study = studyMap.get(student.studentId);
        map.set(student.studentId, {
          ...student,
          courses: [courseMeta],
          totalStudySeconds: study?.totalStudySeconds ?? 0,
          last7DaysStudySeconds: study?.last7DaysStudySeconds ?? 0,
          lastActiveAt: study?.lastActiveAt ?? null,
        });
      }
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    a.fullName.localeCompare(b.fullName, "vi"),
  );
}

type CourseWithLegacyId = Course & { _id?: string };
type AssignmentWithLegacyFields = Omit<Assignment, "courseId"> & {
  _id?: string;
  courseId?: string | { id?: string; _id?: string; title?: string } | null;
};

export async function fetchAllTeacherAssignments(
  coursesInput?: Course[],
): Promise<Assignment[]> {
  const courses = coursesInput ?? (await fetchAllCourses());
  if (courses.length === 0) {
    return [];
  }

  const lists = await Promise.all(
    courses.map(async (course) => {
      const cId = course.id || (course as CourseWithLegacyId)._id;
      if (!cId) return [] as Assignment[];
      try {
        const res = await assignmentsApi.listByCourse(cId, { limit: 100 });
        const rows = res.totalPages > 1
          ? await collectPages(page => page === 1 ? Promise.resolve(res) : assignmentsApi.listByCourse(cId, { page, limit: 100 }))
          : res;
        return (rows.items ?? []).map((rawItem) => {
          const item = rawItem as unknown as AssignmentWithLegacyFields;
          const itemId = item.id || item._id;
          const courseObj =
            typeof item.courseId === "object" && item.courseId !== null ? item.courseId : null;
          const aCourseId = courseObj
            ? courseObj.id || courseObj._id
            : item.courseId || cId;
          const aCourseTitle =
            item.courseTitle || courseObj?.title || course.title;
          return {
            ...rawItem,
            id: itemId,
            _id: itemId,
            courseId: aCourseId,
            courseTitle: aCourseTitle,
          } as unknown as Assignment;
        });
      } catch {
        return [] as Assignment[];
      }
    }),
  );

  const unique = new Map<string, Assignment>();
  for (const list of lists) {
    for (const item of list) {
      const key = item.id || (item as Assignment & { _id?: string })._id;
      if (key) {
        unique.set(key, item);
      }
    }
  }

  return Array.from(unique.values()).sort((a, b) =>
    b.assignedDate.localeCompare(a.assignedDate),
  );
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  const runWorker = async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await mapper(items[current]!, current);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

function isIgnorableMissingResourceError(err: unknown): boolean {
  return err instanceof ApiError && (err.statusCode === 404 || err.statusCode === 403);
}

export async function fetchTeacherTranslationQueue(options?: {
  queueTab?: "pending" | "reviewed";
}): Promise<TranslationQueueItem[]> {
  try {
    const res = await translationsApi.getTeacherQueue({
      limit: 100,
      ...(options?.queueTab ? { queueTab: options.queueTab } : {}),
    });
    return res.items;
  } catch (err) {
    if (!(err instanceof ApiError && err.statusCode === 404)) {
      throw err;
    }
  }

  const assignments = await fetchAllTeacherAssignments();
  const readingAssignments = assignments.filter(
    (item) => item.exerciseType === "reading" || !item.exerciseType,
  );
  if (readingAssignments.length === 0) {
    return [];
  }

  const studentRowsByAssignment = await mapWithConcurrency(
    readingAssignments,
    5,
    async (assignment) => {
      try {
        const res = await assignmentsApi.listStudents(assignment.id, { limit: 100 });
        return res.items;
      } catch (err) {
        if (isIgnorableMissingResourceError(err)) {
          return [] as StudentAssignmentSummary[];
        }
        throw err;
      }
    },
  );

  const candidates = studentRowsByAssignment
    .flat()
    .filter(
      (sa) =>
        sa.exerciseType === "reading" &&
        (sa.translationAvailable || sa.translationStatus !== "not_started"),
    );

  const hydrated = await mapWithConcurrency(candidates, 5, async (summary) => {
    try {
      const workspace = await studentAssignmentsApi.getTranslation(
        summary.studentAssignmentId,
      );
      return { summary, workspace };
    } catch (err) {
      if (isIgnorableMissingResourceError(err)) {
        return null;
      }
      throw err;
    }
  });

  const priorityOrder: Record<TranslationWorkspace["status"], number> = {
    submitted: 0,
    needs_revision: 1,
    draft: 2,
    reviewed: 3,
    approved: 3,
    not_started: 4,
  };

  return hydrated
    .filter((entry): entry is TranslationQueueItem => entry !== null)
    .sort((a, b) => priorityOrder[a.workspace.status] - priorityOrder[b.workspace.status]);
}

export async function fetchAllPenaltiesForAudit(): Promise<PenaltyRecord[]> {
  try {
    const res = await penaltiesApi.list({ limit: 100 });
    if (res && Array.isArray(res.items)) {
      return res.items;
    }
  } catch {
    // Fallback to per-student fetch if listing is unavailable
  }

  const studentIds = new Set<string>();

  try {
    const usersRes = await usersApi.list({ role: "student", limit: 100 });
    for (const u of usersRes.items) {
      studentIds.add(u.id);
    }
  } catch {
    const directory = await fetchTeacherStudentDirectory();
    for (const st of directory) {
      studentIds.add(st.studentId);
    }
  }

  const summaries = await Promise.all(
    Array.from(studentIds).map(async (studentId) => {
      try {
        return await penaltiesApi.getByStudent(studentId);
      } catch {
        return null;
      }
    }),
  );

  const records = new Map<string, PenaltyRecord>();
  for (const summary of summaries) {
    if (!summary) continue;
    const items = summary.records || (summary as unknown as { items?: PenaltyRecord[] }).items || [];
    for (const rec of items) {
      records.set(rec.id, rec);
    }
  }

  return Array.from(records.values()).sort(
    (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt),
  );
}

export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/vnd.wave",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/ogg",
  "audio/webm",
  "audio/flac",
  "audio/x-flac",
  "audio/opus",
]);

export const MAX_AUDIO_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

function normalizeOrInferAudioMime(file: File): string {
  const normalized = file.type ? file.type.split(";")[0]!.trim().toLowerCase() : "";
  if (normalized === "audio/wave" || normalized === "audio/vnd.wave") return "audio/wav";
  if (normalized && ALLOWED_AUDIO_MIME_TYPES.has(normalized)) return normalized;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "mp3") return "audio/mpeg";
  if (ext === "wav") return "audio/wav";
  if (ext === "m4a" || ext === "mp4") return "audio/mp4";
  if (ext === "aac") return "audio/aac";
  if (ext === "ogg") return "audio/ogg";
  if (ext === "webm") return "audio/webm";
  if (ext === "flac") return "audio/flac";
  return normalized || "audio/mpeg";
}

export function validateAudioFile(file: File): string | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const validExt = ["mp3", "wav", "m4a", "aac", "ogg", "webm", "flac"].includes(ext);
  const baseMime = file.type ? file.type.split(";")[0]!.trim().toLowerCase() : "";
  const validMime = baseMime ? ALLOWED_AUDIO_MIME_TYPES.has(baseMime) : false;

  if (!validMime && !validExt) {
    return "Định dạng âm thanh chưa được hỗ trợ. Vui lòng dùng tệp MP3, WAV, M4A, OGG hoặc AAC.";
  }
  if (file.size <= 0) {
    return "Tệp âm thanh trống. Vui lòng chọn tệp hợp lệ.";
  }
  if (file.size > MAX_AUDIO_SIZE_BYTES) {
    return "Dung lượng tệp vượt quá giới hạn tối đa 50 MB.";
  }
  return null;
}

function uploadFileWithXhr(
  url: string,
  file: File,
  mimeType: string,
  onProgress: (percent: number) => void,
): Promise<void> {
  const resolvedUrl = resolveDirectUploadUrl(url);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", resolvedUrl, true);
    xhr.setRequestHeader("Content-Type", mimeType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(95, Math.round((event.loaded / event.total) * 95)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(
          new ApiError({
            statusCode: xhr.status || 500,
            code: "AUDIO_UPLOAD_FAILED",
            message: `Tải tệp âm thanh lên kho lưu trữ thất bại (HTTP ${xhr.status}).`,
          }),
        );
      }
    };
    xhr.onerror = () => {
      reject(
        new ApiError({
          statusCode: 0,
          code: "AUDIO_UPLOAD_FAILED",
          message: "Mất kết nối trong khi tải tệp âm thanh.",
        }),
      );
    };
    xhr.send(file);
  });
}

export async function uploadPrivateListeningAudio(
  file: File,
  onProgress: (percent: number) => void,
): Promise<{ assetId: string }> {
  const mimeType = normalizeOrInferAudioMime(file);
  onProgress(10);

  const init = await mediaApi.initAudioUpload({
    filename: file.name,
    mimeType,
    sizeBytes: file.size,
  });
  onProgress(35);

  if (isMockApiMode() || init.uploadUrl.startsWith("https://mock-upload.local/")) {
    await new Promise((resolve) => setTimeout(resolve, 120));
    onProgress(85);
  } else {
    await uploadFileWithXhr(init.uploadUrl, file, mimeType, onProgress);
  }

  await mediaApi.completeAudioUpload({
    assetId: init.assetId,
  });
  onProgress(100);
  return { assetId: init.assetId };
}

