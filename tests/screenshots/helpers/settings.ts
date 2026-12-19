// Fixed inputs of the screenshot specs. The config and the helpers read them from here, so the
// browser, the page and the injected style always agree.

/** The browser window. The panel is placed by the page size, so it stays fixed. */
export const VIEWPORT = { width: 1280, height: 900 } as const;

export const LOCALE = "en-US";
export const TIMEZONE = "UTC";

/** The clock of every page (Date and Date.now), so a time on a screen cannot change between runs. */
export const FIXED_TIME = new Date("2026-01-15T10:00:00.000Z");

/**
 * One font for the page and the panel. Liberation Sans is installed with the browser's system
 * dependencies on ubuntu-24.04 (`npx playwright-core install --with-deps chromium`); Arial and
 * sans-serif are the fallbacks on another machine. The panel asks for Raleway, Roboto and Montserrat
 * without bundling them, so without this rule the glyphs would depend on the machine.
 */
export const FONT_FAMILY = '"Liberation Sans", Arial, sans-serif';

/**
 * Hides the caret and every animation and transition, and the toasts (their timers are not fixed):
 * sonner in the panel and the SDK's sweetalert2 toast on the host page ("Successfully added your click",
 * which fades out after a few seconds and would otherwise show up half faded).
 */
export const STABLE_CSS = `
*, *::before, *::after {
  font-family: ${FONT_FAMILY} !important;
  animation: none !important;
  transition: none !important;
  caret-color: transparent !important;
  scroll-behavior: auto !important;
}
[data-sonner-toaster], .swal2-container { display: none !important; }
`;
