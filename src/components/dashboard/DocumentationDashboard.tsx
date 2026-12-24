import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { documentationService } from '../../services/documentation.service';
import { OverviewSection } from './OverviewSection';
import { normaliseCaseIdInput, isValidCaseId } from '../../domain/caseId';

export const DocumentationDashboard: React.FC = () => {
  // Same query as the Documentation page's status pills.
  const query = useQuery({ queryKey: ['doc-dashboard'], queryFn: () => documentationService.getDashboardKPIs() });
  const k = query.data;

  return (
    <OverviewSection
      title="Documentation" query={query}
      figures={k ? [
        { title: 'Active cases', value: k.activeCases, to: '/documentation?status=ACTIVE' },
        { title: 'Ready', value: k.readyCases, to: '/documentation?status=DOCUMENTATION_READY' },
        { title: 'With Process', value: k.pendingProcessReview, to: '/documentation?status=PENDING_PROCESS_REVIEW' },
        { title: 'Returned by Process', value: k.returnedToDocumentation, to: '/documentation?status=RETURNED_TO_DOCUMENTATION' },
      ] : []}
      note={!!k && k.overdueStages + k.atRiskStages > 0 && {
        text: `Case stages: ${k.overdueStages} past the deadline, ${k.atRiskStages} close to it`, to: '/reports', late: k.overdueStages > 0,
      }}
    />
  );
};

/** Opens the page a client sees for their case. */
export const ClientPortalRow: React.FC = () => {
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const isValid = isValidCaseId(value);

  return (
    <section aria-label="Client Portal" className="strip">
      <div className="strip-head"><h2>Client Portal</h2></div>
      <form className="portal-form" onSubmit={e => { e.preventDefault(); if (isValid) navigate(`/client-portal?id=${value}`); }}>
        <label htmlFor="portal-case-id">See a case as its client does</label>
        <input id="portal-case-id" value={value} onChange={e => setValue(normaliseCaseIdInput(e.target.value))} placeholder="HPX-XXXX-XXXX" autoComplete="off" spellCheck={false} />
        <button type="submit" className="btn btn-secondary" disabled={!isValid}>Open case</button>
      </form>
    </section>
  );
};
