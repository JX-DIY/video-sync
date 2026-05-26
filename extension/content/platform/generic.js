window.__videoSyncPlatform = 'generic';

function getVideoElement() {
  const videos = document.querySelectorAll('video');
  if (videos.length === 0) return null;
  if (videos.length === 1) return videos[0];

  let largest = videos[0];
  let largestArea = 0;
  for (const v of videos) {
    const area = (v.videoWidth || v.clientWidth) * (v.videoHeight || v.clientHeight);
    if (area > largestArea) { largestArea = area; largest = v; }
  }
  return largest;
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
