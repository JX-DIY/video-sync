window.__videoSyncPlatform = 'bilibili';

function getVideoElement() {
  return document.querySelector('video');
}

function getAllVideoElements() {
  return Array.from(document.querySelectorAll('video'));
}

function getVideoState(video) {
  return {
    currentTime: video.currentTime,
    duration: video.duration,
    paused: video.paused,
    playbackRate: video.playbackRate,
    ended: video.ended
  };
}

function applyPlay(video) { video.play().catch(() => {}); }
function applyPause(video) { video.pause(); }
function applySeek(video, time) { if (isFinite(time)) video.currentTime = time; }
function applyRate(video, rate) { if (rate > 0 && isFinite(rate)) video.playbackRate = rate; }
