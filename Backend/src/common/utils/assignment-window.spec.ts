import { resolveAssignmentWindow, canAttemptAssignment } from './assignment-window';
import { AssignmentStatus, StudentAssignmentStatus } from 'src/database/schemas/enums';
import { estimateBandFromPercent } from './estimate-band';

describe('assignment windows', () => {
  it.each([
    { assignedDate: '2027-02-29' }, { targetDate: '2027-02-31' },
    { assignedDate: '2028-04-31' },
    { openAt: '2026-12-13T00:00Z', dueAt: '2026-12-11T00:00Z' },
    { openAt: '2026-12-13T00:00Z', deadlineAt: '2026-12-13T00:00Z' },
    { deadlineAt: '2026-12-13T00:00Z', dueAt: '2026-12-14T00:00Z' },
  ])('rejects invalid schedule %j', (input) => {
    expect(() => resolveAssignmentWindow(input)).toThrow();
  });

  it('accepts leap day and preserves explicit times across updates', () => {
    const bounds = resolveAssignmentWindow({
      assignedDate: '2028-02-29', openAt: '2028-02-28T17:00:00Z', dueAt: '2028-02-29T03:30:00Z',
    });
    expect(bounds.assignedDate).toBe('2028-02-29');
    expect(bounds.dueAt.toISOString()).toBe('2028-02-29T03:30:00.000Z');
    expect(() => resolveAssignmentWindow({ dueAt: '2028-02-28T16:00:00Z' }, bounds)).toThrow();
  });

  it('respects opening, individual deadline, retake permission and attempt limit', () => {
    const assignment = { status: AssignmentStatus.SCHEDULED, openAt: new Date(100), maxAttempts: 2, allowRetake: true };
    const canStart = (ms: number, count: number) => canAttemptAssignment(
      assignment, StudentAssignmentStatus.SUBMITTED, count, new Date(200), ms,
    );
    expect(canStart(99, 1)).toBe(false);
    expect(canStart(100, 1)).toBe(true);
    // Cách A: past effective deadline remains attemptable when open and attempts remain
    expect(canStart(200, 1)).toBe(true);
    expect(canStart(150, 2)).toBe(false);
    expect(
      canAttemptAssignment(
        assignment,
        StudentAssignmentStatus.OVERDUE,
        1,
        new Date(200),
        250,
      ),
    ).toBe(true);
    expect(
      canAttemptAssignment(
        { ...assignment, status: AssignmentStatus.CLOSED },
        StudentAssignmentStatus.OVERDUE,
        1,
        new Date(200),
        250,
      ),
    ).toBe(false);
    assignment.allowRetake = false;
    expect(canStart(150, 1)).toBe(false);
    expect(
      canAttemptAssignment(
        assignment,
        StudentAssignmentStatus.OVERDUE,
        1,
        new Date(200),
        250,
      ),
    ).toBe(false);
  });

  it('uses the dashboard estimate at the 90% boundary', () => {
    expect(estimateBandFromPercent(89)).toBe(8);
    expect(estimateBandFromPercent(90)).toBe(8.5);
  });
});
