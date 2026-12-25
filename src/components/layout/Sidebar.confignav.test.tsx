import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Sidebar } from './Sidebar';

// Reports & Configuration were relocated to the Settings page. The sidebar must
// no longer render them, so no duplicate navigation entries exist.
vi.mock('../../context/DepartmentContext', () => ({
  useDepartment: () => ({ activeDepartment: null }),
}));
let canImpl: (p: string) => boolean = () => true;
let firm: { name: string; color: string | null; logoUrl: string | null } | undefined;
vi.mock('../../auth/context/AuthContext', () => ({
  useAuth: () => ({ user: { firm }, permissions: { can: (p: string) => canImpl(p) } }),
}));

const renderSidebar = () => render(<MemoryRouter><Sidebar /></MemoryRouter>);

beforeEach(() => { canImpl = () => true; firm = { name: 'V4UB Solutions', color: '#7A1F3D', logoUrl: '/api/v1/portal/logo/x' }; });

describe('Sidebar — relocated config nav', () => {
  it('does not render a Reports link', () => {
    renderSidebar();
    expect(screen.queryByRole('link', { name: 'Reports' })).toBeNull();
  });

  it('does not render a Configuration link', () => {
    renderSidebar();
    expect(screen.queryByRole('link', { name: 'Configuration' })).toBeNull();
  });

  it('still renders Settings', () => {
    renderSidebar();
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('/settings');
  });

  it('renders Client Portal as a single top-level item (outside Departments) pointing at /client-portal', () => {
    renderSidebar();
    // Top-level: visible without expanding the collapsed Departments group; exactly one, no duplicates.
    const links = screen.getAllByRole('link', { name: 'Client Portal' });
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('/client-portal');
    // The portal is a page of its own: the browser loads it, the router stays out of it.
    let taken: boolean | undefined;
    const look = (e: Event) => { taken = e.defaultPrevented; e.preventDefault(); };
    window.addEventListener('click', look);
    fireEvent.click(links[0]);
    window.removeEventListener('click', look);
    expect(taken).toBe(false);
  });

  it('hides Client Portal for a role without portal:preview', () => {
    canImpl = () => false;
    renderSidebar();
    expect(screen.queryByRole('link', { name: 'Client Portal' })).toBeNull();
  });

  it('logo (with portal:preview) links to the client portal in a new tab, hardened, no nested interactive', () => {
    canImpl = () => true; // holds portal:preview
    renderSidebar();
    const logo = screen.getByRole('link', { name: 'Go to Client Portal Overview' });
    expect(logo.getAttribute('href')).toBe('/client-portal');
    expect(logo.getAttribute('target')).toBe('_blank');
    // new-tab hardening: no window.opener access, no referrer leak.
    const rel = logo.getAttribute('rel') ?? '';
    expect(rel).toContain('noopener');
    expect(rel).toContain('noreferrer');
    expect(logo.querySelector('a, button')).toBeNull();
  });

  it('logo (without portal:preview) falls back to an in-place /overview home link', () => {
    canImpl = () => false; // lacks portal:preview
    renderSidebar();
    const logo = screen.getByRole('link', { name: 'Go to Overview' });
    expect(logo.getAttribute('href')).toBe('/overview');
    expect(logo.getAttribute('target')).toBeNull(); // in-place, not a new tab
    expect(screen.queryByRole('link', { name: 'Go to Client Portal Overview' })).toBeNull();
  });
});

describe('Sidebar — whose software, which firm', () => {
  // The corner is HPX Eigen's own, never the firm's: the original mark and wordmark, whoever is signed in.
  it.each([['Go to Client Portal Overview', true], ['Go to Overview', false]])('the corner "%s" is HPX Eigen’s original logo, and the firm’s name stands under it', (link, may) => {
    canImpl = () => may;
    const { container } = renderSidebar();
    const corner = screen.getByRole('link', { name: link });
    expect(corner.textContent).toBe('HPX EIGEN CRM');
    expect([...corner.querySelectorAll('img, svg')].map((el) => el.getAttribute('src'))).toEqual(['/brand/hpx-mark.png']);
    expect(container.textContent).toMatch(/^HPX EIGEN CRMV4UB Solutions/);
    expect(container.textContent!.match(/HPX|V4UB/gi)).toHaveLength(2);
    expect(container.querySelectorAll('img')).toHaveLength(1); // no logo of the firm beside or in place of ours
  });

  const name = (text: string) => { firm = { ...firm!, name: text }; renderSidebar(); return screen.getByText(text); };

  it('writes a name of more than 48 letters smaller and from the logo’s edge, so that 60 to 70 letters take two lines', () => {
    expect(name('A'.repeat(48)).style).toMatchObject({ fontSize: '13px', marginLeft: '56px' });
    expect(name('B'.repeat(49)).style).toMatchObject({ fontSize: 'var(--text-micro)', marginLeft: '24px' });
    // The marks of Indian scripts stand on a letter and take no room of their own.
    expect(name('की'.repeat(48)).style.fontSize).toBe('13px');
  });

  it('shows a name as text, whatever is in it, and no empty line without a firm', () => {
    expect(name('<img src=x onerror=alert(1)>').children).toHaveLength(0);
    firm = undefined;
    const { container } = renderSidebar();
    expect(container.textContent).toMatch(/^HPX EIGEN CRMWorkspace/);
    expect(container.querySelector('.sidebar-logo-link')!.nextElementSibling!.tagName).toBe('NAV');
  });
});
