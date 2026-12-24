// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  caseIdSample,
  isValidCaseId,
  normaliseCaseIdInput,
  maskCaseId,
  phoneLast4,
  safeCompare,
} from '../../src/domain/caseId';

describe('a Case ID box in the CRM', () => {
  it('takes IDs with any firm letters, old and new', () => {
    expect(['V4UB-7K3M-92QD', 'HPX-7K3M-92QD', 'v4ub-7k3m-92qd', 'AB-7K3M-92QD'].map(isValidCaseId)).toEqual([true, true, true, true]);
    // Not finished yet, or not an ID. "V4UB-7K3M" is half of one, although it has eight characters.
    expect(['V4UB-7K3M', 'V4UB-7K3M-92Q', '7K3M-92QD', 'V4UB-7K3M-92QDX', 'TOOLONGX-7K3M-92QD', ''].map(isValidCaseId)).toEqual([false, false, false, false, false, false]);
  });

  it('puts the dashes in while the firm’s letters or HPX are typed', () => {
    const typed = (text: string, letters?: string) => [...text].reduce((value, key) => normaliseCaseIdInput(value + key, letters), '');
    expect(typed('v4ub7k3m92qd', 'V4UB')).toBe('V4UB-7K3M-92QD');
    expect(typed('v4ub-7k3m-92qd', 'V4UB')).toBe('V4UB-7K3M-92QD');
    expect(typed('hpx7k3m92qd', 'V4UB')).toBe('HPX-7K3M-92QD');
    expect(typed('hpxzzzz0009')).toBe('HPX-ZZZZ-0009');
  });

  it('leaves other letters as they were typed, because it cannot know where they end', () => {
    expect(normaliseCaseIdInput(' abcd-7k3m-92qd ', 'V4UB')).toBe('ABCD-7K3M-92QD');
    expect(normaliseCaseIdInput('V4UB-', 'V4UB')).toBe('V4UB-'); // so Backspace gets past the dash
    expect(normaliseCaseIdInput('<script>', 'V4UB')).toBe('SCRIPT');
    expect(['HPX', 'HPX7K3M', ''].map((text) => normaliseCaseIdInput(text))).toEqual(['HPX', 'HPX-7K3M', '']);
    expect(normaliseCaseIdInput('X'.repeat(500)).length).toBeLessThanOrEqual(16);
  });

  it('shows the firm’s own letters as the example', () => {
    expect([caseIdSample('V4UB'), caseIdSample()]).toEqual(['V4UB-XXXX-XXXX', 'HPX-XXXX-XXXX']);
  });
});

describe('maskCaseId', () => {
  it('masks the middle segment', () => {
    expect(maskCaseId('HPX-7K3M-92QD')).toBe('HPX-••••-92QD');
  });

  it('returns invalid ids unchanged', () => {
    expect(maskCaseId('bad')).toBe('bad');
  });
});

describe('phoneLast4', () => {
  it.each([
    ['9876543210', '3210'],
    ['+91 98765-43210', '3210'],
    ['(555) 000-1234', '1234'],
  ])('%s → %s', (input, expected) => {
    expect(phoneLast4(input)).toBe(expected);
  });
});

describe('safeCompare', () => {
  it('matches identical strings', () => {
    expect(safeCompare('3210', '3210')).toBe(true);
  });

  it('rejects different strings', () => {
    expect(safeCompare('3210', '3211')).toBe(false);
  });

  it('rejects length mismatch', () => {
    expect(safeCompare('3210', '321')).toBe(false);
  });
});
