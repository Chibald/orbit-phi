// The MilkDrop layer behind the orbit visualiser. It only exists while it is switched on.
(function () {
  const FRAME_MS = 32; // 30 frames a second is enough for a background

  let frame, options, isReady = false, hasFailed = false, lastSent = 0, shown = 0;
  let names = [], current = '';
  let aspect = 16 / 9;
  let color = [0.918, 0.298, 0.212], sentColor = '';
  // The visuals screen follows which presets there are and which one plays.
  const announce = () => dispatchEvent(new Event('milkdrop-change'));

  const post = (message) => frame.contentWindow.postMessage(message, '*');
  // A background of 360 lines, as wide as the window is.
  const postSize = () => post({ type: 'size', width: Math.round(360 * aspect), height: 360 });

  function create() {
    frame = document.createElement('iframe');
    frame.id = 'milkdrop';
    frame.title = 'MilkDrop';
    frame.tabIndex = -1;
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.src = 'milkdrop.html';
    const canvas = document.getElementById('visuals');
    canvas.parentNode.insertBefore(frame, canvas);
  }

  function destroy() {
    frame?.remove();
    frame = undefined;
    isReady = false;
    sentColor = '';
    shown = 0;
    names = [];
    current = '';
    announce();
  }

  addEventListener('message', (event) => {
    if (!frame || event.source !== frame.contentWindow) return;
    if (event.data.type === 'ready') {
      isReady = true;
      names = event.data.names;
      post({ type: 'options', options });
      postSize();
      announce();
    }
    if (event.data.type === 'preset') {
      current = event.data.name;
      announce();
    }
    if (event.data.type === 'failed') {
      hasFailed = true;
      destroy();
    }
  });

  window.milkdrop = {
    get isReady() { return isReady; },
    get names() { return names; },
    get current() { return current; },
    setAspect(next) {
      if (Math.abs(next - aspect) < 0.01) return;
      aspect = next;
      if (isReady) postSize();
    },
    // The middle colour of the tint; only sent when it visibly changes.
    setColor(next) {
      color = next;
      const key = next.map((value) => Math.round(value * 40)).join();
      if (!isReady || key === sentColor) return;
      sentColor = key;
      post({ type: 'color', color: [...color] });
    },
    play(name) {
      if (isReady) post({ type: 'play', name });
    },
    configure(next) {
      options = next;
      if (!options.enabled) return destroy();
      if (!frame && !hasFailed) create();
      else if (isReady) post({ type: 'options', options });
    },
    // samples: time domain bytes of the sound, or null without real sound. level: 0..1 of how visible.
    update(time, samples, level) {
      if (!frame) return;
      const opacity = isReady && samples ? Math.min(1, level * options.strength / 100) : 0;
      if (Math.abs(opacity - shown) > 0.01 || (!opacity && shown)) {
        shown = opacity;
        frame.style.opacity = opacity;
      }
      if (!opacity || time - lastSent < FRAME_MS) return;
      lastSent = time;
      post({ type: 'audio', samples });
    }
  };
})();
