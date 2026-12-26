import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PortalCaseView } from '../types';

import { CaseViewScreen } from './ClientPortalPage';

const view = (mandateStatus: 'UPLOADED' | 'PENDING'): PortalCaseView => ({
  caseId: 'HPX-TEST-0001',
  clientName: 'Test Client',
  company: 'Test Co',
  status: 'ACTIVE',
  mandateStatus,
  portalActivatedAt: new Date().toISOString(),
  documents: [],
  notes: [],
  progressStages: [{ key: 'RECEIVED', label: 'Application received', completedAt: null, isCurrent: true }],
});

describe('CaseViewScreen mandate chip', () => {
  it('shows "Mandate pending" when the mandate is PENDING', () => {
    render(<CaseViewScreen data={view('PENDING')} />);
    expect(screen.getByText('Mandate pending')).toBeTruthy(); // getByText throws if absent
    expect(screen.queryByText('Mandate uploaded')).toBeNull();
  });

  it('shows "Mandate uploaded" when the mandate is UPLOADED', () => {
    render(<CaseViewScreen data={view('UPLOADED')} />);
    expect(screen.getByText('Mandate uploaded')).toBeTruthy();
  });
});
