import { QueryClient, useQuery } from '@tanstack/react-query';
import type { Settings } from '@shared/settings';
import type { PublicEvent, SessionResponse, Stats } from '@shared/types';
import { api, ApiError } from './api';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: true,
    },
  },
});

export const useSession = () =>
  useQuery({ queryKey: ['session'], queryFn: () => api.get<SessionResponse>('/auth/session'), staleTime: 60_000 });

export const usePublicEvent = () =>
  useQuery({ queryKey: ['public-event'], queryFn: () => api.get<PublicEvent>('/public/event'), staleTime: 60_000 });

export const useSettings = (enabled = true) =>
  useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/admin/settings'), enabled });

export const useStats = () =>
  useQuery({
    queryKey: ['stats'],
    queryFn: () => api.get<Stats>('/admin/stats'),
    // Pauses automatically while the tab is hidden, which keeps D1 reads low
    // (see docs/architecture.md for the read budget).
    refetchInterval: 60_000,
  });
