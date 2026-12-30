import { act, renderHook } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { useDeviceCheck } from './useDeviceCheck.ts';

function renderCheck(check: () => Promise<string>) {
  return renderHook(() => useDeviceCheck({ name: 'test error', running: 'sending', check }));
}

let announcements: string[];

beforeEach(() => {
  announcements = [];

  jest
    .spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions')
    .mockImplementation((announcement) => void announcements.push(announcement));
});

test('a screen reader hears the result once the check finishes, and not before', async () => {
  const answer = Promise.withResolvers<string>();

  const { result } = await renderCheck(() => answer.promise);

  await act(() => void result.current.run());

  expect(result.current.line).toBe('test error: sending');
  expect(announcements).toEqual([]);

  await act(() => answer.resolve('event 1'));

  expect(announcements).toEqual(['test error: event 1']);
});

test('an older run that finishes last neither replaces nor talks over the newer result', async () => {
  const older = Promise.withResolvers<string>();
  const newer = Promise.withResolvers<string>();
  const answers = [older.promise, newer.promise];

  const { result } = await renderCheck(() => answers.shift() ?? Promise.reject(new Error('none')));

  await act(() => void result.current.run());
  await act(() => void result.current.run());
  await act(() => newer.resolve('event 2'));
  await act(() => older.resolve('event 1'));

  expect(result.current.line).toBe('test error: event 2');
  expect(announcements).toEqual(['test error: event 2']);
});

test('a check that throws shows why instead of staying on sending', async () => {
  const { result } = await renderCheck(() => Promise.reject(new Error('disk is full')));

  await act(() => result.current.run());

  expect(result.current.line).toBe('test error: failed: disk is full');
});
