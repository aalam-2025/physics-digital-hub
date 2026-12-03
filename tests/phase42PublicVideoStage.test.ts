import test from 'node:test';
import assert from 'node:assert/strict';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  getProjectVideoStageViewState,
  ProjectVideoStage,
} from '../src/components/ProjectVideoStage';
import { resolvePublicApiVideoResponse } from '../src/lib/videoSource';

(globalThis as Record<string, unknown>).React = React;

const SAMPLE_STORAGE_URL_V1 =
  'https://agltutkeznalftgllmlv.supabase.co/storage/v1/object/public/project-videos/published/20261202t100000z-a1b2c3d4.mp4';

const SAMPLE_STORAGE_URL_V2 =
  'https://agltutkeznalftgllmlv.supabase.co/storage/v1/object/public/project-videos/published/20261202t120000z-e5f6a7b8.mp4';

test('ProjectVideoStage renders native HTML5 player with controls and NO autoplay when public-api returns active video', () => {
  const resolved = resolvePublicApiVideoResponse({
    video_url: SAMPLE_STORAGE_URL_V1,
    mp4_url: SAMPLE_STORAGE_URL_V1,
    video_metadata: {
      path: 'published/20261202t100000z-a1b2c3d4.mp4',
      name: 'dual-axis-explainer.mp4',
      size_bytes: 15_728_640,
      updated_at: '2026-12-02T10:00:00.000Z',
    },
  });

  const html = renderToStaticMarkup(
    createElement(ProjectVideoStage, {
      playbackUrl: resolved.safePlaybackUrl,
      downloadUrl: resolved.safeDownloadUrl,
      title: 'Dual Axis Solar Tracker project video',
      isLoading: false,
      loadError: '',
    }),
  );

  assert.match(html, /data-video-stage-state="ready"/);
  assert.match(html, /<video\b/);
  assert.match(html, new RegExp(`src="${SAMPLE_STORAGE_URL_V1}"`));
  assert.match(html, /\scontrols(?:=""|\s|>)/);
  assert.match(html, /\splaysInline=""|\splaysinline(?:=""|\s|>)/i);
  assert.match(html, /preload="metadata"/);
  assert.doesNotMatch(html, /\sautoplay(?:=""|\s|>)/i);
  assert.doesNotMatch(html, /COMING SOON/);
});

test('ProjectVideoStage renders polished loading state before public-api config resolves', () => {
  const html = renderToStaticMarkup(
    createElement(ProjectVideoStage, {
      playbackUrl: '',
      downloadUrl: '',
      title: 'Dual Axis Solar Tracker project video',
      isLoading: true,
      loadError: '',
    }),
  );

  assert.match(html, /data-video-stage-state="loading"/);
  assert.match(html, /data-testid="project-video-config-loading"/);
  assert.match(html, /LOADING PROJECT VIDEO/);
  assert.doesNotMatch(html, /COMING SOON/);
  assert.doesNotMatch(html, /<video\b/);
});

test('ProjectVideoStage renders Coming Soon empty state when public-api reports no published video', () => {
  const resolved = resolvePublicApiVideoResponse({
    video_url: '',
    mp4_url: '',
    video_metadata: null,
  });

  const html = renderToStaticMarkup(
    createElement(ProjectVideoStage, {
      playbackUrl: resolved.safePlaybackUrl,
      downloadUrl: resolved.safeDownloadUrl,
      title: 'Dual Axis Solar Tracker project video',
      isLoading: false,
      loadError: '',
    }),
  );

  assert.match(html, /data-video-stage-state="empty"/);
  assert.match(html, /data-testid="project-video-empty-state"/);
  assert.match(html, /COMING SOON/);
  assert.match(html, /The project explanation video will appear here soon\./);
  assert.doesNotMatch(html, /<video\b/);
});

test('ProjectVideoStage renders API error state with retry action and emergency fallback when public-api fails', () => {
  const html = renderToStaticMarkup(
    createElement(ProjectVideoStage, {
      playbackUrl: '',
      downloadUrl: '',
      title: 'Dual Axis Solar Tracker project video',
      isLoading: false,
      loadError: 'Could not load the project video right now. Please check your connection and retry.',
      onRetryLoad: () => undefined,
    }),
  );

  assert.match(html, /data-video-stage-state="api-error"/);
  assert.match(html, /data-testid="project-video-api-error"/);
  assert.match(html, /data-testid="project-video-api-retry"/);
  assert.match(html, /RETRY LOADING/);
  assert.match(html, /href="\/emergency\.html"/);
  assert.doesNotMatch(html, /COMING SOON/);
});

test('ProjectVideoStage switches cleanly to replacement video URL when active video updates', () => {
  const resolvedV1 = resolvePublicApiVideoResponse({
    video_url: SAMPLE_STORAGE_URL_V1,
    mp4_url: SAMPLE_STORAGE_URL_V1,
  });
  const resolvedV2 = resolvePublicApiVideoResponse({
    video_url: SAMPLE_STORAGE_URL_V2,
    mp4_url: SAMPLE_STORAGE_URL_V2,
  });

  const htmlV1 = renderToStaticMarkup(
    createElement(ProjectVideoStage, {
      playbackUrl: resolvedV1.safePlaybackUrl,
      downloadUrl: resolvedV1.safeDownloadUrl,
      title: 'Dual Axis Solar Tracker project video',
    }),
  );
  const htmlV2 = renderToStaticMarkup(
    createElement(ProjectVideoStage, {
      playbackUrl: resolvedV2.safePlaybackUrl,
      downloadUrl: resolvedV2.safeDownloadUrl,
      title: 'Dual Axis Solar Tracker project video',
    }),
  );

  assert.match(htmlV1, new RegExp(SAMPLE_STORAGE_URL_V1));
  assert.doesNotMatch(htmlV1, new RegExp(SAMPLE_STORAGE_URL_V2));
  assert.match(htmlV2, new RegExp(SAMPLE_STORAGE_URL_V2));
  assert.doesNotMatch(htmlV2, new RegExp(SAMPLE_STORAGE_URL_V1));
});

test('ProjectVideoStage returns to Coming Soon when an active video is removed', () => {
  const removed = resolvePublicApiVideoResponse({
    video_url: null,
    mp4_url: null,
    video_metadata: null,
  });

  const html = renderToStaticMarkup(
    createElement(ProjectVideoStage, {
      playbackUrl: removed.safePlaybackUrl,
      downloadUrl: removed.safeDownloadUrl,
      title: 'Dual Axis Solar Tracker project video',
      isLoading: false,
      loadError: '',
    }),
  );

  assert.match(html, /data-video-stage-state="empty"/);
  assert.match(html, /COMING SOON/);
  assert.doesNotMatch(html, /<video\b/);
});

test('getProjectVideoStageViewState resolves loading, api-error, ready, playback-error, and empty states deterministically', () => {
  assert.equal(
    getProjectVideoStageViewState({
      isConfigLoading: true,
      loadError: '',
      hasPlayableVideo: false,
      playbackError: false,
    }),
    'loading',
  );
  assert.equal(
    getProjectVideoStageViewState({
      isConfigLoading: false,
      loadError: 'Network error',
      hasPlayableVideo: false,
      playbackError: false,
    }),
    'api-error',
  );
  assert.equal(
    getProjectVideoStageViewState({
      isConfigLoading: false,
      loadError: '',
      hasPlayableVideo: true,
      playbackError: false,
    }),
    'ready',
  );
  assert.equal(
    getProjectVideoStageViewState({
      isConfigLoading: false,
      loadError: '',
      hasPlayableVideo: true,
      playbackError: true,
    }),
    'playback-error',
  );
  assert.equal(
    getProjectVideoStageViewState({
      isConfigLoading: false,
      loadError: '',
      hasPlayableVideo: false,
      playbackError: false,
    }),
    'empty',
  );
});
