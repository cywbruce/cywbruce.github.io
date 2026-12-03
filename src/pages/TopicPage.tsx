import { Link, useParams } from 'react-router-dom';
import { PostList } from '../components/PostList';
import { GroupedPostList } from '../components/GroupedPostList';
import { PrepGroupedList } from '../components/PrepGroupedList';
import {
  findPostGroup,
} from '../content/groupPosts';
import { usePosts } from '../content/PostsContext';
import { useLocale } from '../i18n/LocaleContext';
import { NotFoundPage } from './NotFoundPage';
import { categoryLabel } from '../content/categoryMeta';
import { DocumentTitle } from '../components/DocumentTitle';

export function TopicPage() {
  const { categoryId = '' } = useParams();
  const posts = usePosts();
  const { t, locale } = useLocale();
  const group = findPostGroup(posts, categoryId);

  if (!group) {
    return <NotFoundPage />;
  }

  return (
    <section className="topic-page">
      <p className="post-back">
        <Link to="/">{t('topic.back')}</Link>
      </p>
      <DocumentTitle title={categoryLabel(group.id, locale)} />
      <header className="topic-header">
        <h1 className="topic-title">{categoryLabel(group.id, locale)}</h1>
        <span className="topic-count">{group.posts.length}</span>
      </header>
      {group.id === 'interview-lab' ? (
        <GroupedPostList posts={group.posts} />
      ) : group.id === 'interview-prep' ? (
        <PrepGroupedList posts={group.posts} />
      ) : (
        <PostList posts={group.posts} />
      )}
    </section>
  );
}
