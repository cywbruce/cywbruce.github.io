import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { bodies, posts, questions } from 'virtual:posts';
import App from './App';
import { TouchOptimizer } from './components/TouchOptimized';
import { PostsProvider } from './content/PostsContext';
import { LocaleProvider } from './i18n/LocaleContext';
import './styles/global.css';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

const loadHtml = (slug: string) =>
  bodies[slug] ? bodies[slug]().then((m) => m.default) : Promise.resolve('');

// 当前文章的正文已经在预渲染的 HTML 里：直接复用，hydrate 时无需再下载。
const current = window.location.pathname.match(/^\/posts\/(.+?)\/?$/);
if (current) {
  const slug = decodeURIComponent(current[1]);
  const post = posts.find((p) => p.slug === slug);
  const body = document.querySelector('.post-body');
  if (post && body) post.html = body.innerHTML;
}

const app = (
  <StrictMode>
    <BrowserRouter>
      <LocaleProvider>
        <PostsProvider posts={posts} questions={questions} loadHtml={loadHtml}>
          <TouchOptimizer />
          <App />
        </PostsProvider>
      </LocaleProvider>
    </BrowserRouter>
  </StrictMode>
);

if (rootEl.hasChildNodes()) {
  hydrateRoot(rootEl, app);
} else {
  createRoot(rootEl).render(app);
}
