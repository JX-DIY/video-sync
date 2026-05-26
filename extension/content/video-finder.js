function findVideo(timeoutMs) {
  timeoutMs = timeoutMs || 30000;
  return new Promise((resolve, reject) => {
    const existing = getVideoElement();
    if (existing) return resolve(existing);

    let timer;
    const observer = new MutationObserver(() => {
      const video = getVideoElement();
      if (video) {
        observer.disconnect();
        clearTimeout(timer);
        resolve(video);
      }
    });

    const root = document.body || document.documentElement;
    if (root) {
      observer.observe(root, { childList: true, subtree: true });
    }

    timer = setTimeout(() => {
      observer.disconnect();
      reject(new Error('Timeout waiting for video element'));
    }, timeoutMs);
  });
}

function watchVideoChanges(onNewVideo, onVideoRemoved) {
  let currentVideo = getVideoElement();

  const observer = new MutationObserver(() => {
    const video = getVideoElement();
    if (video && video !== currentVideo) {
      if (currentVideo) onVideoRemoved(currentVideo);
      currentVideo = video;
      onNewVideo(video);
    } else if (!video && currentVideo) {
      onVideoRemoved(currentVideo);
      currentVideo = null;
    }
  });

  const root = document.body || document.documentElement;
  if (root) {
    observer.observe(root, { childList: true, subtree: true });
  }

  return observer;
}
