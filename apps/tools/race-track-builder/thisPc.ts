// What only this PC may use of the builder's server, which paired devices can open too.
import type { IncomingMessage } from 'node:http';

/** A connection's far end is this computer. */
export const isThisPc = (address: string | undefined) => !!address && /^(::1|(::ffff:)?127(\.\d{1,3}){3})$/.test(address);

const LOCAL_NAME = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/**
 * A program on this PC asks, not a web page: from its own address, by a local name (a page whose name
 * was pointed at this PC has another), and with no Origin, or this server's own.
 */
export function fromThisPc({ socket, headers }: Pick<IncomingMessage, 'socket' | 'headers'>): boolean {
  const { host = '', origin } = headers;
  return isThisPc(socket.remoteAddress) && LOCAL_NAME.test(host) && (origin === undefined || /^https?:\/\/(.*)$/.exec(origin)?.[1] === host);
}
