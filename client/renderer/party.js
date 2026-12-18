// Songs asked for on the phones or the TV. Videos orbit plays itself while Spotify waits.
const HANDOVER_BEFORE_END_SECONDS = 25;

const party = {
  items: [],
  item: null,
  since: 0,
  lastSent: '',
  line: [], // what waits in Spotify's own queue
  suggestions: [], // what the autopilot has ready
  // The suggestion that plays next: only when nobody asked for anything.
  suggestion() {
    return !this.line.length && !this.items.length ? this.suggestions[0] : undefined;
  },
  jumping: false, // while orbit skips Spotify to a chosen track
  handedFor: '',

  // Spotify plays its own requests; they are put in its queue shortly before the song ends.
  async handOver(moment) {
    if (this.handedFor === moment) return null;
    this.handedFor = moment;
    const wanted = this.items[0];
    const item = wanted ? await api.partyHandoff() : await api.autopilotHandoff();
    if (!item) {
      if (wanted) debugScreen.log(`niet in de spotify-wachtrij gekomen: ${wanted.title} (${wanted.by})`);
      return null;
    }
    debugScreen.log(`in de spotify-wachtrij: ${item.title} (${item.by})`);
    return item;
  },

  handToSpotify() {
    const state = current.spotify;
    if (this.item || this.jumping || useDemo || !state?.playing || !(this.items[0]?.uri || this.suggestion()) || this.line.length) return Promise.resolve(null);
    const left = state.duration - window.clipSync.livePosition(state, performance.now());
    return left > 0 && left <= HANDOVER_BEFORE_END_SECONDS ? this.handOver(current.key) : Promise.resolve(null);
  },

  // Spotify goes on with a track of its own queue, so the next request waits.
  hasPromise() {
    return this.line.length > 0;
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
    window.requestScreens.trackChanged();
    window.visuals.setPlaying(true);
    window.visuals.newTrack();
    debugScreen.log(`wachtlijst: ${item.title} (${item.by})`);
    if (!useDemo) api.addHistory({ title: item.title, artist: `aangevraagd door ${item.by}`, videoId: item.videoId });
    render();
    return true;
  },

  // The next queued song, or back to Spotify when the list is empty.
  async next() {
    if (this.jumping) return true;
    // Already in Spotify's queue: skipping there is enough.
    if (!this.item && this.line.length) return this.jump(this.line[0]);
    const due = this.items[0]?.uri ? this.items[0].id : !this.item && this.suggestion()?.uri;
    if (due) {
      const item = await this.handOver(`skip ${due}`);
      if (item) return this.jump(item);
    }
    if (!this.item) return this.startNext();
    this.since = performance.now();
    if (await this.startNext()) return true;
    this.stop();
    await sendSpotifyCommand('play');
    return false;
  },

  // Buttons that skip wait until Spotify has arrived at the chosen track.
  setJumping(on) {
    this.jumping = on;
    document.body.classList.toggle('jumping', on);
  },

  // A Spotify track, right now.
  async jump(track) {
    if (this.jumping) return true;
    this.setJumping(true);
    const had = Boolean(this.item);
    if (had) this.stop();
    const result = await api.lineJump({ uri: track.uri, title: track.title, by: track.by ?? track.artist, cover: track.cover }).catch(() => 'refused');
    this.setJumping(false);
    debugScreen.log(`naar spotify-nummer: ${track.title} (${result})`);
    if (result === 'waiting') window.toast('spotify heeft het nummer nog niet: het staat klaar');
    if (result === 'refused') window.toast('spotify doet het niet: speelt er iets, en is de koppeling goed?');
    if (result !== 'ok' && had) await sendSpotifyCommand('play');
    return result === 'ok';
  },

  // An artist or album takes the place of what Spotify was playing.
  async playContext(uri) {
    if (!await api.playContext(uri)) return false;
    if (this.item) this.stop();
    return true;
  },

  stop() {
    this.item = null;
    player.mute();
    player.stopVideo();
  },

  // Called on every poll while a queued song plays.
  follow(state) {
    // Someone pressed play in Spotify: Spotify wins.
    if (state.available && state.playing && performance.now() - this.since > 4000) {
      debugScreen.log(`spotify wint van de wachtlijst: ${state.artist} - ${state.title}`);
      this.stop();
    }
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
    byId('clipBar').hidden = full || veiled;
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

// Only now: it answers as soon as the scripts give it a moment, and needs the party.
window.styleScreen.attach({
  close: () => showPage(null),
  changed(view) {
    party.suggestions = view.suggestions;
    window.requestScreens.setAutopilot(view);
    const mood = view.styles.find((style) => style.id === view.active)?.mood || '';
    if (mood === styleMood) return;
    styleMood = mood;
    showMood();
  }
});
api.onPartyQueue((items) => { party.items = items; });
api.onLine((tracks) => { party.line = tracks; });
window.requestScreens.nowPlaying = () => (party.item ? { title: party.item.title, artist: `aangevraagd door ${party.item.by}`, source: 'youtube' } : current.spotify);
window.requestScreens.playTrack = async (track) => {
  await showPage(null);
  return party.jump(track);
};
window.requestScreens.playContext = async (uri) => {
  if (!await party.playContext(uri)) return false;
  await showPage(null);
  return true;
};
window.requestScreens.playNext = async (items) => {
  party.items = items;
  await showPage(null);
  const [first] = items;
  if (!first?.uri) return party.startNext();
  const item = await party.handOver(`now ${first.id} ${performance.now()}`);
  if (item) await party.jump(item);
  else window.toast('spotify doet het niet: speelt er iets, en is de koppeling goed?');
};
// Buttons pressed on the host phone.
api.onPartyCommand(({ type, value }) => {
  if (type === 'skip' && party.item) party.next();
  // The list arrived before this command, so the song the host picked is first.
  if (type === 'now') value ? window.requestScreens.playTrack(value) : window.requestScreens.playNext(party.items);
  if (type === 'play') window.requestScreens.playContext(value);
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
