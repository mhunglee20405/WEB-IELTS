import { ExamAttemptsService } from '../exam-attempts/exam-attempts.service';
import { ExtensionRequest } from 'src/database/schemas/extension-request.schema';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { OPENABLE_STATUSES } from 'src/common/utils/assignment-window';
import { AssignmentDocument } from 'src/database/schemas/assignment.schema';
import { AssignmentStatus, AttemptStatus, ExtensionRequestStatus, StudentAssignmentStatus } from 'src/database/schemas/enums';
import { ExamAttempt } from 'src/database/schemas/exam-attempt.schema';
import { PenaltyTransaction } from 'src/database/schemas/penalty-transaction.schema';
import { StudentAssignment } from 'src/database/schemas/student-assignment.schema';
import { StudentProfile } from 'src/database/schemas/student-profile.schema';
import { Submission } from 'src/database/schemas/submission.schema';

@Injectable()
export class AssignmentProgressService {
  constructor(
    @InjectModel(StudentAssignment.name) private readonly students: Model<StudentAssignment>,
    @InjectModel(ExamAttempt.name) private readonly attempts: Model<ExamAttempt>,
    @InjectModel(Submission.name) private readonly submissions: Model<Submission>,
    @InjectModel(PenaltyTransaction.name) private readonly penalties: Model<PenaltyTransaction>,
    @InjectModel(StudentProfile.name) private readonly profiles: Model<StudentProfile>,
    @InjectModel(ExtensionRequest.name) private readonly extensions: Model<ExtensionRequest>,
    private readonly exams: ExamAttemptsService,
  ) {}

  // All writes share the assignment edit transaction, including any refunds.
  async synchronize(
    assignment: AssignmentDocument,
    previous: { deadlineAt: Date; status: AssignmentStatus; targetScorePercent?: number },
    actorId: Types.ObjectId,
    session: ClientSession,
  ) {
    const { _id: assignmentId, deadlineAt, targetScorePercent: target } = assignment;
    const now = new Date();
    const active = { assignmentId, status: AttemptStatus.IN_PROGRESS };
    if (previous.status !== assignment.status && !OPENABLE_STATUSES.includes(assignment.status)) {
      await this.attempts.updateMany(active, { $set: { status: AttemptStatus.EXPIRED } }, { session });
    }

    if (deadlineAt.getTime() !== previous.deadlineAt.getTime()) {
      const rows = await this.students.find({ assignmentId }).session(session);
      // Recover approved dates for assignments created before individualDeadlineAt existed.
      const legacy = rows.filter(row => !row.individualDeadlineAt).map(row => row._id);
      const approved = legacy.length ? await this.extensions.find({
        studentAssignmentId: { $in: legacy }, status: ExtensionRequestStatus.APPROVED,
      }).session(session) : [];
      const personal = new Map<string, Date>();
      for (const request of approved) {
        const key = String(request.studentAssignmentId);
        const date = request.grantedDeadlineAt ?? request.requestedDeadlineAt;
        if (date > (personal.get(key) ?? new Date(0))) personal.set(key, date);
      }
      const deadlines = new Map<string, Date>();
      const reopened: Types.ObjectId[] = [];
      const changes = rows.map(row => {
        const key = String(row._id);
        const individual = row.individualDeadlineAt ?? personal.get(key) ??
          (row.effectiveDeadlineAt > previous.deadlineAt ? row.effectiveDeadlineAt : undefined);
        const due = individual && individual > deadlineAt ? individual : deadlineAt;
        const reopen = row.status === StudentAssignmentStatus.OVERDUE && due > now;
        // A teacher may extend the common deadline after the student has already passed late.
        const coveredPass = row.status === StudentAssignmentStatus.PASSED &&
          row.passedAt && row.passedAt > row.effectiveDeadlineAt && row.passedAt <= due;
        if (reopen || coveredPass) reopened.push(row._id);
        deadlines.set(key, due);
        return { updateOne: {
          filter: { _id: row._id },
          update: {
            $set: {
              effectiveDeadlineAt: due,
              ...(individual && { individualDeadlineAt: individual }),
              ...(reopen && { status: row.lastSubmittedAt || row.attemptsCount
                ? StudentAssignmentStatus.SUBMITTED : StudentAssignmentStatus.NOT_STARTED }),
            },
            ...((reopen || coveredPass) && { $unset: { penaltyAppliedAt: 1 as const, latePassPending: 1 as const } }),
          },
        } };
      });
      if (changes.length) await this.students.bulkWrite(changes, { session });
      await this.exams.syncDeadlines(assignment, deadlines, session);
      await this.reverseOverdue(reopened, actorId, 'extension', session);
    }

    // A higher target never revokes a previously earned pass.
    if (target != null && target !== previous.targetScorePercent) {
      const qualified = {
        assignmentId,
        bestScore: { $gte: target },
        status: { $nin: [
          StudentAssignmentStatus.EXCUSED, StudentAssignmentStatus.COMPLETED, StudentAssignmentStatus.PASSED,
        ] },
      };
      const ids = await this.students.distinct<'_id', Types.ObjectId>('_id', qualified).session(session);
      await this.students.updateMany(qualified, {
        $set: { status: StudentAssignmentStatus.PASSED, isTargetAchieved: true, passedAt: now },
        $unset: { penaltyAppliedAt: 1 },
      }, { session });
      const passingScores = {
        assignmentId,
        $expr: { $gte: [{ $ifNull: ['$rawScorePercent', '$scorePercent'] }, target] },
      };
      await this.submissions.updateMany(passingScores, { $set: { isPassed: true } }, { session });
      await this.attempts.updateMany(passingScores, { $set: { passed: true } }, { session });
      await this.reverseOverdue(ids, actorId, 'threshold', session);
    }
  }

  private async reverseOverdue(
    ids: Types.ObjectId[],
    actorId: Types.ObjectId,
    cause: 'extension' | 'threshold',
    session: ClientSession,
  ) {
    if (!ids.length) return;
    const charges = await this.penalties.find({
      studentAssignmentId: { $in: ids },
      idempotencyKey: /^penalty:overdue:/,
      isReversed: { $ne: true },
      deltaPoints: { $gt: 0 },
    }).session(session);
    if (!charges.length) return;

    const reason = cause === 'extension'
      ? 'Hoàn điểm phạt khi giáo viên gia hạn chung'
      : 'Hoàn điểm phạt khi bài đã đạt ngưỡng điểm mới';
    await this.penalties.insertMany(charges.map((charge) => ({
      studentId: charge.studentId,
      studentAssignmentId: charge.studentAssignmentId,
      deltaPoints: -charge.deltaPoints,
      reversedTransactionId: charge._id,
      // The deadline scanner distinguishes extensions from manual waivers by prefix.
      idempotencyKey: `penalty:reversal:${cause}:assignment:${charge._id}`,
      actorId,
      reason,
    })), { session });
    await this.penalties.updateMany(
      { _id: { $in: charges.map((charge) => charge._id) } },
      { $set: { isReversed: true, reversedBy: actorId, reversedAt: new Date(), reversalReason: reason } },
      { session },
    );
    await this.profiles.bulkWrite(charges.map((charge) => ({
      updateOne: {
        filter: { userId: charge.studentId },
        update: [{ $set: {
          penaltyPointsCache: { $max: [0, { $subtract: ['$penaltyPointsCache', charge.deltaPoints] }] },
        } }],
      },
    })), { session });
  }
}
