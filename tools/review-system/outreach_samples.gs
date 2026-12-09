// TEMPORARY: sends the new provider outreach emails as plain-text samples to the owner only. Remove after use.
function sendOutreachSamples() {
  var to = getSettings_().TEST_RECIPIENT;   // owner's personal Gmail, from the private Settings tab
  if (!to) throw new Error('No TEST_RECIPIENT set');
  var sig = '\n\nElizabeth Calfos, DNP, PMHNP-BC\nMind & Metabolism | Phone (253) 525-5536 | Fax (206) 210-6572\n5515 Steilacoom Blvd SW, Suite 127, Lakewood, WA 98499\nPlease don\'t include patient details in email. Not the right fit? Reply "no thanks" and I won\'t write again.';
  var mails = [
    ['Psychiatric referrals for your patients in Tacoma',
     'Hi Jordan,\n\n' +
     'I\'m Elizabeth Calfos, a psychiatric nurse practitioner in Lakewood. I saw that you care for adults and families at Example Family Clinic in Tacoma, and I know how often primary care ends up holding complex psychiatric cases while patients wait months for psychiatry.\n\n' +
     'We see patients 13 and older by telehealth anywhere in Washington, usually within 1 to 2 days. With your patient\'s consent, I send you a note within 2 business days of their first visit, and we keep managing their psychiatric care so you don\'t have to.\n\n' +
     'Referring is easy: fax (206) 210-6572, call (253) 525-5536, or use the two-minute form at https://mindmetab.com/referrals.html\n\n' +
     'Would a one-page referral guide be useful for your clinic? I\'m happy to send one.\n\n' +
     'Elizabeth' + sig],
    ['Re: Psychiatric referrals for your patients in Tacoma',
     'Hi Jordan,\n\n' +
     'A quick follow-up with something practical. These are the cases where primary care colleagues tell us a psychiatric referral helps most:\n\n' +
     '- Depression that hasn\'t responded to two adequate medication trials\n' +
     '- Possible bipolar disorder before starting or changing an antidepressant\n' +
     '- ADHD in a teen or adult who also has anxiety, mood symptoms or substance use\n' +
     '- New or worsening mood symptoms in pregnancy or after delivery\n\n' +
     'For a quick question, the UW Psychiatry Consultation Line and PAL for patients under 19 are excellent. When a patient needs ongoing psychiatric care of their own, we\'re glad to take it, usually within 1 to 2 days.\n\n' +
     'Is there one kind of case you\'d most like a quick home for?\n\n' +
     'Elizabeth' + sig],
    ['Re: Psychiatric referrals for your patients in Tacoma',
     'Hi Jordan,\n\n' +
     'I won\'t keep filling your inbox, so this is my last note. If a patient ever needs a psychiatric evaluation or medication management, you can reach us by fax at (206) 210-6572, by phone at (253) 525-5536, or through the two-minute form at https://mindmetab.com/referrals.html\n\n' +
     'I\'m also glad to give your team a free 20-minute talk on psychiatric red flags in primary care, any time that suits you.\n\n' +
     'Wishing you a good start to the year,\nElizabeth' + sig],
    ['Thank you for the referral',
     'Hi Jordan,\n\n' +
     'Thank you for sending your patient our way. We\'ll reach out to them within one business day, verify their insurance, and let your team know once they\'re scheduled. With your patient\'s consent, I\'ll send you a note within 2 business days of their first visit.\n\n' +
     'If anything comes up, call us at (253) 525-5536 or fax (206) 210-6572. Please keep patient details out of email.\n\n' +
     'Gratefully,\nElizabeth\n\nElizabeth Calfos, DNP, PMHNP-BC\nMind & Metabolism | Phone (253) 525-5536 | Fax (206) 210-6572\n5515 Steilacoom Blvd SW, Suite 127, Lakewood, WA 98499']
  ];
  var labels = ['[SAMPLE 1 of 4: first email, Day 0] ', '[SAMPLE 2 of 4: follow-up, Day 7] ', '[SAMPLE 3 of 4: last follow-up, Day 21] ', '[SAMPLE 4 of 4: thank-you after a referral] '];
  mails.forEach(function (m, i) {
    GmailApp.sendEmail(to, labels[i] + m[0], m[1], { name: 'Elizabeth Calfos | Mind & Metabolism', replyTo: 'info@mindmetab.com' });
  });
  return 'Sent 4 samples';
}
