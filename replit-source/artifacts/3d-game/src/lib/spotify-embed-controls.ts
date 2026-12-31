export type SpotifyEmbedController = {
  pause: () => void | Promise<void>;
  seek: (positionMs: number) => void | Promise<void>;
};

export type SpotifyEmbedStopResult = 'requested' | 'unavailable' | 'failed';

const controllers = new Set<SpotifyEmbedController>();

export function registerSpotifyEmbedController(controller: SpotifyEmbedController): () => void {
  controllers.add(controller);
  return () => controllers.delete(controller);
}

export async function stopSpotifyEmbeds(): Promise<SpotifyEmbedStopResult> {
  if (controllers.size === 0) return 'unavailable';
  try {
    await Promise.all(
      [...controllers].map(async (controller) => {
        await controller.pause();
        await controller.seek(0);
      }),
    );
    return 'requested';
  } catch {
    return 'failed';
  }
}
