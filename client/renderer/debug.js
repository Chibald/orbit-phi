// Debug screen (key D): shows what orbit is doing in the background.
(function () {
  const MAX_LINES = 200; // the panel scrolls
  const lines = [];
  let panel, source, timer;
  let frames = 0;
  let fps = 0;
  let since = performance.now();

  function countFrames(time) {
    frames += 1;
    if (time - since >= 1000) {
      fps = Math.round((frames * 1000) / (time - since));
      frames = 0;
      since = time;
    }
    requestAnimationFrame(countFrames);
  }

  // Also printed in the terminal by the main process.
  function log(message) {
    console.info(`orbit: ${message}`);
    lines.push(`${new Date().toLocaleTimeString('nl-NL')}  ${message}`);
    if (lines.length > MAX_LINES) lines.shift();
  }

  function render() {
    const values = Object.entries({ ...source(), 'scherm beelden/s': fps });
    // Who has scrolled to the newest lines stays there.
    const atEnd = panel.scrollTop > 0 && panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 4;
    panel.textContent = [
      ...values.map(([key, value]) => `${key.padEnd(14)} ${value ?? '-'}`),
      '',
      ...lines
    ].join('\n');
    if (atEnd) panel.scrollTop = panel.scrollHeight;
  }

  window.debugScreen = {
    log,
    attach(element, readValues) {
      panel = element;
      source = readValues;
      requestAnimationFrame(countFrames);
    },
    toggle() {
      panel.hidden = !panel.hidden;
      clearInterval(timer);
      if (panel.hidden) return;
      render();
      timer = setInterval(render, 250);
    }
  };
})();
