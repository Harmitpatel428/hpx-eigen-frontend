import { useQuery } from '@tanstack/react-query';
import { get } from '../auth/services/api';

/** GET /dashboard/metrics, for Overview and Pipeline — requires opportunity:view. null means "nothing closed yet", never 0. */
export interface SalesMetrics {
  pipelineValue: number;
  activeDeals: number;
  dealsWithoutValue: number;
  wonCount: number;
  /** Expected value of the won deals; wonWithoutValue of them have none entered. */
  wonValue: number;
  wonWithoutValue: number;
  lostCount: number;
  winRate: number | null;
  avgVelocityDays: number | null;
  currency: string;
  pipelineByStage: { stage: string; count: number; value: number; avgDaysInStage: number }[];
}

export function useDashboardMetrics() {
  return useQuery({
    queryKey: ['dashboard', 'metrics'],
    queryFn: () => get<SalesMetrics>('/api/v1/dashboard/metrics'),
    staleTime: 0, // a lead edited elsewhere shows as soon as the page opens again
  });
}
