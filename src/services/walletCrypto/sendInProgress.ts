/** Transfers this tab has posted and has no answer for yet. A reload now would lose the answer. */
let posting = 0;
const listeners = new Set<() => void>();
const change = (by: number) => { posting += by; listeners.forEach(listener => listener()); };

export const sendInProgress = (): boolean => posting > 0;

export function subscribeSendInProgress(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export async function whileSending<T>(post: () => Promise<T>): Promise<T> {
  change(1);
  try { return await post(); } finally { change(-1); }
}
