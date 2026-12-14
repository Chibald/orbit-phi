// The text inside a wifi QR code, in the format phone cameras read.
const escapeValue = (text) => String(text || '').replace(/([\;,:"])/g, '\\$1');

function buildWifiString({ ssid, password, security }) {
  if (security === 'open') return `WIFI:T:nopass;S:${escapeValue(ssid)};;`;
  return `WIFI:T:WPA;S:${escapeValue(ssid)};P:${escapeValue(password)};;`;
}

module.exports = { buildWifiString };
