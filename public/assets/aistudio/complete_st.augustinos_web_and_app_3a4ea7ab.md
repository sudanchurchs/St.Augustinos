Build a complete, production-ready, 100% bug-free, Arabic RTL (`dir="rtl"`) interactive web application for **`أسرة القديس أغسطينوس للشباب الجامعي والخريجين`** using React, TypeScript, Tailwind CSS, and Lucide icons.

### 1. UPLOADED ASSETS & INITIAL DATA EXTRACTION (CRITICAL)
I am attaching two assets with this prompt:
1. **Family Logo:** Display this logo prominently on the Login Screen, the top navigation bar, and printable reports.
2. **Database File (Excel/CSV):** Contains all members with their **Full Name (`الاسم`)**, **Phone Number (`رقم التليفون`)**, **Birth Date (`تاريخ الميلاد`)**, **Gender (`ذكر` / `أنثى` or `ولد` / `بنت`)**, and an optional Responsible Servant column.
- Extract ALL members accurately from the uploaded file and embed them as the initial dataset (`members[]`).
- Normalize gender values strictly into `'male'` (شباب / ذكر) and `'female'` (شابات / أنثى).
- Include an easy **"استيراد من ملف Excel/CSV"** and **"تصدير نسخة احتياطية"** feature inside the Admin panel.

---

### 2. DESIGN SYSTEM & UI/UX
- **Brand Identity:** `أسرة القديس أغسطينوس للشباب الجامعي والخريجين`.
- **Visual Style:** Modern, vibrant, clean, joyful, professional theme (DO NOT use a plain gray/generic template). Use Royal Indigo, Warm Gold, Emerald, and Soft Cream/White cards with crisp shadows, smooth transitions, and `Cairo` Arabic font.
- Fully responsive (works smoothly on mobile phones for servants during meetings and on laptops for admins).
- Friendly Arabic toast notifications for every action, zero console errors, zero dead buttons.

---

### 3. AUTHENTICATION, ROLES, GENDER SEPARATION & GRANULAR PERMISSIONS
Create a secure **Login Screen** requiring:
- **الاسم الثلاثي** (Triple Full Name)
- **كلمة المرور** (Password)

#### User Roles & Default Admin Account:
- **Admins / Supervisors (`مسؤولين` — supports multiple admins):**
  - Pre-seed 1 default Admin account so I can test immediately (and display a subtle hint on the login screen that can be dismissed, or let me change its password inside Settings):
    - Name: `مسؤول الأسرة الرئيسي` | Password: `1234` | Role: `admin`
  - Admins can create additional Admin accounts and Servant accounts.
- **Servants (`خدام`):**
  - Each servant account has:
    - `fullName` (الاسم الثلاثي)
    - `password` (كلمة المرور)
    - `gender`: `'male'` (خادم) or `'female'` (خادمة)
    - `canTakeAttendance`: `boolean` (**صلاحية الحضور**)
    - `canDoVisitation`: `boolean` (**صلاحية الافتقاد**)

#### Strict Access Control Rules (ENFORCE EVERYWHERE):
1. **Strict Gender Isolation for Servants:**
   - A **Male Servant (`خادم`)** MUST ONLY see male members (`gender === 'male'`). Female members must NEVER appear anywhere in his views.
   - A **Female Servant (`خادمة`)** MUST ONLY see female members (`gender === 'female'`). Male members must NEVER appear anywhere in her views.
   - **Admins (`المسؤولين`)** can view ALL members with a quick filter (`الكل` / `شباب` / `شابات`).
2. **Strict Permission-Based Tab Visibility:**
   - If a servant has `canTakeAttendance === true` → They see **`تسجيل الحضور`** and **`حضور اليوم`**. If `false` → Both tabs are completely hidden.
   - If a servant has `canDoVisitation === true` → They see **`الافتقاد والمتابعة`**. If `false` → This tab is completely hidden.
   - If a servant has BOTH `true` → They see Attendance, Today's Attendance, and Visitation.
   - **Admin-Only Tabs (NEVER visible to Servants):**
     - `سجل الحضور بالتاريخ` (Attendance Log by Date)
     - `بيانات سجل الحضور` (Master Database)
     - `الإحصائيات والتقارير وصندوق الملاحظات` (Admin Analytics & Confidential Notes)
     - `إدارة الخدام والصلاحيات والتوزيع` (Servants, Permissions & Assignment Manager)

---

### 4. CONFIDENTIAL NOTES SYSTEM (STRICT PRIVACY RULE)
- Whenever a servant writes a note about a member (whether during **Visitation** for absence reason/status, or during **Attendance**):
  - As soon as the servant clicks **"حفظ / إرسال الملاحظة"**, the note is saved to the central `confidentialNotes[]` store with `{ id, memberId, servantId, servantName, category: 'visitation' | 'attendance', text, timestampUTC }`.
  - **CRITICAL:** Immediately after saving, **the note text MUST disappear completely from the servant's screen** (the input clears and shows a badge: `"تم إرسال الملاحظة للمسؤولين بسرية تامة 🔒"`). Servants can NEVER read previously submitted notes (even their own or other servants' notes).
  - **ONLY Admins (`المسؤولين`)** can view, filter, and track all submitted notes inside the Admin Reports & Confidential Notes dashboard (and next to member profiles in Admin views).

---

### 5. ATTENDANCE SYSTEM (`تسجيل الحضور` & `حضور اليوم`)
- **Visible to:** Servants with `canTakeAttendance === true` (filtered strictly by their gender) AND Admins.
- **Top Control Bar:**
  - Instant Arabic-normalized Name Search (`أ/إ/آ/ا`, `ة/ه`, `ى/ي`).
  - Live **UTC Current Date (`التاريخ اليوم بالتوقيت العالمي`)** updated daily. Admins can click to open a colorful interactive calendar to select any date; exiting the view resets automatically to today's UTC date.
- **Tab: `تسجيل الحضور`:**
  - Shows Name, Phone (with 1-click Call & WhatsApp), Birth Date, Large Check-in Checkbox (`حضور`), Last Attendance Date (`آخر تاريخ حضور` — blank if never attended), Total Attendance Count (`إجمالي الحضور`), and a quick button to send a confidential note to Admins (`إرسال ملاحظة للمسؤولين 🔒`).
- **Tab: `حضور اليوم`:**
  - Automatically filtered to **today's real-world UTC date**.
  - Displays everyone checked in today with their exact check-in timestamp (`وقت تسجيل الحضور`), phone, and live attendance counter/progress bar.

---

### 6. SMART VISITATION & ANTI-REPETITION ENGINE (`الافتقاد والمتابعة`)
- **Visible to:** Servants with `canDoVisitation === true` (seeing ONLY their assigned members of their same gender) AND Admins (seeing full overview + assignment controls).

#### A. Assignment Controls (Admin Only):
Admins can assign members to servants (strictly matching Male Members → Male Servants, Female Members → Female Servants) in two flexible modes:
1. **التوزيع العشوائي التلقائي (Smart Random Auto-Distribution):**
   - Admin chooses target sector (`شباب` or `شابات`), specifies how many members per servant (e.g., 5 per servant, or distribute all evenly), and sets the period type: **فترة محددة (Start Date → End Date)** OR **فترة مفتوحة (Open Period)**.
   - **CRITICAL ANTI-REPETITION RULE:** The auto-distributor MUST strictly filter ONLY from members whose current cycle status is **`لم يتم افتقادهم` (`isVisited === false`)** and who are not currently assigned. Anyone already marked **`تم افتقادهم` (`isVisited === true`)** MUST NEVER be re-assigned until the Admin clicks **"بدء دورة افتقاد جديدة (إعادة تعيين الدورة)"**.
2. **التوزيع اليدوي (Manual Assignment):**
   - Admin selects a specific servant, sets a specific number or picks specific unvisited members from the same gender, and sets a fixed deadline or open period.

#### B. Visitation Tracking Tabs:
- **For Servants:**
  - Sees their assigned list with period badge (e.g., `مطلوب حتى 2026-12-15` or `فترة مفتوحة`).
  - Each member card/row has: Name, Phone (1-click Call & WhatsApp), Last Attendance Date, a large Checkbox **`تم الافتقاد ✅`**, and a Confidential Note input (`سبب الغياب / حالة المخدوم`) that disappears upon submission and routes directly to Admins.
  - Once checked as `تم الافتقاد ✅`, the member moves smoothly from the servant's pending list to the visited status.
- **Sub-tabs for Clear Tracking (Visible to Admins & summarized for Servants):**
  1. **`لم يتم افتقادهم` (Unvisited Pool):** Shows all members not yet visited in the current cycle, with absence duration filter (`أسبوعين`, `3 أسابيع`, `شهر`, `شهرين`, or custom unlimited duration).
  2. **`الذين تم افتقادهم` (Visited List):** Shows everyone already visited in the current cycle, who visited them, and the date/time of visitation (so Admins can verify 100% coverage and confirm the system won't duplicate them).

---

### 7. ADMIN-ONLY DASHBOARDS (`لوحات المسؤولين فقط`)
1. **`سجل الحضور بالتاريخ`:** Live UTC date pill with colorful interactive calendar popup. Selecting any date shows the full attendance list for that date (filterable by `الكل` / `شباب` / `شابات`) with check-in timestamps and export/print option.
2. **`بيانات سجل الحضور` (Master Database):** Complete searchable, filterable log table of every attendance and visitation record with safe Delete (with confirmation modal) that recalculates all stats instantly.
3. **`الإحصائيات والتقارير وصندوق الملاحظات`:**
   - Visual KPI cards & clean charts: Total Members (Males vs. Females), Today's Attendance Rate, Visitation Completion Progress (`تم افتقادهم` vs `لم يتم افتقادهم`), and Per-Servant Visitation Performance table.
   - **صندوق الملاحظات السرية (`Confidential Notes Inbox`):** Chronological feed of all notes submitted by servants, filterable by Member, Servant, Gender, and Date, with a `"تمت المراجعة ✓"` status toggle for Admins.
   - **Absence & Birthdays Quick Reports:** Filter absentees by any custom duration + Today's & Upcoming Birthdays with 1-click WhatsApp greeting.
4. **`إدارة الخدام والصلاحيات`:**
   - Add/Edit/Delete servants and admins.
   - Edit Triple Name, Password, Gender (`ذكر`/`أنثى`), Role (`خادم`/`مسؤول`).
   - Instant toggle switches for **`صلاحية الحضور`** and **`صلاحية الافتقاد`** per servant.

---

### 8. DATA PERSISTENCE & GOOGLE SHEETS SYNC READY
- Store all data (`users`, `members`, `attendanceLogs`, `visitationAssignments`, `confidentialNotes`) in a clean centralized React Context with immediate `localStorage` persistence so the app works 100% offline/out-of-the-box in AI Studio.
- Also include an **"إعدادات الربط السحابي (Google Sheets API)"** modal inside the Admin panel where the Admin can paste a Google Apps Script Web App URL (`POST` using `Content-Type: text/plain;charset=utf-8` to avoid CORS preflight) to sync all tables live across multiple devices.
