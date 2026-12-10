// Unit tests with SYNTHETIC data only. Run: node test/test.js
const path = require('path'), assert = require('assert');
const dir = path.join(__dirname, '..', 'apps-script');
const Core = require(path.join(dir, 'Core.gs'));
const Templates = require(path.join(dir, 'Templates.gs'));
const S = Core.S, DAY = 86400000;
const s = { MAX_EMAILS: 2, FOLLOWUP_DAYS: 7, DAILY_LIMIT: 25, REVIEW_URL: 'https://mindmetab.com/review.html',
  PREFS_URL: 'https://mindmetab.com/review-preferences.html' };
let n = 0; const tok = () => (++n).toString(16).padStart(32, 'a');
const t0 = new Date('2027-01-05T19:00:00Z');
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; };

// Parsing: names + emails in any common layout
let p = Core.parseRows([['Name', 'Email'], ['Jane Doe', 'Jane.Test@Example.com'], ['DOE, JOHN M', 'john.test@example.com'], ['', '']]);
ok(p.length === 2 && p[0].first === 'Jane' && p[0].email === 'jane.test@example.com' && p[1].first === 'John', 'Name/Email headers');
p = Core.parseRows([['First Name', 'Last Name', 'E-mail Address'], ['amy', 'Lee', 'amy.test@example.com']]);
ok(p[0].first === 'Amy', 'First/Last/E-mail headers');
p = Core.parseRows([['Bo Ray', 'bo.test@example.com'], ['Cy Fox', 'cy.test@example.com']]);
ok(p.length === 2 && p[0].first === 'Bo' && p[1].email === 'cy.test@example.com', 'no header row');
p = Core.parseRows([['Email'], ['solo.test@example.com']]);
ok(p[0].first === '' && Templates.build('initial', '', 'f'.repeat(32), s).html.includes('Hi there,'), 'email only: greets "Hi there,"');

// Enrollment and duplicates
let ledger = Core.enroll(Core.parseRows([['Name', 'Email'], ['Jane', 'jane.test@example.com'], ['Jane again', 'JANE.test@example.com'],
  ['Bad', 'not-an-email'], ['Kim', 'kim.test@example.com']]), [], t0, tok);
ok(ledger.rows.length === 3 && ledger.duplicates === 1, 'same email twice in one upload counts once');
ledger = ledger.rows;
ok(ledger.find(r => r[0] === 'not-an-email')[4] === S.SKIPPED, 'invalid email skipped');
const again = Core.enroll(Core.parseRows([['Name', 'Email'], ['Jane', 'jane.test@example.com'], ['New', 'new.test@example.com']]), ledger, t0, tok);
ok(again.rows.length === 1 && again.duplicates === 1, 'updated list: only new people added');

// Sequence: day 0 and day 7, then stop
function sim(L, days) {
  const out = [];
  for (let d = 0; d <= days; d++) { const now = new Date(t0.getTime() + d * DAY);
    Core.plan(L, now, s, 25).forEach(x => { out.push([d, x.kind, L[x.index][0]]); L[x.index] = Core.afterSend(L[x.index], now, s); }); }
  return out;
}
let L = ledger.map(r => r.slice());
const jane = sim(L, 60).filter(x => x[2] === 'jane.test@example.com').map(x => [x[0], x[1]]);
ok(JSON.stringify(jane) === '[[0,"initial"],[7,"followup"]]', 'exactly two emails, 7 days apart: ' + JSON.stringify(jane));
ok(L.find(r => r[0] === 'jane.test@example.com')[4] === S.FINISHED, 'finished after follow-up');

// Said done / opted out after first email -> no follow-up
L = ledger.map(r => r.slice());
L[0] = Core.afterSend(L[0], t0, s); L[0] = Core.applyChoice(L[0], 'done', t0);
L[1] = Core.afterSend(L[1], t0, s); L[1] = Core.applyChoice(L[1], 'stop', t0);
ok(sim(L, 30).filter(x => x[2] === L[0][0] || x[2] === L[1][0]).length === 0, 'done and opt-out stop the follow-up');
ok(Core.applyChoice(L[1], 'done', t0)[4] === S.OPTOUT, 'opt-out is never overwritten');

// Daily limit, follow-ups first
const big = [];
for (let k = 0; k < 40; k++) big.push([`p${k}@example.com`, tok(), 'X', t0, S.QUEUED, 0, '', t0, '']);
big.push(['f@example.com', tok(), 'F', t0, S.ACTIVE, 1, t0, t0, '']);
const pl = Core.plan(big, t0, s, 25);
ok(pl.length === 25 && pl[0].kind === 'followup', 'max 25 a day, follow-ups first');
ok(Core.plan(big, t0, s, 0).length === 0, 'no room left today = nothing sent');

// Send window (Pacific): default Mon-Sat 9-6; owner can change it
ok(Core.inSendWindow(2, 11, s), 'Tue 11am sends');
ok(!Core.inSendWindow(2, 7, s), '7am does not send');
ok(!Core.inSendWindow(7, 11, s), 'Sunday does not send');
ok(Core.inSendWindow(4, 10, { SEND_DAYS: 'Tue, Thu', SEND_START_HOUR: 10, SEND_END_HOUR: 12 }) && !Core.inSendWindow(3, 10, { SEND_DAYS: 'Tue,Thu', SEND_START_HOUR: 10, SEND_END_HOUR: 12 }), 'custom days and hours');

// Scheduled date and time
const when = new Date(t0.getTime() + 3 * DAY);
let sch = Core.enroll(Core.parseRows([['Name', 'Email', 'Send on'], ['Sue', 'sue.test@example.com', when], ['Al', 'al.test@example.com', '']]), [], t0, tok).rows;
ok(sch[0][7].getTime() === when.getTime() && sch[0][8] === 'Scheduled' && sch[1][7].getTime() === t0.getTime(), 'send-on date stored; blank means now');
ok(Core.plan(sch, t0, s, 25, true).length === 1, 'scheduled person waits until their time');
ok(Core.plan(sch, when, s, 25, false).length === 1 && Core.plan(sch, when, s, 25, false)[0].index === 0, 'scheduled time is honored even outside the usual window');
const txt = Core.parseRows([['Name', 'Email', 'Send on'], ['Ty', 'ty.test@example.com', '12/15/2026 10:00 AM']]);
ok(txt[0].when && txt[0].when.getDate() === 15, 'typed date and time understood');

// Review replies: safe text, no names, low stars wait for owner
const r5 = Core.replyFor({ reviewId: 'a1', starRating: 'FIVE', comment: 'Dr. Calfos helped my depression so much', reviewer: { displayName: 'Sam Test' } });
ok(r5.auto && !/Sam|depress|patient|treat|care|visit|Calfos/i.test(r5.text), 'five-star reply is generic: ' + r5.text);
ok(Core.replyFor({ reviewId: 'a2', starRating: 'FOUR', comment: '' }).text.includes('rating'), 'rating-only reply');
const r2 = Core.replyFor({ reviewId: 'a3', starRating: 'TWO', comment: 'bad' });
ok(!r2.auto && /privacy/.test(r2.text) && !/patient/i.test(r2.text), 'low star waits for owner, privacy-safe');

// Emails: content, links, privacy
const banned = /adhd|depress|anxiety|bipolar|therapy|psychiatr|prescri|treatment|appointment/i;
['initial', 'followup'].forEach(k => {
  const e = Templates.build(k, 'Jane<b>', 'f'.repeat(32), s);
  ok(e.html.includes('href="https://mindmetab.com/review.html"'), k + ': review button');
  ok(e.html.includes('review-preferences.html?t=ffffffffffffffffffffffffffffffff&amp;a=stop') && e.html.includes('&amp;a=done'), k + ': done/unsubscribe links');
  ok(!banned.test(e.subject + e.html), k + ': no clinical words');
  ok(e.html.includes('Jane&lt;b&gt;'), k + ': name escaped');
  ok(!/<img[^>]+src="http/i.test(e.html) && !/utm_|pixel|track/i.test(e.html), k + ': no tracking');
  ok(/optional/.test(e.html) && /public/.test(e.html) && /initials or a nickname/.test(e.html) && e.html.includes('support.google.com/maps/answer/15294714'), k + ': voluntary, public, initials tip');
  ok(/Elizabeth Calfos/.test(e.html) && (e.html.match(/mindmetab.com\/review.html/g)||[]).length === 6, k + ": signed by provider; 5 stars + button all go to the same review page");
});
ok(Templates.build('followup', 'A', 'f'.repeat(32), s).text.includes('only reminder'), 'follow-up says it is the only reminder');

// Metrics
const m = Core.metrics(ledger, [[new Date(), 'x', 'sent_initial'], [new Date(), 'x', 'sent_followup'], [new Date(), 'x', 'said_done']]);
ok(m.total === 3 && m.eligible === 2 && m.skipped === 1 && m.initial === 1 && m.week.followups === 1 && m.byMonth[0][3] === 1, 'metrics');

console.log('UNIT PASS:', pass, 'checks');
