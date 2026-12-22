# Project Rules

## Mandatory Google Apps Script Sync Policy (NEVER IGNORE)

Google Sheets + Google Apps Script is the live shared database for this application (both the Attendance/Visitation/Birthdays dashboard and the Competitions system).

For **every** future feature, bug fix, schema change, or action update in the site:

1. **Always evaluate** whether the change affects:
   - Data models / fields (members, attendance, visitation, special assignments, holidays, notes, users/servants, Telegram/WhatsApp notifications, or competitions series/parts/questions/users/admins/attempts/support/imports/settings/audit logs).
   - Endpoints or actions (`doGet`, `doPost`, `comp_*` actions, readable sheet columns, or backup/export formats).
   - Sync, caching, merge, or tombstone behavior (`_AppStateJSON`, `_CompetitionsStateJSON`, `CacheService`).
2. **If any update is needed**, you MUST update **both** in the exact same turn:
   - `/google-apps-script/Code.gs`
   - `APPS_SCRIPT_SNIPPET` inside `/src/components/ServantsManagerView.tsx`
   Keep both 100% identical and preserve all existing Attendance, Visitation, Birthdays, Telegram bot, and GREEN-API WhatsApp code.
3. **Bump `BOT_SCRIPT_VERSION`** whenever `Code.gs` changes meaningfully.
4. **Always verify** `google-apps-script/Code.gs` syntax and runtime behavior (via Node `vm.Script` + mocked Google Apps Script services) whenever it is modified.
5. **Always remind the user clearly** whenever `Code.gs` was updated so they know to paste the new version into Google Apps Script and redeploy (`Deploy -> Manage deployments -> Edit -> New version -> Deploy`).
6. **Never ignore** checking Google Apps Script parity on any code change — and never silently leave `Code.gs` or `APPS_SCRIPT_SNIPPET` out of sync with the app.
