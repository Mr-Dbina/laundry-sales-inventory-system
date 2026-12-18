import type { Permissions } from '../shared/permissions.js';

export type SessionUser = {
  id: number;
  username: string;
  displayName: string;
  role: 'owner' | 'staff';
  permissions: Permissions;
};

export type AppEnv = {
  Variables: { user: SessionUser | null; sessionId: string | null };
};
