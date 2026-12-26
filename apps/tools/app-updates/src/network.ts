import { BlockList } from 'node:net';

const home = new BlockList();
home.addSubnet('10.0.0.0', 8);
home.addSubnet('172.16.0.0', 12);
home.addSubnet('192.168.0.0', 16);
home.addSubnet('127.0.0.0', 8);
home.addSubnet('fe80::', 10, 'ipv6');
home.addSubnet('fc00::', 7, 'ipv6');
home.addAddress('::1', 'ipv6');

/** An address of the home network, or this computer's own. */
export function fromHome(address: string | undefined): boolean {
  if (!address) return false;
  const plain = address.replace(/^::ffff:/i, '').replace(/%.*$/, '');
  return home.check(plain, plain.includes(':') ? 'ipv6' : 'ipv4');
}
