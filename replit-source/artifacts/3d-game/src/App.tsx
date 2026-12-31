import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MusicServicePanel from './components/MusicServicePanel';
import RecordDetailHeader from './components/RecordDetailHeader';
import type { RecordRoomPhase, RecordRoomTransition } from './components/RecordRoom';
import type { SpotifyPlaybackUpdate } from './components/SpotifyIframeApiEnhancement';
import SupabaseAuthPanel from './components/SupabaseAuthPanel';
import type { Album } from './data/albums';
import { WEEKLY_SIX_VOL04_TITLE } from './data/weekly-six-vol04';
import { usePlayerAudio } from './hooks/usePlayerAudio';
import { useArticleSpotifyCollection } from './hooks/useArticleSpotifyCollection';
import { useMusicServiceLinks } from './hooks/useMusicServiceLinks';
import { usePersonalRecordSpotifyLinks } from './hooks/usePersonalRecordSpotifyLinks';
import { usePublishedRecords } from './hooks/usePublishedRecords';
import { useSpotifyPlayback } from './hooks/useSpotifyPlayback';
import { useUserRecords } from './hooks/useUserRecords';
import { parseMusicServiceLink, type MusicServiceKey } from './lib/music-service-links';
import { readPersonalArticleReferences } from './lib/personal-article-references';
import { getRequiredSpotifyAlbum } from './lib/required-spotify-albums';
import { stopSpotifyEmbeds } from './lib/spotify-embed-controls';

const RecordRoom = lazy(() => import('./components/RecordRoom'));

type AuthUiState = 'checking' | 'signed_in' | 'signed_out' | 'unavailable';
type PlaybackStopOutcome = Readonly<{ success: boolean; message: string }>;

const stepNames = ['レコードを選ぶ', 'ジャケットを手に取る', '盤を取り出す', 'ターンテーブルに置く', '針を落とす'];
const transitionTargets: Record<RecordRoomTransition, RecordRoomPhase> = {
  'taking-sleeve': 'sleeve',
  'extracting-vinyl': 'vinyl',
  'placing-vinyl': 'platter',
};
const transitionLabels: Record<RecordRoomTransition, string> = {
  'taking-sleeve': 'ジャケットを手元に移動中…',
  'extracting-vinyl': '盤をゆっくり取り出しています…',
  'placing-vinyl': '盤をターンテーブルへ運んでいます…',
};
const GENRE_FILTERS = [
  'ALL',
  'HIP-HOP',
  'R&B',
  'SOUL',
  'FUNK',
  'JAZZ',
  'DISCO',
  'CITY POP',
  'NEO SOUL',
  'ROCK',
] as const;
type GenreFilter = (typeof GENRE_FILTERS)[number];

function matchingGenres(genre: string | null | undefined): GenreFilter[] {
  if (!genre?.trim()) return [];
  const aliases: Record<string, GenreFilter> = {
    'HIP HOP': 'HIP-HOP',
    'HIP-HOP': 'HIP-HOP',
    HIPHOP: 'HIP-HOP',
    'R&B': 'R&B',
    RNB: 'R&B',
    SOUL: 'SOUL',
    FUNK: 'FUNK',
    JAZZ: 'JAZZ',
    DISCO: 'DISCO',
    'CITY POP': 'CITY POP',
    CITYPOP: 'CITY POP',
    'NEO SOUL': 'NEO SOUL',
    'NEO-SOUL': 'NEO SOUL',
    ROCK: 'ROCK',
  };
  return [...new Set(
    genre
      .normalize('NFKC')
      .split(/[\/,;|]+/)
      .map((part) => part.trim().toLocaleUpperCase().replace(/[‐‑‒–—]/g, '-').replace(/\s+/g, ' '))
      .map((part) => aliases[part])
      .filter((value): value is GenreFilter => value !== undefined),
  )];
}

const EMPTY_ALBUM: Album = {
  id: '',
  title: '',
  artist: '',
  year: '—',
  side: '',
  color: '#463629',
  accent: '#72583d',
  note: '',
};

function formatTime(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safeSeconds / 60).toString().padStart(2, '0')}:${(safeSeconds % 60).toString().padStart(2, '0')}`;
}

function App() {
  const [authenticatedUserId, setAuthenticatedUserId] = useState<string | null>(null);
  const [authUiState, setAuthUiState] = useState<AuthUiState>('checking');
  const [personalArticleReferences, setPersonalArticleReferences] = useState(
    () => readPersonalArticleReferences(),
  );
  const collection = useUserRecords(authenticatedUserId);
  const publishedRecords = usePublishedRecords();
  const collectionLoaded = authenticatedUserId !== null &&
    collection.userId === authenticatedUserId &&
    collection.status === 'success';
  const collectionAlbums = useMemo(
    () => collection.albums.map((album) => {
      if (album.articleUrl && album.articleSlug) return album;
      const localReference = personalArticleReferences[album.id];
      return localReference && album.collectionRecordKind === 'personal'
        ? {
            ...album,
            articleUrl: localReference.articleUrl,
            articleSlug: localReference.articleSlug,
          }
        : album;
    }),
    [collection.albums, personalArticleReferences],
  );
  const shelfAlbums = useMemo(() => {
    const byId = new Map<string, Album>();
    for (const album of publishedRecords.albums) byId.set(album.id, album);
    for (const album of collectionAlbums) {
      if (!byId.has(album.id)) byId.set(album.id, album);
    }
    return [...byId.values()];
  }, [publishedRecords.albums, collectionAlbums]);
  const sceneAlbums = shelfAlbums;
  const collectionEmpty = publishedRecords.status === 'success' &&
    sceneAlbums.length === 0 &&
    (authUiState !== 'signed_in' || collectionLoaded);
  const [phase, setPhase] = useState<RecordRoomPhase>('choose');
  const [activeGenre, setActiveGenre] = useState<GenreFilter>('ALL');
  const [turntableNeedleDown, setTurntableNeedleDown] = useState(false);
  const [turntableStopped, setTurntableStopped] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [homeIsResetting, setHomeIsResetting] = useState(false);
  const [homeStopNotice, setHomeStopNotice] = useState<string | null>(null);
  const [showPlaybackGuidance, setShowPlaybackGuidance] = useState(false);
  const musicService: MusicServiceKey = 'spotify';
  const [selectedSpotifyAlbumTrack, setSelectedSpotifyAlbumTrack] = useState<{
    recordId: string;
    albumUri: string;
    trackUri: string;
  } | null>(null);
  const [activeMusicEmbed, setActiveMusicEmbed] = useState<{
    recordId: string;
    service: MusicServiceKey;
  } | null>(null);
  const [spotifyEmbedPlayback, setSpotifyEmbedPlayback] = useState<SpotifyPlaybackUpdate | null>(null);
  const [stopFeedback, setStopFeedback] = useState<string | null>(null);
  const spotifyPlayback = useSpotifyPlayback();
  const { source, playing, paused, playhead, duration, error, play, pause, stop, replaceWithFile } = usePlayerAudio();
  const selected = useMemo(
    () => sceneAlbums.find((album) => album.id === selectedId) ?? sceneAlbums[0] ?? EMPTY_ALBUM,
    [sceneAlbums, selectedId],
  );
  const filteredShelfAlbums = useMemo(() => {
    if (activeGenre === 'ALL') return shelfAlbums;
    return shelfAlbums.filter((album) => matchingGenres(album.genre).includes(activeGenre));
  }, [activeGenre, shelfAlbums]);
  const filteredSceneAlbums = useMemo(() => {
    if (activeGenre === 'ALL') return sceneAlbums;
    return sceneAlbums.filter((album) => matchingGenres(album.genre).includes(activeGenre));
  }, [activeGenre, sceneAlbums]);
  const selectableAlbumIds = useMemo(
    () => new Set(filteredSceneAlbums.map((album) => album.id)),
    [filteredSceneAlbums],
  );
  const roomAlbums = useMemo(() => {
    if (
      !selected.id ||
      filteredSceneAlbums.some((album) => album.id === selected.id)
    ) return filteredSceneAlbums;
    return [selected, ...filteredSceneAlbums];
  }, [filteredSceneAlbums, selected]);
  const musicLinks = useMusicServiceLinks(selected.id);
  const articleDiscovery = useArticleSpotifyCollection(sceneAlbums);
  const personalSpotifyLinks = usePersonalRecordSpotifyLinks(authenticatedUserId, collectionAlbums);
  useEffect(() => {
    if (authUiState !== 'signed_in' || !authenticatedUserId) return;
    for (const album of collectionAlbums) {
      if (album.collectionRecordKind !== 'personal') continue;
      const articleState = articleDiscovery.byRecordId[album.id];
      if (articleState?.status !== 'success' || !articleState.selectedCandidate) continue;
      void personalSpotifyLinks.saveFromArticle(album, articleState.selectedCandidate);
    }
  }, [
    articleDiscovery.byRecordId,
    authUiState,
    authenticatedUserId,
    collectionAlbums,
    personalSpotifyLinks.saveFromArticle,
  ]);
  const selectedArticleState = articleDiscovery.byRecordId[selected.id] ?? {
    recordId: selected.id,
    status: selected.source === 'collection' ? 'loading' as const : 'idle' as const,
    candidates: [],
    selectedCandidate: null,
    message: null,
  };
  const articleSpotify = {
    ...selectedArticleState,
    selectCandidate: (shareUrl: string) => articleDiscovery.selectCandidate(selected.id, shareUrl),
    refresh: () => articleDiscovery.refresh(selected.id),
  };
  const requiredSpotifyAlbum = getRequiredSpotifyAlbum(selected);
  const requiredArticleCandidate = requiredSpotifyAlbum &&
    articleSpotify.selectedCandidate?.spotifyUri === requiredSpotifyAlbum.spotifyUri
    ? articleSpotify.selectedCandidate
    : null;
  const savedPersonalSpotifyEntry = personalSpotifyLinks.linksByRecord[selected.id] ?? null;
  const catalogSpotifyEntry = selected.spotifyId && selected.spotifyType
    ? (() => {
        const parsed = parseMusicServiceLink(
          'spotify',
          `https://open.spotify.com/${selected.spotifyType}/${selected.spotifyId}`,
          selected.title,
        );
        return parsed.ok ? parsed.link : null;
      })()
    : null;
  const spotifyEntry = requiredSpotifyAlbum
    ? requiredArticleCandidate
    : articleSpotify.selectedCandidate ??
      savedPersonalSpotifyEntry ??
      catalogSpotifyEntry ??
      musicLinks.entries.spotify;
  const spotifyEntrySource = requiredSpotifyAlbum
    ? requiredArticleCandidate ? 'article' : null
    : articleSpotify.selectedCandidate
      ? 'article'
      : savedPersonalSpotifyEntry
        ? 'supabase'
        : catalogSpotifyEntry
          ? 'catalog'
          : musicLinks.entries.spotify
            ? 'saved'
            : null;
  const musicEntries = { ...musicLinks.entries, spotify: spotifyEntry };
  const spotifyAlbumUri = spotifyEntry?.spotifyEntityType === 'album'
    ? spotifyEntry.spotifyUri ?? null
    : null;
  const selectedSpotifyTrackUri = spotifyEntry?.spotifyEntityType === 'track'
    ? spotifyEntry.spotifyUri ?? null
    : spotifyAlbumUri &&
        selectedSpotifyAlbumTrack?.recordId === selected.id &&
        selectedSpotifyAlbumTrack.albumUri === spotifyAlbumUri
      ? selectedSpotifyAlbumTrack.trackUri
      : null;
  const musicEmbedIsActive = activeMusicEmbed?.recordId === selected.id &&
    activeMusicEmbed.service === musicService;
  const spotifySdkIsPlaying = !!spotifyPlayback.playback && !spotifyPlayback.playback.paused;
  const spotifyEmbedIsPlaying = activeMusicEmbed?.service === 'spotify' &&
    typeof spotifyEmbedPlayback?.playingURI === 'string' &&
    spotifyEmbedPlayback.playingURI.length > 0 &&
    spotifyEmbedPlayback.isPaused === false &&
    spotifyEmbedPlayback.isBuffering !== true;
  const musicPlaying = playing || spotifySdkIsPlaying || spotifyEmbedIsPlaying;
  const musicPaused = !musicPlaying && (
    paused ||
    !!spotifyPlayback.playback?.paused ||
    (activeMusicEmbed?.service === 'spotify' &&
      !!spotifyEmbedPlayback?.playingURI &&
      spotifyEmbedPlayback.isPaused === true)
  );
  useEffect(() => {
    if (musicPlaying) setTurntableStopped(false);
  }, [musicPlaying]);
  const stopAllPlayback = useCallback(async (forceSpotifySdkStop = false): Promise<PlaybackStopOutcome> => {
    if (
      spotifyPlayback.playback ||
      activeMusicEmbed?.service === 'spotify' ||
      (forceSpotifySdkStop && spotifyPlayback.sdkStatus === 'ready')
    ) {
      setTurntableStopped(true);
    }
    const localAudioLoaded = source.kind === 'file';
    if (playing || paused || localAudioLoaded) stop();

    let sdkStopResult: boolean | null = null;
    if (spotifyPlayback.playback || (forceSpotifySdkStop && spotifyPlayback.sdkStatus === 'ready')) {
      sdkStopResult = await spotifyPlayback.stop();
    }

    let embedStopResult: Awaited<ReturnType<typeof stopSpotifyEmbeds>> | null = null;
    if (activeMusicEmbed?.service === 'spotify') {
      embedStopResult = await stopSpotifyEmbeds();
    }

    if (phase === 'playing' || phase === 'paused') setPhase('platter');

    const feedback = embedStopResult === 'unavailable'
        ? 'Spotify公式プレーヤーはアプリから停止できません。プレーヤー内で停止してください。'
        : embedStopResult === 'failed'
          ? 'Spotify公式プレーヤーへ停止を送れませんでした。プレーヤー内で停止してください。'
          : sdkStopResult === false
            ? 'Spotifyの停止を確認できません。接続状態を確認してください。'
            : embedStopResult === 'requested'
              ? 'Spotifyに停止と先頭への移動を指示しました。再生状態の更新を待っています。'
              : localAudioLoaded
                ? 'ローカル音源を停止し、再生位置を先頭に戻しました。'
                : '再生中の音源はありません。';
    const success = embedStopResult !== 'unavailable' &&
      embedStopResult !== 'failed' &&
      sdkStopResult !== false;
    setStopFeedback(feedback);
    return { success, message: feedback };
  }, [
    activeMusicEmbed?.service,
    paused,
    phase,
    playing,
    source.kind,
    spotifyPlayback.playback,
    spotifyPlayback.sdkStatus,
    spotifyPlayback.stop,
    stop,
  ]);
  const handleSpotifyEmbedPlaybackUpdate = useCallback((update: SpotifyPlaybackUpdate | null) => {
    setSpotifyEmbedPlayback(update);
    if (update?.isPaused === true && typeof update.position === 'number' && update.position <= 500) {
      setStopFeedback((current) =>
        current?.startsWith('Spotifyに停止と先頭への移動を指示しました')
          ? 'Spotify公式プレーヤーを停止しました。'
          : current,
      );
    }
  }, []);
  const toggleNeedle = useCallback(() => {
    setTurntableNeedleDown((current) => !current);
  }, []);
  const playbackComplete = phase === 'playing' || phase === 'paused';
  const activeStep: number = {
    choose: 0,
    selected: 1,
    'taking-sleeve': 1,
    sleeve: 2,
    'extracting-vinyl': 2,
    vinyl: 3,
    'placing-vinyl': 3,
    platter: 4,
    playing: 5,
    paused: 5,
  }[phase];
  const isTransitioning = phase === 'taking-sleeve' || phase === 'extracting-vinyl' || phase === 'placing-vinyl';
  const currentStep = stepNames[Math.min(activeStep, stepNames.length - 1)];
  const progressNumber = playbackComplete ? stepNames.length : Math.min(activeStep + 1, stepNames.length);
  const progressPercent = playbackComplete ? 100 : (activeStep / stepNames.length) * 100;
  const elapsed = `${formatTime(playhead)} / ${formatTime(duration)}`;
  const collectionPending = authUiState === 'signed_in' &&
    (!authenticatedUserId || collection.status === 'idle' || collection.status === 'loading');
  const collectionSummary = publishedRecords.status === 'loading' && publishedRecords.albums.length === 0
    ? '公開レコードを読み込み中'
    : publishedRecords.status === 'unavailable'
      ? '公開レコードを利用できません'
      : `公開レコード ${publishedRecords.albums.length}件`;
  const collectionNotice = publishedRecords.status === 'loading' && publishedRecords.albums.length === 0
    ? '公開中のレコードを読み込んでいます。'
    : publishedRecords.status === 'unavailable'
      ? '公開レコードの接続設定を利用できません。'
      : publishedRecords.status === 'error'
        ? '公開レコードを取得できませんでした。再読み込みしてください。'
        : publishedRecords.status === 'partial'
          ? '公開レコードの一部を表示しています。再読み込みしてください。'
          : collectionPending
            ? 'ご自身のレコードを読み込んでいます。'
            : collection.warning
              ? 'ご自身のレコードの一部を表示できませんでした。'
              : authUiState === 'signed_in' &&
                  collection.status !== 'idle' &&
                  collection.status !== 'loading' &&
                  collection.status !== 'success'
                ? collection.message ?? 'ご自身のレコードを読み込めませんでした。'
                : collectionEmpty
                  ? '公開中のレコードはありません。'
                  : null;
  const refreshRecordData = () => {
    publishedRecords.refresh();
    if (authenticatedUserId) collection.refresh();
  };
  const handleAuthStateChange = useCallback((userId: string | null, state: AuthUiState) => {
    setAuthenticatedUserId(userId);
    setAuthUiState(state);
  }, []);

  useEffect(() => {
    setSelectedSpotifyAlbumTrack((current) =>
      current?.recordId === selected.id && current.albumUri === spotifyAlbumUri
        ? current
        : null,
    );
  }, [selected.id, spotifyAlbumUri]);

  const handleSpotifyTrackSelectionChange = useCallback((trackUri: string | null) => {
    setShowPlaybackGuidance(false);
    if (!trackUri || !spotifyAlbumUri) {
      setSelectedSpotifyAlbumTrack(null);
      return;
    }
    setSelectedSpotifyAlbumTrack({
      recordId: selected.id,
      albumUri: spotifyAlbumUri,
      trackUri,
    });
  }, [selected.id, spotifyAlbumUri]);

  const handleSpotifyLogout = useCallback(async () => {
    await stopAllPlayback();
    setActiveMusicEmbed((current) => current?.service === 'spotify' ? null : current);
    await spotifyPlayback.logout();
    setSpotifyEmbedPlayback(null);
  }, [spotifyPlayback.logout, stopAllPlayback]);

  useEffect(() => {
    if (!sceneAlbums.some((album) => album.id === selectedId)) {
      setSelectedId(sceneAlbums[0]?.id ?? '');
    }
  }, [sceneAlbums, selectedId]);

  useEffect(() => {
    setActiveMusicEmbed(null);
    if (spotifyPlayback.playback && !spotifyPlayback.playback.paused) {
      void spotifyPlayback.pause();
    }
  }, [selected.id, spotifyPlayback.pause]);

  const completeTransition = useCallback((transition: RecordRoomTransition) => {
    if (transition === 'placing-vinyl') setTurntableStopped(false);
    setPhase((current) => current === transition ? transitionTargets[transition] : current);
  }, []);

  const selectAlbum = (id: string) => {
    if (!filteredSceneAlbums.some((album) => album.id === id)) return;
    if (phase !== 'choose' && phase !== 'selected') return;
    setShowPlaybackGuidance(false);
    if (spotifyPlayback.playback && !spotifyPlayback.playback.paused) {
      void spotifyPlayback.pause();
    }
    setActiveMusicEmbed(null);
    setSpotifyEmbedPlayback(null);
    setStopFeedback(null);
    setSelectedId(id);
    setTurntableStopped(false);
    setPhase('selected');
  };

  const spotifyActionGuidance = () => {
    if (!spotifyPlayback.clientIdConfigured) {
      return spotifyEntry?.embedUrl
        ? 'Spotify連携は未設定です。公式プレーヤーを開くか、端末の音源を選んでください。'
        : 'Spotify連携とこのレコードのSpotify音源が未設定です。端末の音源を選ぶか、別のレコードを選んでください。';
    }
    if (spotifyPlayback.authStatus !== 'authenticated') {
      return spotifyPlayback.authMessage ?? 'Spotifyに接続してから再生してください。';
    }
    if (spotifyPlayback.sdkStatus !== 'ready' || !spotifyPlayback.deviceId) {
      return spotifyPlayback.sdkMessage ?? 'Spotifyの再生デバイスが準備できていません。接続状態を確認してください。';
    }
    if (spotifyAlbumUri && spotifyPlayback.albumTracksStatus === 'loading') {
      return 'Spotifyの曲一覧を読み込み中です。読み込み後に再生曲を選択してください。';
    }
    if (spotifyAlbumUri && spotifyPlayback.albumTracksStatus === 'error') {
      return spotifyPlayback.albumTracksMessage ?? 'Spotifyの曲一覧を取得できませんでした。';
    }
    if (spotifyAlbumUri) {
      return 'Spotifyの曲一覧から再生曲を選択してください。';
    }
    return spotifyEntry?.embedUrl
      ? 'Spotify公式プレーヤーを開いて曲を選択してください。端末の音源も利用できます。'
      : 'このレコードにSpotify再生曲がありません。端末の音源を選ぶか、別のレコードを選んでください。';
  };

  const returnToRecordSelection = useCallback(async () => {
    if (homeIsResetting) return;
    setHomeIsResetting(true);
    let stopFailure: string | null = null;
    try {
      const outcome = await stopAllPlayback(true);
      if (!outcome.success) stopFailure = outcome.message;
    } catch {
      stopFailure = '停止処理でエラーが発生しました。Spotify公式プレーヤーや音源側で再生が続いていないか確認してください。';
      setStopFeedback(stopFailure);
    } finally {
      setActiveMusicEmbed(null);
      setSpotifyEmbedPlayback(null);
      setTurntableNeedleDown(false);
      setPhase('choose');
      setActiveGenre('ALL');
      setShowPlaybackGuidance(false);
      setHomeStopNotice(stopFailure);
      setHomeIsResetting(false);
      window.requestAnimationFrame(() => {
        document.getElementById('album-shelf')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      });
    }
  }, [homeIsResetting, stopAllPlayback]);

  const advance = async () => {
    if (isTransitioning) return;
    if (phase === 'selected') setPhase('taking-sleeve');
    else if (phase === 'sleeve') setPhase('extracting-vinyl');
    else if (phase === 'vinyl') setPhase('placing-vinyl');
    else if (phase === 'platter') {
      if (musicEmbedIsActive) return;
      if (
        musicService === 'spotify' &&
        spotifyPlayback.authStatus === 'authenticated' &&
        selectedSpotifyTrackUri
      ) {
        if (spotifyPlayback.sdkStatus !== 'ready' || !spotifyPlayback.deviceId) {
          setShowPlaybackGuidance(true);
          return;
        }
        setShowPlaybackGuidance(false);
        playSpotifyTrack(selectedSpotifyTrackUri);
      } else if (musicService === 'spotify' && source.kind !== 'file') {
        setShowPlaybackGuidance(true);
        return;
      } else {
        setShowPlaybackGuidance(false);
        if (spotifyPlayback.playback && !spotifyPlayback.playback.paused) {
          await spotifyPlayback.pause();
        }
        if (!(await play())) return;
        setPhase('playing');
      }
    }
  };

  const pausePlayback = async () => {
    if (musicEmbedIsActive) return;
    if (await pause()) {
      setPhase('paused');
    }
  };

  const resumePlayback = async () => {
    if (musicEmbedIsActive) return;
    if (await play()) {
      setPhase('playing');
    }
  };

  const openMusicEmbed = () => {
    if (spotifyPlayback.playback && !spotifyPlayback.playback.paused) {
      void spotifyPlayback.pause();
    }
    if (playing || paused) {
      stop();
      setPhase('platter');
    }
    setSpotifyEmbedPlayback(null);
    setStopFeedback(null);
    setActiveMusicEmbed({ recordId: selected.id, service: musicService });
  };

  const prepareSpotifyPlayback = () => {
    setActiveMusicEmbed(null);
    setSpotifyEmbedPlayback(null);
    setStopFeedback(null);
    if (playing || paused) {
      stop();
      setPhase('platter');
    }
  };

  const playSpotifyTrack = (trackUri: string) => {
    setShowPlaybackGuidance(false);
    prepareSpotifyPlayback();
    const isPlayableAlbumTrack = spotifyPlayback.albumTracks.some(
      (track) => track.uri === trackUri && track.isPlayable,
    );
    if (spotifyAlbumUri && isPlayableAlbumTrack) {
      void spotifyPlayback.playAlbumTrack(spotifyAlbumUri, trackUri);
    } else {
      void spotifyPlayback.playTrack(trackUri);
    }
  };

  const actionLabel = isTransitioning
    ? transitionLabels[phase]
    : phase === 'selected'
      ? 'ジャケットを手に取る'
      : phase === 'sleeve'
        ? '盤をジャケットから出す'
        : phase === 'vinyl'
          ? '盤をターンテーブルに置く'
          : phase === 'platter'
      ? '音源を再生'
            : phase === 'paused'
              ? '再生を再開'
              : '再生中';

  const handleMobileAction = () => {
    if (phase === 'choose') {
      document.getElementById('album-shelf')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (phase === 'playing') {
      void pausePlayback();
    } else if (phase === 'paused') {
      void resumePlayback();
    } else {
      void advance();
    }
  };

  return (
    <div className="room-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <span className="brand-name">VINYL DIG</span>
          <span className="brand-ja">私だけの試聴室</span>
        </div>
        <div className="top-right">
          <span className="edition">LISTENING ROOM / 01</span>
          <span className={`room-live${musicPlaying ? ' is-playing' : musicPaused ? ' is-paused' : ''}`}><i className="live-dot" /> {musicPlaying ? 'NOW PLAYING' : musicPaused ? 'PAUSED' : 'ROOM OPEN'}</span>
          <button
            className="home-button"
            type="button"
            onClick={() => void returnToRecordSelection()}
            disabled={homeIsResetting}
            aria-label="HOME、レコード選択画面へ戻る"
            data-testid="button-home-record-selection"
          >
            HOME
          </button>
        </div>
      </header>
      <nav className="product-nav" aria-label="VINYL DIGの各ルーム">
        <a
          className="product-nav-current"
          href={import.meta.env.BASE_URL}
          aria-current="page"
          title="THE RECORD ROOM"
        >
          THE RECORD ROOM
        </a>
        <a
          href="https://vinyldigstore-sketch.github.io/vinyl-dig-record-room/"
          target="_blank"
          rel="noopener noreferrer"
          title="VIRTUAL RECORD ROOM"
        >
          VIRTUAL ROOM
        </a>
        <a
          href="https://vinyldigstore-sketch.github.io/my-dj-room/"
          target="_blank"
          rel="noopener noreferrer"
          title="MY RECORD COLLECTION"
        >
          MY COLLECTION
        </a>
      </nav>
      <main className="main-layout">
        <section className="room-main" aria-label="3Dレコードルーム">
          <div className="eyebrow">
            <span>PRIVATE LISTENING ROOM</span>
          </div>
          <h1 className="room-title">針を落とす、その前に。</h1>
          <p className="room-subtitle">棚から一枚。手で確かめて、音の中へ。</p>
          <div className="scene-frame">
            <Suspense fallback={<div className="scene-loading" role="status">3Dルームを準備しています…</div>}>
              {roomAlbums.length > 0 ? (
                <RecordRoom
                  albums={roomAlbums}
                  selectedId={selectedId}
                  phase={phase}
                  playing={musicPlaying}
                  turntableStopped={turntableStopped}
                  needleDown={turntableNeedleDown}
                  playbackProgress={(musicPlaying || musicPaused) && duration > 0 ? Math.min(playhead / duration, 1) : 0}
                  allowSelection={filteredSceneAlbums.length > 0}
                  selectableAlbumIds={selectableAlbumIds}
                  allowNeedleInteraction
                  onNeedleToggle={toggleNeedle}
                  onSelect={selectAlbum}
                  onTransitionComplete={completeTransition}
                />
              ) : sceneAlbums.length > 0 ? (
                <div className="scene-loading" role="status">このジャンルのレコードは棚にありません。</div>
              ) : (
                <div className="scene-loading" role="status">
                  {collectionNotice ?? '公開中のレコードがありません。'}
                </div>
              )}
            </Suspense>
            <div className="scene-vignette" />
            <div className="scene-hud"><b>ROOM 01 / WALNUT</b>33⅓ RPM · STEREO</div>
            <div className="scene-data-badge" data-testid="status-scene-record-source">
              {publishedRecords.status === 'loading' && publishedRecords.albums.length === 0
                ? 'PUBLIC RECORDS · LOADING'
                : publishedRecords.status === 'error' || publishedRecords.status === 'unavailable'
                  ? 'PUBLIC RECORDS · UNAVAILABLE'
                  : `PUBLIC RECORDS · ${publishedRecords.albums.length}`}
            </div>
            <div className="orbit-hint">ドラッグして見回す</div>
          </div>
          <div className="scene-caption">
            <span>触れて、回して、見つける。</span>
            <span>マウス / タッチ操作に対応</span>
          </div>
        </section>

        <aside className="side-panel">
          <div className="panel-kicker">NOW ON THE SHELF</div>
          {sceneAlbums.length > 0 ? (
            <RecordDetailHeader album={selected} />
          ) : collectionEmpty ? (
            <div className="selected-record">
              <div className="record-title" data-testid="text-selected-album">公開レコードはありません</div>
              <div className="record-artist">公開中のレコードが登録されると、ここに表示されます。</div>
            </div>
          ) : (
            <div className="selected-record">
              <div className="record-title" data-testid="text-selected-album">
                {publishedRecords.status === 'loading'
                  ? '公開レコードを読み込み中'
                  : '公開レコードを表示できません'}
              </div>
              <div className="record-artist">
                {collectionNotice ?? '再読み込みして、もう一度お試しください。'}
              </div>
            </div>
          )}
          {sceneAlbums.length > 0 && (
            <MusicServicePanel
              album={selected}
              entries={musicEntries}
              spotifyEntrySource={spotifyEntrySource}
              spotifyPersistenceStatus={
                selected.collectionRecordKind === 'personal'
                  ? personalSpotifyLinks.statusByRecord[selected.id] ?? 'idle'
                  : 'idle'
              }
              spotifyPersistenceLoadStatus={
                selected.collectionRecordKind === 'personal'
                  ? personalSpotifyLinks.loadStatus
                  : 'idle'
              }
              articleSpotify={articleSpotify}
              playerActive={musicEmbedIsActive}
              onOpenPlayer={openMusicEmbed}
              onClosePlayer={() => {
                setActiveMusicEmbed(null);
                setSpotifyEmbedPlayback(null);
                setStopFeedback(null);
              }}
              spotifyPlayback={spotifyPlayback}
              onSpotifyLogout={handleSpotifyLogout}
              selectedSpotifyTrackUri={selectedSpotifyTrackUri}
              onSpotifyTrackSelectionChange={handleSpotifyTrackSelectionChange}
              onPlaySpotifyTrack={playSpotifyTrack}
              onStopPlayback={() => void stopAllPlayback()}
              stopFeedback={stopFeedback}
              onSpotifyEmbedPlaybackUpdate={handleSpotifyEmbedPlaybackUpdate}
            />
          )}
          <section className="ritual-section">
            <div className="section-heading">
              <span>再生までの小さな儀式</span>
                <span>{musicPlaying ? '05 / 05 · PLAYING' : musicPaused ? '05 / 05 · PAUSED' : `${progressNumber.toString().padStart(2, '0')} / 05`}</span>
            </div>
            <ol className="steps-list">
              {stepNames.map((name, index) => {
                const done = playbackComplete || index < activeStep;
                const current = !playbackComplete && index === activeStep;
                return (
                  <li className={`step-row${done ? ' done' : ''}${current ? ' current' : ''}`} key={name} data-testid={`status-step-${index + 1}`}>
                    <span className="step-num">{done ? '✓' : `0${index + 1}`}</span>
                    <span>{name}</span>
                  </li>
                );
              })}
            </ol>
            {phase === 'choose' && (
              <button className="next-action" disabled data-testid="button-select-record">棚からレコードを選んでください</button>
            )}
            {phase === 'platter' && showPlaybackGuidance && !musicEmbedIsActive && (
              <p className="playback-guidance" role="status" data-testid="status-spotify-playback-guidance">
                {spotifyActionGuidance()}
              </p>
            )}
            {phase !== 'choose' && phase !== 'playing' && phase !== 'paused' &&
              !(phase === 'platter' && musicEmbedIsActive) && (
              <button className="next-action desktop-only-action" onClick={() => void advance()} disabled={isTransitioning} aria-busy={isTransitioning} data-testid="button-next-ritual">{actionLabel}</button>
            )}
            {phase === 'playing' && (
              <>
                <button className="next-action desktop-only-action" onClick={() => void pausePlayback()} data-testid="button-pause-playback">一時停止</button>
                <button className="secondary-action desktop-only-action" onClick={() => void stopAllPlayback()} data-testid="button-stop-playback">停止</button>
              </>
            )}
            {phase === 'paused' && (
              <>
                <button className="next-action desktop-only-action" onClick={() => void resumePlayback()} data-testid="button-resume-playback">再生を再開</button>
                <button className="secondary-action desktop-only-action" onClick={() => void stopAllPlayback()} data-testid="button-stop-playback">停止</button>
              </>
            )}
            <button
              className="secondary-action desktop-only-action"
              type="button"
              onClick={toggleNeedle}
              aria-pressed={turntableNeedleDown}
              data-testid="button-needle-toggle"
            >
              {turntableNeedleDown ? '針を上げる' : '針を落とす'}
            </button>
            {(phase === 'sleeve' || phase === 'vinyl' || phase === 'platter') && (
             <button
               className="secondary-action"
               onClick={() => {
                 setTurntableNeedleDown(false);
                 setPhase('selected');
               }}
               data-testid="button-return-sleeve"
             >
                {phase === 'platter' ? '盤を戻して、別のレコードを選ぶ' : '棚に戻す'}
              </button>
            )}
          </section>
          <SupabaseAuthPanel onAuthStateChange={handleAuthStateChange} />
          {source.kind === 'file' && (
            <div className="player-status">
              <div className="track-status">
                <div className={`mini-disc${playing ? ' spinning' : ''}`} />
                <div className="track-copy">
                  <div className="track-name">{source.name}</div>
                  <div className="track-note">
                    {playing
                      ? `${elapsed} · LOCAL FILE`
                      : paused
                        ? `${elapsed} · PAUSED`
                        : 'READY · LOCAL FILE'}
                  </div>
                </div>
                {playing && <div className="playing-bars" aria-label="再生中"><i /><i /><i /></div>}
              </div>
              {error && <div className="audio-error" role="alert">{error}</div>}
            </div>
          )}
        </aside>

        <section className="album-shelf" id="album-shelf" aria-label="レコード一覧">
          {homeStopNotice && (
            <p className="playback-guidance is-error" role="alert" data-testid="status-home-stop-warning">
              {homeStopNotice}
            </p>
          )}
          <div className="shelf-head">
            <h2>今夜の棚</h2>
            <div className="shelf-head-actions">
              <span>{collectionSummary}</span>
              <button
                className="collection-refresh-button"
                type="button"
                onClick={refreshRecordData}
                disabled={publishedRecords.status === 'loading'}
                aria-label="レコード一覧を再読み込み"
                data-testid="button-refresh-records"
              >
                更新
              </button>
            </div>
          </div>
          <nav className="genre-filter" aria-label="ジャンルで絞り込む" data-testid="genre-filter">
            <div className="genre-filter-track" role="group" aria-label="レコードのジャンル">
              {GENRE_FILTERS.map((genre) => (
                <button
                  className={`genre-filter-button${activeGenre === genre ? ' active' : ''}`}
                  key={genre}
                  type="button"
                  aria-pressed={activeGenre === genre}
                  onClick={() => setActiveGenre(genre)}
                  data-testid={`button-genre-${genre.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                >
                  {genre}
                </button>
              ))}
            </div>
          </nav>
          {collectionNotice && (
            <p className="collection-notice" role="status" data-testid={`status-collection-${publishedRecords.status}`}>
              {collectionNotice}
            </p>
          )}
          <div className="album-grid">
            {filteredShelfAlbums.map((album, index) => (
              <div className="album-card" key={album.id}>
                <button
                  className={`album-tile${album.id === selectedId ? ' active' : ''}`}
                  onClick={() => selectAlbum(album.id)}
                  disabled={filteredSceneAlbums.length === 0 || (phase !== 'choose' && phase !== 'selected')}
                  data-testid={`button-album-${index + 1}`}
                  aria-pressed={album.id === selectedId}
                >
                  <span
                    className={`album-art art-${(index % 4) + 1}`}
                    style={{ background: `linear-gradient(145deg, ${album.color}, ${album.accent})` }}
                  >
                    {album.coverImageUrl && (
                      <img
                        src={album.coverImageUrl}
                        alt=""
                        loading={album.side === WEEKLY_SIX_VOL04_TITLE ? 'eager' : 'lazy'}
                        referrerPolicy="no-referrer"
                        onError={(event) => { event.currentTarget.style.display = 'none'; }}
                      />
                    )}
                  </span>
                  <span className="album-tile-copy">
                    <span className="album-tile-title">{album.title}</span>
                    <span className="album-tile-artist">{album.artist}</span>
                    {album.genre && <span className="album-tile-genre">{album.genre}</span>}
                    <span className="disc-line">
                      {album.source === 'collection' ? album.year : `${album.year}　·　12″`}
                    </span>
                  </span>
                </button>
                {album.articleUrl && (
                  <a
                    className="album-article-link"
                    href={album.articleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    記事を見る
                  </a>
                )}
              </div>
            ))}
            {filteredShelfAlbums.length === 0 && sceneAlbums.length > 0 && (
              <div className="collection-empty" data-testid="status-genre-empty">
                このジャンルのレコードはまだありません。ALLで棚全体をご覧いただけます。
              </div>
            )}
            {sceneAlbums.length === 0 && (
              <div className="collection-empty" data-testid="status-collection-empty">
                {collectionNotice ?? '公開中のレコードはありません。'}
              </div>
            )}
          </div>
          <div className="file-row">
            <label className="file-button">
              {source.kind === 'file' ? '音源を差し替える' : '自分の音源を使う'}
              <input
                type="file"
                accept="audio/*"
                aria-label="ローカル音源を選択"
                data-testid="input-local-audio"
                disabled={musicEmbedIsActive}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (file) {
                    if (spotifyPlayback.playback && !spotifyPlayback.playback.paused) {
                      void spotifyPlayback.pause();
                    }
                    replaceWithFile(file);
                    if (phase === 'playing' || phase === 'paused') {
                      setPhase('platter');
                    }
                  }
                  event.currentTarget.value = '';
                }}
              />
            </label>
            {source.kind === 'file' ? (
              <span className="file-note">この端末だけで再生</span>
            ) : null}
          </div>
        </section>
      </main>
      <div className="mobile-action-dock" aria-label="レコード操作" data-testid="mobile-action-dock">
        <div className="mobile-dock-progress" aria-live="polite">
          <div className="mobile-dock-copy">
            <span className="mobile-dock-step">{musicPlaying ? 'PLAYING' : musicPaused ? 'PAUSED' : `${progressNumber.toString().padStart(2, '0')} / 05`}</span>
            <span className="mobile-dock-label">{musicPlaying ? 'レコードを再生中' : musicPaused ? '一時停止中' : currentStep}</span>
          </div>
          <div className="mobile-progress-track" aria-hidden="true">
            <span style={{ width: `${Math.max(progressPercent, phase === 'choose' ? 4 : 0)}%` }} />
          </div>
          {isTransitioning && <span className="mobile-transition-status">{transitionLabels[phase]}</span>}
        </div>
        <div className="mobile-dock-controls">
          <button
            className="mobile-pause-button"
            type="button"
            onClick={toggleNeedle}
            aria-pressed={turntableNeedleDown}
            data-testid="mobile-needle-toggle"
          >
            {turntableNeedleDown ? '針を上げる' : '針を落とす'}
          </button>
          {phase === 'playing' || phase === 'paused' ? (
            <>
              <button className="mobile-pause-button" onClick={playing ? () => void pausePlayback() : () => void resumePlayback()} data-testid={playing ? 'mobile-pause-action' : 'mobile-resume-action'}>
                {playing ? '一時停止' : '再開'}
              </button>
              <button className="mobile-stop-button" onClick={() => void stopAllPlayback()} data-testid="mobile-stop-action">停止</button>
            </>
          ) : !(phase === 'platter' && musicEmbedIsActive) ? (
            <button
                className="mobile-action-button"
                onClick={handleMobileAction}
                disabled={isTransitioning}
                aria-busy={isTransitioning}
                data-testid="mobile-primary-action"
              >
                {phase === 'choose' ? 'レコードを選ぶ' : isTransitioning ? '動作中…' : actionLabel}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default App;
