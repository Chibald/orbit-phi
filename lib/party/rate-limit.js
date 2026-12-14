// At most `limit` actions per key in each time window.
function createRateLimit(limit, windowMs, now = Date.now) {
  const windows = new Map();
  return (key) => {
    const time = now();
    let window = windows.get(key);
    if (!window || time >= window.end) {
      if (windows.size >= 1000) for (const [old, value] of windows) if (time >= value.end) windows.delete(old);
      window = { count: 0, end: time + windowMs };
      windows.set(key, window);
    }
    window.count++;
    return window.count <= limit;
  };
}

module.exports = { createRateLimit };
