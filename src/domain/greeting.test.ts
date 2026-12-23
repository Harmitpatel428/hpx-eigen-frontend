import { describe, it, expect } from 'vitest';
import { greeting } from './greeting';

describe('greeting', () => {
  it.each([
    [4, 59, 'Good evening'], [5, 0, 'Good morning'], [11, 59, 'Good morning'], [12, 0, 'Good afternoon'],
    [16, 59, 'Good afternoon'], [17, 0, 'Good evening'], [18, 0, 'Good evening'], [0, 0, 'Good evening'],
  ])('%i:%i → %s', (h, m, expected) => {
    expect(greeting(new Date(2026, 11, 23, h, m))).toBe(expected);
  });
});
