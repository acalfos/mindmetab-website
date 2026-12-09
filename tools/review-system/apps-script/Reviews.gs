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
    var link = (s.PUBLIC_URL || ScriptApp.getService().getUrl()) + '?r=' + encodeURIComponent(review.reviewId) + '&k=' + key;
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
