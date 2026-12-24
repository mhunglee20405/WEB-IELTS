export const PASS_SCORE_THRESHOLD = 70;
export const MAX_EXTENSIONS_PER_MONTH = 3;

export interface AcademicPolicySettings {
  timezone: string;
  dailyOpenTimeHm: string;
  dailyWindowHours: number;
  passScorePercent: number;
  maxExtensionsPerMonth: number;
  overduePenaltyPoints: number;
  oneOnOneMaxStudents: number;
  updatedAt?: string;
}

export interface UpdateAcademicPolicyRequest {
  dailyOpenTimeHm?: string;
  dailyWindowHours?: number;
  passScorePercent?: number;
  maxExtensionsPerMonth?: number;
  overduePenaltyPoints?: number;
}

export const DEFAULT_ACADEMIC_POLICY_SETTINGS: AcademicPolicySettings = {
  timezone: "Asia/Ho_Chi_Minh",
  dailyOpenTimeHm: "06:00",
  dailyWindowHours: 24,
  passScorePercent: PASS_SCORE_THRESHOLD,
  maxExtensionsPerMonth: MAX_EXTENSIONS_PER_MONTH,
  overduePenaltyPoints: 1,
  oneOnOneMaxStudents: 1,
};

export type UserRole = "student" | "teacher" | "admin";
export type UserStatus = "active" | "inactive" | "suspended";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  roles: UserRole[];
  status: UserStatus;
  timezone: string;
  mustChangePassword?: boolean;
  phone?: string;
  avatarUrl?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpdateProfileRequest {
  fullName?: string;
  phone?: string;
}

export interface ChangeEmailRequest {
  newEmail: string;
  currentPassword: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number | string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  user: AuthUser;
  tokens: AuthTokens;
}

export interface RefreshTokenRequest {
  refreshToken?: string;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

export interface CreateUserRequest {
  email: string;
  fullName: string;
  password?: string;
  roles: UserRole[];
  timezone?: string;
}

export interface UpdateUserRequest {
  fullName?: string;
  roles?: UserRole[];
  status?: UserStatus;
  timezone?: string;
}

export interface StudentProfile {
  user: AuthUser;
  entryBand?: number | null;
  currentBand?: number | null;
  targetBand?: number | null;
  enrolledCoursesCount: number;
  activePenaltiesCount: number;
  extensionsUsedThisMonth: number;
  maxExtensionsPerMonth: number;
}

export interface TeacherProfile {
  user: AuthUser;
  specialization?: string;
  activeCoursesCount: number;
  pendingExtensionsCount: number;
  pendingTranslationsCount: number;
}

export type CourseStatus =
  | "active"
  | "upcoming"
  | "pending_approval"
  | "archived"
  | "draft"
  | "completed";
export type CourseFormat = "1:1" | "group";

export interface CourseWeeklySlot {
  dayOfWeek: number; // 0 = Chủ nhật, 1 = Thứ 2, ..., 6 = Thứ 7
  startTimeHm: string;
  endTimeHm: string;
  title?: string;
  meetUrl?: string;
}

export interface Course {
  id: string;
  code: string;
  title: string;
  description?: string;
  courseType?: CourseFormat;
  startBand?: number;
  targetBand?: number;
  enrollmentStatus?: "active" | "dropped" | "withdrawn" | "completed";
  teacherId: string;
  teacherName?: string;
  status: CourseStatus;
  timezone: string;
  studentCount?: number;
  startDate?: string;
  endDate?: string;
  defaultMeetUrl?: string;
  weeklySchedule?: CourseWeeklySlot[];
  createdAt?: string;
}

export interface CreateCourseRequest {
  code: string;
  title: string;
  description?: string;
  courseType?: CourseFormat;
  startBand?: number;
  targetBand?: number;
  status?: CourseStatus;
  teacherId: string;
  timezone?: string;
  startDate?: string | null;
  endDate?: string | null;
  defaultMeetUrl?: string | null;
  weeklySchedule?: CourseWeeklySlot[];
}

export interface UpdateCourseRequest {
  title?: string;
  description?: string;
  courseType?: CourseFormat;
  startBand?: number;
  targetBand?: number;
  teacherId?: string;
  status?: CourseStatus;
  timezone?: string;
  startDate?: string | null;
  endDate?: string | null;
  defaultMeetUrl?: string | null;
  weeklySchedule?: CourseWeeklySlot[];
}

export interface CourseStudent {
  studentId: string;
  fullName: string;
  email: string;
  phone?: string;
  enrolledAt: string;
  leftAt?: string | null;
  status: UserStatus;
  userStatus?: UserStatus;
  currentBand?: number | null;
  targetBand?: number | null;
  totalStudySeconds?: number;
  lastActiveAt?: string | null;
  penaltyPoints?: number;
}

export interface AddCourseStudentRequest {
  studentId: string;
}

export type LessonType = "live_meet" | "workshop" | "review";
export type LessonStatus = "scheduled" | "live" | "completed" | "cancelled";

export interface Lesson {
  id: string;
  courseId: string;
  courseTitle?: string;
  teacherName?: string;
  title: string;
  description?: string;
  content?: string;
  type: LessonType;
  status?: LessonStatus;
  startAt?: string;
  endAt?: string;
  startTime: string;
  endTime: string;
  startAtVn?: string;
  endAtVn?: string;
  timezone: string;
  meetUrl?: string;
  absentStudentIds?: string[];
  attendanceUpdatedAt?: string | null;
  attendanceUpdatedBy?: string | null;
  cancelReason?: string;
  makeupForLessonId?: string;
  isMakeup?: boolean;
}

export interface LessonAttendanceStudent {
  studentId: string;
  fullName: string;
  isAbsent: boolean;
}

export interface LessonAttendanceSummary {
  lessonId: string;
  courseId: string;
  title: string;
  status: LessonStatus;
  presentCount: number;
  absentCount: number;
  attendanceUpdatedAt?: string | null;
  attendanceUpdatedBy?: string | null;
  students: LessonAttendanceStudent[];
}

export interface UpdateLessonAttendanceRequest {
  absentStudentIds: string[];
}

export interface CancelLessonRequest {
  reason?: string;
  makeupStartAt?: string;
  makeupEndAt?: string;
  makeupTitle?: string;
}

export interface CancelLessonResponse extends Lesson {
  makeupLesson?: Lesson | null;
}

export type CalendarEventKind = "LESSON" | "ASSIGNMENT_DEADLINE" | "MOCK_EXAM";
export type CalendarEventAttendanceState = "PRESENT" | "ABSENT" | "CANCELLED" | "UPCOMING";

export interface UnifiedCalendarEvent {
  id: string;
  kind: CalendarEventKind;
  startAt: string;
  endAt?: string;
  courseId?: string;
  courseTitle?: string;
  title: string;
  status: string;
  meetUrl?: string | null;
  meetUnlocked?: boolean;
  isMakeup?: boolean;
  attendanceState?: CalendarEventAttendanceState;
  ctaHref?: string;
  ctaLabel?: string;
}

export interface UnifiedCalendarFeedResponse {
  from: string;
  to: string;
  events: UnifiedCalendarEvent[];
}

export interface CalendarFeedQuery {
  from?: string;
  to?: string;
  courseId?: string;
}

export interface CreateLessonRequest {
  courseId: string;
  title: string;
  description?: string;
  content?: string;
  type?: LessonType;
  startAt?: string;
  endAt?: string;
  startTime?: string;
  endTime?: string;
  timezone?: string;
  meetUrl?: string;
  status?: LessonStatus;
}

export interface UpdateLessonRequest {
  title?: string;
  description?: string;
  content?: string;
  type?: LessonType;
  status?: LessonStatus;
  startAt?: string;
  endAt?: string;
  startTime?: string;
  endTime?: string;
  timezone?: string;
  meetUrl?: string;
  cancelReason?: string;
}

export type ExerciseType = "reading" | "listening" | "vocabulary" | "grammar";

export function getExerciseTypeLabel(
  exerciseType?: ExerciseType | string | null,
): "Reading" | "Listening" | "Vocabulary" | "Grammar" {
  switch ((exerciseType ?? "reading").toLowerCase()) {
    case "listening":
      return "Listening";
    case "vocabulary":
      return "Vocabulary";
    case "grammar":
      return "Grammar";
    case "reading":
    default:
      return "Reading";
  }
}
export type ExerciseStatus = "draft" | "published" | "archived";
export type QuestionType = "mcq" | "tfng" | "ynng" | "fill_blank" | "matching" | "short_answer";

export interface QuestionOption {
  id: string;
  label: string;
  text: string;
}

/**
 * Public student-safe question payload: NEVER contains correctAnswer or explanation.
 */
export interface ExerciseQuestionPublic {
  id: string;
  orderIndex: number;
  prompt: string;
  type: QuestionType;
  options?: QuestionOption[];
  points: number;
}

/**
 * Teacher authoring question payload (authoring/editing endpoints only).
 */
export interface ExerciseQuestionAuthoring extends ExerciseQuestionPublic {
  correctAnswer: string;
  explanation?: string;
}

export interface ExercisePublic {
  id: string;
  title: string;
  type: ExerciseType;
  status: ExerciseStatus;
  version: number;
  instructions?: string;
  passageId?: string;
  passageHtml?: string;
  audioAssetId?: string;
  durationMinutes?: number;
  passThreshold: number;
  questions: ExerciseQuestionPublic[];
  createdAt?: string;
  updatedAt?: string;
}

export interface ExerciseAuthoringDetail extends Omit<ExercisePublic, "questions"> {
  questions: ExerciseQuestionAuthoring[];
}

export interface CreateExerciseRequest {
  title: string;
  type: ExerciseType;
  description?: string;
  instructions?: string;
  passage?: string;
  passageHtml?: string;
  audioAssets?: { objectKey: string; durationSeconds?: number; url?: string }[];
  audioAssetId?: string;
  durationMinutes?: number;
  passScore?: number;
  status?: ExerciseStatus;
  questions: Array<{
    questionId?: string;
    id?: string;
    orderIndex?: number;
    prompt: string;
    type: string;
    options?: Array<{ key?: string; id?: string; label?: string; text: string }>;
    answerSpecification?: {
      correctKey?: string;
      acceptedAnswers?: string[];
      caseSensitive?: boolean;
    };
    points: number;
    correctAnswer?: string;
    explanation?: string;
  }>;
}

export type UpdateExerciseRequest = Partial<CreateExerciseRequest>;

export type AssignmentStatus =
  | "draft"
  | "scheduled"
  | "published"
  | "available"
  | "active"
  | "expired"
  | "closed"
  | "archived"
  | "completed";

export interface Assignment {
  id: string;
  courseId: string;
  courseTitle?: string;
  exerciseId: string;
  exerciseTitle?: string;
  exerciseType?: ExerciseType;
  title: string;
  assignedDate: string;
  openAt: string;
  dueAt: string;
  timezone: string;
  status: AssignmentStatus;
  passThreshold: number;
  examTestId?: string;
  requiredScope?: "PART" | "FULL";
  requiredPartId?: string | null;
  allowedModes?: ("PART" | "FULL")[];
  durationSecondsOverride?: number | null;
  maxAttempts?: number | null;
  allowRetake?: boolean;
  strictExamMode?: boolean;
}

export interface CreateAssignmentRequest {
  idempotencyKey?: string;
  courseId: string;
  exerciseId: string;
  title: string;
  assignedDate: string;
  openAt?: string;
  dueAt?: string;
  timezone?: string;
  examTestId?: string;
  requiredScope?: "PART" | "FULL";
  requiredPartId?: string | null;
  allowedModes?: ("PART" | "FULL")[];
  durationSecondsOverride?: number | null;
  maxAttempts?: number | null;
  allowRetake?: boolean;
  strictExamMode?: boolean;
}

export interface UpdateAssignmentRequest {
  requiredScope?: "FULL" | "PART";
  requiredPartId?: string | null;
  selectedQuestionGroupIds?: string[];
  title?: string;
  dueAt?: string;
  status?: AssignmentStatus;
}

export type StudentAssignmentStatus =
  | "not_started"
  | "in_progress"
  | "submitted"
  | "passed"
  | "completed"
  | "overdue"
  | "excused"
  | "extended";

export interface AssignmentReadingPassageContext {
  passageId: string;
  partNumber: number;
  title: string;
  passageTitle?: string;
  passageHtml: string;
  passageVocabs?: PassageVocabItem[];
}

export type AssignmentFilterTab = "all" | "today" | "open" | "upcoming" | "passed" | "failed" | "overdue";

export interface StudentAssignmentSummary {
  canAttempt?: boolean;
  canExtend?: boolean;
  studentAssignmentId: string;
  assignmentId: string;
  courseId: string;
  courseTitle: string;
  studentId?: string;
  studentName?: string;
  title: string;
  exerciseType: ExerciseType;
  assignedDate: string;
  openAt: string;
  dueAt: string;
  effectiveDueAt: string;
  originalDueAt?: string;
  timezone: string;
  status: StudentAssignmentStatus;
  attemptsCount: number;
  bestScore: number | null;
  passThreshold?: number;
  passed: boolean;
  answerReviewUnlocked: boolean;
  translationAvailable: boolean;
  translationStatus: TranslationStatus;
  penaltyApplied: boolean;
  examTestId?: string;
  testId?: string;
  requiredScope?: "PART" | "FULL";
  requiredPartId?: string | null;
  allowedModes?: ("PART" | "FULL")[];
  durationSecondsOverride?: number | null;
  maxAttempts?: number | null;
  allowRetake?: boolean;
  strictExamMode?: boolean;
  passageId?: string;
  passages?: AssignmentReadingPassageContext[];
  passageVocabs?: PassageVocabItem[];
  activeExamAttemptId?: string | null;
  latestExamAttemptId?: string | null;
}

export interface StudentAssignmentDetail extends StudentAssignmentSummary {
  exercise: ExercisePublic;
}

export interface SubmissionAnswer {
  questionId: string;
  value: string;
}

export interface SubmitAnswersRequest {
  answers: SubmissionAnswer[];
}

export interface SubmissionResult {
  submissionId: string;
  attemptNo: number;
  score: number;
  passed: boolean;
  bestScore: number;
  answerReviewUnlocked: boolean;
  translationAvailable: boolean;
  submittedAt: string;
}

export interface SubmissionHistoryItem {
  submissionId: string;
  attemptNo: number;
  score: number;
  passed: boolean;
  submittedAt: string;
}

export interface AnswerReviewItem {
  questionId: string;
  orderIndex: number;
  prompt: string;
  studentAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  explanation?: string;
}

export interface AnswerReviewResponse {
  studentAssignmentId: string;
  passed: boolean;
  score: number;
  title?: string;
  exerciseType?: ExerciseType;
  examTestId?: string;
  testId?: string;
  passageId?: string;
  passageTitle?: string;
  passageHtml?: string;
  passages?: AssignmentReadingPassageContext[];
  passageVocabs?: PassageVocabItem[];
  strictExamMode?: boolean;
  items: AnswerReviewItem[];
}

export type TranslationStatus =
  | "not_started"
  | "draft"
  | "submitted"
  | "reviewed"
  | "needs_revision"
  | "approved";

export type TranslationVerdict = "APPROVED" | "NEEDS_REVISION";

export interface TranslationSegment {
  key: string;
  sourceHtml: string;
  translatedText: string;
  sampleHtml?: string;
  status: "DRAFT" | "SUBMITTED";
  submittedAt?: string;
}

export interface TranslationWorkspace {
  translationId: string;
  studentAssignmentId: string;
  examTestId?: string;
  testId?: string;
  passageId?: string;
  passageTitle: string;
  passageHtml: string;
  passages?: AssignmentReadingPassageContext[];
  passageVocabs?: PassageVocabItem[];
  segments?: TranslationSegment[];
  draftText: string;
  minTranslationWords?: number;
  sampleTranslationUnlocked?: boolean;
  sampleTranslationHtml?: string | null;
  status: TranslationStatus;
  verdict?: TranslationVerdict;
  teacherFeedback?: string;
  submittedAt?: string;
  reviewedAt?: string;
}

export interface SaveTranslationDraftRequest {
  translatedText: string;
}

export interface SubmitTranslationRequest {
  translatedText: string;
}

export interface ReviewTranslationRequest {
  decision: "approved" | "needs_revision";
  verdict?: TranslationVerdict;
  feedback?: string;
}

export interface TranslationQueueItem {
  summary: StudentAssignmentSummary;
  workspace: TranslationWorkspace;
}

export interface ListTeacherTranslationQueueQuery {
  status?: string;
  queueTab?: "pending" | "reviewed";
  courseId?: string;
  assignmentId?: string;
  page?: number;
  limit?: number;
}

export type ExtensionStatus = "pending" | "approved" | "rejected" | "cancelled";
export type ExtensionApprovalMode = "AUTO_QUOTA" | "MANUAL_REVIEW";

export interface ExtensionRequestItem {
  reviewItem?: string;
  id: string;
  studentAssignmentId?: string;
  dailyGoalId?: string;
  batchGroupId?: string;
  targetDateVn?: string;
  approvalMode?: ExtensionApprovalMode;
  assignmentTitle: string;
  courseTitle?: string;
  studentId: string;
  studentName?: string;
  reason: string;
  currentDueAt: string;
  originalDueAt?: string;
  requestedDueAt: string;
  grantedDueAt?: string;
  status: ExtensionStatus;
  decisionNote?: string;
  decidedAt?: string;
  createdAt: string;
}

export interface ExtendableHomeworkItem {
  studentAssignmentId: string;
  assignmentId: string;
  courseId: string;
  courseTitle: string;
  title: string;
  effectiveDeadlineAt: string;
}

export interface ExtendableDailyGoalItem {
  dailyGoalId: string;
  courseId: string;
  courseTitle: string;
  title: string;
  type: DailyGoalType;
}

export interface ExtendableDayOption {
  dateVn: string;
  homeworkItems: ExtendableHomeworkItem[];
  dailyGoalItems: ExtendableDailyGoalItem[];
}

export interface CreateDayExtensionRequest {
  dateVn: string;
  extendDays: number;
  reason?: string;
  requestManualReview?: boolean;
}

export interface DayExtensionResult {
  approvalMode: ExtensionApprovalMode;
  status: "approved" | "pending";
  batchGroupId: string;
  updatedAssignmentsCount: number;
  waivedDailyGoalsCount: number;
  remainingAutoQuota: number;
}

export interface BatchExtensionReviewRequest {
  expectedItems: string[];
  status: "approved" | "rejected";
  reviewNote?: string;
}

export interface BatchExtensionReviewResult {
  batchGroupId: string;
  status: "approved" | "rejected";
  reviewedCount: number;
  updatedAssignmentsCount: number;
  waivedDailyGoalsCount: number;
}

export interface ScheduleHealthCourseItem {
  courseId: string;
  courseTitle: string;
  code?: string;
  status: string;
  nextWeekAssignmentsCount: number;
  weekLabel: string;
}

export interface ScheduleHealthResponse {
  nextWeekStartVn: string;
  nextWeekEndVn: string;
  weekLabel: string;
  courses: ScheduleHealthCourseItem[];
  unscheduledCourses: Array<{
    courseId: string;
    courseTitle: string;
    code?: string;
    status: string;
    weekLabel: string;
  }>;
}

export interface CreateExtensionRequest {
  reason: string;
  requestedDueAt: string;
}

export interface ExtensionDecisionRequest {
  decision: "approved" | "rejected";
  decisionNote: string;
}

export interface PenaltyRecord {
  canAttempt?: boolean;
  id: string;
  studentId: string;
  studentName?: string;
  studentAssignmentId: string;
  assignmentId?: string;
  assignmentTitle: string;
  courseTitle?: string;
  deltaPoints?: number;
  points: number;
  reason: string;
  occurredAt: string;
  reversed: boolean;
  isReversed?: boolean;
  reversedAt?: string;
  reversedBy?: string;
  reversedByName?: string;
  reversalReason?: string;
  createdAtVn?: string;
}

export type PenaltyHistoryItem = PenaltyRecord;

export type CourseAttendanceSessionState = "PRESENT" | "ABSENT" | "CANCELLED";

export interface CourseAttendanceSession {
  lessonId: string;
  title: string;
  dateVn: string;
  state: CourseAttendanceSessionState;
}

export interface CourseAttendanceSummary {
  courseId: string;
  courseTitle: string;
  attendedCount: number;
  completedLessonsCount: number;
  absentCount: number;
  cancelledCount: number;
  recentSessions: CourseAttendanceSession[];
}

export interface StudentPenaltyAndAttendanceSummary {
  month: string;
  activeMonthPoints: number;
  monthlyRecordedCount: number;
  monthlyReversedCount: number;
  nextResetDateVn: string;
  transactions: PenaltyHistoryItem[];
  courseAttendance: CourseAttendanceSummary[];
}

export interface PenaltySummary {
  totalActivePoints: number;
  records: PenaltyRecord[];
}

export interface PenaltyQuery {
  page?: number;
  limit?: number;
  studentId?: string;
  courseId?: string;
  status?: "all" | "active" | "reversed";
  search?: string;
}

export interface AuditLogItem {
  id: string;
  action: string;
  actor: string;
  actorEmail?: string;
  entityType: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface ListAuditLogsQuery {
  page?: number;
  limit?: number;
  action?: string;
  entityType?: string;
  actorId?: string;
  search?: string;
}

export interface ReversePenaltyRequest {
  reason: string;
}

export type NotificationType =
  | "new_assignment"
  | "overdue"
  | "course_enrolled"
  | "extension_reviewed"
  | "other"
  | "assignment_new"
  | "course_added"
  | "extension_decided"
  | "assignment_schedule_reminder";

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  read: boolean;
  targetUrl?: string;
  createdAt: string;
}

export interface StudentRecentScore {
  studentAssignmentId: string;
  title: string;
  exerciseType: ExerciseType;
  score: number;
  passThreshold?: number;
  passed: boolean;
  submittedAt?: string;
}

export interface StudentBandJourney {
  entryBand: number | null;
  currentBand: number | null;
  targetBand: number | null;
  courseTitle?: string;
}

export interface StudentSkillAverage {
  skill: ExerciseType;
  averageScore: number;
  estimatedBand: number;
  gradedCount: number;
}

export type DailyGoalType = "DICTATION" | "RETRANSLATION";
export type DailyGoalStatus = "ACTIVE" | "PAUSED" | "ARCHIVED";

export interface DailyGoalItem {
  completedToday?: number;
  eligibleToday?: number;
  id: string;
  courseId: string;
  courseTitle?: string;
  assignedBy: string;
  type: DailyGoalType;
  title: string;
  dictationExerciseId?: string;
  examTestId?: string;
  passageId?: string;
  dailyTargetCount: number;
  startDateVn: string;
  endDateVn: string;
  untilFinished?: boolean;
  penaltyOnMiss: boolean;
  status: DailyGoalStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateDailyGoalRequest {
  courseId: string;
  type: DailyGoalType;
  title: string;
  dictationExerciseId?: string;
  examTestId?: string;
  passageId?: string;
  dailyTargetCount: number;
  startDateVn: string;
  endDateVn: string;
  untilFinished?: boolean;
  penaltyOnMiss?: boolean;
  status?: DailyGoalStatus;
}

export interface UpdateDailyGoalRequest {
  title?: string;
  dictationExerciseId?: string;
  examTestId?: string;
  passageId?: string;
  dailyTargetCount?: number;
  startDateVn?: string;
  endDateVn?: string;
  penaltyOnMiss?: boolean;
  status?: DailyGoalStatus;
}

export interface DailyGoalStudentTodayItem {
  id: string;
  title: string;
  completed: boolean;
  skill?: string;
  targetValue?: number;
  progressValue?: number;
  courseId?: string;
  courseTitle?: string;
  type?: DailyGoalType;
  dailyTargetCount?: number;
  startDateVn?: string;
  endDateVn?: string;
  penaltyOnMiss?: boolean;
  status?: DailyGoalStatus;
  waivedToday?: boolean;
  dictationExerciseId?: string;
  examTestId?: string;
  passageId?: string;
  activeParagraphOrdinal?: number;
  totalParagraphs?: number;
  dateVn?: string;
}

export interface StudentStreakSummary {
  currentStreakDays: number;
  recordStreakDays: number;
  totalStudyDays: number;
}

export interface StudentBandRoadmap {
  entryBand: number | null;
  currentBand: number | null;
  targetBand: number | null;
  listeningBand: number | null;
  readingBand: number | null;
}

export interface StudentNextLesson extends Lesson {
  meetUnlocked: boolean;
  upcomingAfter: Lesson[];
}

export interface StudentDashboardResponse {
  todayExercises: StudentAssignmentSummary[];
  upcomingDeadlines: StudentAssignmentSummary[];
  upcomingLessons: Lesson[];
  recentScores?: StudentRecentScore[];
  bandJourney?: StudentBandJourney;
  bandRoadmap?: StudentBandRoadmap;
  skillAverages?: StudentSkillAverage[];
  streakSummary?: StudentStreakSummary;
  dueTodayCount?: number;
  remainingExtensionQuota?: number;
  activeMonthPenaltyPoints?: number;
  nextLesson?: StudentNextLesson | null;
  todayDailyGoals?: DailyGoalStudentTodayItem[];
  activePenaltiesCount: number;
  extensionsUsedThisMonth: number;
  maxExtensionsPerMonth: number;
  unreadNotificationsCount: number;
}

export type TeacherAtRiskFlag =
  | "OUT_OF_EXTENSIONS"
  | "REPEATED_FAIL"
  | "HIGH_ABSENCE"
  | "DUE_SOON";

export interface TeacherAtRiskStudent {
  studentId: string;
  fullName: string;
  courseId: string;
  courseTitle: string;
  flag: TeacherAtRiskFlag;
  detailLabel: string;
}

export interface TeacherUnscheduledCourse {
  courseId: string;
  courseTitle: string;
  weekLabel: string;
}

export interface TeacherClassBandBucket {
  bandLabel: string;
  count: number;
}

export interface TeacherClassBandOverview {
  courseId: string;
  courseTitle: string;
  entryAvg: number | null;
  currentAvg: number | null;
  targetAvg: number | null;
  buckets: TeacherClassBandBucket[];
}

export interface TeacherStudentRosterItem {
  studentId: string;
  fullName: string;
  email: string;
  phone?: string;
  status: UserStatus;
  courses: Array<{
    id: string;
    code: string;
    title: string;
  }>;
  currentStreakDays: number;
  entryBand: number | null;
  currentBand: number | null;
  targetBand: number | null;
  monthPassedAssignments: number;
  monthTotalAssignments: number;
  courseAbsencesCount: number;
  monthActivePenalties: number;
  monthExtensionsUsed: number;
  monthExtensionsLimit: number;
}

export interface TeacherDashboardResponse {
  activeCoursesCount: number;
  pendingExtensionsCount: number;
  pendingTranslationsCount: number;
  overdueStudentsCount: number;
  unreadNotificationsCount?: number;
  recentAssignments: Assignment[];
  upcomingLessons: Lesson[];
  atRiskStudents?: TeacherAtRiskStudent[];
  unscheduledNextWeekCourses?: TeacherUnscheduledCourse[];
  classBandOverview?: TeacherClassBandOverview[];
}

export interface AudioUploadInitRequest {
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

export interface AudioUploadInitResponse {
  assetId: string;
  uploadUrl: string;
  expiresAt: string;
}

export interface AudioUploadCompleteRequest {
  assetId: string;
  durationSeconds?: number;
}

export interface AudioPlaybackResponse {
  assetId: string;
  streamUrl: string;
  mimeType: string;
  durationSeconds?: number;
  expiresAt: string;
}

export interface ImageUploadInitRequest {
  filename: string;
  mimeType: string;
  fileSize: number;
}

export interface ImageUploadInitResponse {
  assetId: string;
  objectKey: string;
  uploadUrl: string;
  streamUrl: string;
  expiresAt: string;
}

export interface ImageUploadBinaryResponse {
  ok: boolean;
  assetId: string;
  objectKey: string;
  sizeBytes: number;
  url: string;
  streamUrl: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface HealthStatus {
  status: "ok" | "degraded" | "down";
  timestamp: string;
  version?: string;
}

// ---------------------------------------------------------------------------
// Phase 9 Exam Modes V2 Types (Reading & Listening Exam Engine + Translation)
// ---------------------------------------------------------------------------

export type ExamSkill = "READING" | "LISTENING" | "VOCABULARY" | "GRAMMAR";
export type ExamMode = "PART" | "FULL";
export type ExamTestStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export type ExamTestPurpose = "ASSIGNMENT" | "PRACTICE" | "FORECAST" | "MOCK_EXAM";
export type ExamPartType = "PASSAGE" | "SECTION" | "QUIZ";
export type ExamAttemptStatus = "IN_PROGRESS" | "SUBMITTED" | "AUTO_SUBMITTED" | "EXPIRED" | "ABANDONED";
export type ExamDifficulty = "FOUNDATION" | "INTERMEDIATE" | "TARGET_65" | "TARGET_75_PLUS";

export type ExamQuestionType =
  | "MULTIPLE_CHOICE_SINGLE"
  | "MULTIPLE_CHOICE_MULTIPLE"
  | "TRUE_FALSE_NOT_GIVEN"
  | "YES_NO_NOT_GIVEN"
  | "MATCHING_HEADINGS"
  | "MATCHING_INFORMATION"
  | "MATCHING_FEATURES"
  | "MATCHING_SENTENCE_ENDINGS"
  | "SENTENCE_COMPLETION"
  | "SUMMARY_COMPLETION"
  | "NOTE_COMPLETION"
  | "TABLE_COMPLETION"
  | "FLOW_CHART_COMPLETION"
  | "DIAGRAM_LABEL_COMPLETION"
  | "SHORT_ANSWER";

export type ExamAnswerValue = string | string[];

export interface ExamQuestionOption {
  key: string;
  label?: string;
  text: string;
}

export interface ExamPassageParagraph {
  label: string;
  text: string;
}

export interface ExamAudioAssetPublic {
  assetId: string;
  playbackUrl?: string;
  durationSeconds?: number;
  mimeType?: string;
  allowPause?: boolean;
  allowSeek?: boolean;
  maxPlayCount?: number | null;
}

export interface ExamQuestionPublic {
  id: string;
  groupId: string;
  questionNumber: number;
  prompt: string;
  questionType: ExamQuestionType;
  options?: ExamQuestionOption[];
  maxSelections?: number;
  maxWords?: number;
  blankLabel?: string;
  assetUrl?: string;
  note?: string;
}

export interface ExamQuestionAuthoring extends ExamQuestionPublic {
  correctAnswer?: ExamAnswerValue;
  acceptedAnswers?: string[];
  explanation?: string;
  caseSensitive?: boolean;
  ignorePunctuation?: boolean;
  referenceParagraph?: string;
  diagramCoordinates?: { x: number; y: number };
}

export interface ExamQuestionGroupPublic {
  id: string;
  partId: string;
  groupNumber: number;
  title?: string;
  instructionHtml: string;
  questionType: ExamQuestionType;
  questionNumberStart: number;
  questionNumberEnd: number;
  sharedOptions?: ExamQuestionOption[];
  summaryTemplateHtml?: string;
  diagramImageUrl?: string;
  maxWords?: number;
  maxSelections?: number;
  questions: ExamQuestionPublic[];
}

export interface ExamQuestionGroupAuthoring
  extends Omit<ExamQuestionGroupPublic, "questions"> {
  questions: ExamQuestionAuthoring[];
}

export interface ExamPartSummary {
  id: string;
  partNumber: number;
  partType: ExamPartType;
  title: string;
  questionCount: number;
  questionNumberRange: { start: number; end: number };
  durationSeconds?: number;
  available: boolean;
}

export interface ExamPartPublic {
  id: string;
  partNumber: number;
  partType: ExamPartType;
  title: string;
  instructions?: string;
  passageTitle?: string;
  passageHtml?: string;
  sampleTranslationHtml?: string;
  minTranslationWords?: number;
  paragraphs?: ExamPassageParagraph[];
  audioAsset?: ExamAudioAssetPublic;
  durationSeconds?: number;
  questionCount: number;
  questionNumberRange: { start: number; end: number };
  questionGroups: ExamQuestionGroupPublic[];
}

export interface ExamPartAuthoring extends Omit<ExamPartPublic, "questionGroups"> {
  questionGroups: ExamQuestionGroupAuthoring[];
  transcript?: string;
  sampleTranslationHtml?: string;
  minTranslationWords?: number;
  sourcePartId?: string;
}

export interface ExamActiveAttemptBanner {
  attemptId: string;
  mode: ExamMode;
  partId?: string | null;
  startedAt: string;
  expiresAt: string | null;
  answeredCount: number;
  totalQuestions: number;
}

export interface ExamTestSummary {
  id: string;
  title: string;
  subtitle?: string;
  skill: ExamSkill;
  status: ExamTestStatus;
  purpose?: ExamTestPurpose;
  forecastQuarter?: string;
  forecastImageUrls?: string[];
  version: number;
  activeVersion?: number;
  hasDraft?: boolean;
  draftVersion?: number | null;
  editRevision?: number;
  partCount: number;
  totalQuestions: number;
  totalDurationSeconds: number;
  retryDurationSeconds?: number;
  difficulty?: ExamDifficulty | string;
  tags: string[];
  allowedModes: ExamMode[];
  createdBy?: { id: string; fullName: string };
  parts: ExamPartSummary[];
  updatedAt: string;
  publishedAt?: string;
}

export interface ExamTestDetailStudent extends Omit<ExamTestSummary, "parts"> {
  instructions?: string;
  parts: ExamPartPublic[];
  activeAttempt?: ExamActiveAttemptBanner | null;
}

export interface ExamTestDetailAuthoring extends Omit<ExamTestSummary, "parts"> {
  instructions?: string;
  activeVersion?: number;
  hasDraft?: boolean;
  draftVersion?: number | null;
  editRevision?: number;
  parts: ExamPartAuthoring[];
}

export interface StartExamAttemptRequest {
  testId: string;
  mode: ExamMode;
  partId?: string | null;
  studentAssignmentId?: string | null;
  retryWrongOnly?: boolean;
  untimed?: boolean;
}

export interface ExamAttemptDetail {
  attemptId: string;
  testId: string;
  testTitle: string;
  skill: ExamSkill;
  mode: ExamMode;
  status: ExamAttemptStatus;
  partId?: string | null;
  studentAssignmentId?: string | null;
  mockExamSessionId?: string | null;
  strictExamMode?: boolean;
  revision: number;
  startedAt: string;
  expiresAt: string | null;
  serverTime: string;
  remainingSeconds: number;
  durationSeconds: number;
  parts: ExamPartPublic[];
  answers: Record<string, ExamAnswerValue>;
  flaggedQuestionIds?: string[];
  lockedCorrectQuestionIds?: string[];
  retryFromAttemptId?: string | null;
  attemptOrdinal?: number;
  isLateAttempt?: boolean;
  totalQuestions: number;
  answeredCount: number;
  submittedAt?: string | null;
}

export interface SaveExamAnswersRequest {
  baseRevision: number;
  answers: Record<string, ExamAnswerValue>;
  flaggedQuestionIds?: string[];
}

export interface SaveExamAnswersResponse {
  attemptId: string;
  revision: number;
  answeredCount: number;
  savedAt: string;
  serverTime: string;
  remainingSeconds: number;
}

export interface SubmitExamAttemptRequest {
  expectedRevision: number;
  answers?: Record<string, ExamAnswerValue>;
  flaggedQuestionIds?: string[];
}

export type ExamQuestionCellStatus = "correct" | "wrong" | "blank";

export interface ExamResultQuestionCell {
  questionId: string;
  questionNumber: number;
  partId: string;
  partNumber: number;
  questionType: ExamQuestionType;
  status: ExamQuestionCellStatus;
}

export interface ExamResultAssignmentInfo {
  assignmentId: string;
  studentAssignmentId: string;
  effectiveDeadlineAt: string | null;
  allowRetake: boolean;
  maxAttempts: number | null;
  attemptsCount: number;
  canRetake: boolean;
}

export interface ExamPartBreakdown {
  partId: string;
  partNumber: number;
  title: string;
  correctCount: number;
  totalCount: number;
  percentage: number;
  questionNumberRange?: { start: number; end: number };
}

export interface ExamQuestionTypeBreakdown {
  questionType: ExamQuestionType;
  label?: string;
  correctCount: number;
  totalCount: number;
}

export interface ExamResultResponse {
  submissionTrigger?: string | null;
  attemptId: string;
  testId: string;
  testTitle: string;
  skill: ExamSkill;
  mode: ExamMode;
  partId?: string | null;
  studentAssignmentId?: string | null;
  mockExamSessionId?: string | null;
  mockAnswersUnlockAt?: string | null;
  canViewAnswers?: boolean;
  strictExamMode?: boolean;
  status: "SUBMITTED" | "EXPIRED";
  totalQuestions: number;
  correctCount: number;
  scorePercent: number;
  passed: boolean;
  passThresholdPercent: number;
  ieltsBandEstimate?: number | null;
  answerReviewAvailable: boolean;
  answerReviewLockedReason?: string | null;
  translationEnabled?: boolean;
  translationEligible: boolean;
  translationEligibilityHint?: string | null;
  partBreakdown: ExamPartBreakdown[];
  questionTypeBreakdown?: ExamQuestionTypeBreakdown[];
  questionCells?: ExamResultQuestionCell[];
  attemptNumber?: number;
  previousCorrectCount?: number | null;
  assignmentInfo?: ExamResultAssignmentInfo | null;
  timeSpentSeconds: number;
  submittedAt: string;
}

export interface ExamQuestionReviewItem {
  questionId: string;
  partId: string;
  partNumber: number;
  questionNumber: number;
  questionType: ExamQuestionType;
  prompt: string;
  options?: ExamQuestionOption[];
  studentAnswer: ExamAnswerValue | null;
  correctAnswer?: ExamAnswerValue;
  acceptedAnswers?: string[];
  isCorrect: boolean;
  explanation?: string;
  referenceParagraph?: string;
}

export interface ExamReviewPart {
  id: string;
  partNumber: number;
  title: string;
  passageTitle?: string;
  passageHtml?: string;
  transcript?: string;
  audioAsset?: ExamAudioAssetPublic;
}

export interface ExamReviewResponse {
  attemptId: string;
  testId: string;
  testTitle: string;
  skill: ExamSkill;
  answerReviewAvailable: boolean;
  items: ExamQuestionReviewItem[];
  parts?: ExamReviewPart[];
}

export interface ExamAttemptSummaryItem {
  attemptId: string;
  testId: string;
  testTitle: string;
  skill: ExamSkill;
  mode: ExamMode;
  partId?: string | null;
  partTitle?: string | null;
  mockExamSessionId?: string | null;
  status: ExamAttemptStatus;
  scorePercent?: number | null;
  passed?: boolean | null;
  startedAt: string;
  expiresAt: string | null;
  submittedAt?: string | null;
}

export type ReadingTranslationEligibilityStatus =
  | "LOCKED"
  | "UNLOCKED"
  | "DRAFT"
  | "SUBMITTED"
  | "REVIEWED";

export interface ReadingTranslationPassageEligibility {
  passageId: string;
  partNumber: number;
  passageTitle: string;
  eligible: boolean;
  isRetranslationGoal?: boolean;
  unlockedByAttemptId?: string | null;
  unlockedAt?: string | null;
  status: ReadingTranslationEligibilityStatus;
  lockReason?: string | null;
  updatedAt?: string | null;
  submittedAt?: string | null;
  reviewedAt?: string | null;
}

export interface ReadingTranslationEligibilityResponse {
  testId: string;
  testTitle: string;
  passThresholdPercent: number;
  fullTestPassed: boolean;
  passages: ReadingTranslationPassageEligibility[];
}

export interface ReadingTranslationDetail {
  id?: string;
  testId: string;
  testTitle: string;
  passageId: string;
  partNumber: number;
  passageTitle: string;
  passageHtml: string;
  paragraphs?: ExamPassageParagraph[];
  segments?: TranslationSegment[];
  unlocked?: boolean;
  isRetranslationGoal?: boolean;
  status: ReadingTranslationEligibilityStatus;
  verdict?: TranslationVerdict;
  revision: number;
  textVi: string;
  minTranslationWords?: number;
  sampleTranslationUnlocked?: boolean;
  sampleTranslationHtml?: string | null;
  teacherFeedback?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  updatedAt?: string | null;
  submittedAt?: string | null;
  studentAssignmentId?: string | null;
}

export interface SaveReadingTranslationDraftRequest {
  testId?: string;
  studentAssignmentId?: string;
  exerciseVersion?: number;
  textVi?: string;
  segmentKey?: string;
  segments?: Array<{ key: string; translatedText: string }>;
  revision: number;
}

export interface SubmitReadingTranslationRequest {
  testId?: string;
  studentAssignmentId?: string;
  exerciseVersion?: number;
  textVi?: string;
  segmentKey?: string;
  segments?: Array<{ key: string; translatedText: string }>;
  revision?: number;
}

export interface TeacherReadingTranslationItem {
  translationId: string;
  studentId: string;
  studentName: string;
  studentEmail?: string;
  testId: string;
  testTitle: string;
  passageId: string;
  partNumber: number;
  passageTitle: string;
  passageHtml: string;
  sampleTranslationHtml?: string | null;
  paragraphs?: ExamPassageParagraph[];
  segments?: TranslationSegment[];
  status: "SUBMITTED" | "REVIEWED" | "NEEDS_REVISION" | "DRAFT";
  verdict?: TranslationVerdict;
  textVi: string;
  teacherFeedback?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  submittedAt?: string | null;
  unlockedByAttemptId?: string | null;
  assignmentTitle?: string | null;
  courseTitle?: string | null;
}

export interface ReviewReadingTranslationRequest {
  decision: "REVIEWED" | "NEEDS_REVISION";
  verdict?: TranslationVerdict;
  feedback?: string;
}

export interface ValidateExamTestIssue {
  partId?: string;
  groupId?: string;
  questionNumber?: number;
  field?: string;
  message: string;
}

export interface ValidateExamTestResponse {
  valid: boolean;
  errors: ValidateExamTestIssue[];
  warnings: ValidateExamTestIssue[];
}

export interface CreateTeacherExamTestRequest {
  title: string;
  skill: ExamSkill;
  description?: string;
  allowedModes?: ExamMode[];
  passScore?: number;
  fullDurationSeconds?: number;
  retryDurationSeconds?: number;
  translationEnabled?: boolean;
  subtitle?: string;
  difficulty?: ExamDifficulty | string;
  tags?: string[];
  totalDurationSeconds?: number;
  instructions?: string;
  purpose?: ExamTestPurpose;
  forecastQuarter?: string;
  forecastImageUrls?: string[];
}

export interface UpdateTeacherExamTestRequest {
  publishedPartTimings?: { id: string; durationSeconds: number }[];
  title?: string;
  description?: string;
  allowedModes?: ExamMode[];
  passScore?: number;
  fullDurationSeconds?: number;
  retryDurationSeconds?: number;
  translationEnabled?: boolean;
  subtitle?: string;
  difficulty?: ExamDifficulty | string;
  tags?: string[];
  totalDurationSeconds?: number;
  instructions?: string;
  purpose?: ExamTestPurpose;
  forecastQuarter?: string;
  forecastImageUrls?: string[];
}

export interface UpsertExamQuestionInput {
  id?: string;
  questionNumber: number;
  prompt: string;
  questionType: ExamQuestionType;
  options?: ExamQuestionOption[];
  maxSelections?: number;
  maxWords?: number;
  blankLabel?: string;
  assetUrl?: string;
  note?: string;
  correctAnswer: ExamAnswerValue;
  acceptedAnswers?: string[];
  explanation?: string;
  caseSensitive?: boolean;
  ignorePunctuation?: boolean;
  referenceParagraph?: string;
}

export interface UpsertExamQuestionGroupInput {
  id?: string;
  groupNumber: number;
  title?: string;
  instructionHtml: string;
  questionType: ExamQuestionType;
  sharedOptions?: ExamQuestionOption[];
  summaryTemplateHtml?: string;
  diagramImageUrl?: string;
  maxWords?: number;
  maxSelections?: number;
  questions: UpsertExamQuestionInput[];
}

export interface UpsertExamPartInput {
  id?: string;
  partNumber: number;
  partType: ExamPartType;
  title: string;
  instructions?: string;
  passageTitle?: string;
  passageHtml?: string;
  sampleTranslationHtml?: string;
  minTranslationWords?: number;
  paragraphs?: ExamPassageParagraph[];
  audioAsset?: ExamAudioAssetPublic;
  durationSeconds?: number;
  transcript?: string;
  sourcePartId?: string;
  questionGroups?: UpsertExamQuestionGroupInput[];
}

// ─── Contextual Vocabulary Notebook ──────────────────────────────────────────

export type VocabPartOfSpeech = "n" | "v" | "adj" | "adv" | "phrase";
export type VocabReviewStatus = "learning" | "mastered";

export interface PassageVocabItem {
  id: string;
  passageId: string;
  testId?: string;
  partNumber?: number;
  word: string;
  partOfSpeech: VocabPartOfSpeech;
  ipa?: string;
  meaningVi: string;
  paraphraseNote?: string;
  contextSentence?: string;
  order?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpsertPassageVocabInput {
  id?: string;
  testId?: string;
  partNumber?: number;
  word: string;
  partOfSpeech: VocabPartOfSpeech;
  ipa?: string;
  meaningVi: string;
  paraphraseNote?: string;
  contextSentence?: string;
}

export interface StudentPassageVocabsResponse {
  passageId: string;
  testId?: string;
  testTitle?: string;
  passageTitle?: string;
  partNumber?: number;
  items: PassageVocabItem[];
}

export interface UserVocabNotebookEntry {
  id: string;
  userId: string;
  passageId?: string;
  testId?: string;
  sourcePassageTitle?: string;
  sourceTestTitle?: string;
  sourcePassageVocabId?: string;
  word: string;
  partOfSpeech: VocabPartOfSpeech;
  ipa?: string;
  meaningVi: string;
  contextSentence?: string;
  personalNote?: string;
  paraphraseNote?: string;
  status: VocabReviewStatus;
  createdAt: string;
  updatedAt: string;
}

export interface UserVocabSourceFilter {
  passageId: string;
  passageTitle: string;
  testId?: string;
  testTitle?: string;
  count: number;
}

export interface UserVocabNotebookSummary {
  totalCount: number;
  learningCount: number;
  masteredCount: number;
  savedTodayCount: number;
}

export interface UserVocabNotebookListResponse {
  items: UserVocabNotebookEntry[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  stats: {
    total: number;
    learningCount: number;
    masteredCount: number;
  };
  summary?: UserVocabNotebookSummary;
  sources: UserVocabSourceFilter[];
}

export interface CreateUserVocabRequest {
  passageId: string;
  testId?: string;
  sourcePassageTitle?: string;
  sourceTestTitle?: string;
  sourcePassageVocabId?: string;
  word: string;
  partOfSpeech?: VocabPartOfSpeech;
  ipa?: string;
  meaningVi?: string;
  contextSentence?: string;
  personalNote?: string;
  paraphraseNote?: string;
  status?: VocabReviewStatus;
}

export interface UpdateUserVocabRequest {
  partOfSpeech?: VocabPartOfSpeech;
  ipa?: string;
  meaningVi?: string;
  contextSentence?: string;
  personalNote?: string;
  paraphraseNote?: string;
  status?: VocabReviewStatus;
}

export interface BulkSaveUserVocabRequest {
  passageId: string;
  testId?: string;
  sourcePassageTitle?: string;
  sourceTestTitle?: string;
  items?: UpsertPassageVocabInput[];
}

export interface BulkSaveUserVocabResponse {
  savedCount: number;
  skippedCount: number;
  items: UserVocabNotebookEntry[];
}

// ---------------------------------------------------------------------------
// Phase 12 Types (Anonymous Feedback, Study Sessions & Admin Reset Password)
// ---------------------------------------------------------------------------

export type FeedbackCategory =
  | "CONTENT"
  | "SYSTEM_BUG"
  | "TEACHING"
  | "FEATURE_REQUEST"
  | "OTHER";

export type FeedbackStatus = "NEW" | "REVIEWED" | "RESOLVED";

export interface FeedbackItem {
  id: string;
  category: FeedbackCategory;
  rating?: number | null;
  content: string;
  status: FeedbackStatus;
  adminNote?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
}

export interface FeedbackCreateRequest {
  category: FeedbackCategory;
  rating?: number;
  content: string;
}

export interface FeedbackCreateResponse {
  id: string;
  category: FeedbackCategory;
  rating?: number | null;
  status: FeedbackStatus;
  createdAt: string;
}

export interface FeedbackListResponse extends PaginatedResponse<FeedbackItem> {
  unreadCount: number;
}

export interface UpdateFeedbackStatusRequest {
  status: FeedbackStatus;
  adminNote?: string;
}

// ---------------------------------------------------------------------------
// Dictation (Nghe chép chính tả) Types
// ---------------------------------------------------------------------------

export type DictationKind = "LISTENING_SECTION" | "FULL_TEST" | "SHORT_DRILL";

export interface DictationSentence {
  id: string;
  order: number;
  text: string;
  startTime?: number;
  endTime?: number;
  audioAssetId?: string;
  audioPlaybackUrl?: string;
  translationVi?: string;
  sectionOrdinal?: number;
  sectionTitle?: string;
}

export interface DictationSentenceStat {
  sentenceId?: string;
  sentenceIndex: number;
  listenCount: number;
  attempts: number;
  hintsUsed: number;
  completed: boolean;
  incomplete?: boolean;
  skipped?: boolean;
  userText?: string;
  completedAt?: string;
}

export interface DictationProgress {
  currentSentenceIndex: number;
  completedSentenceIds?: string[];
  completedSentenceIndices: number[];
  incompleteSentenceIds?: string[];
  incompleteSentenceIndices?: number[];
  skippedSentenceIds?: string[];
  completedCount: number;
  incompleteCount?: number;
  skippedCount?: number;
  passThresholdCount?: number;
  totalSentences: number;
  sentenceStats: DictationSentenceStat[];
  totalListens: number;
  revision?: number;
  resetCount?: number;
  contentVersion?: number;
  isCompleted: boolean;
  completedAt?: string;
}

export interface DictationExerciseSummary {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  kind?: DictationKind;
  sourceExamTestId?: string;
  sourcePartId?: string;
  difficulty: ExamDifficulty;
  tags: string[];
  status: ExamTestStatus;
  contentVersion?: number;
  editRevision?: number;
  hasUnpublishedDraft?: boolean;
  hasAudio: boolean;
  sentenceCount: number;
  longSentenceCount?: number;
  sectionCount?: number;
  createdAt?: string;
  updatedAt?: string;
  publishedAt?: string;
  progress?: DictationProgress;
}

export interface DictationExerciseDetail extends DictationExerciseSummary {
  audioAssetId?: string;
  audioPlaybackUrl?: string;
  sentences: DictationSentence[];
}

export interface DictationSentenceInput {
  id?: string | null;
  order?: number;
  text: string;
  startTime?: number | null;
  endTime?: number | null;
  audioAssetId?: string | null;
  audioPlaybackUrl?: string | null;
  translationVi?: string | null;
  sectionOrdinal?: number | null;
  sectionTitle?: string | null;
}

export interface CreateDictationExerciseRequest {
  title: string;
  subtitle?: string | null;
  description?: string | null;
  kind?: DictationKind;
  sourceExamTestId?: string | null;
  sourcePartId?: string | null;
  difficulty?: ExamDifficulty;
  tags?: string[];
  audioAssetId?: string | null;
  audioPlaybackUrl?: string | null;
  sentences: DictationSentenceInput[];
}

export interface ImportDictationFromListeningRequest {
  examTestId: string;
  partId?: string;
}

export type UpdateDictationExerciseRequest = Partial<CreateDictationExerciseRequest> & {
  expectedEditRevision?: number;
};

export interface SaveDictationProgressRequest {
  currentSentenceIndex: number;
  completedSentenceIndices: number[];
  completedSentenceIds?: string[];
  incompleteSentenceIndices?: number[];
  incompleteSentenceIds?: string[];
  sentenceStats?: DictationSentenceStat[];
  totalListens?: number;
  completed?: boolean;
  resetCount?: number;
  contentVersion?: number;
  expectedRevision?: number;
}

export interface StudyHeartbeatRequest {
  deltaSeconds: number;
  route?: string;
}

export interface StudyHeartbeatResponse {
  accepted: boolean;
  creditedSeconds: number;
  todayStudySeconds: number;
  totalStudySeconds: number;
}

export interface DailyStudyPoint {
  dateVn: string;
  studySeconds: number;
}

export interface StudySummary {
  totalStudySeconds: number;
  todayStudySeconds: number;
  last7DaysStudySeconds: number;
  currentStreakDays?: number;
  longestStreakDays?: number;
  lastActiveAt?: string | null;
  dailyBreakdown: DailyStudyPoint[];
}

export interface TeacherStudySummaryItem {
  studentId: string;
  totalStudySeconds: number;
  last7DaysStudySeconds: number;
  lastActiveAt?: string | null;
}

export interface TeacherStudySummaryResponse {
  items: TeacherStudySummaryItem[];
}

export interface StudyHeatmapDayCell {
  dateVn: string;
  studySeconds: number;
  intensity: 0 | 1 | 2 | 3;
  hasMockExam: boolean;
  hasCancelledLesson: boolean;
  isToday: boolean;
}

export interface StudyStreakHeatmapResponse {
  month: string;
  currentStreakDays: number;
  recordStreakDays: number;
  totalStudyDays: number;
  monthStudyDays: number;
  days: StudyHeatmapDayCell[];
}

export interface AdminResetPasswordRequest {
  newPassword?: string;
  requirePasswordChange?: boolean;
  reason?: string;
}

export interface AdminResetPasswordResponse {
  userId: string;
  email: string;
  temporaryPassword: string;
  mustChangePassword: boolean;
  revokedAllSessions: boolean;
}

// ---------------------------------------------------------------------------
// 90-Min Combined Mock Exams
// ---------------------------------------------------------------------------

export type MockExamMilestoneType = "PLACEMENT" | "PERIODIC" | "FINAL";
export type MockExamSessionStatus = "SCHEDULED" | "LIVE" | "CLOSED" | "ARCHIVED";
export type MockExamPhase = "LISTENING" | "READING" | "SUBMITTED";

export interface MockExamParticipationSummary {
  id: string;
  sessionId: string;
  studentId: string;
  phase: MockExamPhase;
  listeningAttemptId: string | null;
  readingAttemptId: string | null;
  startedAt: string;
  completedAt: string | null;
  listeningCorrectCount: number | null;
  readingCorrectCount: number | null;
  listeningTotalQuestions: number | null;
  readingTotalQuestions: number | null;
  listeningBand: number | null;
  readingBand: number | null;
  overallBand: number | null;
}

export interface StudentMockExamItem {
  id: string;
  title: string;
  courseId: string | null;
  courseTitle: string | null;
  milestoneType: MockExamMilestoneType;
  milestoneOrder: number;
  listeningTestId: string;
  listeningTestTitle: string;
  readingTestId: string;
  readingTestTitle: string;
  listeningDurationSeconds: number;
  readingDurationSeconds: number;
  opensAt: string | null;
  closesAt: string | null;
  answersUnlockAt: string | null;
  requiresPlacement: boolean;
  status: MockExamSessionStatus;
  effectiveStatus: MockExamSessionStatus;
  answersUnlocked: boolean;
  placementRequired: boolean;
  placementSessionId: string | null;
  placementSessionTitle: string | null;
  participation: MockExamParticipationSummary | null;
}

export interface TeacherMockExamItem {
  id: string;
  title: string;
  courseId: string | null;
  courseTitle: string | null;
  milestoneType: MockExamMilestoneType;
  milestoneOrder: number;
  listeningTestId: string;
  listeningTestTitle: string;
  readingTestId: string;
  readingTestTitle: string;
  listeningDurationSeconds: number;
  readingDurationSeconds: number;
  opensAt: string | null;
  closesAt: string | null;
  answersUnlockAt: string | null;
  requiresPlacement: boolean;
  status: MockExamSessionStatus;
  effectiveStatus: MockExamSessionStatus;
  answersUnlocked: boolean;
  enrolledCount: number;
  submittedCount: number;
  inProgressCount: number;
  notStartedCount: number;
  averageOverallBand: number | null;
}

export interface MockExamMonitorStudentRow {
  studentId: string;
  fullName: string;
  email: string;
  phase: "NOT_STARTED" | MockExamPhase;
  startedAt: string | null;
  completedAt: string | null;
  listeningCorrectCount: number | null;
  readingCorrectCount: number | null;
  listeningTotalQuestions: number | null;
  readingTotalQuestions: number | null;
  listeningBand: number | null;
  readingBand: number | null;
  overallBand: number | null;
  listeningAttemptId: string | null;
  readingAttemptId: string | null;
}

export interface MockExamMonitorResponse {
  sessionId: string;
  title: string;
  courseId: string | null;
  milestoneType: MockExamMilestoneType;
  milestoneOrder: number;
  effectiveStatus: MockExamSessionStatus;
  opensAt: string | null;
  closesAt: string | null;
  answersUnlockAt: string | null;
  enrolledCount: number;
  submittedCount: number;
  inProgressCount: number;
  notStartedCount: number;
  averageOverallBand: number | null;
  students: MockExamMonitorStudentRow[];
}

export interface CreateMockExamRequest {
  title: string;
  courseId?: string | null;
  milestoneType: MockExamMilestoneType;
  milestoneOrder?: number;
  listeningTestId: string;
  readingTestId: string;
  listeningDurationSeconds?: number;
  readingDurationSeconds?: number;
  opensAt?: string | null;
  closesAt?: string | null;
  answersUnlockAt?: string | null;
  requiresPlacement?: boolean;
}

export interface StartMockExamResponse {
  sessionId: string;
  participation: MockExamParticipationSummary;
  attempt: ExamAttemptDetail;
}


