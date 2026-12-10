/**
 * Review request emails. Clean and personal (inspired by Zocdoc's style): white background, small logo,
 * a short note from the provider, gold stars with one green button, and the practice's Gmail signature.
 * Every star and the button go to the same Google review page (no review gating). No tracking. No health details.
 */
var Templates = (function () {
  var NICK = 'https://support.google.com/maps/answer/15294714';   // Google's help page: post reviews with a custom display name
  var C = { green: '#37725f', gold: '#f2b544', ink: '#222222', muted: '#6b7280', line: '#e5e7eb', link: '#37725f' };
  var SIGNER = 'Elizabeth Calfos, DNP, PMHNP-BC';

  var COPY = {
    initial: {
      subject: 'Thank you from Mind & Metabolism',
      pre: 'Would you take a moment to rate your experience?',
      body: ['Thank you for being a patient at Mind &amp; Metabolism. We\'re a growing local practice, and kind words from patients like you help others in our community find the care they need.',
             'I\'d be grateful if you could take a moment to rate your experience on Google.']
    },
    followup: {
      subject: 'A quick follow-up from Mind & Metabolism',
      pre: 'Just a gentle reminder, and the only one we\'ll send.',
      body: ['Last week I asked if you\'d be willing to share your experience on Google. If you meant to and it slipped your mind, here\'s the link again.',
             'If you\'d rather not, that\'s completely okay. This is the only reminder we\'ll send.']
    }
  };

  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // sig = { html, text } from the live Gmail signature (optional). Its image is removed because the logo is already at the top.
  function build(kind, first, token, s, sig, logoSrc) {
    var c = COPY[kind] || COPY.initial;
    var greet = first ? 'Hi ' + esc(first) + ',' : 'Hi there,';
    var done = s.PREFS_URL + '?t=' + token + '&amp;a=done';
    var stop = s.PREFS_URL + '?t=' + token + '&amp;a=stop';
    var logo = logoSrc || 'cid:logo';
    var font = 'font-family:Arial,Helvetica,sans-serif;';
    var p = function (t) { return '<p style="margin:0 0 16px;">' + t + '</p>'; };
    var a = function (href, t, extra) { return '<a href="' + href + '" style="color:' + C.link + ';' + (extra || '') + '">' + t + '</a>'; };
    var sigHtml = sig && sig.html ? stripImages(sig.html)
      : 'Mind &amp; Metabolism LLC<br>5515 Steilacoom Blvd SW, Suite 127<br>Lakewood, WA 98499<br>Phone: 253-525-5536<br>Fax: 206-210-6572<br>' + a('https://mindmetab.com/', 'www.mindmetab.com');
    var sigPlain = sig && sig.text ? sig.text
      : 'Mind & Metabolism LLC\n5515 Steilacoom Blvd SW, Suite 127\nLakewood, WA 98499\nPhone: 253-525-5536\nFax: 206-210-6572\nwww.mindmetab.com';
    var star = '<a href="' + s.REVIEW_URL + '" style="text-decoration:none;color:' + C.gold + ';font-size:34px;line-height:1;padding:0 3px;">&#9733;</a>';

    var html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<meta name="color-scheme" content="light only"><title>Mind &amp; Metabolism</title></head>' +
      '<body style="margin:0;padding:0;background:#ffffff;">' +
      '<div style="display:none;max-height:0;overflow:hidden;opacity:0;">' + c.pre + '</div>' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff"><tr><td align="center" style="padding:28px 16px;">' +
      '<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;' + font + 'color:' + C.ink + ';font-size:16px;line-height:1.6;">' +
      // logo
      '<tr><td align="center" style="padding:0 0 26px;"><a href="https://mindmetab.com/" style="text-decoration:none;">' +
      '<img src="' + logo + '" width="150" alt="Mind &amp; Metabolism" style="display:block;width:150px;height:auto;border:0;"></a></td></tr>' +
      // note
      '<tr><td style="padding:0 4px;">' + p(greet) + c.body.map(p).join('') + '</td></tr>' +
      // stars + button
      '<tr><td align="center" style="padding:8px 0 4px;">' + star + star + star + star + star + '</td></tr>' +
      '<tr><td align="center" style="padding:12px 0 8px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>' +
      '<td align="center" bgcolor="' + C.green + '" style="border-radius:8px;background-color:' + C.green + ';">' +
      '<a href="' + s.REVIEW_URL + '" style="display:inline-block;padding:14px 30px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px;' + font + '">Rate your experience</a>' +
      '</td></tr></table></td></tr>' +
      // gentle notes
      '<tr><td style="padding:18px 4px 4px;font-size:13px;line-height:1.6;color:' + C.muted + ';">' +
      'This is completely optional and has no effect on your care. Google reviews are public, so you\'re welcome to post with your initials or a nickname (' +
      a(NICK, 'here\'s how') + '). Please don\'t include health details. If you\'d rather share feedback privately, just reply to this email.</td></tr>' +
      // sign-off and signature
      '<tr><td style="padding:22px 4px 0;font-size:15px;">' +
      '<p style="margin:0 0 2px;">With gratitude,</p><p style="margin:0 0 14px;font-weight:bold;">' + SIGNER + '</p>' +
      '<div style="font-size:13px;color:#444;">' + sigHtml + '</div></td></tr>' +
      // footer links
      '<tr><td style="padding:22px 4px 0;"><div style="border-top:1px solid ' + C.line + ';padding-top:14px;font-size:12px;line-height:1.7;color:' + C.muted + ';">' +
      'Already left a review? ' + a(done, 'Let us know') + ' and we won\'t send a reminder. ' +
      'Prefer not to get these emails? ' + a(stop, 'Unsubscribe') + '.<br>' +
      'If this is an emergency, call or text 988 or call 911.</div></td></tr>' +
      '</table></td></tr></table></body></html>';

    var plainDone = s.PREFS_URL + '?t=' + token + '&a=done', plainStop = s.PREFS_URL + '?t=' + token + '&a=stop';
    var text = (first ? 'Hi ' + first + ',' : 'Hi there,') + '\n\n' +
      c.body.map(function (b) { return b.replace(/&amp;/g, '&'); }).join('\n\n') +
      '\n\nRate your experience: ' + s.REVIEW_URL +
      '\n\nThis is completely optional and has no effect on your care. Google reviews are public, so you\'re welcome to post with your initials or a nickname (how: ' + NICK + '). Please don\'t include health details. If you\'d rather share feedback privately, just reply to this email.' +
      '\n\nWith gratitude,\n' + SIGNER + '\n\n' + sigPlain +
      '\n\nAlready left a review? ' + plainDone + '\nUnsubscribe: ' + plainStop +
      '\nIf this is an emergency, call or text 988 or call 911.';
    return { subject: c.subject, html: html, text: text };
  }

  function stripImages(html) {
    return String(html || '').replace(/<img\b[^>]*>/gi, '').replace(/^(\s*<div[^>]*>)?\s*<div>\s*<br>\s*<\/div>/i, '$1');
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
