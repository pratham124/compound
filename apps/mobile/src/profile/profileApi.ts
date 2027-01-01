import { Profile, type TimeZone, type Units } from '@compound/contracts';

import { sendRequest, type ServerConnection, type ServerRequest } from '../api/request.ts';

export type ProfileRequest = Omit<ServerConnection, 'signal'>;

async function requestProfile(connection: ProfileRequest, request: ServerRequest) {
  const answer = await sendRequest(connection, request);

  if (answer.kind === 'failure') {
    throw new Error(`The server answered ${answer.status}`);
  }

  return Profile.parse(answer.body);
}

/** The server creates the profile on first ask, using this phone's time zone. */
export async function fetchProfile({
  timeZone,
  ...connection
}: ProfileRequest & { timeZone: TimeZone | undefined }) {
  return requestProfile(connection, {
    path: '/me/profile',
    query: timeZone === undefined ? {} : { timeZone },
  });
}

export async function saveUnits({ units, ...connection }: ProfileRequest & { units: Units }) {
  return requestProfile(connection, { path: '/me/profile', method: 'PUT', body: { units } });
}
