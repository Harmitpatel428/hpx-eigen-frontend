import type { ComponentProcessStatus } from '../../types';

export const COMPONENT_STATUS: Record<ComponentProcessStatus, { label: string; bg: string; color: string }> = {
  NOT_STARTED: { label: 'Not started', bg: 'var(--color-neutral-tint)', color: 'var(--text-secondary)' },
  IN_PROGRESS: { label: 'In progress', bg: 'var(--color-info-tint)', color: 'var(--color-info)' },
  COMPLETED: { label: 'Completed', bg: 'var(--color-success-tint)', color: 'var(--color-success)' },
};
