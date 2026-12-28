/** Saves, and other work outside React Query, that someone waits for right now. */
export const jobs = new Set<{ since: number; read: boolean }>();
const hearers = new Set<() => void>();
const tell = () => hearers.forEach((hear) => hear());
export const onJobs = (hear: () => void) => { hearers.add(hear); return () => { hearers.delete(hear); }; };

/** Work begins. Call what this returns when it has ended, well or badly. */
export function begin(read = false): () => void {
  const job = { since: Date.now(), read };
  jobs.add(job); tell();
  return () => { if (jobs.delete(job)) tell(); };
}
