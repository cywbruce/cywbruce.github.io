import { describe, expect, it } from 'vitest';
import { areaOf, categoryLabel, groupByArea, sortGroups } from './categoryMeta';

const g = (id: string) => ({ id, posts: [] });

describe('categoryMeta', () => {
  it('labels known and unknown categories', () => {
    expect(categoryLabel('mq')).toBe('消息队列');
    expect(categoryLabel('mq', 'en')).toBe('Message Queue');
    expect(categoryLabel('unknown-dir')).toBe('unknown-dir');
  });

  it('assigns areas and sorts by area then order', () => {
    expect(areaOf('redis')).toBe('backend');
    expect(areaOf('whatever')).toBe('misc');
    const ids = sortGroups([g('react'), g('redis'), g('interview-lab'), g('java')]).map((x) => x.id);
    expect(ids).toEqual(['interview-lab', 'java', 'redis', 'react']);
  });

  it('groups by area and drops empty areas', () => {
    const areas = groupByArea([g('react'), g('ai')]).map((x) => x.area);
    expect(areas).toEqual(['frontend', 'ai']);
  });
});
