/**
 * 构建时对文章 HTML 做展示增强（不改 Markdown 源文件，全站生效）：
 * - wrapTables：表格包一层 `.table-wrap`；列数多的表打上 `is-wide`，每个单元格写入 `data-label`（表头文字），
 *   窄屏时 CSS 把每一行排成一张卡片
 * - foldLongCode：超过 LONG_CODE_LINES 行的代码块包进原生 `<details>`，默认折叠，点开才显示
 * - addBackToToc：每个二级标题小节末尾加「↑ 回到目录」
 * 全部是静态 HTML，不依赖 JavaScript，Kindle 和预渲染页面都能用。
 */

/** 列数 ≥ 这个值的表，窄屏下改成卡片 */
export const WIDE_TABLE_COLS = 5;
/** 代码超过这个行数就默认折叠 */
export const LONG_CODE_LINES = 30;

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function escAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function wrapTables(html: string): string {
  return html.replace(/<table>[\s\S]*?<\/table>/gi, (table) => {
    const head = table.match(/<thead>[\s\S]*?<\/thead>/i)?.[0] ?? '';
    const labels = [...head.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => stripTags(m[1]));
    const wide = labels.length >= WIDE_TABLE_COLS;
    let body = table;
    if (wide) {
      body = table.replace(/<tbody>([\s\S]*?)<\/tbody>/i, (_m, rows: string) => {
        const out = rows.replace(/<tr>([\s\S]*?)<\/tr>/gi, (_r, cells: string) => {
          let i = 0;
          return `<tr>${cells.replace(/<td\b([^>]*)>/gi, (_c, attrs: string) => {
            const label = labels[i++] ?? '';
            return label ? `<td${attrs} data-label="${escAttr(label)}">` : `<td${attrs}>`;
          })}</tr>`;
        });
        return `<tbody>${out}</tbody>`;
      });
    }
    return `<div class="table-wrap${wide ? ' is-wide' : ''}">${body}</div>`;
  });
}

export function foldLongCode(html: string, t: { label: (lines: number) => string } = { label: (n) => `展开代码（${n} 行）` }): string {
  return html.replace(/<pre><code([^>]*)>([\s\S]*?)<\/code><\/pre>/gi, (block, attrs: string, code: string) => {
    const lines = code.replace(/\n$/, '').split('\n').length;
    if (lines <= LONG_CODE_LINES) return block;
    const lang = attrs.match(/language-([\w-]+)/)?.[1];
    const title = lang ? `${t.label(lines)} · ${lang}` : t.label(lines);
    return `<details class="code-fold"><summary>${title}</summary>${block}</details>`;
  });
}

export function addBackToToc(html: string, label = '↑ 回到目录'): string {
  const parts = html.split(/(?=<h2\b)/i);
  if (parts.length < 3) return html;                       // 小节太少的短文不加
  const link = `<p class="back-to-toc"><a href="#post-toc">${label}</a></p>`;
  return parts.map((p, i) => (i > 0 && i < parts.length ? p + link : p)).join('');
}
