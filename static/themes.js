// Color themes. Loaded in <head> so the saved theme applies before first paint.
window.THEMES = {
  gulf: { name: "Gulf Stream", vars: {} }, // the defaults in style.css
  night: { name: "Night Swamp", vars: {
    night: "#07141a", swamp: "#0d2a2f", swamp2: "#12383c", mute: "#8fb3ad", sea: "#2de2e6", common: "#7fd1b9", uncommon: "#2de2e6",
    "deep-top": "#07141a", "deep-bottom": "#1a1530", glow: "#2de2e6", ink2: "#d9e6e3" } },
  glades: { name: "Everglades", vars: {
    night: "#0a2416", swamp: "#123d24", swamp2: "#1c5533", mute: "#a9d4b5", sea: "#7dffb0", common: "#c9e88a", uncommon: "#7dffb0",
    hot: "#ff7a3d", "hot-shadow": "#a8461a", rare: "#ff7a3d", sun: "#ffd23f", legendary: "#ffd23f",
    "deep-top": "#123d24", "deep-bottom": "#061a0f", glow: "#c9ff8a", ink2: "#dcebd9" } },
  ocean: { name: "Ocean Drive", vars: {
    night: "#1d0f33", swamp: "#2e1850", swamp2: "#43246e", mute: "#c3a9e0", sea: "#4fe8ff", common: "#b49bff", uncommon: "#4fe8ff",
    "deep-top": "#3a1660", "deep-bottom": "#120822", glow: "#ff7ad9", ink2: "#e6dcf2" } },
  storm: { name: "Hurricane", vars: {
    night: "#11181f", swamp: "#1d2731", swamp2: "#2b3946", mute: "#a9b8c5", sea: "#9fd8ff", common: "#c5d3de", uncommon: "#9fd8ff",
    hot: "#ff5a36", "hot-shadow": "#a3301a", rare: "#ff5a36", sun: "#ffd23f", legendary: "#ffd23f",
    "deep-top": "#2b3946", "deep-bottom": "#0a0f14", glow: "#9fd8ff", ink2: "#dde5ec" } },
};

window.applyTheme = function (key) {
  const t = THEMES[key] ? key : "gulf";
  const root = document.documentElement;
  // clear any previous overrides, then set this theme's
  for (const th of Object.values(THEMES)) for (const k in th.vars) root.style.removeProperty(`--${k}`);
  for (const [k, v] of Object.entries(THEMES[t].vars)) root.style.setProperty(`--${k}`, v);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue("--night").trim() || "#03303a";
  localStorage.setItem("soflo_theme", t);
  return t;
};

applyTheme(localStorage.getItem("soflo_theme"));
