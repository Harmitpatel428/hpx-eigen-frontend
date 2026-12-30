import { api } from './api';
import type { StatusStage } from '../types';

/** The firm's lists of component statuses. Every write answers with the whole setup, as reading does. */
export interface SetupStatus { id: string; stage: StatusStage; name: string; displayOrder: number; autoNextId: string | null; startsNextCycle: boolean; finishes: boolean; archived: boolean }
export interface StatusList { id: string; name: string; isDefault: boolean; statuses: SetupStatus[] }
export interface ListUse { id: string; name: string; policyName: string; /** null: the default list */ listId: string | null; inWork: number; withStatus: number; /** Off, or of an archived case type. */ off?: true }
export interface StatusSetup { lists: StatusList[]; components: ListUse[] }
export type StatusInput = Pick<SetupStatus, 'name' | 'stage' | 'autoNextId' | 'startsNextCycle' | 'finishes'>;

const base = '/api/v1/component-statuses';
const setup = async (p: Promise<{ data: { data: StatusSetup } }>) => (await p).data.data;
export const statusListsKey = ['status-lists'] as const;
export const statusListsService = {
  get: () => setup(api.get(base)),
  createList: (name: string) => setup(api.post(`${base}/lists`, { name })),
  updateList: (id: string, change: { name: string } | { isDefault: true } | { archived: true }) => setup(api.patch(`${base}/lists/${id}`, change)),
  order: (id: string, ids: string[]) => setup(api.put(`${base}/lists/${id}/order`, { ids })),
  addStatus: (listId: string, s: StatusInput) => setup(api.post(`${base}/lists/${listId}/statuses`, s)),
  updateStatus: (listId: string, id: string, s: StatusInput | { archived: boolean }) => setup(api.patch(`${base}/lists/${listId}/statuses/${id}`, s)),
  useList: (componentId: string, listId: string | null) => setup(api.put(`${base}/components/${componentId}/list`, { listId })),
};
