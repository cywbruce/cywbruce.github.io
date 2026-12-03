import { Link, useParams } from 'react-router-dom';
import { PostList } from '../components/PostList';
import { GroupedPostList } from '../components/GroupedPostList';
import { PrepGroupedList } from '../components/PrepGroupedList';
import {
  findPostGroup,
  UNCATEGORIZED_ID,
} from '../content/groupPosts';
import { usePosts } from '../content/PostsContext';
import { useLocale } from '../i18n/LocaleContext';
import type { MessageKey } from '../i18n/zh';
import { NotFoundPage } from './NotFoundPage';

function categoryLabel(id: string, t: (key: MessageKey) => string): string {
  if (id === UNCATEGORIZED_ID) {
    return t('list.uncategorized');
  }
  if (id === 'interview-lab') {
    return t('category.interview-lab');
  }
  if (id === 'interview-prep') {
    return t('category.interview-prep');
  }
  if (id === 'huawei-od') {
    return t('category.huawei-od');
  }
  return id;
}

export function TopicPage() {
  const { categoryId = '' } = useParams();
  const posts = usePosts();
  const { t } = useLocale();
  const group = findPostGroup(posts, categoryId);

  if (!group) {
    return <NotFoundPage />;
  }

  return (
    <section className="topic-page">
      <p className="post-back">
        <Link to="/">{t('topic.back')}</Link>
      </p>
      <header className="topic-header">
        <h1 className="topic-title">{categoryLabel(group.id, t)}</h1>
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
