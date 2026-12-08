/** localStorage key holding "light" | "dark" once a person picks a theme. */
export const THEME_STORAGE_KEY = "brewqr-theme";

/**
 * Inlined in <head> so it runs before first paint: applies the saved theme, or
 * the device preference when none was chosen. Prevents a flash of the wrong theme.
 */
export const themeInitScript = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");var d=t?t==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.classList.toggle("dark",d)}catch(e){}})();`;
