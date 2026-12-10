import { describe, expect, it } from 'vitest';
import { addBackToToc, foldLongCode, LONG_CODE_LINES, wrapTables } from './decorateTables';

describe('wrapTables', () => {
  it('wraps narrow tables without card labels', () => {
    const html = wrapTables('<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>');
    expect(html).toContain('<div class="table-wrap">');
    expect(html).not.toContain('data-label');
  });

  it('marks wide tables and labels every cell with its header', () => {
    const th = ['列1', '列2', '列3', '列4', '列5'].map((x) => `<th>${x}</th>`).join('');
    const td = ['a', 'b', 'c', 'd', 'e'].map((x) => `<td>${x}</td>`).join('');
    const html = wrapTables(`<table><thead><tr>${th}</tr></thead><tbody><tr>${td}</tr></tbody></table>`);
    expect(html).toContain('table-wrap is-wide');
    expect(html).toContain('<td data-label="列1">a</td>');
    expect(html).toContain('<td data-label="列5">e</td>');
  });
});

describe('foldLongCode', () => {
  it('leaves short code alone', () => {
    const html = '<pre><code class="language-java">int a = 1;\n</code></pre>';
    expect(foldLongCode(html)).toBe(html);
  });

  it('folds long code into details with line count and language', () => {
    const code = Array.from({ length: LONG_CODE_LINES + 5 }, (_, i) => `line${i}`).join('\n');
    const html = foldLongCode(`<pre><code class="language-java">${code}\n</code></pre>`);
    expect(html).toContain('<details class="code-fold"><summary>');
    expect(html).toContain(`${LONG_CODE_LINES + 5} 行`);
    expect(html).toContain('java');
  });
});

describe('addBackToToc', () => {
  it('adds a link after every h2 section when there are at least two', () => {
    const html = addBackToToc('<p>intro</p><h2 id="a">A</h2><p>x</p><h2 id="b">B</h2><p>y</p>');
    expect(html.match(/back-to-toc/g)?.length).toBe(2);
    expect(html.startsWith('<p>intro</p>')).toBe(true);
  });

  it('skips short posts with one section', () => {
    const html = '<h2 id="a">A</h2><p>x</p>';
    expect(addBackToToc(html)).toBe(html);
  });
});
