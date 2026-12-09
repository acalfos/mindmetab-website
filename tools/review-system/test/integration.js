// Runs the real Apps Script files against fake Google services. SYNTHETIC patients and reviews only.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const dir = path.join(__dirname, '..', 'apps-script');

function Sheet(name) {
  const v = []; const width = () => Math.max(0, ...v.map(r => r.length));
  const rng = (r, c, nr = 1, nc = 1) => ({
    getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (v[r - 1 + i] || [])[c - 1 + j] ?? '')),
    setValues: vals => vals.forEach((row, i) => { v[r - 1 + i] = v[r - 1 + i] || []; row.forEach((x, j) => v[r - 1 + i][c - 1 + j] = x); }),
    setValue: x => { v[r - 1] = v[r - 1] || []; v[r - 1][c - 1] = x; },
    clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (v[r - 1 + i]) v[r - 1 + i][c - 1 + j] = ''; },
    setFontWeight() { return this; } });
  return { name, v, appendRow: r => v.push(r.slice()), getLastRow: () => v.length, getLastColumn: () => width(),
    getDataRange: () => rng(1, 1, Math.max(v.length, 1), Math.max(width(), 1)), getRange: rng,
    setFrozenRows() {}, setColumnWidth() {}, clear: () => v.splice(0) };
}
function Book(id, firstSheet = 'Sheet1') {
  const sheets = [Sheet(firstSheet)];
  return { sheets, getId: () => id, getSheetByName: n => sheets.find(s => s.name === n) || null,
    insertSheet: n => { const s = Sheet(n); sheets.push(s); return s; }, getSheets: () => sheets,
    deleteSheet: s => sheets.splice(sheets.indexOf(s), 1) };
}
const books = { MAIN: Book('MAIN'), DASH: Book('DASH') };
let clock = new Date('2027-01-05T19:00:00Z');      // Tuesday 11am PT
class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [clock.getTime()])); } static now() { return clock.getTime(); } }

// Fake Drive upload folder
const files = []; const processed = [];
const folder = { getId: () => 'FOLDER', createFile: b => files.push(fakeFile(b.name, b.type, b.text)), createFolder: () => ({ moveTo() {} }), getFoldersByName: () => ({ hasNext: () => true, next: () => 'PROCESSED' }),
  getFiles: () => { const list = files.splice(0); let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; } };
const fakeFile = (name, mime, content) => ({ getName: () => name, getMimeType: () => mime, getId: () => name,
  getBlob: () => ({ getDataAsString: () => content }), moveTo: f => processed.push(name) });

// Fake Google Business Profile API
let apiApproved = false, reviews = [], posted = [];
const resp = (code, obj) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(obj), getBlob: () => ({ setName() { return this; } }) });
function fetch(url, opt = {}) {
  if (url.includes('logo')) return resp(200, {});
  if (!apiApproved) return resp(403, { error: { message: 'Quota exceeded or API not enabled' } });
  if (url.includes('/v1/accounts') && !url.includes('locations')) return resp(200, { accounts: [{ name: 'accounts/111' }] });
  if (url.includes('/locations?')) return resp(200, { locations: [{ name: 'locations/222', title: 'Mind & Metabolism Wellness Clinic' }] });
  if (opt.method === 'put') { posted.push({ url, text: JSON.parse(opt.payload).comment }); return resp(200, {}); }
  if (url.includes('/reviews')) return resp(200, { reviews, totalReviewCount: reviews.length, averageRating: reviews.reduce((a, r) => a + ({ FIVE: 5, FOUR: 4, THREE: 3, TWO: 2, ONE: 1 }[r.starRating]), 0) / (reviews.length || 1) });
  return resp(404, {});
}
const sent = [], owner = [], props = {};
let activeUser = '';
let inbox = [], gbpNotices = [];
const ctx = {
  Date: FakeDate, Math, JSON, String, Number, Object, Array, RegExp, isNaN, Error, console, encodeURIComponent,
  SpreadsheetApp: { getActive: () => books.MAIN, create: () => books.DASH, openById: id => books[id] || Book(id) },
  DriveApp: { createFolder: () => folder, getFolderById: () => folder, getFileById: () => ({ setTrashed() {} }) },
  Drive: { Files: { copy: () => ({ id: 'XLSX' }) } },
  MimeType: { GOOGLE_SHEETS: 'application/vnd.google-apps.spreadsheet' },
  ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, WeekDay: { MONDAY: 1 }, getOAuthToken: () => 'tok',
    getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/X/exec' }),
    newTrigger: () => { const t = { timeBased: () => t, everyHours: () => t, onWeekDay: () => t, atHour: () => t, inTimezone: () => t, create: () => t }; return t; } },
  LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ setProperty: (k, v) => props[k] = v, getProperty: k => props[k] || null, deleteProperty: k => delete props[k] }) },
  UrlFetchApp: { fetch },
  GmailApp: { sendEmail: (to, subj, text, o) => { if (to.startsWith('fail')) throw new Error('Invalid email'); sent.push({ to, subj, o }); },
    search: q => q.includes('businessprofile') ? gbpNotices.splice(0) : q.includes('mailer-daemon') || q.includes('in:inbox') ? inbox.filter(m => q.includes('mailer') === m.bounce) : [],
    getUserLabelByName: () => null, createLabel: () => ({}) },
  MailApp: { sendEmail: (a, b, c) => owner.push(typeof a === 'object' ? a : { to: a, subject: b, body: c }) },
  ContentService: { createTextOutput: s => ({ setMimeType: () => s }), MimeType: { JSON: 1 } },
  HtmlService: { createHtmlOutput: h => ({ setTitle: () => h }), createHtmlOutputFromFile: f => ({ setTitle: () => ({ addMetaTag: () => 'PAGE:' + f }) }) },
  Session: { getActiveUser: () => ({ getEmail: () => activeUser }) },
  Utilities: { computeDigest: () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 256) - 128), getUuid: () => Math.random() + '',
    DigestAlgorithm: { SHA_256: 1 }, base64Decode: b => Buffer.from(b, 'base64').toString(), newBlob: (text, type, name) => ({ text, type, name }), parseCsv: t => t.trim().split('\n').map(l => l.split(',')),
    formatDate: (d, tz, f) => { const x = new Date(d.getTime() - 8 * 3600000);
      return f === 'u H' ? (x.getUTCDay() || 7) + ' ' + x.getUTCHours() : x.toISOString().slice(0, 10); } }
};
vm.createContext(ctx);
for (const f of ['Core.gs', 'Templates.gs', 'Reviews.gs', 'Code.gs']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; };
const tab = n => books.MAIN.getSheetByName(n), P = () => tab('Patients').v.slice(1);
const dashVal = label => (books.DASH.getSheetByName('Dashboard').v.find(r => r[0] === label) || [])[1];
const hour = h => { clock = new Date(clock.getTime() + h * 3600000); return ctx.run(); };

ok(ctx.setup() === 'Setup done', 'setup');

// 1) Owner types two patients, and drops a CSV of 30 (one overlaps)
tab('Add Patients').appendRow(['Jane Test', 'jane.test@example.com']);
tab('Add Patients').appendRow(['Teen Parent', 'jane.test@example.com']);
const csv = ['Name,Email'].concat(Array.from({ length: 30 }, (_, i) => `Person${i} Test,p${i}.test@example.com`), ['Jane Test,JANE.test@example.com']).join('\n');
files.push(fakeFile('patients.csv', 'text/csv', csv));
let r = ctx.run();
ok(/added 31, sent 25/.test(r), 'first hour: 31 unique added, 25 sent (daily cap): ' + r);
ok(processed.includes('patients.csv'), 'uploaded file moved to Processed');
ok(tab('Add Patients').v.slice(1).every(x => x.join('') === ''), 'typed list cleared after import');
ok(sent.every(m => m.to === 'owner-email@example.com' && m.subj === '[TEST] Thank you from Mind & Metabolism'), 'TEST mode: only to owner test inbox');
ok(sent.every(m => m.o.htmlBody.includes('Hi Taylor,') && !/Person\d|Jane/.test(m.o.htmlBody)), 'TEST mode: fake name only');
r = hour(1); ok(/sent 0/.test(r), 'cap holds for the rest of the day: ' + r);

// 2) Re-upload the same list next day: no duplicates
clock = new Date('2027-01-06T19:00:00Z');
files.push(fakeFile('patients-updated.csv', 'text/csv', csv + '\nNew Person,new.test@example.com'));
r = ctx.run();
ok(/added 1, sent 7/.test(r), 'updated list adds only the new person; the other 6 waiting go out: ' + r);
ok(P().length === 32, '32 patients, no duplicates');

// 3) Patient taps "done", another replies STOP, one bounces
const jane = P().find(p => p[0] === 'jane.test@example.com');
ok(JSON.parse(ctx.doGet({ parameter: { t: jane[1], a: 'done' } })).ok, 'done link');
ok(!JSON.parse(ctx.doGet({ parameter: { t: 'nope', a: 'stop' } })).ok, 'junk token rejected');
const msg = (from, body, bounce) => ({ bounce, getMessages: () => [{ getFrom: () => from, getPlainBody: () => body }] });
inbox = [msg('P One <p1.test@example.com>', 'Stop please', false), msg('mailer-daemon@googlemail.com', 'Address not found: p2.test@example.com', true)];
clock = new Date('2027-01-07T19:00:00Z'); ctx.run(); inbox = [];
ok(P().find(p => p[0] === 'p1.test@example.com')[4] === 'Opted out', 'STOP reply opts out');
ok(P().find(p => p[0] === 'p2.test@example.com')[4] === 'Bounced', 'bounce recorded');

// 4) Run hourly for 3 weeks
for (let i = 0; i < 24 * 21; i++) hour(1);
const counts = {}; tab('Log').v.slice(1).filter(l => /^sent_/.test(l[2])).forEach(l => counts[l[1]] = (counts[l[1]] || 0) + 1);
ok(counts[jane[1]] === 1, 'Jane (said done): 1 email only');
ok(counts[P().find(p => p[0] === 'p1.test@example.com')[1]] === 1, 'opted out: no follow-up');
ok(Object.values(counts).every(c => c <= 2), 'nobody gets more than 2 emails');
ok(P().find(p => p[0] === 'p5.test@example.com')[4] === 'Finished', 'normal patient finished after 2');
const sundaySends = tab('Log').v.slice(1).filter(l => /^sent_/.test(l[2]) && new Date(l[0].getTime() - 8 * 3600000).getUTCDay() === 0);
ok(sundaySends.length === 0, 'no emails on Sunday');

// 5) Google review monitoring: before API approval, fallback
gbpNotices = [{ getFirstMessageSubject: () => 'You have a new review', addLabel() {} }];
owner.length = 0; hour(1);
ok(/Waiting for Google to approve/.test(books.MAIN.getSheetByName('Settings').v.find(x => x[0] === 'REVIEWS_STATUS')[1]), 'status shows waiting for API approval');
ok(owner.some(m => m.subject === 'New Google review notice'), 'fallback forwards Google notice');

// 6) API approved: first load of existing reviews (no flood of alerts), then new ones
apiApproved = true;
reviews = [{ reviewId: 'old1', starRating: 'FIVE', comment: 'Great', createTime: '2026-10-01T00:00:00Z', reviewReply: { comment: 'Thanks' } },
           { reviewId: 'old2', starRating: 'FIVE', comment: 'Lovely staff', createTime: '2026-11-01T00:00:00Z' }];
owner.length = 0; hour(1);
ok(owner.filter(m => /^New \d-star/.test(m.subject || '')).length === 0, 'first load: no new-review alerts for old reviews');
ok(dashVal('Total reviews') === 2 && dashVal('Average rating') === 5, 'dashboard total and average');
ok(posted.length === 0, 'TEST mode: replies not posted');
// switch LIVE (owner approved) and get new reviews
ctx.setSetting_('MODE', 'LIVE');
reviews = reviews.concat([{ reviewId: 'n5', starRating: 'FIVE', comment: 'They helped my anxiety', createTime: clock.toISOString(), reviewer: { displayName: 'Real Name' } },
                          { reviewId: 'n2', starRating: 'TWO', comment: 'Long wait', createTime: clock.toISOString() }]);
owner.length = 0; hour(1);
ok(posted.length === 1 && posted[0].url.endsWith('/reviews/n5/reply') && !/Real Name|anxiety/i.test(posted[0].text), '5-star auto-reply posted, generic');
ok(owner.some(m => m.subject === 'New 5-star Google review'), 'owner told about new 5-star');
const ask = owner.find(m => /2-star Google review: your OK/.test(m.subject || ''));
ok(ask && /Post this reply/.test(ask.htmlBody), '2-star: owner gets approve button, not auto-posted');
const key = JSON.parse(props['pending_n2']).k;
ok(/posted/.test(ctx.doGet({ parameter: { r: 'n2', k: key } })), 'owner tap posts the reply');
ok(posted.length === 2 && /privacy/.test(posted[1].text), 'privacy-safe reply posted for 2-star');
ok(/already handled/.test(ctx.doGet({ parameter: { r: 'n2', k: key } })), 'approve link works once');
ok(/not valid|already/.test(ctx.doGet({ parameter: { r: 'old2', k: 'wrong' } })), 'wrong key rejected');
hour(1); ok(dashVal('Replies posted') >= 2 && dashVal('Replies waiting for your OK') === 0, 'dashboard reply counts');

// 7) Dashboard and weekly report hold no patient info
const all = books.DASH.sheets.map(s => s.v.flat().join(' ')).join(' ');
ok(!/example\.com|Person\d|Jane|Real Name/.test(all), 'dashboard has no names or emails');
owner.length = 0; ctx.weeklySummary();
ok(owner.length === 1 && /Total reviews: 4/.test(owner[0].body) && !/example\.com|Jane/.test(owner[0].body), 'weekly report: counts only');

// 8) LIVE email goes to the real address with real first name; failures recorded; PAUSED sends nothing
tab('Add Patients').appendRow(['Liv Test', 'liv.test@example.com']);
tab('Add Patients').appendRow(['Bad Box', 'fail2@example.com']);
clock = new Date('2027-02-02T19:00:00Z'); ctx.run();
ok(sent.at(-1).to === 'liv.test@example.com' && sent.at(-1).o.htmlBody.includes('Hi Liv,') && !sent.at(-1).subj.startsWith('[TEST]'), 'LIVE addresses the patient');
ok(P().find(p => p[0] === 'fail2@example.com')[4] === 'Failed', 'failed send recorded');
// Owner schedules a patient for Sunday 8 PM (outside the usual window)
tab('Add Patients').appendRow(['Sun Day', 'sunday.test@example.com', new Date('2027-02-08T04:00:00Z')]);
ctx.run();
let sd = P().find(p => p[0] === 'sunday.test@example.com');
ok(sd[4] === 'Queued' && sd[8] === 'Scheduled', 'scheduled patient waiting');
clock = new Date('2027-02-08T03:30:00Z'); ctx.run();
ok(P().find(p => p[0] === 'sunday.test@example.com')[5] === 0, 'not sent before the chosen time');
clock = new Date('2027-02-08T04:10:00Z'); ctx.run();
ok(P().find(p => p[0] === 'sunday.test@example.com')[5] === 1 && sent.at(-1).to === 'sunday.test@example.com', 'sent at the chosen time (Sunday 8 PM)');
ctx.setSetting_('MODE', 'PAUSED'); tab('Add Patients').appendRow(['Pat', 'pat.test@example.com']);
const before = sent.length; hour(1); ok(sent.length === before, 'PAUSED sends nothing');
ok(dashVal('Status') === 'Paused', 'dashboard shows paused');

// 9) Staff page: only for practice accounts
ctx.setSetting_('MODE', 'TEST');
activeUser = '';
ok(/sign in/.test(ctx.doGet({ parameter: {} })), 'staff page blocked for anonymous visitors');
let threw = false; try { ctx.addFromPage({ name: 'X', email: 'x@example.com' }); } catch (e) { threw = true; }
ok(threw, 'staff actions blocked for anonymous visitors');
activeUser = 'info@mindmetab.com';
ok(ctx.doGet({ parameter: {} }) === 'PAGE:Entry', 'staff page opens for info@mindmetab.com');
let res = ctx.addFromPage({ name: 'Form Person', email: 'Form.Test@Example.com', when: '' });
ok(res.ok && /next sending time/.test(res.message), 'add one patient: ' + res.message);
ok(!ctx.addFromPage({ name: 'Form Person', email: 'form.test@example.com' }).ok, 'same email again refused');
ok(!ctx.addFromPage({ name: 'Bad', email: 'bad@' }).ok, 'bad email refused');
res = ctx.addFromPage({ name: 'Thu Person', email: 'thu.test@example.com', when: '2027-02-11T17:00' });
ok(res.ok && /2027-02-11/.test(res.message), 'scheduled add: ' + res.message);
ok(!ctx.addFromPage({ name: 'Past', email: 'past.test@example.com', when: '2020-01-01T10:00' }).ok, 'past date refused');
const thu = P().find(p => p[0] === 'thu.test@example.com');
ok(thu[8] === 'Scheduled' && thu[7].getHours() === 17, 'scheduled for 5 PM');
res = ctx.uploadFromPage('list.csv', 'text/csv', Buffer.from('Name,Email,Send on\nUp One,up1.test@example.com,\nUp Two,up2.test@example.com,\nForm Person,form.test@example.com,').toString('base64'));
ok(res.ok && /2 added/.test(res.message), 'upload: ' + res.message);
ok(!ctx.uploadFromPage('virus.exe', '', 'AA==').ok, 'non-spreadsheet file refused');
const rec = ctx.recentForPage();
ok(rec.rows.length && rec.rows.every(r => !/@example\.com$/.test(r.email) || /\*\*\*@/.test(r.email)), 'recent list masks emails');
const tk = P().find(p => p[0] === 'up2.test@example.com')[1];
ok(ctx.cancelFromPage(tk) && P().find(p => p[0] === 'up2.test@example.com')[4] === 'Cancelled', 'cancel works');
clock = new Date('2027-02-09T19:00:00Z'); ctx.run();
ok(P().find(p => p[0] === 'up2.test@example.com')[5] === 0, 'cancelled patient never emailed');
ok(P().find(p => p[0] === 'up1.test@example.com')[5] === 1, 'uploaded patient emailed');
ok(P().find(p => p[0] === 'thu.test@example.com')[5] === 0, 'Thursday patient not emailed on Tuesday');

console.log('INTEGRATION PASS:', pass, 'checks');
