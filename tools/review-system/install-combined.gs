/**
 * Pure logic (no Google services) so it can be tested with fake data outside Google.
 * Patient row: [Email, Token, First name, Added, Status, Emails sent, Last sent, Next due, Note]
 */
var Core = (function () {
  var S = { QUEUED: 'Queued', ACTIVE: 'Waiting for follow-up', DONE: 'Said done', OPTOUT: 'Opted out',
            BOUNCED: 'Bounced', FAILED: 'Failed', FINISHED: 'Finished', SKIPPED: 'Skipped', CANCELLED: 'Cancelled' };
  var DAY = 86400000;
  var EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;
  var COLS = 9;
  var SCHEDULED = 'Scheduled';   // rows you gave a send date/time: sent at that time, even outside the usual window

  function makeToken() {
    var hex = '';
    if (typeof Utilities !== 'undefined') {
      var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
      for (var j = 0; j < 16; j++) hex += ('0' + ((bytes[j] + 256) % 256).toString(16)).slice(-2);
      return hex;
    }
    for (var i = 0; i < 32; i++) hex += Math.floor(Math.random() * 16).toString(16);
    return hex;
  }

  function col(head, patterns) {
    for (var p = 0; p < patterns.length; p++)
      for (var i = 0; i < head.length; i++) if (patterns[p].test(head[i])) return i;
    return -1;
  }

  function titleCase(s) {
    s = String(s || '').trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '';
  }

  /** First name from "Jane", "Jane Doe", "Doe, Jane" or "DOE, JANE M". */
  function firstName(first, full) {
    if (String(first || '').trim()) return titleCase(String(first).trim().split(/\s+/)[0]);
    full = String(full || '').trim();
    if (!full) return '';
    var part = full.indexOf(',') >= 0 ? full.split(',')[1] : full;
    return titleCase(String(part).trim().split(/\s+/)[0]);
  }

  /** "2026-12-10T17:00" (from the form) as local time in the script's time zone. */
  function parseLocal(v) {
    var m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
  }

  function maskEmail(e) {
    var p = String(e).split('@');
    return p.length < 2 ? '' : p[0].charAt(0) + '***@' + p[1];
  }

  /** Read rows that have only names and emails (any column order, header row optional). */
  function parseRows(values) {
    if (!values.length) return [];
    var head = values[0].map(function (h) { return String(h).toLowerCase().trim(); });
    var c = { email: col(head, [/e-?mail/]), first: col(head, [/first/]),
              name: col(head, [/^(patient\s*|full\s*)?name$/, /name/]),
              when: col(head, [/send|schedul|date|time|when/]) };
    var start = 1;
    if (c.email < 0) {                       // no header row: find the column that looks like emails
      start = 0;
      for (var j = 0; j < values[0].length; j++) if (EMAIL_RE.test(String(values[0][j]).trim())) c.email = j;
      c.first = -1; c.name = c.email === 0 ? 1 : 0; c.when = -1;
      if (c.email < 0) throw new Error('Could not find an email column.');
    }
    if (c.name === c.first) c.name = -1;
    var out = [];
    for (var i = start; i < values.length; i++) {
      var r = values[i];
      if (r.join('').trim() === '') continue;
      var w = c.when >= 0 ? r[c.when] : '', when = null;
      if (w instanceof Date) when = isNaN(w) ? null : w;
      else if (String(w).trim()) { when = new Date(String(w).trim()); if (isNaN(when)) when = null; }
      out.push({ email: String(r[c.email] || '').trim().toLowerCase(),
                 first: firstName(c.first >= 0 ? r[c.first] : '', c.name >= 0 ? r[c.name] : ''), when: when });
    }
    return out;
  }

  /** New patient rows. An email already in the system is never added twice, even after opt-out. */
  function enroll(people, ledger, now, tokenFn) {
    var seen = {}, out = [], dup = 0;
    ledger.forEach(function (r) { seen[String(r[0]).toLowerCase()] = 1; });
    people.forEach(function (p) {
      if (seen[p.email]) { dup++; return; }
      var ok = EMAIL_RE.test(p.email);
      if (p.email) seen[p.email] = 1;
      if (!p.email) return;
      var sched = ok && p.when && p.when.getTime() > now.getTime();
      out.push([p.email, tokenFn(), p.first, now, ok ? S.QUEUED : S.SKIPPED, 0, '', ok ? (sched ? p.when : now) : '',
                ok ? (sched ? SCHEDULED : '') : 'Email looks invalid']);
    });
    return { rows: out, duplicates: dup };
  }

  /** Who gets an email now. Follow-ups first, then first emails, oldest first, up to the daily room left. */
  function plan(ledger, now, s, room, inWindow) {
    var due = [];
    ledger.forEach(function (r, i) {
      if (r[4] !== S.QUEUED && r[4] !== S.ACTIVE) return;
      if (inWindow === false && String(r[8]).indexOf(SCHEDULED) !== 0) return;
      var next = r[7] instanceof Date ? r[7] : (r[7] ? new Date(r[7]) : null);
      if (!next || isNaN(next) || next.getTime() > now.getTime()) return;
      var n = Number(r[5]) || 0;
      if (n >= s.MAX_EMAILS) return;
      due.push({ index: i, kind: n === 0 ? 'initial' : 'followup', rank: n > 0 ? 0 : 1, t: next.getTime() });
    });
    due.sort(function (a, b) { return a.rank - b.rank || a.t - b.t; });
    return due.slice(0, Math.max(0, room));
  }

  function afterSend(row, now, s) {
    var r = row.slice(), n = (Number(r[5]) || 0) + 1;
    r[5] = n; r[6] = now;
    if (n >= s.MAX_EMAILS) { r[4] = S.FINISHED; r[7] = ''; }
    else { r[4] = S.ACTIVE; r[7] = new Date(now.getTime() + s.FOLLOWUP_DAYS * DAY); }
    return r;
  }

  function applyChoice(row, action, now) {
    var r = row.slice();
    if (action === 'stop') { r[4] = S.OPTOUT; r[8] = 'Opted out ' + now.toISOString().slice(0, 10); }
    else if (r[4] !== S.OPTOUT) { r[4] = S.DONE; r[8] = 'Said done ' + now.toISOString().slice(0, 10); }
    r[7] = '';
    return r;
  }

  /** Usual send window, in Pacific time. dayNum: 1 = Monday ... 7 = Sunday. Settings can change days and hours. */
  var DAYS = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 };
  function inSendWindow(dayNum, hour, s) {
    var days = String(s.SEND_DAYS || 'Mon,Tue,Wed,Thu,Fri,Sat').toLowerCase().split(/[\s,]+/).map(function (d) { return DAYS[d.slice(0, 3)]; });
    var start = s.SEND_START_HOUR === undefined ? 9 : Number(s.SEND_START_HOUR);
    var end = s.SEND_END_HOUR === undefined ? 18 : Number(s.SEND_END_HOUR);
    return days.indexOf(dayNum) >= 0 && hour >= start && hour < end;
  }

  // ---------- Google reviews ----------
  var REPLIES_GOOD = [
    'Thank you so much for taking the time to share this. Kind words like these mean a great deal to our whole team.',
    'We really appreciate you sharing your experience. Thank you for the kind words and for helping others find us.',
    'Thank you for this thoughtful review. It is truly encouraging for our team, and we are grateful you took a moment to write it.',
    'Thank you for the wonderful review. We are grateful for your kind words and your trust.'
  ];
  var REPLY_RATING_ONLY = 'Thank you for the great rating. We truly appreciate it.';
  var REPLY_CONCERN = 'Thank you for your feedback. We take every concern seriously and would welcome the chance to talk. ' +
    'To protect everyone\'s privacy, we never discuss details online. Please call our office at (253) 525-5536 and ask for the practice manager.';
  var STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

  /** A safe reply: never uses the reviewer's name, never confirms anyone is a patient, never mentions care. */
  function replyFor(review, seed) {
    var stars = STARS[review.starRating] || Number(review.starRating) || 0;
    if (stars <= 3) return { text: REPLY_CONCERN, auto: false };
    if (!String(review.comment || '').trim()) return { text: REPLY_RATING_ONLY, auto: true };
    var h = 0, k = String(seed || review.reviewId || '');
    for (var i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) >>> 0;
    return { text: REPLIES_GOOD[h % REPLIES_GOOD.length], auto: true };
  }

  function starsOf(review) { return STARS[review.starRating] || Number(review.starRating) || 0; }

  function metrics(ledger, logRows) {
    var m = { total: ledger.length, eligible: 0, skipped: 0, waiting: 0, done: 0, optout: 0, failed: 0,
              finished: 0, queued: 0, initial: 0, followups: 0, week: { initial: 0, followups: 0, done: 0, optout: 0, failed: 0 },
              byMonth: [] };
    ledger.forEach(function (r) {
      var st = r[4];
      if (st === S.SKIPPED || st === S.CANCELLED) { m.skipped++; return; }
      m.eligible++;
      if (st === S.DONE) m.done++;
      else if (st === S.OPTOUT) m.optout++;
      else if (st === S.FAILED || st === S.BOUNCED) m.failed++;
      else if (st === S.FINISHED) m.finished++;
      else if (st === S.QUEUED) m.queued++;
      else m.waiting++;
    });
    var months = {}, weekAgo = Date.now() - 7 * DAY;
    logRows.forEach(function (l) {
      var d = l[0] instanceof Date ? l[0] : new Date(l[0]); if (isNaN(d)) return;
      var k = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
      var b = months[k] || (months[k] = [k, 0, 0, 0, 0, 0]);
      var recent = d.getTime() >= weekAgo;
      var map = { sent_initial: [1, 'initial'], sent_followup: [2, 'followups'], said_done: [3, 'done'],
                  opted_out: [4, 'optout'], failed: [5, 'failed'], bounced: [5, 'failed'] }[l[2]];
      if (!map) return;
      b[map[0]]++;
      if (map[1] === 'initial') m.initial++;
      if (map[1] === 'followups') m.followups++;
      if (recent) m.week[map[1]]++;
    });
    m.byMonth = Object.keys(months).sort().map(function (k) { return months[k]; });
    return m;
  }

  return { S: S, COLS: COLS, makeToken: makeToken, parseRows: parseRows, enroll: enroll, plan: plan,
           afterSend: afterSend, applyChoice: applyChoice, inSendWindow: inSendWindow, SCHEDULED: SCHEDULED,
           replyFor: replyFor, starsOf: starsOf, metrics: metrics, firstName: firstName, parseLocal: parseLocal, maskEmail: maskEmail };
})();

if (typeof module !== 'undefined') module.exports = Core;


/**
 * Review request emails. Light, warm design with the Mind & Metabolism logo and brand green as an accent.
 * Gmail-safe: tables, inline styles, bgcolor attributes, logo as an inline image. No tracking. No health details.
 */
var Templates = (function () {
  var C = { page: '#faf6ef', card: '#ffffff', mint: '#eef6f2', sand: '#fdf3e1', green: '#37725f',
            gold: '#f2b544', ink: '#24302c', body: '#3d4a45', muted: '#6b7873', line: '#efe8dc' };

  var NICK = 'https://support.google.com/maps/answer/15294714';   // Google's help page: post reviews with a custom display name

  var COPY = {
    initial: {
      subject: 'Thank you from Mind & Metabolism',
      pre: 'Would you share a few words about your experience?',
      title: 'Thank you for trusting us',
      body: ['Thank you for choosing Mind &amp; Metabolism. It means a lot to our whole team that you trusted us with your care.',
             'If you\'re comfortable, we\'d be grateful if you shared a few honest words about your experience on Google. Your review helps others in Washington find the support they\'re looking for, and it helps us keep getting better.']
    },
    followup: {
      subject: 'A quick follow-up from Mind & Metabolism',
      pre: 'Just a gentle reminder, and the only one we\'ll send.',
      title: 'Just a gentle reminder',
      body: ['Last week we asked if you\'d be willing to share your experience on Google. If you meant to and it slipped your mind, here\'s the link again.',
             'If you\'d rather not, that\'s completely okay. This is the only reminder we\'ll send.']
    }
  };

  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function build(kind, first, token, s, logoSrc) {
    var c = COPY[kind] || COPY.initial;
    var greet = first ? 'Hi ' + esc(first) + ',' : 'Hello,';
    var done = s.PREFS_URL + '?t=' + token + '&amp;a=done';
    var stop = s.PREFS_URL + '?t=' + token + '&amp;a=stop';
    var logo = logoSrc || 'cid:logo';
    var p = function (t) { return '<p style="margin:0 0 16px;">' + t + '</p>'; };
    var font = 'font-family:Arial,Helvetica,sans-serif;';

    var html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="color-scheme" content="light only"><title>Mind &amp; Metabolism</title></head>' +
    '<body style="margin:0;padding:0;background:' + C.page + ';">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:' + C.page + ';">' + c.pre + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="' + C.page + '" style="background-color:' + C.page + ';"><tr><td align="center" style="padding:28px 12px;">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="' + C.card + '" style="width:100%;max-width:600px;background-color:' + C.card + ';border-radius:20px;overflow:hidden;border:1px solid ' + C.line + ';' + font + 'color:' + C.ink + ';">' +
    // top accent bar
    '<tr><td height="6" bgcolor="' + C.green + '" style="height:6px;line-height:6px;font-size:0;background-color:' + C.green + ';">&nbsp;</td></tr>' +
    // logo
    '<tr><td align="center" bgcolor="' + C.card + '" style="padding:30px 24px 6px;background-color:' + C.card + ';">' +
    '<a href="https://mindmetab.com/" style="text-decoration:none;"><img src="' + logo + '" width="190" alt="Mind &amp; Metabolism Wellness Clinic" style="display:block;width:190px;height:auto;border:0;"></a></td></tr>' +
    // hero on soft mint
    '<tr><td style="padding:22px 28px 6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="' + C.mint + '" style="background-color:' + C.mint + ';border-radius:16px;">' +
    '<tr><td align="center" style="padding:28px 24px 26px;">' +
    '<div style="font-size:30px;line-height:1;color:' + C.gold + ';">&#9829;</div>' +
    '<h1 style="margin:14px 0 0;font-family:Georgia,\'Times New Roman\',serif;font-size:30px;line-height:1.25;color:' + C.green + ';font-weight:normal;">' + c.title + '</h1>' +
    '</td></tr></table></td></tr>' +
    // body
    '<tr><td style="padding:26px 36px 4px;font-size:16px;line-height:1.7;color:' + C.body + ';">' + p(greet) + c.body.map(p).join('') + '</td></tr>' +
    // button
    '<tr><td align="center" style="padding:4px 36px 8px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>' +
    '<td align="center" bgcolor="' + C.gold + '" style="border-radius:100px;background-color:' + C.gold + ';">' +
    '<a href="' + s.REVIEW_URL + '" style="display:inline-block;padding:17px 40px;font-size:17px;font-weight:bold;color:' + C.ink + ';text-decoration:none;border-radius:100px;' + font + '">Leave a Google Review</a></td>' +
    '</tr></table><p style="margin:10px 0 0;font-size:13px;color:' + C.muted + ';">It only takes a minute.</p></td></tr>' +
    // good to know
    '<tr><td style="padding:24px 28px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="' + C.sand + '" style="background-color:' + C.sand + ';border-radius:14px;">' +
    '<tr><td style="padding:18px 22px;font-size:14px;line-height:1.6;color:' + C.body + ';">' +
    '<p style="margin:0 0 8px;font-weight:bold;color:' + C.ink + ';">Good to know</p>' +
    '<p style="margin:0 0 8px;">&#10003;&nbsp; This is completely optional. Leaving a review, or not, has no effect on your care.</p>' +
    '<p style="margin:0 0 8px;">&#10003;&nbsp; Google reviews are public. You can post using your initials or a nickname instead of your full name (<a href="' + NICK + '" style="color:' + C.green + ';font-weight:bold;">here\'s how</a>). Please don\'t include health details, diagnoses or medications.</p>' +
    '<p style="margin:0;">&#10003;&nbsp; All honest feedback is welcome. To share something privately, just reply to this email or call <a href="tel:2535255536" style="color:' + C.green + ';font-weight:bold;text-decoration:none;">(253)&nbsp;525-5536</a>.</p>' +
    '</td></tr></table></td></tr>' +
    // sign-off
    '<tr><td style="padding:22px 36px 24px;font-size:16px;line-height:1.6;color:' + C.body + ';">' +
    '<p style="margin:0 0 2px;">With gratitude,</p><p style="margin:0;font-weight:bold;color:' + C.green + ';">The Mind &amp; Metabolism Team</p></td></tr>' +
    // choice links
    '<tr><td style="padding:0 36px 26px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ' + C.line + ';"><tr><td style="padding-top:16px;font-size:13px;line-height:1.7;color:' + C.muted + ';">' +
    'Already left a review? <a href="' + done + '" style="color:' + C.green + ';font-weight:bold;">Let us know</a> and we won\'t send a reminder.<br>' +
    'Prefer not to get these emails? <a href="' + stop + '" style="color:' + C.green + ';font-weight:bold;">Unsubscribe</a>.' +
    '</td></tr></table></td></tr>' +
    '</table>' +
    // footer, outside the card on the light page
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;' + font + '"><tr><td align="center" style="padding:18px 24px 6px;font-size:12px;line-height:1.7;color:' + C.muted + ';">' +
    '<strong style="color:' + C.green + ';">Mind &amp; Metabolism Wellness Clinic</strong><br>' +
    '5515 Steilacoom Blvd SW, Suite 127, Lakewood, WA 98499<br>' +
    '<a href="tel:2535255536" style="color:' + C.muted + ';text-decoration:none;">(253) 525-5536</a> &nbsp;&middot;&nbsp; <a href="https://mindmetab.com/" style="color:' + C.green + ';">mindmetab.com</a><br>' +
    '<span style="color:#8a958f;">You\'re receiving this because you\'ve been in touch with our practice. If this is an emergency, call or text 988 or call 911.</span>' +
    '</td></tr></table>' +
    '</td></tr></table></body></html>';

    var plainDone = s.PREFS_URL + '?t=' + token + '&a=done', plainStop = s.PREFS_URL + '?t=' + token + '&a=stop';
    var text = (first ? 'Hi ' + first + ',' : 'Hello,') + '\n\n' +
      c.body.map(function (b) { return b.replace(/&amp;/g, '&'); }).join('\n\n') +
      '\n\nLeave a Google review: ' + s.REVIEW_URL +
      '\n\nGood to know: this is completely optional and has no effect on your care. Google reviews are public. You can post using your initials or a nickname (how: ' + NICK + '). Please don\'t include health details. To share something privately, reply to this email or call (253) 525-5536.' +
      '\n\nWith gratitude,\nThe Mind & Metabolism Team' +
      '\n\nAlready left a review? ' + plainDone + '\nUnsubscribe: ' + plainStop +
      '\n\nMind & Metabolism Wellness Clinic, 5515 Steilacoom Blvd SW, Suite 127, Lakewood, WA 98499';
    return { subject: c.subject, html: html, text: text };
  }

  return { build: build };
})();

if (typeof module !== 'undefined') module.exports = Templates;


/**
 * Google review monitoring and replies through Google's free, official Business Profile API.
 * Stores only review ID, date, stars and reply status: never reviewer names, and never compared to patients.
 * Until Google approves API access, it falls back to Google's own "new review" notification emails.
 */
var Reviews = (function () {
  var V4 = 'https://mybusiness.googleapis.com/v4/';
  var R_HEAD = ['Review ID', 'Date', 'Stars', 'Has text', 'Reply status'];

  function api(url, method, payload) {
    var opt = { method: method || 'get', muteHttpExceptions: true, contentType: 'application/json',
                headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } };
    if (payload) opt.payload = JSON.stringify(payload);
    var res = UrlFetchApp.fetch(url, opt), code = res.getResponseCode();
    var body = {}; try { body = JSON.parse(res.getContentText() || '{}'); } catch (e) {}
    if (code >= 300) { var err = new Error('Google API ' + code + ': ' + ((body.error && body.error.message) || '').slice(0, 120)); err.code = code; throw err; }
    return body;
  }

  function findLocation(s) {
    if (s.GBP_LOCATION) return s.GBP_LOCATION;
    var accts = api('https://mybusinessaccountmanagement.googleapis.com/v1/accounts').accounts || [];
    for (var i = 0; i < accts.length; i++) {
      var locs = api('https://mybusinessbusinessinformation.googleapis.com/v1/' + accts[i].name + '/locations?readMask=name,title').locations || [];
      for (var j = 0; j < locs.length; j++) if (/mind\s*&?\s*metabolism/i.test(locs[j].title)) {
        var full = accts[i].name + '/' + locs[j].name;             // accounts/123/locations/456
        setSetting_('GBP_LOCATION', full);
        return full;
      }
    }
    throw new Error('No Mind & Metabolism location found for this Google account. Add info@mindmetab.com as a manager of the Business Profile.');
  }

  function tabs(d) {
    var rt = d.getSheetByName('Reviews') || d.insertSheet('Reviews');
    if (rt.getLastRow() === 0) { rt.appendRow(R_HEAD); rt.setFrozenRows(1); }
    var ht = d.getSheetByName('Review History') || d.insertSheet('Review History');
    if (ht.getLastRow() === 0) { ht.appendRow(['Date', 'Total reviews', 'Average rating']); ht.setFrozenRows(1); }
    return { rt: rt, ht: ht };
  }

  function stars(n) { return new Array(n + 1).join('★') + new Array(6 - n).join('☆'); }

  function postReply(s, loc, id, text) {
    if (s.MODE !== 'LIVE') return 'Test mode: reply not posted';
    api(V4 + loc + '/reviews/' + id + '/reply', 'put', { comment: text });
    return 'Replied';
  }

  function askOwner(s, review, text, isNew) {
    var key = Core.makeToken();
    PropertiesService.getScriptProperties().setProperty('pending_' + review.reviewId, JSON.stringify({ k: key, text: text }));
    var link = ScriptApp.getService().getUrl() + '?r=' + encodeURIComponent(review.reviewId) + '&k=' + key;
    var n = Core.starsOf(review);
    MailApp.sendEmail({ to: s.OWNER_EMAIL, subject: (isNew ? 'New ' : '') + n + '-star Google review: your OK needed to reply',
      htmlBody: '<p>' + stars(n) + ' (' + n + ' of 5)</p>' +
        (review.comment ? '<p style="padding:12px;background:#f6f3ee;border-radius:8px;">' + esc(review.comment) + '</p>' : '<p>(No written comment.)</p>') +
        '<p>Suggested reply. It never confirms the person is a patient and never discusses care:</p>' +
        '<p style="padding:12px;background:#eef6f2;border-radius:8px;">' + esc(text) + '</p>' +
        '<p><a href="' + link + '" style="display:inline-block;padding:12px 22px;background:#37725f;color:#fff;border-radius:100px;text-decoration:none;font-weight:bold;">Post this reply</a></p>' +
        '<p>Want to write it yourself instead? Reply in Google Business Profile and ignore this button. ' +
        'Never mention diagnoses, visits or treatment in a public reply, even if the reviewer does.</p>' });
  }

  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  function check(s) {
    var d = SpreadsheetApp.openById(s.DASHBOARD_ID), t = tabs(d), loc, all = [], data;
    try {
      loc = findLocation(s);
      var token = '';
      for (var page = 0; page < 20; page++) {
        data = api(V4 + loc + '/reviews?pageSize=50' + (token ? '&pageToken=' + token : ''));
        all = all.concat(data.reviews || []);
        token = data.nextPageToken; if (!token) break;
      }
    } catch (e) {
      return { status: 'Waiting for Google to approve Business Profile API access (' + e.message + '). Using Google notification emails meanwhile.',
               fallback: notificationFallback_(s) };
    }

    var known = {}, rows = t.rt.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) known[rows[i][0]] = i;
    var firstLoad = rows.length <= 1, newOnes = [], replied = 0, asked = 0;

    all.forEach(function (rv) {
      var n = Core.starsOf(rv), has = !!String(rv.comment || '').trim();
      if (known[rv.reviewId] !== undefined) {                  // already tracked: note replies made by hand
        var r = known[rv.reviewId];
        if (rv.reviewReply && !/^(Replied|Auto-replied|Owner approved)/.test(rows[r][4])) t.rt.getRange(r + 1, 5).setValue('Replied');
        return;
      }
      var status;
      if (rv.reviewReply) status = 'Replied';
      else {
        var rep = Core.replyFor(rv);
        if (rep.auto && s.AUTO_REPLY_REVIEWS === 'YES') {
          try { status = postReply(s, loc, rv.reviewId, rep.text); if (status === 'Replied') { status = 'Auto-replied'; replied++; } }
          catch (e) { status = 'Reply failed: ' + e.message.slice(0, 60); }
        } else { askOwner(s, rv, rep.text, !firstLoad); status = 'Waiting for owner OK'; asked++; }
      }
      t.rt.appendRow([rv.reviewId, new Date(rv.createTime), n, has ? 'Yes' : 'No', status]);
      if (!firstLoad) newOnes.push({ n: n, comment: rv.comment || '', status: status });
    });

    newOnes.forEach(function (x) {
      if (x.n <= 3) return;                                     // 1 to 3 stars already emailed with the approve button
      MailApp.sendEmail(s.OWNER_EMAIL, 'New ' + x.n + '-star Google review',
        stars(x.n) + '\n\n' + (x.comment || '(No written comment.)') + '\n\nReply: ' + x.status +
        '\n\nThis is a public review. Never confirm in public that someone is a patient.');
    });

    var today = Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM-dd');
    var hist = t.ht.getDataRange().getValues(), lastH = hist[hist.length - 1];
    var total = data && data.totalReviewCount !== undefined ? data.totalReviewCount : all.length;
    var avg = data && data.averageRating ? Math.round(data.averageRating * 10) / 10 : '';
    if (!(lastH[0] instanceof Date) || Utilities.formatDate(lastH[0], 'America/Los_Angeles', 'yyyy-MM-dd') !== today) t.ht.appendRow([new Date(), total, avg]);
    else t.ht.getRange(hist.length, 2, 1, 2).setValues([[total, avg]]);

    return { status: 'Connected. ' + total + ' reviews, average ' + avg + (firstLoad ? ' (first load)' : '') +
             (newOnes.length ? ', ' + newOnes.length + ' new' : ''), replied: replied, asked: asked };
  }

  /** Before API approval: forward Google's own "new review" notices to the owner, once each. */
  function notificationFallback_(s) {
    var label = GmailApp.getUserLabelByName('Review System/Seen') || GmailApp.createLabel('Review System/Seen');
    var threads = GmailApp.search('from:(businessprofile-noreply@google.com) subject:review newer_than:3d -label:review-system-seen', 0, 20);
    threads.forEach(function (th) {
      MailApp.sendEmail(s.OWNER_EMAIL, 'New Google review notice', 'Google reports a new review for Mind & Metabolism:\n\n"' +
        th.getFirstMessageSubject() + '"\n\nOpen Google Business Profile to read it. Automatic replies start once Google approves API access.');
      th.addLabel(label);
    });
    return threads.length;
  }

  /** Owner tapped "Post this reply". */
  function approve(id, key) {
    var props = PropertiesService.getScriptProperties(), raw = props.getProperty('pending_' + id);
    var page = function (msg) { return '<div style="font-family:Arial;max-width:480px;margin:60px auto;text-align:center;color:#24302c"><h2 style="color:#37725f">Mind &amp; Metabolism</h2><p>' + msg + '</p></div>'; };
    if (!raw) return page('This reply was already handled.');
    var p = JSON.parse(raw);
    if (p.k !== key) return page('This link is not valid.');
    var s = getSettings_();
    try {
      var status = postReply(s, findLocation(s), id, p.text);
      props.deleteProperty('pending_' + id);
      var rt = SpreadsheetApp.openById(s.DASHBOARD_ID).getSheetByName('Reviews'), v = rt.getDataRange().getValues();
      for (var i = 1; i < v.length; i++) if (v[i][0] === id) rt.getRange(i + 1, 5).setValue(status === 'Replied' ? 'Owner approved, replied' : status);
      return page(status === 'Replied' ? 'Done. Your reply is posted on Google.' : status + '.');
    } catch (e) { return page('Google did not accept the reply: ' + esc(e.message) + '. You can reply in Google Business Profile instead.'); }
  }

  /** Numbers for the dashboard and weekly report. */
  function summary(d) {
    var rt = d.getSheetByName('Reviews'), ht = d.getSheetByName('Review History');
    var out = { total: 'Not connected yet', average: 'Not connected yet', last7: 0, last30: 0, replied: 0, pending: 0 };
    if (ht && ht.getLastRow() > 1) { var h = ht.getDataRange().getValues().pop(); out.total = h[1]; out.average = h[2]; }
    if (rt && rt.getLastRow() > 1) rt.getDataRange().getValues().slice(1).forEach(function (r) {
      var age = Date.now() - new Date(r[1]).getTime();
      if (age <= 7 * 86400000) out.last7++;
      if (age <= 30 * 86400000) out.last30++;
      if (/Replied|replied/.test(r[4])) out.replied++;
      if (/Waiting/.test(r[4])) out.pending++;
    });
    return out;
  }

  return { check: check, approve: approve, summary: summary };
})();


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
  TEST_RECIPIENT: 'owner-email@example.com',
  OWNER_EMAIL: 'owner-email@example.com',
  REVIEW_URL: 'https://mindmetab.com/review.html',
  PREFS_URL: 'https://mindmetab.com/review-preferences.html',
  LOGO_URL: 'https://mindmetab.com/images/logo.jpeg',
  SENDER_NAME: 'Mind & Metabolism',
  MAX_EMAILS: 2,                // first email + one follow-up
  FOLLOWUP_DAYS: 7,
  DAILY_LIMIT: 25,
  SEND_DAYS: 'Mon,Tue,Wed,Thu,Fri,Sat', // usual days review emails go out (Pacific time)
  SEND_START_HOUR: 9,                   // usual window starts 9 AM
  SEND_END_HOUR: 18,                    // and ends 6 PM
  AUTO_REPLY_REVIEWS: 'YES',    // 4 and 5 star reviews get a reply automatically. 1 to 3 star replies wait for the owner's tap.
  UPLOAD_FOLDER_ID: '',
  DASHBOARD_ID: '',
  GBP_LOCATION: '',
  REVIEWS_STATUS: '',
  LAST_RUN: '',
  LAST_RESULT: ''
};
var TAB = { SETTINGS: 'Settings', ADD: 'Add Patients', PATIENTS: 'Patients', LOG: 'Log' };
var P_HEAD = ['Email', 'Token', 'First name', 'Added', 'Status', 'Emails sent', 'Last sent', 'Next email', 'Note'];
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
  ScriptApp.newTrigger('run').timeBased().everyHours(1).create();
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
function addPeople_(people, source) {
  if (!people.length) return 0;
  var pat = ss_().getSheetByName(TAB.PATIENTS);
  var res = Core.enroll(people, pat.getDataRange().getValues().slice(1), new Date(), Core.makeToken);
  if (res.rows.length) pat.getRange(pat.getLastRow() + 1, 1, res.rows.length, P_HEAD.length).setValues(res.rows);
  res.rows.forEach(function (r) { log_(r[1], r[4] === STATUS.SKIPPED ? 'skipped' : 'added', source + (r[8] ? ', ' + r[8] : '')); });
  if (res.duplicates) log_('', 'duplicates_ignored', res.duplicates + ' from ' + source);
  return res.rows.length;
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
  var logo = null;
  try { logo = UrlFetchApp.fetch(s.LOGO_URL).getBlob().setName('logo.jpeg'); } catch (e) {}
  var sent = 0;
  plan.forEach(function (p) {
    var row = data[p.index + 1], test = s.MODE !== 'LIVE';
    var mail = Templates.build(p.kind, test ? 'Taylor' : row[2], row[1], s);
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
  return HtmlService.createHtmlOutput(ENTRY_HTML).setTitle('Add a patient | Mind & Metabolism')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// ---------- Staff page actions (all check the signed-in account first) ----------
function isStaff_() {
  var e = ''; try { e = Session.getActiveUser().getEmail(); } catch (x) {}
  return /@(mindmetab|calfosholdings)\.com$/i.test(e);
}
function requireStaff_() { if (!isStaff_()) throw new Error('Please sign in with your Mind & Metabolism Google account.'); }

function addFromPage(d) {
  requireStaff_();
  var email = String(d.email || '').trim().toLowerCase(), when = d.when ? Core.parseLocal(d.when) : null;
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(email)) return { ok: false, message: 'That email doesn\'t look right. Please check it.' };
  if (d.when && (!when || when.getTime() < Date.now() - 60000)) return { ok: false, message: 'Please pick a date and time in the future.' };
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var n = addPeople_([{ email: email, first: Core.firstName('', d.name), when: when }], 'staff page');
    if (!n) return { ok: false, message: 'This email is already in the system, so we won\'t email them again.' };
    return { ok: true, message: 'Added. ' + (when ? 'The email will go out ' + Utilities.formatDate(when, 'America/Los_Angeles', 'EEE MMM d \'at\' h:mm a') + '.' : 'The email will go out at the next sending time.') };
  } finally { lock.releaseLock(); }
}

function uploadFromPage(name, type, b64) {
  requireStaff_();
  if (!/\.(xlsx|xls|csv)$/i.test(name)) return { ok: false, message: 'Please upload an Excel (.xlsx) or CSV file.' };
  var s = getSettings_();
  var blob = Utilities.newBlob(Utilities.base64Decode(b64), type || 'application/octet-stream', name);
  DriveApp.getFolderById(s.UPLOAD_FOLDER_ID).createFile(blob);
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var before = ss_().getSheetByName(TAB.PATIENTS).getLastRow();
    importFolder_(s);
    var data = ss_().getSheetByName(TAB.PATIENTS).getDataRange().getValues().slice(before);
    var added = data.filter(function (r) { return r[4] !== STATUS.SKIPPED; }).length, skipped = data.length - added;
    return { ok: true, message: 'Done. ' + added + ' added' + (skipped ? ', ' + skipped + ' skipped (email looked invalid)' : '') +
             '. Anyone already in the system was left out automatically.' };
  } finally { lock.releaseLock(); }
}

function recentForPage() {
  requireStaff_();
  var s = getSettings_(), rows = ss_().getSheetByName(TAB.PATIENTS).getDataRange().getValues().slice(1).slice(-25).reverse();
  return { dashboard: 'https://docs.google.com/spreadsheets/d/' + s.DASHBOARD_ID,
    rows: rows.map(function (r) {
      var next = r[7] instanceof Date ? Utilities.formatDate(r[7], 'America/Los_Angeles', 'EEE MMM d, h:mm a') : '';
      var when = r[4] === STATUS.QUEUED ? (String(r[8]).indexOf(Core.SCHEDULED) === 0 ? next : 'Next sending time')
        : r[4] === STATUS.ACTIVE ? 'Reminder ' + next : (r[6] instanceof Date ? 'Sent ' + Utilities.formatDate(r[6], 'America/Los_Angeles', 'MMM d') : '');
      return { first: r[2] || '(no name)', email: Core.maskEmail(r[0]), when: when, status: r[4],
               token: r[1], canCancel: r[4] === STATUS.QUEUED || r[4] === STATUS.ACTIVE };
    }) };
}

function cancelFromPage(token) {
  requireStaff_();
  var pat = ss_().getSheetByName(TAB.PATIENTS), data = pat.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) if (data[i][1] === token && (data[i][4] === STATUS.QUEUED || data[i][4] === STATUS.ACTIVE)) {
    data[i][4] = STATUS.CANCELLED; data[i][7] = ''; data[i][8] = 'Cancelled by staff';
    pat.getRange(i + 1, 1, 1, P_HEAD.length).setValues([data[i]]);
    log_(token, 'cancelled', 'staff page');
    return true;
  }
  return false;
}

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
    '\n\nDashboard: https://docs.google.com/spreadsheets/d/' + s.DASHBOARD_ID +
    '\n\nNo patient names or emails are included in this summary.';
  MailApp.sendEmail(s.OWNER_EMAIL, 'Weekly review report: ' + g.total + ' Google reviews, ' + g.last7 + ' new', body);
}


var ENTRY_HTML = "<!DOCTYPE html>\n<html>\n<head>\n<base target=\"_top\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<style>\n:root{--green:#37725f;--gold:#f2b544;--page:#faf6ef;--mint:#eef6f2;--sand:#fdf3e1;--ink:#24302c;--body:#3d4a45;--muted:#6b7873;--line:#efe8dc;--red:#b4432f}\n*{box-sizing:border-box}\nbody{margin:0;background:var(--page);color:var(--ink);font-family:system-ui,-apple-system,\"Segoe UI\",Arial,sans-serif;font-size:16px}\n.wrap{max-width:720px;margin:0 auto;padding:24px 16px 48px}\n.top{text-align:center;padding:8px 0 18px}\n.top img{width:180px;height:auto}\nh1{font-family:Georgia,\"Times New Roman\",serif;font-weight:normal;color:var(--green);font-size:28px;margin:6px 0 4px;text-align:center}\n.sub{text-align:center;color:var(--muted);margin:0 0 20px}\n.card{background:#fff;border:1px solid var(--line);border-radius:18px;padding:22px;margin-bottom:18px}\n.card h2{font-size:18px;margin:0 0 14px;color:var(--ink)}\nlabel{display:block;font-weight:600;font-size:14px;margin:12px 0 6px;color:var(--body)}\ninput[type=text],input[type=email],input[type=datetime-local]{width:100%;padding:12px 14px;border:1.5px solid #ddd6ca;border-radius:12px;font-size:16px;background:#fff;color:var(--ink)}\ninput:focus{outline:none;border-color:var(--green)}\n.row{display:grid;grid-template-columns:1fr 1fr;gap:12px}\n@media(max-width:560px){.row{grid-template-columns:1fr}}\n.choice{display:flex;gap:10px;flex-wrap:wrap;margin-top:4px}\n.choice label{margin:0;font-weight:500;display:flex;align-items:center;gap:8px;padding:10px 14px;border:1.5px solid #ddd6ca;border-radius:100px;cursor:pointer}\n.choice input{accent-color:var(--green)}\n.choice label:has(input:checked){border-color:var(--green);background:var(--mint)}\n.hint{font-size:13px;color:var(--muted);margin:6px 0 0}\nbutton{border:0;border-radius:100px;padding:14px 26px;font-size:16px;font-weight:700;cursor:pointer;background:var(--gold);color:var(--ink);margin-top:18px}\nbutton.secondary{background:#fff;border:1.5px solid var(--green);color:var(--green);padding:8px 14px;font-size:13px;margin:0}\nbutton:disabled{opacity:.55;cursor:default}\n.msg{margin-top:14px;padding:12px 14px;border-radius:12px;font-size:15px;display:none}\n.msg.ok{display:block;background:var(--mint);color:#24503f}\n.msg.err{display:block;background:#fbe9e5;color:var(--red)}\n.note{background:var(--sand);border-radius:14px;padding:14px 16px;font-size:14px;color:var(--body);margin-bottom:18px}\ntable{width:100%;border-collapse:collapse;font-size:14px}\nth{text-align:left;color:var(--muted);font-weight:600;padding:8px 6px;border-bottom:1px solid var(--line)}\ntd{padding:10px 6px;border-bottom:1px solid var(--line);vertical-align:middle}\n.pill{display:inline-block;padding:3px 10px;border-radius:100px;font-size:12px;font-weight:600;background:var(--mint);color:#24503f}\n.pill.wait{background:var(--sand);color:#7a5a12}\n.pill.off{background:#eee;color:#666}\n.drop{border:2px dashed #d8cfbf;border-radius:14px;padding:18px;text-align:center;color:var(--muted)}\n.links{text-align:center;font-size:14px}\n.links a{color:var(--green);font-weight:600}\n</style>\n</head>\n<body>\n<div class=\"wrap\">\n  <div class=\"top\"><img src=\"https://mindmetab.com/images/logo.jpeg\" alt=\"Mind &amp; Metabolism\"></div>\n  <h1>Add a patient</h1>\n  <p class=\"sub\">Enter a name and email. We'll handle the rest.</p>\n\n  <div class=\"note\"><strong>Adults only (18 and older).</strong> Each patient gets at most two emails: a thank-you and one gentle reminder 7 days later. Anyone already added is never emailed twice.</div>\n\n  <div class=\"card\">\n    <h2>One patient</h2>\n    <div class=\"row\">\n      <div><label for=\"name\">Name</label><input type=\"text\" id=\"name\" placeholder=\"Jane Smith\" autocomplete=\"off\"></div>\n      <div><label for=\"email\">Email</label><input type=\"email\" id=\"email\" placeholder=\"jane@email.com\" autocomplete=\"off\"></div>\n    </div>\n    <label>When should the email go out?</label>\n    <div class=\"choice\">\n      <label><input type=\"radio\" name=\"when\" value=\"now\" checked> Next sending time</label>\n      <label><input type=\"radio\" name=\"when\" value=\"pick\"> Pick a date and time</label>\n    </div>\n    <div id=\"pickBox\" style=\"display:none\">\n      <label for=\"dt\">Send on</label>\n      <input type=\"datetime-local\" id=\"dt\">\n      <p class=\"hint\">Tip: pick a time after their appointment. Example: appointment Thursday at 2 PM, choose Thursday 5 PM.</p>\n    </div>\n    <button id=\"addBtn\" type=\"button\">Add patient</button>\n    <div id=\"addMsg\" class=\"msg\"></div>\n  </div>\n\n  <div class=\"card\">\n    <h2>Many patients (Excel or CSV)</h2>\n    <p class=\"hint\" style=\"margin-top:0\">Columns: Name, Email, and optional \"Send on\". The file is saved in your Mind &amp; Metabolism Google Drive.</p>\n    <div class=\"drop\"><input type=\"file\" id=\"file\" accept=\".xlsx,.xls,.csv\"></div>\n    <button id=\"upBtn\" type=\"button\">Upload list</button>\n    <div id=\"upMsg\" class=\"msg\"></div>\n  </div>\n\n  <div class=\"card\">\n    <h2>Recently added</h2>\n    <div id=\"recent\"><p class=\"hint\">Loading...</p></div>\n  </div>\n\n  <p class=\"links\"><a id=\"dash\" href=\"#\" target=\"_blank\">Open the dashboard</a></p>\n</div>\n\n<script>\nvar $ = function (id) { return document.getElementById(id); };\ndocument.querySelectorAll('input[name=when]').forEach(function (r) {\n  r.onchange = function () { $('pickBox').style.display = this.value === 'pick' && this.checked ? 'block' : 'none'; };\n});\nfunction show(el, ok, text) { el.className = 'msg ' + (ok ? 'ok' : 'err'); el.textContent = text; }\n\n$('addBtn').onclick = function () {\n  var b = this, pick = document.querySelector('input[name=when]:checked').value === 'pick';\n  var data = { name: $('name').value.trim(), email: $('email').value.trim(), when: pick ? $('dt').value : '' };\n  if (!data.email) return show($('addMsg'), false, 'Please enter an email address.');\n  if (pick && !data.when) return show($('addMsg'), false, 'Please pick a date and time, or choose \"Next sending time\".');\n  b.disabled = true; b.textContent = 'Adding...';\n  google.script.run.withSuccessHandler(function (r) {\n    b.disabled = false; b.textContent = 'Add patient';\n    show($('addMsg'), r.ok, r.message);\n    if (r.ok) { $('name').value = ''; $('email').value = ''; $('dt').value = ''; loadRecent(); $('name').focus(); }\n  }).withFailureHandler(function (e) {\n    b.disabled = false; b.textContent = 'Add patient'; show($('addMsg'), false, e.message);\n  }).addFromPage(data);\n};\n\n$('upBtn').onclick = function () {\n  var f = $('file').files[0], b = this;\n  if (!f) return show($('upMsg'), false, 'Choose a file first.');\n  if (f.size > 5 * 1024 * 1024) return show($('upMsg'), false, 'That file is too large (max 5 MB).');\n  b.disabled = true; b.textContent = 'Uploading...';\n  var rd = new FileReader();\n  rd.onload = function () {\n    google.script.run.withSuccessHandler(function (r) {\n      b.disabled = false; b.textContent = 'Upload list'; show($('upMsg'), r.ok, r.message); $('file').value = ''; loadRecent();\n    }).withFailureHandler(function (e) {\n      b.disabled = false; b.textContent = 'Upload list'; show($('upMsg'), false, e.message);\n    }).uploadFromPage(f.name, f.type, String(rd.result).split(',')[1]);\n  };\n  rd.readAsDataURL(f);\n};\n\nfunction loadRecent() {\n  google.script.run.withSuccessHandler(function (r) {\n    $('dash').href = r.dashboard;\n    if (!r.rows.length) { $('recent').innerHTML = '<p class=\"hint\">No patients added yet.</p>'; return; }\n    var h = '<table><tr><th>Name</th><th>Email</th><th>Email goes out</th><th>Status</th><th></th></tr>';\n    r.rows.forEach(function (x) {\n      var cls = /Queued|Waiting/.test(x.status) ? 'wait' : /Opted|Bounced|Failed|Skipped|Cancelled/.test(x.status) ? 'off' : '';\n      h += '<tr><td>' + esc(x.first) + '</td><td>' + esc(x.email) + '</td><td>' + esc(x.when) + '</td><td><span class=\"pill ' + cls + '\">' + esc(x.status) + '</span></td><td>' +\n        (x.canCancel ? '<button class=\"secondary\" onclick=\"cancelOne(\\'' + x.token + '\\', this)\">Cancel</button>' : '') + '</td></tr>';\n    });\n    $('recent').innerHTML = h + '</table>';\n  }).withFailureHandler(function (e) { $('recent').innerHTML = '<p class=\"hint\">' + esc(e.message) + '</p>'; }).recentForPage();\n}\nfunction cancelOne(token, btn) {\n  btn.disabled = true;\n  google.script.run.withSuccessHandler(loadRecent).cancelFromPage(token);\n}\nfunction esc(s) { return String(s == null ? '' : s).replace(/[&<>\"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]; }); }\nloadRecent();\n</script>\n</body>\n</html>\n";
