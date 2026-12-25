import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  DatabaseBackup,
  KeyRound,
  MessageSquareHeart,
  Pencil,
  Phone,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import type {
  AuditLogEntry,
  CompetitionsSettings,
  CompetitionUserPublic,
  SupportTicket,
  SupportTicketStatus,
} from '../../../types/competitions';
import { competitionsApi } from '../../../utils/competitionsApi';
import {
  buildCallUrl,
  buildWhatsAppUrl,
  canDeleteCompetitionUser,
  canEditCompetitionUser,
  canResetCompetitionUserPassword,
  canToggleCompetitionUserActive,
  copyTextToClipboard,
  formatArabicDateTime,
  SUPPORT_STATUS_LABELS,
  SUPPORT_TYPE_LABELS,
} from '../../../utils/competitionsShared';
import { WhatsAppLogo } from '../WhatsAppLogo';

interface AdminUsersSupportTabProps {
  section: 'users' | 'support' | 'settings';
  currentUser: CompetitionUserPublic;
  refreshTick?: number;
  prefillSearch: string;
  onClearPrefill: () => void;
  onMetaChanged: () => void;
  onJumpToResetUser: (phone: string) => void;
}

export const AdminUsersSupportTab: React.FC<AdminUsersSupportTabProps> = ({
  section,
  currentUser,
  refreshTick = 0,
  prefillSearch,
  onClearPrefill,
  onMetaChanged,
  onJumpToResetUser,
}) => {
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Users & Admins
  const [users, setUsers] = useState<CompetitionUserPublic[]>([]);
  const [userSearch, setUserSearch] = useState(prefillSearch);
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'participant'>('all');
  const [resetTarget, setResetTarget] = useState<CompetitionUserPublic | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [copiedResetPw, setCopiedResetPw] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CompetitionUserPublic | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Edit User modal (Primary Admin only)
  const [editTarget, setEditTarget] = useState<CompetitionUserPublic | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<'admin' | 'participant'>('participant');
  const [editActive, setEditActive] = useState(true);
  const [editPassword, setEditPassword] = useState('');
  const [copiedEditPw, setCopiedEditPw] = useState(false);
  const [editError, setEditError] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Create User / Additional Admin modal
  const isActorPrimaryAdmin = Boolean(currentUser.isPrimaryAdmin);
  const [createOpen, setCreateOpen] = useState(false);
  const [createRole, setCreateRole] = useState<'admin' | 'participant'>('participant');
  const [createName, setCreateName] = useState('');
  const [createPhone, setCreatePhone] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createConfirm, setCreateConfirm] = useState('');
  const [createError, setCreateError] = useState('');
  const [createSubmitting, setCreateSubmitting] = useState(false);

  // Support
  const [tickets, setTickets] = useState<SupportTicket[]>([]);

  // Settings + Audit Logs
  const [settings, setSettings] = useState<CompetitionsSettings>({
    supportWhatsAppNumber: '',
    supportWelcomeText: '',
  });
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  useEffect(() => {
    if (prefillSearch) {
      setUserSearch(prefillSearch);
      onClearPrefill();
    }
  }, [prefillSearch, onClearPrefill]);

  const loadUsers = useCallback(async () => {
    try {
      const res = await competitionsApi.adminListUsers(userSearch);
      setUsers(res.users);
    } catch {
      // ignore
    }
  }, [userSearch]);

  const loadSupport = useCallback(async () => {
    try {
      const res = await competitionsApi.adminListSupport();
      setTickets(res.tickets);
    } catch {
      // ignore
    }
  }, []);

  const loadSettingsAndLogs = useCallback(async () => {
    try {
      const [sRes, lRes] = await Promise.all([
        competitionsApi.adminGetSettings(),
        competitionsApi.adminListAuditLogs(),
      ]);
      setSettings(sRes.settings);
      setAuditLogs(lRes.logs);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (section === 'users') {
      const t = window.setTimeout(loadUsers, 150);
      return () => window.clearTimeout(t);
    }
    if (section === 'support') loadSupport();
    if (section === 'settings') loadSettingsAndLogs();
  }, [section, loadUsers, loadSupport, loadSettingsAndLogs]);

  // Live silent refresh when server broadcasts a sync update (e.g. from GitHub Pages / Google Sheets)
  useEffect(() => {
    if (!refreshTick) return;
    if (busyUserId || deletingUser || createOpen || resetTarget || deleteTarget || editTarget) return;
    if (section === 'users') void loadUsers();
    else if (section === 'support') void loadSupport();
    else if (section === 'settings') void loadSettingsAndLogs();
  }, [
    refreshTick,
    section,
    busyUserId,
    deletingUser,
    createOpen,
    resetTarget,
    deleteTarget,
    editTarget,
    loadUsers,
    loadSupport,
    loadSettingsAndLogs,
  ]);

  const handleResetPw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setFeedback(null);
    try {
      await competitionsApi.adminResetUserPassword(resetTarget.id, newPassword);
      setFeedback({ tone: 'ok', text: `تم تعيين كلمة مرور جديدة للحساب "${resetTarget.fullName}".` });
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر إعادة تعيين كلمة المرور.',
      });
    }
  };

  const openCreateModal = (role: 'admin' | 'participant') => {
    if (role === 'admin' && !isActorPrimaryAdmin) return;
    setCreateRole(role);
    setCreateName('');
    setCreatePhone('');
    setCreatePassword('');
    setCreateConfirm('');
    setCreateError('');
    setCreateOpen(true);
  };

  const openEditModal = (u: CompetitionUserPublic) => {
    if (!canEditCompetitionUser(currentUser, u)) return;
    setEditTarget(u);
    setEditName(u.fullName);
    setEditPhone(u.rawPhone || '');
    setEditRole(u.role);
    setEditActive(u.isActive);
    setEditPassword('');
    setCopiedEditPw(false);
    setEditError('');
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || editSubmitting) return;
    setEditError('');
    setEditSubmitting(true);
    setBusyUserId(editTarget.id);
    try {
      const payload: {
        fullName: string;
        phone?: string;
        role?: 'admin' | 'participant';
        isActive?: boolean;
        newPassword?: string;
      } = {
        fullName: editName,
        phone: editPhone.trim(),
      };
      if (!editTarget.isPrimaryAdmin && editTarget.id !== currentUser.id) {
        payload.role = editRole;
        payload.isActive = editActive;
      }
      if (editPassword.trim()) {
        payload.newPassword = editPassword;
      }
      const res = await competitionsApi.adminUpdateUser(editTarget.id, payload);
      setUsers((prev) =>
        sortUsersList(prev.map((item) => (item.id === res.user.id ? { ...item, ...res.user } : item)))
      );
      setFeedback({
        tone: 'ok',
        text: `تم تحديث بيانات "${res.user.fullName}" وحفظها ومزامنتها فوراً.`,
      });
      setEditTarget(null);
      setEditPassword('');
      setCopiedEditPw(false);
      onMetaChanged();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'تعذر تعديل بيانات الحساب.');
    } finally {
      setEditSubmitting(false);
      setBusyUserId(null);
    }
  };

  const sortUsersList = useCallback((list: CompetitionUserPublic[]) => {
    return [...list].sort((a, b) => {
      if (Boolean(a.isPrimaryAdmin) !== Boolean(b.isPrimaryAdmin)) return a.isPrimaryAdmin ? -1 : 1;
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createSubmitting) return;
    setCreateError('');
    setCreateSubmitting(true);
    try {
      const res = await competitionsApi.adminCreateUser({
        fullName: createName,
        phone: createPhone.trim() || undefined,
        role: createRole,
        password: createPassword,
        confirmPassword: createConfirm,
      });
      setUsers((prev) => sortUsersList([res.user, ...prev.filter((u) => u.id !== res.user.id)]));
      setCreateOpen(false);
      setFeedback({
        tone: 'ok',
        text:
          createRole === 'admin'
            ? `تم إضافة حساب أدمن إضافي باسم "${res.user.fullName}" بنجاح.`
            : `تم إضافة المشارك "${res.user.fullName}" بنجاح.`,
      });
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'تعذر إنشاء الحساب.');
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleToggleRole = async (u: CompetitionUserPublic) => {
    if (busyUserId === u.id) return;
    setBusyUserId(u.id);
    setFeedback(null);
    const nextRole: 'admin' | 'participant' = u.role === 'admin' ? 'participant' : 'admin';
    // Optimistically reflect the new role immediately so the UI never feels stuck
    setUsers((prev) =>
      sortUsersList(prev.map((item) => (item.id === u.id ? { ...item, role: nextRole } : item)))
    );
    try {
      const res = await competitionsApi.adminUpdateUserRole(u.id, nextRole);
      setUsers((prev) =>
        sortUsersList(prev.map((item) => (item.id === res.user.id ? { ...item, ...res.user } : item)))
      );
      setFeedback({
        tone: 'ok',
        text:
          nextRole === 'admin'
            ? `تم ترقية "${u.fullName}" إلى أدمن إضافي بنجاح وحُفظت الصلاحية فوراً.`
            : `تم إرجاع "${u.fullName}" إلى حساب مشارك.`,
      });
    } catch (err) {
      // Revert optimistic update only on a genuine error
      setUsers((prev) =>
        sortUsersList(prev.map((item) => (item.id === u.id ? { ...item, role: u.role } : item)))
      );
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر تعديل صلاحية الحساب.',
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleActive = async (u: CompetitionUserPublic) => {
    if (busyUserId === u.id) return;
    setBusyUserId(u.id);
    setFeedback(null);
    const prevActive = u.isActive;
    setUsers((prev) =>
      prev.map((item) => (item.id === u.id ? { ...item, isActive: !prevActive } : item))
    );
    try {
      const res = await competitionsApi.adminToggleUserActive(u.id);
      setUsers((prev) =>
        prev.map((item) => (item.id === res.user.id ? { ...item, ...res.user } : item))
      );
    } catch (err) {
      setUsers((prev) =>
        prev.map((item) => (item.id === u.id ? { ...item, isActive: prevActive } : item))
      );
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر تعديل الحالة.',
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteTarget || deletingUser) return;
    const target = deleteTarget;
    setDeletingUser(true);
    setBusyUserId(target.id);
    setFeedback(null);
    try {
      await competitionsApi.adminDeleteUser(target.id);
      setUsers((prev) => prev.filter((item) => item.id !== target.id));
      setDeleteTarget(null);
      setFeedback({
        tone: 'ok',
        text:
          target.role === 'admin'
            ? `تم حذف حساب الأدمن "${target.fullName}" نهائياً ومزامنة الحذف مع Google Sheets.`
            : `تم حذف حساب المشارك "${target.fullName}" نهائياً ومزامنة الحذف مع Google Sheets.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر حذف الحساب.',
      });
    } finally {
      setDeletingUser(false);
      setBusyUserId(null);
    }
  };

  const filteredUsers =
    roleFilter === 'all' ? users : users.filter((u) => u.role === roleFilter);
  const adminsCount = users.filter((u) => u.role === 'admin').length;
  const participantsCount = users.filter((u) => u.role === 'participant').length;

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await competitionsApi.adminUpdateSettings(settings);
      setSettings(res.settings);
      setFeedback({ tone: 'ok', text: 'تم حفظ إعدادات الدعم الفني بنجاح.' });
      onMetaChanged();
      loadSettingsAndLogs();
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.',
      });
    }
  };

  const handleDownloadBackup = async () => {
    setFeedback(null);
    try {
      await competitionsApi.downloadAdminFile('/admin/backup', 'competitions-backup.json');
      setFeedback({ tone: 'ok', text: 'تم تحميل النسخة الاحتياطية بنجاح.' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحميل النسخة الاحتياطية.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          role="alert"
          className={`p-3 rounded-xl text-xs font-bold flex items-center justify-between ${
            feedback.tone === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'bg-red-50 text-red-800 border border-red-200 dark:bg-red-950/40 dark:text-red-200'
          }`}
        >
          <span className="flex items-center gap-1.5">
            {feedback.tone === 'ok' && <CheckCircle2 className="w-4 h-4" />}
            {feedback.text}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ---- USERS & ADMINS SECTION ---- */}
      {section === 'users' && (
        <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                إدارة المشاركين وحسابات الأدمن
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {isActorPrimaryAdmin
                  ? 'بصفتك الأدمن الرئيسي يمكنك إضافة أو حذف حسابات الأدمن الأخرى والمشاركين وترقية أي مشارك.'
                  : 'يمكنك إضافة أو حذف المشاركين فقط؛ حذف أو تعديل حساب الأدمن الرئيسي أو أي أدمن آخر متاح لـ (جرجس سمير) فقط.'}
                {' '}كلمات المرور محفوظة بتشفير أحادي الاتجاه لحماية الحسابات فلا يمكن عرض كلمة المرور الحالية، ويمكنك تعيين ونسخ كلمة مرور جديدة من زر «كلمة مرور».
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isActorPrimaryAdmin && (
                <button
                  type="button"
                  data-testid="admin-add-admin-btn"
                  onClick={() => openCreateModal('admin')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-l from-[#C99B3B] to-[#D9AE4E] hover:brightness-105 text-[#0E2A47] text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>إضافة أدمن إضافي</span>
                </button>
              )}
              <button
                type="button"
                data-testid="admin-add-participant-btn"
                onClick={() => openCreateModal('participant')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0E2A47] hover:brightness-110 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                <span>إضافة مشارك</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `الكل (${users.length})` },
                  { id: 'admin', label: `الأدمن (${adminsCount})` },
                  { id: 'participant', label: `المشاركون (${participantsCount})` },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setRoleFilter(chip.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer border transition-colors ${
                    roleFilter === chip.id
                      ? 'bg-[#0E2A47] text-white border-[#0E2A47]'
                      : 'bg-[#FCF9F2] dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-amber-200/80 dark:border-slate-700'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="بحث بالاسم الثلاثي أو رقم التليفون..."
                className="w-full ps-9 pe-3 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[#FCF9F2] dark:bg-slate-950">
                <tr>
                  <th className="p-3 text-start font-bold whitespace-nowrap">الاسم الثلاثي</th>
                  <th className="p-3 text-start font-bold whitespace-nowrap">الصلاحية</th>
                  <th className="p-3 text-start font-bold whitespace-nowrap">رقم التليفون</th>
                  <th className="p-3 text-center font-bold whitespace-nowrap">التواصل</th>
                  <th className="p-3 text-center font-bold whitespace-nowrap">الحالة</th>
                  <th className="p-3 text-center font-bold whitespace-nowrap">المحاولات</th>
                  <th className="p-3 text-center font-bold whitespace-nowrap">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredUsers.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  const isPrimary = Boolean(u.isPrimaryAdmin);
                  const callUrl = buildCallUrl(u.rawPhone, u.phone);
                  const waUrl = buildWhatsAppUrl(
                    u.rawPhone,
                    u.phone,
                    `سلام ونعمة يا ${u.fullName}، بخصوص مسابقات أسرة القديس أغسطينوس`
                  );
                  return (
                    <tr key={u.id} className="align-middle">
                      <td className="p-3 font-bold whitespace-nowrap">
                        <span>{u.fullName}</span>
                        {isSelf && (
                          <span className="ms-1.5 px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-200 text-[10px]">
                            حسابك
                          </span>
                        )}
                        {u.isImportedPlaceholder && (
                          <span className="ms-2 px-1.5 py-0.5 rounded bg-amber-100 text-[#8B6514] text-[10px]">
                            مستورد (لم يسجل بعد)
                          </span>
                        )}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        {isPrimary ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0E2A47] text-[#F2D17B] text-[10px] font-bold whitespace-nowrap">
                            <ShieldCheck className="w-3 h-3" /> الأدمن الرئيسي
                          </span>
                        ) : u.role === 'admin' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-[#8B6514] dark:bg-amber-950/60 dark:text-[#F2D17B] text-[10px] font-bold whitespace-nowrap">
                            <Shield className="w-3 h-3" /> أدمن إضافي
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 text-[10px] font-bold">
                            مشارك
                          </span>
                        )}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        {!u.rawPhone && !callUrl ? (
                          <span className="font-mono text-slate-400">—</span>
                        ) : (
                          <span
                            className="inline-block font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap"
                            dir="ltr"
                          >
                            {u.rawPhone || u.phone}
                          </span>
                        )}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        {callUrl || waUrl ? (
                          <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
                            {callUrl ? (
                              <a
                                href={callUrl}
                                data-testid={`call-user-${u.id}`}
                                title={`اتصال بـ ${u.fullName}`}
                                aria-label={`اتصال بـ ${u.fullName}`}
                                className="inline-flex items-center justify-center gap-1 min-w-[68px] px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-800 text-[10px] font-bold whitespace-nowrap shrink-0"
                              >
                                <Phone className="w-3 h-3 shrink-0" />
                                <span>اتصال</span>
                              </a>
                            ) : (
                              <span className="inline-block min-w-[68px]" aria-hidden="true" />
                            )}
                            {waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid={`wa-user-${u.id}`}
                                title={`مراسلة ${u.fullName} على واتساب`}
                                aria-label={`مراسلة ${u.fullName} على واتساب`}
                                className="inline-flex items-center justify-center gap-1 min-w-[74px] px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800 text-[10px] font-bold whitespace-nowrap shrink-0"
                              >
                                <WhatsAppLogo className="w-3.5 h-3.5 shrink-0" />
                                <span>واتساب</span>
                              </a>
                            ) : (
                              <span className="inline-block min-w-[74px]" aria-hidden="true" />
                            )}
                          </div>
                        ) : (
                          <span className="block text-center font-mono text-slate-400">—</span>
                        )}
                      </td>
                      <td className="p-3 text-center whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            u.isActive
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300'
                          }`}
                        >
                          {u.isActive ? 'نشط' : 'موقوف'}
                        </span>
                      </td>
                      <td className="p-3 text-center font-mono whitespace-nowrap">{u.attemptCount ?? 0}</td>
                      <td className="p-3">
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          {canEditCompetitionUser(currentUser, u) && (
                            <button
                              type="button"
                              disabled={busyUserId === u.id}
                              data-testid={`edit-user-${u.id}`}
                              onClick={() => openEditModal(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[#0E2A47] dark:border-amber-700 dark:bg-amber-950/40 dark:text-[#F2D17B] text-[11px] font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                            >
                              <Pencil className="w-3 h-3" /> تعديل
                            </button>
                          )}

                          {canResetCompetitionUserPassword(currentUser, u) && (
                            <button
                              type="button"
                              data-testid={`reset-pw-${u.id}`}
                              onClick={() => {
                                setResetTarget(u);
                                setNewPassword('');
                                setCopiedResetPw(false);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E2A47] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                            >
                              <KeyRound className="w-3 h-3" /> كلمة مرور
                            </button>
                          )}

                          {isActorPrimaryAdmin && !isSelf && !isPrimary && !u.isImportedPlaceholder && (
                            <button
                              type="button"
                              disabled={busyUserId === u.id}
                              data-testid={`toggle-role-${u.id}`}
                              onClick={() => handleToggleRole(u)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-60 disabled:cursor-wait whitespace-nowrap border ${
                                u.role === 'admin'
                                  ? 'border-amber-300 bg-amber-50 text-[#8B6514] dark:bg-amber-950/40 dark:text-[#F2D17B] dark:border-amber-800'
                                  : 'border-indigo-300 bg-indigo-50 text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200 dark:border-indigo-800'
                              }`}
                            >
                              <ShieldCheck className="w-3 h-3" />
                              {busyUserId === u.id
                                ? 'جاري التحديث...'
                                : u.role === 'admin'
                                ? 'إرجاع لمشارك'
                                : 'ترقية لأدمن'}
                            </button>
                          )}

                          {canToggleCompetitionUserActive(currentUser, u) && (
                            <button
                              type="button"
                              disabled={busyUserId === u.id}
                              data-testid={`toggle-active-${u.id}`}
                              onClick={() => handleToggleActive(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                            >
                              {u.isActive ? <UserX className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                              {u.isActive ? 'إيقاف' : 'تفعيل'}
                            </button>
                          )}

                          {canDeleteCompetitionUser(currentUser, u) && (
                            <button
                              type="button"
                              disabled={busyUserId === u.id}
                              data-testid={`delete-user-${u.id}`}
                              onClick={() => setDeleteTarget(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70 text-[11px] font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                            >
                              <Trash2 className="w-3 h-3" /> حذف
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredUsers.length === 0 && (
              <p className="py-8 text-center text-xs text-slate-500">لا توجد حسابات مطابقة للبحث.</p>
            )}
          </div>
        </section>
      )}

      {/* ---- SUPPORT TICKETS SECTION ---- */}
      {section === 'support' && (
        <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
          <h2 className="flex items-center gap-2 text-base font-bold text-[#0E2A47] dark:text-slate-100">
            <MessageSquareHeart className="w-5 h-5 text-[#C99B3B]" />
            <span>رسائل الدعم الفني ({tickets.length})</span>
          </h2>

          {tickets.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">لا توجد رسائل دعم حالياً.</p>
          ) : (
            <div className="space-y-3">
              {tickets.map((t) => (
                <div
                  key={t.id}
                  data-testid={`support-ticket-${t.id}`}
                  className="p-4 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
                        {t.fullName}{' '}
                        <span className="font-mono text-xs text-slate-500" dir="ltr">
                          ({t.phone})
                        </span>
                      </div>
                      <div className="text-[11px] font-semibold text-[#8B6514] dark:text-[#F2D17B]">
                        {SUPPORT_TYPE_LABELS[t.type]} · {formatArabicDateTime(t.createdAt)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {(() => {
                        const callUrl = buildCallUrl(t.phone);
                        const waUrl = buildWhatsAppUrl(
                          t.phone,
                          null,
                          `سلام ونعمة يا ${t.fullName}، ردًا على رسالتك في دعم المسابقات`
                        );
                        return (
                          <>
                            {callUrl && (
                              <a
                                href={callUrl}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-800 text-[11px] font-bold"
                              >
                                <Phone className="w-3 h-3" /> اتصال
                              </a>
                            )}
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800 text-[11px] font-bold"
                              >
                                <WhatsAppLogo className="w-3.5 h-3.5" /> واتساب
                              </a>
                            )}
                          </>
                        );
                      })()}
                      {t.type === 'forgot_password' && (
                        <button
                          type="button"
                          onClick={() => onJumpToResetUser(t.phone)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E2A47] text-white text-[11px] font-bold cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3" /> إعادة تعيين كلمة المرور
                        </button>
                      )}
                      <select
                        value={t.status}
                        onChange={async (e) => {
                          const nextStatus = e.target.value as SupportTicketStatus;
                          try {
                            await competitionsApi.adminUpdateSupport(t.id, { status: nextStatus });
                            loadSupport();
                            onMetaChanged();
                          } catch {
                            // ignore
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold"
                      >
                        {(Object.keys(SUPPORT_STATUS_LABELS) as SupportTicketStatus[]).map((k) => (
                          <option key={k} value={k}>
                            {SUPPORT_STATUS_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {t.message}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ---- SETTINGS & AUDIT LOGS SECTION ---- */}
      {section === 'settings' && (
        <div className="space-y-6">
          <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-base font-bold text-[#0E2A47] dark:text-slate-100">
                <Settings className="w-5 h-5 text-[#C99B3B]" />
                <span>إعدادات الدعم الفني والنسخ الاحتياطي</span>
              </h2>
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-100 dark:bg-amber-950/50 text-[#0E2A47] dark:text-[#F2D17B] border border-amber-300 text-xs font-bold cursor-pointer"
              >
                <DatabaseBackup className="w-4 h-4" />
                <span>تحميل نسخة احتياطية (JSON)</span>
              </button>
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-3 max-w-xl">
              <div>
                <label className="block text-xs font-bold mb-1">
                  رقم واتساب الدعم (اختياري — إذا تُرك فارغاً يختفي زر واتساب)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={settings.supportWhatsAppNumber}
                  onChange={(e) =>
                    setSettings({ ...settings, supportWhatsAppNumber: e.target.value })
                  }
                  placeholder="2010XXXXXXXX"
                  className="w-full px-3 py-2 text-sm text-left font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">رسالة الترحيب في نافذة الدعم</label>
                <textarea
                  rows={2}
                  value={settings.supportWelcomeText}
                  onChange={(e) =>
                    setSettings({ ...settings, supportWelcomeText: e.target.value })
                  }
                  placeholder="أهلاً بك! اكتب مشكلتك وسيتابعها مسؤول المسابقات في أقرب وقت."
                  className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer"
              >
                حفظ الإعدادات
              </button>
            </form>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-sm">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#0E2A47] dark:text-slate-100">
              <Shield className="w-4 h-4 text-[#C99B3B]" />
              <span>سجل التغييرات الإدارية (Audit Log)</span>
            </h3>
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded-xl bg-[#FCF9F2]/60 dark:bg-slate-950 border border-amber-200/60 dark:border-slate-800 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                >
                  <div>
                    <span className="font-bold text-[#0E2A47] dark:text-amber-100">
                      {log.action}
                    </span>{' '}
                    — {log.entityTitle}
                    {log.details && <span className="text-slate-500"> ({log.details})</span>}
                  </div>
                  <div className="text-[11px] text-slate-500 whitespace-nowrap">
                    {log.actorName} · {formatArabicDateTime(log.createdAt)}
                  </div>
                </div>
              ))}
              {auditLogs.length === 0 && (
                <p className="text-xs text-slate-500">لا توجد سجلات بعد.</p>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65" role="dialog" aria-modal="true">
          <form
            onSubmit={handleResetPw}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
              إعادة تعيين كلمة المرور
            </h3>
            <p className="text-xs text-slate-500">
              الحساب: <strong>{resetTarget.fullName}</strong>
              {resetTarget.rawPhone ? ` (${resetTarget.rawPhone})` : ''}
            </p>
            <div>
              <label className="block text-xs font-bold mb-1">
                كلمة المرور الجديدة ({resetTarget.role === 'admin' ? '8 أحرف' : '6 أحرف'} على الأقل)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  required
                  minLength={resetTarget.role === 'admin' ? 8 : 6}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setCopiedResetPw(false);
                  }}
                  placeholder="أدخل كلمة مرور جديدة"
                  className="flex-1 px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
                <button
                  type="button"
                  data-testid="copy-reset-password-btn"
                  disabled={!newPassword}
                  onClick={async () => {
                    const ok = await copyTextToClipboard(newPassword);
                    if (ok) setCopiedResetPw(true);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold rounded-xl border border-amber-300 bg-amber-50 text-[#0E2A47] hover:bg-amber-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {copiedResetPw ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedResetPw ? 'تم النسخ' : 'نسخ'}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5">
                انسخ كلمة المرور الجديدة قبل الحفظ لإرسالها للمستخدم؛ بعد الحفظ تُشفَّر ولا يمكن عرضها مرة أخرى.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setCopiedResetPw(false);
                }}
                className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-300 cursor-pointer"
              >
                إلغاء
              </button>
              <button type="submit" className="px-5 py-2 text-xs font-bold rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white cursor-pointer">
                حفظ كلمة المرور
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete User Modal */}
      {deleteTarget && (
        <div
          data-testid="confirm-delete-user-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                  تأكيد حذف الحساب
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  هل أنت متأكد من حذف حساب{' '}
                  <strong>{deleteTarget.fullName}</strong>{' '}
                  ({deleteTarget.role === 'admin' ? 'أدمن إضافي' : 'مشارك'})؟
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  سيتم إيقاف جلسات هذا الحساب وحذفه نهائياً من النظام ومزامنة الحذف مع Google Sheets.
                  تبقى سجلات المحاولات السابقة محفوظة في الأرشيف.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingUser}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={deletingUser}
                data-testid="confirm-delete-user-btn"
                onClick={handleConfirmDeleteUser}
                className="px-5 py-2 text-xs font-bold rounded-xl bg-red-600 hover:bg-red-700 text-white cursor-pointer disabled:opacity-60"
              >
                {deletingUser ? 'جاري الحذف...' : 'نعم، احذف الحساب'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Additional Admin / Participant Modal */}
      {createOpen && (
        <div
          data-testid="admin-create-user-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateUser}
            noValidate
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl my-auto"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                  {createRole === 'admin' ? 'إضافة حساب أدمن إضافي' : 'إضافة حساب مشارك جديد'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {createRole === 'admin'
                    ? 'حساب الأدمن يُعفى من شرط الاسم الثلاثي ويُسجّل الدخول بالاسم وكلمة المرور فقط.'
                    : 'يُسجّل الدخول لاحقاً بالاسم الثلاثي وكلمة المرور فقط.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="إغلاق"
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isActorPrimaryAdmin && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCreateRole('admin')}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                    createRole === 'admin'
                      ? 'bg-[#C99B3B] text-[#0E2A47] border-[#C99B3B]'
                      : 'bg-[#FCF9F2] dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  أدمن إضافي
                </button>
                <button
                  type="button"
                  onClick={() => setCreateRole('participant')}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                    createRole === 'participant'
                      ? 'bg-[#0E2A47] text-white border-[#0E2A47]'
                      : 'bg-[#FCF9F2] dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  مشارك
                </button>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold mb-1">
                {createRole === 'admin' ? (
                  <>
                    اسم الأدمن <span className="font-normal text-slate-400">(يُعفى من شرط الاسم الثلاثي)</span>
                  </>
                ) : (
                  'الاسم الثلاثي'
                )}
              </label>
              <input
                type="text"
                data-testid="create-user-name-input"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder={createRole === 'admin' ? 'مثال: بيشوي مينا' : 'مثال: بيشوي مينا جرجس'}
                required
                className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">
                رقم التليفون <span className="font-normal text-slate-400">(اختياري)</span>
              </label>
              <input
                type="tel"
                dir="ltr"
                data-testid="create-user-phone-input"
                value={createPhone}
                onChange={(e) => setCreatePhone(e.target.value)}
                placeholder="01XXXXXXXXX / +2499XXXXXXXX"
                className="w-full px-3 py-2 text-sm text-left font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">
                كلمة المرور ({createRole === 'admin' ? '8 أحرف على الأقل' : '6 أحرف على الأقل'})
              </label>
              <input
                type="password"
                data-testid="create-user-password-input"
                value={createPassword}
                onChange={(e) => setCreatePassword(e.target.value)}
                placeholder="أدخل كلمة مرور قوية"
                required
                className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">تأكيد كلمة المرور</label>
              <input
                type="password"
                data-testid="create-user-confirm-input"
                value={createConfirm}
                onChange={(e) => setCreateConfirm(e.target.value)}
                placeholder="أعد كتابة كلمة المرور"
                required
                className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
              />
            </div>

            {createError && (
              <p role="alert" className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300">
                {createError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={createSubmitting}
                data-testid="create-user-submit-btn"
                className={`px-5 py-2 text-xs font-bold rounded-xl cursor-pointer disabled:opacity-60 ${
                  createRole === 'admin'
                    ? 'bg-gradient-to-l from-[#C99B3B] to-[#B68627] text-[#0E2A47]'
                    : 'bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white'
                }`}
              >
                {createSubmitting
                  ? 'جاري الإنشاء...'
                  : createRole === 'admin'
                  ? 'إنشاء حساب الأدمن'
                  : 'إنشاء حساب المشارك'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit User Modal (Primary Admin Only) */}
      {editTarget && (
        <div
          data-testid="admin-edit-user-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEditUser}
            noValidate
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl my-auto"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                  تعديل بيانات الحساب
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  تُطبّق التعديلات فوراً على الحساب والمحاولات وقاعدة البيانات ورابط GitHub.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                aria-label="إغلاق"
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">
                {editRole === 'admin' ? 'اسم الأدمن' : 'الاسم الكامل / الثلاثي'}
              </label>
              <input
                type="text"
                required
                data-testid="edit-user-name-input"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">
                رقم التليفون{' '}
                {editTarget.isPrimaryAdmin && (
                  <span className="font-normal text-amber-700 dark:text-amber-300">
                    (الحساب الرئيسي يبقى بدون رقم تليفون)
                  </span>
                )}
              </label>
              <input
                type="tel"
                dir="ltr"
                disabled={Boolean(editTarget.isPrimaryAdmin)}
                data-testid="edit-user-phone-input"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder={editTarget.isPrimaryAdmin ? 'بدون رقم تليفون' : '01XXXXXXXXX / +2499XXXXXXXX'}
                className="w-full px-3 py-2 text-sm text-left font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl disabled:opacity-60"
              />
            </div>

            {!editTarget.isPrimaryAdmin && editTarget.id !== currentUser.id && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">الصلاحية</label>
                  <select
                    data-testid="edit-user-role-select"
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as 'admin' | 'participant')}
                    className="w-full px-3 py-2 text-xs font-bold bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  >
                    <option value="participant">مشارك</option>
                    <option value="admin">أدمن إضافي</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">حالة الحساب</label>
                  <select
                    data-testid="edit-user-active-select"
                    value={editActive ? 'active' : 'inactive'}
                    onChange={(e) => setEditActive(e.target.value === 'active')}
                    className="w-full px-3 py-2 text-xs font-bold bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  >
                    <option value="active">نشط</option>
                    <option value="inactive">موقوف</option>
                  </select>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold mb-1">
                كلمة مرور جديدة <span className="font-normal text-slate-400">(اختياري — اتركها فارغة لعدم التغيير)</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  data-testid="edit-user-password-input"
                  value={editPassword}
                  onChange={(e) => {
                    setEditPassword(e.target.value);
                    setCopiedEditPw(false);
                  }}
                  placeholder={editRole === 'admin' ? '8 أحرف على الأقل' : '6 أحرف على الأقل'}
                  className="flex-1 px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
                <button
                  type="button"
                  disabled={!editPassword}
                  onClick={async () => {
                    const ok = await copyTextToClipboard(editPassword);
                    if (ok) setCopiedEditPw(true);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold rounded-xl border border-amber-300 bg-amber-50 text-[#0E2A47] hover:bg-amber-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {copiedEditPw ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedEditPw ? 'تم' : 'نسخ'}
                </button>
              </div>
            </div>

            {editError && (
              <p role="alert" className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300">
                {editError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={editSubmitting}
                onClick={() => setEditTarget(null)}
                className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={editSubmitting}
                data-testid="edit-user-submit-btn"
                className="px-5 py-2 text-xs font-bold rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white cursor-pointer disabled:opacity-60"
              >
                {editSubmitting ? 'جاري الحفظ...' : 'حفظ التعديلات'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
