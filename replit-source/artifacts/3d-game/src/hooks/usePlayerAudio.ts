import { useCallback, useEffect, useRef, useState } from 'react';

type Source = { kind: 'none' } | { kind: 'file'; name: string; url: string };

export function usePlayerAudio() {
  const [source, setSource] = useState<Source>({ kind: 'none' });
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sourceRef = useRef(source);
  sourceRef.current = source;

  const stop = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlaying(false);
    setPaused(false);
    setPlayhead(0);
    setError(null);
  }, []);

  const play = useCallback(async () => {
    setError(null);
    const current = sourceRef.current;
    if (current.kind === 'none') {
      setError('音源を選択してください。端末の音源または音楽サービスを利用できます。');
      return false;
    }

    if (paused) {
      try {
        const player = audioRef.current;
        if (!player) throw new Error('Paused audio player is unavailable');
        await player.play();
        setPaused(false);
        setPlaying(true);
        return true;
      } catch {
        setError('音源を再開できませんでした。もう一度お試しください。');
        return false;
      }
    }

    setPlayhead(0);
    setDuration(0);
    const player = new Audio(current.url);
    player.loop = true;
    player.preload = 'auto';
    player.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(player.duration) && player.duration > 0) {
        setDuration(player.duration);
      }
    }, { once: true });
    audioRef.current = player;
    try {
      await player.play();
      setPaused(false);
      setPlaying(true);
      return true;
    } catch {
      setPlaying(false);
      setError('音源を再生できませんでした。別の音声ファイルをお試しください。');
      return false;
    }
  }, [paused]);

  const pause = useCallback(async () => {
    if (!playing || sourceRef.current.kind !== 'file') return false;
    audioRef.current?.pause();
    setPlaying(false);
    setPaused(true);
    return true;
  }, [playing]);

  const replaceWithFile = useCallback((file: File) => {
    stop();
    if (sourceRef.current.kind === 'file') URL.revokeObjectURL(sourceRef.current.url);
    const nextSource: Source = { kind: 'file', name: file.name, url: URL.createObjectURL(file) };
    sourceRef.current = nextSource;
    setSource(nextSource);
    setPlayhead(0);
    setDuration(0);
  }, [stop]);

  useEffect(() => {
    if (!playing) return;
    const tick = window.setInterval(() => {
      const player = audioRef.current;
      if (player) setPlayhead(player.currentTime);
    }, 200);
    return () => window.clearInterval(tick);
  }, [playing, source.kind]);

  useEffect(() => () => {
    audioRef.current?.pause();
    if (sourceRef.current.kind === 'file') URL.revokeObjectURL(sourceRef.current.url);
  }, []);

  return { source, playing, paused, playhead, duration, error, play, pause, stop, replaceWithFile };
}
