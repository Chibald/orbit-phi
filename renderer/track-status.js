// What the small status icon at the bottom shows, and its explanation on screen.
(function (root) {
  function trackStatus({ who, hasClipAudio, playing, isStalled, hasClip, visualsOnly, clipNote }) {
    if (hasClipAudio) return { icon: 'sound', text: `youtube leidt · ${who} pauze` };
    if (!playing) return { icon: 'pause', text: `${who} staat op pauze` };
    if (visualsOnly) return { icon: 'visual', text: `${who} · alleen visuals` };
    if (isStalled) return { icon: 'search', text: `${who} · de clip staat stil of laadt nog` };
    if (hasClip) return { icon: 'note', text: `${who} speelt` };
    const isSearching = clipNote === 'clip zoeken…';
    return { icon: isSearching ? 'search' : 'novideo', text: `${who} · ${clipNote}` };
  }

  const api = { trackStatus };
  if (typeof module !== 'undefined') module.exports = api;
  else root.trackStatus = api;
})(this);
