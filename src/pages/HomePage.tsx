import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { groupPostsByCategory } from '../content/groupPosts';
import { usePosts, useQuestions } from '../content/PostsContext';
import { categoryLabel, groupByArea } from '../content/categoryMeta';
import { useLocale } from '../i18n/LocaleContext';
import { DocumentTitle } from '../components/DocumentTitle';
import type { MessageKey } from '../i18n/zh';

/**
 * 首页只放 4 个主入口，其他栏目收进「全部栏目」折叠区：
 *   1 刷题（题库）  2 实战题库  3 面试定级体系  4 技术笔记（按方向浏览）
 */
type Entry = { to: string; title: MessageKey; desc: MessageKey; count: number; primary?: boolean };

export function HomePage() {
  const posts = usePosts();
  const questions = useQuestions();
  const { t, locale } = useLocale();
  const groups = useMemo(() => groupPostsByCategory(posts), [posts]);
  const areas = useMemo(() => groupByArea(groups), [groups]);
  const countOf = (id: string) => groups.find((g) => g.id === id)?.posts.length ?? 0;
  const notesCount = posts.length - countOf('interview-prep') - countOf('interview-lab');
  const latest = useMemo(
    () => [...posts].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5),
    [posts],
  );

  if (posts.length === 0) {
    return (
      <section className="home">
        <p className="empty">{t('list.empty')}</p>
      </section>
    );
  }

  const entries: Entry[] = [
    { to: '/interview', title: 'home.entry.practice', desc: 'home.entry.practice.desc', count: questions.length, primary: true },
    { to: '/topics/interview-prep', title: 'home.entry.prep', desc: 'home.entry.prep.desc', count: countOf('interview-prep') },
    { to: '/posts/interview-lab/overview/', title: 'home.entry.lab', desc: 'home.entry.lab.desc', count: countOf('interview-lab') },
    { to: '#all-topics', title: 'home.entry.notes', desc: 'home.entry.notes.desc', count: notesCount },
  ];

  return (
    <section className="home">
      <DocumentTitle />
      <p className="home-lead">{t('home.lead')}</p>

      <nav className="home-entries" aria-label={t('home.start')}>
        {entries.map((e) => {
          const body = (
            <>
              <span className="home-entry-title">{t(e.title)}</span>
              <span className="home-entry-count">
                {e.count}
                {t(e.to === '/interview' ? 'home.unit.questions' : 'home.unit.posts')}
              </span>
              <span className="home-entry-desc">{t(e.desc)}</span>
            </>
          );
          const cls = e.primary ? 'home-entry is-primary' : 'home-entry';
          return e.to.startsWith('#') ? (
            <a
              key={e.to}
              href={e.to}
              className={cls}
              onClick={() => {
                const el = document.getElementById(e.to.slice(1));
                if (el instanceof HTMLDetailsElement) el.open = true;
              }}
            >
              {body}
            </a>
          ) : (
            <Link key={e.to} to={e.to} className={cls}>{body}</Link>
          );
        })}
      </nav>

      <section className="home-section" aria-label={t('home.latest')}>
        <h2 className="home-section-title">{t('home.latest')}</h2>
        <ul className="latest-list">
          {latest.map((p) => (
            <li key={p.slug}>
              <Link to={`/posts/${p.slug}/`}>{p.title}</Link>
            </li>
          ))}
        </ul>
      </section>

      <details className="home-all" id="all-topics">
        <summary className="home-all-head">{t('home.allTopics')}</summary>
        {areas.map(({ area, groups: list }) => (
          <section key={area} className="area-card">
            <h3 className="area-title">{t(`area.${area}` as MessageKey)}</h3>
            <ul className="area-links">
              {list.map((g) => (
                <li key={g.id}>
                  <Link to={`/topics/${g.id}`}>
                    <span>{categoryLabel(g.id, locale)}</span>
                    <span className="area-count">{g.posts.length}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </details>
    </section>
  );
}
