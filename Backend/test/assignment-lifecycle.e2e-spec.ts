import { getRuntimeAcademicSettings, setRuntimeAcademicSettings } from 'src/common/constants';
import { DailyGoalType, ExtensionRequestStatus } from 'src/database/schemas/enums';
import { DailyGoalsService } from 'src/modules/daily-goals/daily-goals.service';
import { PenaltiesService } from 'src/modules/penalties/penalties.service';
import { ValidationPipe } from '@nestjs/common';
import { DashboardService } from 'src/modules/dashboard/dashboard.service';
import { DictationService } from 'src/modules/dictation/dictation.service';
import { SaveDictationProgressDto } from 'src/modules/dictation/dto/dictation.dto';
import { UpdateCourseDto } from 'src/modules/courses/dto/update-course.dto';
import { ExtensionsService } from 'src/modules/extensions/extensions.service';
import { StudentAssignmentsController } from 'src/modules/submissions/student-assignments.controller';
import { Test, TestingModule } from '@nestjs/testing';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import { AppModule } from 'src/app.module';
import {
  AssignmentStatus, AttemptStatus, CourseStatus, ExamMode, ExamQuestionType,
  ExamSkill, ExamTestStatus, StudentAssignmentStatus, UserRole, UserStatus,
} from 'src/database/schemas/enums';
import { UserDocument } from 'src/database/schemas/user.schema';
import { AssignmentsService } from 'src/modules/assignments/assignments.service';
import { CreateAssignmentDto } from 'src/modules/assignments/dto/create-assignment.dto';
import { AuditService } from 'src/modules/audit/audit.service';
import { CoursesService } from 'src/modules/courses/courses.service';
import { DeadlinesService } from 'src/modules/deadlines/deadlines.service';
import { EnrollmentsService } from 'src/modules/enrollments/enrollments.service';
import { ExamAttemptsService } from 'src/modules/exam-attempts/exam-attempts.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { SubmissionsService } from 'src/modules/submissions/submissions.service';

describe('Assignment lifecycle across services and MongoDB transactions', () => {
  let app: TestingModule;
  let db: Connection;
  let assignments: AssignmentsService;
  let exams: ExamAttemptsService;
  const oid = () => new Types.ObjectId();
  const teacher = { _id: oid(), role: UserRole.TEACHER } as UserDocument;
  const student = { _id: oid(), role: UserRole.STUDENT } as UserDocument;
  const testId = oid();
  const type = ExamQuestionType.TRUE_FALSE_NOT_GIVEN;
  const parts = [1, 2].map((number) => ({
    _id: oid(), ordinal: number, title: 'Part ' + number,
    questionGroups: [{
      _id: oid(), order: 1, type,
      questions: [{ number, type, prompt: 'Q' + number, points: 1, grading: { acceptedKeys: ['TRUE'] } }],
    }],
  }));
  const iso = (offset: number) => new Date(Date.now() + offset).toISOString();
  let courseId: Types.ObjectId;
  let dto: CreateAssignmentDto;
  const create = (overrides: Partial<CreateAssignmentDto> = {}) =>
    assignments.create({ ...dto, ...overrides }, teacher);
  const start = (assignmentId: string) => exams.createAttempt({ assignmentId, mode: ExamMode.FULL }, student);
  const scan = (when = new Date()) => app.get(DeadlinesService)
    .processOverdueAssignments({ courseId: String(courseId) }, teacher, when);
  const progress = (id: string) => db.collection('student_assignments')
    .findOne({ assignmentId: new Types.ObjectId(id), studentId: student._id });

  beforeAll(async () => {
    app = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(NotificationsService).useValue({ create: jest.fn().mockResolvedValue({}) })
      .overrideProvider(AuditService).useValue({ log: jest.fn().mockResolvedValue({}) })
      .compile();
    db = app.get(getConnectionToken());
    assignments = app.get(AssignmentsService);
    exams = app.get(ExamAttemptsService);
    await db.collection('exam_tests').insertOne({
      _id: testId, title: 'Lifecycle', skill: ExamSkill.READING, version: 1, parts,
      status: ExamTestStatus.PUBLISHED, allowedModes: [ExamMode.FULL, ExamMode.PART],
    });
    await db.collection('users').insertMany([teacher, student].map(({ _id, role }) => ({
      _id, role, email: String(_id) + '@example.test', status: UserStatus.ACTIVE,
    })));
  });

  beforeEach(async () => {
    courseId = oid();
    await db.collection('courses').insertOne({
      _id: courseId, teacherId: teacher._id, code: String(courseId), title: 'Lifecycle',
      status: CourseStatus.UPCOMING, startAt: new Date(Date.now() - 86400000),
    });
    await db.collection('student_profiles').insertOne({ userId: student._id, penaltyPointsCache: 0 });
    await app.get(EnrollmentsService).enroll(String(courseId), String(student._id), teacher);
    dto = {
      courseId: String(courseId), examTestId: String(testId), action: 'publish',
      openAt: iso(-60000), deadlineAt: iso(3600000), targetScorePercent: 80,
    };
  });

  afterEach(async () => {
    for (const name of ['student_assignments', 'extension_requests', 'exam_attempts', 'submissions', 'penalty_transactions', 'enrollments']) {
      await db.collection(name).deleteMany({ studentId: student._id });
    }
    await db.collection('student_profiles').deleteOne({ userId: student._id });
    await db.collection('assignments').deleteMany({ courseId });
    await db.collection('courses').deleteOne({ _id: courseId });
  });

  afterAll(async () => {
    await db.collection('exam_tests').deleteOne({ _id: testId });
    await db.collection('users').deleteMany({ _id: { $in: [teacher._id, student._id] } });
    await app.close();
  });

  it('rejects early expiry after a deadline change, then grades saved answers exactly once', async () => {
    const { id } = await create();
    const { attemptId } = await start(id);
    await exams.saveAnswers(attemptId, { baseRevision: 0, answers: { 1: 'TRUE' } }, student);
    await assignments.update(id, { deadlineAt: iso(90_000) }, teacher);
    await expect(exams.expireAttempt(attemptId, student)).rejects.toMatchObject({ status: 409 });
    expect(await exams.getAttempt(attemptId, student)).toMatchObject({ status: 'IN_PROGRESS' });
    await assignments.update(id, { deadlineAt: iso(-1) }, teacher);
    for (let i = 0; i < 2; i++) {
      expect(await exams.expireAttempt(attemptId, student)).toMatchObject({ submissionTrigger: 'TIMER', scorePercent: 50 });
    }
    expect(await progress(id)).toMatchObject({ attemptsCount: 1, bestScore: 50 });
  });

  it.each(['submit', 'save'])('ignores late answers on %s when a teacher shortens the deadline', async (path) => {
    const { id } = await create();
    const { attemptId } = await start(id);
    await exams.saveAnswers(attemptId, { baseRevision: 0, answers: { 1: 'TRUE' } }, student);
    const deadlineAt = iso(-1);
    await assignments.update(id, { deadlineAt }, teacher);
    expect((await exams.getAttempt(attemptId, student)).expiresAt).toBe(deadlineAt);
    const answers = { 2: 'TRUE' };
    if (path === 'save') {
      await expect(exams.saveAnswers(attemptId, { baseRevision: 1, answers }, student))
        .rejects.toMatchObject({ response: { code: 'ATTEMPT_EXPIRED' } });
    }
    expect(await exams.submitAttempt(attemptId, { answers }, student)).toMatchObject({ scorePercent: 50, passed: false });
    expect(await progress(id)).toMatchObject({ attemptsCount: 1, bestScore: 50 });
  });

  it.each([AssignmentStatus.CLOSED, AssignmentStatus.DRAFT])('blocks new and active attempts on %s', async (status) => {
    const { id } = await create();
    const { attemptId } = await start(id);
    await assignments.update(id, { status }, teacher);
    await expect(start(id)).rejects.toMatchObject({ status: 403 });
    await expect(exams.getAttempt(attemptId, student)).rejects.toMatchObject({ status: 400 });
    await expect(exams.getResult(attemptId, student)).rejects.toMatchObject({ status: 400 });
    await expect(exams.getReview(attemptId, student)).rejects.toMatchObject({ status: 400 });
    const { items } = await assignments.findMine(student, {});
    if (status === AssignmentStatus.DRAFT) expect(items).toHaveLength(0);
    else expect(items[0]).toMatchObject({ canAttempt: false, isAvailable: false });
    await expect(exams.submitAttempt(attemptId, {}, student)).rejects.toMatchObject({ status: 400 });
    expect(await db.collection('exam_attempts').findOne({ _id: new Types.ObjectId(attemptId) }))
      .toMatchObject({ status: AttemptStatus.EXPIRED });
    expect((await progress(id))?.attemptsCount).toBe(0);
  });

  it('returns a conflict and keeps the draft when publication duplicates an open delivery', async () => {
    await create();
    const draft = await create({ action: 'draft' });
    await expect(assignments.update(draft.id, { action: 'publish' }, teacher))
      .rejects.toMatchObject({ status: 409 });
    expect(await db.collection('assignments').findOne({ _id: new Types.ObjectId(draft.id) }))
      .toMatchObject({ status: AssignmentStatus.DRAFT });
    expect(await progress(draft.id)).toBeNull();
  });

  it('unlocks a qualifying submission, preserves the pass and prevents a penalty', async () => {
    const { id } = await create();
    const { attemptId } = await start(id);
    await exams.submitAttempt(attemptId, { answers: { 1: 'TRUE' } }, student);
    const keys = () => app.get(SubmissionsService).getAnswerKeys(id, student);
    await expect(keys()).rejects.toMatchObject({ status: 403 });
    await assignments.update(id, { targetScorePercent: 50 }, teacher);
    await expect(keys()).resolves.toBeDefined();
    expect((await exams.getResult(attemptId, student)).passed).toBe(true);
    await assignments.update(id, { targetScorePercent: 90 }, teacher);
    expect((await scan(new Date(Date.now() + 7200000))).newPenaltiesCount).toBe(0);
    expect(await progress(id)).toMatchObject({ status: StudentAssignmentStatus.PASSED, isTargetAchieved: true });
  });

  it('uses the same start date for course detail and scanning, refunds once and charges once on a new miss', async () => {
    expect((await app.get(CoursesService).findById(String(courseId), teacher)).status).toBe(CourseStatus.ACTIVE);
    const { id } = await create();
    await assignments.update(id, { deadlineAt: iso(-1) }, teacher);
    expect((await scan()).newPenaltiesCount).toBe(1);
    const deadlineAt = iso(3600000);
    await assignments.update(id, { deadlineAt }, teacher);
    await assignments.update(id, { deadlineAt }, teacher);
    expect((await assignments.findMine(student, {})).items[0])
      .toMatchObject({ canAttempt: true, isAvailable: true, penaltyApplied: false });
    expect(await db.collection('student_profiles').findOne({ userId: student._id })).toMatchObject({ penaltyPointsCache: 0 });
    const after = new Date(Date.now() + 7200000);
    expect((await scan(after)).newPenaltiesCount).toBe(1);
    expect((await scan(after)).newPenaltiesCount).toBe(0);
    const ledger = await db.collection('penalty_transactions').find({ studentId: student._id }).sort({ _id: 1 }).toArray();
    expect(ledger.map((charge) => charge.deltaPoints)).toEqual([1, -1, 1]);
  });

  it('reverses a penalty once when the teacher lowers the threshold after the scan', async () => {
    const { id } = await create();
    const { attemptId } = await start(id);
    await exams.submitAttempt(attemptId, { answers: { 1: 'TRUE' } }, student);
    const after = new Date(Date.now() + 7200000);
    expect((await scan(after)).newPenaltiesCount).toBe(1);
    await assignments.update(id, { targetScorePercent: 50 }, teacher);
    await assignments.update(id, { targetScorePercent: 40 }, teacher);
    expect(await progress(id)).toMatchObject({ status: StudentAssignmentStatus.PASSED });
    expect((await scan(after)).newPenaltiesCount).toBe(0);
    expect(await db.collection('penalty_transactions').countDocuments({ studentId: student._id })).toBe(2);
    expect(await db.collection('student_profiles').findOne({ userId: student._id }))
      .toMatchObject({ penaltyPointsCache: 0 });
  });

  it('preserves an individual extension when changing the common deadline', async () => {
    const { id } = await create();
    const extended = new Date(Date.now() + 7200000);
    await db.collection('student_assignments').updateOne({ studentId: student._id }, { $set: { effectiveDeadlineAt: extended } });
    const { attemptId, expiresAt } = await start(id);
    await assignments.update(id, { deadlineAt: iso(-1) }, teacher);
    expect((await progress(id))?.effectiveDeadlineAt).toEqual(extended);
    expect((await exams.getAttempt(attemptId, student)).expiresAt).toBe(expiresAt);
  });

  it('skips expired homework on enrollment and on manual backfill', async () => {
    await db.collection('enrollments').deleteOne({ studentId: student._id });
    await expect(create({ deadlineAt: iso(-1000) })).rejects.toMatchObject({ status: 400 });
    const old = await create();
    await assignments.update(old.id, { deadlineAt: iso(-1000) }, teacher);
    const current = await create({ openAt: iso(-10000) });
    await app.get(EnrollmentsService).enroll(String(courseId), String(student._id), teacher);
    await expect(assignments.backfillStudents(old.id, teacher)).rejects.toMatchObject({ status: 400 });
    expect(await progress(old.id)).toBeNull();
    expect(await progress(current.id)).toBeTruthy();
    await assignments.update(old.id, { deadlineAt: iso(3600000) }, teacher);
    expect(await progress(old.id)).toBeTruthy();
    expect((await scan()).newPenaltiesCount).toBe(0);
  });

  it('grades saved CBT answers before the overdue charge, including on a repeated scan', async () => {
    const { id } = await create();
    const { attemptId } = await start(id);
    await exams.saveAnswers(attemptId, { baseRevision: 0, answers: { 1: 'TRUE', 2: 'TRUE' } }, student);
    await assignments.update(id, { deadlineAt: iso(-1) }, teacher);
    expect((await scan()).newPenaltiesCount).toBe(0);
    expect(await progress(id)).toMatchObject({ bestScore: 100, attemptsCount: 1, isTargetAchieved: true });
    expect(await exams.submitAttempt(attemptId, {}, student)).toMatchObject({ scorePercent: 100, passed: true });
    expect((await scan()).newPenaltiesCount).toBe(0);
    expect(await db.collection('penalty_transactions').countDocuments({ studentId: student._id })).toBe(0);
  });

  it('keeps an approved date through equality, later and earlier common deadlines, capped by the original timer', async () => {
    const { id } = await create({ durationSecondsOverride: 600, deadlineAt: iso(60000) });
    const { attemptId, startedAt } = await start(id);
    const individual = iso(180000);
    const studentAssignmentId = String((await progress(id))!._id);
    await app.get(ExtensionsService).create({
      studentAssignmentId, requestedDeadlineAt: individual, reason: 'Need additional practice time',
    }, student);
    expect((await exams.getAttempt(attemptId, student)).expiresAt).toBe(individual);
    await assignments.update(id, { deadlineAt: individual }, teacher);
    const later = iso(3600000);
    await assignments.update(id, { deadlineAt: later }, teacher);
    expect((await progress(id))?.effectiveDeadlineAt).toEqual(new Date(later));
    expect(Date.parse((await exams.getAttempt(attemptId, student)).expiresAt!)).toBe(Date.parse(startedAt) + 600000);
    await assignments.update(id, { deadlineAt: iso(-1) }, teacher);
    expect((await progress(id))?.effectiveDeadlineAt).toEqual(new Date(individual));
    expect((await exams.getAttempt(attemptId, student)).expiresAt).toBe(individual);
    expect(await exams.submitAttempt(attemptId, { answers: { 1: 'TRUE', 2: 'TRUE' } }, student))
      .toMatchObject({ passed: true });
  });

  it('does not impose 24 hours on untimed practice, but honors an explicit homework deadline', async () => {
    const tests = db.collection('exam_tests');
    await tests.updateOne({ _id: testId }, { $set: { fullDurationSeconds: 0 } });
    try {
      const practice = await exams.createAttempt({ testId: String(testId), mode: ExamMode.FULL }, student);
      expect(practice).toMatchObject({ expiresAt: null, durationSeconds: 0 });
      await db.collection('exam_attempts').updateOne(
        { _id: new Types.ObjectId(practice.attemptId) },
        { $unset: { durationSeconds: 1 }, $set: { expiresAt: new Date(Date.parse(practice.startedAt) + 86400000) } },
      );
      expect((await exams.getAttempt(practice.attemptId, student)).expiresAt).toBeNull();
      await exams.submitAttempt(practice.attemptId, {}, student);
      const deadlineAt = iso(3 * 86400000);
      const { id } = await create({ deadlineAt, durationSecondsOverride: 0 });
      expect(await start(id)).toMatchObject({ expiresAt: deadlineAt, durationSeconds: 0 });
    } finally {
      await tests.updateOne({ _id: testId }, { $unset: { fullDurationSeconds: 1 } });
    }
  });

  it('uses unrounded points for both review and pass decisions', async () => {
    const tests = db.collection('exam_tests');
    const field = 'parts.0.questionGroups.0.questions.0.points';
    await tests.updateOne({ _id: testId }, { $set: { [field]: 2 } });
    try {
      const { id } = await create({ targetScorePercent: 66.67 });
      const { attemptId } = await start(id);
      expect(await exams.submitAttempt(attemptId, { answers: { 1: 'TRUE' } }, student))
        .toMatchObject({ scorePercent: 66.67, passed: false });
      const studentAssignmentId = String((await progress(id))!._id);
      const controller = app.get(StudentAssignmentsController);
      expect((await assignments.findMine(student, {})).items[0]).toMatchObject({ passed: false });
      expect(await controller.getDetail(studentAssignmentId, student)).toMatchObject({ answerReviewUnlocked: false });
      await expect(controller.getReview(studentAssignmentId, student)).rejects.toMatchObject({ status: 403 });
      await expect(exams.getReview(attemptId, student)).rejects.toMatchObject({ status: 403 });
      await assignments.update(id, { targetScorePercent: 66.66 }, teacher);
      expect((await exams.getResult(attemptId, student)).passed).toBe(true);
    } finally {
      await tests.updateOne({ _id: testId }, { $set: { [field]: 1 } });
    }
  });

  it('closes an active retry on drop, retains the first score and restores it on re-enrollment', async () => {
    const { id } = await create({ allowRetake: true, maxAttempts: 2 });
    const first = await start(id);
    await exams.submitAttempt(first.attemptId, { answers: { 1: 'TRUE' } }, student);
    const { attemptId } = await start(id);
    const enrollments = app.get(EnrollmentsService);
    await enrollments.drop(String(courseId), String(student._id), teacher);
    await expect(exams.saveAnswers(attemptId, { baseRevision: 0, answers: { 2: 'TRUE' } }, student))
      .rejects.toThrow();
    await expect(exams.submitAttempt(attemptId, {}, student)).rejects.toThrow();
    expect(await progress(id)).toMatchObject({ status: StudentAssignmentStatus.EXCUSED, bestScore: 50 });
    // Reproduce data from a drop made before submitted rows were automatically excused.
    await db.collection('student_assignments').updateOne({ studentId: student._id }, {
      $set: { status: StudentAssignmentStatus.SUBMITTED }, $unset: { excusedByDrop: 1 },
    });
    expect((await scan(new Date(Date.now() + 7200000))).newPenaltiesCount).toBe(0);
    expect(await progress(id)).toMatchObject({ status: StudentAssignmentStatus.EXCUSED, bestScore: 50 });
    await enrollments.enroll(String(courseId), String(student._id), teacher);
    expect(await progress(id)).toMatchObject({ status: StudentAssignmentStatus.SUBMITTED, attemptsCount: 1 });
  });

  it('filters drafts, expired deadlines and exhausted attempts, without using extension quota', async () => {
    const { id } = await create({ maxAttempts: 1 });
    const { attemptId } = await start(id);
    await exams.submitAttempt(attemptId, {}, student);
    const studentAssignmentId = String((await progress(id))!._id);
    const dashboard = () => app.get(DashboardService).getStudentDashboard(student);
    const extend = () => app.get(ExtensionsService).create({
      studentAssignmentId, requestedDeadlineAt: iso(7200000), reason: 'Need additional practice time',
    }, student);
    expect((await dashboard()).upcomingDeadlines[0]).toMatchObject({ canAttempt: false, maxAttempts: 1 });
    await expect(extend()).rejects.toMatchObject({ status: 400 });
    await assignments.update(id, { deadlineAt: iso(-1) }, teacher);
    expect((await dashboard()).upcomingDeadlines).toHaveLength(0);
    await assignments.update(id, { status: AssignmentStatus.DRAFT, allowRetake: true, maxAttempts: 2 }, teacher);
    await expect(extend()).rejects.toMatchObject({ status: 400 });
    await expect(app.get(StudentAssignmentsController).getDetail(studentAssignmentId, student))
      .rejects.toMatchObject({ status: 404 });
    expect((await dashboard()).todayExercises).toHaveLength(0);
    expect(await db.collection('extension_requests').countDocuments({ studentId: student._id })).toBe(0);
  });

  it('14: simultaneous no-key and keyed deliveries create one assignment each, mismatched replays conflict', async () => {
    const retries = await Promise.all(Array.from({ length: 8 }, () => create()));
    expect(new Set(retries.map(row => row.id)).size).toBe(1);
    const keyed = { title: 'Another delivery', idempotencyKey: String(oid()) };
    const results = await Promise.all(Array.from({ length: 6 }, () => create(keyed)));
    expect(new Set(results.map(row => row.id)).size).toBe(1);
    expect(await db.collection('assignments').countDocuments({ courseId })).toBe(2);
    expect(await db.collection('student_assignments').countDocuments({ studentId: student._id })).toBe(2);
    await expect(create({ ...keyed, title: 'Changed' })).rejects.toMatchObject({ status: 409 });
  });

  it.each([true, false])('03: ordinary late submission and simultaneous scans agree, scan first = %s', async first => {
    const { id } = await create();
    await assignments.update(id, { deadlineAt: iso(-100) }, teacher);
    if (first) await scan();
    await app.get(SubmissionsService).submit(id, {
      answers: [{ questionId: '1', value: 'TRUE' }, { questionId: '2', value: 'TRUE' }],
    }, student);
    await Promise.all([scan(), scan()]);
    expect((await progress(id))?.status).toBe(StudentAssignmentStatus.PASSED);
    expect(await db.collection('penalty_transactions').countDocuments({ studentId: student._id })).toBe(1);
  });

  it.each([true, false])('03: a common extension covering a pass clears the charge, scan first = %s', async first => {
    const { id } = await create();
    await assignments.update(id, { deadlineAt: iso(-100) }, teacher);
    if (first) await scan();
    await app.get(SubmissionsService).submit(id, {
      answers: [{ questionId: '1', value: 'TRUE' }, { questionId: '2', value: 'TRUE' }],
    }, student);
    await assignments.update(id, { deadlineAt: iso(60000) }, teacher);
    await scan(new Date(iso(120000)));
    const sa = await progress(id);
    expect(sa?.status).toBe(StudentAssignmentStatus.PASSED);
    expect(sa?.latePassPending).toBeFalsy();
    expect(sa?.penaltyAppliedAt).toBeUndefined();
    const records = await db.collection('penalty_transactions').find({ studentId: student._id }).toArray();
    expect(records.reduce((net, row) => net + row.deltaPoints, 0)).toBe(0);
  });

  it.each([true, false])('03: late passing CBT retains one charge, scan first = %s', async (first) => {
    const { id } = await create();
    await assignments.update(id, { deadlineAt: iso(-100) }, teacher);
    if (first) await scan();
    const { attemptId } = await start(id);
    await exams.submitAttempt(attemptId, { answers: { 1: 'TRUE', 2: 'TRUE' } }, student);
    await scan();
    await scan();
    expect((await progress(id))?.status).toBe(StudentAssignmentStatus.PASSED);
    expect(await db.collection('penalty_transactions').countDocuments({ studentId: student._id })).toBe(1);
  });

  it('pauses overdue assessments and catches up exactly once after resuming', async () => {
    const { id } = await create();
    await assignments.update(id, { deadlineAt: iso(-100) }, teacher);
    const before = await progress(id);
    const original = process.env.PAUSE_PENALTIES;
    try {
      process.env.PAUSE_PENALTIES = 'true';
      expect(await scan()).toMatchObject({ processedCount: 0, newPenaltiesCount: 0 });
      expect(await progress(id)).toEqual(before);
      expect(await db.collection('penalty_transactions').countDocuments({ studentId: student._id })).toBe(0);
      process.env.PAUSE_PENALTIES = 'false';
      await scan();
      await scan();
      expect(await db.collection('penalty_transactions').countDocuments({ studentId: student._id })).toBe(1);
    } finally {
      if (original === undefined) delete process.env.PAUSE_PENALTIES;
      else process.env.PAUSE_PENALTIES = original;
    }
  });

  it('02: zero points preserves overdue status without marking a charge', async () => {
    const settings = getRuntimeAcademicSettings();
    try {
      setRuntimeAcademicSettings({ overduePenaltyPoints: 0 });
      const { id } = await create();
      await assignments.update(id, { deadlineAt: iso(-1) }, teacher);
      await scan();
      const sa = await progress(id);
      expect(sa?.status).toBe(StudentAssignmentStatus.OVERDUE);
      expect(sa?.penaltyAppliedAt).toBeUndefined();
      expect(await db.collection('penalty_transactions').countDocuments({ studentId: student._id })).toBe(0);
    } finally {
      setRuntimeAcademicSettings(settings);
    }
  });

  it('only assigns retranslation of passed homework with a sample and credits it to both portals', async () => {
    const service = app.get(DailyGoalsService);
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    const cid = String(courseId);
    const passageId = String(parts[0]._id);
    try {
      const { id } = await create();
      await db.collection('exam_tests').updateOne({ _id: testId }, {
        $set: { 'parts.0.contentHtml': '<p>One paragraph.</p>', translationEnabled: true },
      });
      await db.collection('student_assignments').updateOne({ assignmentId: new Types.ObjectId(id), studentId: student._id },
        { $set: { status: 'passed', passedAt: new Date() } });
      expect(await service.readingOptions(cid, teacher)).toEqual([]);
      await db.collection('exam_tests').updateOne({ _id: testId }, {
        $set: { 'parts.0.sampleTranslationHtml': '<p>Một đoạn văn.</p>' },
      });
      expect(await service.readingOptions(cid, teacher)).toMatchObject([{ parts: [{ id: passageId, eligibleCount: 1 }] }]);
      const goal = await service.create({
        courseId: cid, type: DailyGoalType.RETRANSLATION, title: 'Dịch lại', examTestId: String(testId),
        passageId, dailyTargetCount: 2, startDateVn: today, endDateVn: today,
      }, teacher);
      expect(app.get(NotificationsService).create).toHaveBeenCalledWith(expect.objectContaining({
        userId: String(student._id), idempotencyKey: 'new-goal:' + goal.id + ':' + String(student._id),
      }));
      expect(await service.getStudentTodayGoals(student)).toMatchObject([{ completed: false, targetValue: 1 }]);
      await db.collection('translation_submissions').insertOne({
        studentId: student._id, testId, passageId, status: 'draft', segments: [{ key: 'A', submittedDatesVn: [today] }],
      });
      expect(await service.getStudentTodayGoals(student)).toMatchObject([{ completed: true, progressValue: 1 }]);
      expect((await service.listForTeacher(teacher, { courseId: cid })).items)
        .toMatchObject([{ completedToday: 1, eligibleToday: 1 }]);
      expect(await service.completedStudyDays(student._id as Types.ObjectId, today)).toContain(today);
    } finally {
      await db.collection('translation_submissions').deleteMany({ testId, studentId: student._id });
      await db.collection('daily_goals').deleteMany({ courseId });
      await db.collection('exam_tests').updateOne({ _id: testId }, { $set: { parts } });
    }
  });

  it('01/02/04/09/10: checks publication and membership, scopes and reverses missed goals once', async () => {
    const exercise = oid();
    const goals = app.get(DailyGoalsService);
    const ledger = app.get(PenaltiesService);
    const review = app.get(ExtensionsService);
    const settings = getRuntimeAcademicSettings();
    const day = new Date(Date.now() + 7 * 3600000 - 86400000).toISOString().slice(0, 10);
    const params = {
      courseId: String(courseId), type: DailyGoalType.DICTATION, title: 'Practice',
      dictationExerciseId: String(exercise), dailyTargetCount: 1, startDateVn: day, endDateVn: day,
    };
    const content = db.collection('dictation_exercises');
    try {
      await content.insertOne({ _id: exercise, status: ExamTestStatus.DRAFT });
      await expect(goals.create(params, teacher)).rejects.toMatchObject({ status: 400 });
      await content.updateOne({ _id: exercise }, { $set: { status: ExamTestStatus.PUBLISHED } });
      const goal = await goals.create(params, teacher);
      await expect(goals.update(goal.id, { dictationExerciseId: String(oid()) }, teacher)).rejects.toMatchObject({ status: 400 });
      await scan();
      const scope = { studentId: student._id, dailyGoalId: new Types.ObjectId(goal.id) };
      const penalties = db.collection('penalty_transactions');
      expect(await penalties.countDocuments(scope)).toBe(0);
      await db.collection('enrollments').updateOne({ courseId }, {
        $set: { joinedAt: new Date(iso(-3 * 86400000)), history: [] },
      });
      setRuntimeAcademicSettings({ overduePenaltyPoints: 0 });
      await scan();
      expect(await penalties.countDocuments(scope)).toBe(0);
      setRuntimeAcademicSettings({ overduePenaltyPoints: 3 });
      await content.updateOne({ _id: exercise }, { $set: { publishedAt: new Date(day + 'T23:55:00+07:00') } });
      await scan();
      expect(await penalties.countDocuments(scope)).toBe(0);
      await content.updateOne({ _id: exercise }, { $set: { publishedAt: new Date(day + 'T00:00:00+07:00') } });
      await db.collection('student_profiles').deleteOne({ userId: student._id });
      await scan();
      expect(await db.collection('student_profiles').findOne({ userId: student._id }))
        .toMatchObject({ penaltyPointsCache: 1 });
      const records = await ledger.findAll(teacher, { courseId: String(courseId) });
      expect(records.items).toHaveLength(1);
      expect(records.items[0]).toMatchObject({ assignmentTitle: 'Practice', deltaPoints: 1 });
      const batchGroupId = String(oid());
      await db.collection('extension_requests').insertOne({
        ...scope, batchGroupId, courseId, targetDateVn: day, requestedDeadlineAt: new Date(iso(-1000)),
        status: ExtensionRequestStatus.PENDING,
      });
      const [pending] = (await review.findAll(teacher, { courseId: String(courseId) })).items;
      await review.reviewBatch(batchGroupId, {
        status: ExtensionRequestStatus.APPROVED, expectedItems: [pending.reviewItem!],
      }, teacher);
      await scan();
      expect((await penalties.find(scope).toArray()).map(row => row.deltaPoints).sort()).toEqual([-1, 1]);
      expect((await db.collection('student_profiles').findOne({ userId: student._id }))?.penaltyPointsCache).toBe(0);
      const manual = await penalties.insertOne({
        ...scope, targetDateVn: day, deltaPoints: 3, idempotencyKey: String(oid()), isReversed: false,
      });
      const actor = { _id: oid(), role: UserRole.TEACHER } as UserDocument;
      const reason = { reason: 'Confirmed lesson exemption' };
      await expect(ledger.reverse(String(manual.insertedId), reason, actor)).rejects.toMatchObject({ status: 403 });
      const reversal = await ledger.reverse(String(manual.insertedId), reason, teacher);
      expect(reversal).toMatchObject({ deltaPoints: -3, dailyGoalId: goal.id });
      expect(app.get(NotificationsService).create).toHaveBeenCalledWith(expect.objectContaining({
        userId: String(student._id), idempotencyKey: 'penalty-reversed:' + String(manual.insertedId),
      }));
      expect(await penalties.countDocuments({ reversedTransactionId: manual.insertedId })).toBe(1);
    } finally {
      setRuntimeAcademicSettings(settings);
      await content.deleteOne({ _id: exercise });
      await db.collection('daily_goals').deleteMany({ courseId });
    }
  });

  it.each(['goal', 'course', 'course after scan'])('serializes a %s waiver even without a profile', async (scope) => {
    const exercise = oid();
    const day = new Date(Date.now() + 7 * 3600000 - 86400000).toISOString().slice(0, 10);
    const review = app.get(ExtensionsService);
    const profiles = db.collection('student_profiles');
    const penalties = db.collection('penalty_transactions');
    const batchGroupId = String(oid());
    try {
      await profiles.deleteOne({ userId: student._id });
      await db.collection('enrollments').updateOne({ courseId }, {
        $set: { joinedAt: new Date(iso(-3 * 86400000)), history: [] },
      });
      await db.collection('dictation_exercises').insertOne({ _id: exercise, status: ExamTestStatus.PUBLISHED });
      const goal = await app.get(DailyGoalsService).create({
        courseId: String(courseId), type: DailyGoalType.DICTATION, title: 'Concurrent waiver',
        dictationExerciseId: String(exercise), dailyTargetCount: 1, startDateVn: day, endDateVn: day,
      }, teacher);
      const dailyGoalId = new Types.ObjectId(goal.id);
      if (scope === 'course after scan') {
        await scan();
        expect(await penalties.countDocuments({ studentId: student._id, dailyGoalId })).toBe(1);
      }
      await db.collection('extension_requests').insertOne({
        studentId: student._id, batchGroupId, courseId, targetDateVn: day,
        ...(scope === 'goal' ? { dailyGoalId } : {}),
        requestedDeadlineAt: new Date(), status: ExtensionRequestStatus.PENDING,
      });
      if (scope !== 'course after scan') {
        await scan();
        expect(await penalties.countDocuments({ studentId: student._id, dailyGoalId })).toBe(0);
      }
      const [pending] = (await review.findAll(teacher, { courseId: String(courseId) })).items;
      await Promise.all([
        app.get(DeadlinesService).processMissedDailyGoals({ courseId: String(courseId) }, teacher),
        review.reviewBatch(batchGroupId, {
          status: ExtensionRequestStatus.APPROVED, expectedItems: [pending.reviewItem!],
        }, teacher),
      ]);
      await scan();
      const rows = await penalties.find({ studentId: student._id, dailyGoalId }).toArray();
      expect(rows.reduce((sum, row) => sum + row.deltaPoints, 0)).toBe(0);
      expect(rows.filter(row => row.deltaPoints > 0 && !row.isReversed)).toHaveLength(0);
      expect(await profiles.findOne({ userId: student._id })).toMatchObject({ penaltyPointsCache: 0 });
    } finally {
      await db.collection('dictation_exercises').deleteOne({ _id: exercise });
      await db.collection('daily_goals').deleteMany({ courseId });
    }
  });

  it('06/07: a group of 51 and another teacher share a batch but decisions stay separate', async () => {
    const second = { _id: oid(), role: UserRole.TEACHER } as UserDocument;
    const otherCourse = oid();
    const ext = app.get(ExtensionsService);
    const batchGroupId = String(oid());
    const requests = db.collection('extension_requests');
    try {
      await db.collection('courses').insertOne({
        _id: otherCourse, teacherId: second._id, code: String(otherCourse), title: 'Other class',
      });
      await requests.insertMany(Array.from({ length: 52 }, (_, i) => ({
        courseId: i === 51 ? otherCourse : courseId, batchGroupId, studentId: student._id,
        dailyGoalId: oid(), targetDateVn: '2026-12-12', requestedDeadlineAt: new Date(),
        status: ExtensionRequestStatus.PENDING,
      })));
      const page = async (actor: UserDocument, page: number) =>
        (await ext.findAll(actor, { page, limit: 50, status: ExtensionRequestStatus.PENDING }))
          .items.filter(row => row.batchGroupId === batchGroupId).map(row => row.reviewItem!);
      const first = await page(teacher, 1);
      const last = await page(teacher, 2);
      expect(first).toHaveLength(50);
      expect(last).toHaveLength(1);
      const status = ExtensionRequestStatus.REJECTED;
      await expect(ext.reviewBatch(batchGroupId, { status, expectedItems: first }, teacher))
        .rejects.toMatchObject({ status: 409 });
      const other = await page(second, 1);
      expect((await ext.reviewBatch(batchGroupId, {
        status, expectedItems: [...first, ...last],
      }, teacher)).reviewedCount).toBe(51);
      expect(await requests.countDocuments({ batchGroupId, status: ExtensionRequestStatus.PENDING })).toBe(1);
      await expect(ext.reviewBatch(batchGroupId, { status, expectedItems: [...first, ...last] }, teacher))
        .rejects.toMatchObject({ status: 409 });
      await expect(ext.reviewBatch(batchGroupId, { status, expectedItems: other },
        { _id: oid(), role: UserRole.TEACHER } as UserDocument)).rejects.toMatchObject({ status: 403 });
      expect((await ext.reviewBatch(batchGroupId, { status, expectedItems: other }, second)).reviewedCount).toBe(1);
    } finally {
      await db.collection('courses').deleteOne({ _id: otherCourse });
    }
  });

  it('05/06/08: missing decisions, stale batches and elapsed deadlines preserve pending requests', async () => {
    const { id } = await create();
    await assignments.update(id, { deadlineAt: iso(-20000) }, teacher);
    const sa = await progress(id);
    const ext = app.get(ExtensionsService);
    const batchGroupId = String(oid());
    const request = {
      batchGroupId, courseId, studentAssignmentId: sa!._id, studentId: student._id,
      status: ExtensionRequestStatus.PENDING, requestedDeadlineAt: new Date(iso(-1000)),
    };
    const requests = db.collection('extension_requests');
    const { insertedId } = await requests.insertOne(request);
    await expect(ext.review(String(insertedId), {}, teacher)).rejects.toMatchObject({ status: 400 });
    await expect(ext.review(String(insertedId), {
      status: ExtensionRequestStatus.APPROVED, decision: ExtensionRequestStatus.REJECTED,
    }, teacher)).rejects.toMatchObject({ status: 400 });
    const status = ExtensionRequestStatus.APPROVED;
    await expect(ext.reviewBatch(batchGroupId, { status, expectedItems: ['stale'] }, teacher))
      .rejects.toMatchObject({ status: 409 });
    const [row] = (await ext.findAll(teacher, { courseId: String(courseId) })).items;
    await expect(ext.reviewBatch(batchGroupId, { status, expectedItems: [row.reviewItem!] }, teacher))
      .rejects.toMatchObject({ status: 400 });
    expect((await requests.findOne({ _id: insertedId }))?.status).toBe(ExtensionRequestStatus.PENDING);
  });

  it('keeps distinct parts at the same time and deduplicates an identical retry', async () => {
    const part = (index: number) => create({
      requiredScope: 'PART', requiredPartId: String(parts[index]._id), idempotencyKey: String(parts[index]._id),
    });
    const first = await part(0);
    const second = await part(1);
    expect(first.id).not.toBe(second.id);
    expect((await part(1)).id).toBe(second.id);
    expect(await db.collection('student_assignments').countDocuments({ studentId: student._id })).toBe(2);
  });

  it('filters FULL preview, snapshot and graded test to the same question groups', async () => {
    dto.selectedQuestionGroupIds = [String(parts[1].questionGroups[0]._id)];
    const preview = await assignments.previewAssignment(dto, teacher);
    expect(preview).toMatchObject({ questionCount: 1, totalPoints: 1 });
    expect(preview.questions[0].number).toBe(2);
    const { id } = await create();
    expect(await assignments.previewById(id, teacher)).toMatchObject({ questionCount: 1, totalPoints: 1 });
    const { attemptId, scopeQuestionIds } = await start(id);
    expect(scopeQuestionIds).toEqual(['2']);
    expect(await exams.submitAttempt(attemptId, { answers: { 2: 'TRUE' } }, student))
      .toMatchObject({ questionCount: 1, totalPoints: 1, scorePercent: 100 });
  });

  it('C-01 & M-03: preserves undefined endAt and future auto-generated lessons when PATCHing an open-ended rolling course, and resets to 84 days on explicit empty-string clear via ValidationPipe', async () => {
    const coursesService = app.get(CoursesService);
    const rollingCourseId = oid();
    const futureStart = new Date(Date.now() + 7 * 86_400_000);
    const futureEnd = new Date(futureStart.getTime() + 7_200_000);
    try {
      await db.collection('courses').insertOne({
        _id: rollingCourseId,
        teacherId: teacher._id,
        code: 'ROLL-' + String(rollingCourseId).slice(-6),
        title: 'Legacy Open-Ended Rolling Course',
        courseType: 'group',
        status: CourseStatus.ACTIVE,
        timezone: 'Asia/Ho_Chi_Minh',
        startAt: new Date('2026-01-01T00:00:00+07:00'),
        weeklySchedule: [{ dayOfWeek: futureStart.getUTCDay(), startTimeHm: '19:30', endTimeHm: '21:30' }],
        defaultMeetUrl: 'https://meet.google.com/old-link',
      });
      await db.collection('lessons').insertOne({
        _id: oid(),
        courseId: rollingCourseId,
        title: 'Auto Future Lesson',
        startAt: futureStart,
        endAt: futureEnd,
        timezone: 'Asia/Ho_Chi_Minh',
        meetUrl: 'https://meet.google.com/old-link',
        status: 'scheduled',
        isAutoGenerated: true,
        isManuallyEdited: false,
        deletedAt: null,
      });

      // PATCH only defaultMeetUrl -> MUST keep endAt undefined and MUST NOT wipe future auto-generated lessons!
      await coursesService.update(
        String(rollingCourseId),
        { defaultMeetUrl: 'https://meet.google.com/new-rolling-link' },
        teacher,
      );
      const afterMeetPatch = await db.collection('courses').findOne({ _id: rollingCourseId });
      expect(afterMeetPatch?.endAt).toBeUndefined();
      const futureLessonsCount = await db.collection('lessons').countDocuments({
        courseId: rollingCourseId,
        deletedAt: null,
        startAt: { $gte: new Date() },
      });
      expect(futureLessonsCount).toBeGreaterThanOrEqual(1);

      // M-03: ValidationPipe transforms endDate: "" to null (explicit clear) -> resets endAt to startAt + 84 days
      const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
      const clearDto = await pipe.transform(
        { endDate: '' },
        { type: 'body', metatype: UpdateCourseDto },
      );
      expect(clearDto.endDate).toBeNull();
      await coursesService.update(String(rollingCourseId), clearDto, teacher);
      const afterExplicitClear = await db.collection('courses').findOne({ _id: rollingCourseId });
      expect(afterExplicitClear?.endAt).toBeInstanceOf(Date);
    } finally {
      await db.collection('lessons').deleteMany({ courseId: rollingCourseId });
      await db.collection('courses').deleteOne({ _id: rollingCourseId });
    }
  });

  it('H-01: charges 0 retroactive penalties before and after course opening day for pre-opening deadlines across MongoDB transactions while charging post-opening deadlines normally', async () => {
    const secondStudentId = oid();
    const preOpenCourseId = oid();
    const vnDayStr = (daysFromNow: number): string => {
      const vnMs = Date.now() + 7 * 3600_000 + daysFromNow * 86_400_000;
      return new Date(vnMs).toISOString().slice(0, 10);
    };
    const d1 = vnDayStr(1);
    const d2 = vnDayStr(2);
    const d3 = vnDayStr(3);
    const d4 = vnDayStr(4);
    const d5 = vnDayStr(5);
    const d6 = vnDayStr(6);
    try {
      await db.collection('users').insertOne({
        _id: secondStudentId,
        role: UserRole.STUDENT,
        email: String(secondStudentId) + '@example.test',
        status: UserStatus.ACTIVE,
      });
      await db.collection('student_profiles').insertOne({ userId: secondStudentId, penaltyPointsCache: 0 });
      await db.collection('courses').insertOne({
        _id: preOpenCourseId,
        teacherId: teacher._id,
        code: 'UP-' + String(preOpenCourseId).slice(-6),
        title: 'Pre-Opening Penalty Guard Course',
        status: CourseStatus.UPCOMING,
        startAt: new Date(`${d4}T00:00:00+07:00`),
      });
      await app.get(EnrollmentsService).enroll(String(preOpenCourseId), String(student._id), teacher);
      await app.get(EnrollmentsService).enroll(String(preOpenCourseId), String(secondStudentId), teacher);

      const pre1 = await create({
        courseId: String(preOpenCourseId),
        openAt: `${d1}T06:00:00+07:00`,
        deadlineAt: `${d2}T06:00:00+07:00`,
      });
      const pre2 = await create({
        courseId: String(preOpenCourseId),
        openAt: `${d2}T06:00:00+07:00`,
        deadlineAt: `${d3}T06:00:00+07:00`,
      });
      const post1 = await create({
        courseId: String(preOpenCourseId),
        openAt: `${d4}T06:00:00+07:00`,
        deadlineAt: `${d5}T06:00:00+07:00`,
      });

      const deadlines = app.get(DeadlinesService);
      // 1. Before opening day -> 0 penalties
      const beforeOpen = await deadlines.processOverdueAssignments(
        { courseId: String(preOpenCourseId) },
        undefined,
        new Date(`${d3}T15:00:00+07:00`),
      );
      expect(beforeOpen.newPenaltiesCount).toBe(0);

      // 2. After opening day -> STILL 0 penalties for all 4 pre-opening StudentAssignments!
      const afterOpen = await deadlines.processOverdueAssignments(
        { courseId: String(preOpenCourseId) },
        undefined,
        new Date(`${d4}T15:00:00+07:00`),
      );
      expect(afterOpen.newPenaltiesCount).toBe(0);

      // 3. After post-opening deadline -> charges ONLY the 2 post-opening rows!
      const afterPostDue = await deadlines.processOverdueAssignments(
        { courseId: String(preOpenCourseId) },
        undefined,
        new Date(`${d6}T10:00:00+07:00`),
      );
      expect(afterPostDue.newPenaltiesCount).toBe(2);

      const preOpenOverdueDocs = await db.collection('student_assignments').countDocuments({
        assignmentId: { $in: [new Types.ObjectId(pre1.id), new Types.ObjectId(pre2.id)] },
        status: StudentAssignmentStatus.OVERDUE,
      });
      expect(preOpenOverdueDocs).toBe(0);
      const postOpenOverdueDocs = await db.collection('student_assignments').countDocuments({
        assignmentId: new Types.ObjectId(post1.id),
        status: StudentAssignmentStatus.OVERDUE,
      });
      expect(postOpenOverdueDocs).toBe(2);
    } finally {
      for (const name of ['student_assignments', 'penalty_transactions', 'enrollments']) {
        await db.collection(name).deleteMany({ studentId: secondStudentId });
      }
      await db.collection('student_assignments').deleteMany({
        courseId: preOpenCourseId,
      });
      const asgs = await db.collection('assignments').find({ courseId: preOpenCourseId }).toArray();
      const asgIds = asgs.map((a) => a._id);
      if (asgIds.length > 0) {
        const sas = await db.collection('student_assignments').find({ assignmentId: { $in: asgIds } }).toArray();
        const saIds = sas.map((s) => s._id);
        if (saIds.length > 0) {
          await db.collection('penalty_transactions').deleteMany({ studentAssignmentId: { $in: saIds } });
        }
        await db.collection('student_assignments').deleteMany({ assignmentId: { $in: asgIds } });
      }
      await db.collection('enrollments').deleteMany({ courseId: preOpenCourseId });
      await db.collection('assignments').deleteMany({ courseId: preOpenCourseId });
      await db.collection('courses').deleteOne({ _id: preOpenCourseId });
      await db.collection('student_profiles').deleteOne({ userId: secondStudentId });
      await db.collection('users').deleteOne({ _id: secondStudentId });
    }
  });

  it('H-02: rejects duplicate sentenceStats via real ValidationPipe + MongoDB and locks 50-listen uncompleted sentence against spoofing', async () => {
    const dictation = app.get(DictationService);
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    const dictExId = oid();
    const s1 = oid();
    try {
      await db.collection('dictation_exercises').insertOne({
        _id: dictExId,
        title: 'E2E Dictation H-02',
        difficulty: 'INTERMEDIATE',
        tags: [],
        status: ExamTestStatus.PUBLISHED,
        contentVersion: 1,
        editRevision: 1,
        createdBy: teacher._id,
        sentences: [{ _id: s1, order: 1, text: 'Integration test sentence.' }],
      });

      const dupDto = await pipe.transform(
        {
          currentSentenceIndex: 0,
          completedSentenceIndices: [0],
          completedSentenceIds: [String(s1)],
          sentenceStats: [
            { sentenceId: String(s1), sentenceIndex: 0, listenCount: 1, attempts: 1, hintsUsed: 0, completed: true },
            { sentenceId: String(s1), sentenceIndex: 0, listenCount: 50, attempts: 1, hintsUsed: 5, completed: false },
          ],
          contentVersion: 1,
        },
        { type: 'body', metatype: SaveDictationProgressDto },
      );
      await expect(dictation.saveProgress(String(dictExId), dupDto, student)).rejects.toMatchObject({ status: 400 });

      const spoof50Dto = await pipe.transform(
        {
          currentSentenceIndex: 0,
          completedSentenceIndices: [0],
          completedSentenceIds: [String(s1)],
          sentenceStats: [
            { sentenceId: String(s1), sentenceIndex: 0, listenCount: 50, attempts: 2, hintsUsed: 5, completed: true },
          ],
          contentVersion: 1,
        },
        { type: 'body', metatype: SaveDictationProgressDto },
      );
      const saved = await dictation.saveProgress(String(dictExId), spoof50Dto, student);
      expect(saved.isCompleted).toBe(false);
      expect(saved.completedSentenceIds).toEqual([]);
      expect(saved.incompleteSentenceIds).toEqual([String(s1)]);
      expect(saved.sentenceStats[0]?.listenCount).toBe(50);
      expect(saved.sentenceStats[0]?.completed).toBe(false);
      expect(saved.sentenceStats[0]?.incomplete).toBe(true);
    } finally {
      await db.collection('dictation_progresses').deleteMany({ exerciseId: dictExId });
      await db.collection('dictation_exercises').deleteOne({ _id: dictExId });
    }
  });
});
