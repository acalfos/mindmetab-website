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
