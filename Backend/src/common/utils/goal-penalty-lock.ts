import type { ClientSession, Model, Types } from 'mongoose';
import type { StudentProfileDocument } from 'src/database/schemas/student-profile.schema';

/** Both the scanner and reviewer must write this row before reading the opposite decision. */
export async function lockGoalPenalties(
  profiles: Model<StudentProfileDocument>, studentId: Types.ObjectId, session: ClientSession,
) {
  try {
    await profiles.updateOne(
      { userId: studentId }, { $inc: { penaltyRevision: 1 } }, { session, upsert: true },
    );
  } catch (error: any) {
    // Concurrent first use can race on the unique userId index. Retry the entire snapshot.
    if (error?.code === 11000 && error.keyPattern?.userId) {
      error.addErrorLabel?.('TransientTransactionError');
    }
    throw error;
  }
}
