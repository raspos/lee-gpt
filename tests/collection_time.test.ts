import { describe, expect, it } from 'vitest';
import { collectionTime } from '../src/utils/collectionTime';

describe('collection time display', () => {
  it('uses the same KST instant for UTC and KST input', () => {
    expect(collectionTime('2026-12-06T20:26:15Z')).toBe('2026-12-07 05:26:15 KST');
    expect(collectionTime('2026-12-07T05:26:15+09:00')).toBe('2026-12-07 05:26:15 KST');
  });
  it('leaves missing or invalid execution times unknown', () => {
    expect(collectionTime(null)).toBe('기록 없음');
    expect(collectionTime('invalid')).toBe('기록 없음');
  });
});
