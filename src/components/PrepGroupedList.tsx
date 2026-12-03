import { Link } from 'react-router-dom';
import type { Post } from '../content/types';
import { useLocale } from '../i18n/LocaleContext';
import type { MessageKey } from '../i18n/zh';

const GROUPS = [1, 2, 3, 4, 5] as const;

/** 实战题库：按 order 百位分组（100 存储 / 200 中间件 / 300 Java / 400 基础 / 500 综合）。 */
export function PrepGroupedList({ posts }: { posts: Post[] }) {
  const { t } = useLocale();
  const sections = GROUPS.map((g) => ({
    id: g,
    label: t(`prep.group.${g}` as MessageKey),
    note: t(`prep.group.${g}.note` as MessageKey),
    posts: posts
      .filter((p) => Math.floor((p.order ?? 0) / 100) === g)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  })).filter((s) => s.posts.length > 0);

  if (sections.length === 0) {
    return <p className="empty">{t('list.empty')}</p>;
  }

  return (
    <div className="grouped-list">
      <nav className="group-jump" aria-label={t('prep.jump.label')}>
        {sections.map((s) => (
          <a key={s.id} className="group-jump-chip" href={`#prep-group-${s.id}`}>
            {s.label}
          </a>
        ))}
      </nav>
      {sections.map((s) => (
        <section key={s.id} id={`prep-group-${s.id}`} className="post-group">
          <header className="post-group-head">
            <div className="post-group-heading">
              <span className="post-group-id">{s.id}</span>
              <h2 className="post-group-title">{s.label}</h2>
              <span className="post-group-count">{s.posts.length}</span>
            </div>
            <p className="post-group-note">{s.note}</p>
          </header>
          <ul className="post-list group-post-list">
            {s.posts.map((post) => (
              <li key={post.slug}>
                <Link to={`/posts/${post.slug}/`} className="post-list-card group-post-card">
                  <span className="group-post-order">{String(post.order ?? '').padStart(3, '0')}</span>
                  <span className="group-post-main">
                    <span className="post-list-title">{post.title}</span>
                    {post.summary && <span className="summary">{post.summary}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
