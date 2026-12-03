import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { loadPosts } from './src/content/loadPosts';
import { extractInterviewQuestions } from './src/content/extractQuestions';
import type { Post } from './src/content/types';

const VIRTUAL_ID = 'virtual:posts';
const RESOLVED_VIRTUAL_ID = '\0' + VIRTUAL_ID;
const BODY_PREFIX = 'virtual:post-body/';
const RESOLVED_BODY_PREFIX = '\0' + BODY_PREFIX;

/**
 * virtual:posts 只导出文章目录（不含正文）、构建期算好的题目列表，以及每篇正文的懒加载函数。
 * 正文各自是一个独立 chunk：首屏不再下载全站内容（Kindle 等低性能设备的主要卡顿来源）。
 */
export function postsPlugin(postsDir = resolve('content/posts')): Plugin {
  let cache: Post[] | null = null;
  const all = () => (cache ??= loadPosts(postsDir));

  return {
    name: 'virtual-posts',
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_VIRTUAL_ID;
      if (id.startsWith(BODY_PREFIX)) return '\0' + id;
      return undefined;
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL_ID) {
        const posts = all();
        const meta = posts.map((p) => ({ ...p, html: undefined }));
        const questions = extractInterviewQuestions(posts);
        const loaders = posts
          .map((p) => `  ${JSON.stringify(p.slug)}: () => import(${JSON.stringify(BODY_PREFIX + p.slug)})`)
          .join(',\n');
        return (
          `export const posts = ${JSON.stringify(meta)};\n` +
          `export const questions = ${JSON.stringify(questions)};\n` +
          `export const bodies = {\n${loaders}\n};\n`
        );
      }
      if (id.startsWith(RESOLVED_BODY_PREFIX)) {
        const slug = id.slice(RESOLVED_BODY_PREFIX.length);
        const post = all().find((p) => p.slug === slug);
        return `export default ${JSON.stringify(post?.html ?? '')};\n`;
      }
      return undefined;
    },
    configureServer(server) {
      server.watcher.add(postsDir);
      server.watcher.on('all', (_event, file) => {
        if (!file.startsWith(postsDir)) return;
        cache = null;
        for (const mod of server.moduleGraph.idToModuleMap.values()) {
          if (mod.id === RESOLVED_VIRTUAL_ID || mod.id?.startsWith(RESOLVED_BODY_PREFIX)) {
            server.moduleGraph.invalidateModule(mod);
          }
        }
        server.ws.send({ type: 'full-reload' });
      });
    },
  };
}
