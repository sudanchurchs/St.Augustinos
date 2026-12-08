export type Role = 'admin' | 'servant';
export type Gender = 'male' | 'female';
export type ThemeMode = 'light' | 'dark';

export type TabId =
  | 'attendance'
  | 'today_attendance'
  | 'visitation'
  | 'absence_tracking'
  | 'birthdays'
  | 'attendance_by_date'
  | 'attendance_archive'
  | 'master_database'
  | 'admin_analytics'
  | 'servants_manager';

export type AbsenceDurationUnit = 'day' | 'week' | 'month' | 'year';
export type VisitationMode = 'general' | 'special';

export interface UserAccount {
  id: string;
  fullName: string; // الاسم الثلاثي
  password: string;
  role: Role;
  gender: Gender;
  canTakeAttendance: boolean; // صلاحية تسجيل الحضور
  canTakeAttendanceAllGenders?: boolean; // صلاحية تسجيل الحضور للجنسين (شباب وشابات) بصرف النظر عن جنس الخادم
  canViewTodayAttendance?: boolean; // صلاحية سجل حضور اليوم
  canDoVisitation: boolean; // صلاحية الافتقاد والمتابعة
  canViewAbsenceTracking?: boolean; // صلاحية متابعة الغياب
  canViewBirthdays?: boolean; // صلاحية داشبورد أعياد الميلاد
  canViewAttendanceByDate?: boolean; // صلاحية سجل الحضور بالتاريخ
  canViewAttendanceArchive?: boolean; // صلاحية بيانات سجل الحضور
  canViewMasterDatabase?: boolean; // صلاحية قاعدة البيانات
  canAddMembers?: boolean; // صلاحية إضافة مخدوم جديد في تسجيل الحضور
  canEditMembers?: boolean; // صلاحية تعديل وحذف بيانات المخدومين من نفس الجنس في تسجيل الحضور
  canEditMembersInDatabase?: boolean; // صلاحية تعديل وحذف بيانات المخدومين من نفس الجنس في قاعدة البيانات
  canReviewIssuesInAttendance?: boolean; // صلاحية إظهار ومراجعة أخطاء البيانات (أسماء مكررة / أرقام ناقصة) في تسجيل الحضور
  canReviewIssuesInDatabase?: boolean; // صلاحية إظهار ومراجعة أخطاء البيانات (أسماء مكررة / أرقام ناقصة) في قاعدة البيانات
  phone?: string;
  birthDate?: string; // تاريخ الميلاد YYYY-MM-DD
  approvalStatus?: 'approved' | 'pending'; // حالة موافقة المسؤولين على التسجيل الذاتي
  registeredAtUTC?: string;
}

export interface Member {
  id: string;
  fullName: string; // الاسم
  phone: string; // رقم التليفون
  birthDate: string; // YYYY-MM-DD
  gender: Gender; // 'male' | 'female'
  stage?: string; // الكلية / الخريجين
  responsibleServantId?: string;
  isVisited: boolean; // Current visitation cycle status (General system)
  visitedAtUTC?: string;
  visitedByServantId?: string;
  visitedByServantName?: string;
}

export interface AttendanceRecord {
  id: string;
  memberId: string;
  dateUTC: string; // YYYY-MM-DD (UTC)
  timestampUTC: string; // Full ISO UTC string
  recordedById: string;
  recordedByName: string;
}

export interface HolidayDate {
  dateUTC: string; // YYYY-MM-DD (Egypt date)
  reason?: string;
  markedByName?: string;
  createdAtUTC?: string;
}

export type AssignmentPeriodType = 'fixed' | 'open';

export interface VisitationAssignment {
  id: string;
  memberId: string;
  servantId: string;
  servantName: string;
  gender: Gender;
  periodType: AssignmentPeriodType;
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  assignedAtUTC: string;
  completed: boolean;
  completedAtUTC?: string;
}

export interface SpecialAssignmentMember {
  memberId: string;
  memberName: string;
  phone: string;
  isVisited: boolean;
  visitedBy?: string;
  visitTimestampUTC?: string;
  /** Optional per-member pin override; when omitted, inherits parent assignment.isPinned */
  isPinned?: boolean;
}

export type SpecialDurationUnit = 'day' | 'week' | 'month';
export type SpecialAssignmentSector = Gender | 'all';

export interface SpecialVisitationAssignment {
  id: string;
  servantId?: string;
  servantName: string;
  gender: SpecialAssignmentSector;
  assignedCount: number;
  /** 0 (or isOpenEnded: true) = open-ended / unlimited duration; positive number = total days */
  durationDays: number;
  isOpenEnded?: boolean;
  durationAmount?: number;
  durationUnit?: SpecialDurationUnit;
  /** When true, members stay permanently pinned to this servant across cycles and can be appended to */
  isPinned?: boolean;
  startDate: string; // YYYY-MM-DD
  createdAtUTC: string;
  members: SpecialAssignmentMember[];
}

export interface VisitLog {
  id: string;
  memberId: string;
  memberName: string;
  servantName: string;
  mode: 'general' | 'special';
  visitDate: string; // YYYY-MM-DD
  timestampUTC: string; // ISO string
  assignmentId?: string;
}

export interface ConfidentialNote {
  id: string;
  memberId: string;
  servantId: string;
  servantName: string;
  category: 'visitation' | 'attendance';
  text: string;
  timestampUTC: string;
  reviewedByAdmin: boolean;
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}

export interface CloudSyncConfig {
  webAppUrl: string;
  lastSyncedAtUTC?: string;
  autoSync: boolean;
}
