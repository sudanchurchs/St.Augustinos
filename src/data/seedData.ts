import type {
  AttendanceRecord,
  ConfidentialNote,
  Member,
  UserAccount,
  VisitationAssignment,
} from '../types/app';
import { REAL_MEMBERS_DATABASE } from './realMembersData';

const BASE_URL =
  typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
    ? import.meta.env.BASE_URL
    : './';

export const FAMILY_LOGO_PATH = `${BASE_URL}assets/aistudio/IMG_20261128_195447_1e944f14.png`;
export const FAMILY_BRAND_NAME = 'أسرة القديس أغسطينوس للشباب الجامعي والخريجين';
export const FAMILY_SHORT_NAME = 'أسرة القديس أغسطينوس';

/**
 * Only the primary Admin account is pre-seeded.
 * Additional Admins can be added from the Admin panel, and servants register
 * themselves through the "تسجيل عضوية" tab on the login screen.
 */
export const INITIAL_USERS: UserAccount[] = [
  {
    id: 'adm-1',
    fullName: 'admin',
    password: 'admin01234567890',
    role: 'admin',
    gender: 'male',
    canTakeAttendance: true,
    canTakeAttendanceAllGenders: true,
    canViewTodayAttendance: true,
    canDoVisitation: true,
    canViewAbsenceTracking: true,
    canViewBirthdays: true,
    canViewAttendanceByDate: true,
    canViewAttendanceArchive: true,
    canViewMasterDatabase: true,
    canAddMembers: true,
    canEditMembers: true,
    canEditMembersInDatabase: true,
    canReviewIssuesInAttendance: true,
    canReviewIssuesInDatabase: true,
    phone: '',
  },
];

export const INITIAL_MEMBERS: Member[] = REAL_MEMBERS_DATABASE;

export const INITIAL_ATTENDANCE: AttendanceRecord[] = [];

export const INITIAL_ASSIGNMENTS: VisitationAssignment[] = [];

export const INITIAL_CONFIDENTIAL_NOTES: ConfidentialNote[] = [];
