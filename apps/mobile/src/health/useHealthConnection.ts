import { UserId } from '@compound/contracts';
import { createContext, useContext, useEffect, useRef, useState } from 'react';

import { useAuthClient } from '../auth/AuthClientContext.tsx';
import type { SessionUser } from '../auth/signedInSession.ts';
import { confirmConnect } from './confirmConnect.ts';
import { deviceHealth } from './deviceHealthSync.ts';

export const HealthDeviceContext = createContext(deviceHealth);

export type HealthConnection =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'ready'; connected: boolean; lastSyncedAt: number | null };

export type PermissionCheck = 'idle' | 'asking' | 'failed';

/** The signed-in person's Apple Health connection. Opening a screen that shows it also syncs. */
export function useHealthConnection(user: SessionUser | null) {
  const { sync, syncStatus, openHealthApp } = useContext(HealthDeviceContext)();
  const authClient = useAuthClient();
  const userId = UserId.safeParse(user?.id).data ?? null;
  const signedInAs = useRef(userId);
  const [localConnection, setLocalConnection] = useState<HealthConnection>({ kind: 'loading' });
  const [serverSyncedAt, setServerSyncedAt] = useState<number | null>(null);
  const [permissionCheck, setPermissionCheck] = useState<PermissionCheck>('idle');

  signedInAs.current = userId;

  useEffect(() => {
    if (!sync.available || userId === null) {
      return;
    }

    let current = true;

    async function refresh(id: UserId) {
      const connection = await sync.connectionOf(id);

      if (current) {
        setLocalConnection({
          kind: 'ready',
          connected: connection !== null,
          lastSyncedAt: connection?.lastSyncedAt ?? null,
        });
      }
    }

    const update = () => {
      refresh(userId).catch((error) => console.error('Apple Health status not read', error));
    };

    const unsubscribe = sync.subscribe(update);

    update();
    sync.kick();

    return () => {
      current = false;
      unsubscribe();
    };
  }, [sync, userId]);

  // The server also knows of syncs from before the app was last installed.
  useEffect(() => {
    if (!sync.available || userId === null) {
      return;
    }

    let current = true;

    authClient
      .getCookie()
      .then(syncStatus)
      .then(
        ({ lastSyncedAt }) => current && setServerSyncedAt(lastSyncedAt),
        () => {},
      );

    return () => {
      current = false;
    };
  }, [sync, syncStatus, authClient, userId]);

  async function checkPermissions() {
    if (user === null || userId === null || permissionCheck === 'asking') {
      return;
    }

    setPermissionCheck('asking');

    try {
      if ((await sync.connectionOf(userId)) === null) {
        const replaces = await sync.syncsToSomeoneElse(userId);

        if (await confirmConnect({ user, replaces })) {
          await sync.connect(userId, () => signedInAs.current === userId);
        }
      } else if ((await sync.checkAccess()) === 'already-asked') {
        await openHealthApp();
      }

      setPermissionCheck('idle');
    } catch {
      setPermissionCheck('failed');
    }
  }

  return {
    state: connectionShown(sync.available, localConnection, serverSyncedAt),
    permissionCheck,
    checkPermissions,
  };
}

function connectionShown(
  available: boolean,
  localConnection: HealthConnection,
  serverSyncedAt: number | null,
): HealthConnection {
  if (!available) {
    return { kind: 'unavailable' };
  }

  if (localConnection.kind !== 'ready') {
    return localConnection;
  }

  const latest = Math.max(localConnection.lastSyncedAt ?? 0, serverSyncedAt ?? 0);

  return { ...localConnection, lastSyncedAt: latest === 0 ? null : latest };
}
