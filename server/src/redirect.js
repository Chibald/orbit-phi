// The scan link of "meedoen": a phone that scans a plain address on the wifi often does not open it as a web page.
// An https address on this server does; it sends the phone on to orbit on the local network.

// 'http://192.168.1.5:8898/' for '192.168.1.5:8898', or null. Only the addresses of a home or office network
// are allowed, so this can never send somebody to a site on the internet.
export function localTarget(value) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3}):(\d{4,5})$/.exec(String(value ?? ''));
  if (!match) return null;
  const [a, b, c, d] = match.slice(1, 5).map(Number);
  const port = Number(match[5]);
  if ([a, b, c, d].some((part) => part > 255) || port < 1024 || port > 65535) return null;
  const isLocal = a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  return isLocal ? `http://${a}.${b}.${c}.${d}:${port}/` : null;
}

// The answer for GET /go?to=…: the fragment of the scanned address (the host code) travels along in the browser, not through here.
export function goResponse(url) {
  const target = localTarget(url.searchParams.get('to'));
  if (!target) return new Response('Geen geldig adres.', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  return new Response(null, { status: 302, headers: { Location: target, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
