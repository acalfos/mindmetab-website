const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const [f, w] of [['preview-New-initial.html', 680], ['preview-New-initial.html', 390]]) {
    const p = await b.newPage({ viewport: { width: w, height: 900 } });
    await p.goto('file://' + __dirname + '/' + f);
    await p.screenshot({ path: __dirname + `/shot-${w}.png`, fullPage: true });
  }
  await b.close();
})();
