import { useMemo } from 'react';
import { readMusicLinksForRecord } from '../lib/music-service-links';

export function useMusicServiceLinks(recordId: string) {
  const entries = useMemo(
    () => readMusicLinksForRecord(recordId),
    [recordId],
  );

  return { entries };
}
