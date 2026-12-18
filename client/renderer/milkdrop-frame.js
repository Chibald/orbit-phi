// Draws MilkDrop presets with the sound that orbit sends. Runs sandboxed inside milkdrop.html.
(function () {
  const BLEND_SECONDS = 2.7;
  const canvas = document.getElementById('canvas');
  const options = { response: 100, speed: 100, seconds: 30, tint: true, preset: '', cycle: true, random: true };
  const PACKS = ['butterchurnPresets', 'butterchurnPresetsExtra', 'butterchurnPresetsExtra2', 'butterchurnPresetsMD1'];

  let visualizer, presets, names = [], age = 0, lastTime = 0, current, hasOptions = false;

  function load(name, blend) {
    current = name;
    age = 0;
    try {
      visualizer.loadPreset(presets[name], blend);
      parent.postMessage({ type: 'preset', name }, '*');
    } catch (error) {
      console.warn('MilkDrop preset failed:', name, error.message);
      names = names.filter((other) => other !== name);
    }
  }

  function nextPreset(blend) {
    const others = names.filter((name) => name !== current);
    const index = options.random ? Math.floor(Math.random() * others.length) : (names.indexOf(current) + 1) % names.length;
    load(options.random ? others[index] : names[index], blend);
  }

  function draw(samples) {
    const time = performance.now();
    const elapsed = Math.min(0.1, (time - lastTime) / 1000) || 1 / 30;
    lastTime = time;
    const gain = options.response / 100;
    for (let i = 0; i < samples.length; i++) samples[i] = Math.max(0, Math.min(255, 128 + (samples[i] - 128) * gain));
    age += elapsed;
    if (options.cycle && age > options.seconds) nextPreset(BLEND_SECONDS);
    visualizer.render({
      elapsedTime: elapsed * options.speed / 100,
      audioLevels: { timeByteArray: samples, timeByteArrayL: samples, timeByteArrayR: samples }
    });
  }

  addEventListener('message', (event) => {
    if (event.source !== parent) return;
    if (event.data.type === 'options') {
      Object.assign(options, event.data.options);
      canvas.classList.toggle('tint', options.tint);
      // Start with the chosen preset when it has to stay.
      if (!hasOptions && !options.cycle && presets?.[options.preset]) load(options.preset, 0);
      hasOptions = true;
    }
    if (event.data.type === 'size') {
      canvas.width = Math.max(16, Math.min(1280, Math.round(Number(event.data.width)) || 640));
      canvas.height = Math.max(16, Math.min(720, Math.round(Number(event.data.height)) || 360));
      visualizer?.setRendererSize(canvas.width, canvas.height);
    }
    if (event.data.type === 'play' && presets?.[event.data.name]) load(event.data.name, BLEND_SECONDS);
    if (event.data.type === 'color') {
      const tables = document.querySelectorAll('#tint feComponentTransfer > *');
      tables.forEach((table, i) => table.setAttribute('tableValues', `0 ${Number(event.data.color[i])} ${[0.933, 0.918, 0.941][i]}`));
    }
    if (event.data.type === 'audio' && visualizer) draw(event.data.samples);
  });

  try {
    const butterchurn = window.butterchurn.default || window.butterchurn;
    presets = {};
    for (const pack of PACKS) Object.assign(presets, (window[pack].default || window[pack]).getPresets());
    names = Object.keys(presets).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
    visualizer = butterchurn.createVisualizer(new AudioContext(), canvas, { width: canvas.width, height: canvas.height, pixelRatio: 1 });
    parent.postMessage({ type: 'ready', names }, '*');
    nextPreset(0);
  } catch (error) {
    console.warn('No MilkDrop:', error.message);
    parent.postMessage({ type: 'failed' }, '*');
  }
})();
