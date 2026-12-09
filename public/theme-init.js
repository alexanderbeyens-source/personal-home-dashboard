// Applies the saved appearance before the first paint (no flash of the wrong theme).
// Kept as a same-origin file because the CSP does not allow inline scripts. Mirrors src/theme.ts.
(function () {
  var dark = ["gloed", "gletsjer", "orchidee"];
  var light = ["zand", "porselein", "bloesem"];
  var settings = {};
  try { settings = JSON.parse(localStorage.getItem("northstar.theme") || "{}") || {}; } catch (e) { settings = {}; }
  var mode = settings.mode === "light" || settings.mode === "system" ? settings.mode : "dark";
  if (mode === "system") mode = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  var root = document.documentElement;
  root.setAttribute("data-mode", mode);
  root.setAttribute("data-theme", mode === "dark"
    ? (dark.indexOf(settings.dark) >= 0 ? settings.dark : "gloed")
    : (light.indexOf(settings.light) >= 0 ? settings.light : "zand"));
})();
