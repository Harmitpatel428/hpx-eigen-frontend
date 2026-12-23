import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { documentationService } from '../../services/documentation.service';
import { OverviewSection, type OverviewSectionSlots } from './OverviewSection';
import { normaliseCaseIdInput, isValidCaseId } from '../../domain/caseId';

export const DocumentationDashboard: React.FC<OverviewSectionSlots> = (slots) => {
  // Same query as the Documentation page's status pills.
  const query = useQuery({ queryKey: ['doc-dashboard'], queryFn: () => documentationService.getDashboardKPIs() });
  const k = query.data;

  return (
    <OverviewSection
      {...slots} title="Documentation" query={query}
      headline={k && (k.activeCases === 0 ? 'You have no active cases.' : `You have ${k.activeCases} active ${k.activeCases === 1 ? 'case' : 'cases'}.`)}
      cards={k ? [
        { title: 'Active cases', value: k.activeCases, subtitle: 'Collecting documents', to: '/documentation?status=ACTIVE' },
        { title: 'Ready', value: k.readyCases, subtitle: 'Ready to send to Process', to: '/documentation?status=DOCUMENTATION_READY' },
        { title: 'With Process', value: k.pendingProcessReview, subtitle: 'Waiting for Process to accept', to: '/documentation?status=PENDING_PROCESS_REVIEW' },
        { title: 'Returned by Process', value: k.returnedToDocumentation, subtitle: 'Need more work', to: '/documentation?status=RETURNED_TO_DOCUMENTATION' },
      ] : []}
      note={!!k && k.overdueStages + k.atRiskStages > 0 && {
        text: `Case stages: ${k.overdueStages} past the deadline, ${k.atRiskStages} close to it`,
        to: '/reports', color: k.overdueStages > 0 ? 'var(--color-danger)' : 'var(--text-secondary)',
      }}
    >
      <ClientPortalCard />
    </OverviewSection>
  );
};

// ── Client Portal entry card (Screen D) ──────────────────────────────────────

function ClientPortalCard() {
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const isValid = isValidCaseId(value);

  const handleChange = (raw: string) => {
    setValue(normaliseCaseIdInput(raw));
  };

  const handleSubmit = () => {
    if (!isValid) return;
    navigate(`/client-portal?id=${value}`);
  };

  return (
    <div style={{
      borderRadius: 16, background: 'var(--bg-subtle)',
      padding: '28px 28px 24px',
      border: '1px solid var(--border-light)',
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, marginBottom: 20 }}>
        <div style={{
          width: 44, height: 44, borderRadius: 12, flexShrink: 0,
          background: 'rgba(71, 85, 105,0.1)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
          </svg>
        </div>
        <div>
          <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
            Client Portal
          </h3>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Check a case status by entering a Case ID. Clients use the same portal to track their application.
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <input
          value={value}
          onChange={e => handleChange(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') handleSubmit(); }}
          placeholder="HPX-••••-••••"
          style={{
            flex: 1, height: 36, borderRadius: 10, paddingInline: 12,
            border: '1px solid var(--border-medium)', background: 'var(--bg-app)',
            outline: 'none', fontSize: 13, fontWeight: 600,
            fontFamily: 'ui-monospace, "Cascadia Code", Menlo, monospace',
            letterSpacing: '0.06em', color: 'var(--text-primary)',
          }}
        />
        <button
          onClick={handleSubmit}
          disabled={!isValid}
          style={{
            height: 36, borderRadius: 10, paddingInline: 16,
            background: isValid ? 'var(--color-accent)' : 'var(--bg-subtle)',
            color: isValid ? 'var(--text-inverse)' : 'var(--text-tertiary)',
            border: isValid ? 'none' : '1px solid var(--border-medium)',
            fontSize: 12, fontWeight: 600, cursor: isValid ? 'pointer' : 'not-allowed',
            whiteSpace: 'nowrap', transition: 'background 0.15s, color 0.15s',
          }}
        >
          Enter Case ID
        </button>
      </div>
    </div>
  );
}

export default DocumentationDashboard;
