import { UserRole } from 'src/database/schemas/enums';
import { getEffectiveRoles, hasRole, isAdminActor } from './role.util';

describe('role.util (AUTH-01 & F-11)', () => {
  describe('getEffectiveRoles', () => {
    it('returns empty array for null or undefined actor', () => {
      expect(getEffectiveRoles(null)).toEqual([]);
      expect(getEffectiveRoles(undefined)).toEqual([]);
      expect(getEffectiveRoles({} as any)).toEqual([]);
    });

    it('falls back to [actor.role] when roles array is missing or empty', () => {
      expect(getEffectiveRoles({ role: UserRole.STUDENT })).toEqual([UserRole.STUDENT]);
      expect(getEffectiveRoles({ role: UserRole.TEACHER, roles: [] })).toEqual([UserRole.TEACHER]);
    });

    it('returns actor.roles when non-empty array is present', () => {
      expect(
        getEffectiveRoles({
          role: UserRole.STUDENT,
          roles: [UserRole.STUDENT, UserRole.TEACHER],
        }),
      ).toEqual([UserRole.STUDENT, UserRole.TEACHER]);
      expect(
        getEffectiveRoles({
          role: UserRole.TEACHER,
          roles: [UserRole.TEACHER, UserRole.ADMIN],
        }),
      ).toEqual([UserRole.TEACHER, UserRole.ADMIN]);
    });
  });

  describe('hasRole & isAdminActor', () => {
    it('never grants admin to dual-role student+teacher', () => {
      const dualStudentTeacher = {
        role: UserRole.STUDENT,
        roles: [UserRole.STUDENT, UserRole.TEACHER],
      };
      expect(hasRole(dualStudentTeacher, UserRole.STUDENT)).toBe(true);
      expect(hasRole(dualStudentTeacher, UserRole.TEACHER)).toBe(true);
      expect(hasRole(dualStudentTeacher, UserRole.ADMIN)).toBe(false);
      expect(isAdminActor(dualStudentTeacher)).toBe(false);
    });

    it('grants admin visibility to dual-role teacher+admin even when primary role is teacher', () => {
      const dualTeacherAdmin = {
        role: UserRole.TEACHER,
        roles: [UserRole.TEACHER, UserRole.ADMIN],
      };
      expect(hasRole(dualTeacherAdmin, UserRole.TEACHER)).toBe(true);
      expect(hasRole(dualTeacherAdmin, UserRole.ADMIN)).toBe(true);
      expect(isAdminActor(dualTeacherAdmin)).toBe(true);
    });
  });
});
