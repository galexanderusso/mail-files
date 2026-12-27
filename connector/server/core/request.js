// One request, from the moment a tool is called until its reply: what the reply must say whatever the tool was asked (1.5.3, point 5). While the closed
// folders of Tresorit have come back empty from the settings, every reply that saves into Tresorit or attaches from it says so first.
// Whether a request does either is noted where every such place is allowed (lib/places.js), so that no tool has to think of it.
import { AsyncLocalStorage } from 'node:async_hooks';
import { closedWords } from '../lib/settings.js';

const now = new AsyncLocalStorage();
export const tresoritUsed = () => { const r = now.getStore(); if (r) r.tresorit = true; };
export const usesTresorit = () => { const r = now.getStore(); return Boolean(r && r.tresorit); };
export async function runTool(ctx, fn, args, extra) {
  const r = { tresorit: false };
  const out = await now.run(r, () => fn(args, extra));
  const first = r.tresorit ? closedWords(ctx.settings) : '';
  if (!first) return out;
  if (typeof out === 'string') return `${first}\n\n${out}`;
  return { ...out, content: [{ type: 'text', text: first }, ...(out.content || [])] };
}
