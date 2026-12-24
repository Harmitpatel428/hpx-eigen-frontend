import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/context/AuthContext';
import { processKeys, processService } from '../../services/process.service';
import { OverviewSection } from './OverviewSection';

/** Full-queue users count cases; everyone else counts their own components, the only list they can open. */
export const ProcessDashboard: React.FC = () => {
  const { permissions } = useAuth();
  return permissions.can('process:case:view-all') ? <QueueSection /> : <MyComponentsSection />;
};

const QueueSection: React.FC = () => {
  const query = useQuery({ queryKey: processKeys.dashboard(), queryFn: () => processService.getDashboard() });
  const c = query.data;
  return (
    <OverviewSection
      title="Process" query={query}
      figures={c ? [
        { title: 'Incoming', value: c.incoming, to: '/process?status=incoming' },
        { title: 'In progress', value: c.processing, to: '/process?status=processing' },
        { title: 'Returned', value: c.returned, to: '/process?status=returned' },
        { title: 'Past the case deadline', value: c.overdue, tone: 'late', detail: 'Follow-ups are counted above', to: '/process?status=overdue' },
      ] : []}
    />
  );
};

const MyComponentsSection: React.FC = () => {
  const query = useQuery({ queryKey: processKeys.myComponents(), queryFn: () => processService.listMyComponents() });
  const rows = query.data;
  const count = (s: string) => rows?.filter(r => r.processStatus === s).length ?? 0;
  return (
    <OverviewSection
      title="Process" query={query}
      figures={rows ? [
        { title: 'Not started', value: count('NOT_STARTED'), to: '/process?status=NOT_STARTED' },
        { title: 'In progress', value: count('IN_PROGRESS'), to: '/process?status=IN_PROGRESS' },
        { title: 'Blocked', value: rows.filter(r => r.requirementStatuses.includes('BLOCKED')).length, to: '/process?status=BLOCKED' },
        { title: 'Completed', value: count('COMPLETED'), to: '/process?status=COMPLETED' },
      ] : []}
    />
  );
};
