import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { usePostHtml, usePosts } from '../content/PostsContext';
import { useLocale } from '../i18n/LocaleContext';
import { NotFoundPage } from './NotFoundPage';
import { categoryLabel } from '../content/categoryMeta';
import { extractToc } from '../content/toc';
import { DocumentTitle } from '../components/DocumentTitle';

/** 目录条目少于这个数就不显示 */
const MIN_TOC = 4;

function decode(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function normalizePostSlug(splat: string | undefined): string {
  if (!splat) {
    return '';
  }
  return splat.replace(/^\/+|\/+$/g, '');
}

export function PostPage() {
  const params = useParams();
  const { hash } = useLocation();
  const [searchParams] = useSearchParams();
  const slug = normalizePostSlug(params['*']);
  const posts = usePosts();
  const { t, locale } = useLocale();
  const post = posts.find((p) => p.slug === slug);
  const fromInterview = searchParams.get('from') === 'interview';
  const html = usePostHtml(post);
  const toc = useMemo(() => (html ? extractToc(html) : []), [html]);
  const h2Count = toc.filter((x) => x.level === 2).length;
  /** 二级标题为一组，组内三级标题折叠；没有二级标题的文章就是平铺列表 */
  const tocTree = useMemo(() => {
    type Node = { id: string; text: string; level: number; children: { id: string; text: string }[] };
    const out: Node[] = [];
    for (const item of toc) {
      const last = out[out.length - 1];
      if (item.level === 3 && last && last.level === 2) last.children.push(item);
      else out.push({ ...item, children: [] });
    }
    return out;
  }, [toc]);
  const tocRef = useRef<HTMLDetailsElement>(null);
  const showFloat = useScrolledPast(toc.length >= MIN_TOC);

  /** 回到目录：展开并滚到目录位置；没有目录时回到页首 */
  const goToc = () => {
    const el = tocRef.current;
    if (el) {
      el.open = true;
      el.scrollIntoView({ block: 'start' });
    } else {
      window.scrollTo(0, 0);
    }
  };

  useEffect(() => {
    if (!post || !hash || html === undefined) {
      return;
    }
    const id = decodeURIComponent(hash.replace(/^#/, ''));
    if (!id) {
      return;
    }
    // Wait a tick so innerHTML is in the DOM before scrolling to the answer.
    const timer = window.setTimeout(() => {
      const el = document.getElementById(id);
      if (!el) return;
      const header = document.querySelector<HTMLElement>('.site-header');
      const sticky = header && ['sticky', 'fixed'].includes(getComputedStyle(header).position);
      const top = el.getBoundingClientRect().top + window.pageYOffset - (sticky ? header.offsetHeight : 0) - 8;
      window.scrollTo(0, Math.max(0, top));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [post, hash, slug, html]);

  if (!post) {
    return <NotFoundPage />;
  }

  return (
    <article className={post.category === 'interview-lab' || post.category === 'interview-prep' ? 'post post--handbook' : 'post'}>
      <p className="post-back">
        {fromInterview ? (
          <Link to={`/interview${typeof window !== 'undefined' ? sessionStorage.getItem('interviewQuery') ?? '' : ''}`}>{t('post.backInterview')}</Link>
        ) : (
          <Link to="/">{t('post.back')}</Link>
        )}
      </p>
      {post.category ? (
        <p>
          <Link to={`/topics/${post.category}`} className="post-category">
            {categoryLabel(post.category, locale)}
          </Link>
        </p>
      ) : null}
      <DocumentTitle title={post.title} />
      <h1>{post.title}</h1>
      <time dateTime={post.date}>{post.date}</time>
      {toc.length >= MIN_TOC ? (
        <details className="post-toc" id="post-toc" ref={tocRef}>
          <summary className="post-toc-head">
            {t('post.toc')}
            <span className="post-toc-count">{h2Count > 0 ? h2Count : toc.length}</span>
          </summary>
          <ol className="post-toc-list">
            {tocTree.map((sec) =>
              sec.children.length > 0 ? (
                <li key={sec.id} className="post-toc-item has-children">
                  <details className="post-toc-sub">
                    <summary>
                      <a href={`#${sec.id}`}>{decode(sec.text)}</a>
                      <span className="post-toc-sub-count">{sec.children.length}</span>
                    </summary>
                    <ol>
                      {sec.children.map((c) => (
                        <li key={c.id} className="post-toc-item is-h3">
                          <a href={`#${c.id}`}>{decode(c.text)}</a>
                        </li>
                      ))}
                    </ol>
                  </details>
                </li>
              ) : (
                <li key={sec.id} className={sec.level === 3 ? 'post-toc-item is-h3' : 'post-toc-item'}>
                  <a href={`#${sec.id}`}>{decode(sec.text)}</a>
                </li>
              ),
            )}
          </ol>
        </details>
      ) : null}
      {html === undefined ? (
        <p className="post-loading">{t('post.loading')}</p>
      ) : (
        <div
          className="post-body"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
      {showFloat ? (
        <div className="post-float">
          <button type="button" className="post-float-btn" onClick={goToc} aria-label={t('post.toToc')}>
            {t('post.toToc')}
          </button>
          <button type="button" className="post-float-btn" onClick={() => window.scrollTo(0, 0)} aria-label={t('post.toTop')}>
            ↑
          </button>
        </div>
      ) : null}
    </article>
  );
}

/** 滚过一屏后返回 true；只在越过阈值时更新状态，避免滚动时频繁重渲染（Kindle 友好） */
function useScrolledPast(enabled: boolean): boolean {
  const [past, setPast] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setPast(false);
      return;
    }
    let ticking = false;
    const check = () => {
      ticking = false;
      const next = window.scrollY > window.innerHeight;
      setPast((prev) => (prev === next ? prev : next));
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(check);
      }
    };
    check();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [enabled]);
  return past;
}
