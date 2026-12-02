// Layout helper for the formatted edition.
//   node fmt.js prep in.html out.html   measure blocks, add keep-together wrappers, write new HTML
//   node fmt.js pdf  in.html out.pdf [debug]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const MM = 96 / 25.4;
const CONTENT_W = Math.round(160 * MM);      // A4 minus 2 x 25 mm
const PAGE_H = 247 * MM;                     // A4 minus 2 x 25 mm
const LIMIT = PAGE_H * 0.975;                 // safety allowance for print rounding

(async () => {
  const [mode, input, output, flag] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: CONTENT_W, height: 1200 } });
  await page.emulateMedia({ media: 'print' });
  await page.goto('file://' + path.resolve(input), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);

  if (mode === 'prep') {
    const stats = await page.evaluate((LIMIT) => {
      const h = (el) => el.getBoundingClientRect().height;
      const span = (a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().top;
      const isHeading = (el) => el && /^H[23]$/.test(el.tagName);
      const s = { tables: 0, fitTables: 0, pres: 0, fitPres: 0, groups: 0, tall: [] };
      const main = document.querySelector('main');
      const blocks = Array.from(main.querySelectorAll(':scope > table, :scope > pre, :scope > figure, :scope > ul, :scope > ol'));
      blocks.forEach((b, i) => {
        const tag = b.tagName;
        let fits = h(b) <= LIMIT;
        if (tag === 'TABLE') { s.tables++; if (fits) { s.fitTables++; b.classList.add('fits'); } else s.tall.push('table ' + Math.round(h(b))); }
        if (tag === 'PRE') { s.pres++; if (fits) { s.fitPres++; b.classList.add('fits'); } else s.tall.push('pre ' + Math.round(h(b))); }
        b.dataset.h = Math.round(h(b));
        // What should travel with the block: the paragraph that introduces it, any other short
        // paragraphs between it and the heading above (at most three in all), and that heading.
        const isList = tag === 'UL' || tag === 'OL';
        const members = [];
        let e = b.previousElementSibling;
        while (e && e.tagName === 'P' && members.length < 3) { members.unshift(e); e = e.previousElementSibling; }
        let reachedHeading = false;
        while (isHeading(e)) { members.unshift(e); reachedHeading = true; e = e.previousElementSibling; }
        if (!reachedHeading) members.splice(0, Math.max(0, members.length - 1));   // only the introducing paragraph
        if (!members.length) return;
        const intro = b.previousElementSibling.tagName === 'P' ? b.previousElementSibling : null;
        // a block that fits alone but not together with its introduction is treated as a long block:
        // it starts under its introduction and breaks between rows
        if (fits && intro && span(intro, b) > LIMIT) {
          fits = false; b.classList.remove('fits'); s.demoted = (s.demoted || 0) + 1;
        }
        if (!fits || (isList && h(b) > LIMIT * 0.45)) {
          members.forEach((m) => m.classList.add('kn'));      // hold the lead-in to the start of the block
          return;
        }
        // Largest group that fits on a page, and the preferred (smaller) group that keeps pages full.
        let kmin = 0;
        while (kmin < members.length && span(members[kmin], b) > LIMIT) kmin++;
        let kpref = kmin;
        while (kpref < members.length - 1 && span(members[kpref], b) > LIMIT * 0.6) kpref++;
        // What is left above the group must be nothing, or a heading with at least three lines of text.
        const leftoverOk = (k) => {
          if (k === 0) return true;
          const left = members.slice(0, k);
          if (!left.some(isHeading)) return true;
          if (isHeading(left[left.length - 1])) return false;
          const text = left.filter((m) => m.tagName === 'P').reduce((t, m) => t + h(m), 0);
          return text >= 55;
        };
        let k = kpref;
        while (k > kmin && !leftoverOk(k)) k--;
        if (!leftoverOk(k)) { k = kmin; while (k < members.length && isHeading(members[k])) k++; }
        members.slice(0, k).forEach((m) => { m.dataset.free = '1'; });
        if (k >= members.length) return;
        const start = members[k];
        const wrap = document.createElement('div');
        wrap.className = 'keep' + (isList ? ' list' : '');
        start.parentNode.insertBefore(wrap, start);
        let n = start;
        while (true) { const next = n.nextElementSibling; wrap.appendChild(n); if (n === b) break; n = next; }
        s.groups++;
      });
      // a heading followed by a paragraph of fewer than three lines keeps that paragraph with what follows
      main.querySelectorAll('h2, h3').forEach((hd) => {
        const p = hd.nextElementSibling;
        if (p && p.tagName === 'P' && h(p) < 50 && !p.dataset.free) p.classList.add('kn');
      });
      return s;
    }, LIMIT);
    console.log('  prep:', JSON.stringify(stats));
    const html = await page.evaluate(() => '<!doctype html>' + document.documentElement.outerHTML);
    fs.writeFileSync(output, html);
  } else {
    if (flag === 'debug') await page.evaluate(() => document.body.classList.add('debug'));
    await page.pdf({ path: output, preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false, outline: true, tagged: true });
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
