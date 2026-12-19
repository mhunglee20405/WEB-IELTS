export const studentKeys = {
  dashboard: ["student", "dashboard"] as const,
  lessons: (from: string, to: string) => ["student", "lessons", from, to] as const,
  courses: (status?: string, page = 1) =>
    ["student", "courses", status ?? "all", page] as const,
  assignmentSummaries: ["student", "assignments", "summaries"] as const,
  assignments: (status?: string, assignedDate?: string, page = 1) =>
    ["student", "assignments", status ?? "all", assignedDate ?? "all", page] as const,
  notificationsRoot: ["student", "notifications"] as const,
  notificationsUnreadCount: ["student", "notifications", "unread-count"] as const,
  notificationsList: (readFilter: "all" | "unread" | "read", page = 1) =>
    ["student", "notifications", "list", readFilter, page] as const,
  profile: ["student", "profile"] as const,
  assignmentDetail: (studentAssignmentId: string) =>
    ["student", "assignment-detail", studentAssignmentId] as const,
  assignmentSubmissions: (studentAssignmentId: string) =>
    ["student", "assignment-submissions", studentAssignmentId] as const,
  assignmentReview: (studentAssignmentId: string) =>
    ["student", "assignment-review", studentAssignmentId] as const,
  assignmentTranslation: (studentAssignmentId: string) =>
    ["student", "assignment-translation", studentAssignmentId] as const,
  audioPlayback: (assetId: string) => ["student", "audio-playback", assetId] as const,
  extensionsMine: (page = 1) => ["student", "extensions", page] as const,
  penaltiesMine: ["student", "penalties"] as const,
  studySummary: ["student", "study-summary"] as const,
};

export const teacherKeys = {
  dashboard: ["teacher", "dashboard"] as const,
  lessons: (from: string, to: string, courseId?: string) =>
    ["teacher", "lessons", from, to, courseId ?? "all"] as const,
  coursesRoot: ["teacher", "courses"] as const,
  courses: (status?: string, search?: string, page = 1) =>
    ["teacher", "courses", status ?? "all", search ?? "", page] as const,
  courseDetail: (id: string) => ["teacher", "course", id] as const,
  courseStudents: (courseId: string, page = 1) =>
    ["teacher", "course", courseId, "students", page] as const,
  studentsDirectory: ["teacher", "students-directory"] as const,
  studentDetail: (studentId: string) => ["teacher", "student", studentId] as const,
  studentsStudySummary: (courseId?: string) =>
    ["teacher", "students-study-summary", courseId ?? "all"] as const,
  studentStudyDetail: (studentId: string, days = 14) =>
    ["teacher", "student-study-detail", studentId, days] as const,
  exercisesRoot: ["teacher", "exercises"] as const,
  exercises: (type?: string, status?: string, search?: string, page = 1) =>
    ["teacher", "exercises", type ?? "all", status ?? "all", search ?? "", page] as const,
  exerciseDetail: (id: string) => ["teacher", "exercise", id] as const,
  assignmentsRoot: ["teacher", "assignments"] as const,
  assignmentsByCourse: (courseId: string) =>
    ["teacher", "assignments", "course", courseId] as const,
  assignmentResults: (assignmentId: string, page = 1) =>
    ["teacher", "assignment", assignmentId, "students", page] as const,
  notificationsRoot: ["teacher", "notifications"] as const,
  notificationsUnreadCount: ["teacher", "notifications", "unread-count"] as const,
  notificationsList: (readFilter: "all" | "unread" | "read", page = 1) =>
    ["teacher", "notifications", "list", readFilter, page] as const,
  extensionsPending: (page = 1) => ["teacher", "extensions", "pending", page] as const,
  extensionsAll: (page = 1) => ["teacher", "extensions", "all", page] as const,
  translationsQueue: ["teacher", "translations", "queue"] as const,
  translationWorkspace: (studentAssignmentId: string) =>
    ["teacher", "translation", studentAssignmentId] as const,
};

export const adminKeys = {
  usersRoot: ["admin", "users"] as const,
  users: (role?: string, status?: string, search?: string, page = 1) =>
    ["admin", "users", role ?? "all", status ?? "all", search ?? "", page] as const,
  coursesRoot: ["admin", "courses"] as const,
  courses: (status?: string, search?: string, page = 1) =>
    ["admin", "courses", status ?? "all", search ?? "", page] as const,
  auditPenalties: ["admin", "audit", "penalties"] as const,
  auditLogsRoot: ["admin", "audit", "logs"] as const,
  auditLogs: (action?: string, entityType?: string, page = 1) =>
    ["admin", "audit", "logs", action ?? "all", entityType ?? "all", page] as const,
  feedbacksRoot: ["admin", "feedbacks"] as const,
  feedbacks: (status?: string, category?: string, search?: string, page = 1) =>
    ["admin", "feedbacks", status ?? "all", category ?? "all", search ?? "", page] as const,
  health: ["admin", "health"] as const,
  systemSettings: ["system", "settings"] as const,
};

export const systemKeys = {
  settings: ["system", "settings"] as const,
};

export const examKeys = {
  catalog: (skill?: string, mode?: string, search?: string, difficulty?: string) =>
    ["exam", "catalog", skill ?? "ALL", mode ?? "ALL", search ?? "", difficulty ?? "ALL"] as const,
  testDetail: (testId: string) => ["exam", "test", testId] as const,
  testPartDetail: (testId: string, partId: string) =>
    ["exam", "test", testId, "part", partId] as const,
  attemptsRoot: ["exam", "attempts"] as const,
  attemptList: (testId?: string, status?: string) =>
    ["exam", "attempts", "list", testId ?? "all", status ?? "all"] as const,
  attemptDetail: (attemptId: string) => ["exam", "attempt", attemptId] as const,
  attemptResult: (attemptId: string) => ["exam", "attempt", attemptId, "result"] as const,
  attemptReview: (attemptId: string) => ["exam", "attempt", attemptId, "review"] as const,
  translationEligibility: (testId: string, studentAssignmentId?: string) =>
    studentAssignmentId
      ? (["exam", "translation-eligibility", testId, studentAssignmentId] as const)
      : (["exam", "translation-eligibility", testId] as const),
  translationPassage: (passageId: string, testId?: string, studentAssignmentId?: string) =>
    studentAssignmentId || testId
      ? (["exam", "translation-passage", passageId, testId ?? "all", studentAssignmentId ?? "none"] as const)
      : (["exam", "translation-passage", passageId] as const),
  teacherBankRoot: ["teacher", "exam-tests"] as const,
  teacherBankList: (
    skill?: string,
    status?: string,
    search?: string,
    page?: number,
    purpose?: string,
  ) =>
    purpose !== undefined
      ? (["teacher", "exam-tests", skill ?? "ALL", status ?? "ALL", search ?? "", page ?? 1, purpose] as const)
      : page !== undefined
        ? (["teacher", "exam-tests", skill ?? "ALL", status ?? "ALL", search ?? "", page] as const)
        : (["teacher", "exam-tests", skill ?? "ALL", status ?? "ALL", search ?? ""] as const),
  teacherTestDetail: (testId: string) => ["teacher", "exam-test", testId] as const,
  teacherTestPreview: (testId: string) => ["teacher", "exam-test", testId, "preview"] as const,
  teacherTranslationsRoot: ["teacher", "reading-translations"] as const,
  teacherTranslationsList: (status?: string, testId?: string) =>
    ["teacher", "reading-translations", status ?? "ALL", testId ?? "ALL"] as const,
};

export const vocabKeys = {
  root: ["vocabulary"] as const,
  teacherPassage: (passageId: string) => ["vocabulary", "teacher-passage", passageId] as const,
  studentPassage: (passageId: string) => ["vocabulary", "student-passage", passageId] as const,
  notebookRoot: ["vocabulary", "notebook"] as const,
  notebookList: (search?: string, passageId?: string, status?: string, page = 1, limit = 20) =>
    [
      "vocabulary",
      "notebook",
      search ?? "",
      passageId ?? "ALL",
      status ?? "ALL",
      page,
      limit,
    ] as const,
};

export const dictationKeys = {
  root: ["dictation"] as const,
  studentList: (
    difficulty?: string,
    search?: string,
    page = 1,
    kind?: string,
    fromCompletedTests?: boolean,
    sourceExamTestId?: string,
  ) =>
    [
      "dictation",
      "student",
      "list",
      difficulty ?? "ALL",
      search ?? "",
      page,
      kind ?? "ALL",
      Boolean(fromCompletedTests),
      sourceExamTestId ?? "",
    ] as const,
  studentDetail: (id: string) => ["dictation", "student", "detail", id] as const,
  teacherRoot: ["dictation", "teacher"] as const,
  teacherList: (
    status?: string,
    difficulty?: string,
    search?: string,
    page = 1,
    kind?: string,
    excludeKind?: string,
  ) =>
    [
      "dictation",
      "teacher",
      "list",
      status ?? "ALL",
      difficulty ?? "ALL",
      search ?? "",
      page,
      kind ?? "ALL",
      excludeKind ?? "NONE",
    ] as const,
  teacherDetail: (id: string) => ["dictation", "teacher", "detail", id] as const,
};

export const mockExamKeys = {
  root: ["mock-exams"] as const,
  studentList: ["mock-exams", "student"] as const,
  teacherList: (courseId?: string) => ["mock-exams", "teacher", courseId ?? "ALL"] as const,
  monitor: (sessionId: string) => ["mock-exams", "monitor", sessionId] as const,
};
