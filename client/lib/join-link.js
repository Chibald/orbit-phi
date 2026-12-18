// The link in the "meedoen" QR code. A phone that scans a plain address on the wifi often does not open it as a web page;
// an https link on the shared server does, and sends the phone on to this PC.

// serverUrl: the address of the shared server; lanUrl: where orbit listens, possibly with "#host=…" behind it.
// Without a server on https, or for an address that is no home or office network, the link stays as it is.
function redirectLink(serverUrl, lanUrl) {
  try {
    const server = new URL(serverUrl);
    const lan = new URL(lanUrl);
    const isLocal = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(lan.hostname);
    if (server.protocol !== 'https:' || lan.protocol !== 'http:' || !isLocal || !lan.port) return lanUrl;
    // The part behind "#" never reaches the server: the phone's browser keeps it for the next address.
    return `${server.origin}/go?to=${lan.hostname}:${lan.port}${lan.hash}`;
  } catch {
    return lanUrl;
  }
}

module.exports = { redirectLink };
