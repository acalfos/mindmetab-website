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

  /** New patient rows. An email that was already emailed (or opted out) is never added again.
   *  An email that was cancelled before anything was sent can be added again: that row is reused. */
  function enroll(people, ledger, now, tokenFn) {
    var seen = {}, out = [], dup = 0, revive = [];
    ledger.forEach(function (r, i) {
      var e = String(r[0]).toLowerCase();
      seen[e] = (r[4] === S.CANCELLED && !(Number(r[5]) > 0)) ? { revive: i } : 1;
    });
    people.forEach(function (p) {
      var hit = seen[p.email];
      if (hit && hit.revive !== undefined) {
        var sched = p.when && p.when.getTime() > now.getTime();
        revive.push({ index: hit.revive, first: p.first, next: sched ? p.when : now, note: sched ? SCHEDULED : '' });
        seen[p.email] = 1; return;
      }
      if (hit) { dup++; return; }
      var ok = EMAIL_RE.test(p.email);
      if (p.email) seen[p.email] = 1;
      if (!p.email) return;
      var sched2 = ok && p.when && p.when.getTime() > now.getTime();
      out.push([p.email, tokenFn(), p.first, now, ok ? S.QUEUED : S.SKIPPED, 0, '', ok ? (sched2 ? p.when : now) : '',
                ok ? (sched2 ? SCHEDULED : '') : 'Email looks invalid']);
    });
    return { rows: out, duplicates: dup, revive: revive };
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
