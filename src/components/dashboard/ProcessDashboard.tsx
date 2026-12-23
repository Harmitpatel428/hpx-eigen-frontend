import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/context/AuthContext';
import { processKeys, processService } from '../../services/process.service';
import { OverviewSection, type OverviewSectionSlots } from './OverviewSection';

/** Full-queue users count cases; everyone else counts their own components, the only list they can open. */
export const ProcessDashboard: React.FC<OverviewSectionSlots> = (slots) => {
  const { permissions } = useAuth();
  return permissions.can('process:case:view-all') ? <QueueSection {...slots} /> : <MyComponentsSection {...slots} />;
};

const QueueSection: React.FC<OverviewSectionSlots> = (slots) => {
  const query = useQuery({ queryKey: processKeys.dashboard(), queryFn: () => processService.getDashboard() });
  const c = query.data;
  return (
    <OverviewSection
      {...slots} title="Process" query={query}
      headline={c && `${c.processing} ${c.processing === 1 ? 'case is' : 'cases are'} in progress and ${c.incoming} waiting to be accepted.`}
      cards={c ? [
        { title: 'Incoming', value: c.incoming, subtitle: 'Waiting to be accepted', to: '/process?status=incoming' },
        { title: 'In progress', value: c.processing, subtitle: 'Accepted, not completed', to: '/process?status=processing' },
        { title: 'Returned', value: c.returned, subtitle: 'Sent back to Documentation', to: '/process?status=returned' },
        { title: 'Overdue', value: c.overdue, subtitle: 'Past the due date', to: '/process?status=overdue' },
      ] : []}
    />
  );
};

const MyComponentsSection: React.FC<OverviewSectionSlots> = (slots) => {
  const query = useQuery({ queryKey: processKeys.myComponents(), queryFn: () => processService.listMyComponents() });
  const rows = query.data;
  const count = (s: string) => rows?.filter(r => r.processStatus === s).length ?? 0;
  const open = count('NOT_STARTED') + count('IN_PROGRESS');
  return (
    <OverviewSection
      {...slots} title="Process" query={query}
      headline={rows && (open === 0 ? 'You have no open components.' : `You have ${open} open ${open === 1 ? 'component' : 'components'}.`)}
      cards={rows ? [
        { title: 'Not started', value: count('NOT_STARTED'), subtitle: 'Assigned to you', to: '/process?status=NOT_STARTED' },
        { title: 'In progress', value: count('IN_PROGRESS'), subtitle: 'You have started these', to: '/process?status=IN_PROGRESS' },
        { title: 'Blocked', value: rows.filter(r => r.requirementStatuses.includes('BLOCKED')).length, subtitle: 'A requirement is blocked', to: '/process?status=BLOCKED' },
        { title: 'Completed', value: count('COMPLETED'), subtitle: 'Finished by you', to: '/process?status=COMPLETED' },
      ] : []}
    />
  );
};

export default ProcessDashboard;
