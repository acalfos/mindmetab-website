// TEMPORARY: sends the facility outreach emails as samples to the owner only. Remove after use.
// Plain message + the info@mindmetab.com Gmail signature (read live from Gmail) + opt-out line.
function getGmailSignatureF_() {
  return Gmail.Users.Settings.SendAs.get('me', Session.getEffectiveUser().getEmail()).signature || '';
}

function sendFacilityDrafts() {
  var to = getSettings_().TEST_RECIPIENT;
  if (!to) throw new Error('No TEST_RECIPIENT set');
  var sigHtml = getGmailSignatureF_();
  var sigText = Templates.sigText(sigHtml);
  var LINK = 'https://mindmetab.com/referrals.html';
  var OPT = 'Not the right fit? Reply "no thanks" and I won\'t write again. Please don\'t include resident details in email.';
  var mails = [
    ['[FACILITY DRAFT 1 of 4: first email, Day 0] ', 'Psychiatric care for your residents at Example Care Center', [
      'Hi Jordan,',
      'I\'m Elizabeth Calfos, a psychiatric nurse practitioner with Mind &amp; Metabolism in Lakewood. I saw that Example Care Center cares for older adults in Lakewood, and I know how hard it can be to get timely psychiatric care for residents.',
      'We provide psychiatric evaluations and medication management by telehealth for residents anywhere in Washington, usually within 1 to 2 days. A nurse or caregiver helps the resident join from a tablet or laptop, and we send a visit note to the resident\'s attending provider within 2 business days.',
      'We often help with depression, anxiety, sleep problems, mood and behavior changes with dementia, and reviews of psychiatric and sedating medications. We\'re in network with Medicare, Washington Apple Health plans and most major commercial plans.',
      'Would a 15-minute call with your administrator or Director of Nursing be helpful? You can also reach us by fax at (206) 210-6572, by phone at (253) 525-5536, or through the two-minute form at LINK']],
    ['[FACILITY DRAFT 2 of 4: follow-up, Day 7] ', 'Re: Psychiatric care for your residents at Example Care Center', [
      'Hi Jordan,',
      'A quick follow-up with how working together usually looks:',
      '- Your team faxes or calls in a referral<br>- We verify coverage and schedule the resident, usually within 1 to 2 days<br>- The visit happens by telehealth, with a staff member helping the resident join<br>- The attending provider gets our note within 2 business days, and we keep seeing the resident on a regular schedule',
      'I\'m happy to send a one-page guide your nurses can keep at the station.',
      'If there\'s a resident your team is concerned about now, just call (253) 525-5536 and we\'ll take it from there.']],
    ['[FACILITY DRAFT 3 of 4: last follow-up, Day 21] ', 'Re: Psychiatric care for your residents at Example Care Center', [
      'Hi Jordan,',
      'I won\'t keep filling your inbox, so this is my last note. Whenever a resident needs a psychiatric evaluation or medication review, you can reach us by fax at (206) 210-6572, by phone at (253) 525-5536, or through the two-minute form at LINK',
      'I\'m also glad to give your staff a free 20-minute training on responding to mood and behavior changes in residents, any time that suits you.',
      'Wishing you and your team a good start to the year,']],
    ['[FACILITY DRAFT 4 of 4: thank-you after a referral] ', 'Thank you for the referral', [
      'Hi Jordan,',
      'Thank you for trusting us with your resident\'s care. We\'ll reach out within one business day to verify coverage and set up the first visit, and we\'ll coordinate the time with your nursing team. The attending provider will get our note within 2 business days of the visit.',
      'If anything comes up, call us at (253) 525-5536 or fax (206) 210-6572. Please keep resident details out of email.',
      'Gratefully,']]
  ];
  mails.forEach(function (m, i) {
    var paras = m[2];
    var html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222;">' +
      paras.map(function (p) { return '<p style="margin:0 0 12px;">' + p.replace('LINK', '<a href="' + LINK + '">mindmetab.com/referrals</a>') + '</p>'; }).join('') +
      '<p style="margin:0 0 16px;">Elizabeth Calfos, DNP, PMHNP-BC</p>' +
      '<div>' + sigHtml + '</div>' +
      (i < 3 ? '<p style="margin:16px 0 0;font-size:12px;color:#777;">' + OPT + '</p>' : '') + '</div>';
    var text = paras.map(function (p) { return p.replace(/<br>/g, '\n').replace(/&amp;/g, '&').replace('LINK', LINK); }).join('\n\n') +
      '\n\nElizabeth Calfos, DNP, PMHNP-BC\n\n' + sigText + (i < 3 ? '\n\n' + OPT : '');
    GmailApp.sendEmail(to, m[0] + m[1], text, { htmlBody: html, name: 'Elizabeth Calfos | Mind & Metabolism', replyTo: 'info@mindmetab.com' });
  });
  return 'Sent 4 facility drafts';
}
