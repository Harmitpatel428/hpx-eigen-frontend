import { useQuery } from '@tanstack/react-query';
import { get } from '../auth/services/api';
import type { JourneyData } from '../domain/timetable';

/** Where each client stood over the last 90 days. Needs lead:view, doc:view or process:view, and holds only what those allow. */
export const useJourneys = (enabled: boolean) => useQuery({
  queryKey: ['dashboard', 'journeys'], queryFn: () => get<JourneyData>('/api/v1/dashboard/journeys'), enabled,
  staleTime: 0, // a client moved elsewhere has moved here as soon as the page opens again
});
