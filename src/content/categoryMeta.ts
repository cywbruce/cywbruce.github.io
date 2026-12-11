import type { Locale } from '../i18n';
import { UNCATEGORIZED_ID, type PostGroup } from './groupPosts';

/** 首页 / 侧栏的栏目大区 */
export type AreaId = 'system' | 'backend' | 'frontend' | 'architect' | 'ai' | 'misc';
export const AREAS: AreaId[] = ['system', 'backend', 'frontend', 'architect', 'ai', 'misc'];

type Meta = { zh: string; en: string; area: AreaId; order: number };

/** 栏目（content/posts 下的一级目录）→ 显示名 + 所属大区。新增目录时在这里登记。 */
const META: Record<string, Meta> = {
  'interview-prep': { zh: '实战题库', en: 'Practice Bank', area: 'system', order: 1 },
  'interview-lab': { zh: '面试定级体系', en: 'Grading System', area: 'system', order: 2 },
  guides: { zh: '学习路线与指南', en: 'Guides', area: 'system', order: 3 },
  'algorithm-exam': { zh: '算法笔试', en: 'Algorithm Exams', area: 'system', order: 4 },
  java: { zh: 'Java', en: 'Java', area: 'backend', order: 1 },
  spring: { zh: 'Spring', en: 'Spring', area: 'backend', order: 2 },
  mysql: { zh: 'MySQL', en: 'MySQL', area: 'backend', order: 3 },
  redis: { zh: 'Redis', en: 'Redis', area: 'backend', order: 4 },
  mq: { zh: '消息队列', en: 'Message Queue', area: 'backend', order: 5 },
  backend: { zh: '后端综合', en: 'Backend', area: 'backend', order: 6 },
  python: { zh: 'Python', en: 'Python', area: 'backend', order: 7 },
  react: { zh: 'React', en: 'React', area: 'frontend', order: 1 },
  typescript: { zh: 'TypeScript', en: 'TypeScript', area: 'frontend', order: 2 },
  frontend: { zh: '前端综合', en: 'Frontend', area: 'frontend', order: 3 },
  'system-design': { zh: '系统设计入门', en: 'System Design Primer', area: 'architect', order: 1 },
  architect: { zh: '架构师', en: 'Architect', area: 'architect', order: 2 },
  'design-patterns': { zh: '设计模式', en: 'Design Patterns', area: 'architect', order: 3 },
  ai: { zh: 'AI 工程', en: 'AI Engineering', area: 'ai', order: 1 },
  [UNCATEGORIZED_ID]: { zh: '随笔', en: 'Notes', area: 'misc', order: 99 },
};

export function categoryLabel(id: string, locale: Locale = 'zh'): string {
  const m = META[id];
  return m ? m[locale] : id;
}

export function areaOf(id: string): AreaId {
  return META[id]?.area ?? 'misc';
}

function rank(id: string): [number, number, string] {
  const m = META[id];
  return [AREAS.indexOf(m?.area ?? 'misc'), m?.order ?? 50, id];
}

/** 按大区 → 区内顺序排序栏目 */
export function sortGroups(groups: PostGroup[]): PostGroup[] {
  return [...groups].sort((a, b) => {
    const [a1, a2, a3] = rank(a.id);
    const [b1, b2, b3] = rank(b.id);
    return a1 - b1 || a2 - b2 || a3.localeCompare(b3);
  });
}

export function groupByArea(groups: PostGroup[]): { area: AreaId; groups: PostGroup[] }[] {
  const sorted = sortGroups(groups);
  return AREAS.map((area) => ({ area, groups: sorted.filter((g) => areaOf(g.id) === area) })).filter(
    (x) => x.groups.length > 0,
  );
}
