import { EnrollmentStatus as Status } from 'src/database/schemas/enums';
import { enrolledDuring } from './enrollment-window';

describe('enrolledDuring', () => {
  const joinedAt = new Date(100);
  const later = new Date(200);
  const active = { status: Status.ACTIVE, changedAt: joinedAt };
  const dropped = { status: Status.DROPPED, changedAt: joinedAt };

  it('honours the last real transition even when join and drop share a millisecond', () => {
    expect(enrolledDuring({ joinedAt, history: [active, dropped] }, joinedAt)).toBe(false);
    expect(enrolledDuring({ joinedAt, history: [dropped, active] }, joinedAt)).toBe(true);
  });

  it('retains attendance after completion, but honours a departure and a gap', () => {
    const completed = { status: Status.COMPLETED, changedAt: later };
    const membership = { status: Status.COMPLETED, joinedAt, history: [active, completed] };
    expect(enrolledDuring(membership, joinedAt, later)).toBe(true);
    expect(enrolledDuring({ ...membership, leftAt: new Date(250) }, new Date(300))).toBe(false);
    const history = [active, { ...dropped, changedAt: later }, { ...active, changedAt: new Date(300) }];
    expect(enrolledDuring({ history }, joinedAt, new Date(400))).toBe(false);
    expect(enrolledDuring({ history }, new Date(300))).toBe(true);
  });

  it('falls back to createdAt only for active legacy records without a join history', () => {
    const legacy = { status: Status.ACTIVE, createdAt: later };
    expect(enrolledDuring(legacy, joinedAt)).toBe(false);
    expect(enrolledDuring(legacy, later)).toBe(true);
    expect(enrolledDuring({ ...legacy, status: Status.DROPPED }, later)).toBe(false);
    expect(enrolledDuring({ status: Status.ACTIVE }, later)).toBe(false);
  });
});
