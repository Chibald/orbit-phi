// Which lines of the lyrics are on screen. Where nobody sings there is nothing to show.
(function (root) {
  const LEAD = 0.3; // a line lights up just before it is sung
  const PREPARE = 2; // after a break the text is back this long before the singing
  const HOLD = 8; // a line without a next one close by fades after this long
  const GAP = 10; // lines further apart than this do not belong together
  const LINES_AFTER = 3;

  // The index of the current line, or -1 before the first one.
  function lineAt(lines, position) {
    let index = -1;
    while (index + 1 < lines.length && lines[index + 1].time <= position + LEAD) index += 1;
    return index;
  }

  // Lines sung one after another, without a break between them.
  function blockFrom(lines, start, count) {
    const block = [];
    for (let i = start; i < lines.length && block.length < count; i++) {
      if (!lines[i].text || (i > start && lines[i].time - lines[i - 1].time > GAP)) break;
      block.push(lines[i].text);
    }
    return block;
  }

  function rows(past, current, coming) {
    return [{ role: 'past', text: past }, { role: 'current', text: current },
      ...Array.from({ length: LINES_AFTER }, (_, i) => ({ role: 'coming', text: coming[i] || '' }))];
  }

  // The line before, the current one and the ones coming; null while there is only music.
  function view(lines, position) {
    const index = lineAt(lines, position);
    let next = index + 1;
    while (next < lines.length && !lines[next].text) next += 1;
    const wait = next < lines.length ? lines[next].time - position : Infinity;
    const line = lines[index];
    const isSung = Boolean(line?.text) && (position - line.time <= HOLD || wait <= PREPARE);
    if (!isSung) return wait <= PREPARE ? rows('', '', blockFrom(lines, next, LINES_AFTER)) : null;
    const before = lines[index - 1];
    const past = before?.text && line.time - before.time <= GAP ? before.text : '';
    const following = lines[index + 1];
    const coming = following && following.time - line.time <= GAP ? blockFrom(lines, index + 1, LINES_AFTER) : [];
    return rows(past, line.text, coming);
  }

  const api = { lineAt, view };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.karaokeLines = api;
})(typeof window !== 'undefined' ? window : globalThis);
