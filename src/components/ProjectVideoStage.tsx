import { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, Play, RefreshCw } from 'lucide-react';
import { resolveProjectVideoState } from '../lib/videoSource';

export interface ProjectVideoStageProps {
  /** HTTPS public playback URL returned by public-api for Supabase Storage `project-videos`. */
  playbackUrl: string;
  /** Optional HTTPS MP4 download URL. */
  downloadUrl?: string;
  /** Accessible film title used for the media player label. */
  title: string;
  /** Analytics callback invoked when playback begins. */
  onPlay?: () => void;
}

/**
 * Screen 03 public presentation stage for the single published project MP4 video.
 * Renders cleanly in Coming Soon state when no video is published, and plays
 * the Supabase Storage public MP4 URL without visitor login when published.
 */
export function ProjectVideoStage({
  playbackUrl,
  downloadUrl = '',
  title,
  onPlay,
}: ProjectVideoStageProps) {
  const { hasPlayableVideo, safePlaybackUrl, safeDownloadUrl } = resolveProjectVideoState({
    playbackUrl,
    downloadUrl,
    title,
  });
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playbackError, setPlaybackError] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    setPlaybackError(false);
    setIsLoading(false);
  }, [safePlaybackUrl]);

  const handleRetryPlayback = () => {
    setPlaybackError(false);
    setIsLoading(true);
    videoRef.current?.load();
  };

  return (
    <div className="player-shell">
      <div className="player-topline">
        <span>
          <i /> MAIN PROJECT FILM
        </span>
        <span>PHYSICS DIGITAL HUB / 001</span>
      </div>

      {hasPlayableVideo ? (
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
            onLoadStart={() => setIsLoading(true)}
            onLoadedMetadata={() => setIsLoading(false)}
            onLoadedData={() => setIsLoading(false)}
            onCanPlay={() => setIsLoading(false)}
            onWaiting={() => setIsLoading(true)}
            onPlaying={() => setIsLoading(false)}
            onPlay={onPlay}
            onError={() => {
              setIsLoading(false);
              setPlaybackError(true);
            }}
          />

          {isLoading && !playbackError && (
            <div className="video-loading-pill" role="status" data-testid="project-video-loading">
              <RefreshCw size={12} className="spin" aria-hidden="true" />
              <span>LOADING PROJECT VIDEO...</span>
            </div>
          )}

          {playbackError && (
            <div className="video-error-overlay" data-testid="project-video-error">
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
