import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { get } from '../auth/services/api';
import { tokenStorage } from '../auth/storage/tokenStorage';
import { authEventBus, AUTH_EVENTS } from '../auth/events/authEvents';

export type DepartmentType = 'SALES' | 'PROCESS' | 'DOCUMENTATION';

export interface Department {
  id: string;
  type: DepartmentType;
  name: string;
}

interface DepartmentContextType {
  activeDepartment: Department | null;
  departments: Department[];
  isLoading: boolean;
  error: Error | null;
  switchDepartment: (deptId: string) => void;
  isReady: boolean;
}

const DepartmentContext = createContext<DepartmentContextType | undefined>(undefined);
const STORAGE_KEY = 'hpx:active-department';

function isAuthenticated(): boolean {
  if (typeof window === 'undefined') return false;
  return !!tokenStorage.get()?.accessToken;
}

export function DepartmentProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const hasAuth = isAuthenticated();

  const [activeDepartmentId, setActiveDepartmentId] = useState<string | null>(() => {
    return localStorage.getItem(STORAGE_KEY);
  });

  const {
    data: departments,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['auth', 'me', 'departments'],
    queryFn: async () => {
      return get<Department[]>('/api/v1/auth/me/departments');
    },
    enabled: hasAuth,
    retry: (failureCount, err: any) => {
      if (err?.response?.status === 401) return false;
      if (err?.response?.status === 404) return false;
      return failureCount < 2;
    },
    staleTime: 1000 * 60 * 10,
    gcTime: 1000 * 60 * 30,
  });

  const activeDepartment = departments?.find(d => d.id === activeDepartmentId) 
    ?? departments?.[0] 
    ?? null;

  const switchDepartment = useCallback((deptId: string) => {
    if (deptId === activeDepartmentId) return;
    
    setActiveDepartmentId(deptId);
    try { localStorage.setItem(STORAGE_KEY, deptId); } catch {}
    
    const invalidateKeys = [
      'dashboard', 'leads', 'contacts', 'opportunities',
      'activities', 'invoices', 'payments', 'process-tasks', 'documents'
    ];
    invalidateKeys.forEach(key => {
      queryClient.invalidateQueries({ queryKey: [key] });
    });
    
    navigate('/overview', { replace: true });
  }, [activeDepartmentId, queryClient, navigate]);

  useEffect(() => {
    // On logout, cancel + drop everything fetched or waiting to be saved, so nothing retries post-logout.
    const unsubscribe = authEventBus.subscribe(AUTH_EVENTS.LOGOUT, () => {
      queryClient.cancelQueries();
      queryClient.clear();
    });
    return unsubscribe;
  }, [queryClient]);

  useEffect(() => {
    // Heal the stored ID when it's missing OR no longer valid for this
    // account (e.g., department deleted, or a stale value from a previous
    // login that predates the auth-transition cleanup in AuthContext).
    if (departments?.length && (!activeDepartmentId || !departments.some(d => d.id === activeDepartmentId))) {
      setActiveDepartmentId(departments[0].id);
      try { localStorage.setItem(STORAGE_KEY, departments[0].id); } catch {}
    }
  }, [departments, activeDepartmentId]);

  return (
    <DepartmentContext.Provider
      value={{
        activeDepartment,
        departments: departments ?? [],
        isLoading,
        error: error as Error | null,
        switchDepartment,
        isReady: !isLoading && (!!departments || !hasAuth),
      }}
    >
      {children}
    </DepartmentContext.Provider>
  );
}

export const useDepartment = () => {
  const ctx = useContext(DepartmentContext);
  if (!ctx) throw new Error('useDepartment must be used within DepartmentProvider');
  return ctx;
};
