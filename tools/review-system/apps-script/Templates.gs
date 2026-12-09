/**
 * Review request emails. Plain, personal style (like a normal email from the practice) so they land in the inbox.
 * The live Gmail signature of the sending account is added below the sign-off by Code.gs.
 * No designs, no banners, no tracking. No health details.
 */
var Templates = (function () {
  var NICK = 'https://support.google.com/maps/answer/15294714';   // Google's help page: post reviews with a custom display name
  var LINK = 'color:#1a5fb4;';

  var COPY = {
    initial: {
      subject: 'Thank you from Mind & Metabolism',
      body: ['Thank you for choosing Mind &amp; Metabolism. It means a lot to our whole team that you trusted us with your care.',
             'If you\'re comfortable, would you share a few honest words about your experience on Google? It takes about a minute, and it helps others in Washington find the support they\'re looking for.']
    },
    followup: {
      subject: 'A quick follow-up from Mind & Metabolism',
      body: ['Last week we asked if you\'d be willing to share your experience on Google. If you meant to and it slipped your mind, here\'s the link again.',
             'If you\'d rather not, that\'s completely okay. This is the only reminder we\'ll send.']
    }
  };

  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // sig = { html, text } from the live Gmail signature (optional; falls back to a plain practice signature)
  function build(kind, first, token, s, sig) {
    var c = COPY[kind] || COPY.initial;
    var greet = first ? 'Hi ' + esc(first) + ',' : 'Hello,';
    var done = s.PREFS_URL + '?t=' + token + '&amp;a=done';
    var stop = s.PREFS_URL + '?t=' + token + '&amp;a=stop';
    var p = function (t) { return '<p style="margin:0 0 14px;">' + t + '</p>'; };
    var a = function (href, t) { return '<a href="' + href + '" style="' + LINK + '">' + t + '</a>'; };
    var fallback = {
      html: 'Mind &amp; Metabolism LLC<br>5515 Steilacoom Blvd SW, Suite 127<br>Lakewood, WA 98499<br>Phone: 253-525-5536<br>' + a('https://mindmetab.com/', 'www.mindmetab.com'),
      text: 'Mind & Metabolism LLC\n5515 Steilacoom Blvd SW, Suite 127\nLakewood, WA 98499\nPhone: 253-525-5536\nwww.mindmetab.com'
    };
    sig = (sig && sig.html) ? sig : fallback;

    var html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#222;">' +
      p(greet) +
      c.body.map(p).join('') +
      p('Leave a review here: ' + a(s.REVIEW_URL, s.REVIEW_URL)) +
      p('A few things to know: this is completely optional, and it has no effect on your care. Google reviews are public, so you\'re welcome to post using your initials or a nickname (' +
        a(NICK, 'here\'s how') + '). Please don\'t include health details. If you\'d rather share feedback privately, just reply to this email.') +
      '<p style="margin:0 0 4px;">With gratitude,</p>' +
      '<div style="margin:0 0 18px;">' + sig.html + '</div>' +
      '<p style="margin:0;font-size:12px;color:#666;">Already left a review? ' + a(done, 'Let us know') + ' and we won\'t send a reminder. ' +
        'Prefer not to get these emails? ' + a(stop, 'Unsubscribe') + '.<br>' +
        'If this is an emergency, call or text 988 or call 911.</p>' +
      '</div>';

    var plainDone = s.PREFS_URL + '?t=' + token + '&a=done', plainStop = s.PREFS_URL + '?t=' + token + '&a=stop';
    var text = (first ? 'Hi ' + first + ',' : 'Hello,') + '\n\n' +
      c.body.map(function (b) { return b.replace(/&amp;/g, '&'); }).join('\n\n') +
      '\n\nLeave a review here: ' + s.REVIEW_URL +
      '\n\nA few things to know: this is completely optional, and it has no effect on your care. Google reviews are public, so you\'re welcome to post using your initials or a nickname (how: ' + NICK + '). Please don\'t include health details. If you\'d rather share feedback privately, just reply to this email.' +
      '\n\nWith gratitude,\n' + sig.text +
      '\n\nAlready left a review? ' + plainDone + '\nUnsubscribe: ' + plainStop +
      '\nIf this is an emergency, call or text 988 or call 911.';
    return { subject: c.subject, html: html, text: text };
  }

  // Turns a Gmail signature (HTML) into readable plain text, one line per line.
  function sigText(html) {
    return String(html || '')
      .replace(/<br\b[^>]*>/gi, '\n').replace(/<\/(div|p|tr|li|h\d)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .split('\n').map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean).join('\n');
  }

  return { build: build, sigText: sigText };
})();

if (typeof module !== 'undefined') module.exports = Templates;
