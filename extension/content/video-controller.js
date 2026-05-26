function applyRemoteEvent(event) {
  const video = getVideoElement();
  if (!video) return;

  window.__videoSyncApplyingRemote = true;

  try {
    switch (event.action) {
      case 'play':
        if (event.currentTime !== undefined) {
          const diff = Math.abs(video.currentTime - event.currentTime);
          if (diff > 0.3) applySeek(video, event.currentTime);
        }
        if (event.playbackRate !== undefined) applyRate(video, event.playbackRate);
        if (video.paused) applyPlay(video);
        break;

      case 'pause':
        if (event.currentTime !== undefined) {
          const diff = Math.abs(video.currentTime - event.currentTime);
          if (diff > 0.3) applySeek(video, event.currentTime);
        }
        if (!video.paused) applyPause(video);
        break;

      case 'seek':
        if (event.currentTime !== undefined) applySeek(video, event.currentTime);
        break;

      case 'rate_change':
        if (event.playbackRate !== undefined) applyRate(video, event.playbackRate);
        break;

      case 'sync':
        if (!video.paused && event.paused) {
          applyPause(video);
        } else if (video.paused && !event.paused) {
          applyPlay(video);
        }
        if (event.currentTime !== undefined) {
          const diff = Math.abs(video.currentTime - event.currentTime);
          if (diff > 0.3) applySeek(video, event.currentTime);
        }
        if (event.playbackRate !== undefined) applyRate(video, event.playbackRate);
        break;

      default:
        break;
    }
  } finally {
    window.__videoSyncApplyingRemote = false;
  }
}
