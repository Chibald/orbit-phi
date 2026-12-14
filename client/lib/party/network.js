// Picks the address phones on the wifi can reach. PCs often have extra virtual adapters.
const os = require('node:os');

const VIRTUAL_NAME = /vethernet|virtual|vmware|vmnet|vbox|hyper-v|wsl|docker|veth|^br-|^bridge|^utun|^tun|^tap|vpn|tailscale|zerotier|hamachi|radmin|wireguard|^wg|^ppp|^awdl|^llw|bluetooth|loopback/i;
const REAL_NAME = /wi-?fi|wlan|wireless|^wl|^en\d|^eth|ethernet/i;
// First bytes of the hardware address of Hyper-V, VirtualBox, VMware, Parallels and Docker.
const VIRTUAL_MAC = /^(00:15:5d|08:00:27|0a:00:27|00:50:56|00:0c:29|00:05:69|00:1c:42|02:42)/i;

function score(name, { address, mac }) {
  let points = 0;
  if (address.startsWith('192.168.')) points += 30;
  else if (address.startsWith('10.')) points += 20;
  else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) points += 10;
  if (address.startsWith('192.168.56.')) points -= 50; // VirtualBox host-only
  if (REAL_NAME.test(name)) points += 15;
  if (/wi-?fi|wlan|wireless/i.test(name)) points += 5;
  if (VIRTUAL_NAME.test(name) || VIRTUAL_MAC.test(mac || '')) points -= 100;
  return points;
}

const usable = (interfaces) => Object.entries(interfaces).flatMap(([name, addresses]) =>
  (addresses || []).filter((entry) => (entry.family === 'IPv4' || entry.family === 4) && !entry.internal && !entry.address.startsWith('169.254.'))
    .map((entry) => ({ name, ...entry })));

function pickLanAddress(interfaces = os.networkInterfaces()) {
  const candidates = usable(interfaces).sort((a, b) => score(b.name, b) - score(a.name, a));
  return candidates[0]?.address || '127.0.0.1';
}

const ownAddresses = (interfaces = os.networkInterfaces()) => usable(interfaces).map((entry) => entry.address);

module.exports = { pickLanAddress, ownAddresses };
