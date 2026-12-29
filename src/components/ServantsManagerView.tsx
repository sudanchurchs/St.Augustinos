import React, { useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudDownload,
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useApp, useCloudSync } from '../context/AppContext';
import type { Gender, Role, UserAccount } from '../types/app';
import {
  countActiveServantPermissions,
  getApprovedUsers,
  getPendingServantRegistrations,
  toggleUserAdminRoleWithPermissions,
} from '../utils/augustineLogic';

export const APPS_SCRIPT_SNIPPET = `/**
 * قاعدة بيانات أسرة القديس أغسطينوس للشباب الجامعي والخريجين
 * Google Sheets + Apps Script (مزامنة لحظية فائقة السرعة عبر lastUpdated Ping + CacheService + _AppStateJSON)
 */
var STATE_SHEET = '_AppStateJSON';
var CHUNK_SIZE = 40000;
var CACHE_CHUNK_SIZE = 32000; // آمن 100% تحت حد 100KB UTF-8 لكل مفتاح في CacheService حتى مع النصوص العربية
var CACHE_TTL_SEC = 21600; // 6 ساعات
var CACHE_PREFIX = 'st_aug_rt_v4_';

// =========================================================================
// 1) إعدادات بوت التليجرام (@staugustinos_bot) — مجاني 100% ومباشر
// =========================================================================
// الصق التوكن الذي أخذته من @BotFather هنا مرة واحدة (وسيُحفظ تلقائياً في Script Properties بأمان):
var TELEGRAM_BOT_TOKEN = '';
// (اختياري) يمكنك وضع Chat IDs ثابتة هنا مثل ['123456789']،
// أو اتركها فارغة وبمجرد أن تضغط /start في البوت يتم تسجيلك تلقائياً في شيت «مشتركي التليجرام»!
var TELEGRAM_CHAT_IDS = [];
// رابط Web App الخاص بمشروعك (محفوظ مسبقاً):
var WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbwa52cb5kJIOhtEI2Us07KZYuT7JCK00jU5xUSkBATMt6pbTUPIq3j4qN3Un0Ujtm7A/exec';
var TELEGRAM_SUBS_SHEET = 'مشتركي التليجرام';
var BOT_SCRIPT_VERSION = 'v20-utf8-safe-cache-atomic-merge';
var BOT_LITE_CACHE_KEY = 'tg_bot_lite_v2';
var BOT_SUBS_CACHE_KEY = 'tg_subs_v2';
var BOT_TRACE_CACHE_KEY = 'tg_trace_v5';

// =========================================================================
// 2) إعدادات إشعارات واتساب التلقائية المجانية (GREEN-API بجانب التليجرام)
// =========================================================================
// ضع القيمتين من موقع green-api.com (خطة Developer المجانية):
var GREEN_API_ID_INSTANCE = '';      // مثال: '7105123456'
var GREEN_API_TOKEN_INSTANCE = '';   // مثال: 'a1b2c3d4e5f6...'
var GREEN_API_URL = '';              // اختياري: اتركه فارغاً أو ضع apiUrl الظاهر بجانب القيمتين
// أرقام الواتساب المستقبِلة لإشعارات المسؤولين (برمز الدولة بدون +) أو معرّف جروب ينتهي بـ @g.us:
var AUTO_WHATSAPP_RECIPIENTS = ['249911382966'];

// =========================================================================
// 2.5) رسالة الترحيب التلقائية للمخدوم الجديد عبر GREEN-API مع رابط قروب الأسرة
// =========================================================================
// ملاحظة: خطة GREEN-API المجانية (Developer) تسمح بـ 3 محادثات فقط، ولإرسال الترحيب لكل مخدوم جديد بلا حدود ستحتاج الترقية أو استهلاك حصة المحادثات.
var SEND_WELCOME_TO_NEW_MEMBER = true;
var FAMILY_WHATSAPP_GROUP_LINK = ''; // ضع هنا رابط قروب واتساب الأسرة (مثال: 'https://chat.whatsapp.com/XXXX')

// بدائل اختيارية (CallMeBot / UltraMsg):
var CALLMEBOT_TARGETS = [
  { phone: '249911382966', apikey: '' }
];
var ULTRAMSG_INSTANCE_ID = '';
var ULTRAMSG_TOKEN = '';

function getScriptProp_(key) {
  try {
    return String(PropertiesService.getScriptProperties().getProperty(key) || '').trim();
  } catch (e) {
    return '';
  }
}

function getTelegramToken_() {
  var inlineToken = String(TELEGRAM_BOT_TOKEN || '').trim();
  if (inlineToken) return inlineToken;
  return getScriptProp_('TELEGRAM_BOT_TOKEN');
}

function getTelegramChatIdsConfig_() {
  var out = {};
  if (Array.isArray(TELEGRAM_CHAT_IDS)) {
    for (var i = 0; i < TELEGRAM_CHAT_IDS.length; i++) {
      var fixed = String(TELEGRAM_CHAT_IDS[i] || '').trim();
      if (fixed) out[fixed] = true;
    }
  }
  var propIds = getScriptProp_('TELEGRAM_CHAT_IDS');
  if (propIds) {
    var parts = propIds.split(/[\\s,;]+/);
    for (var j = 0; j < parts.length; j++) {
      var p = String(parts[j] || '').trim();
      if (p) out[p] = true;
    }
  }
  return Object.keys(out);
}

function getGreenApiConfig_() {
  return {
    idInstance: String(GREEN_API_ID_INSTANCE || '').trim() || getScriptProp_('GREEN_API_ID_INSTANCE'),
    tokenInstance: String(GREEN_API_TOKEN_INSTANCE || '').trim() || getScriptProp_('GREEN_API_TOKEN_INSTANCE'),
    apiUrl: String(GREEN_API_URL || '').trim() || getScriptProp_('GREEN_API_URL')
  };
}

function getUltraMsgConfig_() {
  return {
    instanceId: String(ULTRAMSG_INSTANCE_ID || '').trim() || getScriptProp_('ULTRAMSG_INSTANCE_ID'),
    token: String(ULTRAMSG_TOKEN || '').trim() || getScriptProp_('ULTRAMSG_TOKEN')
  };
}

function getWhatsAppRecipients_() {
  var list = [];
  if (Array.isArray(AUTO_WHATSAPP_RECIPIENTS)) {
    for (var i = 0; i < AUTO_WHATSAPP_RECIPIENTS.length; i++) {
      var r = String(AUTO_WHATSAPP_RECIPIENTS[i] || '').trim();
      if (r && list.indexOf(r) === -1) list.push(r);
    }
  }
  var propRec = getScriptProp_('AUTO_WHATSAPP_RECIPIENTS');
  if (propRec) {
    var parts = propRec.split(/[\\s,;]+/);
    for (var j = 0; j < parts.length; j++) {
      var p = String(parts[j] || '').trim();
      if (p && list.indexOf(p) === -1) list.push(p);
    }
  }
  return list.length > 0 ? list : ['249911382966'];
}

function getCallMeBotTargets_() {
  var targets = [];
  if (Array.isArray(CALLMEBOT_TARGETS)) {
    for (var i = 0; i < CALLMEBOT_TARGETS.length; i++) {
      var t = CALLMEBOT_TARGETS[i];
      if (!t) continue;
      var phone = String(t.phone || '').trim();
      var apikey = String(t.apikey || '').trim() || getScriptProp_('CALLMEBOT_APIKEY_' + phone.replace(/\\D/g, ''));
      if (phone && apikey) targets.push({ phone: phone, apikey: apikey });
    }
  }
  return targets;
}

function getFamilyGroupLink_() {
  return String(FAMILY_WHATSAPP_GROUP_LINK || '').trim() || getScriptProp_('FAMILY_WHATSAPP_GROUP_LINK');
}

function getWhatsAppProviderInfo_() {
  var g = getGreenApiConfig_();
  if (g.idInstance && g.tokenInstance) return { configured: true, provider: 'greenapi' };
  var u = getUltraMsgConfig_();
  if (u.instanceId && u.token) return { configured: true, provider: 'ultramsg' };
  var cb = getCallMeBotTargets_();
  if (cb.length > 0) return { configured: true, provider: 'callmebot' };
  return { configured: false, provider: 'none' };
}

// شغّل هذه الدالة مرة واحدة من زر Run بعد وضع TELEGRAM_BOT_TOKEN ونشر New version لربط البوت ومسح أي طابور عالق
function setupTelegramWebhook() {
  var token = getTelegramToken_();
  if (!token) {
    throw new Error('يرجى وضع TELEGRAM_BOT_TOKEN من @BotFather في أعلى الكود أو في Script Properties أولاً');
  }
  // التحقق من صحة التوكن قبل أي خطوة
  var meRes = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/getMe', { muteHttpExceptions: true });
  var meJson = null;
  try { meJson = JSON.parse(meRes.getContentText()); } catch (eMe) {}
  if (!meJson || !meJson.ok) {
    throw new Error('رمز البوت TELEGRAM_BOT_TOKEN غير صحيح أو تم إلغاؤه من BotFather: ' + meRes.getContentText());
  }

  var targetUrl =
    String(WEB_APP_URL || '').trim() ||
    getScriptProp_('WEB_APP_URL') ||
    ScriptApp.getService().getUrl();
  if (!targetUrl) {
    throw new Error('لم يتم العثور على رابط Web App — ضعه في WEB_APP_URL ثم أعد التشغيل');
  }
  try {
    var propsToSave = {
      TELEGRAM_BOT_TOKEN: token,
      WEB_APP_URL: targetUrl
    };
    var cfgChats = getTelegramChatIdsConfig_();
    if (cfgChats.length > 0) propsToSave.TELEGRAM_CHAT_IDS = cfgChats.join(',');
    var gCfg = getGreenApiConfig_();
    if (gCfg.idInstance) propsToSave.GREEN_API_ID_INSTANCE = gCfg.idInstance;
    if (gCfg.tokenInstance) propsToSave.GREEN_API_TOKEN_INSTANCE = gCfg.tokenInstance;
    if (gCfg.apiUrl) propsToSave.GREEN_API_URL = gCfg.apiUrl;
    var uCfg = getUltraMsgConfig_();
    if (uCfg.instanceId) propsToSave.ULTRAMSG_INSTANCE_ID = uCfg.instanceId;
    if (uCfg.token) propsToSave.ULTRAMSG_TOKEN = uCfg.token;
    var grpLink = getFamilyGroupLink_();
    if (grpLink) propsToSave.FAMILY_WHATSAPP_GROUP_LINK = grpLink;
    if (Array.isArray(CALLMEBOT_TARGETS)) {
      for (var cbi = 0; cbi < CALLMEBOT_TARGETS.length; cbi++) {
        var cbt = CALLMEBOT_TARGETS[cbi];
        if (cbt && cbt.phone && cbt.apikey) {
          propsToSave['CALLMEBOT_APIKEY_' + String(cbt.phone).replace(/\\D/g, '')] = String(cbt.apikey).trim();
        }
      }
    }
    PropertiesService.getScriptProperties().setProperties(propsToSave);
  } catch (e) {}
  // مسح أي Webhook قديم أو خطأ 302 عالق ثم إعادة الربط النظيف فوراً (مع دعم القنوات والمجموعات!)
  try {
    UrlFetchApp.fetch(
      'https://api.telegram.org/bot' + token + '/deleteWebhook?drop_pending_updates=true',
      { muteHttpExceptions: true }
    );
  } catch (eDel) {}
  var res = UrlFetchApp.fetch(
    'https://api.telegram.org/bot' +
      token +
      '/setWebhook?url=' +
      encodeURIComponent(targetUrl) +
      '&drop_pending_updates=true&allowed_updates=' +
      encodeURIComponent('["message","callback_query","channel_post","my_chat_member"]'),
    { muteHttpExceptions: true }
  );
  tgApi_('setMyCommands', {
    commands: [
      { command: 'start', description: 'القائمة الرئيسية وتفعيل الإشعارات' },
      { command: 'list', description: 'عرض جميع أسماء قاعدة البيانات دفعة واحدة' },
      { command: 'boys', description: 'عرض قطاع الشباب دفعة واحدة' },
      { command: 'girls', description: 'عرض قطاع الشابات دفعة واحدة' },
      { command: 'stats', description: 'إحصائيات قاعدة البيانات' },
      { command: 'notify', description: 'تفعيل الإشعارات التلقائية' },
      { command: 'stop', description: 'إيقاف الإشعارات التلقائية' }
    ]
  });
  // تسخين كاش البوت فوراً ليكون الرد الأول سريعاً
  try {
    loadLiveMembersForBot_(true);
  } catch (eWarm) {}
  var infoRes = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/getWebhookInfo', { muteHttpExceptions: true });
  Logger.log('Bot: @' + (meJson.result && meJson.result.username));
  Logger.log('setWebhook: ' + res.getContentText());
  Logger.log('getWebhookInfo: ' + infoRes.getContentText());
  return res.getContentText();
}

function tgApi_(method, payload) {
  var token = getTelegramToken_();
  if (!token) return null;
  var res = UrlFetchApp.fetch(
    'https://api.telegram.org/bot' + token + '/' + method,
    {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    }
  );
  try {
    return JSON.parse(res.getContentText());
  } catch (e) {
    return { ok: false, raw: res.getContentText() };
  }
}

function normalizeArabicServer_(text) {
  return String(text || '')
    .replace(/[\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFE0F]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\\u064B-\\u065F\\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\\s+/g, ' ');
}

function calcAgeServer_(birthDate) {
  var b = String(birthDate || '').trim();
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(b)) return null;
  var p = b.split('-');
  var by = Number(p[0]);
  var bm = Number(p[1]);
  var bd = Number(p[2]);
  var now = new Date();
  var age = now.getUTCFullYear() - by;
  var rm = now.getUTCMonth() + 1;
  var rd = now.getUTCDate();
  if (rm < bm || (rm === bm && rd < bd)) age--;
  return age >= 0 && age <= 120 ? age : null;
}

function saveBotSubsCache_(chatIds) {
  try {
    CacheService.getScriptCache().put(BOT_SUBS_CACHE_KEY, JSON.stringify(chatIds || []), CACHE_TTL_SEC);
  } catch (e) {}
}

function getAllTelegramChatIds_(forceRefresh) {
  var idMap = {};
  var cfgIds = getTelegramChatIdsConfig_();
  for (var i = 0; i < cfgIds.length; i++) {
    idMap[cfgIds[i]] = true;
  }
  if (!forceRefresh) {
    try {
      var cached = CacheService.getScriptCache().get(BOT_SUBS_CACHE_KEY);
      if (cached) {
        var parsedIds = JSON.parse(cached);
        if (Array.isArray(parsedIds) && parsedIds.length > 0) {
          for (var c = 0; c < parsedIds.length; c++) {
            var cc = String(parsedIds[c] || '').trim();
            if (cc) idMap[cc] = true;
          }
          return Object.keys(idMap);
        }
      }
    } catch (e0) {}
  }
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(TELEGRAM_SUBS_SHEET);
    if (sheet && sheet.getLastRow() >= 2) {
      var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getValues();
      for (var r = 0; r < rows.length; r++) {
        var cid = String(rows[r][0] || '').trim();
        var active = String(rows[r][3] || 'مفعّل').trim();
        if (cid && active !== 'موقوف') {
          idMap[cid] = true;
        }
      }
    }
  } catch (e) {}
  var list = Object.keys(idMap);
  saveBotSubsCache_(list);
  return list;
}

function upsertTelegramSubscriber_(chatId, displayName, username, statusLabel, skipIfAlreadyActive) {
  var cidStr = String(chatId);
  if (skipIfAlreadyActive && statusLabel === 'مفعّل') {
    var fastIds = getAllTelegramChatIds_(false);
    if (fastIds.indexOf(cidStr) >= 0) {
      return 'مفعّل';
    }
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = getOrCreateSheet_(ss, TELEGRAM_SUBS_SHEET);
  if (sheet.getLastRow() === 0) {
    sheet.setRightToLeft(true);
    sheet.getRange(1, 1, 1, 5).setValues([['Chat ID', 'الاسم', 'المعرف', 'حالة الإشعارات', 'آخر تفاعل']]);
    sheet.getRange(1, 1, 1, 5).setFontWeight('bold').setBackground('#0E2A47').setFontColor('#FFFFFF');
    sheet.setFrozenRows(1);
  }
  var nowStr = new Date().toISOString();
  var lastRow = sheet.getLastRow();
  var finalStatus = statusLabel || 'مفعّل';
  var updated = false;
  if (lastRow >= 2) {
    var existing = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
    for (var i = 0; i < existing.length; i++) {
      if (String(existing[i][0]) === cidStr) {
        finalStatus = statusLabel || String(existing[i][3] || 'مفعّل');
        sheet.getRange(i + 2, 2, 1, 4).setValues([[displayName || existing[i][1] || '', username || existing[i][2] || '', finalStatus, nowStr]]);
        updated = true;
        break;
      }
    }
  }
  if (!updated) {
    sheet.appendRow([cidStr, displayName || '', username || '', finalStatus, nowStr]);
  }
  // تحديث كاش المشتركين فوراً بدون الحاجة لفتح الشيت مرة أخرى
  var currentIds = getAllTelegramChatIds_(false);
  var idx = currentIds.indexOf(cidStr);
  if (finalStatus === 'موقوف') {
    if (idx >= 0) currentIds.splice(idx, 1);
  } else {
    if (idx < 0) currentIds.push(cidStr);
  }
  saveBotSubsCache_(currentIds);
  return finalStatus;
}

function saveBotLiteCache_(members, attendanceCount) {
  try {
    var compact = [];
    for (var i = 0; i < members.length; i++) {
      var m = members[i];
      if (!m || !m.fullName) continue;
      compact.push([
        String(m.fullName || ''),
        String(m.phone || ''),
        String(m.birthDate || ''),
        m.gender === 'female' ? 'f' : 'm',
        String(m.stage || '')
      ]);
    }
    var payload = JSON.stringify({ m: compact, ac: Number(attendanceCount) || 0 });
    if (payload.length < 95000) {
      CacheService.getScriptCache().put(BOT_LITE_CACHE_KEY, payload, CACHE_TTL_SEC);
    }
  } catch (e) {}
}

function readBotLiteCache_() {
  try {
    var raw = CacheService.getScriptCache().get(BOT_LITE_CACHE_KEY);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.m)) return null;
    var members = [];
    for (var i = 0; i < parsed.m.length; i++) {
      var row = parsed.m[i];
      members.push({
        fullName: row[0] || '',
        phone: row[1] || '',
        birthDate: row[2] || '',
        gender: row[3] === 'f' ? 'female' : 'male',
        stage: row[4] || ''
      });
    }
    return { members: members, attendanceCount: Number(parsed.ac) || 0 };
  } catch (e) {
    return null;
  }
}

function loadLiveMembersForBot_(forceRefresh) {
  // 1) قراءة فائقة السرعة (<15ms) من كاش البوت الخفيف بدون فتح الشيت أبداً
  if (!forceRefresh) {
    var lite = readBotLiteCache_();
    if (lite) return lite;
  }
  // 2) قراءة من الكاش العام أو _AppStateJSON ثم تخزين نسخة خفيفة في كاش البوت
  var raw = readFastCache_();
  if (!raw) {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    raw = readChunkedState_(ss);
  }
  if (raw) {
    try {
      var parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.members)) {
        var attCount = Array.isArray(parsed.attendanceRecords) ? parsed.attendanceRecords.length : 0;
        saveBotLiteCache_(parsed.members, attCount);
        return { members: parsed.members, attendanceCount: attCount };
      }
    } catch (e) {}
  }
  // 3) قراءة احتياطية مباشرة من ورقة «قاعدة البيانات»
  var ss2 = SpreadsheetApp.getActiveSpreadsheet();
  var dbSheet = ss2.getSheetByName('قاعدة البيانات');
  var fallbackMembers = [];
  if (dbSheet && dbSheet.getLastRow() >= 2) {
    var vals = dbSheet.getRange(2, 1, dbSheet.getLastRow() - 1, 6).getValues();
    for (var i = 0; i < vals.length; i++) {
      var name = String(vals[i][1] || '').trim();
      if (!name) continue;
      var sector = String(vals[i][4] || '').trim();
      fallbackMembers.push({
        id: String(vals[i][0] || ('row-' + i)),
        fullName: name,
        phone: String(vals[i][2] || '').trim(),
        birthDate: String(vals[i][3] || '').trim(),
        gender: sector.indexOf('شابات') >= 0 || sector.indexOf('أنثى') >= 0 ? 'female' : 'male',
        stage: String(vals[i][5] || '').trim()
      });
    }
  }
  saveBotLiteCache_(fallbackMembers, 0);
  return { members: fallbackMembers, attendanceCount: 0 };
}

function buildBotMainKeyboard_() {
  return {
    keyboard: [
      [{ text: '📋 عرض كل الأسماء' }, { text: '📊 إحصائيات قاعدة البيانات' }],
      [{ text: '👨 قطاع الشباب' }, { text: '👩 قطاع الشابات' }],
      [{ text: '🔔 تفعيل/إيقاف الإشعارات' }]
    ],
    resize_keyboard: true,
    is_persistent: true
  };
}

// إرسال جميع الأسماء (مقسّمة تلقائياً لأجزاء <= 3700 حرف) دفعة واحدة مرتبة بدون الحاجة للضغط على «التالي» وبدون تكرار
function sendAllMembersInOneBurst_(chatId, allMembers, filterGender) {
  var filtered = [];
  for (var i = 0; i < allMembers.length; i++) {
    var m = allMembers[i];
    if (filterGender === 'male' && m.gender !== 'male') continue;
    if (filterGender === 'female' && m.gender !== 'female') continue;
    filtered.push(m);
  }
  filtered.sort(function (a, b) {
    return String(a.fullName || '').localeCompare(String(b.fullName || ''), 'ar');
  });

  var title =
    filterGender === 'male'
      ? '👨 قائمة قطاع الشباب'
      : filterGender === 'female'
      ? '👩 قائمة قطاع الشابات'
      : '📋 جميع أسماء قاعدة البيانات';

  if (filtered.length === 0) {
    var emptyRes = tgApi_('sendMessage', {
      chat_id: chatId,
      text: title + '\\n\\nلا توجد أسماء مسجلة حالياً.',
      reply_markup: buildBotMainKeyboard_()
    });
    return { ok: !!(emptyRes && emptyRes.ok), parts: 1, err: emptyRes && emptyRes.ok ? '' : JSON.stringify(emptyRes || 'null') };
  }

  var MAX_CHUNK_CHARS = 3650;
  var chunks = [];
  var currentLines = [];
  var currentLen = 0;

  for (var idx = 0; idx < filtered.length; idx++) {
    var item = filtered[idx];
    var phoneStr = item.phone && item.phone !== '—' ? ' · ' + item.phone : '';
    var line = (idx + 1) + '. ' + item.fullName + phoneStr;
    if (currentLines.length > 0 && currentLen + line.length + 1 > MAX_CHUNK_CHARS) {
      chunks.push(currentLines);
      currentLines = [];
      currentLen = 0;
    }
    currentLines.push(line);
    currentLen += line.length + 1;
  }
  if (currentLines.length > 0) chunks.push(currentLines);

  var totalParts = chunks.length;
  for (var p = 0; p < totalParts; p++) {
    var header =
      totalParts === 1
        ? title + ' (' + filtered.length + ' مخدوم)'
        : title + ' (' + filtered.length + ' مخدوم) — جزء ' + (p + 1) + ' من ' + totalParts;
    var bodyLines = [header, '━━━━━━━━━━━━━━'].concat(chunks[p]);
    if (p === totalParts - 1) {
      bodyLines.push('━━━━━━━━━━━━━━');
      bodyLines.push('🔍 للبحث عن مخدوم معين اكتب اسمه أو رقم تليفونه مباشرة.');
    }
    var payload = {
      chat_id: chatId,
      text: bodyLines.join('\\n')
    };
    if (p === totalParts - 1) {
      payload.reply_markup = buildBotMainKeyboard_();
    }
    var sendRes = tgApi_('sendMessage', payload);
    if (!sendRes || sendRes.ok === false) {
      return { ok: false, parts: p, err: JSON.stringify(sendRes || 'null') };
    }
    if (p < totalParts - 1) {
      try { Utilities.sleep(120); } catch (eSlp) {}
    }
  }
  return { ok: true, parts: totalParts, err: '' };
}

function sendStatsMessage_(chatId, live) {
  var males = 0;
  var females = 0;
  for (var s = 0; s < live.members.length; s++) {
    if (live.members[s].gender === 'female') females++;
    else males++;
  }
  var res = tgApi_('sendMessage', {
    chat_id: chatId,
    text:
      '📊 إحصائيات قاعدة بيانات الأسرة\\n' +
      '━━━━━━━━━━━━━━\\n' +
      '👥 إجمالي المخدومين: ' + live.members.length + '\\n' +
      '👨 قطاع الشباب: ' + males + '\\n' +
      '👩 قطاع الشابات: ' + females + '\\n' +
      '📝 إجمالي سجلات الحضور: ' + (live.attendanceCount || 0),
    reply_markup: buildBotMainKeyboard_()
  });
  return { ok: !!(res && res.ok), err: res && res.ok ? '' : JSON.stringify(res || 'null') };
}

function recordBotTrace_(entry) {
  try {
    var cache = CacheService.getScriptCache();
    var list = [];
    var prev = cache.get(BOT_TRACE_CACHE_KEY);
    if (prev) {
      var parsed = JSON.parse(prev);
      if (Array.isArray(parsed)) list = parsed;
    }
    list.push({
      at: new Date().toISOString(),
      kind: String(entry.kind || ''),
      input: String(entry.input || '').slice(0, 40),
      matched: String(entry.matched || ''),
      ok: !!entry.ok,
      err: String(entry.err || '').slice(0, 140)
    });
    if (list.length > 8) list = list.slice(list.length - 8);
    cache.put(BOT_TRACE_CACHE_KEY, JSON.stringify(list), CACHE_TTL_SEC);
  } catch (e) {}
}

function readBotTrace_() {
  try {
    var raw = CacheService.getScriptCache().get(BOT_TRACE_CACHE_KEY);
    if (!raw) return [];
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

// اختبار فوري للأزرار الأربعة على بياناتك الحقيقية من محرر Apps Script
function testAllBotButtonsNow() {
  var token = getTelegramToken_();
  if (!token) throw new Error('لا يوجد TELEGRAM_BOT_TOKEN');
  var live = loadLiveMembersForBot_(true);
  var chatIds = getAllTelegramChatIds_(true);
  Logger.log('Version: ' + BOT_SCRIPT_VERSION + ' | Members: ' + live.members.length + ' | Subscribers: ' + chatIds.length);
  if (chatIds.length === 0) {
    throw new Error('اضغط /start في البوت أولاً ليتم تسجيل Chat ID الخاص بك');
  }
  var cid = chatIds[0];
  var r1 = sendStatsMessage_(cid, live);
  var r2 = sendAllMembersInOneBurst_(cid, live.members, 'all');
  var r3 = sendAllMembersInOneBurst_(cid, live.members, 'male');
  var r4 = sendAllMembersInOneBurst_(cid, live.members, 'female');
  var summary = { stats: r1, all: r2, boys: r3, girls: r4 };
  Logger.log('Live button test results: ' + JSON.stringify(summary));
  return summary;
}

// منع نهائي 100% لتكرار أي رسالة أو ضغطة زر عند إعادة إرسال Telegram لنفس الـ update_id
function claimTelegramUpdateOnce_(update) {
  try {
    var cache = CacheService.getScriptCache();
    var keys = [];
    if (update && update.update_id !== undefined) {
      keys.push('tg_u_' + String(update.update_id));
    }
    if (update && update.callback_query && update.callback_query.id) {
      keys.push('tg_cb_' + String(update.callback_query.id));
    }
    if (update && update.message && update.message.chat && update.message.message_id !== undefined) {
      keys.push('tg_m_' + String(update.message.chat.id) + '_' + String(update.message.message_id));
    }
    if (keys.length === 0) return true;
    var existing = cache.getAll(keys);
    for (var i = 0; i < keys.length; i++) {
      if (existing[keys[i]]) return false;
    }
    var toStore = {};
    for (var j = 0; j < keys.length; j++) {
      toStore[keys[j]] = '1';
    }
    cache.putAll(toStore, 21600);
    return true;
  } catch (e) {
    return true;
  }
}

function handleTelegramUpdate_(update) {
  if (!getTelegramToken_()) {
    recordBotTrace_({ kind: 'error', input: '', matched: 'no_token', ok: false, err: 'TELEGRAM_BOT_TOKEN missing' });
    return { ok: true, skipped: 'no_token' };
  }

  // 0) منع التكرار القاطع قبل أي معالجة (يمنع إعادة إرسال Telegram فقط ولا يمنع ضغطات المستخدم الحقيقية أبداً)
  if (!claimTelegramUpdateOnce_(update)) {
    return { ok: true, deduped: true };
  }

  // 0.5) تسجيل تلقائي لأي قناة تليجرام أو مجموعة بمجرد إضافة البوت كأدمن أو نشر رسالة فيها
  if (update.my_chat_member && update.my_chat_member.chat) {
    var mcm = update.my_chat_member;
    var mcmChat = mcm.chat;
    var mcmStatus = mcm.new_chat_member ? String(mcm.new_chat_member.status || '') : '';
    var mcmTitle = String(mcmChat.title || mcmChat.first_name || mcmChat.username || 'قناة/مجموعة');
    var mcmUser = mcmChat.username ? '@' + mcmChat.username : '';
    if (mcmStatus === 'administrator' || mcmStatus === 'member' || mcmStatus === 'creator') {
      upsertTelegramSubscriber_(mcmChat.id, mcmTitle, mcmUser, 'مفعّل', false);
      recordBotTrace_({ kind: 'channel', input: String(mcmChat.id), matched: 'my_chat_member_active', ok: true, err: '' });
      if (mcmChat.type === 'channel' || mcmChat.type === 'supergroup' || mcmChat.type === 'group') {
        try {
          tgApi_('sendMessage', {
            chat_id: mcmChat.id,
            text: '✅ تم ربط هذه القناة/المجموعة بإشعارات أسرة القديس أغسطينوس بنجاح!\\nستصل هنا تلقائياً بيانات كل مخدوم جديد يُضاف من الموقع.'
          });
        } catch (eWelcomeCh) {}
      }
    } else if (mcmStatus === 'left' || mcmStatus === 'kicked') {
      upsertTelegramSubscriber_(mcmChat.id, mcmTitle, mcmUser, 'موقوف', false);
      recordBotTrace_({ kind: 'channel', input: String(mcmChat.id), matched: 'my_chat_member_removed', ok: true, err: '' });
    }
    return { ok: true };
  }

  if (update.channel_post && update.channel_post.chat) {
    var cpChat = update.channel_post.chat;
    var cpTitle = String(cpChat.title || cpChat.username || 'قناة تليجرام');
    var cpUser = cpChat.username ? '@' + cpChat.username : '';
    var cpText = String(update.channel_post.text || '').trim().toLowerCase();
    if (cpText === '/stop') {
      upsertTelegramSubscriber_(cpChat.id, cpTitle, cpUser, 'موقوف', false);
    } else {
      upsertTelegramSubscriber_(cpChat.id, cpTitle, cpUser, 'مفعّل', true);
    }
    recordBotTrace_({ kind: 'channel', input: String(cpChat.id), matched: 'channel_post', ok: true, err: '' });
    return { ok: true };
  }

  // 1) الأزرار المدمجة (Inline Callback — تدعم كل الأزرار الحالية والقديمة cmd:* و page:*)
  if (update.callback_query) {
    var cb = update.callback_query;
    try {
      tgApi_('answerCallbackQuery', { callback_query_id: cb.id });
    } catch (eCb) {}

    var cbChatId = cb.message && cb.message.chat ? cb.message.chat.id : null;
    var cbData = String(cb.data || '');
    if (!cbChatId || cbData === 'noop') return { ok: true };

    var cbFromName = ((cb.from && cb.from.first_name) || '') + ' ' + ((cb.from && cb.from.last_name) || '');
    cbFromName = cbFromName.trim();
    var cbUsername = (cb.from && cb.from.username) ? '@' + cb.from.username : '';

    var liveCb = loadLiveMembersForBot_(false);
    if (cbData === 'cmd:stats') {
      var cbSt = sendStatsMessage_(cbChatId, liveCb);
      recordBotTrace_({ kind: 'cb', input: cbData, matched: 'stats', ok: cbSt.ok, err: cbSt.err });
    } else if (cbData === 'cmd:toggle_notify') {
      var idsCb = getAllTelegramChatIds_(false);
      var isOnCb = idsCb.indexOf(String(cbChatId)) >= 0;
      var nextCbStatus = isOnCb ? 'موقوف' : 'مفعّل';
      upsertTelegramSubscriber_(cbChatId, cbFromName, cbUsername, nextCbStatus, false);
      var cbNotRes = tgApi_('sendMessage', {
        chat_id: cbChatId,
        text:
          nextCbStatus === 'مفعّل'
            ? '🔔 تم تفعيل إشعارات المخدومين الجدد لهذا الحساب بنجاح.'
            : '🔕 تم إيقاف إشعارات المخدومين الجدد لهذا الحساب (يمكنك إعادة تفعيلها في أي وقت).',
        reply_markup: buildBotMainKeyboard_()
      });
      recordBotTrace_({ kind: 'cb', input: cbData, matched: 'notify', ok: !!(cbNotRes && cbNotRes.ok), err: cbNotRes && cbNotRes.ok ? '' : JSON.stringify(cbNotRes || '') });
    } else if (cbData.indexOf('cmd:') === 0) {
      var gCmd = cbData === 'cmd:male' ? 'male' : cbData === 'cmd:female' ? 'female' : 'all';
      var cbListRes = sendAllMembersInOneBurst_(cbChatId, liveCb.members, gCmd);
      recordBotTrace_({ kind: 'cb', input: cbData, matched: 'list_' + gCmd, ok: cbListRes.ok, err: cbListRes.err });
    } else if (cbData.indexOf('page:') === 0) {
      var pParts = cbData.split(':');
      var gLegacy = pParts[1] === 'male' ? 'male' : pParts[1] === 'female' ? 'female' : 'all';
      var cbPageRes = sendAllMembersInOneBurst_(cbChatId, liveCb.members, gLegacy);
      recordBotTrace_({ kind: 'cb', input: cbData, matched: 'page_' + gLegacy, ok: cbPageRes.ok, err: cbPageRes.err });
    }
    return { ok: true };
  }

  // 2) الرسائل النصية والأوامر وأزرار لوحة المفاتيح
  var msg = update.message;
  if (!msg || !msg.chat) return { ok: true };

  var chatId = msg.chat.id;
  var text = String(msg.text || '').trim();
  var fromName = ((msg.from && msg.from.first_name) || '') + ' ' + ((msg.from && msg.from.last_name) || '');
  fromName = fromName.trim();
  var username = (msg.from && msg.from.username) ? '@' + msg.from.username : '';

  var lowerText = text.toLowerCase();
  var firstToken = lowerText.split(/\\s+/)[0] || '';
  var cleanCmd = firstToken.split('@')[0];
  var normBtn = normalizeArabicServer_(text);

  var isStartOrMenu =
    !text ||
    cleanCmd === '/start' ||
    cleanCmd === 'start' ||
    cleanCmd === '/menu' ||
    cleanCmd === 'menu' ||
    cleanCmd === '/help' ||
    normBtn === 'ابدا' ||
    normBtn === 'بدء' ||
    normBtn === 'البدايه' ||
    normBtn === 'القائمه' ||
    normBtn === 'القائمه الرئيسيه' ||
    normBtn === 'الرئيسيه';

  if (isStartOrMenu) {
    upsertTelegramSubscriber_(chatId, fromName, username, 'مفعّل', true);
    var loadedStart = loadLiveMembersForBot_(false);
    var stRes = tgApi_('sendMessage', {
      chat_id: chatId,
      text:
        'أهلاً بك في بوت أسرة القديس أغسطينوس للشباب الجامعي والخريجين ✝️\\n' +
        '━━━━━━━━━━━━━━\\n' +
        '✅ تم تفعيل الإشعارات التلقائية لحسابك بنجاح.\\n' +
        'سيصلك إشعار فوري ببيانات أي مخدوم جديد يُضاف من الموقع.\\n\\n' +
        '📋 إجمالي المخدومين حالياً: ' + loadedStart.members.length + '\\n' +
        'اضغط على أي زر بالأسفل (سيتم عرض كل الأسماء دفعة واحدة بدون تكرار) أو اكتب أي اسم أو رقم تليفون للبحث:',
      reply_markup: buildBotMainKeyboard_()
    });
    recordBotTrace_({ kind: 'msg', input: text, matched: 'start', ok: !!(stRes && stRes.ok), err: stRes && stRes.ok ? '' : JSON.stringify(stRes || '') });
    return { ok: true };
  }

  var isNotifyCmd =
    cleanCmd === '/stop' ||
    cleanCmd === '/notify' ||
    normBtn.indexOf('تفعيل/ايقاف الاشعارات') >= 0 ||
    normBtn.indexOf('تفعيل / ايقاف الاشعارات') >= 0 ||
    normBtn.indexOf('الاشعارات') >= 0;

  if (isNotifyCmd) {
    var idsNow = getAllTelegramChatIds_(false);
    var currentlyOn = idsNow.indexOf(String(chatId)) >= 0;
    var targetStatus =
      cleanCmd === '/stop' || normBtn.indexOf('ايقاف') >= 0 && normBtn.indexOf('تفعيل') < 0
        ? 'موقوف'
        : cleanCmd === '/notify' || normBtn.indexOf('تفعيل') >= 0 && normBtn.indexOf('ايقاف') < 0
        ? 'مفعّل'
        : currentlyOn
        ? 'موقوف'
        : 'مفعّل';
    upsertTelegramSubscriber_(chatId, fromName, username, targetStatus, false);
    var notRes = tgApi_('sendMessage', {
      chat_id: chatId,
      text:
        targetStatus === 'مفعّل'
          ? '🔔 تم تفعيل إشعارات المخدومين الجدد لهذا الحساب بنجاح.'
          : '🔕 تم إيقاف إشعارات المخدومين الجدد لهذا الحساب (يمكنك إعادة تفعيلها في أي وقت).',
      reply_markup: buildBotMainKeyboard_()
    });
    recordBotTrace_({ kind: 'msg', input: text, matched: 'notify', ok: !!(notRes && notRes.ok), err: notRes && notRes.ok ? '' : JSON.stringify(notRes || '') });
    return { ok: true };
  }

  var live = loadLiveMembersForBot_(false);

  if (
    cleanCmd === '/stats' ||
    normBtn.indexOf('احصائيات') >= 0 ||
    normBtn.indexOf('الاحصائيات') >= 0
  ) {
    var rStats = sendStatsMessage_(chatId, live);
    recordBotTrace_({ kind: 'msg', input: text, matched: 'stats', ok: rStats.ok, err: rStats.err });
    return { ok: true };
  }

  if (
    cleanCmd === '/list' ||
    cleanCmd === '/all' ||
    normBtn.indexOf('عرض كل الاسماء') >= 0 ||
    normBtn.indexOf('عرض الاسماء') >= 0 ||
    normBtn.indexOf('كل الاسماء') >= 0 ||
    normBtn === 'الاسماء'
  ) {
    var rAll = sendAllMembersInOneBurst_(chatId, live.members, 'all');
    recordBotTrace_({ kind: 'msg', input: text, matched: 'list_all', ok: rAll.ok, err: rAll.err });
    return { ok: true };
  }

  if (
    cleanCmd === '/boys' ||
    cleanCmd === '/male' ||
    normBtn.indexOf('قطاع الشباب') >= 0 ||
    normBtn === 'الشباب' ||
    normBtn === 'شباب'
  ) {
    var rMale = sendAllMembersInOneBurst_(chatId, live.members, 'male');
    recordBotTrace_({ kind: 'msg', input: text, matched: 'list_male', ok: rMale.ok, err: rMale.err });
    return { ok: true };
  }

  if (
    cleanCmd === '/girls' ||
    cleanCmd === '/female' ||
    normBtn.indexOf('قطاع الشابات') >= 0 ||
    normBtn === 'الشابات' ||
    normBtn === 'شابات'
  ) {
    var rFem = sendAllMembersInOneBurst_(chatId, live.members, 'female');
    recordBotTrace_({ kind: 'msg', input: text, matched: 'list_female', ok: rFem.ok, err: rFem.err });
    return { ok: true };
  }

  // بحث فوري بالاسم أو رقم التليفون
  var qNorm = normalizeArabicServer_(text);
  var qDigits = text.replace(/\\D/g, '');
  var matches = [];
  for (var k = 0; k < live.members.length; k++) {
    var mem = live.members[k];
    var nameHit = qNorm && normalizeArabicServer_(mem.fullName).indexOf(qNorm) >= 0;
    var phoneDigits = String(mem.phone || '').replace(/\\D/g, '');
    var phoneHit = qDigits.length >= 4 && phoneDigits.indexOf(qDigits) >= 0;
    if (nameHit || phoneHit) {
      matches.push(mem);
    }
  }

  if (matches.length === 0) {
    tgApi_('sendMessage', {
      chat_id: chatId,
      text: 'لم يتم العثور على مخدوم مطابق لـ «' + text + '».\\nجرب كتابة جزء من الاسم أو رقم التليفون، أو اضغط على أحد الأزرار بالأسفل:',
      reply_markup: buildBotMainKeyboard_()
    });
    return { ok: true };
  }

  var maxShow = Math.min(matches.length, 12);
  var out = ['🔍 نتائج البحث (' + matches.length + ' نتيجة):', '━━━━━━━━━━━━━━'];
  for (var mIdx = 0; mIdx < maxShow; mIdx++) {
    var it = matches[mIdx];
    var ageVal = calcAgeServer_(it.birthDate);
    var ageLine = ageVal !== null ? ageVal + ' سنة (' + it.birthDate + ')' : (it.birthDate || 'غير مسجل');
    out.push(
      '👤 ' + it.fullName + '\\n' +
      '📞 التليفون: ' + (it.phone || 'غير مسجل') + '\\n' +
      '🎂 العمر: ' + ageLine + '\\n' +
      '⚧ الجنس: ' + (it.gender === 'female' ? 'أنثى (شابات)' : 'ذكر (شباب)') +
      (it.stage ? '\\n🎓 المرحلة: ' + it.stage : '')
    );
    if (mIdx < maxShow - 1) out.push('──────────');
  }
  if (matches.length > maxShow) {
    out.push('━━━━━━━━━━━━━━\\nيوجد ' + (matches.length - maxShow) + ' نتائج إضافية — اكتب اسماً أكثر تحديداً.');
  }
  tgApi_('sendMessage', {
    chat_id: chatId,
    text: out.join('\\n'),
    reply_markup: buildBotMainKeyboard_()
  });
  return { ok: true };
}

function sendAutoTelegram_(message) {
  if (!getTelegramToken_()) return { sent: 0, attempted: 0, errors: ['missing_token'] };
  var chatIds = getAllTelegramChatIds_(false);
  if (chatIds.length === 0) {
    chatIds = getAllTelegramChatIds_(true);
  }
  if (chatIds.length === 0) return { sent: 0, attempted: 0, errors: ['no_subscribers'] };
  var sent = 0;
  var errors = [];
  for (var i = 0; i < chatIds.length; i++) {
    try {
      var res = tgApi_('sendMessage', {
        chat_id: chatIds[i],
        text: message
      });
      if (res && res.ok) {
        sent++;
      } else {
        errors.push('tg:' + chatIds[i] + ':' + JSON.stringify(res));
      }
    } catch (e) {
      errors.push('tg:' + chatIds[i] + ':' + String(e));
    }
  }
  return { sent: sent, attempted: chatIds.length, errors: errors };
}

function resolveGreenApiBaseUrls_(idInstance) {
  var gCfg = getGreenApiConfig_();
  var custom = String(gCfg.apiUrl || '').trim().replace(/\\/+$/, '');
  if (custom) return [custom];
  var cleanId = String(idInstance || '').replace(/\\D/g, '');
  var urls = [];
  if (cleanId.length >= 4) {
    urls.push('https://' + cleanId.slice(0, 4) + '.api.greenapi.com');
  }
  urls.push('https://api.green-api.com');
  return urls;
}

function formatGreenApiChatId_(recipient) {
  var raw = String(recipient || '').trim();
  if (!raw) return '';
  if (raw.indexOf('@') !== -1) return raw;
  // تحويل الأرقام العربية إلى إنجليزية إن وُجدت
  raw = raw
    .replace(/[\\u0660-\\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
    .replace(/[\\u06F0-\\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
  var digits = raw.replace(/\\D/g, '');
  if (!digits) return '';
  if (digits.indexOf('00') === 0) digits = digits.slice(2);
  // رقم مصري محلي يبدأ بـ 01 (11 رقم) -> 201...
  if (digits.length === 11 && digits.indexOf('01') === 0) {
    digits = '2' + digits;
  } else if (digits.length === 10 && digits.indexOf('1') === 0) {
    digits = '20' + digits;
  } else if (digits.length === 10 && (digits.indexOf('09') === 0 || digits.indexOf('01') === 0)) {
    // رقم سوداني محلي يبدأ بـ 09 أو 01 (10 أرقام) -> 249...
    digits = '249' + digits.slice(1);
  }
  return digits.length >= 8 ? digits + '@c.us' : '';
}

function sendSingleGreenApiMessage_(chatId, message) {
  var gCfg = getGreenApiConfig_();
  var idInst = gCfg.idInstance;
  var tokenInst = gCfg.tokenInstance;
  if (!idInst || !tokenInst || !chatId || !message) {
    return { ok: false, error: 'missing_config_or_chatId' };
  }
  var baseUrls = resolveGreenApiBaseUrls_(idInst);
  var lastErr = '';
  for (var u = 0; u < baseUrls.length; u++) {
    try {
      var endpoint =
        baseUrls[u] +
        '/waInstance' +
        encodeURIComponent(idInst) +
        '/sendMessage/' +
        encodeURIComponent(tokenInst);
      var res = UrlFetchApp.fetch(endpoint, {
        method: 'post',
        contentType: 'application/json',
        muteHttpExceptions: true,
        payload: JSON.stringify({
          chatId: chatId,
          message: message
        })
      });
      var code = res.getResponseCode();
      if (code >= 200 && code < 300) {
        return { ok: true, error: '' };
      }
      lastErr = 'HTTP ' + code + ' ' + String(res.getContentText() || '').slice(0, 120);
    } catch (errG) {
      lastErr = String(errG);
    }
  }
  return { ok: false, error: lastErr };
}

function sendViaGreenApi_(message) {
  var gCfg = getGreenApiConfig_();
  if (!gCfg.idInstance || !gCfg.tokenInstance) {
    return { sent: 0, configured: false, provider: 'none', errors: [] };
  }

  var sentCount = 0;
  var errors = [];
  var recipients = getWhatsAppRecipients_();

  for (var i = 0; i < recipients.length; i++) {
    var chatId = formatGreenApiChatId_(recipients[i]);
    if (!chatId) continue;
    var r = sendSingleGreenApiMessage_(chatId, message);
    if (r.ok) sentCount++;
    else errors.push('greenapi:' + chatId + ':' + r.error);
  }
  return { sent: sentCount, configured: true, provider: 'greenapi', errors: errors };
}

function buildNewMemberWelcomeMessage_(memberName) {
  var cleanName = String(memberName || '').trim() || 'صديقنا';
  var groupLink = getFamilyGroupLink_();
  var baseMsg =
    'أهلاً بيك يا ' +
    cleanName +
    ' معانا في أسرة القديس أغسطينوس، لو حابب تدخل القروب وتكون معانا ادخل من اللينك ده';
  return groupLink ? baseMsg + ':\\n' + groupLink : baseMsg;
}

function sendWelcomeToNewMemberViaGreenApi_(memberName, memberPhone) {
  if (!SEND_WELCOME_TO_NEW_MEMBER) return { sent: false, skipped: 'disabled' };
  var gCfg = getGreenApiConfig_();
  if (!gCfg.idInstance || !gCfg.tokenInstance) return { sent: false, skipped: 'missing_greenapi_config' };

  var chatId = formatGreenApiChatId_(memberPhone);
  if (!chatId) return { sent: false, skipped: 'invalid_member_phone' };

  var welcomeText = buildNewMemberWelcomeMessage_(memberName);
  var res = sendSingleGreenApiMessage_(chatId, welcomeText);
  return {
    sent: res.ok,
    chatId: chatId,
    error: res.error || ''
  };
}

// شغّل هذه الدالة من زر Run لتجربة إرسال رسالة واتساب فورية عبر GREEN-API والتأكد من نجاح الربط
function testWhatsAppGreenApi() {
  var res = sendViaGreenApi_('✅ تجربة ناجحة: تم ربط إشعارات أسرة القديس أغسطينوس مع واتساب عبر GREEN-API بنجاح!');
  Logger.log(JSON.stringify(res));
  if (res.sent === 0) {
    throw new Error('لم يتم الإرسال — تحقق من idInstance و apiTokenInstance: ' + res.errors.join(' | '));
  }
  return res;
}

function sendAutoWhatsApp_(message) {
  var sentCount = 0;
  var errors = [];
  var gCfg = getGreenApiConfig_();

  if (gCfg.idInstance && gCfg.tokenInstance) {
    return sendViaGreenApi_(message);
  }

  var uCfg = getUltraMsgConfig_();
  if (uCfg.instanceId && uCfg.token) {
    var recipients = getWhatsAppRecipients_();
    for (var i = 0; i < recipients.length; i++) {
      try {
        var url = 'https://api.ultramsg.com/' + encodeURIComponent(uCfg.instanceId) + '/messages/chat';
        var res = UrlFetchApp.fetch(url, {
          method: 'post',
          muteHttpExceptions: true,
          payload: {
            token: uCfg.token,
            to: '+' + String(recipients[i]).replace(/\\D/g, ''),
            body: message
          }
        });
        if (res.getResponseCode() >= 200 && res.getResponseCode() < 300) sentCount++;
        else errors.push('wa:' + recipients[i] + ':HTTP ' + res.getResponseCode());
      } catch (err1) {
        errors.push('wa:' + recipients[i] + ':' + String(err1));
      }
    }
    return { sent: sentCount, configured: true, provider: 'ultramsg', errors: errors };
  }

  var cbTargets = getCallMeBotTargets_();
  if (cbTargets.length > 0) {
    for (var j = 0; j < cbTargets.length; j++) {
      var target = cbTargets[j];
      try {
        var cbUrl =
          'https://api.callmebot.com/whatsapp.php?phone=' +
          encodeURIComponent(target.phone) +
          '&text=' +
          encodeURIComponent(message) +
          '&apikey=' +
          encodeURIComponent(target.apikey);
        var cbRes = UrlFetchApp.fetch(cbUrl, { muteHttpExceptions: true });
        if (cbRes.getResponseCode() >= 200 && cbRes.getResponseCode() < 300) sentCount++;
        else errors.push('wa:' + target.phone + ':HTTP ' + cbRes.getResponseCode());
      } catch (err2) {
        errors.push('wa:' + target.phone + ':' + String(err2));
      }
    }
    return { sent: sentCount, configured: true, provider: 'callmebot', errors: errors };
  }

  return { sent: 0, configured: false, provider: 'none', errors: [] };
}

function sendAutoNotifications_(message) {
  var text = String(message || '').trim();
  if (!text) {
    return {
      ok: false,
      autoSent: false,
      sentCount: 0,
      telegramSent: 0,
      whatsappSent: 0,
      whatsappConfigured: getWhatsAppProviderInfo_().configured,
      whatsappProvider: getWhatsAppProviderInfo_().provider,
      errors: ['empty_message']
    };
  }
  var tg = sendAutoTelegram_(text);
  var wa = sendAutoWhatsApp_(text);
  var provider =
    tg.sent > 0 && wa.sent > 0
      ? 'telegram+whatsapp'
      : tg.sent > 0
      ? 'telegram'
      : wa.sent > 0
      ? 'whatsapp'
      : 'none';
  return {
    ok: true,
    provider: provider,
    autoSent: tg.sent > 0 || wa.sent > 0,
    telegramSent: tg.sent,
    telegramAttempted: tg.attempted || 0,
    whatsappSent: wa.sent,
    whatsappConfigured: Boolean(wa.configured),
    whatsappProvider: wa.provider || 'none',
    sentCount: tg.sent + wa.sent,
    errors: tg.errors.concat(wa.errors)
  };
}

function getOrCreateSheet_(ss, name) {
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function saveFastCache_(rawJson, lastUpdated) {
  var cache = CacheService.getScriptCache();
  var ts = String(lastUpdated || Date.now());
  try {
    var count = Math.ceil(rawJson.length / CACHE_CHUNK_SIZE);
    var map = {};
    map[CACHE_PREFIX + 'lastUpdated'] = ts;
    map[CACHE_PREFIX + 'dataTs'] = ts;
    map[CACHE_PREFIX + 'count'] = String(count);
    for (var i = 0; i < count; i++) {
      map[CACHE_PREFIX + 'c_' + i] = rawJson.substring(
        i * CACHE_CHUNK_SIZE,
        (i + 1) * CACHE_CHUNK_SIZE
      );
    }
    cache.putAll(map, CACHE_TTL_SEC);
  } catch (e) {
    // عند أي فشل في حفظ أجزاء الكاش، امسح dataTs و count فوراً حتى لا تُقرأ نسخة قديمة أبداً!
    try {
      cache.removeAll([CACHE_PREFIX + 'count', CACHE_PREFIX + 'dataTs']);
    } catch (eClear) {}
    try {
      cache.put(CACHE_PREFIX + 'lastUpdated', ts, CACHE_TTL_SEC);
    } catch (e2) {}
  }
}

function readFastLastUpdated_() {
  try {
    var ts = CacheService.getScriptCache().get(CACHE_PREFIX + 'lastUpdated');
    return ts ? String(ts) : null;
  } catch (e) {
    return null;
  }
}

function readFastCache_() {
  try {
    var cache = CacheService.getScriptCache();
    var meta = cache.getAll([
      CACHE_PREFIX + 'lastUpdated',
      CACHE_PREFIX + 'dataTs',
      CACHE_PREFIX + 'count'
    ]);
    var lastUpdated = meta[CACHE_PREFIX + 'lastUpdated'];
    var dataTs = meta[CACHE_PREFIX + 'dataTs'];
    var countStr = meta[CACHE_PREFIX + 'count'];
    if (!dataTs || !countStr) return null;
    if (lastUpdated && String(dataTs) !== String(lastUpdated)) return null;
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
  var prevLastRow = sheet.getLastRow();
  var prevLastCol = Math.max(sheet.getLastColumn(), headers.length);
  sheet.setRightToLeft(true);
  var allRows = [headers].concat(rows);
  sheet.getRange(1, 1, allRows.length, headers.length).setValues(allRows);
  if (prevLastRow > allRows.length) {
    sheet.getRange(allRows.length + 1, 1, prevLastRow - allRows.length, prevLastCol).clearContent();
  }
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#0E2A47').setFontColor('#FFFFFF');
  sheet.setFrozenRows(1);
}

function saveChunkedState_(ss, data, rawJson, lastUpdated) {
  var sheet = getOrCreateSheet_(ss, STATE_SHEET);
  sheet.clearContents();
  var raw = rawJson || JSON.stringify(data);
  var ts = String(lastUpdated || data.lastUpdated || Date.now());
  var rows = [['ChunkIndex', 'LastUpdated', 'SyncedAtEgypt', 'PayloadChunk']];
  for (var i = 0; i < raw.length; i += CHUNK_SIZE) {
    rows.push([
      Math.floor(i / CHUNK_SIZE),
      ts,
      data.syncedAtEgypt || data.syncedAtUTC || '',
      raw.substring(i, i + CHUNK_SIZE)
    ]);
  }
  sheet.getRange(1, 1, rows.length, 4).setValues(rows);
}

function readSheetLastUpdated_(ss) {
  var sheet = ss.getSheetByName(STATE_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return null;
  var val = sheet.getRange(2, 2).getValue();
  return val ? String(val).trim() : null;
}

function readChunkedState_(ss) {
  var sheet = ss.getSheetByName(STATE_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return null;
  var lastCol = sheet.getLastColumn();
  var payloadCol = lastCol >= 4 ? 4 : 3;
  var values = sheet.getRange(2, payloadCol, sheet.getLastRow() - 1, 1).getValues();
  var raw = values.map(function (r) { return r[0] || ''; }).join('');
  return raw ? raw : null;
}


// =========================================================================
// 3) قاعدة بيانات نظام المسابقات (مزامنة كاملة لحظية عبر كل الهواتف والأجهزة)
// =========================================================================
var COMP_STATE_SHEET = '_CompetitionsStateJSON';
var COMP_CACHE_PREFIX = 'st_aug_comp_v1_';

function safeCellText_(val, maxLen) {
  var limit = maxLen || 45000;
  var s = val === null || val === undefined ? '' : String(val);
  if (s.indexOf('data:image/') === 0 && s.length > 250) {
    return '[صورة غلاف مضمّنة]';
  }
  if (s.length > limit) s = s.slice(0, limit) + '…';
  if (s && (s.charAt(0) === '=' || s.charAt(0) === '+' || s.charAt(0) === '@' || (s.charAt(0) === '-' && isNaN(Number(s))))) {
    return "'" + s;
  }
  return s;
}

function saveCompFastCache_(rawJson, lastUpdated) {
  var cache = CacheService.getScriptCache();
  var ts = String(lastUpdated || Date.now());
  try {
    var count = Math.ceil(rawJson.length / CACHE_CHUNK_SIZE);
    var map = {};
    map[COMP_CACHE_PREFIX + 'lastUpdated'] = ts;
    map[COMP_CACHE_PREFIX + 'dataTs'] = ts;
    map[COMP_CACHE_PREFIX + 'count'] = String(count);
    for (var i = 0; i < count; i++) {
      map[COMP_CACHE_PREFIX + 'c_' + i] = rawJson.substring(
        i * CACHE_CHUNK_SIZE,
        (i + 1) * CACHE_CHUNK_SIZE
      );
    }
    cache.putAll(map, CACHE_TTL_SEC);
  } catch (e) {
    try {
      cache.removeAll([COMP_CACHE_PREFIX + 'count', COMP_CACHE_PREFIX + 'dataTs']);
    } catch (eClear) {}
    try {
      cache.put(COMP_CACHE_PREFIX + 'lastUpdated', ts, CACHE_TTL_SEC);
    } catch (e2) {}
  }
}

function readCompFastLastUpdated_() {
  try {
    var ts = CacheService.getScriptCache().get(COMP_CACHE_PREFIX + 'lastUpdated');
    return ts ? String(ts) : null;
  } catch (e) {
    return null;
  }
}

function readCompFastCache_() {
  try {
    var cache = CacheService.getScriptCache();
    var meta = cache.getAll([
      COMP_CACHE_PREFIX + 'lastUpdated',
      COMP_CACHE_PREFIX + 'dataTs',
      COMP_CACHE_PREFIX + 'count'
    ]);
    var lastUpdated = meta[COMP_CACHE_PREFIX + 'lastUpdated'];
    var dataTs = meta[COMP_CACHE_PREFIX + 'dataTs'];
    var countStr = meta[COMP_CACHE_PREFIX + 'count'];
    if (!dataTs || !countStr) return null;
    if (lastUpdated && String(dataTs) !== String(lastUpdated)) return null;
    var count = Number(countStr);
    if (!count || count < 1) return null;
    var keys = [];
    for (var i = 0; i < count; i++) {
      keys.push(COMP_CACHE_PREFIX + 'c_' + i);
    }
    var map = cache.getAll(keys);
    var out = '';
    for (var j = 0; j < count; j++) {
      var part = map[COMP_CACHE_PREFIX + 'c_' + j];
      if (part === undefined || part === null) return null;
      out += part;
    }
    return out || null;
  } catch (e) {
    return null;
  }
}

function saveCompChunkedState_(ss, rawJson, lastUpdated) {
  var sheet = getOrCreateSheet_(ss, COMP_STATE_SHEET);
  var prevLastRow = sheet.getLastRow();
  var ts = String(lastUpdated || Date.now());
  var rows = [['ChunkIndex', 'LastUpdated', 'SavedAt', 'PayloadChunk']];
  var savedAt = new Date().toISOString();
  for (var i = 0; i < rawJson.length; i += CHUNK_SIZE) {
    rows.push([
      Math.floor(i / CHUNK_SIZE),
      ts,
      savedAt,
      rawJson.substring(i, i + CHUNK_SIZE)
    ]);
  }
  sheet.getRange(1, 1, rows.length, 4).setValues(rows);
  if (prevLastRow > rows.length) {
    sheet.getRange(rows.length + 1, 1, prevLastRow - rows.length, 4).clearContent();
  }
}

function readCompSheetLastUpdated_(ss) {
  var sheet = ss.getSheetByName(COMP_STATE_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return null;
  var val = sheet.getRange(2, 2).getValue();
  return val ? String(val).trim() : null;
}

function readCompChunkedState_(ss) {
  var sheet = ss.getSheetByName(COMP_STATE_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return null;
  var values = sheet.getRange(2, 4, sheet.getLastRow() - 1, 1).getValues();
  var raw = values.map(function (r) { return r[0] || ''; }).join('');
  return raw ? raw : null;
}

function emptyCompetitionsDb_() {
  var now = new Date().toISOString();
  return {
    version: 1,
    updatedAt: now,
    adminClaimed: true,
    series: [],
    competitions: [],
    questions: [],
    users: [],
    attempts: [],
    supportTickets: [],
    auditLogs: [],
    imports: [],
    settings: {
      supportWhatsAppNumber: '',
      supportWelcomeText: 'هل تواجه مشكلة في تسجيل الدخول أو المسابقات؟ أرسل رسالتك وسيتواصل معك مسؤول المسابقات قريباً.'
    },
    deletedIds: {}
  };
}

function loadCompetitionsDb_(ss) {
  var raw = readCompFastCache_() || readCompChunkedState_(ss);
  if (!raw) return emptyCompetitionsDb_();
  try {
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyCompetitionsDb_();
    parsed.series = Array.isArray(parsed.series) ? parsed.series : [];
    parsed.competitions = Array.isArray(parsed.competitions) ? parsed.competitions : [];
    parsed.questions = Array.isArray(parsed.questions) ? parsed.questions : [];
    parsed.users = Array.isArray(parsed.users) ? parsed.users : [];
    parsed.attempts = Array.isArray(parsed.attempts) ? parsed.attempts : [];
    parsed.supportTickets = Array.isArray(parsed.supportTickets) ? parsed.supportTickets : [];
    parsed.auditLogs = Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [];
    parsed.imports = Array.isArray(parsed.imports) ? parsed.imports : [];
    parsed.settings = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : { supportWhatsAppNumber: '', supportWelcomeText: '' };
    parsed.deletedIds = parsed.deletedIds && typeof parsed.deletedIds === 'object' ? parsed.deletedIds : {};
    return parsed;
  } catch (e) {
    return emptyCompetitionsDb_();
  }
}

function writeCompetitionsReadableSheets_(ss, data) {
  var series = Array.isArray(data.series) ? data.series : [];
  var comps = Array.isArray(data.competitions) ? data.competitions : [];
  var questions = Array.isArray(data.questions) ? data.questions : [];
  var users = Array.isArray(data.users) ? data.users : [];
  var attempts = Array.isArray(data.attempts) ? data.attempts : [];
  var tickets = Array.isArray(data.supportTickets) ? data.supportTickets : [];
  var imports = Array.isArray(data.imports) ? data.imports : [];
  var logs = Array.isArray(data.auditLogs) ? data.auditLogs : [];

  var seriesTitleById = {};
  series.forEach(function (s) { if (s && s.id) seriesTitleById[s.id] = s.title || ''; });
  var compTitleById = {};
  var qCountByComp = {};
  questions.forEach(function (q) {
    if (q && q.competitionId) qCountByComp[q.competitionId] = (qCountByComp[q.competitionId] || 0) + 1;
  });
  comps.forEach(function (c) { if (c && c.id) compTitleById[c.id] = c.title || ''; });
  var attCountByUser = {};
  attempts.forEach(function (a) {
    if (a && a.userId && a.status !== 'in_progress') {
      attCountByUser[a.userId] = (attCountByUser[a.userId] || 0) + 1;
    }
  });

  // 1) السلاسل
  writeTable_(
    ss,
    'المسابقات - السلاسل',
    ['المعرف', 'اسم السلسلة', 'الوصف', 'الترتيب', 'الحالة', 'آخر تحديث'],
    series.map(function (s) {
      return [
        safeCellText_(s.id),
        safeCellText_(s.title),
        safeCellText_(s.description),
        Number(s.sortOrder) || 0,
        s.status === 'archived' ? 'مؤرشفة' : 'نشطة',
        safeCellText_(s.updatedAt || s.createdAt)
      ];
    })
  );

  // 2) الأجزاء والمسابقات
  var statusLabel = { draft: 'مسودة', published: 'منشورة', unpublished: 'موقوفة', archived: 'مؤرشفة' };
  writeTable_(
    ss,
    'المسابقات - الأجزاء',
    ['المعرف', 'السلسلة', 'عنوان المسابقة', 'رقم الجزء', 'الرابط', 'الحالة', 'عدد الأسئلة', 'المحاولات المسموحة', 'المدة (دقيقة)', 'عرض الإجابات', 'تاريخ النشر', 'صورة الغلاف', 'منع الغش العام', 'منع الغش الذكي', 'الحد الأقصى للمخالفات'],
    comps.map(function (c) {
      return [
        safeCellText_(c.id),
        safeCellText_(seriesTitleById[c.seriesId] || ''),
        safeCellText_(c.title),
        Number(c.partNumber) || 1,
        safeCellText_(c.slug),
        statusLabel[c.status] || safeCellText_(c.status),
        qCountByComp[c.id] || 0,
        Number(c.maxAttempts) || 1,
        c.timerMinutes ? Number(c.timerMinutes) : 'مفتوح',
        c.showCorrectAnswersAfterSubmit === false ? 'لا' : 'نعم',
        safeCellText_(c.publishedAt || ''),
        safeCellText_(c.coverImageUrl || ''),
        c.antiCheatEnabled ? 'مفعّل' : 'متوقف',
        c.aiAntiCheatEnabled ? 'مفعّل' : 'متوقف',
        c.antiCheatMaxViolations ? Number(c.antiCheatMaxViolations) : 1
      ];
    })
  );

  // 3) الأسئلة
  var qTypeLabel = { mcq: 'اختيار من متعدد', true_false: 'صح / خطأ', table_matching: 'مطابقة / توصيل', text: 'إجابة كتابية' };
  writeTable_(
    ss,
    'المسابقات - الأسئلة',
    ['المعرف', 'المسابقة', 'الترتيب', 'النوع', 'نص السؤال', 'الدرجة', 'الخيارات / الصفوف', 'الإجابة الصحيحة', 'الشرح', 'صورة السؤال', 'عرض الصورة %', 'أقصى ارتفاع (px)'],
    questions.map(function (q) {
      var optsText = '';
      var ansText = '';
      if (q.type === 'true_false') {
        optsText = 'صح | خطأ';
        ansText = q.correctBoolean === true ? 'صح' : q.correctBoolean === false ? 'خطأ' : '';
      } else if (q.type === 'mcq') {
        var opts = Array.isArray(q.options) ? q.options : [];
        var cids = Array.isArray(q.correctOptionIds) ? q.correctOptionIds : [];
        optsText = opts.map(function (o) { return o.text || ''; }).join(' | ');
        ansText = opts.filter(function (o) { return cids.indexOf(o.id) >= 0; }).map(function (o) { return o.text || ''; }).join(' | ');
      } else if (q.type === 'table_matching') {
        var choices = Array.isArray(q.choices) ? q.choices : [];
        var rowsQ = Array.isArray(q.rows) ? q.rows : [];
        var chById = {};
        choices.forEach(function (ch) { chById[ch.id] = ch.text || ''; });
        optsText = rowsQ.map(function (r) { return r.prompt || ''; }).join(' | ');
        ansText = rowsQ.map(function (r) { return (r.prompt || '') + ' => ' + (chById[r.correctChoiceId] || ''); }).join(' | ');
      } else if (q.type === 'text') {
        optsText = 'إجابة كتابية';
        var textParts = [];
        if (q.correctText) textParts.push(String(q.correctText));
        if (Array.isArray(q.acceptedAnswers)) {
          q.acceptedAnswers.forEach(function (alt) {
            if (alt && String(alt).trim()) textParts.push(String(alt).trim());
          });
        }
        ansText = textParts.join(' | ');
      }
      var rawImg = q.imageUrl ? String(q.imageUrl).trim() : '';
      var imgLabel = !rawImg ? '' : rawImg.indexOf('data:') === 0 ? 'صورة مرفقة (محفوظة في القاعدة)' : safeCellText_(rawImg);
      var imgWidth = rawImg ? (Number(q.imageWidthPercent) || 70) : '';
      var imgHeight = rawImg ? (Number(q.imageMaxHeightPx) || 360) : '';
      return [
        safeCellText_(q.id),
        safeCellText_(compTitleById[q.competitionId] || q.competitionId),
        Number(q.sortOrder) || 0,
        qTypeLabel[q.type] || safeCellText_(q.type),
        safeCellText_(q.text),
        Number(q.points) || 0,
        safeCellText_(optsText),
        safeCellText_(ansText),
        safeCellText_(q.explanation || ''),
        imgLabel,
        imgWidth,
        imgHeight
      ];
    })
  );

  // 4) الحسابات والأدمن (بدون إظهار أي كلمات مرور أو hashes في الورقة المرئية)
  writeTable_(
    ss,
    'المسابقات - الحسابات والأدمن',
    ['المعرف', 'الاسم الثلاثي', 'رقم التليفون', 'الصلاحية', 'أدمن رئيسي', 'الحالة', 'حساب مستورد', 'عدد المحاولات', 'تاريخ الإنشاء'],
    users.map(function (u) {
      return [
        safeCellText_(u.id),
        safeCellText_(u.fullName),
        safeCellText_(u.rawPhone || u.phone || ''),
        u.role === 'admin' ? 'أدمن' : 'مشارك',
        u.isPrimaryAdmin ? 'نعم' : 'لا',
        u.isActive === false ? 'موقوف' : 'نشط',
        u.isImportedPlaceholder ? 'نعم' : 'لا',
        attCountByUser[u.id] || 0,
        safeCellText_(u.createdAt || '')
      ];
    })
  );

  // 5) النتائج والمحاولات
  writeTable_(
    ss,
    'المسابقات - النتائج والمحاولات',
    ['المعرف', 'المسابقة', 'اسم المشارك', 'التليفون', 'المصدر', 'الحالة', 'إجمالي الأسئلة', 'عدد الصح', 'عدد الغلط', 'الدرجة', 'من أصل', 'النسبة %', 'النجوم', 'تاريخ البدء', 'تاريخ التسليم', 'حالة منع الغش', 'عدد المخالفات', 'اشتباه AI %', 'تفاصيل المخالفات'],
    attempts.map(function (a) {
      var ansList = Array.isArray(a.answers) ? a.answers.filter(function (item) { return item && !item.importedLabel; }) : [];
      var totalQ = 0;
      var correctQ = 0;
      var wrongQ = 0;
      if (ansList.length > 0) {
        totalQ = ansList.length;
        ansList.forEach(function (item) {
          if (item.isCorrect) correctQ += 1;
        });
        wrongQ = Math.max(0, totalQ - correctQ);
      } else {
        var cRaw = Math.max(0, Math.round(Number(a.correctCount) || 0));
        var wRaw = Math.max(0, Math.round(Number(a.wrongCount) || 0));
        var uRaw = Math.max(0, Math.round(Number(a.unansweredCount) || 0));
        var totalFromArr = Array.isArray(a.answers) ? a.answers.length : 0;
        if (totalFromArr > 0 && cRaw + wRaw === totalFromArr) {
          totalQ = totalFromArr;
          correctQ = cRaw;
          wrongQ = wRaw;
        } else {
          totalQ = cRaw + wRaw + uRaw;
          correctQ = cRaw;
          wrongQ = Math.max(0, totalQ - correctQ);
        }
      }
      var acViolations = Array.isArray(a.antiCheatViolations) ? a.antiCheatViolations : [];
      var acStatus = a.antiCheatLocked
        ? 'مغلقة: ' + (a.antiCheatLockReason || 'مخالفة منع الغش')
        : acViolations.length > 0
        ? 'تحذيرات (' + acViolations.length + ')'
        : 'سليمة';
      var acDetails = acViolations.map(function (v) { return (v && (v.label || v.type)) || ''; }).filter(Boolean).join(' | ');
      if (Array.isArray(a.aiCheatFlags) && a.aiCheatFlags.length > 0) {
        acDetails = (acDetails ? acDetails + ' || ' : '') + 'إشارات AI: ' + a.aiCheatFlags.join(' | ');
      }
      return [
        safeCellText_(a.id),
        safeCellText_(a.competitionTitle || compTitleById[a.competitionId] || ''),
        safeCellText_(a.userFullName),
        safeCellText_(a.userPhone || ''),
        a.source === 'google_forms' ? 'Google Forms' : a.source === 'excel_import' ? 'Excel' : 'الموقع',
        a.status === 'completed' ? 'مكتمل' : a.status === 'in_progress' ? 'قيد الحل' : safeCellText_(a.status),
        totalQ,
        correctQ,
        wrongQ,
        Number(a.score) || 0,
        Number(a.totalPoints) || 0,
        a.exactPercentage !== undefined ? Number(a.exactPercentage) : Number(a.percentage) || 0,
        Number(a.stars) || 0,
        safeCellText_(a.startedAt || ''),
        safeCellText_(a.submittedAt || ''),
        safeCellText_(acStatus),
        acViolations.length,
        Number(a.aiCheatRiskScore) || 0,
        safeCellText_(acDetails)
      ];
    })
  );

  // 6) الدعم الفني
  writeTable_(
    ss,
    'المسابقات - الدعم الفني',
    ['المعرف', 'الاسم', 'التليفون', 'النوع', 'الرسالة', 'الحالة', 'ملاحظة الأدمن', 'التاريخ'],
    tickets.map(function (t) {
      return [
        safeCellText_(t.id),
        safeCellText_(t.fullName),
        safeCellText_(t.phone),
        safeCellText_(t.type),
        safeCellText_(t.message),
        safeCellText_(t.status),
        safeCellText_(t.adminNote || ''),
        safeCellText_(t.createdAt || '')
      ];
    })
  );

  function formatCompImportSource_(src) {
    var map = {
      word_doc: 'ملف Word (.docx)',
      plain_text: 'نص مباشر (Plain Text)',
      google_forms_url: 'رابط Google Forms',
      pdf_ai: 'ملف PDF',
      camera_ai: 'الكاميرا / صور الأسئلة',
      questions_template: 'قالب أسئلة Excel',
      google_forms_results: 'نتائج Google Forms (Excel/CSV)'
    };
    return map[String(src || '')] || String(src || '');
  }

  // 7) سجل الاستيراد
  writeTable_(
    ss,
    'المسابقات - الاستيراد',
    ['المعرف', 'المصدر', 'الملف', 'المسابقة', 'نجح', 'تخطي', 'فشل', 'بواسطة', 'ملاحظات', 'التاريخ'],
    imports.map(function (im) {
      return [
        safeCellText_(im.id),
        safeCellText_(formatCompImportSource_(im.source)),
        safeCellText_(im.fileName),
        safeCellText_(im.competitionTitle || compTitleById[im.competitionId] || ''),
        Number(im.successCount) || 0,
        Number(im.skippedCount) || 0,
        Number(im.failedCount) || 0,
        safeCellText_(im.importedByName || ''),
        safeCellText_(im.notes || ''),
        safeCellText_(im.createdAt || '')
      ];
    })
  );

  // 8) سجل الإدارة
  writeTable_(
    ss,
    'المسابقات - سجل الإدارة',
    ['المعرف', 'الإجراء', 'العنصر', 'التفاصيل', 'بواسطة', 'التاريخ'],
    logs.slice(0, 300).map(function (l) {
      return [
        safeCellText_(l.id),
        safeCellText_(l.action),
        safeCellText_(l.entityTitle),
        safeCellText_(l.details || ''),
        safeCellText_(l.actorName || ''),
        safeCellText_(l.createdAt || '')
      ];
    })
  );
}

function persistCompetitionsDb_(ss, data, lastUpdated) {
  var ts = String(lastUpdated || Date.now());
  var raw = JSON.stringify(data);
  saveCompFastCache_(raw, ts);
  saveCompChunkedState_(ss, raw, ts);
  writeCompetitionsReadableSheets_(ss, data);
  return ts;
}

function compUpsertById_(list, item) {
  var found = false;
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === item.id) {
      list[i] = Object.assign({}, list[i], item);
      found = true;
      break;
    }
  }
  if (!found) list.push(item);
}

function compMarkDeleted_(db, id) {
  if (!db.deletedIds) db.deletedIds = {};
  db.deletedIds[id] = new Date().toISOString();
}

function parseIsoMsServer_(iso) {
  if (!iso) return 0;
  var ms = Date.parse(String(iso));
  return isNaN(ms) ? 0 : ms;
}

function mergeTombstonesServer_(a, b) {
  var out = {};
  var maps = [a, b];
  for (var m = 0; m < maps.length; m++) {
    var map = maps[m];
    if (!map || typeof map !== 'object') continue;
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var v = map[k];
      if (!k || typeof v !== 'string') continue;
      if (!out[k] || parseIsoMsServer_(v) > parseIsoMsServer_(out[k])) {
        out[k] = v;
      }
    }
  }
  var allKeys = Object.keys(out);
  if (allKeys.length > 600) {
    allKeys.sort(function (x, y) { return parseIsoMsServer_(out[y]) - parseIsoMsServer_(out[x]); });
    var trimmed = {};
    for (var j = 0; j < 600; j++) trimmed[allKeys[j]] = out[allKeys[j]];
    return trimmed;
  }
  return out;
}

function hasRealCompPhoneServer_(u) {
  if (!u) return false;
  var rawDigits = String(u.rawPhone || '').replace(/\\D+/g, '');
  if (rawDigits.length >= 7) return true;
  var phoneStr = String(u.phone || '').trim().toLowerCase();
  if (!phoneStr || phoneStr === 'admin-primary-gerges' || phoneStr.indexOf('nophone-') === 0 || phoneStr.indexOf('ph_') === 0) {
    return false;
  }
  return phoneStr.replace(/\\D+/g, '').length >= 7;
}

function isLegacyDupGergesPhoneServer_(u) {
  if (!u) return false;
  var rd = String(u.rawPhone || '').replace(/\\D+/g, '');
  var pd = String(u.phone || '').replace(/\\D+/g, '');
  return rd === '01000000001' || rd === '201000000001' || rd === '1000000001' ||
         pd === '01000000001' || pd === '201000000001' || pd === '1000000001';
}

function isPrimaryAdminServer_(u) {
  if (!u || u.role !== 'admin') return false;
  if (u.id === 'u-primary') return false;
  if (isLegacyDupGergesPhoneServer_(u)) return false;
  if (hasRealCompPhoneServer_(u)) return false;
  if (u.id === 'usr-adm-primary' || u.id === 'admin-primary') return true;
  return Boolean(u.isPrimaryAdmin);
}

function resolvePrimaryAdminIdServer_(users) {
  if (!Array.isArray(users)) return null;
  for (var i = 0; i < users.length; i++) {
    if (users[i] && users[i].id === 'usr-adm-primary' && isPrimaryAdminServer_(users[i])) {
      return users[i].id;
    }
  }
  for (var j = 0; j < users.length; j++) {
    if (users[j] && isPrimaryAdminServer_(users[j])) {
      return users[j].id;
    }
  }
  return null;
}

function mergeListByIdServer_(existingList, incomingList, getTs, deletedIds, protectPrimary, permanentTombstone) {
  var byId = {};
  var lists = [existingList || [], incomingList || []];
  for (var l = 0; l < lists.length; l++) {
    var list = Array.isArray(lists[l]) ? lists[l] : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || typeof item.id !== 'string' || !item.id) continue;
      var isProt = protectPrimary && isPrimaryAdminServer_(item);
      var itemTs = getTs(item);
      var delTs = parseIsoMsServer_(deletedIds[item.id]);
      if (!isProt && delTs > 0 && (permanentTombstone || delTs >= itemTs)) {
        delete byId[item.id];
        continue;
      }
      var cur = byId[item.id];
      if (!cur || itemTs >= getTs(cur)) {
        byId[item.id] = item;
      }
    }
  }
  var res = [];
  var ids = Object.keys(byId);
  for (var r = 0; r < ids.length; r++) res.push(byId[ids[r]]);
  return res;
}

function mergeCompetitionsDbsServer_(existing, incoming) {
  var deletedIds = mergeTombstonesServer_(existing.deletedIds, incoming.deletedIds);
  var exUp = parseIsoMsServer_(existing.updatedAt);
  var inUp = parseIsoMsServer_(incoming.updatedAt);
  var exSetTs = parseIsoMsServer_(existing.settingsUpdatedAt) || exUp;
  var inSetTs = parseIsoMsServer_(incoming.settingsUpdatedAt) || inUp;
  var useInSet = inSetTs >= exSetTs;

  var merged = {
    version: Math.max(Number(existing.version) || 0, Number(incoming.version) || 0) + 1,
    updatedAt: inUp >= exUp ? (incoming.updatedAt || new Date().toISOString()) : (existing.updatedAt || new Date().toISOString()),
    adminClaimed: Boolean(existing.adminClaimed || incoming.adminClaimed),
    series: mergeListByIdServer_(existing.series, incoming.series, function (s) {
      return Math.max(parseIsoMsServer_(s.updatedAt), parseIsoMsServer_(s.createdAt));
    }, deletedIds, false).sort(function (a, b) { return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0); }),
    competitions: mergeListByIdServer_(existing.competitions, incoming.competitions, function (c) {
      return Math.max(parseIsoMsServer_(c.updatedAt), parseIsoMsServer_(c.createdAt));
    }, deletedIds, false).sort(function (a, b) { return (Number(a.partNumber) || 0) - (Number(b.partNumber) || 0); }),
    questions: mergeListByIdServer_(existing.questions, incoming.questions, function (q) {
      return Math.max(parseIsoMsServer_(q.updatedAt), parseIsoMsServer_(q.createdAt), inUp >= exUp ? inUp : exUp);
    }, deletedIds, false).sort(function (a, b) { return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0); }),
    users: (function () {
      var mergedUsers = mergeListByIdServer_(existing.users, incoming.users, function (u) {
        return Math.max(parseIsoMsServer_(u.updatedAt), parseIsoMsServer_(u.createdAt));
      }, deletedIds, true, true);
      var singlePrimaryId = resolvePrimaryAdminIdServer_(mergedUsers);
      for (var mu = 0; mu < mergedUsers.length; mu++) {
        mergedUsers[mu].isPrimaryAdmin = (singlePrimaryId !== null && mergedUsers[mu].id === singlePrimaryId);
      }
      return mergedUsers;
    })(),
    attempts: mergeListByIdServer_(existing.attempts, incoming.attempts, function (a) {
      return Math.max(parseIsoMsServer_(a.submittedAt), parseIsoMsServer_(a.lastSavedAt), parseIsoMsServer_(a.startedAt));
    }, deletedIds, false).sort(function (a, b) {
      return parseIsoMsServer_(b.submittedAt || b.startedAt) - parseIsoMsServer_(a.submittedAt || a.startedAt);
    }),
    supportTickets: mergeListByIdServer_(existing.supportTickets, incoming.supportTickets, function (t) {
      return Math.max(parseIsoMsServer_(t.updatedAt), parseIsoMsServer_(t.createdAt));
    }, deletedIds, false).sort(function (a, b) { return parseIsoMsServer_(b.createdAt) - parseIsoMsServer_(a.createdAt); }),
    auditLogs: mergeListByIdServer_(existing.auditLogs, incoming.auditLogs, function (l) {
      return parseIsoMsServer_(l.createdAt);
    }, deletedIds, false).sort(function (a, b) { return parseIsoMsServer_(b.createdAt) - parseIsoMsServer_(a.createdAt); }).slice(0, 300),
    imports: mergeListByIdServer_(existing.imports, incoming.imports, function (i) {
      return parseIsoMsServer_(i.createdAt);
    }, deletedIds, false).sort(function (a, b) { return parseIsoMsServer_(b.createdAt) - parseIsoMsServer_(a.createdAt); }),
    settings: useInSet ? (incoming.settings || existing.settings) : (existing.settings || incoming.settings),
    settingsUpdatedAt: useInSet ? (incoming.settingsUpdatedAt || incoming.updatedAt) : (existing.settingsUpdatedAt || existing.updatedAt),
    deletedIds: deletedIds
  };
  return merged;
}

function handleCompetitionsPostAction_(action, payload) {
  var reqTs = String(Math.max(Number(payload && payload.lastUpdated) || 0, Date.now()));
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (lockErr) {
    return { ok: false, scope: 'competitions', retryable: true, error: 'lock_busy' };
  }
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var now = new Date().toISOString();
    var db;

    if (action === 'comp_save') {
      var incomingDb = payload && payload.data && typeof payload.data === 'object' ? payload.data : emptyCompetitionsDb_();
      var existingRaw = readCompChunkedState_(ss) || readCompFastCache_();
      if (existingRaw) {
        try {
          var existingParsed = JSON.parse(existingRaw);
          if (existingParsed && typeof existingParsed === 'object') {
            db = mergeCompetitionsDbsServer_(existingParsed, incomingDb);
          } else {
            db = incomingDb;
          }
        } catch (eMerge) {
          db = incomingDb;
        }
      } else {
        db = incomingDb;
      }
      db.updatedAt = db.updatedAt || now;
      var savedTs = persistCompetitionsDb_(ss, db, reqTs);
      return { ok: true, scope: 'competitions', lastUpdated: savedTs, version: db.version, data: db };
    }

    db = loadCompetitionsDb_(ss);
    db.version = (Number(db.version) || 0) + 1;
    db.updatedAt = now;

    if (action === 'comp_upsert_user' && payload.user && payload.user.id) {
      payload.user.updatedAt = now;
      compUpsertById_(db.users, payload.user);
    } else if (action === 'comp_delete_user' && payload.id) {
      var delUserId = String(payload.id);
      var targetDelUser = null;
      for (var du = 0; du < db.users.length; du++) {
        if (db.users[du] && db.users[du].id === delUserId) {
          targetDelUser = db.users[du];
          break;
        }
      }
      if (targetDelUser && isPrimaryAdminServer_(targetDelUser)) {
        return { ok: false, scope: 'competitions', error: 'Cannot delete primary admin' };
      }
      db.users = db.users.filter(function (u) { return u.id !== delUserId; });
      compMarkDeleted_(db, delUserId);
    } else if (action === 'comp_update_user_role' && payload.id) {
      for (var ur = 0; ur < db.users.length; ur++) {
        if (db.users[ur].id === payload.id && !isPrimaryAdminServer_(db.users[ur])) {
          db.users[ur].role = payload.role === 'admin' ? 'admin' : 'participant';
          db.users[ur].isPrimaryAdmin = false;
          db.users[ur].updatedAt = now;
          break;
        }
      }
    } else if (action === 'comp_reset_user_password' && payload.id && payload.passwordHash) {
      for (var up = 0; up < db.users.length; up++) {
        if (db.users[up].id === payload.id) {
          db.users[up].passwordHash = String(payload.passwordHash);
          db.users[up].updatedAt = now;
          break;
        }
      }
    } else if (action === 'comp_toggle_user_active' && payload.id) {
      for (var ut = 0; ut < db.users.length; ut++) {
        if (db.users[ut].id === payload.id && !isPrimaryAdminServer_(db.users[ut])) {
          db.users[ut].isActive = payload.isActive !== undefined ? Boolean(payload.isActive) : !db.users[ut].isActive;
          db.users[ut].updatedAt = now;
          break;
        }
      }
    } else if (action === 'comp_upsert_series' && payload.series && payload.series.id) {
      payload.series.updatedAt = now;
      compUpsertById_(db.series, payload.series);
    } else if (action === 'comp_delete_series' && payload.id) {
      db.series = db.series.filter(function (s) { return s.id !== payload.id; });
      compMarkDeleted_(db, String(payload.id));
    } else if (action === 'comp_upsert_competition' && payload.competition && payload.competition.id) {
      payload.competition.updatedAt = now;
      compUpsertById_(db.competitions, payload.competition);
    } else if (action === 'comp_publish_competition' && payload.id) {
      for (var cp = 0; cp < db.competitions.length; cp++) {
        if (db.competitions[cp].id === payload.id) {
          db.competitions[cp].status = 'published';
          db.competitions[cp].publishedAt = now;
          db.competitions[cp].updatedAt = now;
          break;
        }
      }
    } else if (action === 'comp_unpublish_competition' && payload.id) {
      for (var cu = 0; cu < db.competitions.length; cu++) {
        if (db.competitions[cu].id === payload.id) {
          db.competitions[cu].status = 'unpublished';
          db.competitions[cu].updatedAt = now;
          break;
        }
      }
    } else if (action === 'comp_archive_competition' && payload.id) {
      for (var ca = 0; ca < db.competitions.length; ca++) {
        if (db.competitions[ca].id === payload.id) {
          db.competitions[ca].status = 'archived';
          db.competitions[ca].updatedAt = now;
          break;
        }
      }
    } else if (action === 'comp_delete_competition' && payload.id) {
      var delId = String(payload.id);
      db.questions.forEach(function (q) { if (q.competitionId === delId) compMarkDeleted_(db, q.id); });
      db.attempts.forEach(function (a) { if (a.competitionId === delId) compMarkDeleted_(db, a.id); });
      db.competitions = db.competitions.filter(function (c) { return c.id !== delId; });
      db.questions = db.questions.filter(function (q) { return q.competitionId !== delId; });
      db.attempts = db.attempts.filter(function (a) { return a.competitionId !== delId; });
      compMarkDeleted_(db, delId);
    } else if (action === 'comp_save_questions' && payload.competitionId && Array.isArray(payload.questions)) {
      var targetCompId = String(payload.competitionId);
      var keptIds = {};
      payload.questions.forEach(function (q) { if (q && q.id) keptIds[q.id] = true; });
      db.questions.forEach(function (oldQ) {
        if (oldQ.competitionId === targetCompId && !keptIds[oldQ.id]) compMarkDeleted_(db, oldQ.id);
      });
      db.questions = db.questions.filter(function (q) { return q.competitionId !== targetCompId; }).concat(payload.questions);
    } else if (action === 'comp_upsert_question' && payload.question && payload.question.id) {
      payload.question.updatedAt = now;
      compUpsertById_(db.questions, payload.question);
    } else if (action === 'comp_delete_question' && payload.id) {
      db.questions = db.questions.filter(function (q) { return q.id !== payload.id; });
      compMarkDeleted_(db, String(payload.id));
    } else if (action === 'comp_save_attempt' && payload.attempt && payload.attempt.id) {
      payload.attempt.lastSavedAt = now;
      compUpsertById_(db.attempts, payload.attempt);
    } else if (action === 'comp_delete_attempt' && payload.id) {
      db.attempts = db.attempts.filter(function (a) { return a.id !== payload.id; });
      compMarkDeleted_(db, String(payload.id));
    } else if (action === 'comp_upsert_support' && payload.ticket && payload.ticket.id) {
      payload.ticket.updatedAt = now;
      compUpsertById_(db.supportTickets, payload.ticket);
    } else if (action === 'comp_update_support_status' && payload.id) {
      for (var st = 0; st < db.supportTickets.length; st++) {
        if (db.supportTickets[st].id === payload.id) {
          if (payload.status) db.supportTickets[st].status = payload.status;
          if (payload.adminNote !== undefined) db.supportTickets[st].adminNote = String(payload.adminNote);
          db.supportTickets[st].updatedAt = now;
          break;
        }
      }
    } else if (action === 'comp_record_import' && payload.batch && payload.batch.id) {
      db.imports.unshift(payload.batch);
    } else if (action === 'comp_update_settings' && payload.settings) {
      db.settings = Object.assign({}, db.settings, payload.settings);
      db.settingsUpdatedAt = now;
    } else if (action === 'comp_append_audit' && payload.log && payload.log.id) {
      db.auditLogs.unshift(payload.log);
      if (db.auditLogs.length > 300) db.auditLogs = db.auditLogs.slice(0, 300);
    } else if (action === 'comp_notify_telegram' && payload.message) {
      var tgRes = sendAutoTelegram_(String(payload.message));
      return { ok: true, scope: 'competitions', telegramSent: tgRes.sent, errors: tgRes.errors };
    } else {
      return { ok: false, scope: 'competitions', error: 'Unknown competition action: ' + action };
    }

    var finalTs = persistCompetitionsDb_(ss, db, reqTs);
    return { ok: true, scope: 'competitions', lastUpdated: finalTs, version: db.version };
  } catch (err) {
    return { ok: false, scope: 'competitions', retryable: true, error: String(err) };
  } finally {
    lock.releaseLock();
  }
}

function handleCompetitionsGetAction_(action) {
  if (action === 'comp_ping') {
    var cachedTs = readCompFastLastUpdated_();
    if (cachedTs) {
      return { ok: true, scope: 'competitions', lastUpdated: cachedTs };
    }
    var ssPing = SpreadsheetApp.getActiveSpreadsheet();
    var sheetTs = readCompSheetLastUpdated_(ssPing) || '';
    if (sheetTs) {
      try { CacheService.getScriptCache().put(COMP_CACHE_PREFIX + 'lastUpdated', sheetTs, CACHE_TTL_SEC); } catch (e0) {}
    }
    return { ok: true, scope: 'competitions', lastUpdated: sheetTs };
  }

  if (action === 'comp_get') {
    var cachedRaw = readCompFastCache_();
    var fastTs = readCompFastLastUpdated_() || '';
    if (cachedRaw) {
      try {
        return { ok: true, scope: 'competitions', lastUpdated: fastTs, data: JSON.parse(cachedRaw) };
      } catch (e1) {}
    }
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetRaw = readCompChunkedState_(ss);
    var resolvedTs = readCompSheetLastUpdated_(ss) || '';
    if (sheetRaw) {
      saveCompFastCache_(sheetRaw, resolvedTs || String(Date.now()));
      try {
        return { ok: true, scope: 'competitions', lastUpdated: resolvedTs, data: JSON.parse(sheetRaw) };
      } catch (e2) {}
    }
    return { ok: true, scope: 'competitions', lastUpdated: '', data: null };
  }

  if (action === 'comp_export') {
    var ssExp = SpreadsheetApp.getActiveSpreadsheet();
    var dbExp = loadCompetitionsDb_(ssExp);
    dbExp.users = (dbExp.users || []).map(function (u) {
      var copy = Object.assign({}, u);
      delete copy.passwordHash;
      return copy;
    });
    return { ok: true, scope: 'competitions', exportedAt: new Date().toISOString(), data: dbExp };
  }

  if (action === 'comp_health') {
    var ssH = SpreadsheetApp.getActiveSpreadsheet();
    var dbH = loadCompetitionsDb_(ssH);
    var adminsCnt = 0;
    for (var i = 0; i < dbH.users.length; i++) {
      if (dbH.users[i] && dbH.users[i].role === 'admin') adminsCnt++;
    }
    return {
      ok: true,
      scope: 'competitions',
      scriptVersion: BOT_SCRIPT_VERSION,
          competitionsSupported: true,
      lastUpdated: readCompFastLastUpdated_() || readCompSheetLastUpdated_(ssH) || '',
      seriesCount: dbH.series.length,
      competitionsCount: dbH.competitions.length,
      questionsCount: dbH.questions.length,
      usersCount: dbH.users.length,
      adminsCount: adminsCnt,
      attemptsCount: dbH.attempts.length,
      supportCount: dbH.supportTickets.length
    };
  }
  return null;
}

// شغّل هذه الدالة مرة واحدة من زر Run للتأكد من جاهزية شيت المسابقات وصلاحيات الكتابة
function setupCompetitionsSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var db = loadCompetitionsDb_(ss);
  writeCompetitionsReadableSheets_(ss, db);
  var info = handleCompetitionsGetAction_('comp_health');
  Logger.log('Competitions Sheets Ready: ' + JSON.stringify(info));
  return info;
}

function doPost(e) {
  var rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '';
  if (!rawBody) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: 'Empty payload' })
    ).setMimeType(ContentService.MimeType.JSON);
  }

  var serverLastUpdated = String(Date.now());
  var quickParse = null;
  try {
    quickParse = JSON.parse(rawBody);
  } catch (eParse) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, ignored: 'invalid_json' })
    ).setMimeType(ContentService.MimeType.JSON);
  }

  // 0.25) إجراءات نظام المسابقات (المزامنة الكاملة مع جميع الهواتف والأجهزة)
  if (quickParse && typeof quickParse.action === 'string' && quickParse.action.indexOf('comp_') === 0) {
    var compPostRes = handleCompetitionsPostAction_(quickParse.action, quickParse);
    return ContentService.createTextOutput(
      JSON.stringify(compPostRes)
    ).setMimeType(ContentService.MimeType.JSON);
  }

  function mergeMembersServer_(existingList, incomingList, deletedIds, replaceAll) {
    var inc = Array.isArray(incomingList) ? incomingList : [];
    if (replaceAll) return inc;
    var ex = Array.isArray(existingList) ? existingList : [];
    var delMap = {};
    if (Array.isArray(deletedIds)) {
      for (var di = 0; di < deletedIds.length; di++) {
        if (deletedIds[di]) delMap[String(deletedIds[di])] = true;
      }
    }
    var byId = {};
    var idByNorm = {};
    function reg(m, isInc) {
      if (!m || !m.id || delMap[String(m.id)]) return;
      var idStr = String(m.id);
      var norm = normalizeArabicServer_(m.fullName || '');
      if (byId[idStr]) {
        if (isInc) {
          var prevNorm = normalizeArabicServer_(byId[idStr].fullName || '');
          if (prevNorm && idByNorm[prevNorm] === idStr) delete idByNorm[prevNorm];
          byId[idStr] = m;
          if (norm) idByNorm[norm] = idStr;
        }
        return;
      }
      if (norm && idByNorm[norm]) {
        if (isInc) {
          var oldId = idByNorm[norm];
          var oldM = byId[oldId];
          var merged = {};
          var k1;
          for (k1 in oldM) merged[k1] = oldM[k1];
          for (k1 in m) merged[k1] = m[k1];
          if ((!m.phone || m.phone === '—') && oldM.phone) merged.phone = oldM.phone;
          if (!m.birthDate && oldM.birthDate) merged.birthDate = oldM.birthDate;
          if (!m.stage && oldM.stage) merged.stage = oldM.stage;
          delete byId[oldId];
          byId[idStr] = merged;
          idByNorm[norm] = idStr;
        }
        return;
      }
      byId[idStr] = m;
      if (norm) idByNorm[norm] = idStr;
    }
    for (var ei = 0; ei < ex.length; ei++) reg(ex[ei], false);
    for (var ii = 0; ii < inc.length; ii++) reg(inc[ii], true);
    var out = [];
    for (var idKey in byId) out.push(byId[idKey]);
    out.sort(function (a, b) {
      return String(a.fullName || '').localeCompare(String(b.fullName || ''), 'ar');
    });
    return out;
  }

  function mergeAttendanceServer_(existingAtt, incomingAtt, deletedKeys, deletedMemberIds) {
    var ex = Array.isArray(existingAtt) ? existingAtt : [];
    var inc = Array.isArray(incomingAtt) ? incomingAtt : [];
    var delAttMap = {};
    if (Array.isArray(deletedKeys)) {
      for (var ak = 0; ak < deletedKeys.length; ak++) {
        if (deletedKeys[ak]) delAttMap[String(deletedKeys[ak])] = true;
      }
    }
    var delMemMap = {};
    if (Array.isArray(deletedMemberIds)) {
      for (var dm = 0; dm < deletedMemberIds.length; dm++) {
        if (deletedMemberIds[dm]) delMemMap[String(deletedMemberIds[dm])] = true;
      }
    }
    var byPair = {};
    function regA(r) {
      if (!r || !r.id || !r.memberId || !r.dateUTC) return;
      var pair = String(r.memberId) + '::' + String(r.dateUTC);
      if (delMemMap[String(r.memberId)] || delAttMap[String(r.id)] || delAttMap[pair]) return;
      byPair[pair] = r;
    }
    for (var i1 = 0; i1 < ex.length; i1++) regA(ex[i1]);
    for (var i2 = 0; i2 < inc.length; i2++) regA(inc[i2]);
    var out = [];
    for (var pk in byPair) out.push(byPair[pk]);
    out.sort(function (a, b) {
      return String(b.timestampUTC || '').localeCompare(String(a.timestampUTC || ''));
    });
    return out;
  }

  function persistSingleMemberAtomic_(memberObj) {
    if (!memberObj || !memberObj.id || !memberObj.fullName) {
      return { persisted: false, lastUpdated: '', membersCount: 0 };
    }
    var pLock = LockService.getScriptLock();
    pLock.waitLock(15000);
    try {
      var ssP = SpreadsheetApp.getActiveSpreadsheet();
      var rawP = readChunkedState_(ssP) || readFastCache_();
      if (!rawP) return { persisted: false, lastUpdated: '', membersCount: 0 };
      var dbP = JSON.parse(rawP);
      var cleanM = {
        id: String(memberObj.id),
        fullName: String(memberObj.fullName || '').replace(/\\s+/g, ' ').trim(),
        phone: String(memberObj.phone || '').trim(),
        birthDate: String(memberObj.birthDate || '').trim(),
        gender: memberObj.gender === 'female' ? 'female' : 'male',
        stage: String(memberObj.stage || '').trim(),
        isVisited: Boolean(memberObj.isVisited)
      };
      dbP.members = mergeMembersServer_(dbP.members || [], [cleanM], [], false);
      var tsNow = String(Date.now());
      dbP.lastUpdated = tsNow;
      dbP.rev = Number(tsNow);
      var outRaw = JSON.stringify(dbP);
      saveFastCache_(outRaw, tsNow);
      saveBotLiteCache_(dbP.members, Array.isArray(dbP.attendanceRecords) ? dbP.attendanceRecords.length : 0);
      saveChunkedState_(ssP, dbP, outRaw, tsNow);

      var spPinned = {};
      (dbP.specialAssignments || []).forEach(function (a) {
        if (!a || !a.isPinned) return;
        (a.members || []).forEach(function (item) {
          if (item && item.memberId && !spPinned[item.memberId]) spPinned[item.memberId] = a.servantName || '';
        });
      });
      writeTable_(
        ssP,
        'قاعدة البيانات',
        ['المعرف', 'الاسم الكامل', 'رقم التليفون', 'تاريخ الميلاد', 'القطاع', 'المرحلة', 'تم الافتقاد', 'تاريخ الافتقاد', 'بواسطة', 'الخادم المثبت'],
        dbP.members.map(function (m) {
          return [
            m.id || '',
            m.fullName || '',
            m.phone || '',
            m.birthDate || '',
            m.gender === 'female' ? 'شابات' : 'شباب',
            m.stage || '',
            m.isVisited ? 'نعم' : 'لا',
            m.visitedAtUTC || '',
            m.visitedByServantName || '',
            spPinned[m.id] || ''
          ];
        })
      );
      return { persisted: true, lastUpdated: tsNow, membersCount: dbP.members.length };
    } catch (pErr) {
      return { persisted: false, lastUpdated: '', membersCount: 0, error: String(pErr) };
    } finally {
      pLock.releaseLock();
    }
  }

  // 0) حفظ المخدوم الجديد ذرياً في قاعدة البيانات + إرسال إشعار تلقائي (تليجرام + واتساب) + رسالة ترحيب
  if (quickParse && quickParse.action === 'notify_new_member') {
    try {
      var persistRes = { persisted: false, lastUpdated: '', membersCount: 0 };
      if (quickParse.member && typeof quickParse.member === 'object') {
        persistRes = persistSingleMemberAtomic_(quickParse.member);
      }
      var notifyRes = sendAutoNotifications_(quickParse.message || '');
      var welcomeRes = { sent: false, skipped: 'not_attempted' };
      try {
        welcomeRes = sendWelcomeToNewMemberViaGreenApi_(
          quickParse.memberName || '',
          quickParse.phone || ''
        );
      } catch (wErr) {
        welcomeRes = { sent: false, error: String(wErr) };
      }
      notifyRes.persistedMember = Boolean(persistRes && persistRes.persisted);
      notifyRes.lastUpdated = (persistRes && persistRes.lastUpdated) || '';
      notifyRes.membersCount = (persistRes && persistRes.membersCount) || 0;
      notifyRes.welcomeSent = Boolean(welcomeRes && welcomeRes.sent);
      notifyRes.welcomeResult = welcomeRes;
      recordBotTrace_({
        kind: 'notify',
        input: String(quickParse.memberName || 'new_member'),
        matched: 'notify_new_member',
        ok: !!(notifyRes && (notifyRes.telegramSent > 0 || notifyRes.whatsappSent > 0)),
        err: [
          persistRes && persistRes.error ? 'persist:' + persistRes.error : '',
          notifyRes && notifyRes.errors && notifyRes.errors.length ? notifyRes.errors.join('; ') : '',
          welcomeRes && welcomeRes.error ? 'welcome:' + welcomeRes.error : ''
        ].filter(Boolean).join(' | ')
      });
      return ContentService.createTextOutput(
        JSON.stringify(notifyRes)
      ).setMimeType(ContentService.MimeType.JSON);
    } catch (nErr) {
      recordBotTrace_({
        kind: 'notify',
        input: String(quickParse.memberName || 'new_member'),
        matched: 'notify_error',
        ok: false,
        err: String(nErr)
      });
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, autoSent: false, error: String(nErr) })
      ).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // 0.5) رسائل وأزرار وقنوات بوت التليجرام (@staugustinos_bot)
  var isTelegramUpdate =
    quickParse &&
    (quickParse.update_id !== undefined ||
      (quickParse.message && typeof quickParse.message === 'object') ||
      (quickParse.callback_query && typeof quickParse.callback_query === 'object') ||
      (quickParse.channel_post && typeof quickParse.channel_post === 'object') ||
      (quickParse.my_chat_member && typeof quickParse.my_chat_member === 'object'));
  if (isTelegramUpdate) {
    if (!quickParse.health_probe) {
      try {
        handleTelegramUpdate_(quickParse);
      } catch (tgErr) {
        Logger.log('Telegram handler error: ' + String(tgErr));
        recordBotTrace_({ kind: 'crash', input: '', matched: 'exception', ok: false, err: String(tgErr) });
      }
    }
    return HtmlService.createHtmlOutput('OK');
  }

  if (quickParse && quickParse.lastUpdated) {
    serverLastUpdated = String(quickParse.lastUpdated);
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var data = JSON.parse(rawBody);
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    // 1. دمج ذري آمن مع الحالة الحالية في الشيت لمنع فقدان أي مخدوم جديد أو تحضير متزامن بين الأجهزة
    if (!data.replaceMembers) {
      var existingRawState = readChunkedState_(ss) || readFastCache_();
      if (existingRawState) {
        try {
          var existingState = JSON.parse(existingRawState);
          data.members = mergeMembersServer_(
            existingState.members || [],
            data.members || [],
            data.deletedMemberIds || [],
            false
          );
          data.attendanceRecords = mergeAttendanceServer_(
            existingState.attendanceRecords || [],
            data.attendanceRecords || [],
            data.deletedAttendanceKeys || [],
            data.deletedMemberIds || []
          );
        } catch (mErr) {}
      }
    }
    delete data.replaceMembers;
    delete data.deletedMemberIds;
    delete data.deletedAttendanceKeys;

    serverLastUpdated = String(Math.max(Number(serverLastUpdated) || 0, Date.now()));
    data.lastUpdated = serverLastUpdated;
    data.rev = Number(serverLastUpdated);
    var finalRawBody = JSON.stringify(data);

    // 2. تحديث الكاش اللحظي + كاش البوت الخفيف + النسخة المقسّمة في _AppStateJSON بعد الدمج الآمن
    saveFastCache_(finalRawBody, serverLastUpdated);
    if (Array.isArray(data.members)) {
      saveBotLiteCache_(
        data.members,
        Array.isArray(data.attendanceRecords) ? data.attendanceRecords.length : 0
      );
    }
    saveChunkedState_(ss, data, finalRawBody, serverLastUpdated);

    var members = data.members || [];
    var attendance = data.attendanceRecords || [];
    var users = data.users || [];
    var notes = data.confidentialNotes || [];
    var visitHistory = data.visitHistory || [];
    var specialAssignments = data.specialAssignments || [];
    var holidayDates = data.holidayDates || [];

    var memberNameById = {};
    members.forEach(function (m) { memberNameById[m.id] = m.fullName; });

    var pinnedServantByMemberId = {};
    specialAssignments.forEach(function (a) {
      if (!a || !a.isPinned) return;
      (a.members || []).forEach(function (item) {
        if (item && item.memberId && !pinnedServantByMemberId[item.memberId]) {
          pinnedServantByMemberId[item.memberId] = a.servantName || '';
        }
      });
    });

    function formatSpecialDurationServer_(a) {
      var days = Number(a && a.durationDays);
      if ((a && a.isOpenEnded) || !days || days <= 0) {
        return 'مدة مفتوحة (لا نهائية)';
      }
      var amt = Number(a && a.durationAmount);
      var unit = a && a.durationUnit;
      if (amt > 0 && unit === 'week') {
        return amt + ' أسبوع (' + days + ' يوم)';
      }
      if (amt > 0 && unit === 'month') {
        return amt + ' شهر (' + days + ' يوم)';
      }
      return days + ' يوم';
    }

    // 3. جدول قاعدة البيانات (المخدومين)
    writeTable_(
      ss,
      'قاعدة البيانات',
      ['المعرف', 'الاسم الكامل', 'رقم التليفون', 'تاريخ الميلاد', 'القطاع', 'المرحلة', 'تم الافتقاد', 'تاريخ الافتقاد', 'بواسطة', 'الخادم المثبت'],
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
          m.visitedByServantName || '',
          pinnedServantByMemberId[m.id] || ''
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
      [
        'المعرف',
        'الاسم',
        'رقم التليفون',
        'الدور',
        'القطاع',
        'تسجيل الحضور',
        'تسجيل الحضور للجنسين',
        'سجل حضور اليوم',
        'الافتقاد والمتابعة',
        'متابعة الغياب',
        'أعياد الميلاد',
        'سجل الحضور بالتاريخ',
        'بيانات سجل الحضور',
        'قاعدة البيانات',
        'إضافة مخدوم جديد',
        'تعديل وحذف المخدومين (تسجيل الحضور)',
        'تعديل وحذف المخدومين (قاعدة البيانات)',
        'مراجعة الأخطاء (تسجيل الحضور)',
        'مراجعة الأخطاء (قاعدة البيانات)',
        'حالة الموافقة'
      ],
      users.map(function (u) {
        var isAdm = u.role === 'admin';
        return [
          u.id || '',
          u.fullName || '',
          u.phone || '',
          isAdm ? 'مسؤول' : 'خادم',
          u.gender === 'female' ? 'شابات' : 'شباب',
          isAdm || u.canTakeAttendance ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canTakeAttendanceAllGenders ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canViewTodayAttendance ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canDoVisitation ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canViewAbsenceTracking ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canViewBirthdays ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canViewAttendanceByDate ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canViewAttendanceArchive ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canViewMasterDatabase ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canAddMembers ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canEditMembers ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canEditMembersInDatabase ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canReviewIssuesInAttendance ? 'مفعّلة' : 'ملغاة',
          isAdm || u.canReviewIssuesInDatabase ? 'مفعّلة' : 'ملغاة',
          u.approvalStatus === 'pending' ? 'بانتظار الموافقة' : 'معتمد'
        ];
      })
    );

    // 6. جدول التكليفات الخاصة (مع دعم التثبيت والمدة المفتوحة والمدد باليوم والأسبوع والشهر)
    var specialRows = [];
    specialAssignments.forEach(function (a) {
      var durText = formatSpecialDurationServer_(a);
      (a.members || []).forEach(function (item) {
        var itemPinned = item.isPinned !== undefined ? Boolean(item.isPinned) : Boolean(a.isPinned);
        var pinText = itemPinned ? 'نعم (مثبت)' : 'لا';
        specialRows.push([
          a.servantName || '',
          a.gender === 'all' ? 'الكل (شباب وشابات)' : a.gender === 'female' ? 'شابات' : 'شباب',
          pinText,
          a.startDate || '',
          durText,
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
      ['الخادم المكلف', 'القطاع', 'مثبت مع الخادم', 'تاريخ البدء', 'مدة التكليف', 'المخدوم', 'التليفون', 'الحالة', 'وقت التنفيذ'],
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

    // 9. جدول أيام الإجازات (المستثناة تلقائياً من حسابات الغياب)
    writeTable_(
      ss,
      'أيام الإجازات',
      ['تاريخ الإجازة', 'سبب الإجازة', 'تم التحديد بواسطة', 'وقت التسجيل'],
      holidayDates.map(function (h) {
        if (typeof h === 'string') return [h, '', '', ''];
        return [
          (h && h.dateUTC) || '',
          (h && h.reason) || '',
          (h && h.markedByName) || '',
          (h && h.createdAtUTC) || ''
        ];
      })
    );

    return ContentService.createTextOutput(
      JSON.stringify({
        ok: true,
        lastUpdated: serverLastUpdated,
        syncedAt: data.syncedAtEgypt || data.syncedAtUTC || ''
      })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  try {
    var action = e && e.parameter && e.parameter.action ? String(e.parameter.action) : '';

    if (action.indexOf('comp_') === 0) {
      var compGetRes = handleCompetitionsGetAction_(action);
      if (compGetRes) {
        return ContentService.createTextOutput(
          JSON.stringify(compGetRes)
        ).setMimeType(ContentService.MimeType.JSON);
      }
    }

    if (action === 'bot_health') {
      var tok = getTelegramToken_();
      var tokenValid = false;
      var botUsername = '';
      var webhookUrl = '';
      var pendingCount = -1;
      var lastWebhookErr = '';
      if (tok) {
        try {
          var meR = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + tok + '/getMe', { muteHttpExceptions: true }).getContentText());
          tokenValid = !!(meR && meR.ok);
          botUsername = meR && meR.result && meR.result.username ? meR.result.username : '';
        } catch (e1) {}
        try {
          var whR = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + tok + '/getWebhookInfo', { muteHttpExceptions: true }).getContentText());
          if (whR && whR.ok && whR.result) {
            webhookUrl = whR.result.url || '';
            pendingCount = Number(whR.result.pending_update_count || 0);
            lastWebhookErr = whR.result.last_error_message || '';
          }
        } catch (e2) {}
      }
      var liveH = loadLiveMembersForBot_(false);
      var mCnt = 0;
      var fCnt = 0;
      for (var hi = 0; hi < liveH.members.length; hi++) {
        if (liveH.members[hi].gender === 'female') fCnt++;
        else mCnt++;
      }
      var subIdsH = getAllTelegramChatIds_(false);
      var channelsCnt = 0;
      for (var si = 0; si < subIdsH.length; si++) {
        if (String(subIdsH[si]).indexOf('-100') === 0) channelsCnt++;
      }
      var waInfoH = getWhatsAppProviderInfo_();
      return ContentService.createTextOutput(
        JSON.stringify({
          ok: true,
          scriptVersion: BOT_SCRIPT_VERSION,
          hasToken: !!tok,
          tokenValid: tokenValid,
          botUsername: botUsername,
          webhookUrl: webhookUrl,
          pendingUpdateCount: pendingCount,
          lastWebhookError: lastWebhookErr,
          membersCount: liveH.members.length,
          maleCount: mCnt,
          femaleCount: fCnt,
          subscribersCount: subIdsH.length,
          channelsCount: channelsCnt,
          telegramConfiguredChatsCount: getTelegramChatIdsConfig_().length,
          whatsappConfigured: waInfoH.configured,
          whatsappProvider: waInfoH.provider,
          welcomeEnabled: Boolean(SEND_WELCOME_TO_NEW_MEMBER),
          familyGroupLinkSet: Boolean(getFamilyGroupLink_()),
          lastTrace: readBotTrace_()
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    // فحص فائق السرعة لآخر توقيت تحديث lastUpdated (~40 بايت فقط) لمتابعة التغييرات كل 500ms-1s
    if (action === 'ping') {
      var cachedTs = readFastLastUpdated_();
      if (cachedTs) {
        return ContentService.createTextOutput(
          JSON.stringify({ ok: true, lastUpdated: cachedTs })
        ).setMimeType(ContentService.MimeType.JSON);
      }
      var ssPing = SpreadsheetApp.getActiveSpreadsheet();
      var sheetTs = readSheetLastUpdated_(ssPing) || '';
      if (sheetTs) {
        try {
          CacheService.getScriptCache().put(CACHE_PREFIX + 'lastUpdated', sheetTs, CACHE_TTL_SEC);
        } catch (e3) {}
      }
      return ContentService.createTextOutput(
        JSON.stringify({ ok: true, lastUpdated: sheetTs })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    // قراءة فورية للبيانات الكاملة من الكاش السريع (مع التحقق من تطابق dataTs مع lastUpdated)
    var fastTs = readFastLastUpdated_() || '';
    var cachedRaw = readFastCache_();
    if (cachedRaw) {
      return ContentService.createTextOutput(
        '{"ok":true,"lastUpdated":' + JSON.stringify(fastTs) + ',"data":' + cachedRaw + '}'
      ).setMimeType(ContentService.MimeType.JSON);
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetRaw = readChunkedState_(ss);
    var resolvedSheetTs = readSheetLastUpdated_(ss) || String(Date.now());
    if (sheetRaw) {
      saveFastCache_(sheetRaw, resolvedSheetTs);
      return ContentService.createTextOutput(
        '{"ok":true,"lastUpdated":' + JSON.stringify(resolvedSheetTs) + ',"data":' + sheetRaw + '}'
      ).setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, lastUpdated: '', data: null })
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
    pushToast,
  } = useApp();
  const { cloudSync, updateCloudSync, syncNowToCloud, loadFromCloud } = useCloudSync();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('servant');
  const [gender, setGender] = useState<Gender>('male');
  const [canTakeAttendance, setCanTakeAttendance] = useState(true);
  const [canTakeAttendanceAllGenders, setCanTakeAttendanceAllGenders] = useState(false);
  const [canViewTodayAttendance, setCanViewTodayAttendance] = useState(true);
  const [canDoVisitation, setCanDoVisitation] = useState(true);
  const [canViewAbsenceTracking, setCanViewAbsenceTracking] = useState(false);
  const [canViewBirthdays, setCanViewBirthdays] = useState(false);
  const [canViewAttendanceByDate, setCanViewAttendanceByDate] = useState(false);
  const [canViewAttendanceArchive, setCanViewAttendanceArchive] = useState(false);
  const [canViewMasterDatabase, setCanViewMasterDatabase] = useState(false);
  const [canAddMembers, setCanAddMembers] = useState(false);
  const [canEditMembers, setCanEditMembers] = useState(false);
  const [canEditMembersInDatabase, setCanEditMembersInDatabase] = useState(false);
  const [canReviewIssuesInAttendance, setCanReviewIssuesInAttendance] = useState(false);
  const [canReviewIssuesInDatabase, setCanReviewIssuesInDatabase] = useState(false);
  const [formError, setFormError] = useState('');

  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedServantId, setExpandedServantId] = useState<string | null>(null);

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
    setCanTakeAttendanceAllGenders(false);
    setCanViewTodayAttendance(true);
    setCanDoVisitation(true);
    setCanViewAbsenceTracking(false);
    setCanViewBirthdays(false);
    setCanViewAttendanceByDate(false);
    setCanViewAttendanceArchive(false);
    setCanViewMasterDatabase(false);
    setCanAddMembers(false);
    setCanEditMembers(false);
    setCanEditMembersInDatabase(false);
    setCanReviewIssuesInAttendance(false);
    setCanReviewIssuesInDatabase(false);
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
    setCanTakeAttendanceAllGenders(Boolean(u.canTakeAttendanceAllGenders));
    setCanViewTodayAttendance(Boolean(u.canViewTodayAttendance));
    setCanDoVisitation(u.canDoVisitation);
    setCanViewAbsenceTracking(Boolean(u.canViewAbsenceTracking));
    setCanViewBirthdays(Boolean(u.canViewBirthdays));
    setCanViewAttendanceByDate(Boolean(u.canViewAttendanceByDate));
    setCanViewAttendanceArchive(Boolean(u.canViewAttendanceArchive));
    setCanViewMasterDatabase(Boolean(u.canViewMasterDatabase));
    setCanAddMembers(Boolean(u.canAddMembers));
    setCanEditMembers(Boolean(u.canEditMembers));
    setCanEditMembersInDatabase(Boolean(u.canEditMembersInDatabase));
    setCanReviewIssuesInAttendance(Boolean(u.canReviewIssuesInAttendance));
    setCanReviewIssuesInDatabase(Boolean(u.canReviewIssuesInDatabase));
    setFormError('');
    setModalOpen(true);
  };

  const handleSaveUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 3 || password.trim().length < 3) {
      setFormError('يرجى إدخال الاسم الثلاثي وكلمة مرور (3 أحرف على الأقل)');
      return;
    }

    const permPayload = {
      canTakeAttendance: role === 'admin' ? true : canTakeAttendance,
      canTakeAttendanceAllGenders: role === 'admin' ? true : canTakeAttendanceAllGenders,
      canViewTodayAttendance: role === 'admin' ? true : canViewTodayAttendance,
      canDoVisitation: role === 'admin' ? true : canDoVisitation,
      canViewAbsenceTracking: role === 'admin' ? true : canViewAbsenceTracking,
      canViewBirthdays: role === 'admin' ? true : canViewBirthdays,
      canViewAttendanceByDate: role === 'admin' ? true : canViewAttendanceByDate,
      canViewAttendanceArchive: role === 'admin' ? true : canViewAttendanceArchive,
      canViewMasterDatabase: role === 'admin' ? true : canViewMasterDatabase,
      canAddMembers: role === 'admin' ? true : canAddMembers,
      canEditMembers: role === 'admin' ? true : canEditMembers,
      canEditMembersInDatabase: role === 'admin' ? true : canEditMembersInDatabase,
      canReviewIssuesInAttendance: role === 'admin' ? true : canReviewIssuesInAttendance,
      canReviewIssuesInDatabase: role === 'admin' ? true : canReviewIssuesInDatabase,
    };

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
        ...permPayload,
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
        ...permPayload,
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
    const nextUser = toggleUserAdminRoleWithPermissions(u);
    updateUser(nextUser);
    if (nextUser.role === 'admin' && expandedServantId === u.id) {
      setExpandedServantId(null);
    }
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
            التحكم الفوري بصلاحيات ظهور كل داشبورد لكل خادم (لحظياً بدون تحديث) وترقية المسؤولين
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
                    هاتف:{' '}
                    <span dir="ltr" className="inline-block font-mono tabular-nums">
                      {req.phone || '—'}
                    </span>{' '}
                    · النوع:{' '}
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

      {/* Users & Granular Per-Dashboard Permissions Cards */}
      <div className="space-y-4">
        {approvedUsers.filter((u) => u.role === 'servant').length === 0 && (
          <div className="px-4 py-3 bg-amber-50/80 dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl text-xs text-slate-600 dark:text-slate-400">
            لا يوجد خدام مقبولون حالياً. يمكنك إضافة خادم أو مسؤول فوراً من زر «إضافة مسؤول / خادم»،
            أو قبول طلبات التسجيل الواردة من صفحة «تسجيل عضوية».
          </div>
        )}

        {approvedUsers.map((u) => {
          const isAdminAccount = u.role === 'admin';
          const isSelf = u.id === currentUser?.id;
          const isConfirming = confirmDeleteId === u.id;
          const isExpanded = !isAdminAccount && expandedServantId === u.id;
          const activePermCount = countActiveServantPermissions(u);

          const dashboardPermissions: {
            key: keyof UserAccount;
            label: string;
            ariaLabel: string;
            enabled: boolean;
            activeBg: string;
            activeText: string;
          }[] = [
            {
              key: 'canTakeAttendance',
              label: 'تسجيل الحضور',
              ariaLabel: `صلاحية تسجيل الحضور لـ ${u.fullName}`,
              enabled: Boolean(u.canTakeAttendance),
              activeBg: 'bg-emerald-600',
              activeText: 'text-emerald-700 dark:text-emerald-400',
            },
            {
              key: 'canViewTodayAttendance',
              label: 'سجل حضور اليوم',
              ariaLabel: `صلاحية سجل حضور اليوم لـ ${u.fullName}`,
              enabled: Boolean(u.canViewTodayAttendance),
              activeBg: 'bg-teal-600',
              activeText: 'text-teal-700 dark:text-teal-400',
            },
            {
              key: 'canDoVisitation',
              label: 'الافتقاد والمتابعة',
              ariaLabel: `صلاحية الافتقاد لـ ${u.fullName}`,
              enabled: Boolean(u.canDoVisitation),
              activeBg: 'bg-[#C99B3B]',
              activeText: 'text-amber-700 dark:text-amber-400',
            },
            {
              key: 'canViewAbsenceTracking',
              label: 'متابعة الغياب',
              ariaLabel: `صلاحية متابعة الغياب لـ ${u.fullName}`,
              enabled: Boolean(u.canViewAbsenceTracking),
              activeBg: 'bg-orange-600',
              activeText: 'text-orange-700 dark:text-orange-400',
            },
            {
              key: 'canViewBirthdays',
              label: 'أعياد الميلاد',
              ariaLabel: `صلاحية أعياد الميلاد لـ ${u.fullName}`,
              enabled: Boolean(u.canViewBirthdays),
              activeBg: 'bg-rose-600',
              activeText: 'text-rose-700 dark:text-rose-400',
            },
            {
              key: 'canViewAttendanceByDate',
              label: 'سجل الحضور بالتاريخ',
              ariaLabel: `صلاحية سجل الحضور بالتاريخ لـ ${u.fullName}`,
              enabled: Boolean(u.canViewAttendanceByDate),
              activeBg: 'bg-indigo-600',
              activeText: 'text-indigo-700 dark:text-indigo-300',
            },
            {
              key: 'canViewAttendanceArchive',
              label: 'بيانات سجل الحضور',
              ariaLabel: `صلاحية بيانات سجل الحضور لـ ${u.fullName}`,
              enabled: Boolean(u.canViewAttendanceArchive),
              activeBg: 'bg-violet-600',
              activeText: 'text-violet-700 dark:text-violet-300',
            },
            {
              key: 'canViewMasterDatabase',
              label: 'قاعدة البيانات',
              ariaLabel: `صلاحية قاعدة البيانات لـ ${u.fullName}`,
              enabled: Boolean(u.canViewMasterDatabase),
              activeBg: 'bg-[#0E2A47]',
              activeText: 'text-[#0E2A47] dark:text-amber-300',
            },
          ];

          const memberActionPermissions: {
            key: keyof UserAccount;
            label: string;
            sub: string;
            ariaLabel: string;
            enabled: boolean;
            activeBg: string;
            activeText: string;
          }[] = [
            {
              key: 'canTakeAttendanceAllGenders',
              label: 'تسجيل الحضور للجنسين (شباب وشابات)',
              sub: 'يسمح للخادم بتسجيل حضور المخدومين من الجنس الآخر داخل تسجيل الحضور وحضور اليوم',
              ariaLabel: `صلاحية تسجيل الحضور للجنسين لـ ${u.fullName}`,
              enabled: Boolean(u.canTakeAttendanceAllGenders),
              activeBg: 'bg-emerald-700',
              activeText: 'text-emerald-700 dark:text-emerald-300',
            },
            {
              key: 'canAddMembers',
              label: 'إضافة مخدوم جديد',
              sub: 'زر الإضافة في تسجيل الحضور',
              ariaLabel: `صلاحية إضافة مخدوم جديد لـ ${u.fullName}`,
              enabled: Boolean(u.canAddMembers),
              activeBg: 'bg-indigo-600',
              activeText: 'text-indigo-700 dark:text-indigo-300',
            },
            {
              key: 'canEditMembers',
              label: 'تعديل وحذف بيانات المخدومين (تسجيل الحضور)',
              sub: 'التعديل والحذف من داشبورد تسجيل الحضور مع مزامنة فورية لقاعدة البيانات وكل الخدام',
              ariaLabel: `صلاحية تعديل وحذف بيانات المخدومين في تسجيل الحضور لـ ${u.fullName}`,
              enabled: Boolean(u.canEditMembers),
              activeBg: 'bg-sky-600',
              activeText: 'text-sky-700 dark:text-sky-300',
            },
            {
              key: 'canEditMembersInDatabase',
              label: 'تعديل وحذف بيانات المخدومين (قاعدة البيانات)',
              sub: 'تفعيل أزرار التعديل والحذف داخل داشبورد قاعدة البيانات لنفس القطاع',
              ariaLabel: `صلاحية تعديل وحذف بيانات المخدومين في قاعدة البيانات لـ ${u.fullName}`,
              enabled: Boolean(u.canEditMembersInDatabase),
              activeBg: 'bg-cyan-700',
              activeText: 'text-cyan-700 dark:text-cyan-300',
            },
            {
              key: 'canReviewIssuesInAttendance',
              label: 'إظهار الأخطاء والأسماء المكررة (تسجيل الحضور)',
              sub: 'إظهار العلامات الحمراء وتصفية الأسماء المكررة والأرقام الناقصة أو المفقودة في تسجيل الحضور',
              ariaLabel: `صلاحية إظهار الأخطاء والمشاكل في تسجيل الحضور لـ ${u.fullName}`,
              enabled: Boolean(u.canReviewIssuesInAttendance),
              activeBg: 'bg-red-600',
              activeText: 'text-red-700 dark:text-red-300',
            },
            {
              key: 'canReviewIssuesInDatabase',
              label: 'إظهار الأخطاء والأسماء المكررة (قاعدة البيانات)',
              sub: 'إظهار العلامات الحمراء وتصفية الأسماء المكررة والأرقام الناقصة أو المفقودة في قاعدة البيانات',
              ariaLabel: `صلاحية إظهار الأخطاء والمشاكل في قاعدة البيانات لـ ${u.fullName}`,
              enabled: Boolean(u.canReviewIssuesInDatabase),
              activeBg: 'bg-rose-700',
              activeText: 'text-rose-700 dark:text-rose-300',
            },
          ];

          return (
            <article
              key={u.id}
              data-testid={`servant-card-${u.id}`}
              className={`bg-white dark:bg-slate-900 border rounded-2xl shadow-sm overflow-hidden transition-colors ${
                isExpanded
                  ? 'border-[#C99B3B] ring-1 ring-[#C99B3B]/30'
                  : 'border-amber-200/70 dark:border-slate-800'
              }`}
            >
              {/* Compact Account Bar (Click servant or Permissions button to expand/collapse) */}
              <div className="px-4 sm:px-5 py-3.5 bg-amber-50/50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  {isAdminAccount ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#C99B3B] shrink-0" aria-hidden="true" />
                      <h3 className="text-sm sm:text-base font-bold text-[#0E2A47] dark:text-slate-100">
                        {u.fullName}
                      </h3>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#0E2A47] text-[#F2D17B]">
                        مسؤول · كل الصلاحيات مفعّلة
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setExpandedServantId((prev) => (prev === u.id ? null : u.id))}
                      aria-expanded={isExpanded}
                      aria-label={`عرض صلاحيات ${u.fullName}`}
                      className="text-start group flex flex-wrap items-center gap-2 cursor-pointer"
                    >
                      <UserCheck className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
                      <span className="text-sm sm:text-base font-bold text-[#0E2A47] dark:text-slate-100 group-hover:text-indigo-700 dark:group-hover:text-amber-300 transition-colors">
                        {u.fullName}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                          u.gender === 'male'
                            ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                        }`}
                      >
                        {u.gender === 'male' ? 'خادم · شباب' : 'خادمة · شابات'}
                      </span>
                      <span
                        data-testid={`servant-perm-count-${u.id}`}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                          activePermCount > 0
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {activePermCount} / 14 صلاحية
                      </span>
                    </button>
                  )}

                  <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-slate-600 dark:text-slate-400">
                    <span>
                      تليفون:{' '}
                      <span dir="ltr" className="inline-block font-mono tabular-nums font-semibold">
                        {u.phone || '—'}
                      </span>
                    </span>
                    {u.birthDate && (
                      <span>
                        ميلاد: <span className="font-mono tabular-nums">{u.birthDate}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Controls: Expand Permissions + Admin Role Switch + Edit / Delete */}
                <div className="flex flex-wrap items-center gap-2.5">
                  {!isAdminAccount && (
                    <button
                      type="button"
                      onClick={() => setExpandedServantId((prev) => (prev === u.id ? null : u.id))}
                      aria-expanded={isExpanded}
                      aria-label={`${isExpanded ? 'إخفاء' : 'فتح'} صلاحيات ${u.fullName}`}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                        isExpanded
                          ? 'bg-[#0E2A47] text-white border-[#0E2A47]'
                          : 'bg-white dark:bg-slate-900 text-[#0E2A47] dark:text-amber-200 border-amber-300/80 dark:border-slate-700 hover:bg-amber-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{isExpanded ? 'إخفاء الصلاحيات' : 'الصلاحيات'}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  )}

                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      صلاحية مسؤول
                    </span>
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
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(u)}
                      aria-label={`تعديل ${u.fullName}`}
                      className="p-2 text-slate-500 hover:text-[#0E2A47] dark:hover:text-white rounded-xl hover:bg-amber-100/70 dark:hover:bg-slate-800 cursor-pointer"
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
                            className="px-2.5 py-1 text-xs font-bold bg-red-600 text-white rounded-lg cursor-pointer"
                          >
                            حذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            aria-label="إلغاء"
                            className="p-1 text-slate-500 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(u.id)}
                          aria-label={`حذف ${u.fullName}`}
                          className="p-2 text-slate-400 hover:text-red-700 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      ))}
                  </div>
                </div>
              </div>

              {/* Collapsible Permissions Panel (Only shown when this servant is selected) */}
              {isExpanded && (
                <div
                  data-testid={`servant-permissions-panel-${u.id}`}
                  className="p-5 border-t border-amber-200/60 dark:border-slate-800 space-y-4 bg-white dark:bg-slate-900"
                >
                  {/* Group 1: Dashboard Visibility Switches */}
                  <div>
                    <p className="text-xs font-bold text-[#0E2A47] dark:text-amber-200 mb-2.5">
                      صلاحيات ظهور الداشبوردات (تُفعل وتُلغى لحظياً):
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {dashboardPermissions.map((perm) => (
                        <div
                          key={String(perm.key)}
                          className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border transition-colors ${
                            perm.enabled
                              ? 'bg-[#FCF9F2] dark:bg-slate-800/80 border-amber-300/80 dark:border-slate-700'
                              : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200/80 dark:border-slate-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#0E2A47] dark:text-slate-100 truncate">
                              {perm.label}
                            </p>
                            <p
                              className={`text-[10px] font-bold mt-0.5 ${
                                perm.enabled ? perm.activeText : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {perm.enabled ? 'مفعّلة' : 'ملغاة'}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={perm.enabled}
                            aria-label={perm.ariaLabel}
                            onClick={() =>
                              updateUser({
                                ...u,
                                [perm.key]: !perm.enabled,
                              })
                            }
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                              perm.enabled ? perm.activeBg : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                perm.enabled ? '-translate-x-6' : '-translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Group 2: Member Add / Edit / Delete & Data Issues Review Actions */}
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                    <p className="text-xs font-bold text-[#0E2A47] dark:text-amber-200 mb-2.5">
                      صلاحيات خاصة وإدارة بيانات المخدومين ومراجعة الأخطاء (لحظياً):
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {memberActionPermissions.map((perm) => (
                        <div
                          key={String(perm.key)}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors ${
                            perm.enabled
                              ? 'bg-indigo-50/40 dark:bg-slate-800/80 border-indigo-200 dark:border-slate-700'
                              : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200/80 dark:border-slate-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#0E2A47] dark:text-slate-100">
                              {perm.label}{' '}
                              <span
                                className={`ms-1 text-[10px] font-bold ${
                                  perm.enabled
                                    ? perm.activeText
                                    : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                ({perm.enabled ? 'مفعّلة' : 'ملغاة'})
                              </span>
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {perm.sub}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={perm.enabled}
                            aria-label={perm.ariaLabel}
                            onClick={() =>
                              updateUser({
                                ...u,
                                [perm.key]: !perm.enabled,
                              })
                            }
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                              perm.enabled ? perm.activeBg : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                perm.enabled ? '-translate-x-6' : '-translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Add/Edit Servant/Admin Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] bg-slate-950/65"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-modal-title"
        >
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl shadow-2xl p-6 max-h-[90dvh] overflow-y-auto">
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
                <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 space-y-3">
                  <p className="text-xs font-bold text-[#0E2A47] dark:text-amber-200">
                    صلاحيات ظهور الداشبوردات للخادم:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canTakeAttendance}
                        onChange={(e) => setCanTakeAttendance(e.target.checked)}
                      />
                      <span>تسجيل الحضور</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canViewTodayAttendance}
                        onChange={(e) => setCanViewTodayAttendance(e.target.checked)}
                      />
                      <span>سجل حضور اليوم</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canDoVisitation}
                        onChange={(e) => setCanDoVisitation(e.target.checked)}
                      />
                      <span>الافتقاد والمتابعة</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canViewAbsenceTracking}
                        onChange={(e) => setCanViewAbsenceTracking(e.target.checked)}
                      />
                      <span>متابعة الغياب</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canViewBirthdays}
                        onChange={(e) => setCanViewBirthdays(e.target.checked)}
                      />
                      <span>أعياد الميلاد</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canViewAttendanceByDate}
                        onChange={(e) => setCanViewAttendanceByDate(e.target.checked)}
                      />
                      <span>سجل الحضور بالتاريخ</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canViewAttendanceArchive}
                        onChange={(e) => setCanViewAttendanceArchive(e.target.checked)}
                      />
                      <span>بيانات سجل الحضور</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canViewMasterDatabase}
                        onChange={(e) => setCanViewMasterDatabase(e.target.checked)}
                      />
                      <span>قاعدة البيانات</span>
                    </label>
                  </div>

                  <div className="pt-2 border-t border-amber-200/70 dark:border-slate-800 space-y-2">
                    <p className="text-xs font-bold text-[#0E2A47] dark:text-amber-200">
                      صلاحيات خاصة وإدارة المخدومين ومراجعة الأخطاء:
                    </p>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canTakeAttendanceAllGenders}
                        onChange={(e) => setCanTakeAttendanceAllGenders(e.target.checked)}
                      />
                      <span>تسجيل الحضور للجنسين (شباب وشابات — حتى لغير جنس الخادم)</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canAddMembers}
                        onChange={(e) => setCanAddMembers(e.target.checked)}
                      />
                      <span>إضافة مخدوم جديد</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canEditMembers}
                        onChange={(e) => setCanEditMembers(e.target.checked)}
                      />
                      <span>تعديل وحذف بيانات المخدومين (في تسجيل الحضور)</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canEditMembersInDatabase}
                        onChange={(e) => setCanEditMembersInDatabase(e.target.checked)}
                      />
                      <span>تعديل وحذف بيانات المخدومين (في قاعدة البيانات)</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canReviewIssuesInAttendance}
                        onChange={(e) => setCanReviewIssuesInAttendance(e.target.checked)}
                      />
                      <span>إظهار الأخطاء والأسماء المكررة (في تسجيل الحضور)</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canReviewIssuesInDatabase}
                        onChange={(e) => setCanReviewIssuesInDatabase(e.target.checked)}
                      />
                      <span>إظهار الأخطاء والأسماء المكررة (في قاعدة البيانات)</span>
                    </label>
                  </div>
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
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] bg-slate-950/65"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cloud-sync-title"
        >
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl shadow-2xl p-6 space-y-4 max-h-[90dvh] overflow-y-auto">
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
