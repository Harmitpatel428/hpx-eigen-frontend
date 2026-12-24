import { firmColors } from './color';
import { initials } from './engraving';
import { logoSrc } from './logo';

/** The page's own icons, for when no firm is known. */
const own = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"]')];
let shown: HTMLLinkElement | undefined;

/** Marks the browser tab as the firm's. An engraving is too fine for 16 pixels, so this is plain initials, or a square logo. */
export function tabIcon(firm: { name: string; color?: string | null; logoUrl?: string | null } | null | undefined): void {
  shown?.remove();
  shown = undefined;
  if (!firm) return document.head.append(...own);
  own.forEach((link) => link.remove());
  const icon = shown = document.createElement('link');
  icon.rel = 'icon';
  icon.href = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="${firmColors(firm.color).textLight}"/><text x="16" y="16.5" fill="#fff" font-family="Inter,Arial,sans-serif" font-size="15" font-weight="700" text-anchor="middle" dominant-baseline="central">${initials(firm.name)}</text></svg>`)}`;
  document.head.append(icon);
  if (!firm.logoUrl) return;
  const logo = new Image();
  logo.onload = () => { if (Math.abs(logo.naturalWidth / logo.naturalHeight - 1) < 0.2) icon.href = logo.src; };
  logo.src = logoSrc(firm.logoUrl);
}
