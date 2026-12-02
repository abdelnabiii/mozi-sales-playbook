const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const [html, pdf] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('file://' + path.resolve(html), { waitUntil: 'load' });
  await page.pdf({
    path: pdf,
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate:
      '<div style="width:100%;font-family:Inter,Arial,sans-serif;font-size:8px;color:#6b7280;padding:0 16mm;display:flex;justify-content:space-between;">' +
      '<span>Sales Playbook</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
    margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' },
    outline: true,
    tagged: true,
  });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
