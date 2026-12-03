import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { InterviewQuestion } from './extractQuestions';
import type { Post } from './types';

type PostsData = {
  posts: Post[];
  questions: InterviewQuestion[];
  /** 浏览器端按需加载正文；预渲染时文章自带 html，不需要 */
  loadHtml?: (slug: string) => Promise<string>;
};

const PostsContext = createContext<PostsData | null>(null);
const htmlCache = new Map<string, string>();

export function PostsProvider({
  posts,
  questions,
  loadHtml,
  children,
}: PostsData & { children: ReactNode }) {
  return (
    <PostsContext.Provider value={{ posts, questions, loadHtml }}>{children}</PostsContext.Provider>
  );
}

function useData(): PostsData {
  const data = useContext(PostsContext);
  if (!data) {
    throw new Error('usePosts must be used within PostsProvider');
  }
  return data;
}

export function usePosts(): Post[] {
  return useData().posts;
}

export function useQuestions(): InterviewQuestion[] {
  return useData().questions;
}

/** 返回文章正文；没有时触发懒加载，加载完成前返回 undefined。 */
export function usePostHtml(post: Post | undefined): string | undefined {
  const { loadHtml } = useData();
  const slug = post?.slug;
  const initial = post?.html ?? (slug ? htmlCache.get(slug) : undefined);
  const [state, setState] = useState<{ slug?: string; html?: string }>({ slug, html: initial });

  useEffect(() => {
    if (!post) return;
    const known = post.html ?? htmlCache.get(post.slug);
    if (known !== undefined) {
      setState({ slug: post.slug, html: known });
      return;
    }
    setState({ slug: post.slug, html: undefined });
    let alive = true;
    loadHtml?.(post.slug).then((html) => {
      htmlCache.set(post.slug, html);
      if (alive) setState({ slug: post.slug, html });
    });
    return () => {
      alive = false;
    };
  }, [post, loadHtml]);

  return state.slug === slug ? state.html : initial;
}
