import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getSpotifyRedirectUri,
  isSpotifyCallbackUrl,
} from '../src/lib/spotify-auth.ts';

const REPLIT_ORIGIN = 'https://required-impeccable-operatingenvironment.replit.app';
const PAGES_ORIGIN = 'https://vinyldigstore-sketch.github.io';

test('keeps the existing Replit production callback unchanged', () => {
  assert.equal(
    getSpotifyRedirectUri(REPLIT_ORIGIN, '/'),
    `${REPLIT_ORIGIN}/spotify/callback`,
  );
  assert.equal(
    isSpotifyCallbackUrl(new URL(`${REPLIT_ORIGIN}/spotify/callback`), '/'),
    true,
  );
});

test('builds the GitHub Pages callback under the project-site base path', () => {
  const callback = `${PAGES_ORIGIN}/vinyl-dig-record-room/spotify/callback`;
  assert.equal(
    getSpotifyRedirectUri(PAGES_ORIGIN, '/vinyl-dig-record-room/'),
    callback,
  );
  assert.equal(
    isSpotifyCallbackUrl(new URL(callback), '/vinyl-dig-record-room/'),
    true,
  );
  assert.equal(
    isSpotifyCallbackUrl(new URL(`${PAGES_ORIGIN}/spotify/callback`), '/vinyl-dig-record-room/'),
    false,
  );
});

test('rejects unapproved hosts and insecure origins', () => {
  assert.equal(getSpotifyRedirectUri('https://github.io', '/vinyl-dig-record-room/'), null);
  assert.equal(getSpotifyRedirectUri('https://attacker.example', '/'), null);
  assert.equal(getSpotifyRedirectUri('http://vinyldigstore-sketch.github.io', '/vinyl-dig-record-room/'), null);
  assert.equal(getSpotifyRedirectUri('https://vinyldigstore-sketch.github.io:8443', '/vinyl-dig-record-room/'), null);
});

test('keeps the Replit preview hostname allowlist working', () => {
  const preview = 'https://record-room-preview.replit.dev';
  assert.equal(
    getSpotifyRedirectUri(preview, '/'),
    `${preview}/spotify/callback`,
  );
});
