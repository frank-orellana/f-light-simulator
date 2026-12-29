// The model editor's windows that are open, on this PC and on paired devices, for an agent (modelMcp.ts):
// what they show and what they are asked goes over Vite's websocket to src/agentBridge.ts.
import { ServerResponse, type IncomingMessage } from 'node:http';
import type { ViteDevServer } from 'vite';
import { allowDevice } from 'web-dev-dashboard/guard';
import { isThisPc } from './thisPc.ts';
import type { AskName, Asks, Question, Refusal, Reply } from './src/agentProtocol.ts';

/** The editor would not do it. */
export class Refused extends Error {
  why: Refusal;
  constructor(why: Refusal) {
    super(typeof why === 'string' ? why : why.problem);
    this.why = why;
  }
}
export interface EditorWindow {
  /** Where it is open. */
  on: 'this PC' | 'a paired device';
  ask<K extends AskName>(name: K, ask: Asks[K]['ask']): Promise<Asks[K]['answer']>;
}
/** The open windows, the one last used first, on whichever device. */
export type EditorWindows = () => Promise<EditorWindow[]>;

/** How long a window may take to answer, and to come back when its page or the server starts again, ms. */
const ANSWER_MS = 20_000, BACK_MS = 8000;

/** Vite's websocket does not pass the server's guard (vite.config.ts): asked here, its answer to a refused one unsent. */
const allowed = (req: IncomingMessage) => allowDevice(req, new ServerResponse(req));
const placeOf = ({ socket }: IncomingMessage): EditorWindow['on'] =>
  (isThisPc(socket.remoteAddress) || socket.remoteAddress === socket.localAddress ? 'this PC' : 'a paired device');

export function editorWindows(server: Pick<ViteDevServer, 'ws'>): EditorWindows {
  type Client = Parameters<Parameters<typeof server.ws.on<'agent:editor'>>[1]>[1];
  const { ws } = server, requests = new WeakMap<object, IncomingMessage>(), windows = new Map<Client, number>();
  const waiting = new Map<number, { of: Client; done: (reply: Reply) => void; fail: (e: Error) => void }>();
  let questions = 0, away = Date.now();

  ws.on('connection', (socket, req) => {
    requests.set(socket, req);
    socket.on('close', () => {
      for (const client of windows.keys()) if (client.socket === socket) leave(client);
    });
  });
  function leave(client: Client) {
    if (!windows.delete(client)) return;
    away = Date.now();
    for (const [n, { of, fail }] of waiting) {
      if (of !== client) continue;
      waiting.delete(n);
      fail(new Error('the model editor was closed or loaded again before it answered; read the model again'));
    }
  }
  /** Asked each time: a device can be unpaired while its window is open. */
  const mayAnswer = (client: Client) => {
    const req = requests.get(client.socket);
    return !!req && allowed(req);
  };
  // How long ago it was last used, ms (the devices' clocks differ); null: it closes.
  ws.on('agent:editor', (ago: number | null, client) => {
    if (ago === null) leave(client);
    else if (mayAnswer(client)) windows.set(client, Date.now() - ago);
  });
  ws.on('agent:reply', (reply: Reply, client) => {
    const question = waiting.get(reply.n);
    if (!question || question.of !== client) return;
    waiting.delete(reply.n);
    question.done(reply);
  });

  const windowOf = (client: Client): EditorWindow => ({
    on: placeOf(requests.get(client.socket)!),
    ask: async (name, ask) => {
      const n = ++questions;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const reply = await new Promise<Reply>((done, fail) => {
        waiting.set(n, { of: client, done, fail });
        timer = setTimeout(() => { waiting.delete(n); fail(new Error('the model editor does not answer: a question may be open in its window, or its phone may be asleep: ask the user to look at it')); }, ANSWER_MS);
        client.send('agent:ask', { n, name, ask } as Question);
      }).finally(() => clearTimeout(timer));
      if ('refused' in reply) throw new Refused(reply.refused);
      return reply.answer as Asks[typeof name]['answer'];
    },
  });

  return async () => {
    // Just after a start, a page that was open is loading again.
    while (!windows.size && Date.now() - away < BACK_MS) await new Promise((r) => setTimeout(r, 100));
    for (const client of windows.keys()) if (!mayAnswer(client)) leave(client);
    return [...windows].sort(([, a], [, b]) => b - a).map(([client]) => windowOf(client));
  };
}
