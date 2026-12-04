export const ROLES = {
  STUDENT: 'student',
  TEACHER: 'teacher',
  ADMIN: 'admin',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const TIMEZONE_VN = 'Asia/Ho_Chi_Minh';

export const PASS_SCORE_PERCENT = 70;

export const MAX_EXTENSION_REQUESTS_PER_MONTH = 3;

export const PENALTY_DELTA_POINTS = 1;

export interface AcademicPolicyRuntimeConfig {
  timezone: string;
  dailyOpenTimeHm: string;
  dailyWindowHours: number;
  passScorePercent: number;
  maxExtensionsPerMonth: number;
  overduePenaltyPoints: number;
  oneOnOneMaxStudents: number;
  updatedAt?: string;
}

export const DEFAULT_ACADEMIC_POLICY: AcademicPolicyRuntimeConfig = {
  timezone: TIMEZONE_VN,
  dailyOpenTimeHm: '06:00',
  dailyWindowHours: 24,
  passScorePercent: PASS_SCORE_PERCENT,
  maxExtensionsPerMonth: MAX_EXTENSION_REQUESTS_PER_MONTH,
  overduePenaltyPoints: PENALTY_DELTA_POINTS,
  oneOnOneMaxStudents: 1,
};

let currentAcademicPolicy: AcademicPolicyRuntimeConfig = {
  ...DEFAULT_ACADEMIC_POLICY,
};

export function getRuntimeAcademicSettings(): AcademicPolicyRuntimeConfig {
  return { ...currentAcademicPolicy };
}

export function setRuntimeAcademicSettings(
  partial: Partial<AcademicPolicyRuntimeConfig>,
): AcademicPolicyRuntimeConfig {
  currentAcademicPolicy = {
    ...currentAcademicPolicy,
    ...partial,
    timezone: TIMEZONE_VN,
    oneOnOneMaxStudents: 1,
  };
  return { ...currentAcademicPolicy };
}

export const JWT_COOKIE_NAME = 'refresh_token';

export const QUEUE_NAMES = {
  MAIL: 'mail',
  DEADLINE_CHECK: 'deadline-check',
  PENALTY: 'penalty',
  NOTIFICATION: 'notification',
} as const;

export const JOB_NAMES = {
  SEND_EMAIL: 'send-email',
  CHECK_OVERDUE: 'check-overdue',
  APPLY_PENALTY: 'apply-penalty',
  SEND_NOTIFICATION: 'send-notification',
} as const;

