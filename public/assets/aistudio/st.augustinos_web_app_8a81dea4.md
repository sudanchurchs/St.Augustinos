import React, { createContext, useContext, useState, useEffect } from 'react';
// ==========================================
// 1. Types & Interfaces
// ==========================================
type Role = 'admin' | 'servant';
type Gender = 'male' | 'female';
interface User {
id: string;
fullName: string;
role: Role;
gender: Gender;
}
interface Servee {
id: string;
fullName: string;
phone: string;
birthDate: string;
gender: Gender;
assignedServantId?: string;
lastVisited?: string;
notes?: string;
isVisited?: boolean;
}
interface AttendanceLog {
id: string;
serveeId: string;
date: string;
servantId: string;
}
// ==========================================
// 2. Context & State Management
// ==========================================
interface AppContextType {
currentUser: User | null;
login: (name: string, role: Role, gender: Gender) => void;
logout: () => void;
servees: Servee[];
addServee: (servee: Omit<Servee, 'id'>) => void;
updateServee: (servee: Servee) => void;
assignRandomServees: () => void;
logs: AttendanceLog[];
recordAttendance: (serveeId: string) => void;
stats: {
totalMales: number;
totalFemales: number;
visitedMales: number;
visitedFemales: number;
};
}
const AppContext = createContext<AppContextType | null>(null);
export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
const [currentUser, setCurrentUser] = useState<User | null>(() => {
const saved = localStorage.getItem('augustine_user');
return saved ? JSON.parse(saved) : null;
});
const [servees, setServees] = useState<Servee[]>(() => {
const saved = localStorage.getItem('augustine_servees');
return saved ? JSON.parse(saved) : [
{ id: '1', fullName: 'مينا القس', phone: '0123456789', birthDate: '2000-05-15', gender: 'male', isVisited: false },
{ id: '2', fullName: 'مارينا صبحي', phone: '0101234567', birthDate: '2001-08-20', gender: 'female', isVisited: true, notes: 'ظرف طارئ' }
];
});
const [logs, setLogs] = useState<AttendanceLog[]>(() => {
const saved = localStorage.getItem('augustine_logs');
return saved ? JSON.parse(saved) : [];
});
useEffect(() => {
if (currentUser) localStorage.setItem('augustine_user', JSON.stringify(currentUser));
else localStorage.removeItem('augustine_user');
}, [currentUser]);
useEffect(() => {
localStorage.setItem('augustine_servees', JSON.stringify(servees));
}, [servees]);
useEffect(() => {
localStorage.setItem('augustine_logs', JSON.stringify(logs));
}, [logs]);
const login = (fullName: string, role: Role, gender: Gender) => {
const newUser: User = { id: Date.now().toString(), fullName, role, gender };
setCurrentUser(newUser);
};
const logout = () => setCurrentUser(null);
const addServee = (serveeData: Omit<Servee, 'id'>) => {
const newServee: Servee = { ...serveeData, id: Date.now().toString() };
setServees(prev => [...prev, newServee]);
};
const updateServee = (updated: Servee) => {
setServees(prev => prev.map(s => s.id === updated.id ? updated : s));
};
const assignRandomServees = () => {
setServees(prev => prev.map(s => {
if (!s.assignedServantId && !s.isVisited) {
return { ...s, assignedServantId: currentUser?.id || 'auto' };
}
return s;
}));
};
const recordAttendance = (serveeId: string) => {
if (!currentUser) return;
const today = new Date().toISOString().split('T')[0];
const newLog: AttendanceLog = {
id: Date.now().toString(),
serveeId,
date: today,
servantId: currentUser.id
};
setLogs(prev => [...prev, newLog]);
};
const stats = {
totalMales: servees.filter(s => s.gender === 'male').length,
totalFemales: servees.filter(s => s.gender === 'female').length,
visitedMales: servees.filter(s => s.gender === 'male' && s.isVisited).length,
visitedFemales: servees.filter(s => s.gender === 'female' && s.isVisited).length,
};
return (
<AppContext.Provider value={{
currentUser, login, logout,
servees, addServee, updateServee, assignRandomServees,
logs, recordAttendance, stats
}}>
{children}
</AppContext.Provider>
);
};
export const useApp = () => {
const context = useContext(AppContext);
if (!context) throw new Error('useApp must be used within an AppProvider');
return context;
};
// ==========================================
// 3. Components Hierarchy
// ==========================================
// --- Login Screen ---
export const LoginScreen: React.FC = () => {
const { login } = useApp();
const [name, setName] = useState('');
const [role, setRole] = useState<Role>('servant');
const [gender, setGender] = useState<Gender>('male');
const handleSubmit = (e: React.FormEvent) => {
e.preventDefault();
if (name.trim()) login(name, role, gender);
};
return (
<div className="flex min-h-screen items-center justify-center bg-slate-900 text-white p-4">
<form onSubmit={handleSubmit} className="w-full max-w-md bg-slate-800 p-8 rounded-xl shadow-xl">
<h2 className="text-2xl font-bold mb-6 text-center">تسجيل دخول الخدام</h2>
<div className="space-y-4">
<div>
<label className="block text-sm mb-1">الاسم الثلاثي</label>
<input
type="text" required value={name} onChange={e => setName(e.target.value)}
className="w-full p-2 rounded bg-slate-700 border border-slate-600 text-white"
/>
</div>
<div>
<label className="block text-sm mb-1">الدور</label>
<select value={role} onChange={e => setRole(e.target.value as Role)} className="w-full p-2 rounded bg-slate-700 text-white border border-slate-600">
<option value="servant">خادم</option>
<option value="admin">مسؤول</option>
</select>
</div>
<div>
<label className="block text-sm mb-1">القطاع</label>
<div className="flex gap-4">
<label><input type="radio" name="gender" checked={gender === 'male'} onChange={() => setGender('male')} className="mr-2" /> شباب</label>
<label><input type="radio" name="gender" checked={gender === 'female'} onChange={() => setGender('female')} className="mr-2" /> شابات</label>
</div>
</div>
<button type="submit" className="w-full py-2 bg-blue-600 hover:bg-blue-500 rounded font-bold transition">دخول</button>
</div>
</form>
</div>
);
};
// --- Navbar ---
const Navbar: React.FC = () => {
const { currentUser, logout } = useApp();
if (!currentUser) return null;
return (
<nav className="bg-slate-800 border-b border-slate-700 p-4 flex justify-between items-center text-white">
<div>
<span className="font-bold text-lg">أسرة القديس أغسطينوس للشباب الجامعي والخريجين</span>
<span className="mr-4 text-sm text-slate-400">({currentUser.fullName} - {currentUser.role === 'admin' ? 'مسؤول' : 'خادم'})</span>
</div>
<button onClick={logout} className="px-3 py-1 bg-red-600 hover:bg-red-500 rounded text-sm transition">خروج</button>
</nav>
);
};
// --- Attendance Dashboard (Servant View) ---
const AttendanceDashboard: React.FC = () => {
const { currentUser, servees, recordAttendance } = useApp();
const filteredServees = servees.filter(s => s.gender === currentUser?.gender);
return (
<div className="p-6 max-w-4xl mx-auto">
<h2 className="text-xl font-bold mb-4">لوحة تسجيل الحضور ({currentUser?.gender === 'male' ? 'الشباب' : 'الشابات'})</h2>
<div className="bg-white rounded-lg shadow overflow-hidden">
<table className="w-full text-right border-collapse">
<thead className="bg-slate-100 border-b">
<tr><th className="p-3">الاسم</th><th className="p-3">رقم الهاتف</th><th className="p-3">الإجراء</th></tr>
</thead>
<tbody>
{filteredServees.map(s => (
<tr key={s.id} className="border-b hover:bg-slate-50">
<td className="p-3">{s.fullName}</td>
<td className="p-3">{s.phone}</td>
<td className="p-3">
<button onClick={() => recordAttendance(s.id)} className="px-3 py-1 bg-green-600 text-white rounded hover:bg-green-500 transition">سجل الحضور</button>
</td>
</tr>
))}
</tbody>
</table>
</div>
</div>
);
};
// --- Visitation Dashboard ---
const VisitationDashboard: React.FC = () => {
const { servees, updateServee, assignRandomServees, currentUser } = useApp();
const unvisited = servees.filter(s => !s.isVisited);
return (
<div className="p-6 max-w-5xl mx-auto">
<div className="flex justify-between items-center mb-6">
<h2 className="text-xl font-bold">إدارة الافتقاد والمتابعة</h2>
{currentUser?.role === 'admin' && (
<button onClick={assignRandomServees} className="px-4 py-2 bg-purple-600 text-white rounded hover:bg-purple-500 transition">توزيع تلقائي للمفتقدين</button>
)}
</div>
<div className="grid grid-cols-1 md:grid-cols-2 gap-6">
<div>
<h3 className="font-bold mb-3 text-slate-700">قائمة الانتظار (لم يتم افتقادهم)</h3>
<div className="space-y-3">
{unvisited.map(s => (
<div key={s.id} className="bg-white p-4 rounded shadow flex justify-between items-center">
<div>
<p className="font-semibold">{s.fullName}</p>
<p className="text-sm text-slate-500">المسؤول: {s.assignedServantId || 'غير محدد'}</p>
</div>
<button onClick={() => updateServee({ ...s, isVisited: true })} className="px-3 py-1 bg-blue-600 text-white rounded text-sm">تم الافتقاد</button>
</div>
))}
</div>
</div>
<div>
<h3 className="font-bold mb-3 text-slate-700">الذين تم افتقادهم</h3>
<div className="space-y-3">
{servees.filter(s => s.isVisited).map(s => (
<div key={s.id} className="bg-slate-100 p-4 rounded border">
<p className="font-semibold text-slate-600">{s.fullName}</p>
<input
type="text" placeholder="أضف ملاحظات..." defaultValue={s.notes || ''}
onBlur={(e) => updateServee({ ...s, notes: e.target.value })}
className="mt-2 w-full p-2 bg-white border rounded text-sm"
/>
</div>
))}
</div>
</div>
</div>
</div>
);
};
// --- Admin Stats Dashboard ---
const AdminDashboard: React.FC = () => {
const { stats, logs, servees } = useApp();
return (
<div className="p-6 max-w-4xl mx-auto">
<h2 className="text-xl font-bold mb-6">لوحة تحكم المسؤولين والإحصائيات</h2>
<div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
<div className="bg-blue-100 p-4 rounded text-center"><p className="text-sm">إجمالي الشباب</p><p className="text-2xl font-bold">{stats.totalMales}</p></div>
<div className="bg-pink-100 p-4 rounded text-center"><p className="text-sm">إجمالي الشابات</p><p className="text-2xl font-bold">{stats.totalFemales}</p></div>
<div className="bg-green-100 p-4 rounded text-center"><p className="text-sm">تم افتقادهم (شباب)</p><p className="text-2xl font-bold">{stats.visitedMales}</p></div>
<div className="bg-emerald-100 p-4 rounded text-center"><p className="text-sm">تم افتقادهم (شابات)</p><p className="text-2xl font-bold">{stats.visitedFemales}</p></div>
</div>
<div className="bg-white p-4 rounded shadow">
<h3 className="font-bold mb-4">سجل الحركات العام</h3>
<ul className="divide-y max-h-60 overflow-y-auto">
{logs.map(log => {
const servee = servees.find(s => s.id === log.serveeId);
return (
<li key={log.id} className="py-2 flex justify-between text-sm">
<span>{servee?.fullName || 'مخدوم'}</span>
<span className="text-slate-500">{log.date}</span>
</li>
);
})}
</ul>
</div>
</div>
);
};
// --- Main Layout ---
const DashboardLayout: React.FC = () => {
const { currentUser } = useApp();
const [activeTab, setActiveTab] = useState<'attendance' | 'visitation' | 'admin'>('attendance');
if (!currentUser) return <LoginScreen />;
return (
<div className="min-h-screen bg-slate-100">
<Navbar />
<div className="flex justify-center bg-white border-b p-2 space-x-4">
<button onClick={() => setActiveTab('attendance')} className={px-4 py-2 rounded font-medium ${activeTab === 'attendance' ? 'bg-blue-600 text-white' : 'text-slate-600'}}>تسجيل الحضور</button>
<button onClick={() => setActiveTab('visitation')} className={px-4 py-2 rounded font-medium ${activeTab === 'visitation' ? 'bg-blue-600 text-white' : 'text-slate-600'}}>الافتقاد والمتابعة</button>
{currentUser.role === 'admin' && (
<button onClick={() => setActiveTab('admin')} className={px-4 py-2 rounded font-medium ${activeTab === 'admin' ? 'bg-blue-600 text-white' : 'text-slate-600'}}>لوحة التحكم والإحصاء</button>
)}
</div>
<div>
{activeTab === 'attendance' && <AttendanceDashboard />}
{activeTab === 'visitation' && <VisitationDashboard />}
{activeTab === 'admin' && <AdminDashboard />}
</div>
</div>
);
};
export default function App() {
return (
<AppProvider>
<DashboardLayout />
</AppProvider>
);
}

