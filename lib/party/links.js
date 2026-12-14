// Recognises YouTube video ids and links. Nothing else is accepted, and no link is ever fetched.
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const WATCH_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'];

const isVideoId = (value) => typeof value === 'string' && VIDEO_ID.test(value);

const looksLikeLink = (text) => /^\s*(https?:\/\/|www\.|(m\.|music\.)?youtu(be\.com|\.be)\/)/i.test(String(text));

// Returns the video id of a YouTube link, or null.
function parseYouTubeLink(text) {
  let value = String(text || '').trim();
  if (!value || value.length > 300) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = `https://${value}`;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  let id = null;
  if (url.hostname === 'youtu.be') id = parts[0];
  else if (WATCH_HOSTS.includes(url.hostname)) {
    if (parts[0] === 'watch') id = url.searchParams.get('v');
    else if (['shorts', 'embed', 'live'].includes(parts[0])) id = parts[1];
  }
  return isVideoId(id) ? id : null;
}

module.exports = { isVideoId, looksLikeLink, parseYouTubeLink };
