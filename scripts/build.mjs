// 《愛的未完成式》官網建置腳本
// 零依賴：只需要 Node 18+。執行 `node scripts/build.mjs`，輸出到 dist/。
//
// 頁面內容放在 src/pages/*.html，開頭用 front matter 標記頁面資訊；
// 共用版型在 src/layout.html，共用片段在 src/partials/。
// 所有站內連結都使用相對路徑，因此部署到 GitHub Pages 的子路徑
// （/the-unfinished-love/）或任何資料夾都能正常運作。

import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, cpSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const out = join(root, 'dist');
const config = JSON.parse(readFileSync(join(root, 'site.config.json'), 'utf8'));

// 語言：中文在根目錄，英文在 en/ 底下（src/pages/en/*.html → dist/en/*.html）
export const LANGS = ['zh', 'en'];

// 頁面順序就是「翻頁」順序
export const PAGES = [
  { slug: 'index', label: '首頁', en: 'Home' },
  { slug: 'story', label: '故事起點', en: 'Before the Signature' },
  { slug: 'archive', label: '婚姻檔案', en: 'Marriage Archive' },
  { slug: 'possibilities', label: '關係的可能', en: 'Possible Futures' },
  { slug: 'guide', label: '使用指南', en: 'User Manual' },
  { slug: 'preview', label: '試閱檔案', en: 'Selected Pages' },
  { slug: 'begin', label: '開始故事', en: 'Begin the Story' },
];

// 主導覽：「故事」「檔案」各自展開成子選單
const NAV = [
  { slug: 'index', label: '首頁', en: 'Home' },
  { id: 'story', label: '故事', en: 'Story', children: [
    { slug: 'story', label: '故事起點', en: 'Before the signature' },
    { slug: 'possibilities', label: '關係的可能', en: 'Possible futures' },
    { slug: 'preview', label: '試閱檔案', en: 'Selected pages' },
  ] },
  { id: 'files', label: '檔案', en: 'Files', children: [
    { slug: 'archive', label: '婚姻檔案', en: 'Marriage archive' },
    { slug: 'guide', label: '使用指南', en: 'User manual' },
  ] },
  { slug: 'begin', label: '開始故事', en: 'Begin', cta: true },
];

// 版型與片段裡的固定文字（{{t.xxx}}）。英文撇號請用直引號 '。
const T = {
  zh: {
    htmlLang: 'zh-Hant-TW', ogLocale: 'zh_TW', root: '', sep: '｜', brandSuffix: '<span>｜</span>頁邊協定',
    newWindow: '（另開新視窗）', pending: '連結待設定',
    prev: '上一頁', next: '下一頁', turnerLabel: '翻頁',
    skip: '跳到主要內容', homeLabel: '，回到首頁', menu: '目錄', mainNav: '主要導覽',
    langLabel: 'English version', langCurrent: '中', langOther: 'EN', otherHreflang: 'en',
    fileIndexLabel: '檔案索引', fileIndexTitle: 'FILE INDEX／檔案索引', footerLinks: '頁尾連結',
    backHome: '返回首頁', guide: '使用指南', begin: '開始故事', studio: 'MARGIN PROTOCOL 官方網站',
    footerNote: '本網站為虛構互動敘事作品介紹，頁面中的文件、編號與人物皆為展示用途，不具法律效力，也不提供法律、心理或婚姻諮詢。',
    chairsAlt: '兩張款式不同的椅子相隔一段距離，微微朝向彼此；一條細紅線從一張椅子腳邊延伸到另一張，沒有打結。',
  },
  en: {
    htmlLang: 'en', ogLocale: 'en_US', root: '../', sep: ' — ', brandSuffix: '',
    newWindow: ' (opens in a new window)', pending: 'Link coming soon',
    prev: 'Previous', next: 'Next', turnerLabel: 'Page turner',
    skip: 'Skip to main content', homeLabel: ', back to home', menu: 'Menu', mainNav: 'Main navigation',
    langLabel: '中文版（Traditional Chinese）', langCurrent: 'EN', langOther: '中', otherHreflang: 'zh-Hant-TW',
    fileIndexLabel: 'File index', fileIndexTitle: 'FILE INDEX', footerLinks: 'Footer links',
    backHome: 'Back to home', guide: 'User manual', begin: 'Begin the story', studio: 'MARGIN PROTOCOL official site',
    footerNote: 'This website introduces a work of fictional interactive narrative. All documents, reference numbers and characters shown here are for display only, carry no legal effect, and do not constitute legal, psychological or marital advice.',
    chairsAlt: 'Two chairs of different styles stand some distance apart, turned slightly toward each other; a thin red thread runs from the foot of one chair to the other, untied.',
  },
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const href = (slug) => (slug === 'index' ? './' : `./${slug}.html`);
const pagePath = (slug, lang) => `${lang === 'en' ? 'en/' : ''}${slug === 'index' ? '' : `${slug}.html`}`;
const read = (p) => readFileSync(join(src, p), 'utf8');

function parse(file) {
  const raw = read(join('pages', file));
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`${file} 缺少 front matter`);
  const meta = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: m[2] };
}

// 外部連結：網址未設定時輸出「連結待設定」狀態，不偽造網址
function externalLink(key, label, cls = '', t = T.zh) {
  const url = config[key];
  if (url) {
    return `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${label}<span class="visually-hidden">${t.newWindow}</span></a>`;
  }
  return `<span class="${cls} is-pending" aria-disabled="true">${label}<small class="pending-note">${t.pending}</small></span>`;
}

function render(tpl, ctx) {
  return tpl
    .replace(/\{\{>\s*([\w-]+)\s*\}\}/g, (_, name) => render(read(join('partials', `${name}.html`)), ctx))
    .replace(/\{\{ext:(\w+)\|([^|}]+)(?:\|([^}]*))?\}\}/g, (_, key, label, cls) => externalLink(key, label, cls || '', ctx.t))
    .replace(/\{\{href:([\w-]+)\}\}/g, (_, slug) => href(slug))
    .replace(/\{\{([\w.]+)\}\}/g, (all, key) => {
      const v = key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), ctx);
      return v == null ? '' : v;
    });
}

function navHtml(current, lang) {
  const cur = (slug) => (slug === current ? ' aria-current="page"' : '');
  const L = (n) => (lang === 'en' ? n.en : n.label);
  return NAV.map((n) => {
    if (!n.children) {
      return `<li><a class="nav-link${n.cta ? ' nav-cta' : ''}" href="${href(n.slug)}"${cur(n.slug)}>${L(n)}</a></li>`;
    }
    const active = n.children.some((c) => c.slug === current);
    const items = n.children
      .map((c) => lang === 'en'
        ? `<li><a class="nav-sub-link" href="${href(c.slug)}"${cur(c.slug)}><span class="nav-sub-label">${c.en}</span></a></li>`
        : `<li><a class="nav-sub-link" href="${href(c.slug)}"${cur(c.slug)}><span class="nav-sub-label">${c.label}</span><span class="nav-sub-en" lang="en">${c.en}</span></a></li>`)
      .join('');
    return `<li class="nav-group${active ? ' is-active' : ''}">
            <button class="nav-link nav-group-btn" type="button" aria-expanded="false" aria-controls="nav-sub-${n.id}">${L(n)}<span class="nav-caret" aria-hidden="true"></span></button>
            <ul class="nav-sub" id="nav-sub-${n.id}">${items}</ul>
          </li>`;
  }).join('\n          ');
}

function indexHtml(current, lang) {
  return PAGES.map(
    (p, i) =>
      `<li><a href="${href(p.slug)}"${p.slug === current ? ' aria-current="page"' : ''}><span class="idx-no">${String(i + 1).padStart(2, '0')}</span>${lang === 'en' ? p.en : p.label}</a></li>`,
  ).join('\n            ');
}

function turnerHtml(slug, lang) {
  const t = T[lang];
  const i = PAGES.findIndex((p) => p.slug === slug);
  if (i <= 0) return '';
  const prev = PAGES[i - 1];
  const next = PAGES[i + 1];
  const cell = (p, dir) =>
    p
      ? `<a class="turner-link turner-${dir}" href="${href(p.slug)}"><span class="turner-dir">${dir === 'prev' ? t.prev : t.next}</span><span class="turner-title">${lang === 'en' ? p.en : p.label}</span></a>`
      : '<span class="turner-link turner-empty" aria-hidden="true"></span>';
  return `<nav class="turner" aria-label="${t.turnerLabel}">
    ${cell(prev, 'prev')}
    <span class="turner-folio" aria-hidden="true">${String(i + 1).padStart(2, '0')} / ${String(PAGES.length).padStart(2, '0')}</span>
    ${cell(next, 'next')}
  </nav>`;
}

// ---- build ----
if (existsSync(out)) rmSync(out, { recursive: true });
mkdirSync(out, { recursive: true });
cpSync(join(src, 'assets'), join(out, 'assets'), { recursive: true });

const layout = read('layout.html');
const site = config.siteUrl.replace(/\/?$/, '/');
const basePath = config.siteUrl ? new URL(site).pathname : '/';
let built = 0;

// 第一次進站的語言判斷（只放在中文頁，跟工作室官網同一套規則）：
// - 存過選擇：選中文 → 永遠不轉；選英文 → 轉到 en/ 的同一頁
// - 沒存過：瀏覽器語言清單完全沒有 zh 才轉
// - 爬蟲與自動化瀏覽器一律不轉
const redirectScript = (slug) => `<script>(function(){try{var n=navigator,s=null;try{s=localStorage.getItem('mp-lang')}catch(e){}if(s==='zh'||n.webdriver||/bot|crawl|spider|slurp|archiver|facebookexternalhit|embedly|quora link preview|whatsapp|telegram|discord|preview|lighthouse|headless|prerender|phantomjs/i.test(n.userAgent||''))return;var l=n.languages&&n.languages.length?n.languages:[n.language||''];if(s!=='en'&&l.some(function(x){return /^zh\\b/i.test(x||'')}))return;location.replace('${slug === 'index' ? 'en/' : `en/${slug}.html`}'+location.search+location.hash)}catch(e){}})();</script>`;

for (const lang of LANGS) {
  const t = T[lang];
  const C = lang === 'en' ? { ...config, ...config.en } : { ...config };
  // 品牌第二行：中文版顯示英文名，英文版顯示中文名
  C.brandSub = lang === 'en' ? config.workTitle : config.workTitleEn;
  C.siteName = lang === 'en' ? C.workTitle : `${config.workTitle}｜${config.workTitleEn}`;
  const dir = lang === 'en' ? join(src, 'pages', 'en') : join(src, 'pages');
  const outDir = lang === 'en' ? join(out, 'en') : out;
  mkdirSync(outDir, { recursive: true });
  const files = readdirSync(dir).filter((f) => f.endsWith('.html'));
  for (const file of files) {
    const { meta, body } = parse(lang === 'en' ? join('en', file) : file);
    const slug = file.replace(/\.html$/, '');
    const isListed = PAGES.some((p) => p.slug === slug);
    const otherLang = lang === 'en' ? 'zh' : 'en';
    // 另一種語言的同一頁（相對路徑）
    const otherHref = lang === 'en' ? `../${slug === 'index' ? '' : `${slug}.html`}` : `en/${slug === 'index' ? '' : `${slug}.html`}`;
    const alternates = config.siteUrl && isListed
      ? LANGS.map((l) => `<link rel="alternate" hreflang="${T[l].htmlLang}" href="${site}${pagePath(slug, l)}">`).join('\n  ')
        + `\n  <link rel="alternate" hreflang="x-default" href="${site}${pagePath(slug, 'zh')}">`
      : '';
    const ctx = {
      config: C,
      t,
      root: t.root,
      page: {
        ...meta,
        slug,
        fullTitle: slug === 'index' ? `${C.workTitle}${t.sep}${config.workTitleEn}` : `${meta.title}${t.sep}${lang === 'en' ? C.workTitle : `${C.workTitle} ${config.workTitleEn}`}`,
        canonical: config.siteUrl ? `<link rel="canonical" href="${site}${pagePath(slug, lang)}">` : '',
        alternates,
        ogUrl: config.siteUrl ? `<meta property="og:url" content="${site}${pagePath(slug, lang)}">` : '',
        ogImage: config.siteUrl ? `${site}${config.ogImage}` : config.ogImage,
        robots: isListed ? '' : '<meta name="robots" content="noindex">',
        // 404 頁可能出現在任意深度的網址，用 <base> 固定相對路徑的起點
        base: slug === '404' && config.siteUrl ? `<base href="${basePath}${lang === 'en' ? 'en/' : ''}">` : '',
        langRedirect: lang === 'zh' && isListed ? redirectScript(slug) : '',
      },
      lang: {
        href: slug === '404' ? (lang === 'en' ? './' : 'en/') : otherHref,
        code: otherLang,
      },
      nav: navHtml(slug, lang),
      fileIndex: indexHtml(slug, lang),
      turner: isListed ? turnerHtml(slug, lang) : '',
      year: new Date().getFullYear(),
    };
    ctx.content = render(body, ctx);
    writeFileSync(join(outDir, file), render(layout, ctx));
    built++;
  }
}

// sitemap / robots / .nojekyll
if (config.siteUrl) {
  const urls = PAGES.flatMap((p) => LANGS.map((lang) => {
    const links = LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${T[l].htmlLang}" href="${site}${pagePath(p.slug, l)}"/>`).join('\n');
    return `  <url>\n    <loc>${site}${pagePath(p.slug, lang)}</loc>\n${links}\n    <xhtml:link rel="alternate" hreflang="x-default" href="${site}${pagePath(p.slug, 'zh')}"/>\n  </url>`;
  })).join('\n');
  writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`);
}
writeFileSync(join(out, 'robots.txt'), `User-agent: *\nAllow: /\n${config.siteUrl ? `Sitemap: ${site}sitemap.xml\n` : ''}`);
writeFileSync(join(out, '.nojekyll'), '');

console.log(`✓ 已建置 ${built} 個頁面到 dist/（中文＋英文）`);
