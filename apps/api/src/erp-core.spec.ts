import { RbacResolverService } from './rbac/rbac-resolver.service';
import { AuthenticatedUser } from './rbac/permissions.decorator';
import { calculateDailyMetrics, calculateOutsideShiftOvertimeMins } from './attendance/attendance.service';
import { ALLOWED_ATTENDANCE_TRANSITIONS, DEFAULT_EXEMPT_EMAILS } from '@gfe/shared';
import { computeEmployeePayroll } from './payroll/payroll.service';
import { CryptoService } from './common/crypto.service';
import { AuthService } from './auth/auth.service';

describe('Guardian Financial Experts ERP — Core Business Logic', () => {
  describe('Dynamic RBAC & Hierarchical Scoping', () => {
    const resolver = new RbacResolverService({} as never);

    const deptHead: AuthenticatedUser = {
      id: 'u-dh-1',
      email: 'dh@gfe.test',
      employeeId: 'emp-dh-1',
      departmentId: 'dept-dev',
      teamId: null,
      roles: [{ code: 'DEPARTMENT_HEAD', hierarchy: 30, scopeType: 'DEPARTMENT', departmentId: 'dept-dev', teamId: null }],
      permissions: {
        'employees.read': { scopes: [{ scopeType: 'DEPARTMENT', departmentId: 'dept-dev', teamId: null }], denied: false },
        'employees.create': { scopes: [{ scopeType: 'DEPARTMENT', departmentId: 'dept-dev', teamId: null }], denied: false },
      },
      isSuperAdmin: false,
    };

    const teamLeader: AuthenticatedUser = {
      id: 'u-tl-1',
      email: 'tl@gfe.test',
      employeeId: 'emp-tl-1',
      departmentId: 'dept-dev',
      teamId: 'team-fe',
      roles: [{ code: 'TEAM_LEADER', hierarchy: 40, scopeType: 'TEAM', departmentId: 'dept-dev', teamId: 'team-fe' }],
      permissions: {
        'employees.read': { scopes: [{ scopeType: 'TEAM', departmentId: 'dept-dev', teamId: 'team-fe' }], denied: false },
        'employees.delete': { scopes: [], denied: true },
      },
      isSuperAdmin: false,
    };

    it('allows Department Head to access their own department', () => {
      expect(resolver.canAccessDepartment(deptHead, 'employees.create', 'dept-dev')).toBe(true);
    });

    it('blocks Department Head from accessing another department', () => {
      expect(resolver.canAccessDepartment(deptHead, 'employees.read', 'dept-sales')).toBe(false);
    });

    it('blocks Team Leader from deleting employees or accessing another team', () => {
      expect(resolver.hasPermission(teamLeader, 'employees.delete')).toBe(false);
      expect(resolver.canAccessTeam(teamLeader, 'employees.read', 'team-fe', 'dept-dev')).toBe(true);
      expect(resolver.canAccessTeam(teamLeader, 'employees.read', 'team-be', 'dept-dev')).toBe(false);
    });
  });

  describe('Daily Working Hours & Deficit Isolation', () => {
    it('calculates Day 1 deficit and Day 2 overtime independently without carrying over', () => {
      const day1Start = new Date('2026-12-01T04:00:00Z');
      const day1End = new Date('2026-12-01T10:15:00Z'); // 6h 15m = 375 mins
      const day1 = calculateDailyMetrics({
        checkInAt: day1Start,
        checkOutAt: day1End,
        totalBreakMins: 30,
        totalLunchMins: 15,
        totalIdleMins: 0,
        requiredProductiveMins: 435, // 7h 15m
        scheduledPresenceMins: 480,
        breaksPaid: true,
        excludeIdleFromProductive: false,
      });

      expect(day1.productiveMins).toBe(375);
      expect(day1.deficitMins).toBe(60);
      expect(day1.overtimeMins).toBe(0);

      const day2Start = new Date('2026-12-02T04:00:00Z');
      const day2End = new Date('2026-12-02T13:00:00Z'); // 9h = 540 mins
      const day2 = calculateDailyMetrics({
        checkInAt: day2Start,
        checkOutAt: day2End,
        totalBreakMins: 30,
        totalLunchMins: 15,
        totalIdleMins: 0,
        requiredProductiveMins: 435,
        scheduledPresenceMins: 480,
        breaksPaid: true,
        excludeIdleFromProductive: false,
      });

      expect(day2.productiveMins).toBe(540);
      expect(day2.deficitMins).toBe(0);
      expect(day2.overtimeMins).toBe(105);
      // Day 1 deficit remains strictly 60 minutes
      expect(day1.deficitMins).toBe(60);
    });
  });

  describe('Decimal-Safe Payroll Calculation (INR 20,000 Example)', () => {
    it('computes monthly salary using exact decimal arithmetic', () => {
      const result = computeEmployeePayroll({
        monthlyGross: 20000,
        basicSalary: 10000,
        hra: 4000,
        allowances: 6000,
        scheduledWorkingDays: 26,
        paidLeaveDays: 1,
        unpaidLeaveDays: 0,
        totalDeficitMins: 0,
        approvedOvertimeMins: 0,
        requiredDailyMins: 435,
        overtimeMultiplier: 1.5,
        pfApplicable: true,
        esiApplicable: true,
        ptApplicable: true,
        deductDeficit: false,
      });

      expect(result.grossEarnings).toBe('20000');
      expect(result.pfDeduction).toBe('1200'); // 12% of 10,000
      expect(result.esiDeduction).toBe('150'); // 0.75% of 20,000
      expect(result.ptDeduction).toBe('200');
      expect(result.totalDeductions).toBe('1550');
      expect(result.netPayable).toBe('18450');
    });
  });

  describe('CryptoService Field Encryption & HMAC', () => {
    const cryptoSvc = new CryptoService();

    it('round-trips AES-256-GCM encryption for bank/tax fields', () => {
      const secret = JSON.stringify({ accountNumber: '123456789012', ifsc: 'HDFC0001234' });
      const encrypted = cryptoSvc.encrypt(secret);
      expect(encrypted).not.toContain('123456789012');
      expect(cryptoSvc.decrypt(encrypted)).toBe(secret);
    });

    it('verifies timing-safe HMAC signatures', () => {
      const sig = cryptoSvc.hmacSha256('secret-key', 'agent:ts:key:HEARTBEAT');
      expect(cryptoSvc.timingSafeEqualHex(sig, sig)).toBe(true);
      expect(cryptoSvc.timingSafeEqualHex(sig, '0'.repeat(sig.length))).toBe(false);
    });
  });

  describe('Batch 1 — Timer Synchronization, Overtime & Break Rules', () => {
    it('computes overtime strictly from early check-in and post-shift work (never skipped breaks)', () => {
      // Checked in 10:30 AM IST, out 6:00 PM IST -> 0 overtime even if breaks were skipped
      const onShift = calculateOutsideShiftOvertimeMins(
        new Date('2026-12-22T05:00:00.000Z'), // 10:30 AM IST
        new Date('2026-12-22T12:30:00.000Z'), // 6:00 PM IST
        '10:30',
        '18:00',
      );
      expect(onShift).toBe(0);

      // Checked in 10:00 AM IST (30m early), out 6:20 PM IST (20m late) -> 50m overtime
      const extended = calculateOutsideShiftOvertimeMins(
        new Date('2026-12-22T04:30:00.000Z'), // 10:00 AM IST
        new Date('2026-12-22T12:50:00.000Z'), // 6:20 PM IST
        '10:30',
        '18:00',
      );
      expect(extended).toBe(50);
    });

    it('enforces valid attendance break-state transitions and keeps exempt emails configured', () => {
      expect(ALLOWED_ATTENDANCE_TRANSITIONS.WORKING).toContain('ON_BREAK');
      expect(ALLOWED_ATTENDANCE_TRANSITIONS.WORKING).toContain('ON_LUNCH');
      expect(ALLOWED_ATTENDANCE_TRANSITIONS.ON_BREAK).toContain('WORKING');
      expect(DEFAULT_EXEMPT_EMAILS).toContain('naitik.it@guardianfinancialexperts.com');
      expect(DEFAULT_EXEMPT_EMAILS).toContain('harshika.it@guardianfinancialexperts.com');
      expect(DEFAULT_EXEMPT_EMAILS).toContain('shruti.yadav@guardianfinancialexperts.com');
    });

    it('blocks revoking another user session in AuthService.revokeMySession', async () => {
      const mockPrisma = {
        userSession: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'sess-other',
            userId: 'user-victim',
            revokedAt: null,
          }),
          update: jest.fn(),
        },
      };
      const auth = new AuthService(mockPrisma as never, {} as never, {} as never, {} as never, {} as never);
      await expect(auth.revokeMySession('user-attacker', 'sess-other')).rejects.toThrow('Session not found');
      expect(mockPrisma.userSession.update).not.toHaveBeenCalled();
    });
  });
});
