import { useSignedInSession } from '../../src/auth/useSignedInSession.ts';
import { AppleHealthSettings } from '../../src/health/AppleHealthSettings.tsx';
import { useHealthConnection } from '../../src/health/useHealthConnection.ts';

export default function AppleHealthScreen() {
  const { session } = useSignedInSession();
  const { state, permissionCheck, checkPermissions } = useHealthConnection(session?.user ?? null);

  return (
    <AppleHealthSettings
      health={state}
      permissionCheck={permissionCheck}
      onCheckPermissions={() => void checkPermissions()}
    />
  );
}
