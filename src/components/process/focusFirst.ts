/**
 * The field a window opens on: `<input ref={focusFirst}>`. React's own autoFocus moves the focus before the window has noted
 * who opened it, so the keyboard could not go back there; the window then also took the focus to its close button.
 */
export const focusFirst = (el: HTMLElement | null) => el?.setAttribute('autofocus', '');
