import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  interviewQuestionHref,
  type InterviewQuestion,
} from '../content/extractQuestions';
import { UNCATEGORIZED_ID } from '../content/groupPosts';
import { useQuestions } from '../content/PostsContext';
import { LEVELS, TRACKS, type Level, type Track } from '../content/tracks';
import { useLocale } from '../i18n/LocaleContext';
import type { MessageKey } from '../i18n/zh';
import { categoryLabel } from '../content/categoryMeta';
import { DocumentTitle } from '../components/DocumentTitle';

const ALL = 'all';
const UNGRADED = 'ungraded';
/** 每次显示的题目数：Kindle 一次渲染几百个链接会很卡，分页显示 */
const PAGE_SIZE = 30;
type LevelBucket = Level | typeof UNGRADED;

function catOf(q: InterviewQuestion): string {
  return q.category?.trim() || UNCATEGORIZED_ID;
}

function bucketOf(q: InterviewQuestion): LevelBucket {
  return q.levels?.[0] ?? UNGRADED;
}

type ChipProps = {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
};

function Chip({ active, label, count, onClick }: ChipProps) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={active ? 'interview-filter is-active' : 'interview-filter'}
      onClick={onClick}
      onTouchStart={(e) => {
        // Provide immediate feedback on Kindle
        e.currentTarget.style.transform = 'scale(0.95)';
      }}
      onTouchEnd={(e) => {
        e.currentTarget.style.transform = '';
      }}
    >
      {label}
      <span className="interview-filter-count">{count}</span>
    </button>
  );
}

export function InterviewPage() {
  const { t, locale } = useLocale();
  const [params, setParams] = useSearchParams();
  const track = (params.get('track') ?? ALL) as Track | typeof ALL;
  const level = (params.get('level') ?? ALL) as Level | typeof ALL;
  const [activeCategory, setActiveCategory] = useState(ALL);
  const [limit, setLimit] = useState(PAGE_SIZE);
  // 筛选条件变化时回到第一页
  const filterKey = `${track}|${level}|${activeCategory}`;
  const [lastKey, setLastKey] = useState(filterKey);
  if (lastKey !== filterKey) {
    setLastKey(filterKey);
    setLimit(PAGE_SIZE);
  }

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value === ALL) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  if (typeof window !== 'undefined') {
    sessionStorage.setItem('interviewQuery', params.toString() ? `?${params}` : '');
  }

  const questions = useQuestions();

  // 各维度计数一次算好，避免每个按钮各自遍历全部题目
  const trackCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const q of questions) if (q.track) m.set(q.track, (m.get(q.track) ?? 0) + 1);
    return m;
  }, [questions]);

  const inTrack = useMemo(
    () => (track === ALL ? questions : questions.filter((q) => q.track === track)),
    [questions, track],
  );

  const categories = useMemo(() => {
    const ids = new Set(inTrack.map(catOf));
    return [...ids].sort((a, b) => {
      if (a === UNCATEGORIZED_ID) return 1;
      if (b === UNCATEGORIZED_ID) return -1;
      return a.localeCompare(b);
    });
  }, [inTrack]);

  const inCategory = useMemo(
    () =>
      activeCategory === ALL || !categories.includes(activeCategory)
        ? inTrack
        : inTrack.filter((q) => catOf(q) === activeCategory),
    [inTrack, activeCategory, categories],
  );

  const filtered = useMemo(
    () =>
      level === ALL
        ? inCategory
        : inCategory.filter((q) => q.levels?.includes(level)),
    [inCategory, level],
  );

  const sections = useMemo(() => {
    const order: LevelBucket[] =
      level === ALL ? [...LEVELS, UNGRADED] : [level];
    return order
      .map((b) => ({
        bucket: b,
        items: level === ALL ? filtered.filter((q) => bucketOf(q) === b) : filtered,
      }))
      .filter((s) => s.items.length > 0);
  }, [filtered, level]);

  const categoryCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const q of inTrack) m.set(catOf(q), (m.get(catOf(q)) ?? 0) + 1);
    return m;
  }, [inTrack]);

  const levelCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const q of inCategory) for (const l of q.levels ?? []) m.set(l, (m.get(l) ?? 0) + 1);
    return m;
  }, [inCategory]);

  // 按顺序截取前 limit 道题，分组展示
  const visibleSections = useMemo(() => {
    let left = limit;
    const out: typeof sections = [];
    for (const sec of sections) {
      if (left <= 0) break;
      out.push({ ...sec, items: sec.items.slice(0, left) });
      left -= sec.items.length;
    }
    return out;
  }, [sections, limit]);
  const shown = Math.min(limit, filtered.length);

  const levelText = (b: LevelBucket) => t(`level.${b}` as MessageKey);

  return (
    <section className="interview-page">
      <p className="post-back">
        <Link to="/">{t('interview.back')}</Link>
      </p>
      <DocumentTitle title={t('interview.title')} />
      <header className="topic-header">
        <h1 className="topic-title">{t('interview.title')}</h1>
        <span className="topic-count">{filtered.length}</span>
      </header>
      <p className="interview-lead">{t('interview.lead')}</p>

      <div className="interview-filters is-track" role="tablist" aria-label={t('interview.track')}>
        <Chip active={track === ALL} label={t('interview.all')} count={questions.length} onClick={() => setParam('track', ALL)} />
        {TRACKS.map((id) => (
          <Chip
            key={id}
            active={track === id}
            label={t(`track.${id}` as MessageKey)}
            count={trackCounts.get(id) ?? 0}
            onClick={() => {
              setActiveCategory(ALL);
              setParam('track', id);
            }}
          />
        ))}
      </div>

      <div className="interview-filters" role="tablist" aria-label={t('interview.level')}>
        <Chip active={level === ALL} label={t('interview.allLevels')} count={inCategory.length} onClick={() => setParam('level', ALL)} />
        {LEVELS.map((id) => (
          <Chip
            key={id}
            active={level === id}
            label={levelText(id)}
            count={levelCounts.get(id) ?? 0}
            onClick={() => setParam('level', id)}
          />
        ))}
      </div>

      {categories.length > 1 ? (
        <div className="interview-filters is-sub" role="tablist" aria-label={t('interview.filter')}>
          <Chip active={activeCategory === ALL} label={t('interview.all')} count={inTrack.length} onClick={() => setActiveCategory(ALL)} />
          {categories.map((id) => (
            <Chip
              key={id}
              active={activeCategory === id}
              label={categoryLabel(id, locale)}
              count={categoryCounts.get(id) ?? 0}
              onClick={() => setActiveCategory(id)}
            />
          ))}
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <p className="empty">{t('interview.empty')}</p>
      ) : (
        visibleSections.map((sec) => (
          <section key={sec.bucket} className="interview-level-section">
            <h2 className={`interview-level-title level-${sec.bucket}`}>
              {levelText(sec.bucket)}
              <span className="interview-filter-count">
                {sections.find((x) => x.bucket === sec.bucket)?.items.length ?? sec.items.length}
              </span>
            </h2>
            <ol className="interview-list">
              {sec.items.map((q) => (
                <li key={q.id} className="interview-item">
                  <Link className="interview-link" to={interviewQuestionHref(q)}>
                    <span className="interview-question">{q.question}</span>
                    <span className="interview-meta">
                      {(q.levels ?? []).map((l) => (
                        <span key={l} className={`level-badge level-${l}`}>
                          {levelText(l)}
                        </span>
                      ))}
                      <span className="interview-meta-cat">{categoryLabel(catOf(q), locale)}</span>
                      <span className="interview-meta-sep" aria-hidden="true">·</span>
                      <span className="interview-meta-heading">{q.heading}</span>
                      <span className="interview-answer-hint">{t('interview.toAnswer')}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        ))
      )}

      {filtered.length > 0 ? (
        <div className="interview-more">
          <p className="interview-more-info">
            {t('interview.shown').replace('{n}', String(shown)).replace('{total}', String(filtered.length))}
          </p>
          {shown < filtered.length ? (
            <button type="button" className="btn btn-ghost interview-more-btn" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
              {t('interview.more').replace('{n}', String(Math.min(PAGE_SIZE, filtered.length - shown)))}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
