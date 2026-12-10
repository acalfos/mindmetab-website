/**
 * Mind & Metabolism: automated Google review system.
 *
 * Runs entirely inside the practice's Google Workspace (info@mindmetab.com), covered by Google's HIPAA
 * Business Associate Agreement (Gmail, Drive, Sheets, Apps Script). Works with no computer on.
 *
 * The owner's only job: add names and emails (type them in the "Add Patients" tab, or drop an
 * Excel/CSV file in the "Review Uploads" Drive folder). Everything else runs every hour on its own.
 */

var DEFAULTS = {
  MODE: 'TEST',                 // TEST: every email goes to TEST_RECIPIENT with a fake name. LIVE: real patients. PAUSED: nothing sent.
  TEST_RECIPIENT: '',            // set in the private Settings tab
  OWNER_EMAIL: '',               // set in the private Settings tab
  REVIEW_URL: 'https://mindmetab.com/review.html',
  PREFS_URL: 'https://mindmetab.com/review-preferences.html',
  PUBLIC_URL: 'https://script.google.com/macros/s/AKfycbwq0UxKC1ikUXe5qqSImpo5svrjxdfPUguumoedC69Y1R3cgCWdZEEshmJH_CPlYiPe/exec',
  STAFF_URL: 'https://script.google.com/a/macros/mindmetab.com/s/AKfycbxDT5YQaD3i_v27x7ZxIXY5s-zSsqTjjF-eM8YKu_w5ptQVeRp1IQxWd7RL-wCIqyef/exec',
  LOGO_URL: 'https://mindmetab.com/images/logo.jpeg',
  SENDER_NAME: 'Mind & Metabolism',
  MAX_EMAILS: 2,                // first email + one follow-up
  FOLLOWUP_DAYS: 7,
  DAILY_LIMIT: 25,
  SEND_DAYS: 'Mon,Tue,Wed,Thu,Fri,Sat', // usual days review emails go out (Pacific time)
  SEND_START_HOUR: 9,                   // usual window starts 9 AM
  SEND_END_HOUR: 18,                    // and ends 6 PM
  AUTO_REPLY_REVIEWS: 'YES',    // 4 and 5 star reviews get a reply automatically. 1 to 3 star replies wait for the owner's tap.
  ADMINS: 'info@mindmetab.com, info@calfosholdings.com', // see every patient on the staff page
  AUTHORIZED_USERS: '',          // optional: only these practice accounts may use the staff page (blank = any @mindmetab.com account)
  PREVIEW_RECIPIENTS: '',        // who gets sample emails (set in the private Settings tab)
  UPLOAD_FOLDER_ID: '',
  DASHBOARD_ID: '',
  GBP_LOCATION: '',
  REVIEWS_STATUS: '',
  LAST_RUN: '',
  LAST_RESULT: ''
};
var TAB = { SETTINGS: 'Settings', ADD: 'Add Patients', PATIENTS: 'Patients', LOG: 'Log' };
var P_HEAD = ['Email', 'Token', 'First name', 'Added', 'Status', 'Emails sent', 'Last sent', 'Next email', 'Note', 'Added by'];
var STATUS = Core.S;

function ss_() { return SpreadsheetApp.getActive(); }

function getSettings_() {
  var s = {}, sh = ss_().getSheetByName(TAB.SETTINGS);
  for (var k in DEFAULTS) s[k] = DEFAULTS[k];
  if (sh) sh.getDataRange().getValues().forEach(function (r) {
    if (r[0] in DEFAULTS && r[1] !== '') s[r[0]] = typeof DEFAULTS[r[0]] === 'number' ? Number(r[1]) : (r[1] instanceof Date ? r[1] : String(r[1]).trim());
  });
  return s;
}

function setSetting_(key, value) {
  var sh = ss_().getSheetByName(TAB.SETTINGS), v = sh.getDataRange().getValues();
  for (var i = 0; i < v.length; i++) if (v[i][0] === key) { sh.getRange(i + 1, 2).setValue(value); return; }
  sh.appendRow([key, value, '']);
}

// ---------- One-time setup ----------
function setup() {
  var ss = ss_();
  function tab(name, head) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (head && sh.getLastRow() === 0) { sh.appendRow(head); sh.setFrozenRows(1); sh.getRange(1, 1, 1, head.length).setFontWeight('bold'); }
    return sh;
  }
  var st = tab(TAB.SETTINGS, ['Setting', 'Value', 'What it does']);
  if (st.getLastRow() === 1) {
    var help = { MODE: 'TEST, LIVE or PAUSED. Stays TEST until the owner approves.',
      MAX_EMAILS: 'Emails per patient. 2 = first email + one follow-up.', DAILY_LIMIT: 'Most review emails sent in one day.',
      AUTO_REPLY_REVIEWS: 'YES = thank 4 and 5 star reviews automatically.',
      SEND_DAYS: 'Days emails go out, e.g. Tue,Thu', SEND_START_HOUR: 'Earliest hour (24h clock, Pacific). 10 = 10 AM',
      SEND_END_HOUR: 'Stop sending at this hour. 14 = 2 PM' };
    Object.keys(DEFAULTS).forEach(function (k) { st.appendRow([k, DEFAULTS[k], help[k] || '']); });
  }
  tab(TAB.ADD, ['Name', 'Email', 'Send on (optional date and time, e.g. 12/15/2026 10:00 AM)']);
  tab(TAB.PATIENTS, P_HEAD);
  tab(TAB.LOG, ['Time', 'Token', 'Event', 'Detail']);
  var blank = ss.getSheetByName('Sheet1'); if (blank && ss.getSheets().length > 1) ss.deleteSheet(blank);

  var s = getSettings_();
  if (!s.UPLOAD_FOLDER_ID) {
    var f = DriveApp.createFolder('Review Uploads (drop Excel or CSV here)');
    f.createFolder('Processed');
    setSetting_('UPLOAD_FOLDER_ID', f.getId());
  }
  if (!s.DASHBOARD_ID) setSetting_('DASHBOARD_ID', SpreadsheetApp.create('Review System Dashboard (no patient info)').getId());

  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('run').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('weeklySummary').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).inTimezone('America/Los_Angeles').create();
  updateDashboard_(null);
  return 'Setup done';
}

// ---------- Hourly job ----------
function run() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return 'busy';
  var s = getSettings_(), result, rv = null;
  try {
    var added = importTab_() + importFolder_(s);
    var bounced = checkBounces_();
    var stops = checkStopReplies_();
    var sent = s.MODE === 'PAUSED' ? 0 : sendDue_(s);
    try { rv = Reviews.check(s); } catch (e) { rv = { status: 'Review check error: ' + e.message }; }
    result = 'OK: added ' + added + ', sent ' + sent + ', bounces ' + bounced + ', opt-out replies ' + stops + ' (' + s.MODE + ')';
  } catch (err) {
    result = 'ERROR: ' + err.message;
    if (String(s.LAST_RESULT).indexOf('ERROR') !== 0)   // alert once, not every hour
      MailApp.sendEmail(s.OWNER_EMAIL, 'Review system needs attention',
        'The review system hit an error and paused safely.\n\nError: ' + err.message + '\n\nNo patient information is included in this alert.');
  } finally {
    setSetting_('LAST_RUN', new Date());
    setSetting_('LAST_RESULT', result);
    if (rv && rv.status) setSetting_('REVIEWS_STATUS', rv.status);
    try { updateDashboard_(rv); } catch (e) {}
    lock.releaseLock();
  }
  return result;
}

// ---------- Adding patients ----------
function addPeople_(people, source, addedBy) {
  if (!people.length) return 0;
  var pat = ss_().getSheetByName(TAB.PATIENTS), data = pat.getDataRange().getValues();
  var res = Core.enroll(people, data.slice(1), new Date(), Core.makeToken);
  var rows = res.rows.map(function (r) { return r.concat([addedBy || source]); });
  if (rows.length) pat.getRange(pat.getLastRow() + 1, 1, rows.length, P_HEAD.length).setValues(rows);
  rows.forEach(function (r) { log_(r[1], r[4] === STATUS.SKIPPED ? 'skipped' : 'added', source + (r[8] ? ', ' + r[8] : '')); });
  res.revive.forEach(function (v) {                         // re-added after a cancel (nothing was ever sent)
    var r = data[v.index + 1];
    r[2] = v.first || r[2]; r[3] = new Date(); r[4] = STATUS.QUEUED; r[7] = v.next; r[8] = v.note; r[9] = addedBy || source;
    pat.getRange(v.index + 2, 1, 1, P_HEAD.length).setValues([r]);
    log_(r[1], 'added', source + ', re-added after cancel');
  });
  if (res.duplicates) log_('', 'duplicates_ignored', res.duplicates + ' from ' + source);
  return rows.length + res.revive.length;
}

function importTab_() {
  var sh = ss_().getSheetByName(TAB.ADD);
  if (!sh || sh.getLastRow() < 2) return 0;
  var values = sh.getDataRange().getValues();
  var n = addPeople_(Core.parseRows(values), 'typed list');
  sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();   // patient data does not sit in the entry tab
  return n;
}

function importFolder_(s) {
  if (!s.UPLOAD_FOLDER_ID) return 0;
  var folder = DriveApp.getFolderById(s.UPLOAD_FOLDER_ID);
  var done = folder.getFoldersByName('Processed').hasNext() ? folder.getFoldersByName('Processed').next() : folder.createFolder('Processed');
  var files = folder.getFiles(), n = 0;
  while (files.hasNext()) {
    var f = files.next(), type = f.getMimeType(), values = null;
    if (type === 'text/csv' || /\.csv$/i.test(f.getName())) {
      values = Utilities.parseCsv(f.getBlob().getDataAsString());
    } else if (type === MimeType.GOOGLE_SHEETS) {
      values = SpreadsheetApp.openById(f.getId()).getSheets()[0].getDataRange().getValues();
    } else if (/spreadsheetml|ms-excel/.test(type) || /\.xlsx?$/i.test(f.getName())) {
      var copy = Drive.Files.copy({ name: 'tmp-import', mimeType: MimeType.GOOGLE_SHEETS }, f.getId());
      values = SpreadsheetApp.openById(copy.id).getSheets()[0].getDataRange().getValues();
      DriveApp.getFileById(copy.id).setTrashed(true);
    }
    if (values) n += addPeople_(Core.parseRows(values), 'uploaded file');
    f.moveTo(done);
  }
  return n;
}

// ---------- Sending ----------
function sentToday_() {
  var today = Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM-dd'), n = 0;
  ss_().getSheetByName(TAB.LOG).getDataRange().getValues().forEach(function (l) {
    if ((l[2] === 'sent_initial' || l[2] === 'sent_followup') && l[0] instanceof Date &&
        Utilities.formatDate(l[0], 'America/Los_Angeles', 'yyyy-MM-dd') === today) n++;
  });
  return n;
}

function sendDue_(s) {
  var pat = ss_().getSheetByName(TAB.PATIENTS), data = pat.getDataRange().getValues(), now = new Date();
  var pt = Utilities.formatDate(now, 'America/Los_Angeles', 'u H').split(' ');
  var plan = Core.plan(data.slice(1), now, s, s.DAILY_LIMIT - sentToday_(), Core.inSendWindow(Number(pt[0]), Number(pt[1]), s));
  if (!plan.length) return 0;
  var sig = signature_(), logo = logo_();
  var sent = 0;
  plan.forEach(function (p) {
    var row = data[p.index + 1], test = s.MODE !== 'LIVE';
    var mail = Templates.build(p.kind, test ? 'Taylor' : row[2], row[1], s, sig);
    var opts = { name: s.SENDER_NAME, htmlBody: mail.html, replyTo: 'info@mindmetab.com' };
    if (logo) opts.inlineImages = { logo: logo };
    try {
      GmailApp.sendEmail(test ? s.TEST_RECIPIENT : row[0], (test ? '[TEST] ' : '') + mail.subject, mail.text, opts);
      pat.getRange(p.index + 2, 1, 1, P_HEAD.length).setValues([Core.afterSend(row, now, s)]);
      log_(row[1], p.kind === 'initial' ? 'sent_initial' : 'sent_followup', test ? 'test' : '');
      sent++;
    } catch (err) {
      row[4] = STATUS.FAILED; row[7] = ''; row[8] = 'Send failed: ' + String(err.message).slice(0, 80);
      pat.getRange(p.index + 2, 1, 1, P_HEAD.length).setValues([row]);
      log_(row[1], 'failed', String(err.message).slice(0, 80));
    }
  });
  return sent;
}

// ---------- Failed deliveries ----------
function checkBounces_() {
  var threads = GmailApp.search('from:(mailer-daemon OR postmaster) newer_than:2d', 0, 50);
  if (!threads.length) return 0;
  var bodies = [];
  threads.forEach(function (t) { t.getMessages().forEach(function (m) { bodies.push(m.getPlainBody().toLowerCase()); }); });
  var pat = ss_().getSheetByName(TAB.PATIENTS), data = pat.getDataRange().getValues(), n = 0;
  for (var i = 1; i < data.length; i++) {
    var email = String(data[i][0]).toLowerCase();
    if (!data[i][6] || [STATUS.ACTIVE, STATUS.FINISHED].indexOf(data[i][4]) < 0) continue;
    if (bodies.some(function (b) { return b.indexOf(email) >= 0; })) {
      data[i][4] = STATUS.BOUNCED; data[i][7] = ''; data[i][8] = 'Email bounced';
      pat.getRange(i + 1, 1, 1, P_HEAD.length).setValues([data[i]]);
      log_(data[i][1], 'bounced', ''); n++;
    }
  }
  return n;
}

// ---------- Replies that say "stop" ----------
function checkStopReplies_() {
  var threads = GmailApp.search('in:inbox newer_than:2d subject:"Mind & Metabolism"', 0, 50);
  if (!threads.length) return 0;
  var pat = ss_().getSheetByName(TAB.PATIENTS), data = pat.getDataRange().getValues(), idx = {}, n = 0;
  for (var i = 1; i < data.length; i++) idx[String(data[i][0]).toLowerCase()] = i;
  threads.forEach(function (t) {
    t.getMessages().forEach(function (m) {
      var from = (m.getFrom().match(/<([^>]+)>/) || [null, m.getFrom()])[1].toLowerCase().trim();
      var i = idx[from];
      if (i === undefined || data[i][4] === STATUS.OPTOUT) return;
      var first = m.getPlainBody().trim().split(/\n/)[0].toLowerCase();
      if (/^\W*(stop|remove|unsubscribe|no more|please stop)\b/.test(first)) {
        data[i] = Core.applyChoice(data[i], 'stop', new Date());
        pat.getRange(i + 1, 1, 1, P_HEAD.length).setValues([data[i]]);
        log_(data[i][1], 'opted_out', 'by reply'); n++;
      }
    });
  });
  return n;
}

// ---------- Web links (patient choice, owner reply approval) ----------
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.r && p.k) return HtmlService.createHtmlOutput(Reviews.approve(p.r, p.k)).setTitle('Mind & Metabolism');
  if (p.t || p.a) {
    var out = { ok: false };
    if (/^[a-f0-9]{32}$/.test(p.t || '') && (p.a === 'done' || p.a === 'stop')) out.ok = recordChoice_(p.t, p.a);
    return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
  }
  // Staff page: only opens for someone signed in to a practice Google account.
  if (!isStaff_()) return HtmlService.createHtmlOutput('<p style="font-family:Arial;text-align:center;margin-top:60px">Please sign in with your Mind &amp; Metabolism Google account and use the staff link.</p>').setTitle('Mind & Metabolism');
  return HtmlService.createHtmlOutputFromFile('Entry').setTitle('Add a patient | Mind & Metabolism')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// ---------- Staff page (signed-in practice accounts only) ----------
function staffEmail_() { try { return String(Session.getActiveUser().getEmail() || '').toLowerCase(); } catch (x) { return ''; } }
function listOf_(v) { return String(v || '').toLowerCase().split(/[\s,;]+/).filter(Boolean); }
function isAdmin_(email) { return listOf_(getSettings_().ADMINS).indexOf(email) >= 0; }
function isStaff_() {
  var e = staffEmail_();
  if (!/@(mindmetab|calfosholdings)\.com$/i.test(e)) return false;
  var allow = listOf_(getSettings_().AUTHORIZED_USERS);
  return !allow.length || allow.indexOf(e) >= 0 || isAdmin_(e);
}
function requireStaff_() { if (!isStaff_()) throw new Error('Please sign in with an authorized Mind & Metabolism Google account.'); return staffEmail_(); }
function canTouch_(row, user) { return isAdmin_(user) || String(row[9]).toLowerCase() === user; }
var EMAIL_OK = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;
function whenFrom_(v) {
  if (!v.date) return { ok: true, when: null };
  var w = Core.parseLocal(v.date + 'T' + (v.time || '10:00'));
  if (!w) return { ok: false, msg: 'Please check the date and time.' };
  if (w.getTime() < Date.now() - 60000) return { ok: false, msg: 'That date and time has already passed.' };
  return { ok: true, when: w };
}
function fmt_(d) { return Utilities.formatDate(d, 'America/Los_Angeles', "EEE MMM d 'at' h:mm a"); }

function addBatchFromPage(rows) {
  var user = requireStaff_();
  if (!rows || !rows.length) return { results: [] };
  if (rows.length > 100) throw new Error('Please add up to 100 patients at a time.');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var results = rows.map(function (v) {
      var email = String(v.email || '').trim().toLowerCase();
      if (!EMAIL_OK.test(email)) return { ok: false, message: 'Email doesn\'t look right.' };
      var w = whenFrom_(v); if (!w.ok) return { ok: false, message: w.msg };
      var n = addPeople_([{ email: email, first: Core.firstName(v.first, ''), when: w.when }], 'staff page', user);
      if (!n) return { ok: false, message: 'Already emailed before, so they won\'t be emailed again.' };
      return { ok: true, message: w.when ? 'Scheduled for ' + fmt_(w.when) + '.' : 'Will go out at the next sending time.' };
    });
    return { results: results };
  } finally { lock.releaseLock(); }
}

function listForPage() {
  var user = requireStaff_(), admin = isAdmin_(user), s = getSettings_(), now = Date.now();
  var all = ss_().getSheetByName(TAB.PATIENTS).getDataRange().getValues().slice(1);
  var counts = { sched: 0, pend: 0, sent: 0, done: 0 }, rows = [];
  all.forEach(function (r) {
    if (!canTouch_(r, user)) return;
    var st = r[4], next = r[7] instanceof Date ? r[7] : null, sentN = Number(r[5]) || 0, group, status = st, when = '';
    if (st === STATUS.QUEUED && next && next.getTime() > now) { group = 'sched'; status = 'Scheduled'; when = fmt_(next); }
    else if (st === STATUS.QUEUED) { group = 'pend'; status = 'Sending soon'; when = 'Next sending time'; }
    else if (st === STATUS.ACTIVE) { group = 'pend'; status = 'Reminder scheduled'; when = 'Reminder ' + (next ? fmt_(next) : ''); }
    else if (st === STATUS.FINISHED || st === STATUS.DONE) { group = 'sent'; status = st === STATUS.DONE ? 'Said they left a review' : 'Complete'; }
    else { group = 'off'; }
    if (!when && r[6] instanceof Date) when = 'Sent ' + Utilities.formatDate(r[6], 'America/Los_Angeles', 'MMM d');
    if (sentN) counts.sent += sentN;
    if (st === STATUS.DONE) counts.done++;
    if (group === 'sched') counts.sched++; if (group === 'pend') counts.pend++;
    rows.push({ token: r[1], first: r[2] || '', email: r[0], when: when, status: status, group: group,
      date: next ? Utilities.formatDate(next, 'America/Los_Angeles', 'yyyy-MM-dd') : '', time: next ? Utilities.formatDate(next, 'America/Los_Angeles', 'HH:mm') : '',
      canEdit: st === STATUS.QUEUED, canCancel: st === STATUS.QUEUED });
  });
  rows.reverse();
  return { user: user, admin: admin, counts: counts, rows: rows.slice(0, 300),
           dashboard: admin ? 'https://docs.google.com/spreadsheets/d/' + s.DASHBOARD_ID : '' };
}

function updateFromPage(token, v) {
  var user = requireStaff_();
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var pat = ss_().getSheetByName(TAB.PATIENTS), data = pat.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (data[i][1] !== token) continue;
      if (!canTouch_(data[i], user)) return { ok: false, message: 'You can only change patients you added.' };
      if (data[i][4] !== STATUS.QUEUED) return { ok: false, message: 'This email already went out, so it can\'t be edited. You can still cancel the reminder.' };
      var email = String(v.email || '').trim().toLowerCase();
      if (!EMAIL_OK.test(email)) return { ok: false, message: 'Email doesn\'t look right.' };
      for (var j = 1; j < data.length; j++) if (j !== i && String(data[j][0]).toLowerCase() === email && !(data[j][4] === STATUS.CANCELLED && !(Number(data[j][5]) > 0))) return { ok: false, message: 'That email is already in the system.' };
      var w = whenFrom_(v); if (!w.ok) return { ok: false, message: w.msg };
      data[i][0] = email; data[i][2] = Core.firstName(v.first, '');
      data[i][7] = w.when || new Date(); data[i][8] = w.when ? Core.SCHEDULED : '';
      pat.getRange(i + 1, 1, 1, P_HEAD.length).setValues([data[i]]);
      log_(token, 'edited', 'staff page');
      return { ok: true };
    }
    return { ok: false, message: 'Not found.' };
  } finally { lock.releaseLock(); }
}

function cancelFromPage(token) {
  var user = requireStaff_();
  var pat = ss_().getSheetByName(TAB.PATIENTS), data = pat.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) if (data[i][1] === token && canTouch_(data[i], user) && data[i][4] === STATUS.QUEUED && !(Number(data[i][5]) > 0)) {
    data[i][4] = STATUS.CANCELLED; data[i][7] = ''; data[i][8] = 'Cancelled by ' + user;
    pat.getRange(i + 1, 1, 1, P_HEAD.length).setValues([data[i]]);
    log_(token, 'cancelled', 'staff page');
    return true;
  }
  return false;
}

// ---------- Sample emails (sent by this script, so links behave exactly like real ones) ----------
// The sending account's live Gmail signature (needs the Gmail advanced service). Falls back to a plain one if unreadable.
function signature_() {
  try {
    var me = Session.getEffectiveUser().getEmail();
    var html = Gmail.Users.Settings.SendAs.get('me', me).signature;
    if (html) return { html: html, text: Templates.sigText(html) };
  } catch (e) {}
  return null;
}

function logo_() {
  try { return UrlFetchApp.fetch(getSettings_().LOGO_URL).getBlob().setName('logo.jpeg'); } catch (e) { return null; }
}

function sendSamplesTo_(to) {
  var s = getSettings_(), sig = signature_(), logo = logo_();
  ['initial', 'followup'].forEach(function (kind) {
    var mail = Templates.build(kind, 'Taylor', '0123456789abcdef0123456789abcdef', s, sig);
    to.forEach(function (addr) {
      var o = { name: s.SENDER_NAME, htmlBody: mail.html, replyTo: 'info@mindmetab.com' };
      if (logo) o.inlineImages = { logo: logo };
      GmailApp.sendEmail(addr, '[SAMPLE] ' + mail.subject, mail.text, o);
    });
  });
  return 'Sent samples to ' + to.join(', ');
}

function sendSamplePreview() { return sendSamplesTo_(listOf_(getSettings_().PREVIEW_RECIPIENTS)); }

// Samples to the owner's private test address only.
function sendSampleToOwner() { return sendSamplesTo_([getSettings_().TEST_RECIPIENT]); }

function recordChoice_(token, action) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var pat = ss_().getSheetByName(TAB.PATIENTS), data = pat.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (data[i][1] !== token) continue;
      data[i] = Core.applyChoice(data[i], action, new Date());
      pat.getRange(i + 1, 1, 1, P_HEAD.length).setValues([data[i]]);
      log_(token, action === 'done' ? 'said_done' : 'opted_out', 'link');
      return true;
    }
    return false;
  } finally { lock.releaseLock(); }
}

function log_(token, event, detail) {
  ss_().getSheetByName(TAB.LOG).appendRow([new Date(), token, event, detail || '']);
}

// ---------- Dashboard (counts only, no names or emails) ----------
function updateDashboard_(rv) {
  var s = getSettings_();
  if (!s.DASHBOARD_ID) return;
  var m = Core.metrics(ss_().getSheetByName(TAB.PATIENTS).getDataRange().getValues().slice(1),
                       ss_().getSheetByName(TAB.LOG).getDataRange().getValues().slice(1));
  var d = SpreadsheetApp.openById(s.DASHBOARD_ID);
  var sh = d.getSheetByName('Dashboard') || d.insertSheet('Dashboard', 0);
  var g = Reviews.summary(d);
  var last = s.LAST_RUN instanceof Date ? s.LAST_RUN : new Date(s.LAST_RUN);
  var status = s.MODE === 'PAUSED' ? 'Paused' : String(s.LAST_RESULT).indexOf('ERROR') === 0 ? 'Needs attention: ' + s.LAST_RESULT
    : (isNaN(last) || Date.now() - last.getTime() > 3 * 3600000) ? 'Not run in the last 3 hours' : 'Running normally';
  var rows = [
    ['MIND & METABOLISM REVIEW SYSTEM', ''], ['Last updated', new Date()], ['', ''],
    ['AUTOMATION', ''], ['Status', status], ['Mode', s.MODE], ['Last result', s.LAST_RESULT],
    ['Google review monitoring', s.REVIEWS_STATUS || 'Not checked yet'], ['', ''],
    ['REVIEW EMAILS', ''], ['Patients added', m.total], ['Eligible (valid email)', m.eligible],
    ['First emails sent', m.initial], ['Follow-ups sent', m.followups], ['Waiting to be sent', m.queued],
    ['Said they left a review', m.done], ['Opted out', m.optout], ['Failed or bounced', m.failed], ['', ''],
    ['GOOGLE REVIEWS', ''], ['Total reviews', g.total], ['Average rating', g.average],
    ['New in the last 30 days', g.last30], ['Replies posted', g.replied], ['Replies waiting for your OK', g.pending]
  ];
  sh.clear();
  sh.getRange(1, 1, rows.length, 2).setValues(rows);
  [1, 4, 10, 20].forEach(function (r) { sh.getRange(r, 1).setFontWeight('bold'); });
  sh.setColumnWidth(1, 300); sh.setColumnWidth(2, 380);
  var start = rows.length + 2;
  var monthly = [['Month', 'First emails', 'Follow-ups', 'Said done', 'Opted out', 'Failed']].concat(m.byMonth);
  sh.getRange(start, 1, monthly.length, 6).setValues(monthly);
  sh.getRange(start, 1, 1, 6).setFontWeight('bold');
  var blank = d.getSheetByName('Sheet1'); if (blank && d.getSheets().length > 1) d.deleteSheet(blank);
}

// ---------- Weekly summary to the owner (counts only) ----------
function weeklySummary() {
  var s = getSettings_();
  var m = Core.metrics(ss_().getSheetByName(TAB.PATIENTS).getDataRange().getValues().slice(1),
                       ss_().getSheetByName(TAB.LOG).getDataRange().getValues().slice(1));
  var g = Reviews.summary(SpreadsheetApp.openById(s.DASHBOARD_ID));
  var body =
    'GOOGLE REVIEWS\n' +
    'Total reviews: ' + g.total + '\nAverage rating: ' + g.average + '\nNew this week: ' + g.last7 +
    '\nReplies posted: ' + g.replied + '\nReplies waiting for your OK: ' + g.pending +
    '\n\nREVIEW EMAILS THIS WEEK\n' +
    'First emails: ' + m.week.initial + '\nFollow-ups: ' + m.week.followups + '\nSaid they left a review: ' + m.week.done +
    '\nOpted out: ' + m.week.optout + '\nFailed or bounced: ' + m.week.failed +
    '\n\nALL TIME\nPatients added: ' + m.total + '\nFirst emails: ' + m.initial + '\nFollow-ups: ' + m.followups +
    '\nSaid done: ' + m.done + '\nOpted out: ' + m.optout + '\nFailed or bounced: ' + m.failed +
    '\n\nSystem: ' + s.LAST_RESULT + ' (' + s.MODE + ' mode)\nReview monitoring: ' + (s.REVIEWS_STATUS || 'not checked') +
    '\n\nAdd patients: ' + s.STAFF_URL +
    '\nDashboard: https://docs.google.com/spreadsheets/d/' + s.DASHBOARD_ID +
    '\n\nNo patient names or emails are included in this summary.';
  MailApp.sendEmail(s.OWNER_EMAIL, 'Weekly review report: ' + g.total + ' Google reviews, ' + g.last7 + ' new', body);
}

// ---------- Go live: remove synthetic test patients (example.com) and switch MODE to LIVE ----------
function goLive() {
  var pat = ss_().getSheetByName(TAB.PATIENTS), data = pat.getDataRange().getValues(), tokens = {}, removed = 0;
  for (var i = data.length - 1; i >= 1; i--) {
    if (/@example\.com$/i.test(String(data[i][0]))) { tokens[data[i][1]] = 1; pat.deleteRow(i + 1); removed++; }
  }
  var lg = ss_().getSheetByName(TAB.LOG), lv = lg.getDataRange().getValues();
  for (var j = lv.length - 1; j >= 1; j--) if (tokens[lv[j][1]]) lg.deleteRow(j + 1);
  setSetting_('MODE', 'LIVE');
  updateDashboard_(null);
  return 'Removed ' + removed + ' test patients. MODE = LIVE';
}

// ---------- One-time cleanup: remove entries that were cancelled before any email went out ----------
function clearCancelledUnsent() {
  var pat = ss_().getSheetByName(TAB.PATIENTS), data = pat.getDataRange().getValues(), n = 0;
  for (var i = data.length - 1; i >= 1; i--) if (data[i][4] === STATUS.CANCELLED && !(Number(data[i][5]) > 0)) { pat.deleteRow(i + 1); n++; }
  updateDashboard_(null);
  return 'Removed ' + n;
}
