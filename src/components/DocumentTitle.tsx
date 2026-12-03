import { useEffect } from 'react';
import { site } from '../config/site';

/** 站内跳转时同步更新浏览器标题（首屏标题由预渲染写入） */
export function DocumentTitle({ title }: { title?: string }) {
  useEffect(() => {
    document.title = title ? `${title} · ${site.title}` : site.title;
  }, [title]);
  return null;
}
