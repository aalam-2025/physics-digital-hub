import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Film,
  HardDrive,
  LockKeyhole,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ACCEPTED_VIDEO_INPUT_ATTR,
  canAccessProjectVideoManager,
  createManagedObjectUrl,
  formatFileSize,
  formatVideoDuration,
  revokeManagedObjectUrl,
  validateProjectVideoFile,
} from '../../lib/projectVideoValidation';
import {
  mapVideoUploadError,
  publishProjectVideoFromFile,
  removePublishedProjectVideo,
  type PublishedProjectVideo,
  type VideoUploadProgressState,
} from '../../lib/projectVideoUpload';
import { hasSupabaseConfig, isDemoMode } from '../../lib/config';

export interface ProjectVideoManagerProps {
  /** Signed-in dashboard member role verified by the server (`'admin' | 'member'`). */
  profileRole: 'admin' | 'member';
  /** Signed-in dashboard member display name (`'Aman Alam'` for the sole admin). */
  profileDisplayName: string;
  /** Verified shared-gate token required by member-api. */
  gateToken?: string;
  /** Currently published project video stored in Supabase Storage + site_settings. */
  publishedVideo?: PublishedProjectVideo | null;
  /** Callback invoked when publication, replacement, or removal changes live video state. */
  onPublishedVideoChange?: (video: PublishedProjectVideo | null) => void;
  /** Optional dashboard toast / notification callback. */
  onNotify?: (message: string) => void;
}

interface LocalVideoPreviewState {
  file: File;
  objectUrl: string;
  name: string;
  sizeBytes: number;
  sizeLabel: string;
  majorBrand: string;
  durationSeconds: number | null;
}

interface ManagerNotification {
  tone: 'success' | 'warning' | 'error' | 'info';
  title: string;
  message: string;
}

function formatPublishedDate(value: string | null): string {
  if (!value) return 'Just now';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Published';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function ProjectVideoManager({
  profileRole,
  profileDisplayName,
  gateToken = '',
  publishedVideo = null,
  onPublishedVideoChange,
  onNotify,
}: ProjectVideoManagerProps) {
  const isAuthorizedAdmin = canAccessProjectVideoManager(profileRole, profileDisplayName);
  const storageAvailable = hasSupabaseConfig && !isDemoMode && Boolean(gateToken);
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const actionLockRef = useRef(false);

  const [preview, setPreview] = useState<LocalVideoPreviewState | null>(null);
  const [validationError, setValidationError] = useState<string>('');
  const [isValidating, setIsValidating] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [durationUnavailable, setDurationUnavailable] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<VideoUploadProgressState | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [notification, setNotification] = useState<ManagerNotification | null>(null);

  const isBusy = isValidating || uploadProgress !== null || isRemoving;

  const releaseActiveObjectUrl = useCallback(() => {
    if (activeObjectUrlRef.current) {
      revokeManagedObjectUrl(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  }, []);

  useEffect(() => () => {
    abortControllerRef.current?.abort();
    releaseActiveObjectUrl();
  }, [releaseActiveObjectUrl]);

  const clearSelection = useCallback(() => {
    if (actionLockRef.current) return;
    if (videoRef.current) {
      videoRef.current.pause();
    }
    releaseActiveObjectUrl();
    setPreview(null);
    setIsPlaying(false);
    setDurationUnavailable(false);
    setValidationError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [releaseActiveObjectUrl]);

  const openFilePicker = useCallback(() => {
    if (!isAuthorizedAdmin || isBusy) return;
    fileInputRef.current?.click();
  }, [isAuthorizedAdmin, isBusy]);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    if (!isAuthorizedAdmin || isBusy) return;
    const selectedFile = event.target.files?.[0];
    // Reset input value so re-selecting the exact same filename still fires onChange.
    event.target.value = '';
    if (!selectedFile) return;

    setIsValidating(true);
    setValidationError('');
    setConfirmRemoveOpen(false);

    const result = await validateProjectVideoFile(selectedFile);
    setIsValidating(false);

    if (!result.valid) {
      if (videoRef.current) {
        videoRef.current.pause();
      }
      releaseActiveObjectUrl();
      setPreview(null);
      setIsPlaying(false);
      setDurationUnavailable(false);
      setValidationError(result.message);
      setNotification({
        tone: 'error',
        title: 'Selected MP4 rejected',
        message: result.message,
      });
      return;
    }

    if (videoRef.current) {
      videoRef.current.pause();
    }
    releaseActiveObjectUrl();

    const nextObjectUrl = createManagedObjectUrl(selectedFile);
    activeObjectUrlRef.current = nextObjectUrl;
    setIsPlaying(false);
    setDurationUnavailable(false);
    setNotification(null);
    setPreview({
      file: selectedFile,
      objectUrl: nextObjectUrl,
      name: result.name,
      sizeBytes: result.sizeBytes,
      sizeLabel: result.sizeLabel,
      majorBrand: result.majorBrand,
      durationSeconds: null,
    });
  };

  const handleVideoMetadata = () => {
    const media = videoRef.current;
    if (!media) return;
    const duration = media.duration;
    if (Number.isFinite(duration) && duration > 0) {
      setDurationUnavailable(false);
      setPreview((current) => (current ? { ...current, durationSeconds: duration } : current));
    } else {
      setDurationUnavailable(true);
    }
  };

  const handleTogglePlayPause = async () => {
    const media = videoRef.current;
    if (!media || !preview) return;
    if (media.paused || media.ended) {
      try {
        await media.play();
      } catch {
        setIsPlaying(false);
      }
    } else {
      media.pause();
    }
  };

  const handleUploadAndPublish = async () => {
    if (!isAuthorizedAdmin || !preview || actionLockRef.current) return;

    if (!storageAvailable) {
      const msg = 'Supabase Storage publishing is unavailable until Supabase configuration and login are active.';
      setNotification({
        tone: 'warning',
        title: 'Supabase Storage not configured',
        message: msg,
      });
      onNotify?.(msg);
      return;
    }

    actionLockRef.current = true;
    const isReplacing = Boolean(publishedVideo);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setConfirmRemoveOpen(false);
    setNotification({
      tone: 'info',
      title: isReplacing ? 'Replacement upload started' : 'Upload started',
      message: `Preparing "${preview.name}" (${preview.sizeLabel}) for direct upload to project-videos.`,
    });
    onNotify?.(isReplacing ? 'Replacement video upload started.' : 'Video upload started.');

    try {
      const result = await publishProjectVideoFromFile({
        file: preview.file,
        gateToken,
        signal: controller.signal,
        onProgress: (state) => setUploadProgress(state),
      });

      if (videoRef.current) {
        videoRef.current.pause();
      }
      releaseActiveObjectUrl();
      setPreview(null);
      setIsPlaying(false);
      setDurationUnavailable(false);
      onPublishedVideoChange?.(result.active_video);

      const actionMessage = isReplacing
        ? 'Replacement video uploaded and published.'
        : 'Video uploaded and published.';
      const detail = result.cleanup_warning
        ? ` "${result.active_video.name}" is now live on Screen 03. (${result.cleanup_warning})`
        : ` "${result.active_video.name}" is now live on Screen 03 for public visitors.`;

      setNotification({
        tone: result.cleanup_warning ? 'warning' : 'success',
        title: isReplacing ? 'Project video replaced' : 'Project video published',
        message: `${actionMessage}${detail}`,
      });
      onNotify?.(isReplacing ? 'Project video replaced on Screen 03.' : 'Project video published to Screen 03.');
    } catch (error) {
      const message = mapVideoUploadError(error);
      setNotification({
        tone: 'error',
        title: isReplacing ? 'Replacement upload failed' : 'Upload failed',
        message,
      });
      onNotify?.(message);
    } finally {
      actionLockRef.current = false;
      abortControllerRef.current = null;
      setUploadProgress(null);
    }
  };

  const handleCancelUpload = () => {
    abortControllerRef.current?.abort();
  };

  const handleRemovePublishedVideo = async () => {
    if (!isAuthorizedAdmin || !publishedVideo || actionLockRef.current) return;

    if (!storageAvailable) {
      const msg = 'Supabase Storage removal requires an active Supabase session.';
      setNotification({ tone: 'warning', title: 'Storage unavailable', message: msg });
      onNotify?.(msg);
      return;
    }

    actionLockRef.current = true;
    setIsRemoving(true);
    try {
      const result = await removePublishedProjectVideo(gateToken);
      onPublishedVideoChange?.(null);
      setConfirmRemoveOpen(false);
      setNotification({
        tone: result.cleanup_warning ? 'warning' : 'success',
        title: 'Published video removed',
        message:
          result.cleanup_warning ??
          'The published project video has been removed. Screen 03 now shows Project Video Coming Soon.',
      });
      onNotify?.('Published project video removed.');
    } catch (error) {
      const message = mapVideoUploadError(error);
      setNotification({
        tone: 'error',
        title: 'Could not remove published video',
        message,
      });
      onNotify?.(message);
    } finally {
      actionLockRef.current = false;
      setIsRemoving(false);
    }
  };

  if (!isAuthorizedAdmin) {
    return (
      <section
        className="panel-card pvm-shell pvm-restricted"
        data-testid="project-video-manager-restricted"
        aria-labelledby="pvm-restricted-heading"
      >
        <div className="pvm-restricted-inner">
          <div className="pvm-icon-frame is-locked" aria-hidden="true">
            <LockKeyhole size={22} />
          </div>
          <div>
            <p className="eyebrow">ADMINISTRATOR ONLY</p>
            <h2 id="pvm-restricted-heading">Project Video Manager</h2>
            <p className="pvm-lead">
              Only Aman Alam, the sole project administrator, may access and use the Project Video
              Manager. Your account remains a standard Project Member.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      className="panel-card pvm-shell"
      data-testid="project-video-manager"
      aria-labelledby="pvm-heading"
    >
      <div className="pvm-header">
        <div className="pvm-title-block">
          <p className="eyebrow">ADMINISTRATOR MEDIA WORKSPACE · SUPABASE STORAGE</p>
          <h2 id="pvm-heading">PROJECT VIDEO MANAGER</h2>
          <p className="pvm-lead">
            Select an MP4 explanation video, review it locally before publishing, and upload it
            directly to Supabase Storage (<code>project-videos</code>) for public playback on Screen
            03.
          </p>
        </div>
        <div className="pvm-spec-readout" aria-label="Accepted file requirements">
          <span>BUCKET: project-videos</span>
          <span aria-hidden="true">·</span>
          <span>MIME: video/mp4</span>
          <span aria-hidden="true">·</span>
          <span>MAX 45 MB (47,185,920 B)</span>
        </div>
      </div>

      {!storageAvailable && (
        <div
          className="pvm-storage-notice"
          role="status"
          data-testid="pvm-storage-unconfigured-banner"
        >
          <AlertTriangle size={18} className="pvm-notice-icon" aria-hidden="true" />
          <div className="pvm-notice-copy">
            <strong>SUPABASE STORAGE NOT CONFIGURED IN THIS SESSION</strong>
            <p>
              Local MP4 validation and preview still work, but publishing requires a live Supabase
              environment and authenticated administrator session.
            </p>
          </div>
        </div>
      )}

      {notification && (
        <div
          className={`pvm-feedback-banner is-${notification.tone}`}
          role={notification.tone === 'error' ? 'alert' : 'status'}
          data-testid="pvm-feedback-banner"
        >
          {notification.tone === 'error' ? (
            <ShieldAlert size={18} aria-hidden="true" />
          ) : notification.tone === 'warning' ? (
            <AlertTriangle size={18} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={18} aria-hidden="true" />
          )}
          <div className="pvm-feedback-copy">
            <strong>{notification.title}</strong>
            <p>{notification.message}</p>
          </div>
          <button
            type="button"
            className="icon-button pvm-feedback-close"
            onClick={() => setNotification(null)}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Current Published Video Status Panel */}
      <div className="pvm-published-card" data-testid="pvm-published-card">
        <div className="pvm-published-head">
          <div>
            <p className="eyebrow">SCREEN 03 PUBLIC VIDEO STATUS</p>
            <h3>
              {publishedVideo ? 'Published project video is live' : 'No published project video'}
            </h3>
          </div>
          <span
            className={`pvm-live-badge ${publishedVideo ? 'is-live' : 'is-empty'}`}
            data-testid="pvm-live-status"
          >
            <i aria-hidden="true" />
            {publishedVideo ? 'LIVE ON SCREEN 03' : 'COMING SOON ACTIVE'}
          </span>
        </div>

        {publishedVideo ? (
          <div className="pvm-published-body">
            <div className="pvm-published-stage">
              <video
                key={publishedVideo.playback_url}
                src={publishedVideo.playback_url}
                className="pvm-preview-video"
                data-testid="pvm-published-video"
                controls
                playsInline
                preload="metadata"
                aria-label={`Currently published video ${publishedVideo.name}`}
              />
            </div>

            <div className="pvm-published-details">
              <div className="pvm-published-meta">
                <div>
                  <span>FILE NAME</span>
                  <strong data-testid="pvm-published-filename">{publishedVideo.name}</strong>
                </div>
                <div>
                  <span>FILE SIZE</span>
                  <strong data-testid="pvm-published-size">
                    {formatFileSize(publishedVideo.size_bytes)}
                  </strong>
                </div>
                <div>
                  <span>LAST PUBLISHED</span>
                  <strong data-testid="pvm-published-updated">
                    {formatPublishedDate(publishedVideo.updated_at)}
                  </strong>
                </div>
              </div>

              <div className="pvm-published-actions">
                <button
                  type="button"
                  className="secondary-button pvm-control-btn"
                  onClick={openFilePicker}
                  disabled={isBusy}
                  data-testid="pvm-pick-replacement-button"
                >
                  <RefreshCw size={15} aria-hidden="true" /> SELECT REPLACEMENT MP4
                </button>
                {!confirmRemoveOpen ? (
                  <button
                    type="button"
                    className="danger-button pvm-control-btn"
                    onClick={() => setConfirmRemoveOpen(true)}
                    disabled={isBusy}
                    data-testid="pvm-remove-published-button"
                  >
                    <Trash2 size={15} aria-hidden="true" /> REMOVE PUBLISHED VIDEO
                  </button>
                ) : (
                  <div className="pvm-confirm-remove" data-testid="pvm-confirm-remove-box">
                    <span>Remove live video from Screen 03 and Supabase Storage?</span>
                    <button
                      type="button"
                      className="danger-button pvm-control-btn"
                      onClick={() => void handleRemovePublishedVideo()}
                      disabled={isBusy}
                      data-testid="pvm-confirm-remove-button"
                    >
                      {isRemoving ? 'REMOVING...' : 'CONFIRM REMOVAL'}
                    </button>
                    <button
                      type="button"
                      className="secondary-button pvm-control-btn"
                      onClick={() => setConfirmRemoveOpen(false)}
                      disabled={isBusy}
                    >
                      CANCEL
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <p className="pvm-published-empty" data-testid="pvm-published-empty">
            No video is currently published. Visitors on Screen 03 see{' '}
            <strong>Project Video Coming Soon</strong> until you upload and publish an MP4 below.
          </p>
        )}
      </div>

      <input
        ref={fileInputRef}
        id={inputId}
        type="file"
        accept={ACCEPTED_VIDEO_INPUT_ATTR}
        className="pvm-sr-only-input"
        data-testid="pvm-file-input"
        aria-label="Select MP4 project video file"
        onChange={(event) => void handleFileChange(event)}
      />

      {validationError && (
        <div
          className="pvm-validation-error"
          role="alert"
          data-testid="pvm-validation-error"
        >
          <ShieldAlert size={18} aria-hidden="true" />
          <div>
            <strong>File selection rejected</strong>
            <p>{validationError}</p>
          </div>
        </div>
      )}

      {!preview ? (
        <div className="pvm-intake-zone" data-testid="pvm-empty-intake">
          <div className="pvm-intake-visual" aria-hidden="true">
            <Film size={26} />
          </div>
          <h3>
            {publishedVideo ? 'Choose replacement MP4 video' : 'Choose project explanation MP4'}
          </h3>
          <p>
            Select an MP4 file from desktop or mobile storage. You will inspect the local preview
            first, then publish directly to Supabase Storage with zero client-side re-encoding.
          </p>
          <div className="pvm-intake-actions">
            <button
              type="button"
              className="primary-button pvm-select-button"
              onClick={openFilePicker}
              disabled={isBusy}
              data-testid="pvm-select-button"
            >
              <Upload size={15} aria-hidden="true" />
              {isValidating ? 'VALIDATING MP4...' : 'SELECT PROJECT VIDEO'}
            </button>
          </div>
          <p className="pvm-intake-footnote">
            Container header bytes are inspected before preview · Active Screen 03 stays unchanged
            until upload completes
          </p>
        </div>
      ) : (
        <div className="pvm-preview-workspace" data-testid="pvm-preview-workspace">
          <div className="pvm-preview-frame-wrap">
            <div className="pvm-preview-topline">
              <span>LOCAL PREVIEW — NOT UPLOADED</span>
              <span>16:9 REVIEW STAGE</span>
            </div>
            <div className="pvm-preview-stage">
              <video
                ref={videoRef}
                key={preview.objectUrl}
                src={preview.objectUrl}
                className="pvm-preview-video"
                data-testid="pvm-preview-video"
                controls
                playsInline
                preload="metadata"
                aria-label={`Local preview of ${preview.name}`}
                onLoadedMetadata={handleVideoMetadata}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
              />
            </div>
          </div>

          <div className="pvm-preview-meta-bar">
            <div className="pvm-meta-primary">
              <CheckCircle2 size={16} className="pvm-meta-check" aria-hidden="true" />
              <span className="pvm-filename" data-testid="pvm-preview-filename">
                {preview.name}
              </span>
            </div>
            <div className="pvm-meta-stats" data-testid="pvm-preview-stats">
              <span className="pvm-stat-item">
                <HardDrive size={13} aria-hidden="true" />
                <span data-testid="pvm-preview-size">{preview.sizeLabel}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="pvm-stat-item">
                Duration:{' '}
                <strong data-testid="pvm-preview-duration">
                  {durationUnavailable
                    ? 'Unavailable'
                    : formatVideoDuration(preview.durationSeconds)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="pvm-stat-item">Container: MP4 ({preview.majorBrand.trim()})</span>
            </div>
          </div>

          {uploadProgress && (
            <div
              className="pvm-upload-progress"
              data-testid="pvm-upload-progress"
              role="region"
              aria-live="polite"
              aria-label="Video upload progress"
            >
              <div className="pvm-progress-top">
                <span data-testid="pvm-upload-status">{uploadProgress.label}</span>
                <strong data-testid="pvm-upload-percent">{uploadProgress.percent}%</strong>
              </div>
              <div
                className="pvm-progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={uploadProgress.percent}
              >
                <div
                  className="pvm-progress-fill"
                  style={{ width: `${uploadProgress.percent}%` }}
                />
              </div>
              <div className="pvm-progress-foot">
                <span>
                  {formatFileSize(uploadProgress.loadedBytes)} /{' '}
                  {formatFileSize(uploadProgress.totalBytes)}
                </span>
                {uploadProgress.stage === 'uploading' && (
                  <button
                    type="button"
                    className="pvm-cancel-upload"
                    onClick={handleCancelUpload}
                    data-testid="pvm-cancel-upload-button"
                  >
                    CANCEL UPLOAD
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="pvm-preview-controls">
            <button
              type="button"
              className="primary-button pvm-control-btn pvm-publish-btn"
              onClick={() => void handleUploadAndPublish()}
              disabled={isBusy}
              data-testid="pvm-upload-publish-button"
            >
              <CloudUpload size={16} aria-hidden="true" />
              {uploadProgress
                ? `PUBLISHING (${uploadProgress.percent}%)`
                : publishedVideo
                  ? 'UPLOAD & REPLACE'
                  : 'UPLOAD & PUBLISH'}
            </button>
            <button
              type="button"
              className="secondary-button pvm-control-btn"
              onClick={() => void handleTogglePlayPause()}
              disabled={Boolean(uploadProgress)}
              data-testid="pvm-play-pause-button"
            >
              {isPlaying ? (
                <>
                  <Pause size={15} aria-hidden="true" /> PAUSE PREVIEW
                </>
              ) : (
                <>
                  <Play size={15} aria-hidden="true" /> PLAY PREVIEW
                </>
              )}
            </button>
            <button
              type="button"
              className="secondary-button pvm-control-btn"
              onClick={openFilePicker}
              disabled={isBusy}
              data-testid="pvm-replace-button"
            >
              <RefreshCw size={15} aria-hidden="true" /> CHOOSE ANOTHER
            </button>
            <button
              type="button"
              className="danger-button pvm-control-btn"
              onClick={clearSelection}
              disabled={isBusy}
              data-testid="pvm-remove-button"
            >
              <Trash2 size={15} aria-hidden="true" /> DISCARD SELECTION
            </button>
          </div>

          <p className="pvm-future-note">
            <Sparkles size={13} aria-hidden="true" /> Server checks verify your administrator
            identity, unique upload token, 45 MB limit, and binary MP4 container header before
            switching Screen 03 to the new video.
          </p>
        </div>
      )}
    </section>
  );
}
