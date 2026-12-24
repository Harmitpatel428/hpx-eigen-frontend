/** 5:00–11:59 morning, 12:00–16:59 afternoon, otherwise evening. Browser time, like the header clock. */
export function greeting(now: Date = new Date()): string {
  const h = now.getHours();
  return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening';
}
