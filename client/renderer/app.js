const byId = (id) => document.getElementById(id);
const api = window.orbit;

const logoSvg = (phi) => `<svg viewBox="0 0 64 64" aria-hidden="true">${phi ? '<g class="phi" fill="none" stroke="#ea4c36" stroke-width="5" stroke-linecap="round"><ellipse cx="32" cy="33" rx="20" ry="16"/><path d="M32 6 L32 60"/></g>' : ''}<g fill="none" stroke="#eeeaf0" stroke-width="5" stroke-linecap="round"><path class="a" pathLength="100" d="M32 6 A26 26 0 1 1 8 42"/><path class="b" pathLength="100" d="M32 18 A14 14 0 1 0 45 38"/></g><circle class="core" cx="32" cy="32" r="6" fill="#ea4c36"/></svg>`;
byId('logo').innerHTML = logoSvg(false);
byId('splashLogo').innerHTML = logoSvg(true);

// Sample tracks to try orbit without Spotify (for example on a Mac).
const demo = {
  tracks: [
    { artist: 'Stromae', title: 'Papaoutai', duration: 232 },
    { artist: 'Daft Punk', title: 'Get Lucky', duration: 369 },
    { artist: 'Fatboy Slim', title: 'Praise You', duration: 323 }
  ],
  index: 0, playing: true, position: 0, at: performance.now(),
  getState() {
    const now = performance.now();
    if (this.playing) this.position += (now - this.at) / 1000;
    this.at = now;
    if (this.position >= this.tracks[this.index].duration) this.skip();
    return { available: true, playing: this.playing, position: this.position, ...this.tracks[this.index] };
  },
  skip() { this.index = (this.index + 1) % this.tracks.length; this.position = 0; },
  sendCommand(name, value) {
    this.getState();
    if (name === 'seek') this.position = value;
    else if (name === 'next' || name === 'previous') {
      this.index = (this.index + (name === 'next' ? 1 : this.tracks.length - 1)) % this.tracks.length;
      this.position = 0;
      this.playing = true;
    } else this.playing = name === 'play';
  }
};

let useDemo = false;
let settings;
const getSpotifyState = async () => (useDemo ? demo.getState() : api.spotifyState());
// One command at a time, so a quick "play" can never overtake the "pause" before it.
let commands = Promise.resolve();
const sendSpotifyCommand = (name, value) => (commands = commands
  .then(() => (useDemo ? demo.sendCommand(name, value) : api.spotifyCommand(name, value)))
  .catch((error) => console.error(error)));

// ---------- YouTube ----------
let player, playerReady = false;
// Seconds to aim ahead, adjusted while playing. Loading a video takes longer than jumping within it.
const leads = { load: 1, jump: 0.3 };

// YouTube can switch a caption track on late, so this is also checked on every poll.
function hideCaptions() {
  if (!player.getOption?.('captions', 'track')?.languageCode) return;
  player.setOption('captions', 'track', {});
  player.unloadModule('captions');
}
function loadYouTubeApi() {
  const script = document.createElement('script');
  script.src = 'https://www.youtube.com/iframe_api';
  script.onerror = () => { script.remove(); toast('YouTube niet bereikbaar'); setTimeout(loadYouTubeApi, 10000); };
  document.head.append(script);
}
window.onYouTubeIframeAPIReady = () => {
  player = new YT.Player('player', {
    width: '100%', height: '100%',
    playerVars: { cc_load_policy: 0, controls: 0, rel: 0, fs: 0, disablekb: 1, iv_load_policy: 3, playsinline: 1 },
    events: {
      onReady: () => { playerReady = true; },
      onApiChange: hideCaptions,
      onError: (event) => {
        debugScreen.log(`YouTube weigert ${current.loadedId} (fout ${event.data})`);
        // YouTube can report the same failure twice: skip only the video that is loaded now.
        const failed = player.getVideoData?.()?.video_id;
        if (failed && failed !== current.loadedId) return;
        if (party.item) {
          toast(`${party.item.title} kan hier niet afspelen`);
          return party.next();
        }
        // 100: removed or private, 101 and 150: not allowed on other sites.
        if ([100, 101, 150].includes(event.data)) api.markGone(current.key, current.loadedId);
        clipFailed();
      },
      onStateChange: (event) => {
        if (event.data === YT.PlayerState.PLAYING) { veil(); hideCaptions(); }
        if (event.data === YT.PlayerState.ENDED) {
          if (party.item) party.next();
          else if (current.hasClipAudio) returnToSpotify('next');
          else player.playVideo();
        }
      }
    }
  });
};
loadYouTubeApi();

// ---------- Current track ----------
const current = { key: '', track: null, clips: [], clip: 0, loadedId: '', hasClipAudio: false, offset: 0, lastSeek: 0, spotify: null, listened: 0, logged: false, mood: 'wave', genreMood: 'wave', measured: true, clipNote: '', rate: 1, profiles: {}, next: null, visualsOnly: false, handoverUntil: 0, playingSince: 0, motionChecked: '', stillSeenAt: 0, seenPolls: 0, progress: 0, hasListened: false, fromMemory: false, chosenByUser: false, landing: 'load', isSettled: false, loadedAt: 0 };
const MAX_SETTLE_MS = 20000; // after this a new clip is shown even when it is not quite in step
// YouTube shows its title and pause button for a few seconds after every start or jump.
const VEIL_MS = 6000;
let veiledUntil = 0;
const veil = () => { veiledUntil = performance.now() + VEIL_MS; };
// The clip keeps playing while veiled; a paused or loading player stays out of sight too.
const isVeiled = () => performance.now() < veiledUntil || !playerReady || player.getPlayerState() !== YT.PlayerState.PLAYING || isSettling();
// A new clip of this song stays out of sight until it runs in step, so it does not jump on screen.
const isSettling = () => !current.isSettled && !current.hasClipAudio && Boolean(current.spotify?.playing)
  && Boolean(current.clips[current.clip]?.match) && performance.now() - current.loadedAt < MAX_SETTLE_MS;
const stillVideos = new Set(); // videos that turned out to show only a still picture
let page = null;

function toast(text) {
  byId('toast').textContent = text;
  byId('toast').hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { byId('toast').hidden = true; }, 3000);
}

// A first idea of the shift from SponsorBlock and the lengths, kept in the profile.
async function estimateShift(clip) {
  const { key, track } = current;
  if (!clip || current.profiles[clip.id]?.source) return;
  const found = await api.estimateOffset({ artist: track.artist, title: track.title, duration: track.duration },
    { id: clip.id, title: clip.title, duration: clip.duration });
  if (!found || current.key !== key || current.profiles[clip.id]?.source) return;
  current.profiles[clip.id] = { ...current.profiles[clip.id], ...found };
  if (current.loadedId === clip.id) { current.offset = found.offset; current.lastSeek = 0; }
  debugScreen.log(`verschuiving ${found.offset.toFixed(1)} s (${found.source}, ${Math.round(found.confidence * 100)}%)`);
  await api.saveOffset(key, clip.id, { ...found, ...clipDetails(clip) });
}

function loadClip(at) {
  const clip = current.clips[current.clip];
  if (!clip || !playerReady || current.visualsOnly) return;
  window.audioSync.stop();
  setRate(1);
  current.lastSeek = performance.now();
  current.loadedId = clip.id;
  current.measured = false;
  current.landing = 'load';
  current.isSettled = false;
  current.loadedAt = current.lastSeek;
  current.offset = current.profiles[clip.id]?.offset || 0;
  debugScreen.log(`clip ${current.clip + 1}/${current.clips.length}: ${clip.title || clip.id}`);
  current.playingSince = 0;
  current.motionChecked = '';
  current.stillSeenAt = 0;
  veil();
  if (!current.hasClipAudio) player.mute(); // before loading, so a new clip never blurts out
  const start = at + (current.hasClipAudio ? 0 : current.offset + leads.load);
  player.loadVideoById({ videoId: clip.id, startSeconds: start > 0 && start < clip.duration - 5 ? start : 0 });
}

function setRate(rate) {
  if (!playerReady || rate === current.rate) return;
  current.rate = rate;
  player.setPlaybackRate(rate);
}

// Where a newly loaded clip should start.
const clipStart = () => {
  if (current.hasClipAudio) return player.getCurrentTime();
  return current.spotify ? window.clipSync.livePosition(current.spotify, performance.now()) : 0;
};

function loadTrack(track, key) {
  scorePlayedThrough();
  Object.assign(current, { seenPolls: 0, progress: 0, hasListened: false, fromMemory: false });
  nextCheckAt = performance.now() + 3000;
  Object.assign(current, { key, track, clips: [], clip: 0, loadedId: '', listened: 0, logged: false, offset: 0, clipNote: 'clip zoeken…', motionChecked: '', chosenByUser: false, next: null, visualsOnly: false });
  byId('rememberVisualsOnly').checked = false;
  if (current.hasClipAudio) {
    muteClip();
    if (!track.playing) sendSpotifyCommand('play'); // we paused Spotify, so we start it again
  }
  window.nowPlaying.change(key, track);
  window.requestScreens.trackChanged();
  window.visuals.newTrack();
  if (playerReady) { player.stopVideo(); }
  prepareClips(track, key).catch((error) => console.error(error));
  applyMood(track).catch((error) => console.error(error));
}

// Songs the user once chose to watch without a clip are not searched for.
async function prepareClips(track, key) {
  const isRemembered = settings?.clips === false ? false : await api.isVisualsOnly(key);
  if (current.track !== track) return;
  if (settings?.clips === false) { // clips are off for everything: nothing is searched
    current.visualsOnly = true;
    return render();
  }
  if (!isRemembered) return searchClips(track, key);
  current.visualsOnly = true;
  byId('rememberVisualsOnly').checked = true;
  render();
}

// ---------- Only the visuals, for this song ----------
async function showOnlyVisuals() {
  if (party.item) return;
  if (current.hasClipAudio) await returnToSpotify('play');
  window.audioSync.stop();
  current.visualsOnly = true;
  current.loadedId = '';
  if (playerReady) player.stopVideo();
  render();
}

function showClipAgain() {
  current.visualsOnly = false;
  if (byId('rememberVisualsOnly').checked) api.setVisualsOnly(current.key, false);
  byId('rememberVisualsOnly').checked = false;
  if (!current.track) return render();
  if (!current.clips.length) {
    current.clipNote = 'clip zoeken…';
    searchClips(current.track, current.key).catch((error) => console.error(error));
  } else loadClip(clipStart());
  render();
}

// ---------- Points ----------
async function givePoints(key, clip, points) {
  if (!clip || useDemo) return;
  const profiles = current.profiles;
  const total = await api.addPoints(key, clip.id, points, clipDetails(clip));
  profiles[clip.id] = { ...profiles[clip.id], points: total };
  debugScreen.log(`punten ${points > 0 ? '+' : ''}${points} (nu ${total}): ${clip.title || clip.id}`);
}

function scorePlayedThrough() {
  const clip = current.clips[current.clip];
  if (!clip || !window.clipScore.wasPlayedThrough({ progress: current.progress, seenSeconds: current.seenPolls / 2 })) return;
  givePoints(current.key, clip, window.clipScore.EVENT_POINTS.playedThrough).catch((error) => console.error(error));
}

// ---------- The next song ----------
// With a linked account the clips of the next song are looked up while this one plays.
// Searches and still checks are remembered, so starting that song later costs no time.
const NEXT_CHECK_MS = 15000;
let nextCheckAt = 0;
let preparedKey = '';

async function prepareNext() {
  if (useDemo || party.item || performance.now() < nextCheckAt) return;
  nextCheckAt = performance.now() + NEXT_CHECK_MS;
  const playing = current.key;
  // The suggestion of the autopilot goes before whatever Spotify has lined up itself.
  const next = party.suggestion() || await api.nextTrack();
  if (current.key === playing) current.next = next;
  if (!next) return;
  const key = `${next.artist}|${next.title}`.toLowerCase();
  if (key === current.key || key === preparedKey) return;
  preparedKey = key;
  window.requestScreens.trackChanged();
  // The facts too, so the first card is not late while the server writes them.
  if (settings?.extra === 'facts') api.factsGet(next.artist, next.title).catch(() => null);
  if (settings?.extra === 'karaoke') api.lyricsGet(next.artist, next.title, next.duration).catch(() => null);
  if (window.clipScore.knownClips(await api.trackProfiles(key)).length) return debugScreen.log(`volgende is bekend: ${next.artist} - ${next.title}`);
  const [found, saved] = await Promise.all([api.clips(next), api.trackProfiles(key)]);
  if (!found.length) { preparedKey = ''; return; }
  const stills = new Set(await api.stillClips(found.map((clip) => clip.id)));
  const [first] = window.clipOrder.orderClips(found, saved, stills);
  debugScreen.log(`volgende klaargezet: ${next.artist} - ${next.title}`);
  if (!first || saved[first.id]?.source) return;
  const shift = await api.estimateOffset({ artist: next.artist, title: next.title, duration: next.duration },
    { id: first.id, title: first.title, duration: first.duration });
  if (shift) await api.saveOffset(key, first.id, { ...shift, ...clipDetails(first) });
}

// The genre chooses the look of the visuals; the sound drives the movement.
async function applyMood(track) {
  const { mood } = await api.genre({ artist: track.artist, title: track.title });
  if (current.track !== track) return;
  current.genreMood = mood;
  showMood();
  debugScreen.log(`sfeer: ${current.mood}`);
}

// A style of the evening decides the look; without one the genre of the song does.
let styleMood = '';
function showMood() {
  current.mood = styleMood || current.genreMood;
  if (page !== 'wifi' && page !== 'join') window.visuals.setMood(current.mood);
}

const clipDetails = (clip) => ({ title: clip.title, duration: clip.duration, match: clip.match, score: clip.score });

// The first proven clip that YouTube still has, with the other proven ones behind it.
async function recallClips(track, key) {
  const saved = await api.trackProfiles(key);
  const known = window.clipScore.knownClips(saved);
  while (known.length && !await api.clipAvailable(known[0].id)) {
    const gone = known.shift();
    saved[gone.id].gone = true;
    api.markGone(key, gone.id);
    debugScreen.log(`bekende clip bestaat niet meer: ${gone.title || gone.id}`);
  }
  if (current.track !== track || !known.length) return false;
  Object.assign(current, { profiles: saved, clips: known, clip: 0, fromMemory: true });
  debugScreen.log(`bekende clip, niet gezocht: ${known[0].title || known[0].id}`);
  loadClip(clipStart());
  render();
  return true;
}

// Forget what we remembered and search again, for another clip or when the known one is lost.
// With `previous` (the clip that was pushed away) it stays available behind whatever is found.
function searchAgain(previous = null) {
  Object.assign(current, { clips: [], clip: 0, loadedId: '', fromMemory: false, clipNote: 'clip zoeken…', chosenByUser: Boolean(previous) });
  player.stopVideo();
  render();
  searchClips(current.track, current.key, { fresh: true, previous }).catch((error) => console.error(error));
}

// Runs next to the polling, and tries again when a search comes back empty.
async function searchClips(track, key, { fresh = false, previous = null } = {}) {
  if (!fresh && await recallClips(track, key)) return;
  for (const delay of [0, 5000, 20000, 60000]) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (current.track !== track) return; // another track started in the meantime
    const startedAt = performance.now();
    const [found, saved] = await Promise.all([api.clips({ artist: track.artist, title: track.title, duration: track.duration }), api.trackProfiles(key)]);
    if (current.track !== track) return;
    current.profiles = saved;
    // Meanwhile already estimate the shift of the likeliest one.
    const likeliest = found.find((clip) => clip.match && saved[clip.id]?.rating !== 'down' && !stillVideos.has(clip.id));
    const estimated = estimateShift(likeliest).catch((error) => console.error(error));
    // Look beforehand which ones are still pictures, so they never appear on screen.
    const stills = await Promise.race([api.stillClips(found.map((clip) => clip.id)), new Promise((resolve) => setTimeout(resolve, 6000, []))]);
    if (current.track !== track) return;
    stills.forEach((id) => stillVideos.add(id));
    const clips = window.clipOrder.orderClips(found.filter((clip) => clip.id !== previous?.id), saved, stillVideos);
    if (previous) {
      if (!clips.length) toast('geen andere clip gevonden');
      clips.push(previous);
    }
    debugScreen.log(`${found.length} clips gevonden, ${found.filter((clip) => saved[clip.id]?.rating === 'down').length} afgekeurd, ${stills.length} stilstaand`);
    if (!clips.length) {
      current.clipNote = found.length ? 'geen bewegende clip van dit nummer' : 'geen clip gevonden';
      if (found.length) return render();
      continue;
    }
    // Wait briefly for the shift, so the clip does not have to jump right after it appears.
    const estimate = clips[0].id === likeliest?.id ? estimated : estimateShift(clips[0]).catch((error) => console.error(error));
    await Promise.race([estimate, new Promise((resolve) => setTimeout(resolve, 2500))]);
    if (current.track !== track) return;
    current.clips = clips; // only now: the polling loads a clip as soon as it is listed
    debugScreen.log(`clip gekozen na ${((performance.now() - startedAt) / 1000).toFixed(1)} s`);
    loadClip(clipStart());
    render();
    return;
  }
}

function clipFailed() {
  if (current.hasClipAudio) { returnToSpotify('play'); toast('deze clip kan niet: spotify speelt weer'); }
  current.clips.splice(current.clip, 1);
  if (!current.clips.length && current.fromMemory) return searchAgain();
  if (!current.clips.length) current.clipNote = 'youtube speelt de gevonden clips niet af';
  current.clip = 0;
  loadClip(clipStart());
  render();
}

function nextClip() {
  if (current.visualsOnly) return;
  // Only the known clip is there: search for something else.
  const needsSearch = current.fromMemory && current.clips.length === 1;
  if (current.clips.length < 2 && !needsSearch) return toast('geen andere clip gevonden');
  // A new clip always starts muted; Spotify takes the sound back.
  if (current.hasClipAudio) returnToSpotify('play');
  if (current.seenPolls) givePoints(current.key, current.clips[current.clip], window.clipScore.EVENT_POINTS.skipped).catch((error) => console.error(error));
  current.seenPolls = 0;
  if (needsSearch) return searchAgain(current.clips[0]);
  current.clip = (current.clip + 1) % current.clips.length;
  current.chosenByUser = true; // no automatic skipping after this
  estimateShift(current.clips[current.clip]).catch((error) => console.error(error));
  if (playerReady) loadClip(clipStart());
}

// Where on screen to look: the clip itself, and a piece of the visuals left of it.
function motionAreas() {
  const clip = byId('clip').getBoundingClientRect();
  const stage = byId('stage').getBoundingClientRect();
  const scale = stage.width / 1280;
  return [
    { x: clip.x + clip.width * 0.05, y: clip.y + clip.height * 0.05, width: clip.width * 0.9, height: clip.height * 0.9 },
    { x: stage.x + 150 * scale, y: stage.y + 250 * scale, width: 80 * scale, height: 160 * scale }
  ];
}

const STILL_AGAIN_MS = 10000;
const COLOR_MS = 600;

// For the ambilight setting: keeps telling the visuals which colour the clip has.
async function followClipColor() {
  const isSeen = visualChoices?.orbit.ambilight && !byId('clip').hidden && !isVeiled() && !isClipFull
    && (page === null || page === 'visualSettings') && !window.webScreen.isOpen;
  try {
    window.visuals.setClipColor(isSeen ? await api.clipColor(motionAreas()[0]) : null);
  } catch (error) {
    debugScreen.log(`kleur uit de clip lukt niet: ${error.message}`);
  }
  setTimeout(followClipColor, COLOR_MS);
}

// Once a muted clip has played a few seconds, look whether it moves; if not, try the next one.
async function checkClipMotion() {
  const id = current.loadedId;
  if (performance.now() - current.stillSeenAt < STILL_AGAIN_MS) return;
  if (page === 'visualSettings' || isClipFull) return; // the piece of visuals that is compared with is covered
  if (current.motionChecked === id || current.fromMemory || current.chosenByUser || current.hasClipAudio || byId('clip').hidden || window.webScreen.isOpen) return;
  if (isVeiled()) { current.playingSince = 0; return; }
  if (player.getPlayerState() !== YT.PlayerState.PLAYING) { current.playingSince = 0; return; }
  current.playingSince ||= performance.now();
  if (performance.now() - current.playingSince < 1000) return; // let the fade-in finish
  current.motionChecked = id;
  const track = current.track;
  const startedAt = player.getCurrentTime();
  const result = await api.clipMotion(...motionAreas());
  const isStale = current.track !== track || current.loadedId !== id || current.chosenByUser || current.hasClipAudio
    || byId('clip').hidden || isVeiled() || window.webScreen.isOpen;
  if (isStale) return;
  // A stalled player also shows one picture: that says nothing about the video.
  const isStalled = player.getCurrentTime() - startedAt < 2;
  debugScreen.log(`bewegingscontrole ${id}: ${isStalled ? 'speler hapert' : result}`);
  if (isStalled) { current.motionChecked = ''; current.playingSince = 0; return; } // look again shortly
  if (result !== 'still') return;
  // Only a picture that is still twice, some time apart, counts.
  if (!current.stillSeenAt) {
    current.stillSeenAt = performance.now();
    current.motionChecked = '';
    current.playingSince = 0;
    return;
  }
  stillVideos.add(id);
  current.clips = window.clipOrder.orderClips(current.clips, current.profiles, stillVideos);
  current.clip = 0;
  if (current.clips.length) return loadClip(clipStart());
  current.clipNote = 'geen bewegende clip van dit nummer';
  current.loadedId = '';
  player.stopVideo();
  render();
}

// ---------- Who has the sound ----------
function muteClip() {
  window.audioSync.stop();
  setRate(1);
  current.hasClipAudio = false;
  if (playerReady) player.mute();
}

// Spotify needs a moment to report that it plays again after the clip had the sound.
const HANDOVER_MS = 4000;

async function returnToSpotify(command) {
  if (!current.hasClipAudio) return;
  // Spotify goes on where the clip is now, so the clip does not have to jump back (which hides it).
  const clip = clipNow();
  const position = playerReady && clip ? player.getCurrentTime() - current.offset : -1;
  const keepsPlace = command === 'play' && clip?.match && position >= 0 && position < (current.spotify?.duration || 0) - 5;
  muteClip();
  if (command === 'play') current.handoverUntil = performance.now() + HANDOVER_MS;
  if (keepsPlace) {
    current.isSettled = true;
    current.spotify = { ...current.spotify, position, playing: true, readAt: performance.now() };
    await sendSpotifyCommand('seek', position);
  }
  await sendSpotifyCommand(command);
  current.lastSeek = performance.now();
  render();
}

async function toggleClipAudio() {
  if (current.hasClipAudio) return returnToSpotify('play');
  if (party.item || !playerReady || !current.clips.length || current.visualsOnly) return;
  current.hasClipAudio = true;
  if (!current.hasListened) givePoints(current.key, current.clips[current.clip], window.clipScore.EVENT_POINTS.listened).catch((error) => console.error(error));
  current.hasListened = true;
  window.audioSync.stop();
  setRate(1); // never heard at another speed
  current.clipAudioSince = Infinity; // until Spotify has really paused
  const track = current.track;
  await sendSpotifyCommand('pause');
  // Things may have changed while we waited for Spotify.
  if (current.track !== track) return sendSpotifyCommand('play');
  if (!current.hasClipAudio) return;
  current.clipAudioSince = performance.now();
  player.unMute();
  player.setVolume(100);
  player.playVideo();
  render();
}

async function poll() {
  try {
    const state = await getSpotifyState();
    current.spotify = state.available ? { ...state, readAt: performance.now() } : null;
    if (party.item) {
      party.follow(state);
    } else if (state.available && !party.jumping) { // songs skipped past on the way are not loaded
      const key = `${state.artist}|${state.title}`.toLowerCase();
      // The previous song is over and somebody asked for something: that goes first.
      const isPromised = key !== current.key && party.hasPromise(); // Spotify goes on with a request itself
      if (key !== current.key) {
        // So the debug screen shows the order of things when the screen and Spotify disagree.
        debugScreen.log(`spotify speelt: ${state.artist} - ${state.title} (wachtrij ${party.line.length}, verzoeken ${party.items.length})`);
        api.lineStarted({ title: state.title, artist: state.artist });
      }
      if (!isPromised && key !== current.key && current.key && party.items.length && playerReady && await party.startNext()) return;
      if (key !== current.key) loadTrack(state, key);
      else syncClip(state);
      if (state.cover && byId('cover').getAttribute('src') !== state.cover) byId('cover').src = state.cover;
    }
    render();
    party.report(current.spotify);
    party.handToSpotify().catch((error) => console.error(error));
    listenAlong();
    prepareNext().catch((error) => console.error(error));
  } catch (error) {
    console.error(error);
  } finally {
    setTimeout(poll, 500);
  }
}

// The audio sync may only listen while a muted clip follows a playing Spotify track.
function listenAlong() {
  const clip = current.clips[current.clip];
  const source = current.profiles[clip?.id]?.source;
  const allowed = settings?.audioSync && window.audioSync.supported && !useDemo && playerReady && !party.item && !current.hasClipAudio
    && current.spotify?.playing && clip && current.loadedId === clip.id && source !== 'manual' && source !== 'audio'
    && player.getPlayerState() === YT.PlayerState.PLAYING && !window.webScreen.isOpen;
  window.audioSync.tick(allowed ? clip.id : '');
}

function syncClip(state) {
  window.visuals.setPlaying(state.playing || current.hasClipAudio);
  if (!useDemo && state.playing && !current.logged && ++current.listened >= 20) { // counts as played after roughly 10 s
    current.logged = true;
    api.addHistory({ title: state.title, artist: state.artist });
  }
  if (!playerReady || !current.clips.length || current.visualsOnly) return;
  hideCaptions();
  checkClipMotion().catch((error) => console.error(error));
  current.progress = state.duration ? state.position / state.duration : 0;
  if (state.playing && !current.hasClipAudio && !byId('clip').hidden && !byId('clip').classList.contains('veiled')) current.seenPolls++;
  const clip = current.clips[current.clip];
  // The player may not have been ready when the clips arrived.
  if (current.loadedId !== clip.id) return loadClip(clipStart());
  if (current.hasClipAudio) {
    // Someone resumed Spotify: Spotify wins.
    if (state.playing && performance.now() - current.clipAudioSince > 3000) { muteClip(); return; }
    if (window.clipSync.shouldReturnToSpotify({ ended: false, position: player.getCurrentTime(), trackDuration: state.duration })) returnToSpotify('next');
    return;
  }
  const video = player.getPlayerState();
  // Just back from the clip's sound: keep it running, pausing it would hide it for a while.
  if (performance.now() < current.handoverUntil) {
    if (video === YT.PlayerState.PAUSED) player.playVideo();
    return;
  }
  if (!state.playing) {
    setRate(1);
    if (video === YT.PlayerState.PLAYING) { player.pauseVideo(); }
    return;
  }
  if (video === YT.PlayerState.PAUSED) { player.playVideo(); return; }
  if (video !== YT.PlayerState.PLAYING) {
    // Not started, or ended while Spotify plays on: give it a push.
    if (video !== YT.PlayerState.BUFFERING && performance.now() - current.lastSeek > 5000) player.playVideo();
    return;
  }
  if (!clip.match) return;
  const time = performance.now();
  const position = window.clipSync.livePosition(current.spotify, time);
  const at = player.getCurrentTime();
  // Once the last load or seek has settled, see how far off it landed.
  if (!current.measured && time - current.lastSeek > 2000) {
    current.measured = true;
    leads[current.landing] = window.clipSync.nextLead(leads[current.landing], position + current.offset - at);
  }
  if (current.measured && Math.abs(position + current.offset - at) <= window.clipSync.MAX_DRIFT_SECONDS) current.isSettled = true;
  // Not right after a load or jump: the reported time still settles then.
  if (time - current.lastSeek > 2000) setRate(window.clipSync.playbackRate(position + current.offset - at, current.rate));
  const target = window.clipSync.seekTarget({ spotify: position, player: at, offset: current.offset, clipDuration: player.getDuration(), now: time, lastSeek: current.lastSeek });
  if (target !== null) {
    veil();
    debugScreen.log(`bijspringen: clip liep ${(position + current.offset - at).toFixed(2)} s achter`);
    setRate(1);
    player.seekTo(target + leads.jump, true);
    current.lastSeek = time;
    current.measured = false;
    current.landing = 'jump';
  }
}

// ---------- Thumbs and profiles ----------
const clipNow = () => current.clips[current.clip];
const ratingOf = (id) => current.profiles[id]?.rating || '';

async function rate(rating) {
  const clip = clipNow();
  if (!clip) return;
  const value = ratingOf(clip.id) === rating ? '' : rating;
  const key = current.key;
  current.profiles[clip.id] = { ...current.profiles[clip.id], rating: value };
  await api.rateClip(key, clip.id, value, clipDetails(clip));
  debugScreen.log(`duim ${value || 'gewist'}: ${clip.title || clip.id}`);
  if (current.key !== key) return;
  if (value !== 'down') return render();
  if (current.hasClipAudio) await returnToSpotify('play');
  current.clips.splice(current.clip, 1);
  current.clip = 0;
  if (!current.clips.length && current.fromMemory) return searchAgain();
  if (!current.clips.length) current.clipNote = 'geen goedgekeurde clip over';
  loadClip(clipStart());
  render();
}

async function nudge(seconds) {
  const clip = clipNow();
  if (!clip) return;
  current.offset += seconds;
  current.lastSeek = 0;
  current.profiles[clip.id] = { ...current.profiles[clip.id], offset: current.offset, source: 'manual' };
  toast(`clip ${current.offset >= 0 ? '+' : ''}${current.offset.toFixed(1)} s`);
  await api.saveOffset(current.key, clip.id, { offset: current.offset, source: 'manual', ...clipDetails(clip) });
}

const SOURCE_NAMES = { manual: 'met de hand', audio: 'op geluid', lyrics: 'op songtekst', sponsorblock: 'SponsorBlock', estimate: 'schatting' };

const listButton = (text, label, chosen, onClick) => {
  const button = document.createElement('button');
  button.className = `button secondary${chosen ? ' chosen' : ''}`;
  button.textContent = text;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', onClick);
  return button;
};

const openedClips = new Set(); // videos whose description is shown; survives redrawing the list

const textButton = (text, onClick) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'text-button';
  button.textContent = text;
  button.addEventListener('click', onClick);
  return button;
};

async function showDescription(box, videoId) {
  box.hidden = false;
  box.textContent = 'ophalen…';
  const info = await api.describeClip(videoId);
  if (!info) return (box.textContent = 'YouTube gaf geen omschrijving.');
  const facts = [info.channel, info.duration && `${Math.floor(info.duration / 60)}:${String(info.duration % 60).padStart(2, '0')}`,
    info.views && `${info.views.toLocaleString('nl-NL')} keer bekeken`].filter(Boolean).join(' · ');
  box.textContent = `${facts}\n\n${info.description || 'Geen omschrijving.'}`;
}

// The link of a clip and what YouTube says about it.
function clipLinks(videoId) {
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const links = document.createElement('div');
  links.className = 'links';
  const address = document.createElement('span');
  address.className = 'address';
  address.textContent = url;
  const description = document.createElement('div');
  description.className = 'description';
  description.hidden = true;
  const copy = textButton('kopieer', async () => {
    await api.copyClipLink(videoId);
    copy.textContent = 'gekopieerd';
    setTimeout(() => { copy.textContent = 'kopieer'; }, 1500);
  });
  links.append(address, copy,
    textButton('bekijk', () => window.open(url)),
    textButton('omschrijving', () => {
      if (openedClips.delete(videoId)) { description.hidden = true; return; }
      openedClips.add(videoId);
      showDescription(description, videoId);
    }));
  if (openedClips.has(videoId)) showDescription(description, videoId);
  return [links, description];
}

async function showProfiles() {
  const list = (await api.listProfiles()).sort((x, y) => String(y.date).localeCompare(String(x.date)));
  byId('clipList').replaceChildren(...list.map((entry) => {
    const item = document.createElement('li');
    const names = document.createElement('div');
    names.className = 'names';
    const track = document.createElement('b');
    track.textContent = entry.trackKey.replace('|', ' - ');
    const detail = document.createElement('small');
    const shift = entry.source ? ` · ${entry.offset >= 0 ? '+' : ''}${Number(entry.offset).toFixed(1)} s (${SOURCE_NAMES[entry.source] || entry.source})` : '';
    const points = entry.points ? ` · ${entry.points > 0 ? '+' : ''}${entry.points} punten` : '';
    detail.textContent = `${entry.title || entry.videoId}${shift}${points}`;
    names.append(track, detail, ...clipLinks(entry.videoId));
    const setRating = (rating) => async () => {
      await api.rateClip(entry.trackKey, entry.videoId, entry.rating === rating ? '' : rating);
      await showProfiles();
    };
    item.append(names,
      listButton('goed', 'Deze clip klopt', entry.rating === 'up', setRating('up')),
      listButton('fout', 'Deze clip klopt niet', entry.rating === 'down', setRating('down')),
      listButton('wis', 'Profiel wissen', false, async () => {
        await api.removeProfile(entry.trackKey, entry.videoId);
        await showProfiles();
      }));
    return item;
  }));
  if (!list.length) byId('clipList').textContent = 'Nog geen profielen. Geef een duim of stel een clip bij met de pijltjes.';
}

// ---------- Track controls ----------
let scrubbing = null; // fraction of the track while the timeline is being dragged

async function seekTo(fraction) {
  if (party.item) return player.seekTo(fraction * player.getDuration(), true);
  const state = current.spotify;
  if (!state?.duration) return;
  const position = fraction * state.duration;
  if (current.hasClipAudio) {
    veil();
    player.seekTo(Math.max(0, position + current.offset), true);
    return;
  }
  current.spotify = { ...state, position, readAt: performance.now() };
  // The clip goes along right away, without waiting for the next reading.
  const clip = current.clips[current.clip];
  if (clip && playerReady) {
    const target = position + current.offset + leads.jump;
    veil();
    player.seekTo(target > 0 && target < clip.duration - 1 ? target : 0, true);
    current.lastSeek = performance.now();
    current.measured = false;
    current.landing = 'jump';
  }
  render();
  await sendSpotifyCommand('seek', position);
}

async function skipTrack(command) {
  if (party.jumping) return;
  // Songs from the phones go before the next Spotify song.
  if (command === 'next' && (party.item || party.items.length || party.line.length || party.suggestion())) return party.next();
  if (party.item) return player.seekTo(0, true);
  if (current.hasClipAudio) await returnToSpotify('play');
  await sendSpotifyCommand(command);
}

async function togglePlay() {
  if (party.item) return player.getPlayerState() === YT.PlayerState.PLAYING ? player.pauseVideo() : player.playVideo();
  if (current.hasClipAudio) return returnToSpotify('play');
  if (current.spotify) await sendSpotifyCommand(current.spotify.playing ? 'pause' : 'play');
}

const fractionAt = (event) => {
  const box = byId('timeline').getBoundingClientRect();
  return Math.min(1, Math.max(0, (event.clientX - box.x) / box.width));
};

// ---------- Screen ----------
// What comes after this song: requests from the phones go first.
function upcoming() {
  const request = party.line[0] || party.items[0];
  if (request) return { title: request.title, artist: `aangevraagd door ${request.by}`, cover: request.cover || `https://i.ytimg.com/vi/${request.videoId}/default.jpg` };
  if (party.item) return null;
  const suggested = party.suggestion();
  if (suggested) return { title: suggested.title, artist: `autopiloot · ${suggested.artist}`, cover: suggested.cover || '' };
  const next = useDemo ? demo.tracks[(demo.index + 1) % demo.tracks.length] : current.next;
  return next && `${next.artist}|${next.title}`.toLowerCase() !== current.key ? next : null;
}

function announceNext(duration, position) {
  const next = upcoming();
  const isSoon = window.trackSlide.isSoon({ duration, position, hasNext: Boolean(next), isScrubbing: scrubbing !== null, was: window.nowPlaying.isSoon });
  window.nowPlaying.setSoon(isSoon ? next : null, duration - position);
}

// The clip over the whole screen; the titles and buttons then only show with the mouse.
let isClipFull = false;

function toggleClipSize() {
  isClipFull = !isClipFull;
  render();
}

// Sizes the clip, and lets the buttons under it follow.
function placeClip(veiled) {
  const isFull = isClipFull && page === null;
  const clip = byId('clip');
  clip.classList.toggle('full', isFull);
  document.body.classList.toggle('clip-full', isFull && !clip.hidden && !veiled);
  byId('clipBar').classList.toggle('large', clip.classList.contains('large'));
  byId('clipBar').classList.toggle('full', isFull);
  byId('clipSize').textContent = isFull ? 'clip klein' : 'clip groot';
}

// Only on the playing screen itself, while Spotify or its clip is really playing.
function showInfo(state) {
  const isClear = state && (state.playing || current.hasClipAudio) && page === null && !isClipFull
    && !window.webScreen.isOpen && byId('start').hidden;
  const track = isClear ? { artist: state.artist, title: state.title } : null;
  if (settings?.extra === 'facts' && !isClear && state) {
    const why = !(state.playing || current.hasClipAudio) ? 'er speelt niets' : page !== null ? `het scherm "${page}" staat open` : isClipFull ? 'de clip is groot' : window.webScreen.isOpen ? 'een website staat open' : 'het startscherm staat nog aan';
    if (window.factCard.noteOnce(`blocked:${why}`)) debugScreen.log(`weetjes: niet getoond, ${why}`);
  }
  // Where the song is; while the clip is heard, the clip tells.
  const position = () => (current.hasClipAudio && playerReady ? player.getCurrentTime() - current.offset : window.clipSync.livePosition(current.spotify || state, performance.now()));
  window.karaoke.update(settings?.extra === 'karaoke' ? track : null, position, state?.duration);
  window.visuals.setTextShown(settings?.extra === 'karaoke' && Boolean(track));
  if (settings?.extra === 'facts' && track) window.factCard.update(track, position(), state.duration, settings.factsPerTrack);
  else window.factCard.update(null);
}

function render() {
  if (visualChoices) window.quickMenu.showVisuals(visualChoices);
  window.quickMenu.showState({ extra: settings?.extra, clips: settings?.clips === false ? 'off' : current.visualsOnly ? 'song' : 'on', queued: party.items.length });
  if (party.item) {
    showInfo(null);
    return party.render();
  }
  const state = current.spotify;
  window.webScreen.setMusicPlaying(Boolean(state?.playing || current.hasClipAudio));
  const full = ['wifi', 'join', 'settings', 'clips', 'find', 'requests', 'factsBrowser', 'styles', 'turn'].includes(page);
  const hasClip = current.clips.length > 0 && !current.visualsOnly;
  byId('clip').hidden = !(state && hasClip && !full);
  // Hide the player without removing it, otherwise YouTube stops.
  byId('clip').classList.toggle('large', current.hasClipAudio && page === null);
  const veiled = hasClip && isVeiled();
  byId('clip').classList.toggle('veiled', veiled);
  window.visuals.setClipShown(!byId('clip').hidden && !veiled);
  window.visuals.setSplash(!byId('start').hidden);
  byId('cover').hidden = !byId('cover').getAttribute('src');
  byId('nowPlaying').hidden = !state || page === 'wifi' || page === 'join' || !byId('start').hidden;
  byId('backToSpotify').hidden = !current.hasClipAudio;
  byId('listenToClip').hidden = current.hasClipAudio || !hasClip || full;
  byId('nextClip').hidden = !hasClip || (current.clips.length < 2 && !current.fromMemory) || full;
  byId('visualsOnly').hidden = !hasClip || full;
  byId('visualsOnlyTools').hidden = !current.visualsOnly || full || settings?.clips === false;
  // No clip in sight, no bar under it. While the clip leads the sound it stays, for the way back to Spotify.
  byId('clipBar').hidden = !state || full || !hasClip || (veiled && !current.hasClipAudio);
  byId('clipSize').hidden = false;
  placeClip(veiled);
  showInfo(state);
  for (const [id, rating] of [['thumbUp', 'up'], ['thumbDown', 'down']]) {
    byId(id).hidden = !hasClip || full;
    byId(id).classList.toggle('chosen', hasClip && ratingOf(clipNow()?.id) === rating);
  }
  if (!state) return;
  const position = current.hasClipAudio && playerReady ? player.getCurrentTime() : state.position;
  const fraction = scrubbing ?? position / (state.duration || 1);
  byId('progress').style.width = `${Math.min(100, fraction * 100)}%`;
  byId('playPauseShape').setAttribute('d', state.playing || current.hasClipAudio ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5v14l11-7z');
  window.nowPlaying.setStatus(window.trackStatus.trackStatus({
    who: useDemo ? 'demo' : 'spotify', hasClipAudio: current.hasClipAudio, playing: state.playing, visualsOnly: current.visualsOnly,
    isStalled: hasClip && playerReady && player.getPlayerState() !== YT.PlayerState.PLAYING, hasClip, clipNote: current.clipNote
  }));
  announceNext(state.duration, current.hasClipAudio ? position : window.clipSync.livePosition(state, performance.now()));
}

// The switch in the quick menu works at once, without saving the settings screen.
async function setExtra(extra) {
  await api.saveSettings({ ...settings, extra });
  settings = await api.settings();
  render();
}

// Clips for this song only, for everything, or back on.
async function setClips(mode) {
  const isOff = mode === 'off';
  if (isOff !== (settings?.clips === false)) {
    await api.saveSettings({ ...settings, clips: !isOff });
    settings = await api.settings();
  }
  if (mode === 'on') {
    if (current.visualsOnly) showClipAgain();
  } else if (!current.visualsOnly) await showOnlyVisuals();
  render();
}

async function showPage(name) {
  // "vanavond gespeeld" is a tab of the wachtlijst screen.
  const tab = name === 'played' ? 'played' : 'queue';
  if (name === 'played') name = 'requests';
  page = name;
  window.quickMenu.close();
  for (const id of ['settings', 'wifi', 'join', 'clips', 'visualSettings', 'find', 'requests', 'factsBrowser', 'styles', 'turn', 'games', 'gamesManage']) byId(id).hidden = name !== id;
  byId('findSide').hidden = name !== 'find';
  if (name === 'find') await window.requestScreens.showSearch();
  if (name === 'requests') await window.requestScreens.showRequests(tab);
  if (name === 'factsBrowser') window.factsBrowser.show();
  if (name === 'styles') await window.styleScreen.show();
  if (name === 'turn') window.styleScreen.render();
  if (name === 'games') await window.gamesScreen.show();
  if (name === 'gamesManage') await window.gamesScreen.showManage();
  if (name === 'join') await showJoin('guest');
  if (name === 'clips') await showProfiles();
  const isQr = name === 'wifi' || name === 'join';
  window.visuals.setFocus(isQr);
  // The QR screens always use the calm default, so the text stays readable.
  window.visuals.setMood(isQr ? 'wave' : current.mood);
  if (name === 'visualSettings') showVisualSettings();
  if (name === 'settings') {
    for (const key of ['ssid', 'password', 'security', 'audio', 'extra', 'factsPerTrack']) byId(key).value = settings[key];
    byId('showPassword').checked = settings.showPassword;
    byId('audioSync').checked = settings.audioSync;
    showAccount(await api.accountStatus());
    showFactsServer();
    version = await api.version().catch(() => '?');
    showUpdate(await api.updateStatus());
  }
  if (name === 'wifi') {
    const ready = Boolean(settings.ssid);
    byId('qr').hidden = !ready;
    if (ready) byId('qr').src = await api.wifiQr();
    byId('wifiText').textContent = ready ? 'Scan de code met je camera en verbind.' : 'Vul eerst het wifi-netwerk in bij "instellen".';
    byId('wifiDetails').textContent = !ready ? '' : `netwerk ${settings.ssid}` + (settings.showPassword && settings.security !== 'open' ? `\nwachtwoord ${settings.password}` : '');
  }
  render();
}

async function showJoin(kind) {
  const link = await api.partyJoin(kind);
  const isHost = kind === 'host';
  byId('joinQr').hidden = !link;
  if (link) byId('joinQr').src = link.qr;
  byId('joinTitle').textContent = isHost ? 'hoofdtelefoon' : 'doe mee';
  byId('joinText').textContent = !link ? 'De telefoonserver kon niet starten.'
    : isHost ? 'Laat alleen de hoofdtelefoon deze code scannen.' : 'Verbind met de wifi en scan de code.';
  byId('joinAddress').textContent = link?.url || '';
  byId('joinHost').textContent = isHost ? 'voor gasten' : 'hoofdtelefoon';
  byId('joinHost').dataset.kind = isHost ? 'guest' : 'host';
}

// ---------- Controls ----------
// The rows behind the info button in the menu.
const SYNC_NAMES = { manual: 'met de hand', audio: 'op geluid', estimate: 'geschat' };
async function playingInfo() {
  const clip = party.item ? null : clipNow();
  const next = party.line[0] || party.items[0] || party.suggestion() || (await api.upcomingTracks().catch(() => []))[0];
  const offset = `${current.offset.toFixed(1).replace('.', ',')} s`;
  return [
    ['geluid', byId('playbackStatus').getAttribute('aria-label') || 'er speelt niets'],
    ['clip', party.item?.title || (current.visualsOnly ? 'alleen visuals' : clip?.title || current.clipNote || 'geen')],
    ['gelijkloop', clip && !current.visualsOnly ? `${SYNC_NAMES[current.profiles[clip.id]?.source] || 'vanzelf'} · ${offset}` : '–'],
    ['hierna', next?.title || '–'],
    ['orbit', `versie ${await api.version().catch(() => '?')}`]
  ];
}

window.quickMenu.attach({ info: playingInfo, api, settings: () => settings, showPage, setExtra, setClips, toggleVisual });
document.querySelectorAll('[data-open]').forEach((button) => button.addEventListener('click', () => showPage(button.dataset.open)));
document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => showPage(null)));
byId('backToSpotify').addEventListener('click', () => returnToSpotify('play'));
byId('listenToClip').addEventListener('click', toggleClipAudio);
byId('clip').addEventListener('click', toggleClipAudio);
byId('nextClip').addEventListener('click', nextClip);
byId('clipSize').addEventListener('click', toggleClipSize);
byId('visualsOnly').addEventListener('click', showOnlyVisuals);
byId('showClipAgain').addEventListener('click', showClipAgain);
byId('rememberVisualsOnly').addEventListener('change', (event) => api.setVisualsOnly(current.key, event.target.checked));
const showFullscreen = (on) => {
  document.body.classList.toggle('fullscreen', Boolean(on));
  byId('menuFullscreen').querySelector('span').textContent = on ? 'volledig scherm uit' : 'volledig scherm';
};
api.onFullscreen(showFullscreen);
api.onUpdate((version) => toast(`orbit ${version} staat klaar en komt erop als je orbit afsluit`));
api.isFullscreen().then(showFullscreen);
window.audioSync.supported = ['win32', 'darwin'].includes(api.platform);
window.audioSync.attach({
  api,
  log: (message) => debugScreen.log(message),
  player: () => player,
  offset: () => current.offset,
  shouldMute: () => !current.hasClipAudio && !party.item,
  spotifyTime: () => (current.spotify?.playing ? window.clipSync.livePosition(current.spotify, performance.now()) : null),
  clipTime: () => (player.getPlayerState() === YT.PlayerState.PLAYING ? player.getCurrentTime() : null),
  apply(videoId, found) {
    if (current.loadedId !== videoId) return;
    current.profiles[videoId] = { ...current.profiles[videoId], ...found };
    current.offset = found.offset;
    current.lastSeek = 0;
    api.saveOffset(current.key, videoId, { ...found, ...clipDetails(current.clips[current.clip] || {}) });
  }
});
byId('openWebScreen').addEventListener('click', async () => { await showPage(null); window.webScreen.open(); });
window.webScreen.onOpen = () => returnToSpotify('play'); // the music keeps playing
window.webScreen.onToggleMusic = togglePlay;
byId('joinHost').addEventListener('click', () => showJoin(byId('joinHost').dataset.kind));
byId('thumbUp').addEventListener('click', () => rate('up'));
byId('thumbDown').addEventListener('click', () => rate('down'));
// Closing orbit in the middle of a party is easy to do by accident: the first click only asks, the second closes.
let quitTimer;
byId('quitApp').addEventListener('click', () => {
  const label = byId('quitApp').querySelector('span');
  if (byId('quitApp').classList.contains('sure')) return api.quit();
  byId('quitApp').classList.add('sure');
  label.textContent = 'zeker? klik nogmaals';
  clearTimeout(quitTimer);
  quitTimer = setTimeout(() => { byId('quitApp').classList.remove('sure'); label.textContent = 'orbit afsluiten'; }, 3000);
});
byId('debugToggle').addEventListener('click', () => { showPage(null); debugScreen.toggle(); });
debugScreen.attach(byId('debug'), () => {
  const state = current.spotify;
  const clip = clipNow();
  const videoTime = playerReady && clip ? player.getCurrentTime() : null;
  const position = state && window.clipSync.livePosition(state, performance.now());
  return {
    nummer: state ? `${state.artist} - ${state.title}` : 'niets',
    spotify: state ? `${position.toFixed(1)} / ${state.duration.toFixed(0)} s ${state.playing ? 'speelt' : 'pauze'}${useDemo ? ' (demo)' : ''}` : null,
    clip: clip ? `${current.clip + 1}/${current.clips.length} ${clip.id} score ${clip.score}${clip.match ? '' : ' (niet synchroon)'}` : current.clipNote,
    video: clip?.title,
    'clip staat op': videoTime === null ? null : `${videoTime.toFixed(1)} s`,
    afwijking: videoTime === null || !state || current.hasClipAudio ? null : `${(position + current.offset - videoTime).toFixed(2)} s`,
    verschuiving: `${current.offset.toFixed(1)} s ${current.profiles[clip?.id]?.source || ''}`,
    vooruit: `${leads.load.toFixed(2)} s bij laden, ${leads.jump.toFixed(2)} s bij springen`,
    snelheid: `${current.rate}x`,
    speler: playerReady ? ({ '-1': 'niet gestart', 0: 'klaar', 1: 'speelt', 2: 'pauze', 3: 'laadt', 5: 'klaargezet' })[player.getPlayerState()] : 'start op',
    verborgen: clip && isVeiled() ? 'ja' : 'nee',
    geluid: current.hasClipAudio ? 'clip' : 'spotify',
    sfeer: current.mood,
    visuals: `${window.visuals.stats().renderer} · ${Math.round(window.visuals.stats().tempo || 0)} bpm · bass ${Math.round(window.visuals.stats().power * 100)}%`,
    'fps visuals': `${window.visuals.stats().fps} (max ${visualChoices?.performance.fps})`,
    tekentijd: `${window.visuals.stats().workMs.toFixed(1)} ms per beeld`,
    kwaliteit: `${Math.round(window.visuals.stats().quality * 100)}% x scherpte ${visualChoices?.performance.resolution}% = ${window.visuals.stats().size} px`,
    videokaart: window.visuals.stats().gpu || 'onbekend',
    venster: `${innerWidth} x ${innerHeight} (schaal ${devicePixelRatio})`,
    wachtlijst: party.item ? `speelt: ${party.item.title} (+${party.items.length})` : `${party.items.length} nummers`,
    'op tv': window.webScreen.isOpen ? 'open' : 'dicht'
  };
});
byId('previousTrack').addEventListener('click', () => skipTrack('previous'));
byId('nextTrack').addEventListener('click', () => skipTrack('next'));
byId('playPause').addEventListener('click', togglePlay);
// Click or drag on the timeline; Spotify jumps when the button is released.
byId('timeline').addEventListener('pointerdown', (event) => {
  byId('timeline').setPointerCapture(event.pointerId);
  scrubbing = fractionAt(event);
  render();
});
byId('timeline').addEventListener('pointermove', (event) => {
  if (scrubbing === null) return;
  scrubbing = fractionAt(event);
  render();
});
byId('timeline').addEventListener('pointerup', (event) => {
  if (scrubbing === null) return;
  scrubbing = null;
  seekTo(fractionAt(event));
});
byId('timeline').addEventListener('pointercancel', () => { scrubbing = null; });

byId('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const audioBefore = settings.audio;
  await api.saveSettings({ ssid: byId('ssid').value.trim(), password: byId('password').value, security: byId('security').value, audio: byId('audio').value, showPassword: byId('showPassword').checked, audioSync: byId('audioSync').checked, extra: byId('extra').value, factsPerTrack: Number(byId('factsPerTrack').value), clips: settings.clips });
  settings = await api.settings();
  if (settings.audio !== audioBefore) await window.visuals.listen(settings.audio);
  toast('bewaard');
  showPage(null);
});

function showAccount(account) {
  byId('spotifyClientId').value = account.clientId;
  byId('spotifyLink').textContent = account.connected ? 'ontkoppel spotify' : 'koppel spotify';
  byId('spotifyLink').dataset.connected = account.connected ? 'yes' : '';
  byId('spotifyLinkStatus').textContent = account.problem || (!account.connected ? `redirect uri: ${account.redirectUri}`
    : account.canControl ? 'gekoppeld' : 'gekoppeld; ontkoppel en koppel opnieuw om nummers aan te vragen');
}

// ---------- The facts server and updates (in the settings) ----------
const FACTS_RESULTS = { ok: 'verbonden', none: 'vul adres en code in', refused: 'de code klopt niet', unreachable: 'server niet bereikbaar', invalid: 'het adres moet met https:// beginnen', code: 'vul bij een ander adres ook de code in' };

async function showFactsServer() {
  const { url, hasCode } = await api.factsConfig();
  byId('factsUrl').value = url;
  byId('factsCode').value = '';
  byId('factsCode').placeholder = hasCode ? 'ingesteld; leeg laten om te houden' : '';
  byId('factsStatus2').textContent = '';
}

byId('factsSave').addEventListener('click', async () => {
  byId('factsStatus2').textContent = 'testen…';
  const result = await api.configureFacts({ url: byId('factsUrl').value, code: byId('factsCode').value }).catch(() => 'unreachable');
  byId('factsStatus2').textContent = FACTS_RESULTS[result] || result;
  if (result === 'ok') showFactsServer().then(() => { byId('factsStatus2').textContent = FACTS_RESULTS.ok; });
});

let version = '';
function showUpdate({ state, version: found }) {
  const texts = {
    dev: `versie ${version}, updaten kan alleen in de geïnstalleerde app`, idle: `versie ${version}`, checking: 'zoeken…',
    latest: `versie ${version}, de nieuwste`, error: 'zoeken lukt niet, controleer internet',
    downloading: `versie ${found} wordt opgehaald…`, ready: `versie ${found} staat klaar`
  };
  byId('updateStatus').textContent = texts[state] ?? '';
  byId('updateButton').textContent = state === 'ready' ? 'installeer nu' : 'zoek update';
  byId('updateButton').dataset.state = state;
  byId('updateButton').disabled = state === 'checking' || state === 'downloading' || state === 'dev';
}
api.onUpdateState(showUpdate);
byId('updateButton').addEventListener('click', async () => {
  if (byId('updateButton').dataset.state === 'ready') return api.installUpdate();
  showUpdate(await api.checkUpdate());
});

byId('spotifyLink').addEventListener('click', async () => {
  if (byId('spotifyLink').dataset.connected) return showAccount(await api.accountDisconnect());
  byId('spotifyLinkStatus').textContent = 'meld je aan…';
  toast('Esc sluit het aanmelden');
  showAccount(await api.accountConnect(byId('spotifyClientId').value));
  nextCheckAt = 0;
});

// ---------- Visuals screen ----------
let visualChoices;
let visualSaveTimer;
setTimeout(followClipColor, COLOR_MS);
const visualInputs = [...document.querySelectorAll('#visualSettings input, #visualSettings select.ring-pick')];
const presetSelect = byId('milkdrop-preset');

// The list only exists while MilkDrop is on.
function showPresets() {
  const { names, current } = window.milkdrop;
  if (presetSelect.dataset.count !== String(names.length)) {
    presetSelect.replaceChildren(...(names.length ? names.map((name) => new Option(name, name)) : [new Option('zet MilkDrop eerst aan', '')]));
    presetSelect.dataset.count = names.length;
    presetSelect.disabled = !names.length;
  }
  if (current) presetSelect.value = current;
}
addEventListener('milkdrop-change', showPresets);

function showVisualSettings() {
  showPresets();
  // The automatic mode decides itself which of the two is on.
  for (const id of ['orbit-enabled', 'milkdrop-enabled']) byId(id).disabled = visualChoices.auto.enabled;
  for (const input of visualInputs) {
    const { group, key, unit } = input.dataset;
    if (input.type === 'checkbox') {
      input.checked = visualChoices[group][key];
    } else if (input.tagName === 'SELECT') {
      input.value = visualChoices[group][key];
    } else {
      [input.min, input.max] = window.visualSettings.VISUAL_LIMITS[group][key];
      input.value = visualChoices[group][key];
      input.labels[0].querySelector('output').textContent = `${input.value}${unit}`;
    }
  }
}

// Applied at once, saved when the slider has come to rest.
function setVisualChoices(choices) {
  visualChoices = window.visualSettings.normalizeVisualSettings(choices);
  window.visuals.configure(visualChoices);
  fitStage();
  clearTimeout(visualSaveTimer);
  visualSaveTimer = setTimeout(() => api.saveVisualSettings(visualChoices), 300);
}

// A switch of the visuals menu in the bar.
function toggleVisual(path) {
  const [group, key] = path.split('.');
  setVisualChoices({ ...visualChoices, [group]: { ...visualChoices[group], [key]: !visualChoices[group][key] } });
  if (page === 'visualSettings') showVisualSettings();
  render();
}

byId('visualSettings').addEventListener('input', (event) => {
  const { group, key } = event.target.dataset;
  const { type } = event.target;
  const value = type === 'checkbox' ? event.target.checked : type === 'range' ? Number(event.target.value) : event.target.value;
  const changed = { ...visualChoices[group], [key]: value };
  // Switching the cycling off keeps what is on screen now.
  if (key === 'cycle' && !value && window.milkdrop.current) changed.preset = window.milkdrop.current;
  setVisualChoices({ ...visualChoices, [group]: changed });
  if (key === 'preset') window.milkdrop.play(value);
  showVisualSettings();
  render();
});
byId('visualSettings').addEventListener('click', (event) => {
  const name = event.target.dataset?.preset;
  if (!name) return;
  setVisualChoices(window.visualSettings.applyPreset(visualChoices, name));
  showVisualSettings();
  render();
});
// The speed of the picture, for a computer that has trouble keeping up.
setInterval(() => {
  const show = Boolean(visualChoices?.performance.showFps);
  byId('fpsBadge').hidden = !show;
  if (show) byId('fpsBadge').textContent = `${window.visuals.stats().fps} fps`;
}, 500);
byId('visualDefaults').addEventListener('click', () => {
  setVisualChoices(window.visualSettings.VISUAL_DEFAULTS);
  showVisualSettings();
  render();
});

let idle;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idle);
  idle = setTimeout(() => { if (page === null && !window.quickMenu.isOpen) document.body.classList.add('idle'); }, 3000);
}
addEventListener('mousemove', wake);

// A click next to a screen closes it, like Escape does. The bars, the photo viewer and the debug overlay keep working.
addEventListener('pointerdown', (event) => {
  if (page === null || event.button !== 0) return;
  if (event.target.closest('.panel, #findSide, #wifi, #join, #quickMenu, #topBar, #nowPlaying, #photoViewer, #debug, #toast, #clipBar')) return;
  showPage(null);
});

addEventListener('keydown', async (event) => {
  // Escape also closes the panel while a slider or checkbox has the focus.
  if (event.target.matches('input, select') && !(event.key === 'Escape' && event.target.matches('[type=range], [type=checkbox], #milkdrop-preset'))) return;
  if (event.key === 'Escape') {
    if (window.quickMenu.isOpen) return window.quickMenu.back();
    if (page === 'find' && window.requestScreens.back()) return;
    return isClipFull && page === null ? toggleClipSize() : showPage(null);
  }
  if (event.key === ' ' && byId('start').hidden) {
    event.preventDefault(); // no scrolling, and a focused button must not be pressed as well
    document.activeElement?.blur();
    return event.repeat ? undefined : togglePlay();
  }
  if (event.key.toLowerCase() === 'z' && byId('start').hidden) {
    event.preventDefault(); // otherwise the letter lands in the search field
    return showPage('find');
  }
  if (event.key.toLowerCase() === 'm' && byId('start').hidden) {
    await showPage(null);
    return window.quickMenu.showJoin();
  }
  if (event.key.toLowerCase() === 'g') return toggleClipSize();
  if (event.key.toLowerCase() === 'w') return window.factCard.removeShown();
  if (event.key.toLowerCase() === 'f') return api.fullscreen();
  if (event.key.toLowerCase() === 'n') return nextClip();
  if (event.key.toLowerCase() === 'd') return debugScreen.toggle();
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const step = event.shiftKey ? 5 : 0.5;
    return nudge(event.key === 'ArrowRight' ? step : -step);
  }
});

// The screens stay 16:9 on the stage, in the middle of the window and inside the free margin. The picture behind them
// runs on to the edges of the window, or stops at the stage.
function fitStage() {
  const { fill, margin } = visualChoices?.screen || window.visualSettings.VISUAL_DEFAULTS.screen;
  const room = 1 - 2 * margin / 100;
  const scale = Math.min(innerWidth * room / 1280, innerHeight * room / 720);
  const [left, top] = [(innerWidth - 1280 * scale) / 2, (innerHeight - 720 * scale) / 2];
  const stage = byId('stage');
  stage.style.transform = `translate(${left}px, ${top}px) scale(${scale})`;
  const view = fill ? { x0: -left / scale, y0: -top / scale, w: innerWidth / scale, h: innerHeight / scale } : { x0: 0, y0: 0, w: 1280, h: 720 };
  for (const [name, value] of [['x', view.x0], ['y', view.y0], ['w', view.w], ['h', view.h]]) stage.style.setProperty(`--view-${name}`, `${value}px`);
  // The bars and the title line stand at the edges of the free area, the screens stay on the stage. The golden section
  // of that width is where the next song waits.
  const [mx, my] = fill ? [innerWidth * margin / 100 / scale, innerHeight * margin / 100 / scale] : [0, 0];
  const area = { x: view.x0 + mx, y: view.y0 + my, w: view.w - 2 * mx, h: view.h - 2 * my };
  const vars = { 'edge-l': area.x, 'edge-r': 1280 - area.x - area.w, 'edge-t': area.y, 'edge-b': 720 - area.y - area.h, 'bar-w': area.w - 96, gold: area.w / 1.618034 - 48 };
  for (const [name, value] of Object.entries(vars)) stage.style.setProperty(`--${name}`, `${value}px`);
  window.milkdrop.setAspect(view.w / view.h);
  window.visuals.setView(view);
  window.visuals.resize(Math.min(3, scale * devicePixelRatio));
}
addEventListener('resize', fitStage);

async function start(asDemo) {
  useDemo = asDemo;
  demo.at = performance.now(); // the demo starts now, not when the page loaded
  byId('start').hidden = true;
  byId('topBar').hidden = false;
  wake();
  await api.fullscreen(true);
  await window.visuals.listen(settings.audio);
  poll();
}

(async () => {
  fitStage();
  settings = await api.settings();
  visualChoices = await api.visualSettings();
  window.visuals.configure(visualChoices);
  byId('startButton').addEventListener('click', () => start(false), { once: true });
  byId('demoButton').addEventListener('click', () => start(true), { once: true });
  // The Windows reader can need several seconds before its first report.
  for (let attempt = 0; attempt < 20 && byId('start').hidden === false; attempt++) {
    if ((await api.spotifyState()).available) {
      byId('spotifyStatus').textContent = 'spotify gevonden';
      return;
    }
    if (attempt === 3) byId('spotifyStatus').textContent = 'spotify niet gevonden: zet een nummer aan, of kies demo';
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
})();
