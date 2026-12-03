/// <reference types="vite/client" />

declare module 'virtual:posts' {
  import type { Post } from './content/types';
  import type { InterviewQuestion } from './content/extractQuestions';
  /** 文章目录，不含正文（html 为空，正文通过 bodies 懒加载） */
  export const posts: Post[];
  /** 构建期提取好的题目列表 */
  export const questions: InterviewQuestion[];
  export const bodies: Record<string, () => Promise<{ default: string }>>;
}
