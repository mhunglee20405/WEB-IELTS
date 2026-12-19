// Shared enums used across schemas
export enum UserRole {
  STUDENT = 'student',
  TEACHER = 'teacher',
  ADMIN = 'admin',
}

export enum UserStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
  SUSPENDED = 'suspended',
}

export enum CourseType {
  ONE_TO_ONE = 'one_to_one',
  GROUP = 'group',
}

export enum CourseStatus {
  DRAFT = 'draft',
  PENDING_APPROVAL = 'pending_approval',
  ACTIVE = 'active',
  COMPLETED = 'completed',
  ARCHIVED = 'archived',
  UPCOMING = 'upcoming',
}

export enum LessonStatus {
  SCHEDULED = 'scheduled',
  LIVE = 'live',
  CANCELLED = 'cancelled',
  COMPLETED = 'completed',
}

export enum LessonType {
  LIVE_MEET = 'live_meet',
  WORKSHOP = 'workshop',
  REVIEW = 'review',
}

export enum ExerciseType {
  READING = 'reading',
  LISTENING = 'listening',
}

export enum QuestionType {
  MULTIPLE_CHOICE = 'multiple_choice',
  TRUE_FALSE_NOT_GIVEN = 'true_false_not_given',
  YES_NO_NOT_GIVEN = 'yes_no_not_given',
  MATCHING = 'matching',
  MATCHING_HEADINGS = 'matching_headings',
  MATCHING_INFORMATION = 'matching_information',
  SENTENCE_COMPLETION = 'sentence_completion',
  SUMMARY_COMPLETION = 'summary_completion',
  FILL_BLANK = 'fill_blank',
  SHORT_ANSWER = 'short_answer',
}

export enum ExerciseStatus {
  DRAFT = 'draft',
  PUBLISHED = 'published',
  ARCHIVED = 'archived',
}

export enum AssignmentStatus {
  DRAFT = 'draft',
  SCHEDULED = 'scheduled',
  PUBLISHED = 'published',
  AVAILABLE = 'available',
  EXPIRED = 'expired',
  CLOSED = 'closed',
  ARCHIVED = 'archived',
  COMPLETED = 'completed',
}

export enum StudentAssignmentStatus {
  NOT_STARTED = 'not_started',
  IN_PROGRESS = 'in_progress',
  SUBMITTED = 'submitted',
  PASSED = 'passed',
  COMPLETED = 'completed',
  OVERDUE = 'overdue',
  EXCUSED = 'excused',
}

export enum EnrollmentStatus {
  ACTIVE = 'active',
  DROPPED = 'dropped',
  COMPLETED = 'completed',
}

export enum TranslationSubmissionStatus {
  DRAFT = 'draft',
  SUBMITTED = 'submitted',
  REVIEWED = 'reviewed',
}

export enum TranslationVerdict {
  APPROVED = 'APPROVED',
  NEEDS_REVISION = 'NEEDS_REVISION',
}

export enum ExtensionRequestStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  CANCELLED = 'cancelled',
}

export enum NotificationType {
  NEW_ASSIGNMENT = 'new_assignment',
  OVERDUE = 'overdue',
  COURSE_ENROLLED = 'course_enrolled',
  EXTENSION_REVIEWED = 'extension_reviewed',
  ASSIGNMENT_SCHEDULE_REMINDER = 'assignment_schedule_reminder',
  OTHER = 'other',
}

export enum EmailDeliveryStatus {
  QUEUED = 'queued',
  SENDING = 'sending',
  SENT = 'sent',
  FAILED = 'failed',
}

// ─── Phase 9: Exam Enums ──────────────────────────────────────────────────────

export enum ExamSkill {
  READING = 'READING',
  LISTENING = 'LISTENING',
  VOCABULARY = 'VOCABULARY',
  GRAMMAR = 'GRAMMAR',
}

export enum ExamMode {
  PART = 'PART',
  FULL = 'FULL',
}

export enum ExamDifficulty {
  FOUNDATION = 'FOUNDATION',
  INTERMEDIATE = 'INTERMEDIATE',
  TARGET_65 = 'TARGET_65',
  TARGET_75_PLUS = 'TARGET_75_PLUS',
}

export enum PartType {
  PASSAGE = 'PASSAGE',
  SECTION = 'SECTION',
  QUIZ = 'QUIZ',
}

export enum AttemptStatus {
  IN_PROGRESS = 'IN_PROGRESS',
  SUBMITTED = 'SUBMITTED',
  AUTO_SUBMITTED = 'AUTO_SUBMITTED',
  EXPIRED = 'EXPIRED',
}

export enum ExamTestStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  ARCHIVED = 'ARCHIVED',
}

export enum ExamTestPurpose {
  ASSIGNMENT = 'ASSIGNMENT',
  PRACTICE = 'PRACTICE',
  FORECAST = 'FORECAST',
  MOCK_EXAM = 'MOCK_EXAM',
}

export enum ExamPreset {
  IELTS_ACADEMIC = 'IELTS_ACADEMIC',
  CUSTOM = 'CUSTOM',
}

export enum ExamQuestionType {
  MULTIPLE_CHOICE_SINGLE = 'MULTIPLE_CHOICE_SINGLE',
  MULTIPLE_CHOICE_MULTIPLE = 'MULTIPLE_CHOICE_MULTIPLE',
  TRUE_FALSE_NOT_GIVEN = 'TRUE_FALSE_NOT_GIVEN',
  YES_NO_NOT_GIVEN = 'YES_NO_NOT_GIVEN',
  MATCHING_HEADINGS = 'MATCHING_HEADINGS',
  MATCHING_INFORMATION = 'MATCHING_INFORMATION',
  MATCHING_FEATURES = 'MATCHING_FEATURES',
  MATCHING_SENTENCE_ENDINGS = 'MATCHING_SENTENCE_ENDINGS',
  SENTENCE_COMPLETION = 'SENTENCE_COMPLETION',
  SUMMARY_COMPLETION = 'SUMMARY_COMPLETION',
  NOTE_COMPLETION = 'NOTE_COMPLETION',
  TABLE_COMPLETION = 'TABLE_COMPLETION',
  FLOW_CHART_COMPLETION = 'FLOW_CHART_COMPLETION',
  DIAGRAM_LABEL_COMPLETION = 'DIAGRAM_LABEL_COMPLETION',
  SHORT_ANSWER = 'SHORT_ANSWER',
}

// ─── Phase 12: Feedback Enums ─────────────────────────────────────────────────

export enum FeedbackCategory {
  CONTENT = 'CONTENT',
  SYSTEM_BUG = 'SYSTEM_BUG',
  TEACHING = 'TEACHING',
  FEATURE_REQUEST = 'FEATURE_REQUEST',
  OTHER = 'OTHER',
}

export enum FeedbackStatus {
  NEW = 'NEW',
  REVIEWED = 'REVIEWED',
  RESOLVED = 'RESOLVED',
}

// ─── Daily Goals & Parallel Full-Day Extensions ───────────────────────────────

export enum DailyGoalType {
  DICTATION = 'DICTATION',
  RETRANSLATION = 'RETRANSLATION',
}

export enum DailyGoalStatus {
  ACTIVE = 'ACTIVE',
  PAUSED = 'PAUSED',
  ARCHIVED = 'ARCHIVED',
}

export enum ExtensionApprovalMode {
  AUTO_QUOTA = 'AUTO_QUOTA',
  MANUAL_REVIEW = 'MANUAL_REVIEW',
}

// ─── 90-Min Combined Mock Exams ───────────────────────────────────────────────

export enum MockExamMilestoneType {
  PLACEMENT = 'PLACEMENT',
  PERIODIC = 'PERIODIC',
  FINAL = 'FINAL',
}

export enum MockExamSessionStatus {
  SCHEDULED = 'SCHEDULED',
  LIVE = 'LIVE',
  CLOSED = 'CLOSED',
  ARCHIVED = 'ARCHIVED',
}

export enum MockExamPhase {
  LISTENING = 'LISTENING',
  READING = 'READING',
  SUBMITTED = 'SUBMITTED',
}

// ─── Dictation 2.0 ────────────────────────────────────────────────────────────

export enum DictationKind {
  LISTENING_SECTION = 'LISTENING_SECTION',
  FULL_TEST = 'FULL_TEST',
  SHORT_DRILL = 'SHORT_DRILL',
}

