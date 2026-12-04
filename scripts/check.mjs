// 驗收檢查 + 截圖（需要 Playwright；不是網站本身的依賴）
//   node scripts/check.mjs            只檢查
//   node scripts/check.mjs --shots    檢查並輸出截圖到 docs/screenshots/
// 檢查項目：JS 錯誤、各寬度是否橫向溢出、站內連結是否存在、導覽選單、複製功能、分頁鍵盤操作。
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); }

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const BASE = '/the-unfinished-love/';
const SHOTS = process.argv.includes('--shots');
const ZH_PAGES = ['index', 'story', 'archive', 'possibilities', 'guide', 'preview', 'begin', '404'];
// 英文版在 en/ 底下
const PAGES = [...ZH_PAGES, ...ZH_PAGES.map((p) => `en/${p}`)];
const WIDTHS = [320, 360, 375, 390, 400, 768, 1280, 1440];
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

const server = createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (!p.startsWith(BASE)) { res.writeHead(404); return res.end(); }
  let rel = decodeURIComponent(p.slice(BASE.length)) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  try { res.writeHead(200, { 'Content-Type': TYPES[extname(rel)] || 'application/octet-stream' }); res.end(await readFile(join(dist, rel))); }
  catch { res.writeHead(404); res.end('missing'); }
}).listen(0);
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined });
const problems = [];
const url = (slug) => `${origin}${BASE}${/(^|\/)index$/.test(slug) ? slug.replace(/index$/, '') : slug + '.html'}`;

for (const w of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1 });
  // 外部字體在離線測試時不載入
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`[${w}] JS 錯誤：${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_FAILED/.test(m.text())) problems.push(`[${w}] console：${m.text()}`); });
  page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(origin)) problems.push(`[${w}] ${r.status()} ${r.url()}`); });
  for (const slug of PAGES) {
    await page.goto(url(slug), { waitUntil: 'load' });
    const over = await page.evaluate(() => {
      const docW = document.documentElement.clientWidth;
      const bad = [];
      document.querySelectorAll('body *').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width && r.right > docW + 1 && getComputedStyle(el).position !== 'fixed' && !el.closest('.tablist, .visually-hidden, .skip-link, pre')) bad.push(`${el.tagName.toLowerCase()}.${el.className}`.slice(0, 60));
      });
      return { scroll: document.documentElement.scrollWidth > docW, bad: bad.slice(0, 5) };
    });
    if (over.scroll || over.bad.length) problems.push(`[${w}] ${slug} 橫向溢出：${over.bad.join(', ')}`);
    if (SHOTS && (w === 390 || w === 1440) && !slug.endsWith('404')) {
      await page.evaluate(() => document.querySelectorAll('.reveal').forEach((e) => e.classList.add('is-in')));
      await page.waitForTimeout(400);
      await mkdir(join(root, 'docs/screenshots'), { recursive: true });
      const bare = slug.replace(/^en\//, '');
      const n = String(ZH_PAGES.indexOf(bare) + 1).padStart(2, '0');
      await page.screenshot({ path: join(root, `docs/screenshots/${slug.startsWith('en/') ? 'en-' : ''}${n}-${bare}-${w === 390 ? 'mobile' : 'desktop'}.jpg`), fullPage: true, type: 'jpeg', quality: 82 });
    }
  }
  await ctx.close();
}

// 功能檢查
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`JS 錯誤：${e.message}`));

  // 站內連結全部存在
  const seen = new Set();
  for (const slug of PAGES) {
    await page.goto(url(slug));
    const links = await page.$$eval('a[href]', (as) => as.map((a) => a.href));
    for (const l of links) if (l.startsWith(origin)) seen.add(l.split('#')[0]);
  }
  for (const l of seen) {
    const r = await page.request.get(l);
    if (r.status() !== 200) problems.push(`壞連結：${l}`);
  }

  // 手機選單
  await page.goto(url('story'));
  await page.click('.nav-toggle');
  if (!(await page.isVisible('.site-nav .nav-cta'))) problems.push('手機選單無法展開');
  await page.keyboard.press('Escape');
  if (await page.isVisible('.site-nav .nav-cta')) problems.push('Esc 無法關閉手機選單');

  // 手機選單內的子選單
  await page.goto(url('guide'));
  await page.click('.nav-toggle');
  if (!(await page.isVisible('#nav-sub-files a[href="./archive.html"]'))) problems.push('手機選單未展開目前所在分組');
  await page.click('[aria-controls="nav-sub-story"]');
  if (!(await page.isVisible('#nav-sub-story a[href="./preview.html"]'))) problems.push('手機子選單無法展開');
  await page.keyboard.press('Escape');

  // 指令複製
  await page.goto(url('guide'));
  const cmds = await page.$$('[data-copy]');
  if (cmds.length !== 6) problems.push(`指令複製按鈕數量為 ${cmds.length}（應為 6）`);
  for (const b of cmds) {
    await b.click();
    const want = await b.getAttribute('data-copy');
    const got = await page.evaluate(() => navigator.clipboard.readText());
    if (got !== want) problems.push(`複製結果不符：${want} → ${got}`);
  }
  if (!(await page.textContent('.toast')).includes('已複製指令')) problems.push('缺少「已複製指令」提示');

  // 英文版：指令照樣複製中文、提示改英文
  await page.goto(url('en/guide'));
  const enCmds = await page.$$('[data-copy]');
  if (enCmds.length !== 6) problems.push(`英文版指令複製按鈕數量為 ${enCmds.length}（應為 6）`);
  await enCmds[0].click();
  if ((await page.evaluate(() => navigator.clipboard.readText())) !== '/婚姻檔案') problems.push('英文版複製結果不符');
  if (!(await page.textContent('.toast')).includes('Command copied')) problems.push('英文版缺少「Command copied」提示');

  // 語言切換：停在同一頁，並記住選擇
  await page.goto(url('archive'));
  await page.click('.nav-toggle');
  await page.click('.lang-toggle');
  await page.waitForURL(/\/en\/archive\.html$/);
  if ((await page.evaluate(() => localStorage.getItem('mp-lang'))) !== 'en') problems.push('切到英文後沒有記住選擇');
  await page.click('.nav-toggle');
  await page.click('.lang-toggle');
  await page.waitForURL(/\/the-unfinished-love\/archive\.html$/);
  if ((await page.evaluate(() => localStorage.getItem('mp-lang'))) !== 'zh') problems.push('切回中文後沒有記住選擇');

  // 分頁鍵盤操作
  await page.goto(url('archive'));
  await page.focus('#tab-people');
  await page.keyboard.press('ArrowRight');
  if (!(await page.isVisible('#file-life'))) problems.push('分頁方向鍵無效');

  await ctx.close();
}

// 桌面子選單：點擊、鍵盤、Esc
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(url('index'));
  await page.click('[aria-controls="nav-sub-story"]');
  if (!(await page.isVisible('#nav-sub-story a[href="./possibilities.html"]'))) problems.push('桌面子選單無法展開');
  await page.click('[aria-controls="nav-sub-files"]');
  await page.mouse.move(10, 600); // 移開滑鼠，排除 hover 展開
  if (await page.isVisible('#nav-sub-story a[href="./possibilities.html"]')) problems.push('打開另一個子選單時，前一個沒有收起');
  await page.keyboard.press('Escape');
  if (await page.isVisible('#nav-sub-files a[href="./guide.html"]')) problems.push('Esc 無法關閉子選單');
  await page.mouse.move(10, 600);
  await page.goto(url('archive'));
  if (!(await page.$('.nav-group.is-active [aria-controls="nav-sub-files"]'))) problems.push('目前所在分組沒有標示');
  await ctx.close();
}

// reduced motion：內容一開始就可見
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(url('begin'));
  const op = await page.$eval('.traits .trait', (e) => getComputedStyle(e).opacity);
  if (op !== '1') problems.push('reduced motion 下內容未立即顯示');
  await ctx.close();
}

await browser.close();
server.close();
if (problems.length) { console.log('✗ 發現問題：\n' + [...new Set(problems)].map((p) => ' - ' + p).join('\n')); process.exit(1); }
console.log(`✓ 全部通過（${PAGES.length} 頁 × ${WIDTHS.length} 種寬度＋功能檢查）${SHOTS ? '，截圖已輸出到 docs/screenshots/' : ''}`);
