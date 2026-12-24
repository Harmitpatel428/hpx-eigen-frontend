const KEY = 'hpx:signup';

export type Draft = Record<'companyName' | 'name' | 'email' | 'phone' | 'age' | 'color' | 'sent', string>;

/** What was typed into sign-up. It lives in the tab, so a refresh loses nothing and a shared computer keeps nothing. Never a password. */
export const DRAFT = {
  read(empty: Draft): Draft {
    try {
      const kept = JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
      return Object.fromEntries(Object.entries(empty).map(([name, value]) => [name, typeof kept[name] === 'string' ? kept[name] : value])) as Draft;
    } catch { return empty; }
  },
  keep(draft: Draft): void { try { sessionStorage.setItem(KEY, JSON.stringify(draft)); } catch { /* no storage: a refresh starts over */ } },
  drop(): void { try { sessionStorage.removeItem(KEY); } catch { /* no storage */ } },
};
