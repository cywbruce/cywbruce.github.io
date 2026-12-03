import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { groupPostsByCategory } from '../content/groupPosts';
import { usePosts } from '../content/PostsContext';
import { extractInterviewQuestions } from '../content/extractQuestions';
import { LEVELS, TRACKS } from '../content/tracks';
import { categoryLabel, groupByArea } from '../content/categoryMeta';
import { useLocale } from '../i18n/LocaleContext';
import type { MessageKey } from '../i18n/zh';

type Feature = { to: string; category: string; desc: MessageKey; isNew?: boolean };

const FEATURES: Feature[] = [
  { to: '/topics/interview-prep', category: 'interview-prep', desc: 'home.feature.prep.desc', isNew: true },
  { to: '/posts/interview-lab/overview/', category: 'interview-lab', desc: 'home.feature.lab.desc' },
  { to: '/topics/system-design', category: 'system-design', desc: 'home.feature.sd.desc' },
];

export function HomePage() {
  const posts = usePosts();
  const { t, locale } = useLocale();
  const groups = useMemo(() => groupPostsByCategory(posts), [posts]);
  const areas = useMemo(() => groupByArea(groups), [groups]);
  const questionCount = useMemo(() => extractInterviewQuestions(posts).length, [posts]);
  const latest = useMemo(
    () => [...posts].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6),
    [posts],
  );
  const countOf = (id: string) => groups.find((g) => g.id === id)?.posts.length ?? 0;

  if (posts.length === 0) {
    return (
      <section className="home">
        <p className="empty">{t('list.empty')}</p>
      </section>
    );
  }

  return (
    <section className="home">
      {/* 1. 简介 + 统计 + 主按钮 */}
      <section className="home-hero">
        <p className="home-lead">{t('home.lead')}</p>
        <ul className="home-stats">
          <li><strong>{posts.length}</strong>{t('home.stat.posts')}</li>
          <li><strong>{questionCount}</strong>{t('home.stat.questions')}</li>
          <li><strong>{groups.length}</strong>{t('home.stat.topics')}</li>
        </ul>
        <div className="home-cta">
          <Link to="/interview" className="btn btn-primary">{t('home.cta.practice')}</Link>
          <Link to="/posts/guides/interview-roadmap/" className="btn btn-ghost">{t('home.cta.roadmap')}</Link>
        </div>
      </section>

      {/* 2. 重点入口 */}
      <section className="home-section" aria-label={t('home.start')}>
        <header className="home-section-head">
          <h2 className="home-section-title">{t('home.start')}</h2>
        </header>
        <div className="feature-grid">
          {FEATURES.filter((f) => countOf(f.category) > 0).map((f) => (
            <Link key={f.category} to={f.to} className="feature-card">
              <span className="feature-card-head">
                <span className="feature-card-title">{categoryLabel(f.category, locale)}</span>
                {f.isNew ? <span className="feature-card-new">{t('home.badge.new')}</span> : null}
                <span className="feature-card-count">{countOf(f.category)}</span>
              </span>
              <span className="feature-card-desc">{t(f.desc)}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* 3. 按方向 × 级别刷题 */}
      <section className="home-section" aria-label={t('home.byTrack')}>
        <header className="home-section-head">
          <h2 className="home-section-title">{t('home.byTrack')}</h2>
          <Link to="/interview" className="home-section-more">{t('module.toQuestions')}</Link>
        </header>
        <div className="roadmap-grid">
          {TRACKS.map((track) => (
            <div key={track} className="roadmap-card">
              <Link to={`/interview?track=${track}`} className="roadmap-card-title">
                {t(`track.${track}` as MessageKey)}
              </Link>
              <div className="roadmap-levels">
                {LEVELS.map((level) => (
                  <Link
                    key={level}
                    to={`/interview?track=${track}&level=${level}`}
                    className={`level-badge level-${level}`}
                  >
                    {t(`level.${level}` as MessageKey)}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. 全部栏目（按大区分组） */}
      <section className="home-section" aria-label={t('home.allTopics')}>
        <header className="home-section-head">
          <h2 className="home-section-title">{t('home.allTopics')}</h2>
        </header>
        <div className="area-grid">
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
        </div>
      </section>

      {/* 5. 最近更新 */}
      <section className="home-section" aria-label={t('home.latest')}>
        <header className="home-section-head">
          <h2 className="home-section-title">{t('home.latest')}</h2>
        </header>
        <ul className="latest-list">
          {latest.map((p) => (
            <li key={p.slug}>
              <time className="latest-date" dateTime={p.date}>{p.date}</time>
              <Link to={`/posts/${p.slug}/`}>{p.title}</Link>
            </li>
          ))}
        </ul>
      </section>

      <p className="home-tip">
        {t('home.kindle')}
        <Link to="/posts/guides/kindle-reading-guide/">{t('home.kindle.link')}</Link>
      </p>
    </section>
  );
}
