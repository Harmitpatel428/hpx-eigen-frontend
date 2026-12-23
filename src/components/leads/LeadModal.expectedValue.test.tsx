import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LeadModal } from './LeadModal';
import { leadService } from '../../services/lead.service';

let granted: string[] = [];
vi.mock('../../auth/context/AuthContext', () => ({ useAuth: () => ({ permissions: { can: (p: string) => granted.includes(p) } }) }));
vi.mock('../../services/custom-field.service', () => ({ customFieldService: { findAll: vi.fn().mockResolvedValue([]), list: vi.fn().mockResolvedValue([]) } }));
vi.mock('../../services/lead-contacts.service', () => ({ leadContactsService: { list: vi.fn().mockResolvedValue([]), findAll: vi.fn().mockResolvedValue([]) } }));
vi.mock('./LeadNotesSummary', () => ({ LeadNotesSummary: () => null }));

const LEAD = { id: 'l1', firstName: 'Asha', lastName: 'Rao', email: 'a@example.test', phone: '9999999999', stage: 'NEW', source: 'OTHER', priority: 'MEDIUM', expectedValue: '1250000' };
const LABEL = 'Expected Value in rupees';

function open(permissions: string[]) {
  granted = permissions;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(
    <QueryClientProvider client={qc}><MemoryRouter>
      <LeadModal mode="edit" lead={LEAD as any} onClose={() => {}} onSuccess={() => {}} />
    </MemoryRouter></QueryClientProvider>,
  );
  return () => fireEvent.submit((container.querySelector('form') ?? document.querySelector('form'))!);
}
let update: ReturnType<typeof vi.spyOn>;
beforeEach(() => { update = vi.spyOn(leadService, 'update').mockResolvedValue(LEAD as any); update.mockClear(); });
const sent = async () => { await waitFor(() => expect(update).toHaveBeenCalled()); return (update.mock.calls[0] as any[])[1].expectedValue; };

describe('LeadModal — Expected Value', () => {
  it('clearing the field clears the stored value', async () => {
    const submit = open(['opportunity:view']);
    expect((screen.getByLabelText(LABEL) as HTMLInputElement).value).toBe('1250000');
    fireEvent.change(screen.getByLabelText(LABEL), { target: { value: '' } });
    submit();
    expect(await sent()).toBe(0);
  });

  it('refuses a negative amount', async () => {
    const submit = open(['opportunity:view']);
    fireEvent.change(screen.getByLabelText(LABEL), { target: { value: '-5' } });
    submit();
    expect(await screen.findByText('Enter an amount of 0 or more')).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });

  it('is hidden, and never overwritten, without permission to see deals', async () => {
    const submit = open(['lead:edit']);
    expect(screen.queryByLabelText(LABEL)).toBeNull();
    submit();
    expect(await sent()).toBeUndefined();
  });
});
