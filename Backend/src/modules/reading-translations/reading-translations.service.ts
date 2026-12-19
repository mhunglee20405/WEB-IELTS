import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  TranslationSubmission,
  TranslationSubmissionDocument,
} from 'src/database/schemas/translation-submission.schema';
import {
  ExamTest,
  ExamTestDocument,
} from 'src/database/schemas/exam-test.schema';
import {
  ExamAttempt,
  ExamAttemptDocument,
} from 'src/database/schemas/exam-attempt.schema';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import { Assignment, AssignmentDocument } from 'src/database/schemas/assignment.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  ExamSkill,
  ExamMode,
  ExamTestStatus,
  AttemptStatus,
  EnrollmentStatus,
  StudentAssignmentStatus,
  TranslationSubmissionStatus,
  UserRole,
} from 'src/database/schemas/enums';
import {
  SaveTranslationDraftDto,
  SubmitReadingTranslationDto,
  ReviewReadingTranslationDto,
  TeacherTranslationQueryDto,
} from './dto/reading-translation.dto';
import { extractObjectId } from 'src/modules/exam-tests/mappers/exam-test.mapper';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { gradeQuestion } from 'src/common/utils/exam-grading.util';
import { leanIfAvailable } from 'src/common/utils/mongoose.util';
import { getRuntimeAcademicSettings } from 'src/common/constants';
import { formatVnDateTime } from 'src/common/utils/timezone.util';

@Injectable()
export class ReadingTranslationsService {
  constructor(
    @InjectModel(TranslationSubmission.name)
    private translationModel: Model<TranslationSubmissionDocument>,
    @InjectModel(ExamTest.name)
    private examTestModel: Model<ExamTestDocument>,
    @InjectModel(ExamAttempt.name)
    private examAttemptModel: Model<ExamAttemptDocument>,
    @Optional()
    @InjectModel(Course.name)
    private courseModel?: Model<CourseDocument>,
    @Optional()
    @InjectModel(Assignment.name)
    private assignmentModel?: Model<AssignmentDocument>,
    @Optional()
    @InjectModel(Enrollment.name)
    private enrollmentModel?: Model<EnrollmentDocument>,
    @Optional()
    @InjectModel(StudentAssignment.name)
    private studentAssignmentModel?: Model<StudentAssignmentDocument>,
  ) { }

  private async execQuery<T>(query: any): Promise<T> {
    if (!query) return query;
    return typeof query.exec === 'function' ? await query.exec() : await query;
  }

  private resolveMinTranslationWords(part: { minTranslationWords?: number }): number {
    return typeof part?.minTranslationWords === 'number' && part.minTranslationWords >= 1
      ? part.minTranslationWords
      : 30;
  }

  private countWords(text: string): number {
    return text
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
  }

  private assertTranslationEditable(sub: TranslationSubmissionDocument): void {
    const normalizedStatus = String(sub.status || '').toLowerCase();
    if (
      normalizedStatus === TranslationSubmissionStatus.SUBMITTED ||
      normalizedStatus === TranslationSubmissionStatus.REVIEWED
    ) {
      throw new BadRequestException('Cannot edit a submitted or reviewed translation');
    }
  }

  private async resolvePassThreshold(
    studentId: Types.ObjectId,
    test: ExamTestDocument,
    studentAssignmentId?: string,
  ): Promise<number> {
    const fallback = test.passScore ?? getRuntimeAcademicSettings().passScorePercent;
    if (
      !studentAssignmentId ||
      !Types.ObjectId.isValid(studentAssignmentId) ||
      !this.studentAssignmentModel ||
      !this.assignmentModel
    ) {
      return fallback;
    }

    const sa = await this.execQuery<any>(
      leanIfAvailable(this.studentAssignmentModel.findById(studentAssignmentId)),
    );
    if (!sa) {
      return fallback;
    }
    if (sa.studentId && extractObjectId(sa.studentId) !== extractObjectId(studentId)) {
      return fallback;
    }
    if (!sa.assignmentId) {
      return fallback;
    }

    const assignment =
      typeof sa.assignmentId === 'object' &&
        !(sa.assignmentId instanceof Types.ObjectId) &&
        ('targetScorePercent' in sa.assignmentId ||
          'examTestId' in sa.assignmentId ||
          'exerciseId' in sa.assignmentId)
        ? sa.assignmentId
        : await this.execQuery<AssignmentDocument | null>(
          leanIfAvailable(this.assignmentModel.findById(sa.assignmentId)),
        );

    if (!assignment) {
      return fallback;
    }

    const testIdStr = extractObjectId(test._id);
    const linkedExamTestId =
      assignment.examTestId != null ? extractObjectId(assignment.examTestId) : '';
    const linkedExerciseId =
      assignment.exerciseId != null ? extractObjectId(assignment.exerciseId) : '';
    if (
      (linkedExamTestId || linkedExerciseId) &&
      linkedExamTestId !== testIdStr &&
      linkedExerciseId !== testIdStr
    ) {
      return fallback;
    }

    return assignment.targetScorePercent ?? fallback;
  }

  private async resolveTestAndPassage(
    passageId: string,
    testId?: string,
  ): Promise<{ test: ExamTestDocument; part: any }> {
    if (!Types.ObjectId.isValid(passageId)) {
      throw new NotFoundException('Passage not found');
    }

    let test: ExamTestDocument | null = null;
    if (testId && Types.ObjectId.isValid(testId)) {
      test = await leanIfAvailable(this.examTestModel.findById(testId)).exec();
    }
    if (!test) {
      test = await leanIfAvailable(
        this.examTestModel.findOne({ 'parts._id': passageId }),
      ).exec();
    }
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }

    const part = (test.parts || []).find((p: any) => extractObjectId(p._id) === passageId);
    if (!part) {
      throw new NotFoundException('Passage not found in this test');
    }

    return { test, part };
  }

  private isPrivilegedTestReader(user: UserDocument, test: ExamTestDocument): boolean {
    if (isAdminActor(user)) {
      return true;
    }
    if (
      hasRole(user, UserRole.TEACHER) &&
      test?.createdBy &&
      extractObjectId(test.createdBy) === extractObjectId(user._id)
    ) {
      return true;
    }
    return false;
  }

  private async assertTeacherCanReview(
    sub: TranslationSubmissionDocument,
    teacher: UserDocument,
  ): Promise<void> {
    if (isAdminActor(teacher)) {
      return;
    }
    if (!hasRole(teacher, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot review translations');
    }

    if (sub.testId) {
      const test = await leanIfAvailable(this.examTestModel.findById(sub.testId)).exec();
      if (test && extractObjectId(test.createdBy) === extractObjectId(teacher._id)) {
        return;
      }
    }

    const teacherCourses = this.courseModel
      ? await leanIfAvailable(this.courseModel.find({ teacherId: teacher._id })).exec()
      : [];
    const teacherCourseIds = teacherCourses.map((c) => c._id as Types.ObjectId);

    if (teacherCourseIds.length > 0 && this.assignmentModel) {
      const assignmentOr: Record<string, any>[] = [];
      if (sub.assignmentId) {
        assignmentOr.push({ _id: sub.assignmentId });
      }
      if (sub.testId) {
        assignmentOr.push({ examTestId: sub.testId }, { exerciseId: sub.testId });
      }

      if (assignmentOr.length > 0) {
        const matchedAssignments = await leanIfAvailable(
          this.assignmentModel.find({
            courseId: { $in: teacherCourseIds },
            $or: assignmentOr,
          }),
        ).exec();

        if (matchedAssignments.length > 0) {
          if (
            sub.assignmentId &&
            matchedAssignments.some(
              (a) => extractObjectId(a._id) === extractObjectId(sub.assignmentId),
            )
          ) {
            return;
          }

          if (!this.enrollmentModel) {
            return;
          }

          const matchedCourseIds = matchedAssignments.map((a) => a.courseId);
          const enrollment = await leanIfAvailable(
            this.enrollmentModel.findOne({
              courseId: { $in: matchedCourseIds },
              studentId: sub.studentId,
              status: EnrollmentStatus.ACTIVE,
            }),
          ).exec();

          if (enrollment) {
            return;
          }
        }
      }
    }

    throw new ForbiddenException('You do not have access to review this translation');
  }

  private isStudentAssignmentPassed(sa: any, thresholdPercent: number): boolean {
    if (sa?.bestScore !== undefined && sa?.bestScore !== null) {
      return Number(sa.bestScore) >= thresholdPercent;
    }
    return Boolean(sa?.isTargetAchieved || sa?.status === StudentAssignmentStatus.PASSED);
  }

  private doesAssignmentCoverPassage(
    assignment: any,
    testIdStr: string,
    passageId: string,
  ): boolean {
    const linkedExamTestId =
      assignment?.examTestId != null ? extractObjectId(assignment.examTestId) : '';
    const linkedExerciseId =
      assignment?.exerciseId != null ? extractObjectId(assignment.exerciseId) : '';
    if (linkedExamTestId !== testIdStr && linkedExerciseId !== testIdStr) {
      return false;
    }
    if (
      assignment?.requiredScope === 'PART' &&
      assignment?.requiredPartId &&
      String(assignment.requiredPartId) !== passageId
    ) {
      return false;
    }
    return true;
  }

  private async validateAndResolveStudentAssignment(
    studentId: Types.ObjectId,
    test: ExamTestDocument,
    passageId: string,
    studentAssignmentId: string,
  ): Promise<{ sa: StudentAssignmentDocument; assignment: AssignmentDocument }> {
    if (!Types.ObjectId.isValid(studentAssignmentId)) {
      throw new BadRequestException('Invalid studentAssignmentId');
    }
    if (!this.studentAssignmentModel || !this.assignmentModel) {
      throw new NotFoundException('Student assignment not found');
    }

    const sa = await this.execQuery<StudentAssignmentDocument | null>(
      leanIfAvailable(this.studentAssignmentModel.findById(studentAssignmentId)),
    );
    if (!sa) {
      throw new NotFoundException('Student assignment not found');
    }

    if (extractObjectId(sa.studentId) !== extractObjectId(studentId)) {
      throw new ForbiddenException('You cannot link another student’s assignment');
    }

    if (sa.status === StudentAssignmentStatus.EXCUSED) {
      throw new ForbiddenException('Excused assignments cannot submit reading translations');
    }

    const assignment =
      typeof sa.assignmentId === 'object' &&
        !(sa.assignmentId instanceof Types.ObjectId) &&
        ('examTestId' in (sa.assignmentId as any) || 'exerciseId' in (sa.assignmentId as any))
        ? (sa.assignmentId as unknown as AssignmentDocument)
        : await this.execQuery<AssignmentDocument | null>(
          leanIfAvailable(this.assignmentModel.findById(sa.assignmentId)),
        );

    if (!assignment) {
      throw new NotFoundException('Assignment not found');
    }

    const testIdStr = extractObjectId(test._id);
    if (!this.doesAssignmentCoverPassage(assignment, testIdStr, passageId)) {
      throw new ForbiddenException('Passage does not belong to the specified assignment');
    }

    return { sa, assignment };
  }

  /**
   * Evaluates whether a student has passed an attempt or StudentAssignment covering a given passage.
   */
  async checkPassageUnlockStatus(
    studentId: Types.ObjectId,
    test: ExamTestDocument,
    passageId: string,
    studentAssignmentId?: string,
    resolvedPassScore?: number,
  ): Promise<{ unlocked: boolean; sourceAttemptId: string | null }> {
    const passScore =
      resolvedPassScore ??
      (await this.resolvePassThreshold(studentId, test, studentAssignmentId));

    // Find all submitted attempts for this student and test
    const attempts = await leanIfAvailable(
      this.examAttemptModel
        .find({
          studentId,
          testId: test._id,
          status: { $in: [AttemptStatus.SUBMITTED, AttemptStatus.AUTO_SUBMITTED] },
        })
        .sort({ submittedAt: -1 }),
    ).exec();

    // Map questions in test
    const questionMap = new Map<string, any>();
    for (const part of test.parts || []) {
      for (const group of part.questionGroups || []) {
        for (const q of group.questions || []) {
          questionMap.set(q.number.toString(), {
            type: q.type || group.type,
            points: q.points ?? 1,
            grading: q.grading,
          });
        }
      }
    }

    for (const att of attempts) {
      // Check if attempt covers this passage
      const isFull = att.mode === ExamMode.FULL;
      const isTargetPart = att.mode === ExamMode.PART && att.partId === passageId;

      if (!isFull && !isTargetPart) {
        continue;
      }

      // Check if this attempt passed (>= 70%)
      const studentAnswers = att.savedAnswers instanceof Map
        ? att.savedAnswers
        : new Map(Object.entries(att.savedAnswers || {}));

      let earned = 0;
      let total = 0;

      for (const qNum of att.scopeQuestionIds) {
        const q = questionMap.get(qNum);
        const qPoints = q?.points ?? 1;
        total += qPoints;

        const val = studentAnswers.get(qNum);
        const res = gradeQuestion(q?.type, val, q?.grading, qPoints);
        if (res.isCorrect) {
          earned += res.awardedPoints;
        }
      }

      const scorePercent = total > 0 ? (earned / total) * 100 : 0;

      if (scorePercent >= passScore) {
        return {
          unlocked: true,
          sourceAttemptId: extractObjectId(att._id),
        };
      }
    }

    // Also unlock if the student has a passed non-excused StudentAssignment covering this passage
    if (this.studentAssignmentModel && this.assignmentModel) {
      const testIdStr = extractObjectId(test._id);
      if (studentAssignmentId && Types.ObjectId.isValid(studentAssignmentId)) {
        const sa = await this.execQuery<any>(
          leanIfAvailable(this.studentAssignmentModel.findById(studentAssignmentId)),
        );
        if (
          sa &&
          extractObjectId(sa.studentId) === extractObjectId(studentId) &&
          sa.status !== StudentAssignmentStatus.EXCUSED &&
          sa.assignmentId
        ) {
          const assignment =
            typeof sa.assignmentId === 'object' &&
              !(sa.assignmentId instanceof Types.ObjectId) &&
              ('examTestId' in sa.assignmentId || 'exerciseId' in sa.assignmentId)
              ? sa.assignmentId
              : await this.execQuery<any>(
                leanIfAvailable(this.assignmentModel.findById(sa.assignmentId)),
              );
          if (assignment && this.doesAssignmentCoverPassage(assignment, testIdStr, passageId)) {
            const threshold = assignment.targetScorePercent ?? passScore;
            if (this.isStudentAssignmentPassed(sa, threshold)) {
              return { unlocked: true, sourceAttemptId: null };
            }
          }
        }
      } else if (
        typeof this.assignmentModel.find === 'function' &&
        typeof this.studentAssignmentModel.find === 'function'
      ) {
        const matchingAssignments = await this.execQuery<any[]>(
          leanIfAvailable(
            this.assignmentModel.find({
              $or: [{ examTestId: test._id }, { exerciseId: test._id }],
            }),
          ),
        );
        const coveringAssignments = (matchingAssignments || []).filter((a) =>
          this.doesAssignmentCoverPassage(a, testIdStr, passageId),
        );
        if (coveringAssignments.length > 0) {
          const asgById = new Map<string, any>();
          const asgIds: Types.ObjectId[] = [];
          for (const a of coveringAssignments) {
            const idStr = extractObjectId(a._id);
            asgById.set(idStr, a);
            if (Types.ObjectId.isValid(idStr)) {
              asgIds.push(new Types.ObjectId(idStr));
            }
          }
          const studentAssignments = await this.execQuery<any[]>(
            leanIfAvailable(
              this.studentAssignmentModel.find({
                studentId,
                assignmentId: { $in: asgIds },
                status: { $ne: StudentAssignmentStatus.EXCUSED },
              }),
            ),
          );
          for (const sa of studentAssignments || []) {
            if (this.isStudentAssignmentPassed(sa, passScore)) {
              return { unlocked: true, sourceAttemptId: null };
            }
          }
        }
      }
    }

    return { unlocked: false, sourceAttemptId: null };
  }

  async getEligibility(testId: string, studentAssignmentId: string | undefined, student: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await leanIfAvailable(this.examTestModel.findById(testId)).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }

    if (test.skill !== ExamSkill.READING) {
      throw new BadRequestException('Translation features are only available for Reading tests');
    }

    if (!this.isPrivilegedTestReader(student, test) && test.status !== ExamTestStatus.PUBLISHED) {
      throw new ForbiddenException('This exam test is not published');
    }

    const passThresholdPercent = await this.resolvePassThreshold(
      student._id as Types.ObjectId,
      test,
      studentAssignmentId,
    );

    const passageStatuses = await Promise.all(
      (test.parts || []).map(async (part) => {
        const partId = extractObjectId((part as any)._id);
        const existingFilter: Record<string, any> = {
          studentId: student._id,
          testId: test._id,
          passageId: partId,
        };

        const [unlockInfo, existingSub] = await Promise.all([
          this.checkPassageUnlockStatus(
            student._id as Types.ObjectId,
            test,
            partId,
            studentAssignmentId,
            passThresholdPercent,
          ),
          this.execQuery<any>(leanIfAvailable(this.translationModel.findOne(existingFilter))),
        ]);

        let status = 'LOCKED';
        if (unlockInfo.unlocked) {
          status = existingSub ? existingSub.status.toUpperCase() : 'DRAFT';
        }

        return {
          passageId: partId,
          ordinal: part.ordinal,
          partNumber: part.ordinal,
          title: part.title,
          passageTitle: part.title,
          unlocked: unlockInfo.unlocked,
          eligible: unlockInfo.unlocked,
          sourceAttemptId: unlockInfo.sourceAttemptId,
          unlockedByAttemptId: unlockInfo.sourceAttemptId,
          status,
          lockReason: unlockInfo.unlocked
            ? null
            : `Cần đạt từ ${passThresholdPercent}% trở lên cho Passage này để mở khóa dịch.`,
          hasSubmission: Boolean(existingSub),
          submissionStatus: existingSub?.status || null,
          updatedAt: existingSub?.updatedAt ? new Date(existingSub.updatedAt).toISOString() : null,
          submittedAt: existingSub?.submittedAt
            ? new Date(existingSub.submittedAt).toISOString()
            : null,
          reviewedAt: existingSub?.reviewedAt
            ? new Date(existingSub.reviewedAt).toISOString()
            : null,
        };
      }),
    );

    const fullTestPassed = (passageStatuses.length > 0 && passageStatuses.every((p) => p.unlocked)) || false;

    return {
      testId: extractObjectId(test._id),
      testTitle: test.title,
      exerciseVersion: test.version,
      translationEnabled: test.translationEnabled,
      passThresholdPercent,
      fullTestPassed,
      passages: passageStatuses,
    };
  }

  async getPassageForTranslation(
    passageId: string,
    testId: string | undefined,
    studentAssignmentId: string | undefined,
    student: UserDocument,
  ) {
    return this.getPassageTranslation(passageId, testId, studentAssignmentId, student);
  }

  async getPassageTranslation(
    passageId: string,
    testId: string | undefined,
    studentAssignmentId: string | undefined,
    student: UserDocument,
  ) {
    const { test, part } = await this.resolveTestAndPassage(passageId, testId);
    if (!this.isPrivilegedTestReader(student, test) && test.status !== ExamTestStatus.PUBLISHED) {
      throw new ForbiddenException('This exam test is not published');
    }

    const [unlockInfo, existing] = await Promise.all([
      this.checkPassageUnlockStatus(
        student._id as Types.ObjectId,
        test,
        passageId,
        studentAssignmentId,
      ),
      this.execQuery<any>(
        leanIfAvailable(
          this.translationModel.findOne({
            studentId: student._id,
            testId: test._id,
            passageId,
          }),
        ),
      ),
    ]);

    const id = existing ? extractObjectId(existing._id) : undefined;
    const status = unlockInfo.unlocked ? (existing ? existing.status.toUpperCase() : 'DRAFT') : 'LOCKED';
    const isCompleted = status === 'SUBMITTED' || status === 'REVIEWED';
    const minTranslationWords = this.resolveMinTranslationWords(part);

    const canReadLockedPassage = this.isPrivilegedTestReader(student, test) || unlockInfo.unlocked;

    return {
      id,
      testId: extractObjectId(test._id),
      testTitle: test.title,
      passageId,
      partNumber: part.ordinal,
      ordinal: part.ordinal,
      passageTitle: part.title,
      title: part.title,
      passageHtml: canReadLockedPassage ? part.contentHtml || '' : '',
      sourceContentHtml: canReadLockedPassage ? part.contentHtml || '' : '',
      unlocked: unlockInfo.unlocked,
      status,
      revision: (existing as any)?.version || (existing as any)?.__v || 1,
      textVi: existing?.translatedText || '',
      translatedText: existing?.translatedText || '',
      minTranslationWords,
      sampleTranslationUnlocked: isCompleted,
      sampleTranslationHtml: isCompleted ? (part.sampleTranslationHtml || null) : null,
      teacherFeedback: existing?.teacherComment || null,
      teacherComment: existing?.teacherComment || null,
      reviewedBy: existing?.reviewedBy ? extractObjectId(existing.reviewedBy) : null,
      reviewedAt: existing?.reviewedAt ? new Date(existing.reviewedAt).toISOString() : null,
      updatedAt: existing?.updatedAt ? new Date(existing.updatedAt).toISOString() : null,
      submittedAt: existing?.submittedAt ? new Date(existing.submittedAt).toISOString() : null,
      studentAssignmentId: studentAssignmentId || null,
    };
  }

  async saveDraft(passageId: string, dto: SaveTranslationDraftDto, student: UserDocument) {
    const { test } = await this.resolveTestAndPassage(passageId, dto.testId);
    if (!this.isPrivilegedTestReader(student, test) && test.status !== ExamTestStatus.PUBLISHED) {
      throw new ForbiddenException('This exam test is not published');
    }

    const linkedContext = dto.studentAssignmentId
      ? await this.validateAndResolveStudentAssignment(
        student._id as Types.ObjectId,
        test,
        passageId,
        dto.studentAssignmentId,
      )
      : null;

    const filter: Record<string, any> = linkedContext
      ? {
        studentId: student._id,
        $or: [
          { testId: test._id, passageId },
          { studentAssignmentId: linkedContext.sa._id, passageId },
          { studentAssignmentId: linkedContext.sa._id, passageId: { $exists: false } },
        ],
      }
      : {
        studentId: student._id,
        testId: test._id,
        passageId,
      };

    // Keep full Mongoose document (no .lean()) because sub.save() is called below
    const [unlockInfo, existingSub] = await Promise.all([
      this.checkPassageUnlockStatus(
        student._id as Types.ObjectId,
        test,
        passageId,
        dto.studentAssignmentId,
      ),
      this.execQuery<TranslationSubmissionDocument | null>(this.translationModel.findOne(filter)),
    ]);

    if (!unlockInfo.unlocked) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'TRANSLATION_LOCKED',
        message: 'Passage chưa được mở khóa vì chưa có attempt PASS hợp lệ.',
      });
    }

    let sub = existingSub;

    if (sub) {
      this.assertTranslationEditable(sub);
      sub.translatedText = dto.textVi;
      sub.status = TranslationSubmissionStatus.DRAFT;
      sub.testId = test._id as Types.ObjectId;
      sub.passageId = passageId;
      if (linkedContext) {
        sub.studentAssignmentId = linkedContext.sa._id as Types.ObjectId;
        sub.assignmentId = linkedContext.assignment._id as Types.ObjectId;
      }
      await sub.save();
    } else {
      sub = new this.translationModel({
        studentId: student._id,
        testId: test._id,
        passageId,
        exerciseVersion: dto.exerciseVersion || test.version,
        studentAssignmentId: linkedContext
          ? (linkedContext.sa._id as Types.ObjectId)
          : undefined,
        assignmentId: linkedContext
          ? (linkedContext.assignment._id as Types.ObjectId)
          : undefined,
        sourceAttemptId: unlockInfo.sourceAttemptId ? new Types.ObjectId(unlockInfo.sourceAttemptId) : undefined,
        translatedText: dto.textVi,
        status: TranslationSubmissionStatus.DRAFT,
      });
      await sub.save();
    }

    const id = extractObjectId(sub._id);
    return {
      id,
      passageId,
      status: sub.status.toUpperCase(),
      textVi: sub.translatedText,
      translatedText: sub.translatedText,
      updatedAt: sub.updatedAt ? sub.updatedAt.toISOString() : new Date().toISOString(),
      revision: (sub as any).version || (sub as any).__v || 1,
    };
  }

  async submitTranslation(passageId: string, dto: SubmitReadingTranslationDto, student: UserDocument) {
    const { test, part } = await this.resolveTestAndPassage(passageId, dto.testId);
    if (!this.isPrivilegedTestReader(student, test) && test.status !== ExamTestStatus.PUBLISHED) {
      throw new ForbiddenException('This exam test is not published');
    }

    const linkedContext = dto.studentAssignmentId
      ? await this.validateAndResolveStudentAssignment(
        student._id as Types.ObjectId,
        test,
        passageId,
        dto.studentAssignmentId,
      )
      : null;

    const filter: Record<string, any> = linkedContext
      ? {
        studentId: student._id,
        $or: [
          { testId: test._id, passageId },
          { studentAssignmentId: linkedContext.sa._id, passageId },
          { studentAssignmentId: linkedContext.sa._id, passageId: { $exists: false } },
        ],
      }
      : {
        studentId: student._id,
        testId: test._id,
        passageId,
      };

    // Keep full Mongoose document (no .lean()) because sub.save() is called below
    const [unlockInfo, existingSub] = await Promise.all([
      this.checkPassageUnlockStatus(
        student._id as Types.ObjectId,
        test,
        passageId,
        dto.studentAssignmentId,
      ),
      this.execQuery<TranslationSubmissionDocument | null>(this.translationModel.findOne(filter)),
    ]);

    if (!unlockInfo.unlocked) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'TRANSLATION_LOCKED',
        message: 'Passage chưa được mở khóa vì chưa có attempt PASS hợp lệ.',
      });
    }

    let sub = existingSub;

    const submittedAt = new Date();
    const submittedDateVn = formatVnDateTime(submittedAt).slice(0, 10);
    const minTranslationWords = this.resolveMinTranslationWords(part);
    const finalText = dto.textVi !== undefined ? dto.textVi : sub?.translatedText || '';
    const wordCount = this.countWords(finalText);

    if (sub) {
      this.assertTranslationEditable(sub);
      if (wordCount < minTranslationWords) {
        throw new BadRequestException(
          `Bài dịch cần tối thiểu ${minTranslationWords} từ để hoàn thành và mở bài dịch mẫu (hiện có ${wordCount} từ).`,
        );
      }
      if (dto.textVi !== undefined) {
        sub.translatedText = dto.textVi;
      }
      sub.status = TranslationSubmissionStatus.SUBMITTED;
      sub.submittedAt = submittedAt;
      const existingDates = Array.isArray(sub.submittedDatesVn) ? sub.submittedDatesVn : [];
      if (!existingDates.includes(submittedDateVn)) {
        sub.submittedDatesVn = [...existingDates, submittedDateVn];
      }
      sub.testId = test._id as Types.ObjectId;
      sub.passageId = passageId;
      if (linkedContext) {
        sub.studentAssignmentId = linkedContext.sa._id as Types.ObjectId;
        sub.assignmentId = linkedContext.assignment._id as Types.ObjectId;
      }
      await sub.save();
    } else {
      if (!dto.textVi) {
        throw new BadRequestException('translatedText is required when submitting a translation');
      }
      if (wordCount < minTranslationWords) {
        throw new BadRequestException(
          `Bài dịch cần tối thiểu ${minTranslationWords} từ để hoàn thành và mở bài dịch mẫu (hiện có ${wordCount} từ).`,
        );
      }
      sub = new this.translationModel({
        studentId: student._id,
        testId: test._id,
        passageId,
        exerciseVersion: dto.exerciseVersion || test.version,
        studentAssignmentId: linkedContext
          ? (linkedContext.sa._id as Types.ObjectId)
          : undefined,
        assignmentId: linkedContext
          ? (linkedContext.assignment._id as Types.ObjectId)
          : undefined,
        sourceAttemptId: unlockInfo.sourceAttemptId ? new Types.ObjectId(unlockInfo.sourceAttemptId) : undefined,
        translatedText: dto.textVi,
        status: TranslationSubmissionStatus.SUBMITTED,
        submittedAt,
        submittedDatesVn: [submittedDateVn],
      });
      await sub.save();
    }

    const id = extractObjectId(sub._id);
    return {
      id,
      passageId,
      status: sub.status.toUpperCase(),
      textVi: sub.translatedText,
      translatedText: sub.translatedText,
      minTranslationWords,
      sampleTranslationUnlocked: true,
      sampleTranslationHtml: part.sampleTranslationHtml || null,
      submittedAt: sub.submittedAt ? sub.submittedAt.toISOString() : new Date().toISOString(),
      revision: (sub as any).version || (sub as any).__v || 1,
    };
  }

  private async buildScopedTranslationOrConditions(options: {
    courseIds: Types.ObjectId[];
    assignmentIds: Types.ObjectId[];
    assignedTestIds: Types.ObjectId[];
    authoredTestIds?: Types.ObjectId[];
  }): Promise<Record<string, any>[]> {
    const { courseIds, assignmentIds, assignedTestIds, authoredTestIds = [] } = options;
    const authoredIdSet = new Set(authoredTestIds.map((id) => extractObjectId(id)));
    const sharedAssignedTestIds = assignedTestIds.filter(
      (id) => !authoredIdSet.has(extractObjectId(id)),
    );

    const scopeOr: Record<string, any>[] = [];
    if (authoredTestIds.length > 0) {
      scopeOr.push({ testId: { $in: authoredTestIds } });
    }
    if (assignmentIds.length > 0) {
      scopeOr.push({ assignmentId: { $in: assignmentIds } });
    }
    if (sharedAssignedTestIds.length > 0 && courseIds.length > 0) {
      if (this.enrollmentModel) {
        const enrollments = await leanIfAvailable(
          this.enrollmentModel.find({
            courseId: { $in: courseIds },
            status: EnrollmentStatus.ACTIVE,
          }),
        ).exec();
        const enrolledStudentIds = enrollments.map((e) => e.studentId);
        if (enrolledStudentIds.length > 0) {
          scopeOr.push({
            testId: { $in: sharedAssignedTestIds },
            studentId: { $in: enrolledStudentIds },
          });
        }
      } else {
        scopeOr.push({ testId: { $in: sharedAssignedTestIds } });
      }
    }

    return scopeOr;
  }

  async findAllForTeacher(query: TeacherTranslationQueryDto, actor: UserDocument) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot view translation submissions list');
    }

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const emptyResult = {
      items: [],
      total: 0,
      page,
      limit,
      totalPages: 1,
    };

    const filter: Record<string, any> = {};
    if (query.status) {
      filter.status = query.status.toLowerCase();
    }
    if (query.testId && Types.ObjectId.isValid(query.testId)) {
      filter.testId = new Types.ObjectId(query.testId);
    }

    if (query.courseId) {
      if (!Types.ObjectId.isValid(query.courseId)) {
        throw new BadRequestException('Invalid courseId');
      }
      const courseObjId = new Types.ObjectId(query.courseId);
      const [course, assignments] = await Promise.all([
        this.courseModel
          ? leanIfAvailable(this.courseModel.findById(query.courseId)).exec()
          : Promise.resolve(null),
        this.assignmentModel
          ? leanIfAvailable(this.assignmentModel.find({ courseId: courseObjId })).exec()
          : Promise.resolve([]),
      ]);
      if (!isAdminActor(actor)) {
        if (!course || extractObjectId(course.teacherId) !== extractObjectId(actor._id)) {
          throw new ForbiddenException('You do not teach this course');
        }
      } else if (!course && this.courseModel) {
        throw new NotFoundException('Course not found');
      }

      const courseAssignmentIds = assignments.map((a) => a._id as Types.ObjectId);
      const courseTestIds = assignments
        .flatMap((a) => [a.examTestId, a.exerciseId])
        .filter((id): id is Types.ObjectId => Boolean(id));

      if (courseAssignmentIds.length === 0 && courseTestIds.length === 0) {
        return emptyResult;
      }

      const courseScopeOr = await this.buildScopedTranslationOrConditions({
        courseIds: [courseObjId],
        assignmentIds: courseAssignmentIds,
        assignedTestIds: courseTestIds,
      });
      if (courseScopeOr.length === 0) {
        return emptyResult;
      }
      filter.$or = courseScopeOr;
    } else if (!isAdminActor(actor)) {
      const [ownedTests, teacherCourses] = await Promise.all([
        leanIfAvailable(this.examTestModel.find({ createdBy: actor._id })).exec(),
        this.courseModel
          ? leanIfAvailable(this.courseModel.find({ teacherId: actor._id })).exec()
          : Promise.resolve([]),
      ]);
      const ownedTestIds = ownedTests.map((t) => t._id as Types.ObjectId);
      const teacherCourseIds = teacherCourses.map((c) => c._id as Types.ObjectId);

      const teacherAssignments =
        teacherCourseIds.length > 0 && this.assignmentModel
          ? await leanIfAvailable(
            this.assignmentModel.find({ courseId: { $in: teacherCourseIds } }),
          ).exec()
          : [];
      const teacherAssignmentIds = teacherAssignments.map((a) => a._id as Types.ObjectId);
      const assignedTestIds = teacherAssignments
        .flatMap((a) => [a.examTestId, a.exerciseId])
        .filter((id): id is Types.ObjectId => Boolean(id));

      const scopeOr = await this.buildScopedTranslationOrConditions({
        courseIds: teacherCourseIds,
        assignmentIds: teacherAssignmentIds,
        assignedTestIds,
        authoredTestIds: ownedTestIds,
      });

      if (scopeOr.length === 0) {
        return emptyResult;
      }
      filter.$or = scopeOr;
    }

    const [docs, total] = await Promise.all([
      leanIfAvailable(
        this.translationModel
          .find(filter)
          .populate('studentId', 'fullName name email')
          .populate('testId', 'title parts')
          .sort({ submittedAt: -1, createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit),
      ).exec(),
      this.translationModel.countDocuments(filter).exec(),
    ]);

    const items = docs.map((d: any) => {
      const test = d.testId as any;
      const part = (test?.parts || []).find(
        (p: any) =>
          extractObjectId(p._id) === String(d.passageId) ||
          String(p.ordinal) === String(d.passageId),
      );
      const partNumber =
        part?.ordinal ??
        (d.passageId && !isNaN(Number(d.passageId)) ? Number(d.passageId) : 1);
      const passageTitle = part?.title || `Passage ${partNumber}`;
      const passageHtml = part?.contentHtml || '';

      const studentName = d.studentId?.fullName || d.studentId?.name || 'Học viên';

      return {
        id: extractObjectId(d._id),
        translationId: extractObjectId(d._id),
        studentId: d.studentId ? extractObjectId(d.studentId._id || d.studentId) : null,
        studentName,
        studentEmail: d.studentId?.email || null,
        testId: d.testId ? extractObjectId(d.testId._id || d.testId) : null,
        testTitle: d.testId?.title || null,
        passageId: d.passageId || null,
        partNumber,
        passageTitle,
        passageHtml,
        paragraphs: [],
        status: (d.status || '').toUpperCase(),
        textVi: d.translatedText,
        translatedText: d.translatedText,
        submittedAt: d.submittedAt,
        teacherFeedback: d.teacherComment,
        teacherComment: d.teacherComment,
        reviewedAt: d.reviewedAt,
      };
    });

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  async reviewTranslation(translationId: string, dto: ReviewReadingTranslationDto, teacher: UserDocument) {
    if (!isAdminActor(teacher) && !hasRole(teacher, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot review translations');
    }

    if (!Types.ObjectId.isValid(translationId)) {
      throw new NotFoundException('Translation submission not found');
    }

    const sub = await this.translationModel.findById(translationId).exec();
    if (!sub) {
      throw new NotFoundException('Translation submission not found');
    }

    await this.assertTeacherCanReview(sub, teacher);

    if (
      sub.status === TranslationSubmissionStatus.DRAFT ||
      String(sub.status).toLowerCase() === TranslationSubmissionStatus.DRAFT
    ) {
      throw new BadRequestException('Cannot review a draft translation that has not been submitted');
    }

    const comment = dto.teacherComment || dto.feedback || '';
    sub.teacherComment = comment;
    sub.reviewedBy = teacher._id as Types.ObjectId;
    sub.reviewedAt = new Date();

    const isNeedsRevision =
      dto.decision === 'NEEDS_REVISION' ||
      dto.decision === 'needs_revision';

    if (isNeedsRevision) {
      sub.status = TranslationSubmissionStatus.DRAFT;
    } else {
      sub.status = TranslationSubmissionStatus.REVIEWED;
    }

    await sub.save();

    return {
      id: extractObjectId(sub._id),
      translationId: extractObjectId(sub._id),
      status: sub.status.toUpperCase(),
      teacherComment: sub.teacherComment,
      teacherFeedback: sub.teacherComment,
      reviewedAt: sub.reviewedAt,
      reviewedBy: extractObjectId(teacher._id),
    };
  }
}

