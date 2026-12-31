import { useEffect, useRef } from 'react';
import { registerSpotifyEmbedController } from '../lib/spotify-embed-controls';

export type SpotifyPlaybackUpdate = {
  playingURI?: string;
  isPaused?: boolean;
  isBuffering?: boolean;
  duration?: number;
  position?: number;
};

type SpotifyIframeEvent = { data?: SpotifyPlaybackUpdate };

type SpotifyEmbedController = {
  addListener: (
    event: 'ready' | 'playback_update',
    listener: (event: SpotifyIframeEvent) => void,
  ) => void;
  pause: () => void | Promise<void>;
  seek: (positionMs: number) => void | Promise<void>;
  destroy: () => void;
};

type SpotifyIframeApi = {
  createController: (
    element: HTMLElement,
    options: { uri: string; width: string; height: number },
    callback: (controller: SpotifyEmbedController) => void,
  ) => void;
};

declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: SpotifyIframeApi) => void;
    __vinylDigSpotifyIframeApi?: SpotifyIframeApi;
  }
}

type SpotifyIframeApiEnhancementProps = {
  spotifyUri: string;
  entityType: 'track' | 'album' | 'playlist';
  height: number;
  active: boolean;
  shouldEnhance: () => boolean;
  onReady: () => void;
  onPlaybackUpdate: (update: SpotifyPlaybackUpdate) => void;
  onUnavailable: () => void;
};

let spotifyApiPromise: Promise<SpotifyIframeApi> | null = null;
const spotifyIframeApiScriptUrl = 'https://open.spotify.com/embed/iframe-api/v1';
const spotifyIframeAllow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';

function loadSpotifyIframeApi(): Promise<SpotifyIframeApi> {
  if (window.__vinylDigSpotifyIframeApi) {
    return Promise.resolve(window.__vinylDigSpotifyIframeApi);
  }
  if (spotifyApiPromise) return spotifyApiPromise;

  spotifyApiPromise = new Promise((resolve, reject) => {
    let settled = false;
    let apiReadyHandler: Window['onSpotifyIframeApiReady'];
    let script = document.querySelector<HTMLScriptElement>(
      `script[src="${spotifyIframeApiScriptUrl}"]`,
    );
    if (!script) {
      script = document.createElement('script');
      script.src = spotifyIframeApiScriptUrl;
      script.async = true;
    }

    const removeReadyHandler = () => {
      if (window.onSpotifyIframeApiReady === apiReadyHandler) {
        window.onSpotifyIframeApiReady = undefined;
      }
    };
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      spotifyApiPromise = null;
      removeReadyHandler();
      script?.remove();
      reject(new Error('spotify-iframe-api-timeout'));
    }, 12000);
    script.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      spotifyApiPromise = null;
      removeReadyHandler();
      script?.remove();
      reject(new Error('spotify-iframe-api-load-failed'));
    };

    apiReadyHandler = (api) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      removeReadyHandler();
      window.__vinylDigSpotifyIframeApi = api;
      resolve(api);
    };
    window.onSpotifyIframeApiReady = apiReadyHandler;
    if (!script.isConnected) document.head.appendChild(script);
  });

  return spotifyApiPromise;
}

function SpotifyIframeApiEnhancement({
  spotifyUri,
  entityType,
  height,
  active,
  shouldEnhance,
  onReady,
  onPlaybackUpdate,
  onUnavailable,
}: SpotifyIframeApiEnhancementProps) {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let disposed = false;
    let controller: SpotifyEmbedController | null = null;
    let unregisterController: (() => void) | null = null;
    let createTimeoutId: number | null = null;
    let readyTimeoutId: number | null = null;
    let observer: MutationObserver | null = null;
    const layer = layerRef.current;

    if (!layer) return;

    const destroyController = () => {
      if (!controller) return;
      unregisterController?.();
      unregisterController = null;
      try {
        controller.destroy();
      } catch {
        // The API may already have removed the iframe during unmount.
      }
      controller = null;
    };

    const clearTimers = () => {
      if (createTimeoutId !== null) window.clearTimeout(createTimeoutId);
      if (readyTimeoutId !== null) window.clearTimeout(readyTimeoutId);
    };

    const discardEnhancement = () => {
      clearTimers();
      observer?.disconnect();
      destroyController();
      try {
        layer.replaceChildren();
      } catch {
        // Parent teardown can detach the enhancement layer first.
      }
    };

    void loadSpotifyIframeApi()
      .then((api) => {
        if (disposed || !layer.isConnected || !shouldEnhance()) return;

        const mount = document.createElement('div');
        layer.appendChild(mount);
        try {
          observer = new MutationObserver(() => {
            try {
              layer.querySelectorAll('iframe').forEach((iframe) => {
                iframe.setAttribute('allow', spotifyIframeAllow);
              });
            } catch {
              // Provider iframe may be removed while switching records.
            }
          });
          observer.observe(layer, { childList: true, subtree: true });
        } catch {
          observer = null;
        }

        createTimeoutId = window.setTimeout(() => {
          if (disposed || controller) return;
          discardEnhancement();
          onUnavailable();
        }, 12000);

        try {
          api.createController(
            mount,
            {
              uri: spotifyUri,
              width: '100%',
              height,
            },
            (createdController) => {
              if (disposed || !shouldEnhance()) {
                try {
                  createdController.destroy();
                } catch {
                  // The provider can complete after the layer is removed.
                }
                return;
              }

              controller = createdController;
              unregisterController = registerSpotifyEmbedController(createdController);
              if (createTimeoutId !== null) window.clearTimeout(createTimeoutId);
              readyTimeoutId = window.setTimeout(() => {
                if (disposed) return;
                discardEnhancement();
                onUnavailable();
              }, 12000);

              try {
                controller.addListener('ready', () => {
                  if (disposed) return;
                  if (!shouldEnhance()) {
                    discardEnhancement();
                    return;
                  }
                  if (readyTimeoutId !== null) window.clearTimeout(readyTimeoutId);
                  onReady();
                });
                controller.addListener('playback_update', (event) => {
                  if (disposed || !event.data || !shouldEnhance()) return;
                  onPlaybackUpdate(event.data);
                });
              } catch {
                discardEnhancement();
                onUnavailable();
              }
            },
          );
        } catch {
          discardEnhancement();
          onUnavailable();
        }
      })
      .catch(() => {
        if (!disposed) onUnavailable();
      });

    return () => {
      disposed = true;
      discardEnhancement();
    };
  }, [entityType, height, onPlaybackUpdate, onReady, onUnavailable, shouldEnhance, spotifyUri]);

  return (
    <div
      ref={layerRef}
      className={`spotify-api-enhancement-layer${active ? ' is-active' : ''}`}
      aria-hidden={!active}
      style={{ height: `${height}px` }}
      data-testid="container-spotify-api-enhancement"
    />
  );
}

export default SpotifyIframeApiEnhancement;
