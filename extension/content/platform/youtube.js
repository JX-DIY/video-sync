window.__videoSyncPlatform = 'youtube';

function getVideoElement() {
  return document.querySelector('video');
}

function getAllVideoElements() {
  const videos = document.querySelectorAll('video');
  return Array.from(videos).filter(v => {
    const src = (v.src || '').toLowerCase();
    return !src.includes('ad') && !src.includes('doubleclick') && !src.includes('googleads');
  });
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
