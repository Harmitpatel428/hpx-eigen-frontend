/** The server gives a path. During development it answers on another port. */
export const logoSrc = (url: string) => (url.startsWith('/') ? `${import.meta.env.VITE_API_URL ?? ''}${url}` : url);
