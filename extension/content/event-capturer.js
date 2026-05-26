let capturedVideo = null;
let eventListeners = [];
let seekDebounceTimer = null;
const SEEK_DEBOUNCE_MS = 200;

function startCapturing(video) {
  stopCapturing();
  capturedVideo = video;

  const onPlay = () => {
    if (window.__videoSyncApplyingRemote) return;
    sendEvent('play');
  };

  const onPause = () => {
    if (window.__videoSyncApplyingRemote) return;
    sendEvent('pause');
  };

  const onSeeked = () => {
    if (window.__videoSyncApplyingRemote) return;
    clearTimeout(seekDebounceTimer);
    seekDebounceTimer = setTimeout(() => sendEvent('seek'), SEEK_DEBOUNCE_MS);
  };

  const onRateChange = () => {
    if (window.__videoSyncApplyingRemote) return;
    sendEvent('rate_change');
  };

  video.addEventListener('play', onPlay);
  video.addEventListener('pause', onPause);
  video.addEventListener('seeked', onSeeked);
  video.addEventListener('ratechange', onRateChange);

  eventListeners = [
    { event: 'play', fn: onPlay },
    { event: 'pause', fn: onPause },
    { event: 'seeked', fn: onSeeked },
    { event: 'ratechange', fn: onRateChange }
  ];
}

function stopCapturing() {
  if (capturedVideo) {
    eventListeners.forEach(({ event, fn }) => {
      capturedVideo.removeEventListener(event, fn);
    });
    capturedVideo = null;
  }
  eventListeners = [];
  clearTimeout(seekDebounceTimer);
}

function sendEvent(action) {
  if (!capturedVideo) return;
  const state = getVideoState(capturedVideo);
  chrome.runtime.sendMessage({
    type: 'local_event',
    event: {
      action,
      currentTime: state.currentTime,
      playbackRate: state.playbackRate,
      duration: state.duration,
      senderTime: Date.now()
    }
  });
}
