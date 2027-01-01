import { Alert } from 'react-native';

import { isAppleRelay } from '../auth/signIn.ts';
import type { SessionUser } from '../auth/signedInSession.ts';

function accountName({ name, email }: SessionUser) {
  if (!isAppleRelay(email)) {
    return email;
  }

  return name.trim() === ''
    ? "the account you're signed in to with Apple"
    : `${name}'s account, signed in with Apple`;
}

/** Asks before this phone's health data goes to an account, naming the account. Resolves to whether they agreed. */
export function confirmConnect({
  user,
  replaces,
}: {
  user: SessionUser;
  /** This phone syncs to someone else, who will stop getting its data. */
  replaces: boolean;
}): Promise<boolean> {
  const sends = `Compound will copy the last 90 days of sleep, hourly steps, resting heart rate and HRV from this iPhone to ${accountName(user)}, and anything new after that.`;

  const message = replaces
    ? `${sends} This iPhone will stop syncing to the account it syncs to now.`
    : sends;

  return new Promise((resolve) => {
    Alert.alert('Sync Apple Health to this account?', message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Sync', onPress: () => resolve(true) },
    ]);
  });
}
