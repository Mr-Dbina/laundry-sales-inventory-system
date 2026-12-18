import { useQuery } from '@tanstack/react-query';
import type { PermissionKey } from '../../shared/permissions';
import { api, ApiError, qk, type User } from './api';

export function useMe() {
  return useQuery({
    queryKey: qk.me,
    queryFn: async () => {
      try {
        return (await api<{ user: User }>('GET', '/auth/me')).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
  });
}

/** Owner has every permission (SEC-3); staff need the key. */
export const can = (user: User | null | undefined, key: PermissionKey) => !!user?.permissions[key];
export const isOwner = (user: User | null | undefined) => user?.role === 'owner';
export const homePath = (user: User) => (can(user, 'analytics.view') ? '/dashboard' : '/orders');

const SHOP_KEY = 'lt-shop-name';
export const cachedShopName = () => localStorage.getItem(SHOP_KEY) || 'LaundryTrack';
export const cacheShopName = (name: string | null) => {
  if (name) localStorage.setItem(SHOP_KEY, name);
};
