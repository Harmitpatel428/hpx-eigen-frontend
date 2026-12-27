// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { check, parse, prefixFrom } from './identity';
import { showPhone } from '../forms/phone';
import cases from './identity.cases.json';

/** The same table runs against the backend's copy of these rules, so the page and the server agree. */
describe('a firm may take any name', () => {
  it('accepts a bank’s or HPX Eigen’s name, and an address made from it', () => {
    expect(parse.companyName('HPX Eigen Technologies')).toBe('HPX Eigen Technologies');
    expect(parse.slug('hpx-eigen-technologies')).toBe('hpx-eigen-technologies');
    expect(parse.slug('state-bank-of-india')).toBe('state-bank-of-india');
  });
});

describe('what a form accepts', () => {
  for (const [field, rows] of Object.entries(cases) as [keyof typeof parse, unknown[][]][]) {
    if (field in parse) it.each(rows)(`${field}: %j becomes %j`, (typed, kept) => expect(parse[field](typed)).toBe(kept));
  }
  it('says what is wrong beside each field', () => {
    expect(Object.keys(check({ name: 'Meera Nair', phone: '12' }, ['name', 'phone', 'age']).errors)).toEqual(['phone', 'age']);
  });
  it('shows an Indian number in its usual groups, and a firm its first letters', () => {
    expect([showPhone('+919825010001'), showPhone('+4520123456'), prefixFrom('V4UB Solutions')]).toEqual(['+91 98250 10001', '+4520123456', 'V4UB']);
  });
});
