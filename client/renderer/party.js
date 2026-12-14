// Songs asked for on the phones or the TV. Videos orbit plays itself while Spotify waits.
const HANDOVER_BEFORE_END_SECONDS = 25;

const party = {
  items: [],
  item: null,
  since: 0,
  lastSent: '',
  promised: '', // a request that was just put in Spotify's queue and has not started yet
  handedFor: '',

  // Spotify plays its own requests; they are put in its queue shortly before the song ends.
  async handOver(moment) {
    if (this.handedFor === moment) return null;
    this.handedFor = moment;
    const item = await api.partyHandoff();
    if (!item) return null;
    this.promised = item.uri;
    debugScreen.log(`in de spotify-wachtrij: ${item.title} (${item.by})`);
    return item;
  },

  handToSpotify() {
    const state = current.spotify;
    if (this.item || useDemo || !state?.playing || !this.items[0]?.uri || this.promised) return Promise.resolve(null);
    const left = state.duration - window.clipSync.livePosition(state, performance.now());
    return left > 0 && left <= HANDOVER_BEFORE_END_SECONDS ? this.handOver(current.key) : Promise.resolve(null);
  },

  takePromise() {
    const had = Boolean(this.promised);
    this.promised = '';
    return had;
  },

  async startNext() {
    if (this.items[0]?.uri) return false; // that one is for Spotify
    const item = await api.partyTake();
    if (!item) return false;
    if (current.hasClipAudio) muteClip();
    // Forget the Spotify track, so it is loaded afresh when Spotify takes over again.
    Object.assign(current, { key: '', track: null, clips: [], clip: 0, loadedId: item.videoId, clipNote: '', next: null, visualsOnly: false });
    this.item = item;
    this.since = performance.now();
    await sendSpotifyCommand('pause');
    if (this.item !== item) return true;
    veil();
    player.loadVideoById({ videoId: item.videoId });
    player.unMute();
    player.setVolume(100);
    window.nowPlaying.change(`queue:${item.videoId}`, { title: item.title, artist: `aangevraagd door ${item.by}`, cover: `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg` });
    window.visuals.setPlaying(true);
    window.visuals.newTrack();
    debugScreen.log(`wachtlijst: ${item.title} (${item.by})`);
    if (!useDemo) api.addHistory({ title: item.title, artist: `aangevraagd door ${item.by}` });
    render();
    return true;
  },

  // The next queued song, or back to Spotify when the list is empty.
  async next() {
    // Already in Spotify's queue: skipping there is enough.
    const isWaiting = Boolean(this.promised) && !this.item;
    if (isWaiting || (this.items[0]?.uri && await this.handOver(`skip ${this.items[0].id}`))) {
      if (this.item) this.stop();
      await sendSpotifyCommand('next');
      await sendSpotifyCommand('play');
      return true;
    }
    if (!this.item) return this.startNext();
    this.since = performance.now();
    if (await this.startNext()) return true;
    this.stop();
    await sendSpotifyCommand('play');
    return false;
  },

  stop() {
    this.item = null;
    player.mute();
    player.stopVideo();
  },

  // Called on every poll while a queued song plays.
  follow(state) {
    // Someone pressed play in Spotify: Spotify wins.
    if (state.available && state.playing && performance.now() - this.since > 4000) this.stop();
  },

  render() {
    const full = ['wifi', 'join', 'settings', 'clips'].includes(page);
    const veiled = isVeiled();
    const duration = player.getDuration() || this.item.duration || 1;
    byId('clip').hidden = full;
    byId('clip').classList.toggle('veiled', veiled);
    window.visuals.setClipShown(!full && !veiled);
    byId('clip').classList.toggle('large', page === null);
    byId('cover').hidden = false;
    byId('nowPlaying').hidden = page === 'wifi' || page === 'join';
    for (const id of ['backToSpotify', 'listenToClip', 'nextClip', 'thumbUp', 'thumbDown', 'visualsOnly', 'visualsOnlyTools']) byId(id).hidden = true;
    byId('clipBar').hidden = full;
    placeClip(veiled);
    byId('progress').style.width = `${Math.min(100, (scrubbing ?? player.getCurrentTime() / duration) * 100)}%`;
    window.nowPlaying.setStatus({ icon: 'queue', text: 'uit de wachtlijst · spotify wacht' });
    announceNext(duration, player.getCurrentTime());
  },

  // Tells the phones what is on screen, only when it changed.
  report(state) {
    const clip = current.clips[current.clip];
    const info = this.item
      ? { title: this.item.title, artist: this.item.by, cover: byId('cover').src, source: 'queue', clipTitle: this.item.title }
      : state ? { title: state.title, artist: state.artist, cover: state.cover || '', source: 'spotify', clipTitle: clip?.title || '' } : null;
    const text = JSON.stringify(info);
    if (text === this.lastSent) return;
    this.lastSent = text;
    api.partyNow(info);
  }
};

api.onPartyQueue((items) => { party.items = items; });
window.requestScreens.nowPlaying = () => (party.item ? { title: party.item.title, artist: `aangevraagd door ${party.item.by}` } : current.spotify);
window.requestScreens.playNext = async (items) => {
  party.items = items;
  await showPage(null);
  await party.next();
};
// Buttons pressed on the host phone.
api.onPartyCommand(({ type, value }) => {
  if (type === 'skip' && party.item) party.next();
  if (party.item) return;
  if (type === 'nudge') nudge(value);
  const clip = current.clips[current.clip];
  if (type === 'rate' && clip && ratingOf(clip.id) !== value) rate(value);
});

// ---------- A website or photos a guest put on the TV ----------
let isSharedSite = false;

api.onPartyShare(async (shown) => {
  if (shown?.kind === 'photos') {
    isSharedSite = false; // closing the page for the photos must not clear them
    await window.webScreen.close();
    await showPage(null);
    return window.photoViewer.show(shown);
  }
  window.photoViewer.hide();
  if (shown) {
    await showPage(null);
    await window.webScreen.open(shown.url, shown.by);
    isSharedSite = true;
  } else if (isSharedSite) {
    isSharedSite = false;
    await window.webScreen.close();
  }
});
window.photoViewer.onClose = () => api.partyShareClear();
window.webScreen.onClose = () => {
  // Closed on the TV itself: the phones should know too.
  if (isSharedSite) api.partyShareClear();
  isSharedSite = false;
};
