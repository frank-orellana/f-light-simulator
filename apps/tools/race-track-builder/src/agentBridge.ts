// The open model editor's end of the agent's connection (docs/MODELS.md, "Working with an agent"):
// tells the builder's server that it is open and when it was last used, and answers what it asks.
import type { AskName, Asks, Question, Refusal, Reply } from './agentProtocol';

/** Thrown by an answer: it is not done, and why. */
export class Refuse extends Error {
  why: Refusal;
  constructor(why: Refusal) {
    super('refused');
    this.why = why;
  }
}
export type Answers = { [K in AskName]: (ask: Asks[K]['ask']) => Asks[K]['answer'] | Promise<Asks[K]['answer']> };

interface Hot {
  on<T>(event: string, cb: (data: T) => void): void;
  off<T>(event: string, cb: (data: T) => void): void;
  send(event: string, data: unknown): void;
}

/** Starts answering; gives what stops it. */
export function answerAgent(answers: Answers): () => void {
  // Vite gives a file `hot` only when it says `import.meta.hot`, as this does without its types.
  const hot = (import.meta as ImportMeta & { hot?: Hot }).hot;
  if (!hot) return () => {};
  let used = document.hasFocus() ? Date.now() : 0;
  const tell = () => hot.send('agent:editor', Date.now() - used); // how long ago: a phone's clock is not the PC's
  const use = () => {
    used = Date.now();
    tell();
  };
  const answer = async ({ n, name, ask }: Question) => {
    let reply: Reply;
    try {
      reply = { n, answer: await (answers[name] as (ask: unknown) => Asks[AskName]['answer'] | Promise<Asks[AskName]['answer']>)(ask) };
    } catch (e) {
      reply = { n, refused: e instanceof Refuse ? e.why : { problem: e instanceof Error ? e.message : String(e) } };
    }
    hot.send('agent:reply', reply);
  };
  const onAsk = (question: Question) => { answer(question).catch(console.error); };
  hot.on('agent:ask', onAsk);
  hot.on('vite:ws:connect', tell); // the server started again
  window.addEventListener('focus', use);
  window.addEventListener('pointerdown', use);
  tell();
  return () => {
    hot.off('agent:ask', onAsk);
    hot.off('vite:ws:connect', tell);
    window.removeEventListener('focus', use);
    window.removeEventListener('pointerdown', use);
    hot.send('agent:editor', null);
  };
}
