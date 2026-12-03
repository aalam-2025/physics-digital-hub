import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Download, ExternalLink, Play, RefreshCw } from 'lucide-react';
import { resolveProjectVideoState } from '../lib/videoSource';

export interface ProjectVideoStageProps {
  /** HTTPS public playback URL returned by public-api for Supabase Storage `project-videos`. */
  playbackUrl: string;
  /** Optional HTTPS MP4 download URL. */
  downloadUrl?: string;
  /** Accessible film title used for the media player label. */
  title: string;
  /** True while fetching the active video configuration from `public-api`. */
  isLoading?: boolean;
  /** Safe user-facing message if `public-api` failed to load the video configuration. */
  loadError?: string;
  /** Retry callback invoked when the visitor retries loading from `public-api`. */
  onRetryLoad?: () => void;
  /** Analytics callback invoked when playback begins. */
  onPlay?: () => void;
}

export type ProjectVideoStageViewState =
  | 'loading'
  | 'api-error'
  | 'ready'
  | 'playback-error'
  | 'empty';

export function getProjectVideoStageViewState(input: {
  isConfigLoading: boolean;
  loadError: string;
  hasPlayableVideo: boolean;
  playbackError: boolean;
}): ProjectVideoStageViewState {
  if (input.isConfigLoading && !input.hasPlayableVideo) return 'loading';
  if (input.loadError && !input.hasPlayableVideo) return 'api-error';
  if (input.hasPlayableVideo) {
    return input.playbackError ? 'playback-error' : 'ready';
  }
  return 'empty';
}

/**
 * Screen 03 public presentation stage for the single published project MP4 video.
 * Renders cleanly across config-loading, API-error, Coming Soon, and published MP4 states,
 * using native HTML5 controls without autoplay.
 */
export function ProjectVideoStage({
  playbackUrl,
  downloadUrl = '',
  title,
  isLoading: isConfigLoading = false,
  loadError = '',
  onRetryLoad,
  onPlay,
}: ProjectVideoStageProps) {
  const { hasPlayableVideo, safePlaybackUrl, safeDownloadUrl } = resolveProjectVideoState({
    playbackUrl,
    downloadUrl,
    title,
  });
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playbackError, setPlaybackError] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);

  useEffect(() => {
    setPlaybackError(false);
    setIsBuffering(false);
  }, [safePlaybackUrl]);

  const handleRetryPlayback = () => {
    setPlaybackError(false);
    setIsBuffering(true);
    videoRef.current?.load();
  };

  const stageViewState = getProjectVideoStageViewState({
    isConfigLoading,
    loadError,
    hasPlayableVideo,
    playbackError,
  });

  return (
    <div
      className="player-shell"
      data-video-stage-state={stageViewState}
    >
      <div className="player-topline">
        <span>
          <i /> MAIN PROJECT FILM
        </span>
        <span>PHYSICS DIGITAL HUB / 001</span>
      </div>

      {isConfigLoading && !hasPlayableVideo ? (
        <div
          className="video-config-loading"
          role="status"
          aria-live="polite"
          data-testid="project-video-config-loading"
        >
          <div className="placeholder-rings is-loading" aria-hidden="true">
            <div>
              <RefreshCw size={24} className="spin" />
            </div>
          </div>
          <p className="eyebrow">PROJECT VIDEO</p>
          <h2>LOADING PROJECT VIDEO</h2>
          <p>Checking the latest published presentation film...</p>
        </div>
      ) : loadError && !hasPlayableVideo ? (
        <div
          className="video-error-overlay"
          role="alert"
          data-testid="project-video-api-error"
        >
          <AlertTriangle size={26} className="video-error-icon" aria-hidden="true" />
          <p>{loadError}</p>
          <div>
            {onRetryLoad && (
              <button
                type="button"
                className="secondary-button"
                onClick={onRetryLoad}
                data-testid="project-video-api-retry"
              >
                <RefreshCw size={13} aria-hidden="true" /> RETRY LOADING
              </button>
            )}
            <a href="/emergency.html">
              OPEN EMERGENCY VIDEO PAGE <ExternalLink size={13} />
            </a>
          </div>
        </div>
      ) : hasPlayableVideo ? (
        <>
          <video
            ref={videoRef}
            key={safePlaybackUrl}
            className="project-video-element"
            data-testid="project-video-player"
            src={safePlaybackUrl}
            controls
            playsInline
            preload="metadata"
            aria-label={title}
            onLoadStart={() => setIsBuffering(true)}
            onLoadedMetadata={() => setIsBuffering(false)}
            onLoadedData={() => setIsBuffering(false)}
            onCanPlay={() => setIsBuffering(false)}
            onWaiting={() => setIsBuffering(true)}
            onPlaying={() => setIsBuffering(false)}
            onPlay={onPlay}
            onError={() => {
              setIsBuffering(false);
              setPlaybackError(true);
            }}
          />

          {isBuffering && !playbackError && (
            <div className="video-loading-pill" role="status" data-testid="project-video-loading">
              <RefreshCw size={12} className="spin" aria-hidden="true" />
              <span>LOADING PROJECT VIDEO...</span>
            </div>
          )}

          {playbackError && (
            <div className="video-error-overlay" role="alert" data-testid="project-video-error">
              <AlertTriangle size={24} className="video-error-icon" aria-hidden="true" />
              <p>Embedded playback could not be loaded right now.</p>
              <div>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={handleRetryPlayback}
                  data-testid="project-video-retry"
                >
                  <RefreshCw size={13} aria-hidden="true" /> RETRY PLAYBACK
                </button>
                {safeDownloadUrl && (
                  <a href={safeDownloadUrl} target="_blank" rel="noreferrer">
                    DOWNLOAD MP4 <Download size={13} />
                  </a>
                )}
                <a href="/emergency.html">
                  OPEN EMERGENCY VIDEO PAGE <ExternalLink size={13} />
                </a>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="video-placeholder" data-testid="project-video-empty-state">
          <div className="placeholder-rings">
            <div>
              <Play size={28} />
            </div>
          </div>
          <p className="eyebrow">PROJECT VIDEO</p>
          <h2>
            PROJECT VIDEO
            <br />
            <span>COMING SOON</span>
          </h2>
          <p>The project explanation video will appear here soon.</p>
          <span className="placeholder-code">DUAL AXIS SOLAR TRACKER · VIDEO STAGE READY</span>
        </div>
      )}
    </div>
  );
}
