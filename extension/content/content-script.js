(function () {
  if (window.__videoSyncContentLoaded) return;
  window.__videoSyncContentLoaded = true;

  let activeVideo = null;
  let observer = null;
  let isCapturing = false;

  async function init() {
    const platform = detectPlatform();
    if (platform === 'unknown') return;

    try {
      activeVideo = await findVideo();
    } catch {
      return;
    }

    chrome.runtime.sendMessage({
      type: 'video_detected',
      platform,
      frameInfo: { isTopFrame: window === window.top }
    });

    observer = watchVideoChanges(
      (newVideo) => {
        activeVideo = newVideo;
        chrome.runtime.sendMessage({ type: 'video_detected', platform: detectPlatform() });
        if (isCapturing) startCapturing(activeVideo);
      },
      (oldVideo) => {
        if (isCapturing) stopCapturing();
        chrome.runtime.sendMessage({ type: 'video_lost' });
      }
    );
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'start_capture') {
      if (activeVideo) {
        startCapturing(activeVideo);
        isCapturing = true;
      }
    }
    if (msg.type === 'stop_capture') {
      stopCapturing();
      isCapturing = false;
    }
    if (msg.type === 'apply_event') {
      applyRemoteEvent(msg.event);
    }
  });

  init();
})();
