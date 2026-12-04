import { Link, Outlet, useLocation } from 'react-router-dom';
import { site } from '../config/site';
import { useLocale } from '../i18n/LocaleContext';
import type { MessageKey } from '../i18n/zh';

const NAV: { to: string; label: MessageKey; match: (p: string) => boolean }[] = [
  { to: '/', label: 'nav.home', match: (p) => p === '/' },
  { to: '/interview', label: 'nav.interview', match: (p) => p.startsWith('/interview') },
  { to: '/topics/interview-prep', label: 'nav.prep', match: (p) => p.includes('interview-prep') },
  { to: '/posts/interview-lab/overview/', label: 'nav.lab', match: (p) => p.includes('interview-lab') },
];

export function Layout() {
  const { t } = useLocale();
  const { pathname } = useLocation();
  const isHome = pathname === '/';

  return (
    <div className="site">
      <header className="site-header">
        {isHome ? (
          <h1 className="brand">
            <Link to="/" className="brand-link">
              {site.title}
            </Link>
          </h1>
        ) : (
          <Link to="/" className="brand brand-link">
            {site.title}
          </Link>
        )}
        <nav className="site-nav" aria-label="main">
          {NAV.map((item) => {
            const active = item.match(pathname);
            return (
              <Link key={item.to} to={item.to} className={active ? 'is-active' : undefined} aria-current={active ? 'page' : undefined}>
                {t(item.label)}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="site-main">
        <Outlet />
      </main>
      <footer className="site-footer">
        <span>{site.author}</span>
        <span className="kindle-toggle">
          <a href="?kindle=1">{t('kindle.on')}</a>
          <a href="?kindle=0">{t('kindle.off')}</a>
        </span>
      </footer>
    </div>
  );
}
