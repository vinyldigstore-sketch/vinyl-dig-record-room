import { useCallback, useEffect, useState } from 'react';
import type { Album } from '../data/albums';
import {
  readUserRecordsForSession,
  type UserRecordReadFailureCode,
} from '../lib/user-record-reader';

export type UserRecordsState = Readonly<{
  userId: string | null;
  status: 'idle' | 'loading' | 'success' | UserRecordReadFailureCode;
  albums: Album[];
  message?: string;
  warning?: string;
}>;

const IDLE_STATE: UserRecordsState = {
  userId: null,
  status: 'idle',
  albums: [],
};

export function useUserRecords(userId: string | null): UserRecordsState & { refresh: () => void } {
  const [state, setState] = useState<UserRecordsState>(IDLE_STATE);
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => {
    setRefreshKey((current) => current + 1);
  }, []);

  useEffect(() => {
    if (!userId) {
      setState(IDLE_STATE);
      return;
    }

    const controller = new AbortController();
    let active = true;
    setState((current) => ({
      userId,
      status: 'loading',
      albums: current.userId === userId ? current.albums : [],
      ...(current.userId === userId && current.warning ? { warning: current.warning } : {}),
    }));

    void readUserRecordsForSession(userId, controller.signal).then((result) => {
      if (!active) return;
      if (result.status === 'success') {
        setState({
          userId,
          status: 'success',
          albums: result.albums,
          ...(result.warning ? { warning: result.warning } : {}),
        });
      } else {
        setState((current) => ({
          userId,
          status: result.status,
          albums: current.userId === userId ? current.albums : [],
          message: result.message,
          ...(current.userId === userId && current.warning ? { warning: current.warning } : {}),
        }));
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [userId, refreshKey]);

  useEffect(() => {
    if (!userId) return;

    let lastRefreshAt = Date.now();
    const refreshIfVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastRefreshAt < 5_000) return;
      lastRefreshAt = now;
      setRefreshKey((current) => current + 1);
    };
    const intervalId = window.setInterval(refreshIfVisible, 30_000);
    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', refreshIfVisible);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshIfVisible);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [userId]);

  if (!userId) return { ...IDLE_STATE, refresh };
  if (state.userId !== userId) return { userId, status: 'loading', albums: [], refresh };
  return { ...state, refresh };
}
