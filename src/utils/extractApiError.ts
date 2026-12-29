import type { OpenComponent } from '../types';

export interface ApiError {
  code?: string;
  message: string;
  status?: number;
  /** `fields`: what is wrong, by field, in words for the person who typed it. */
  details?: { fields?: Record<string, string>; open?: OpenComponent[] };
}

export function extractApiError(err: unknown): ApiError {
  const e = err as {
    message?: string;
    response?: { status?: number; data?: { message?: string; code?: string; details?: ApiError['details'] } };
  } | null;
  return {
    code: e?.response?.data?.code,
    message: e?.response?.data?.message || e?.message || 'Something went wrong.',
    status: e?.response?.status,
    details: e?.response?.data?.details,
  };
}
