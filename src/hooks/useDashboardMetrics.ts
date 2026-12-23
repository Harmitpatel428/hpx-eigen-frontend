import { useQuery } from '@tanstack/react-query';
import { get } from '../auth/services/api';

/** GET /dashboard/metrics — requires opportunity:view. null means "nothing closed yet", never 0. */
export interface SalesMetrics {
  pipelineValue: number;
  activeDeals: number;
  dealsWithoutValue: number;
  wonCount: number;
  lostCount: number;
  winRate: number | null;
  avgVelocityDays: number | null;
  currency: string;
  pipelineByStage: { stage: string; count: number; value: number }[];
}

export function useDashboardMetrics() {
  return useQuery({
    queryKey: ['dashboard', 'metrics'],
    queryFn: () => get<SalesMetrics>('/api/v1/dashboard/metrics'),
    staleTime: 0, // a lead edited elsewhere shows as soon as Overview opens again
  });
}
