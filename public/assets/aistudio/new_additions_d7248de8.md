import React, { useState, useMemo } from 'react';
import { Calendar as CalendarIcon, Search, UserCheck, UserX, Clock, Filter, AlertTriangle, CheckCircle2 } from 'lucide-react';

// ==========================================
// Types & Interfaces
// ==========================================
interface Member {
  id: string;
  name: string;
  phone: string;
  gender: 'ذكر' | 'أنثى';
  lastAttendanceDate: string; // YYYY-MM-DD
}

interface AttendanceRecord {
  id: string;
  memberId: string;
  date: string; // YYYY-MM-DD
  timestamp: string;
  recordedBy: string;
}

// Mock Database Initial State
const INITIAL_MEMBERS: Member[] = [
  { id: '1', name: 'أبانوب جرجس يوسف', phone: '01223344556', gender: 'ذكر', lastAttendanceDate: '2026-11-20' },
  { id: '2', name: 'مريم هاني نصر', phone: '01009988776', gender: 'أنثى', lastAttendanceDate: '2026-11-13' },
  { id: '3', name: 'كيرلس مجدي عادل', phone: '01112233445', gender: 'ذكر', lastAttendanceDate: '2026-10-28' },
  { id: '4', name: 'سارة عماد نصيف', phone: '01288776655', gender: 'أنثى', lastAttendanceDate: '2026-11-25' },
];

export default function MinistryDashboard() {
  // Global State
  const [members] = useState<Member[]>(INITIAL_MEMBERS);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceRecord[]>([
    { id: 'log-1', memberId: '1', date: '2026-11-28', timestamp: '09:30 ص', recordedBy: 'خادم' }
  ]);

  // Active Tab State
  const [activeTab, setActiveTab] = useState<'today' | 'calendar' | 'visitation'>('today');

  // Feature 1: Today's Attendance State
  const [searchToday, setSearchToday] = useState('');
  const [manualMemberName, setManualMemberName] = useState('');

  // Feature 2: Interactive Calendar State
  const [selectedDate, setSelectedDate] = useState<string>('2026-11-28');

  // Feature 3: Visitation State
  const [selectedDurationPreset, setSelectedDurationPreset] = useState<string>('2w');
  const [customDays, setCustomDays] = useState<number>(14);
  const [selectedGenderFilter, setSelectedGenderFilter] = useState<'الكل' | 'ذكر' | 'أنثى'>('الكل');

  // ==========================================
  // Logic Helpers
  // ==========================================
  const todayDateStr = '2026-11-28'; // Fixed reference for today as per context

  const currentStats = useMemo(() => {
    const total = members.length;
    const todaySet = new Set(attendanceLogs.filter(logs => logs.date === todayDateStr).map(l => l.memberId));
    const males = members.filter(m => m.gender === 'ذكر');
    const females = members.filter(m => m.gender === 'أنثى');
    
    const presentMales = males.filter(m => todaySet.has(m.id)).length;
    const presentFemales = females.filter(m => todaySet.has(m.id)).length;
    const totalPresent = todaySet.size;

    return {
      total,
      totalPresent,
      maleCount: males.length,
      femaleCount: females.length,
      presentMaleCount: presentMales,
      presentFemaleCount: presentFemales,
      attendanceRate: total > 0 ? Math.round((totalPresent / total) * 100) : 0,
      maleRate: males.length > 0 ? Math.round((presentMales / males.length) * 100) : 0,
      femaleRate: females.length > 0 ? Math.round((presentFemales / females.length) * 100) : 0,
    };
  }, [members, attendanceLogs]);

  // Handle Manual Attendance Entry
  const handleManualCheckIn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualMemberName.trim()) return;
    
    const foundMember = members.find(m => m.name.toLowerCase() === manualMemberName.trim().toLowerCase());
    const memberId = foundMember ? foundMember.id : `guest_${Date.now()}`;

    const newLog: AttendanceRecord = {
      id: `log_${Date.now()}`,
      memberId: memberId,
      date: todayDateStr,
      timestamp: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }),
      recordedBy: 'تسجيل يدوي'
    };

    setAttendanceLogs(prev => [newLog, ...prev]);
    setManualMemberName('');
  };

  // Calculate Absence Duration in Days
  const getDaysAbsent = (lastDateStr: string) => {
    const lastDate = new Date(lastDateStr);
    const referenceDate = new Date(todayDateStr);
    const diffTime = Math.abs(referenceDate.getTime() - lastDate.getTime());
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  };

  // Filtered Lists
  const todayPresentList = useMemo(() => {
    const todayLogs = attendanceLogs.filter(l => l.date === todayDateStr);
    return todayLogs.map(log => {
      const member = members.find(m => m.id === log.memberId);
      return {
        ...log,
        memberName: member ? member.name : 'زائر / اسم خارجي',
        memberPhone: member ? member.phone : 'لا يوجد',
        memberGender: member ? member.gender : 'غير محدد'
      };
    }).filter(item => item.memberName.toLowerCase().includes(searchToday.toLowerCase()));
  }, [attendanceLogs, members, searchToday]);

  const calendarDayList = useMemo(() => {
    return attendanceLogs.filter(l => l.date === selectedDate).map(log => {
      const member = members.find(m => m.id === log.memberId);
      return {
        ...log,
        memberName: member ? member.name : 'زائر / اسم خارجي',
      };
    });
  }, [attendanceLogs, members, selectedDate]);

  const absenteeList = useMemo(() => {
    let thresholdDays = 14;
    if (selectedDurationPreset === '2w') thresholdDays = 14;
    else if (selectedDurationPreset === '3w') thresholdDays = 21;
    else if (selectedDurationPreset === '1m') thresholdDays = 30;
    else if (selectedDurationPreset === '2m') thresholdDays = 60;
    else if (selectedDurationPreset === 'custom') thresholdDays = customDays;

    return members.filter(member => {
      const days = getDaysAbsent(member.lastAttendanceDate);
      const matchesDuration = days >= thresholdDays;
      const matchesGender = selectedGenderFilter === 'الكل' || member.gender === selectedGenderFilter;
      return matchesDuration && matchesGender;
    });
  }, [members, selectedDurationPreset, customDays, selectedGenderFilter]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans pb-12" dir="rtl">
      
      {/* Top Navigation / Header */}
      <header className="bg-indigo-900 text-white p-4 shadow-md sticky top-0 z-50">
        <div className="max-w-4xl mx-auto flex justify-between items-center">
          <div>
            <h1 className="text-lg font-bold">أسرة القديس أغسطينوس</h1>
            <p className="text-xs text-indigo-200">للشباب الجامعي والخريجين</p>
          </div>
          <div className="flex bg-indigo-950 p-1 rounded-lg text-sm">
            <button 
              onClick={() => setActiveTab('today')}
              className={`px-3 py-1 rounded-md transition ${activeTab === 'today' ? 'bg-indigo-600 text-white font-bold' : 'text-indigo-300'}`}
            >
              حضور اليوم
            </button>
            <button 
              onClick={() => setActiveTab('calendar')}
              className={`px-3 py-1 rounded-md transition ${activeTab === 'calendar' ? 'bg-indigo-600 text-white font-bold' : 'text-indigo-300'}`}
            >
              التقويم التفاعلي
            </button>
            <button 
              onClick={() => setActiveTab('visitation')}
              className={`px-3 py-1 rounded-md transition ${activeTab === 'visitation' ? 'bg-indigo-600 text-white font-bold' : 'text-indigo-300'}`}
            >
              الافتقاد والغياب
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">

        {/* =========================================================================
            FEATURE 1: TODAY'S ATTENDANCE DASHBOARD
            ========================================================================= */}
        {activeTab === 'today' && (
          <div className="space-y-6 animate-fadeIn">
            {/* KPI Summary Cards */}
            <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
              <h2 className="text-base font-bold text-slate-700 mb-3 flex items-center gap-2">
                <Clock className="w-5 h-5 text-indigo-600" />
                ملخص حضور اليوم المباشر
              </h2>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                  <p className="text-xs text-slate-500 mb-1">إجمالي الحضور</p>
                  <p className="text-xl font-extrabold text-indigo-900">{currentStats.totalPresent} <span className="text-sm font-normal text-slate-400">/ {currentStats.total}</span></p>
                  <div className="w-full bg-slate-200 rounded-full h-1.5 mt-2 overflow-hidden">
                    <div className="bg-indigo-600 h-1.5 rounded-full" style={{ width: `${currentStats.attendanceRate}%` }}></div>
                  </div>
                </div>
                <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                  <p className="text-xs text-slate-500 mb-1">نسبة الحضور العامة</p>
                  <p className="text-xl font-extrabold text-emerald-600">{currentStats.attendanceRate}%</p>
                  <span className="text-[10px] text-emerald-700 font-medium">معدل ممتاز</span>
                </div>
                <div className="bg-blue-50 p-3 rounded-lg border border-blue-100">
                  <p className="text-xs text-blue-600 mb-1">حضور الشباب</p>
                  <p className="text-lg font-bold text-blue-900">{currentStats.presentMaleCount} <span className="text-xs font-normal text-blue-500">من {currentStats.maleCount}</span></p>
                  <p className="text-[10px] text-blue-600 mt-1 font-medium">{currentStats.maleRate}% نسبة الحضور</p>
                </div>
                <div className="bg-pink-50 p-3 rounded-lg border border-pink-100">
                  <p className="text-xs text-pink-600 mb-1">حضور الشابات</p>
                  <p className="text-lg font-bold text-pink-900">{currentStats.presentFemaleCount} <span className="text-xs font-normal text-pink-500">من {currentStats.femaleCount}</span></p>
                  <p className="text-[10px] text-pink-600 mt-1 font-medium">{currentStats.femaleRate}% نسبة الحضور</p>
                </div>
              </div>
            </div>

            {/* Manual Entry Form */}
            <div className="bg-indigo-50 p-4 rounded-xl border border-indigo-100">
              <h3 className="text-sm font-bold text-indigo-950 mb-2">تسجيل حضور كتابي / يدوي</h3>
              <form onSubmit={handleManualCheckIn} className="flex gap-2">
                <div className="relative flex-1">
                  <Input 
                    type="text"
                    placeholder="اكتب اسم المخدوم واضغط تسجيل..."
                    value={manualMemberName}
                    onChange={(e) => setManualMemberName(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 bg-white border border-indigo-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <UserCheck className="w-5 h-5 text-indigo-400 absolute left-3 top-2.5" />
                </div>
                <button 
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 text-white rounded-lg font-medium text-sm hover:bg-indigo-700 transition shadow-sm whitespace-nowrap"
                >
                  تأكيد الحضور
                </button>
              </form>
            </div>

            {/* Live Attendance Table */}
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <h3 className="font-bold text-slate-800 text-sm">كشف حضور اليوم المباشر ({todayPresentList.length} حاضر)</h3>
                <div className="relative w-48 sm:w-64">
                  <input 
                    type="text"
                    placeholder="بحث بالاسم في كشف اليوم..."
                    value={searchToday}
                    onChange={(e) => setSearchToday(e.target.value)}
                    className="w-full pr-8 pl-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                  <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-2" />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-100/80 text-slate-600 font-semibold border-b border-slate-200">
                    <tr>
                      <th className="p-3 w-12">#</th>
                      <th className="p-3">اسم المخدوم</th>
                      <th className="p-3">القطاع</th>
                      <th className="p-3">رقم الهاتف</th>
                      <th className="p-3 text-center">وقت التسجيل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {todayPresentList.length > 0 ? (
                      todayPresentList.map((item, index) => (
                        <tr key={item.id} className="hover:bg-slate-50 transition">
                          <td className="p-3 text-slate-400 font-mono">{index + 1}</td>
                          <td className="p-3 font-bold text-slate-900">{item.memberName}</td>
                          <td className="p-3">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${item.memberGender === 'ذكر' ? 'bg-blue-100 text-blue-800' : 'bg-pink-100 text-pink-800'}`}>
                              {item.memberGender}
                            </span>
                          </td>
                          <td className="p-3 font-mono text-slate-600">{item.memberPhone}</td>
                          <td className="p-3 text-center">
                            <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full text-[10px] font-medium border border-emerald-100">
                              <CheckCircle2 className="w-3 h-3" />
                              {item.timestamp}
                            </span>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-slate-400">
                          لا يوجد حضور مسجل اليوم حتى الآن. ابدأ بتسجيل الحضور بالأعلى.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}


        {/* =========================================================================
            FEATURE 2: INTERACTIVE CALENDAR ACROSS YEARS
            ========================================================================= */}
        {activeTab === 'calendar' && (
          <div className="space-y-6 animate-fadeIn">
            {/* Header Description */}
            <div className="bg-gradient-to-r from-teal-900 to-indigo-950 text-white p-5 rounded-xl shadow-md">
              <h2 className="text-lg font-bold mb-1 flex items-center gap-2">
                <CalendarIcon className="w-5 h-5 text-teal-400" />
                التقويم التفاعلي عبر السنين
              </h2>
              <p className="text-xs text-teal-100">اختر أي تاريخ من السجل لاستعراض كشف الحضور التفصيلي وتصديره.</p>
            </div>

            {/* Date Picker Input Card */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              <label className="block text-sm font-bold text-slate-700 mb-2">حدد تاريخ الاجتماع المطلوب:</label>
              <div className="flex flex-col sm:flex-row gap-4 items-center">
                <input 
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full sm:w-auto px-4 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm font-medium focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
                <div className="bg-teal-50 text-teal-800 px-4 py-2 rounded-lg text-xs font-medium w-full sm:w-auto text-center border border-teal-200">
                  التاريخ المختار: <span className="font-bold">{selectedDate}</span>
                </div>
              </div>
            </div>

            {/* Attendance List for Selected Date */}
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
                <h3 className="font-bold text-slate-800 text-sm">كشف الحضور ليوم ({selectedDate})</h3>
                <span className="bg-teal-100 text-teal-800 font-bold px-3 py-1 rounded-full text-xs">
                  {calendarDayList.length} مخدوم حاضر
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-100/50 text-slate-600 text-xs uppercase font-semibold">
                    <tr>
                      <th className="p-3 w-16">#</th>
                      <th className="p-3">اسم المخدوم</th>
                      <th className="p-3">حالة الحضور</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {calendarDayList.length > 0 ? (
                      calendarDayList.map((item, index) => (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="p-3 text-slate-400">{index + 1}</td>
                          <td className="p-3 font-semibold text-slate-900">{item.memberName}</td>
                          <td className="p-3">
                            <span className="inline-flex items-center gap-1 text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-md text-xs font-medium">
                              <CheckCircle2 className="w-4 h-4" /> حاضر الاجتماع
                            </span>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={3} className="p-8 text-center text-slate-400">
                          لا توجد سجلات حضور مسجلة لهذا التاريخ.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}


        {/* =========================================================================
            FEATURE 3: ABSENTEE & VISITATION FILTER
            ========================================================================= */}
        {activeTab === 'visitation' && (
          <div className="space-y-6 animate-fadeIn">
            {/* Pastoral Warning Banner */}
            <div className="bg-amber-50 border-r-4 border-amber-500 p-4 rounded-r-xl shadow-sm">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-bold text-amber-900">نظام متابعة الغياب والافتقاد الرعوي</h2>
                  <p className="text-xs text-amber-700 mt-1">تحديد دقيق لفترة الانقطاع (من أسبوعين، 3 أسابيع، شهر، شهرين إلى ما لا نهاية). يساعد الخدام والمسؤولين في المتابعة الحثيثة.</p>
                </div>
              </div>
            </div>

            {/* Filter Controls Card */}
            <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 space-y-4">
              <div className="flex items-center gap-2 font-bold text-slate-700 text-sm border-b pb-3">
                <Filter className="w-5 h-5 text-indigo-600" />
                <span>إعدادات فلترة الغائبين</span>
              </div>

              {/* Quick Preset Buttons */}
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">اختر فترة الغياب المطلوبة:</label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[
                    { id: '2w', label: 'أسبوعين (14 يوم)' },
                    { id: '3w', label: '3 أسابيع (21 يوم)' },
                    { id: '1m', label: 'شهر (30 يوم)' },
                    { id: '2m', label: 'شهرين (60 يوم)' },
                    { id: 'custom', label: 'مدة مخصصة...' },
                  ].map(preset => (
                    <button
                      key={preset.id}
                      onClick={() => setSelectedDurationPreset(preset.id)}
                      className={`p-2.5 rounded-lg text-xs font-semibold transition border ${selectedDurationPreset === preset.id ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Duration Input (Conditional) */}
              {selectedDurationPreset === 'custom' && (
                <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4 animate-fadeIn">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">حدد عدد الأيام:</label>
                    <input 
                      type="number"
                      min="1"
                      value={customDays}
                      onChange={(e) => setCustomDays(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-sm font-bold text-indigo-900 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div className="flex items-end">
                    <span className="text-xs text-slate-500 pb-2">سيتم عرض كل من تجاوز غيابه هذه المدة عن آخر ظهور.</span>
                  </div>
                </div>
              )}

              {/* Gender Filter Tabs */}
              <div className="pt-2">
                <label className="block text-xs font-semibold text-slate-500 mb-2">تصنيف الفرز:</label>
                <div className="flex gap-2">
                  {(['الكل', 'ذكر', 'أنثى'] as const).map(gender => (
                    <button
                      key={gender}
                      onClick={() => setSelectedGenderFilter(gender)}
                      className={`px-4 py-1.5 rounded-md text-xs font-semibold transition ${selectedGenderFilter === gender ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                    >
                      {gender === 'الكل' ? 'الكل (شباب وشابات)' : gender}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Filtered Absentee Table */}
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="p-4 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">قائمة المخدومين المستحقين للافتقاد</h3>
                  <p className="text-xs text-slate-500 mt-0.5">عدد المطابقين لمعيار البحث: <span className="font-bold text-indigo-600">{absenteeList.length} مخدوم</span></p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-100/60 text-slate-600 text-xs font-semibold">
                    <tr>
                      <th className="p-3 w-12">#</th>
                      <th className="p-3">اسم المخدوم</th>
                      <th className="p-3">القطاع</th>
                      <th className="p-3">تاريخ آخر حضور</th>
                      <th className="p-3 text-center">مدة الانقطاع</th>
                      <th className="p-3 text-center">الإجراء الرعوي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {absenteeList.length > 0 ? (
                      absenteeList.map((member, index) => {
                        const days = getDaysAbsent(member.lastAttendanceDate);
                        const isVeryLong = days > 30;
                        return (
                          <tr key={member.id} className="hover:bg-slate-50 transition">
                            <td className="p-3 text-slate-400 font-mono text-xs">{index + 1}</td>
                            <td className="p-3 font-bold text-slate-900">{member.name}</td>
                            <td className="p-3">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${member.gender === 'ذكر' ? 'bg-blue-100 text-blue-800' : 'bg-pink-100 text-pink-800'}`}>
                                {member.gender}
                              </span>
                            </td>
                            <td className="p-3 text-slate-600 font-mono text-xs">{member.lastAttendanceDate}</td>
                            <td className="p-3 text-center">
                              <span className={`px-2.5 py-1 rounded-full text-xs font-extrabold ${isVeryLong ? 'bg-red-100 text-red-700 animate-pulse' : 'bg-amber-100 text-amber-800'}`}>
                                {days} يوم ({Math.floor(days / 7)} أسابيع)
                              </span>
                            </td>
                            <td className="p-3 text-center">
                              <button 
                                onClick={() => alert(`جاري توجيه رسالة افتقاد لـ ${member.name} عبر الواتساب...`)}
                                className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg text-xs font-semibold shadow-sm transition"
                              >
                                <UserX className="w-3.5 h-3.5" />
                                إرسال تنبيه افتقاد
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={6} className="p-10 text-center text-slate-400">
                          لا يوجد مخدومين مطابقين لمعيار فترة الغياب المحددة. الكل مواظب!
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}

      </main>
    </div>
  );
}
