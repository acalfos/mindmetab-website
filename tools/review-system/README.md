# Google review system (Apps Script, runs inside info@mindmetab.com)

No patient data lives in this repo. Patient names/emails stay in the private Google Sheet in the practice's
HIPAA-covered Google Workspace.

- `apps-script/`: source (Core, Templates, Reviews, Code, Entry.html, appsscript.json)
- `install-combined.gs`: all .gs files plus Entry.html combined into one file, pasted into the bound project
- `test/`: run `node test/test.js && node test/integration.js` (synthetic data only)

Rules:
1. Never send patient emails or previews through the Gmail connector. It rewrites links into google.com/url and
   recipients see Google's "Redirect Notice". Only the Apps Script sends.
2. Review button links to https://mindmetab.com/review.html (our own page, forwards to Google).
3. Previews/tests go only to the owner's personal Gmail. Max 2 emails per patient. Adults only.
4. Review replies never use the reviewer's name and never confirm anyone is a patient. 1 to 3 star replies need the owner's tap.
