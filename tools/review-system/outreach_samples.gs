// TEMPORARY: sends the new provider outreach emails as samples to the owner only. Remove after use.
// Plain message + the info@mindmetab.com Gmail signature (read live from Gmail) + opt-out line.
function getGmailSignature_() {
  var me = Session.getEffectiveUser().getEmail();
  var res = UrlFetchApp.fetch('https://gmail.googleapis.com/gmail/v1/users/me/settings/sendAs/' + encodeURIComponent(me),
    { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Could not read Gmail signature: ' + res.getResponseCode());
  return JSON.parse(res.getContentText()).signature || '';
}

function sendOutreachSamples() {
  var to = getSettings_().TEST_RECIPIENT;
  if (!to) throw new Error('No TEST_RECIPIENT set');
  var sigHtml = getGmailSignature_();
  var sigText = sigHtml.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  var OPT = 'Not the right fit? Reply "no thanks" and I won\'t write again. Please don\'t include patient details in email.';
  var LINK = 'https://mindmetab.com/referrals.html';
  var mails = [
    ['[SAMPLE 1 of 4: first email, Day 0] ', 'Psychiatric referrals for your patients in Tacoma', [
      'Hi Jordan,',
      'I\'m Elizabeth Calfos, a psychiatric nurse practitioner in Lakewood. I saw that you care for adults and families at Example Family Clinic in Tacoma, and I know how often primary care ends up holding complex psychiatric cases while patients wait months for psychiatry.',
      'We see patients 13 and older by telehealth anywhere in Washington, usually within 1 to 2 days. With your patient\'s consent, I send you a note within 2 business days of their first visit, and we keep managing their psychiatric care so you don\'t have to.',
      'Referring is easy: fax (206) 210-6572, call (253) 525-5536, or use the two-minute form at LINK',
      'Would a one-page referral guide be useful for your clinic? I\'m happy to send one.']],
    ['[SAMPLE 2 of 4: follow-up, Day 7] ', 'Re: Psychiatric referrals for your patients in Tacoma', [
      'Hi Jordan,',
      'A quick follow-up with something practical. These are the cases where primary care colleagues tell us a psychiatric referral helps most:',
      '- Depression that hasn\'t responded to two adequate medication trials<br>- Possible bipolar disorder before starting or changing an antidepressant<br>- ADHD in a teen or adult who also has anxiety, mood symptoms or substance use<br>- New or worsening mood symptoms in pregnancy or after delivery',
      'For a quick question, the UW Psychiatry Consultation Line and PAL for patients under 19 are excellent. When a patient needs ongoing psychiatric care of their own, we\'re glad to take it, usually within 1 to 2 days.',
      'Is there one kind of case you\'d most like a quick home for?']],
    ['[SAMPLE 3 of 4: last follow-up, Day 21] ', 'Re: Psychiatric referrals for your patients in Tacoma', [
      'Hi Jordan,',
      'I won\'t keep filling your inbox, so this is my last note. If a patient ever needs a psychiatric evaluation or medication management, you can reach us by fax at (206) 210-6572, by phone at (253) 525-5536, or through the two-minute form at LINK',
      'I\'m also glad to give your team a free 20-minute talk on psychiatric red flags in primary care, any time that suits you.',
      'Wishing you a good start to the year,']],
    ['[SAMPLE 4 of 4: thank-you after a referral] ', 'Thank you for the referral', [
      'Hi Jordan,',
      'Thank you for sending your patient our way. We\'ll reach out to them within one business day, verify their insurance, and let your team know once they\'re scheduled. With your patient\'s consent, I\'ll send you a note within 2 business days of their first visit.',
      'If anything comes up, call us at (253) 525-5536 or fax (206) 210-6572. Please keep patient details out of email.',
      'Gratefully,']]
  ];
  mails.forEach(function (m, i) {
    var paras = m[2];
    var html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222;">' +
      paras.map(function (p) { return '<p style="margin:0 0 12px;">' + p.replace('LINK', '<a href="' + LINK + '">mindmetab.com/referrals</a>') + '</p>'; }).join('') +
      '<p style="margin:0 0 16px;">Elizabeth Calfos, DNP, PMHNP-BC</p>' +
      '<div>' + sigHtml + '</div>' +
      (i < 3 ? '<p style="margin:16px 0 0;font-size:12px;color:#777;">' + OPT + '</p>' : '') + '</div>';
    var text = paras.map(function (p) { return p.replace(/<br>/g, '\n').replace('LINK', LINK); }).join('\n\n') +
      '\n\nElizabeth Calfos, DNP, PMHNP-BC\n\n' + sigText + (i < 3 ? '\n\n' + OPT : '');
    GmailApp.sendEmail(to, m[0] + m[1], text, { htmlBody: html, name: 'Elizabeth Calfos | Mind & Metabolism', replyTo: 'info@mindmetab.com' });
  });
  return 'Sent 4 samples';
}
