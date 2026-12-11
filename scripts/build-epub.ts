/**
 * 生成离线电子书：npm run offline
 *
 * 读取 content/posts 下全部文章（和网站同一套 Markdown 渲染），按栏目拆成四本 EPUB：
 *   offline/cywbruce-prep.epub   实战题库
 *   offline/cywbruce-lab.epub    面试定级体系
 *   offline/cywbruce-algo.epub   算法笔试
 *   offline/cywbruce-notes.epub  技术笔记（其余所有栏目）
 * 如果本机装了 Calibre，会顺带转出同名 .azw3（USB 拷进 Kindle 的 documents 文件夹即可）。
 *
 * 处理要点：
 * - 按栏目（categoryMeta 的顺序）排章节，全书目录 + 每篇「本文目录」
 * - 标题锚点统一改成 h0、h1…（避开中文锚点在 Kindle 上跳转不可靠的问题）
 * - 站内链接 /posts/xxx/#yyy：同一本书内改成书内跳转；指向另一本书或其他页面的链接改到线上网站
 * - 正文里被误当成标签的 Map<K,V> 等还原成文字，保证 XHTML 合法
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateRawSync } from 'node:zlib';
// @ts-ignore jsdom 已作为测试环境安装，但没有类型声明
import jsdom from 'jsdom';
import { categoryLabel, sortGroups } from '../src/content/categoryMeta';
import { groupPostsByCategory } from '../src/content/groupPosts';
import { loadPosts } from '../src/content/loadPosts';
import type { Post } from '../src/content/types';

const SITE = 'https://cywbruce.github.io';
const OUT_DIR = resolve('offline');

/** 拆书规则：按栏目分四本。新增栏目会自动归入「技术笔记」 */
type Book = { key: string; title: string; include: (category: string) => boolean };
const BOOKS: Book[] = [
  { key: 'prep', title: 'cywbruce · 实战题库', include: (c) => c === 'interview-prep' },
  { key: 'lab', title: 'cywbruce · 面试定级体系', include: (c) => c === 'interview-lab' },
  { key: 'algo', title: 'cywbruce · 算法笔试', include: (c) => c === 'algorithm-exam' },
  { key: 'notes', title: 'cywbruce · 技术笔记', include: (c) => !['interview-prep', 'interview-lab', 'algorithm-exam'].includes(c) },
];
/** 标题数达到这个值才在文章开头放「本文目录」 */
const MIN_TOC = 4;

type TocItem = { level: 2 | 3; id: string; text: string };
type Chapter = { post: Post; file: string; box: any; idMap: Map<string, string>; toc: TocItem[] };

const CSS = `body{margin:0 4%;font-family:serif;line-height:1.8;text-align:justify}
h1{font-size:1.6em;line-height:1.35;margin:.6em 0 .3em;text-align:left}
h2{font-size:1.3em;line-height:1.4;margin:1.6em 0 .6em;padding-bottom:.2em;border-bottom:2px solid #000;page-break-after:avoid}
h3{font-size:1.12em;line-height:1.45;margin:1.3em 0 .5em;padding-left:.5em;border-left:4px solid #000;page-break-after:avoid}
h4,h5,h6{font-size:1em;margin:1em 0 .4em}
p{margin:0 0 .9em;text-indent:0}
ul,ol{margin:0 0 .9em;padding-left:1.4em}li{margin:0 0 .35em}
blockquote{margin:0 0 .9em;padding:.4em .8em;border-left:4px solid #000;background:#eee}
code{font-family:monospace;font-size:.88em}
pre{font-family:monospace;font-size:.78em;line-height:1.5;white-space:pre-wrap;word-wrap:break-word;border:1px solid #000;padding:.6em;margin:0 0 .9em;background:#f2f2f2}
pre code{font-size:1em}
table{border-collapse:collapse;width:100%;margin:0 0 .9em;font-size:.85em}
th,td{border:1px solid #000;padding:.3em .4em;vertical-align:top;text-align:left}th{background:#ddd}
hr{border:0;border-top:1px solid #000;margin:1.4em 0}
a{color:#000;text-decoration:underline}
.meta{font-size:.85em;margin:0 0 1em}.summary{font-size:.9em;margin:0 0 1.2em;padding:.5em .7em;border:1px solid #000}
.toc li{margin:.3em 0}.toc .h3{margin-left:1.2em;font-size:.92em}
.nav{font-size:.85em;margin:1.5em 0 0;padding-top:.5em;border-top:1px solid #000}
.cover{text-align:center;margin-top:30%}.cover h1{text-align:center;font-size:2em}`;

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

function page(title: string, body: string): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n' +
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN" lang="zh-CN">' +
    `<head><meta charset="utf-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>` +
    `<body>${body}</body></html>`
  );
}

const VALID_TAG = /^[a-z][a-z0-9-]*$/;
const VALID_ATTR = /^[a-zA-Z_][a-zA-Z0-9_.-]*$/;

/** 去掉脚本和行内事件；把非法标签还原成文字；只保留标题的 id */
function sanitize(box: any, document: any): void {
  box.querySelectorAll('script, style, iframe, object, embed').forEach((el: any) => el.remove());
  // 网页专用的展示增强，电子书里去掉：「回到目录」链接指向网页目录；折叠代码在阅读器里展开不可靠，直接展开
  box.querySelectorAll('.back-to-toc').forEach((el: any) => el.remove());
  box.querySelectorAll('details.code-fold').forEach((el: any) => {
    el.querySelector('summary')?.remove();
    el.replaceWith(...Array.from(el.childNodes));
  });
  for (const el of Array.from(box.querySelectorAll('*')) as any[]) {
    if (!VALID_TAG.test(el.localName)) {
      el.replaceWith(document.createTextNode(`<${el.localName}>`), ...Array.from(el.childNodes));
      continue;
    }
    for (const attr of Array.from(el.attributes) as any[]) {
      const name: string = attr.name;
      if (!VALID_ATTR.test(name) || name.startsWith('on') || name === 'style') el.removeAttribute(name);
    }
    if (el.localName !== 'h2' && el.localName !== 'h3') el.removeAttribute('id');
  }
}

function serialize(box: any, serializer: any): string {
  if (box.childNodes.length === 0) return '';
  return serializer
    .serializeToString(box)
    .replace(/^<div[^>]*>/, '')
    .replace(/<\/div>$/, '');
}

function rewriteLinks(c: Chapter, fileOf: Map<string, string>, idMapOf: Map<string, Map<string, string>>): void {
  for (const a of Array.from(c.box.querySelectorAll('a[href]')) as any[]) {
    const href: string = a.getAttribute('href') ?? '';
    if (href.startsWith('#')) {
      const id = c.idMap.get(decode(href.slice(1)));
      if (id) a.setAttribute('href', `#${id}`);
      else a.removeAttribute('href');
    } else if (href.startsWith('/posts/')) {
      const m = href.match(/^\/posts\/([^?#]+?)\/?(?:\?[^#]*)?(?:#(.*))?$/);
      const slug = m ? m[1] : '';
      const file = fileOf.get(slug);
      if (!file) {
        a.setAttribute('href', SITE + href);
        continue;
      }
      const anchor = m?.[2] ? idMapOf.get(slug)?.get(decode(m[2])) : undefined;
      a.setAttribute('href', anchor ? `${file}#${anchor}` : file);
    } else if (href.startsWith('/')) {
      a.setAttribute('href', SITE + href);
    }
  }
}

// ---------- 最小 ZIP 写入（EPUB 本质是 zip，首个条目 mimetype 必须不压缩） ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

type ZipEntry = { name: string; data: string; store?: boolean };

function zip(entries: ZipEntry[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const raw = Buffer.from(e.data, 'utf8');
    const body = e.store ? raw : deflateRawSync(raw, { level: 9 });
    const method = e.store ? 0 : 8;
    const flags = e.store ? 0 : 0x0800;
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, body);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(time, 12);
    cd.writeUInt16LE(date, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(body.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);

    offset += local.length + name.length + body.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cdBuf, end]);
}

// ---------- 主流程 ----------
type Groups = ReturnType<typeof sortGroups>;

function buildBook(book: Book, groups: Groups, document: any, serializer: any): { path: string; count: number; broken: number } {
  const ordered = groups.flatMap((g) => g.posts);
  const fileOf = new Map(ordered.map((p, i) => [p.slug, `c${String(i).padStart(3, '0')}.xhtml`] as const));

  // 第 1 遍：解析正文，重编号标题，记下旧 id → 新 id
  const chapters: Chapter[] = ordered.map((post) => {
    const box = document.createElement('div');
    box.innerHTML = post.html ?? '';
    sanitize(box, document);
    const idMap = new Map<string, string>();
    const toc: TocItem[] = [];
    let n = 0;
    for (const h of Array.from(box.querySelectorAll('h2, h3')) as any[]) {
      const id = `h${n++}`;
      const old = h.getAttribute('id');
      if (old) idMap.set(old, id);
      h.setAttribute('id', id);
      toc.push({ level: h.localName === 'h2' ? 2 : 3, id, text: (h.textContent ?? '').trim() });
    }
    return { post, file: fileOf.get(post.slug)!, box, idMap, toc };
  });

  // 第 2 遍：改写链接。只认本书内的文章，其他文章（在另一本书里）会指向线上网站
  const idMapOf = new Map(chapters.map((c) => [c.post.slug, c.idMap] as const));
  for (const c of chapters) rewriteLinks(c, fileOf, idMapOf);

  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
  const files = new Map<string, string>();
  const multi = groups.length > 1;

  files.set(
    'cover.xhtml',
    page(book.title, `<div class="cover"><h1>${esc(book.title)}</h1><p>离线版 · ${chapters.length} 篇 · ${today}</p></div>`),
  );

  let catalog = '<h1>目录</h1>';
  for (const g of groups) {
    catalog += `<h2>${esc(categoryLabel(g.id, 'zh'))}（${g.posts.length}）</h2><ol class="toc">`;
    for (const p of g.posts) catalog += `<li><a href="${fileOf.get(p.slug)}">${esc(p.title)}</a></li>`;
    catalog += '</ol>';
  }
  files.set('catalog.xhtml', page('目录', catalog));

  chapters.forEach((c, i) => {
    const p = c.post;
    const prev = chapters[i - 1];
    const next = chapters[i + 1];
    let body = `<h1>${esc(p.title)}</h1><p class="meta">${esc(categoryLabel(p.category ?? 'notes', 'zh'))} · ${esc(p.date)}</p>`;
    if (p.summary) body += `<p class="summary">${esc(p.summary)}</p>`;
    if (c.toc.length >= MIN_TOC) {
      body += '<h2>本文目录</h2><ol class="toc">';
      for (const t of c.toc) body += `<li class="h${t.level}"><a href="#${t.id}">${esc(t.text)}</a></li>`;
      body += '</ol><hr/>';
    }
    body += serialize(c.box, serializer);
    body += '<p class="nav"><a href="catalog.xhtml">目录</a>';
    if (prev) body += ` · 上一篇：<a href="${prev.file}">${esc(prev.post.title)}</a>`;
    if (next) body += ` · 下一篇：<a href="${next.file}">${esc(next.post.title)}</a>`;
    body += '</p>';
    files.set(c.file, page(p.title, body));
  });

  // 导航：EPUB3 nav.xhtml + Kindle / Calibre 用的 toc.ncx
  // 多个栏目时两级（栏目 → 文章），只有一个栏目时直接列文章
  let navList = '<li><a href="catalog.xhtml">总目录</a></li>';
  let ncx = '';
  let play = 1;
  const point = (label: string, src: string, inner = '') =>
    `<navPoint id="n${play}" playOrder="${play++}"><navLabel><text>${esc(label)}</text></navLabel><content src="${src}"/>${inner}</navPoint>`;
  ncx += point('总目录', 'catalog.xhtml');
  for (const g of groups) {
    const items = g.posts.map((p) => ({ title: p.title, file: fileOf.get(p.slug)! }));
    if (!multi) {
      for (const it of items) {
        navList += `<li><a href="${it.file}">${esc(it.title)}</a></li>`;
        ncx += point(it.title, it.file);
      }
      continue;
    }
    navList += `<li><a href="${items[0].file}">${esc(categoryLabel(g.id, 'zh'))}</a><ol>`;
    const head = `<navPoint id="n${play}" playOrder="${play++}"><navLabel><text>${esc(categoryLabel(g.id, 'zh'))}</text></navLabel><content src="${items[0].file}"/>`;
    let inner = '';
    for (const it of items) {
      navList += `<li><a href="${it.file}">${esc(it.title)}</a></li>`;
      inner += point(it.title, it.file);
    }
    navList += '</ol></li>';
    ncx += `${head}${inner}</navPoint>`;
  }
  files.set('nav.xhtml', page('目录', `<nav epub:type="toc" id="toc"><h1>目录</h1><ol>${navList}</ol></nav>`));

  // 每本书固定 id：重新生成后用 Send to Kindle 发送会覆盖同一本，而不是新增一本
  const hex = createHash('md5').update(`cywbruce.github.io/offline/${book.key}`).digest('hex');
  const uid = `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  files.set(
    'toc.ncx',
    `<?xml version="1.0" encoding="utf-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${uid}"/><meta name="dtb:depth" content="${multi ? 2 : 1}"/></head><docTitle><text>${esc(book.title)}</text></docTitle><navMap>${ncx}</navMap></ncx>`,
  );

  const spine = ['cover.xhtml', 'catalog.xhtml', ...chapters.map((c) => c.file)];
  const manifest = spine.map((f, i) => `<item id="i${i}" href="${f}" media-type="application/xhtml+xml"/>`).join('');
  const opf =
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh-CN">' +
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    `<dc:identifier id="bookid">${uid}</dc:identifier><dc:title>${esc(book.title)}</dc:title><dc:creator>cywbruce</dc:creator>` +
    `<dc:language>zh-CN</dc:language><dc:date>${today}</dc:date><meta property="dcterms:modified">${today}T00:00:00Z</meta>` +
    '</metadata><manifest>' +
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' +
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' +
    '<item id="css" href="style.css" media-type="text/css"/>' +
    `${manifest}</manifest><spine toc="ncx">${spine.map((_, i) => `<itemref idref="i${i}"/>`).join('')}</spine>` +
    '<guide><reference type="toc" title="目录" href="catalog.xhtml"/><reference type="text" title="开始" href="catalog.xhtml"/></guide></package>';

  // 自检：书内链接都能找到目标
  const idsOf = new Map([...files].map(([f, s]) => [f, new Set([...s.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))] as const));
  let broken = 0;
  for (const [f, s] of files) {
    for (const [, href] of s.matchAll(/href="([^"]+)"/g)) {
      if (/^(https?:|mailto:|style\.css)/.test(href)) continue;
      const [target = '', anchor] = href.split('#');
      const file = target || f;
      if (!files.has(file) || (anchor && !idsOf.get(file)?.has(anchor))) broken++;
    }
  }

  const entries: ZipEntry[] = [
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    {
      name: 'META-INF/container.xml',
      data: '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    },
    { name: 'OEBPS/content.opf', data: opf },
    { name: 'OEBPS/style.css', data: CSS },
    ...[...files].map(([name, data]) => ({ name: `OEBPS/${name}`, data })),
  ];

  const path = resolve(OUT_DIR, `cywbruce-${book.key}.epub`);
  writeFileSync(path, zip(entries));
  return { path, count: chapters.length, broken };
}

/** 找本机的 Calibre 转换命令；没装返回 undefined */
function findCalibre(): string | undefined {
  const candidates = ['/Applications/calibre.app/Contents/MacOS/ebook-convert', 'ebook-convert'];
  return candidates.find((b) => (b.startsWith('/') ? existsSync(b) : spawnSync(b, ['--version']).status === 0));
}

function main(): void {
  const posts = loadPosts('content/posts');
  const allGroups = sortGroups(groupPostsByCategory(posts));
  const { window } = new jsdom.JSDOM('<!DOCTYPE html><html><body></body></html>');
  const document = window.document;
  const serializer = new window.XMLSerializer();
  const calibre = findCalibre();
  mkdirSync(OUT_DIR, { recursive: true });

  for (const book of BOOKS) {
    const groups = allGroups.filter((g) => book.include(g.id));
    if (groups.length === 0) continue;
    const { path, count, broken } = buildBook(book, groups, document, serializer);
    console.log(`${book.title}：${path}（${count} 篇，${Math.round(statSync(path).size / 1024)} KB）`);
    if (broken > 0) console.warn(`  ⚠️  有 ${broken} 个书内链接找不到目标`);
    if (calibre) {
      const azw3 = path.replace(/\.epub$/, '.azw3');
      const r = spawnSync(calibre, [path, azw3], { stdio: 'ignore' });
      console.log(r.status === 0 ? `  AZW3：${azw3}` : '  ⚠️  AZW3 转换失败，EPUB 仍可用 Send to Kindle 发送');
    }
  }

  if (!calibre) {
    console.log('未找到 Calibre，跳过 AZW3。安装 https://calibre-ebook.com 后重新运行即可；或者把 EPUB 用 Send to Kindle 发送。');
  }
  for (const legacy of ['cywbruce-offline.epub', 'cywbruce-offline.azw3']) {
    if (existsSync(resolve(OUT_DIR, legacy))) {
      console.log(`提示：offline/${legacy} 是拆分前的旧合集，已不再生成，可以删除。`);
    }
  }
}

main();
