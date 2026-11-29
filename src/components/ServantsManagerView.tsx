import React, { useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Cloud,
  CloudDownload,
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Gender, Role, UserAccount } from '../types/app';
import { getApprovedUsers, getPendingServantRegistrations } from '../utils/augustineLogic';

export const APPS_SCRIPT_SNIPPET = `/**
 * قاعدة بيانات أسرة القديس أغسطينوس للشباب الجامعي والخريجين
 * Google Sheets + Apps Script (مزامنة لحظية فائقة السرعة أقل من ثانية عبر CacheService + _AppStateJSON)
 */
var STATE_SHEET = '_AppStateJSON';
var CHUNK_SIZE = 40000;
var CACHE_CHUNK_SIZE = 85000;
var CACHE_TTL_SEC = 21600; // 6 ساعات
var CACHE_PREFIX = 'st_aug_rt_v2_';

function getOrCreateSheet_(ss, name) {
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function saveFastCache_(rawJson) {
  try {
    var cache = CacheService.getScriptCache();
    var count = Math.ceil(rawJson.length / CACHE_CHUNK_SIZE);
    var map = {};
    map[CACHE_PREFIX + 'count'] = String(count);
    for (var i = 0; i < count; i++) {
      map[CACHE_PREFIX + 'c_' + i] = rawJson.substring(
        i * CACHE_CHUNK_SIZE,
        (i + 1) * CACHE_CHUNK_SIZE
      );
    }
    cache.putAll(map, CACHE_TTL_SEC);
  } catch (e) {
    // في حال تجاوز حجم الكاش نستمر بالحفظ المباشر في الشيت
  }
}

function readFastCache_() {
  try {
    var cache = CacheService.getScriptCache();
    var countStr = cache.get(CACHE_PREFIX + 'count');
    if (!countStr) return null;
    var count = Number(countStr);
    if (!count || count < 1) return null;
    var keys = [];
    for (var i = 0; i < count; i++) {
      keys.push(CACHE_PREFIX + 'c_' + i);
    }
    var map = cache.getAll(keys);
    var out = '';
    for (var j = 0; j < count; j++) {
      var part = map[CACHE_PREFIX + 'c_' + j];
      if (part === undefined || part === null) return null;
      out += part;
    }
    return out || null;
  } catch (e) {
    return null;
  }
}

function writeTable_(ss, sheetName, headers, rows) {
  var sheet = getOrCreateSheet_(ss, sheetName);
  sheet.clearContents();
  sheet.setRightToLeft(true);
  var allRows = [headers].concat(rows);
  sheet.getRange(1, 1, allRows.length, headers.length).setValues(allRows);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#0E2A47').setFontColor('#FFFFFF');
  sheet.setFrozenRows(1);
}

function saveChunkedState_(ss, data, rawJson) {
  var sheet = getOrCreateSheet_(ss, STATE_SHEET);
  sheet.clearContents();
  var raw = rawJson || JSON.stringify(data);
  var rows = [['ChunkIndex', 'SyncedAtEgypt', 'PayloadChunk']];
  for (var i = 0; i < raw.length; i += CHUNK_SIZE) {
    rows.push([
      Math.floor(i / CHUNK_SIZE),
      data.syncedAtEgypt || data.syncedAtUTC || '',
      raw.substring(i, i + CHUNK_SIZE)
    ]);
  }
  sheet.getRange(1, 1, rows.length, 3).setValues(rows);
}

function readChunkedState_(ss) {
  var sheet = ss.getSheetByName(STATE_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return null;
  var values = sheet.getRange(2, 3, sheet.getLastRow() - 1, 1).getValues();
  var raw = values.map(function (r) { return r[0] || ''; }).join('');
  return raw ? raw : null;
}

function doPost(e) {
  var rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '';
  if (!rawBody) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: 'Empty payload' })
    ).setMimeType(ContentService.MimeType.JSON);
  }

  // 1. تحديث الكاش اللحظي فوراً (<30ms) قبل أي انتظار لقفل الشيت حتى ترى الأجهزة الأخرى التعديل في نفس الثانية
  saveFastCache_(rawBody);

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var data = JSON.parse(rawBody);
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    // 2. حفظ النسخة الكاملة المقسّمة في _AppStateJSON أولاً قبل تنسيق الجداول المرئية
    saveChunkedState_(ss, data, rawBody);

    var members = data.members || [];
    var attendance = data.attendanceRecords || [];
    var users = data.users || [];
    var notes = data.confidentialNotes || [];
    var visitHistory = data.visitHistory || [];
    var specialAssignments = data.specialAssignments || [];

    var memberNameById = {};
    members.forEach(function (m) { memberNameById[m.id] = m.fullName; });

    // 3. جدول قاعدة البيانات (المخدومين)
    writeTable_(
      ss,
      'قاعدة البيانات',
      ['المعرف', 'الاسم الكامل', 'رقم التليفون', 'تاريخ الميلاد', 'القطاع', 'المرحلة', 'تم الافتقاد', 'تاريخ الافتقاد', 'بواسطة'],
      members.map(function (m) {
        return [
          m.id || '',
          m.fullName || '',
          m.phone || '',
          m.birthDate || '',
          m.gender === 'female' ? 'شابات' : 'شباب',
          m.stage || '',
          m.isVisited ? 'نعم' : 'لا',
          m.visitedAtUTC || '',
          m.visitedByServantName || ''
        ];
      })
    );

    // 4. جدول سجل الحضور (مرتب زمنياً بالثانية حسب أسبقية الحضور مع رقم الترتيب اليومي)
    var sortedAttendance = attendance.slice().sort(function (a, b) {
      var dCmp = String(a.dateUTC || '').localeCompare(String(b.dateUTC || ''));
      if (dCmp !== 0) return dCmp;
      var tA = Date.parse(a.timestampUTC || '');
      var tB = Date.parse(b.timestampUTC || '');
      if (!isNaN(tA) && !isNaN(tB) && tA !== tB) return tA - tB;
      return String(a.timestampUTC || '').localeCompare(String(b.timestampUTC || ''));
    });
    var dailyRankCounter = {};
    writeTable_(
      ss,
      'سجل الحضور',
      ['الترتيب اليومي', 'المعرف', 'التاريخ', 'الوقت', 'اسم المخدوم', 'مسجل الحضور'],
      sortedAttendance.map(function (r) {
        var dKey = r.dateUTC || '';
        dailyRankCounter[dKey] = (dailyRankCounter[dKey] || 0) + 1;
        return [
          dailyRankCounter[dKey],
          r.id || '',
          dKey,
          r.timestampUTC || '',
          memberNameById[r.memberId] || r.memberId || '',
          r.recordedByName || ''
        ];
      })
    );

    // 5. جدول الخدام والصلاحيات
    writeTable_(
      ss,
      'الخدام والصلاحيات',
      ['المعرف', 'الاسم', 'رقم التليفون', 'الدور', 'القطاع', 'صلاحية الحضور', 'صلاحية الافتقاد', 'حالة الموافقة'],
      users.map(function (u) {
        return [
          u.id || '',
          u.fullName || '',
          u.phone || '',
          u.role === 'admin' ? 'مسؤول' : 'خادم',
          u.gender === 'female' ? 'شابات' : 'شباب',
          u.canTakeAttendance ? 'مفعّلة' : 'ملغاة',
          u.canDoVisitation ? 'مفعّلة' : 'ملغاة',
          u.approvalStatus === 'pending' ? 'بانتظار الموافقة' : 'معتمد'
        ];
      })
    );

    // 6. جدول التكليفات الخاصة
    var specialRows = [];
    specialAssignments.forEach(function (a) {
      (a.members || []).forEach(function (item) {
        specialRows.push([
          a.servantName || '',
          a.gender === 'female' ? 'شابات' : 'شباب',
          a.startDate || '',
          a.durationDays || '',
          item.memberName || '',
          item.phone || '',
          item.isVisited ? 'تم الافتقاد' : 'لم يتم بعد',
          item.visitTimestampUTC || ''
        ]);
      });
    });
    writeTable_(
      ss,
      'التكليفات الخاصة',
      ['الخادم المكلف', 'القطاع', 'تاريخ البدء', 'المدة (أيام)', 'المخدوم', 'التليفون', 'الحالة', 'وقت التنفيذ'],
      specialRows
    );

    // 7. جدول سجل حركة الافتقاد
    writeTable_(
      ss,
      'سجل حركة الافتقاد',
      ['التاريخ', 'النظام', 'الخادم', 'المخدوم', 'الوقت'],
      visitHistory.map(function (v) {
        return [
          v.visitDate || '',
          v.mode === 'special' ? 'خاص' : 'عام',
          v.servantName || '',
          v.memberName || '',
          v.timestampUTC || ''
        ];
      })
    );

    // 8. جدول الملاحظات
    writeTable_(
      ss,
      'الملاحظات',
      ['المخدوم', 'الخادم', 'القسم', 'نص الملاحظة', 'التاريخ والوقت', 'تمت المراجعة'],
      notes.map(function (n) {
        return [
          memberNameById[n.memberId] || n.memberId || '',
          n.servantName || '',
          n.category === 'visitation' ? 'افتقاد' : 'حضور',
          n.text || '',
          n.timestampUTC || '',
          n.reviewedByAdmin ? 'نعم' : 'لا'
        ];
      })
    );

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, syncedAt: data.syncedAtEgypt || data.syncedAtUTC || '' })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  try {
    // قراءة فورية من الكاش السريع (أقل من 300ms بدون فتح الشيت)
    var cachedRaw = readFastCache_();
    if (cachedRaw) {
      return ContentService.createTextOutput(
        '{"ok":true,"data":' + cachedRaw + '}'
      ).setMimeType(ContentService.MimeType.JSON);
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetRaw = readChunkedState_(ss);
    if (sheetRaw) {
      saveFastCache_(sheetRaw);
      return ContentService.createTextOutput(
        '{"ok":true,"data":' + sheetRaw + '}'
      ).setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, data: null })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}`;

export const ServantsManagerView: React.FC = () => {
  const {
    users,
    currentUser,
    addUser,
    updateUser,
    deleteUser,
    approveServantRegistration,
    rejectServantRegistration,
    cloudSync,
    updateCloudSync,
    syncNowToCloud,
    loadFromCloud,
    pushToast,
  } = useApp();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('servant');
  const [gender, setGender] = useState<Gender>('male');
  const [canTakeAttendance, setCanTakeAttendance] = useState(true);
  const [canDoVisitation, setCanDoVisitation] = useState(true);
  const [formError, setFormError] = useState('');

  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const pendingRegistrations = useMemo(
    () => getPendingServantRegistrations(users),
    [users]
  );

  const approvedUsers = useMemo(() => getApprovedUsers(users), [users]);

  const openAddModal = () => {
    setEditingUser(null);
    setFullName('');
    setPhone('');
    setBirthDate('');
    setPassword('');
    setRole('servant');
    setGender('male');
    setCanTakeAttendance(true);
    setCanDoVisitation(true);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (u: UserAccount) => {
    setEditingUser(u);
    setFullName(u.fullName);
    setPhone(u.phone || '');
    setBirthDate(u.birthDate || '');
    setPassword(u.password);
    setRole(u.role);
    setGender(u.gender);
    setCanTakeAttendance(u.canTakeAttendance);
    setCanDoVisitation(u.canDoVisitation);
    setFormError('');
    setModalOpen(true);
  };

  const handleSaveUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 3 || password.trim().length < 3) {
      setFormError('يرجى إدخال الاسم الثلاثي وكلمة مرور (3 أحرف على الأقل)');
      return;
    }

    if (editingUser) {
      updateUser({
        ...editingUser,
        fullName: fullName.trim(),
        phone: phone.trim(),
        birthDate: birthDate.trim() || undefined,
        password: password.trim(),
        role,
        gender,
        approvalStatus: 'approved',
        canTakeAttendance: role === 'admin' ? true : canTakeAttendance,
        canDoVisitation: role === 'admin' ? true : canDoVisitation,
      });
      setModalOpen(false);
    } else {
      const res = addUser({
        fullName: fullName.trim(),
        phone: phone.trim(),
        birthDate: birthDate.trim() || undefined,
        password: password.trim(),
        role,
        gender,
        approvalStatus: 'approved',
        canTakeAttendance: role === 'admin' ? true : canTakeAttendance,
        canDoVisitation: role === 'admin' ? true : canDoVisitation,
      });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setModalOpen(false);
    }
  };

  const handleToggleAdminRole = (u: UserAccount) => {
    if (u.id === currentUser?.id) return;
    const promoting = u.role !== 'admin';
    updateUser({
      ...u,
      role: promoting ? 'admin' : 'servant',
      canTakeAttendance: promoting ? true : u.canTakeAttendance,
      canDoVisitation: promoting ? true : u.canDoVisitation,
    });
  };

  const handleCloudSync = async () => {
    setSyncing(true);
    await syncNowToCloud(false);
    setSyncing(false);
  };

  const handleLoadFromCloud = async () => {
    setLoadingCloud(true);
    await loadFromCloud();
    setLoadingCloud(false);
  };

  const handleCopySnippet = () => {
    navigator.clipboard?.writeText(APPS_SCRIPT_SNIPPET);
    pushToast('تم نسخ كود Google Apps Script بالكامل بنجاح', 'info');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-gradient-to-l from-[#0E2A47] via-[#163B6B] to-[#1E3A8A] text-white rounded-2xl p-5 sm:p-6 shadow-md flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold">الخدام المسجلين وإدارة الصلاحيات</h2>
          <p className="text-xs sm:text-sm text-blue-100/90 mt-1">
            عرض جميع الخدام المسجلين عبر «تسجيل عضوية» مع التحكم الفوري بصلاحيات الحضور والافتقاد
            وترقية المسؤولين
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCloudModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-white/15 hover:bg-white/25 text-white border border-white/20 rounded-xl cursor-pointer whitespace-nowrap"
          >
            <Cloud className="w-4 h-4 text-[#F2D17B]" aria-hidden="true" />
            <span>إعدادات الربط السحابي (Google Sheets)</span>
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#C99B3B] hover:bg-[#D9AE4E] text-[#0E2A47] rounded-xl shadow-xs cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>إضافة مسؤول / خادم</span>
          </button>
        </div>
      </div>

      {/* Pending Self-Registrations Notification Panel */}
      {pendingRegistrations.length > 0 && (
        <section
          aria-label="طلبات تسجيل خدام جدد بانتظار المراجعة"
          data-testid="servants-pending-panel"
          className="bg-amber-50/90 dark:bg-amber-950/30 border-2 border-amber-400/90 dark:border-amber-700 rounded-2xl p-5 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-amber-500 text-white shadow-xs">
                <BellRing className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#0E2A47] dark:text-amber-200">
                  إشعار تسجيل خادم جديد ({pendingRegistrations.length})
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  قام خادم جديد بالتسجيل عبر صفحة «تسجيل عضوية» — اختر قبول التسجيل ليظهر في قائمة
                  الخدام (بدون صلاحيات حتى تقوم بتفعيلها) أو رفض التسجيل.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {pendingRegistrations.map((req) => (
              <div
                key={req.id}
                className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-2xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
                    {req.fullName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    هاتف: <span className="font-mono tabular-nums">{req.phone || '—'}</span> · النوع:{' '}
                    <span className="font-semibold">
                      {req.gender === 'male' ? 'ذكر (شباب)' : 'أنثى (شابات)'}
                    </span>
                    {req.registeredAtUTC && (
                      <>
                        {' · '}تاريخ الطلب:{' '}
                        <span className="font-mono">{req.registeredAtUTC.split('T')[0]}</span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => approveServantRegistration(req.id)}
                    aria-label={`قبول تسجيل ${req.fullName}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>قبول التسجيل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => rejectServantRegistration(req.id)}
                    aria-label={`رفض تسجيل ${req.fullName}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-xl shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <UserX className="w-4 h-4" aria-hidden="true" />
                    <span>رفض التسجيل</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Users & Permissions Table */}
      <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        {approvedUsers.filter((u) => u.role === 'servant').length === 0 && (
          <div className="px-4 py-3 bg-amber-50/70 dark:bg-slate-950/70 border-b border-amber-200/60 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
            لا يوجد خدام مقبولون حالياً. يمكنك إضافة خادم أو مسؤول فوراً من زر «إضافة مسؤول / خادم»،
            أو قبول طلبات التسجيل الواردة من صفحة «تسجيل عضوية».
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-amber-50/70 dark:bg-slate-950/70 border-b border-amber-200/60 dark:border-slate-800 text-xs font-bold text-[#0E2A47] dark:text-amber-200">
                <th className="py-3.5 px-4 text-start">الاسم الثلاثي</th>
                <th className="py-3.5 px-4 text-start">رقم التليفون</th>
                <th className="py-3.5 px-4 text-start">النوع والدور</th>
                <th className="py-3.5 px-4 text-center">
                  <span>صلاحية الحضور</span>
                  <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    (تسجيل الحضور + حضور اليوم)
                  </span>
                </th>
                <th className="py-3.5 px-4 text-center">
                  <span>صلاحية الافتقاد</span>
                  <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    (الافتقاد + متابعة الغياب)
                  </span>
                </th>
                <th className="py-3.5 px-4 text-center">صلاحية مسؤول</th>
                <th className="py-3.5 px-4 text-end">إدارة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {approvedUsers.map((u) => {
                const isAdminAccount = u.role === 'admin';
                const isSelf = u.id === currentUser?.id;
                const isConfirming = confirmDeleteId === u.id;

                return (
                  <tr
                    key={u.id}
                    className="hover:bg-amber-50/30 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <p className="font-bold text-[#0E2A47] dark:text-slate-100 flex items-center gap-1.5">
                        {isAdminAccount ? (
                          <ShieldCheck className="w-4 h-4 text-[#C99B3B] shrink-0" aria-hidden="true" />
                        ) : (
                          <UserCheck className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
                        )}
                        <span>{u.fullName}</span>
                      </p>
                      {u.birthDate && (
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                          تاريخ الميلاد: {u.birthDate}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                      {u.phone || '—'}
                    </td>

                    <td className="py-3.5 px-4 text-xs">
                      <span className="font-bold text-slate-700 dark:text-slate-200">
                        {isAdminAccount ? 'مسؤول' : u.gender === 'male' ? 'خادم' : 'خادمة'}
                      </span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {u.gender === 'male' ? 'ذكر' : 'أنثى'}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-center">
                      {isAdminAccount ? (
                        <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          مفعّلة
                        </span>
                      ) : (
                        <div className="inline-flex flex-col items-center gap-1">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={u.canTakeAttendance}
                            aria-label={`صلاحية الحضور (تسجيل الحضور وحضور اليوم) لـ ${u.fullName}`}
                            onClick={() =>
                              updateUser({ ...u, canTakeAttendance: !u.canTakeAttendance })
                            }
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                              u.canTakeAttendance
                                ? 'bg-emerald-600'
                                : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                u.canTakeAttendance ? '-translate-x-6' : '-translate-x-1'
                              }`}
                            />
                          </button>
                          <span
                            className={`text-[10px] font-bold ${
                              u.canTakeAttendance
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {u.canTakeAttendance ? 'مفعّلة' : 'ملغاة'}
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-center">
                      {isAdminAccount ? (
                        <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          مفعّلة
                        </span>
                      ) : (
                        <div className="inline-flex flex-col items-center gap-1">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={u.canDoVisitation}
                            aria-label={`صلاحية الافتقاد لـ ${u.fullName}`}
                            onClick={() =>
                              updateUser({ ...u, canDoVisitation: !u.canDoVisitation })
                            }
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                              u.canDoVisitation ? 'bg-[#C99B3B]' : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                u.canDoVisitation ? '-translate-x-6' : '-translate-x-1'
                              }`}
                            />
                          </button>
                          <span
                            className={`text-[10px] font-bold ${
                              u.canDoVisitation
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {u.canDoVisitation ? 'مفعّلة' : 'ملغاة'}
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-center">
                      {isSelf ? (
                        <span className="text-xs font-bold text-[#0E2A47] dark:text-amber-300">
                          مسؤول حالي
                        </span>
                      ) : (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isAdminAccount}
                          aria-label={`صلاحية مسؤول لـ ${u.fullName}`}
                          onClick={() => handleToggleAdminRole(u)}
                          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                            isAdminAccount ? 'bg-[#0E2A47]' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                              isAdminAccount ? '-translate-x-6' : '-translate-x-1'
                            }`}
                          />
                        </button>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          aria-label={`تعديل ${u.fullName}`}
                          className="p-1.5 text-slate-500 hover:text-[#0E2A47] dark:hover:text-white rounded-lg hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" aria-hidden="true" />
                        </button>

                        {!isSelf &&
                          (isConfirming ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  deleteUser(u.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2 py-1 text-xs font-bold bg-red-600 text-white rounded-lg cursor-pointer"
                              >
                                حذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                aria-label="إلغاء"
                                className="p-1 text-slate-500"
                              >
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(u.id)}
                              aria-label={`حذف ${u.fullName}`}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Servant/Admin Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-modal-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl shadow-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3
                id="user-modal-title"
                className="text-base font-bold text-[#0E2A47] dark:text-slate-100"
              >
                {editingUser ? 'تعديل حساب وصلاحيات' : 'إضافة خادم أو مسؤول جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="إغلاق"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="space-y-4">
              <div>
                <label
                  htmlFor="srv-fullname"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  الاسم الثلاثي
                </label>
                <input
                  id="srv-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="srv-phone"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    رقم التليفون
                  </label>
                  <input
                    id="srv-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full px-3.5 py-2 text-sm font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>
                <div>
                  <label
                    htmlFor="srv-password"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    كلمة المرور
                  </label>
                  <input
                    id="srv-password"
                    type="text"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="أدخل كلمة المرور"
                    className="w-full px-3.5 py-2 text-sm font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="srv-birthdate"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  تاريخ الميلاد
                </label>
                <input
                  id="srv-birthdate"
                  type="date"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="srv-role"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    الدور
                  </label>
                  <select
                    id="srv-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as Role)}
                    className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  >
                    <option value="servant">خادم / خادمة</option>
                    <option value="admin">مسؤول (Admin)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="srv-gender"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    النوع / القطاع
                  </label>
                  <select
                    id="srv-gender"
                    value={gender}
                    onChange={(e) => setGender(e.target.value as Gender)}
                    className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  >
                    <option value="male">ذكر (شباب)</option>
                    <option value="female">أنثى (شابات)</option>
                  </select>
                </div>
              </div>

              {role === 'servant' && (
                <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 space-y-2.5">
                  <p className="text-xs font-bold text-[#0E2A47] dark:text-amber-200">
                    صلاحيات التبويبات المخصصة للخادم:
                  </p>
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={canTakeAttendance}
                      onChange={(e) => setCanTakeAttendance(e.target.checked)}
                    />
                    <span>صلاحية الحضور (يظهر له تسجيل الحضور + حضور اليوم فقط)</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={canDoVisitation}
                      onChange={(e) => setCanDoVisitation(e.target.checked)}
                    />
                    <span>صلاحية الافتقاد (الافتقاد والمتابعة + متابعة الغياب)</span>
                  </label>
                </div>
              )}

              {formError && (
                <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-400">
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-xl cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-bold bg-[#0E2A47] hover:bg-[#1E3A8A] text-white rounded-xl cursor-pointer"
                >
                  حفظ الحساب
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Google Sheets Cloud Sync Modal */}
      {cloudModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cloud-sync-title"
        >
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cloud className="w-5 h-5 text-[#C99B3B]" aria-hidden="true" />
                <h3
                  id="cloud-sync-title"
                  className="text-base font-bold text-[#0E2A47] dark:text-slate-100"
                >
                  إعدادات الربط السحابي (Google Sheets API)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCloudModalOpen(false)}
                aria-label="إغلاق"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              افتح Google Sheet جديد ثم من قائمة <strong>Extensions &gt; Apps Script</strong> الصق الكود أدناه واضغط{' '}
              <strong>Deploy &gt; New deployment &gt; Web app</strong> (اختر Execute as: <strong>Me</strong> و Who has access: <strong>Anyone</strong>)، ثم الصق الرابط هنا للمزامنة الكاملة (حفظ واسترجاع) لـ 6 جداول تلقائية.
            </p>

            <div>
              <label
                htmlFor="gsheets-url"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                رابط Google Apps Script Web App URL
              </label>
              <input
                id="gsheets-url"
                type="url"
                dir="ltr"
                value={cloudSync.webAppUrl}
                onChange={(e) => updateCloudSync({ webAppUrl: e.target.value })}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full px-3.5 py-2 text-xs font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
              />
              <label className="mt-2.5 inline-flex items-center gap-2 text-xs font-semibold text-[#0E2A47] dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cloudSync.autoSync}
                  onChange={(e) => updateCloudSync({ autoSync: e.target.checked })}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>تفعيل المزامنة التلقائية الفورية مع Google Sheets عند كل تعديل</span>
              </label>
              {cloudSync.lastSyncedAtUTC && (
                <p className="mt-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                  آخر مزامنة ناجحة (توقيت مصر):{' '}
                  <span className="font-mono">{cloudSync.lastSyncedAtUTC}</span>
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  كود Google Apps Script الكامل (حفظ + استرجاع):
                </span>
                <button
                  type="button"
                  onClick={handleCopySnippet}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:text-amber-300 hover:bg-indigo-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>نسخ الكود</span>
                </button>
              </div>
              <pre
                dir="ltr"
                className="p-3 rounded-xl bg-slate-950 text-emerald-300 text-[11px] font-mono overflow-x-auto max-h-60 overflow-y-auto leading-relaxed"
              >
                {APPS_SCRIPT_SNIPPET}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCloudModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-xl cursor-pointer"
              >
                إغلاق
              </button>
              <button
                type="button"
                disabled={loadingCloud || syncing}
                onClick={handleLoadFromCloud}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0E2A47] hover:bg-[#1E3A8A] text-white rounded-xl disabled:opacity-50 cursor-pointer"
              >
                <CloudDownload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{loadingCloud ? 'جاري التحميل...' : 'سحب البيانات من Google Sheets'}</span>
              </button>
              <button
                type="button"
                disabled={syncing || loadingCloud}
                onClick={handleCloudSync}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{syncing ? 'جاري المزامنة...' : 'رفع ومزامنة الآن'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
