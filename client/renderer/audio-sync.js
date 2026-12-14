// Experimental: finds the exact shift by comparing the sound of the muted clip with what Spotify plays.
// Needs loopback audio, so it works on Windows and macOS. The window is muted while the clip is being heard.
(function () {
  const SAMPLE_MS = 30;
  const MIN_CLIP_SECONDS = 15; // replayed on 29 recordings: none wrong, a third sooner than with 25
  const SPOTIFY_MARGIN_SECONDS = 10; // without it, a repeated chorus can win
  const AGREE_SECONDS = 0.3;
  const GIVE_UP_MS = 150000;
  const SILENCE_LIMIT_MS = 8000;
  const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

  let session = null;
  let app; // what app.js provides
  const done = new Set(); // videos already tried this evening

  function record(stream, position, samples) {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0;
    context.createMediaStreamSource(stream).connect(analyser);
    const spectrum = new Float32Array(analyser.frequencyBinCount);
    const wave = new Float32Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(wave);
      if (wave.some((value) => value !== 0)) samples.isHeard = true;
      const time = position();
      if (time === null) return;
      analyser.getFloatFrequencyData(spectrum);
      samples.push({ time, value: window.audioAlign.bandLevels(spectrum, context.sampleRate) });
    }, SAMPLE_MS);
    return () => {
      clearInterval(timer);
      stream.getTracks().forEach((track) => track.stop());
      context.close();
    };
  }

  const capture = async () => {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: RAW });
    stream.getVideoTracks().forEach((track) => track.stop());
    return stream;
  };

  async function start(videoId) {
    const own = { videoId, clip: [], spotify: [], found: [], stops: [], startedAt: performance.now() };
    session = own;
    try {
      const loopback = await capture(); // Spotify, through the existing loopback
      if (session !== own) return loopback.getTracks().forEach((track) => track.stop());
      own.stops.push(record(loopback, app.spotifyTime, own.spotify));
      await app.api.muteWindow(true);
      await app.api.captureClip();
      const clip = await capture();
      if (session !== own) return clip.getTracks().forEach((track) => track.stop());
      app.player().unMute(); // a muted player would record silence; the window is muted instead
      app.player().setVolume(100);
      own.stops.push(record(clip, app.clipTime, own.clip));
      app.log('geluidssync: luistert mee');
    } catch (error) {
      app.log(`geluidssync lukt niet: ${error.message}`);
      done.add(videoId);
      if (session === own) stop();
    }
  }

  function stop() {
    if (!session) return;
    const own = session;
    session = null;
    if (app.shouldMute()) app.player().mute();
    own.stops.forEach((close) => close());
    app.api.muteWindow(false);
  }

  function compare() {
    const own = session;
    const heard = own.spotify[own.spotify.length - 1];
    if (!heard) return;
    // The clip runs along with Spotify, so only an older piece of it can be searched for.
    const piece = window.audioAlign.takePiece(own.clip, heard.time + app.offset() - SPOTIFY_MARGIN_SECONDS, MIN_CLIP_SECONDS);
    if (!piece) return;
    const found = window.audioAlign.findOffset(own.spotify, piece);
    if (!found || found.confidence < window.audioAlign.MIN_CONFIDENCE) return app.log('geluidssync: nog niet zeker');
    const agrees = own.found.some((earlier) => Math.abs(earlier - found.offset) <= AGREE_SECONDS);
    own.found.push(found.offset);
    app.log(`geluidssync: ${found.offset.toFixed(2)} s (${Math.round(found.confidence * 100)}%)`);
    if (!agrees) return;
    done.add(own.videoId);
    app.apply(own.videoId, { offset: found.offset, source: 'audio', confidence: found.confidence });
    stop();
  }

  window.audioSync = {
    attach(hooks) { app = hooks; },
    stop,
    // Called on every poll: starts or stops listening as the situation allows.
    tick(videoId) {
      if (session && (session.videoId !== videoId || performance.now() - session.startedAt > GIVE_UP_MS)) {
        done.add(session.videoId);
        stop();
      }
      if (!videoId) return stop();
      if (session) {
        // Without permission the loopback delivers silence; muting the window would then be for nothing.
        if (!session.spotify.isHeard && performance.now() - session.startedAt > SILENCE_LIMIT_MS) {
          app.log('geluidssync: hoort het geluid van de computer niet');
          done.add(session.videoId);
          return stop();
        }
        return compare();
      }
      if (!done.has(videoId)) start(videoId);
    },
    stats: () => (session ? { clip: session.clip.length, spotify: session.spotify.length, found: session.found.length } : null)
  };
})();
