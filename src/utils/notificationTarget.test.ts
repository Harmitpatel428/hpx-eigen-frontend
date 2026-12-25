import { describe, it, expect } from 'vitest';
import { resolveNotificationTarget } from './notificationTarget';

const all = () => true;
const none = () => false;

describe('resolveNotificationTarget', () => {
  it('resolves /process?component=… for a process:view holder', () => {
    const url = '/process?component=abc-123';
    expect(resolveNotificationTarget(url, p => p === 'process:view')).toBe(url);
  });
  it('null for /process without process:view', () => {
    expect(resolveNotificationTarget('/process', none)).toBeNull();
  });
  it('null for /documentation/cases/123 (unregistered)', () => {
    expect(resolveNotificationTarget('/documentation/cases/123', all)).toBeNull();
  });
  it('null for /contacts (the page was removed)', () => {
    expect(resolveNotificationTarget('/contacts', all)).toBeNull();
  });
  it('resolves /documentation?caseId=…', () => {
    const url = '/documentation?caseId=abc';
    expect(resolveNotificationTarget(url, none)).toBe(url);
  });
  it('null for missing url', () => {
    expect(resolveNotificationTarget(undefined, all)).toBeNull();
    expect(resolveNotificationTarget(null, all)).toBeNull();
    expect(resolveNotificationTarget('', all)).toBeNull();
  });
  it('null for absolute external URLs', () => {
    expect(resolveNotificationTarget('https://evil.com/process', all)).toBeNull();
    expect(resolveNotificationTarget('//evil.com/process', all)).toBeNull();
    expect(resolveNotificationTarget('javascript:alert(1)', all)).toBeNull();
  });
  it('ignores hash when matching the path', () => {
    expect(resolveNotificationTarget('/leads#x', none)).toBe('/leads#x');
  });
  it('/configuration needs any one of its three permissions', () => {
    expect(resolveNotificationTarget('/configuration', none)).toBeNull();
    expect(resolveNotificationTarget('/configuration', p => p === 'case-type:view')).toBe('/configuration');
  });
});
