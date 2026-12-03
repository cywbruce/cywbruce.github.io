import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import App from '../src/App';
import { groupPostsByCategory } from '../src/content/groupPosts';
import { loadPosts } from '../src/content/loadPosts';
import { PostsProvider } from '../src/content/PostsContext';
import { collectPrerenderPaths } from '../src/content/prerenderPaths';
import type { Post } from '../src/content/types';
import { extractInterviewQuestions, type InterviewQuestion } from '../src/content/extractQuestions';
import { LocaleProvider } from '../src/i18n/LocaleContext';
import { categoryLabel } from '../src/content/categoryMeta';
import { site } from '../src/config/site';
import { t } from '../src/i18n';

let questionsCache: { posts: Post[]; questions: InterviewQuestion[] } | null = null;

function questionsOf(posts: Post[]): InterviewQuestion[] {
  if (questionsCache?.posts !== posts) {
    questionsCache = { posts, questions: extractInterviewQuestions(posts) };
  }
  return questionsCache.questions;
}

function renderRoute(url: string, posts: Post[]): string {
  const appTree = createElement(
    PostsProvider,
    { posts, questions: questionsOf(posts), children: createElement(App) },
  );
  const withLocale = createElement(LocaleProvider, { children: appTree });
  return renderToString(
    createElement(StaticRouter, { location: url }, withLocale),
  );
}

type PageMeta = { title?: string; description?: string };

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function injectAppHtml(template: string, appHtml: string, meta: PageMeta = {}): string {
  if (!template.includes('<div id="root"></div>')) {
    throw new Error('Vite template missing empty #root container');
  }
  const title = meta.title ? `${meta.title} · ${site.title}` : site.title;
  const desc = meta.description ?? t('home.lead', 'zh');
  return template
    .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>\n    <meta name="description" content="${escapeHtml(desc)}" />`)
    .replace('<div id="root"></div>', `<div id="root">${appHtml}</div>`);
}

function writePage(outFile: string, html: string): void {
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, html, 'utf8');
}

export function prerender(options?: {
  outDir?: string;
  postsDir?: string;
}): string[] {
  const outDir = resolve(options?.outDir ?? 'dist');
  const posts = loadPosts(options?.postsDir ?? 'content/posts');
  const templatePath = join(outDir, 'index.html');
  const template = readFileSync(templatePath, 'utf8');

  const outputs = collectPrerenderPaths(posts);

  const homeHtml = injectAppHtml(template, renderRoute('/', posts));
  writePage(join(outDir, 'index.html'), homeHtml);

  // 题库页：之前漏了，直接访问时会先返回 404.html 再由脚本重绘
  writePage(
    join(outDir, 'interview', 'index.html'),
    injectAppHtml(template, renderRoute('/interview', posts), {
      title: t('interview.title', 'zh'),
      description: t('interview.lead', 'zh'),
    }),
  );

  for (const group of groupPostsByCategory(posts)) {
    const url = `/topics/${group.id}`;
    const html = injectAppHtml(template, renderRoute(url, posts), {
      title: categoryLabel(group.id, 'zh'),
    });
    writePage(join(outDir, 'topics', group.id, 'index.html'), html);
  }

  for (const post of posts) {
    const url = `/posts/${post.slug}/`;
    const html = injectAppHtml(template, renderRoute(url, posts), {
      title: post.title,
      description: post.summary,
    });
    writePage(join(outDir, 'posts', post.slug, 'index.html'), html);
  }

  const notFoundHtml = injectAppHtml(
    template,
    renderRoute('/not-found-prerender', posts),
    { title: t('notFound.title', 'zh') },
  );
  writePage(join(outDir, '404.html'), notFoundHtml);

  return outputs;
}

const isMain =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  try {
    const written = prerender();
    console.log(`Prerendered ${written.length} path(s):`);
    for (const p of written) {
      console.log(`  - ${p}`);
    }
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
