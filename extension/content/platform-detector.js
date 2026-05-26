function detectPlatform() {
  const hostname = window.location.hostname;

  if (hostname.includes('youtube.com') || hostname.includes('youtu.be')) {
    return 'youtube';
  }
  if (hostname.includes('bilibili.com')) {
    return 'bilibili';
  }

  const videos = document.querySelectorAll('video');
  if (videos.length > 0) return 'generic';

  return 'unknown';
}
