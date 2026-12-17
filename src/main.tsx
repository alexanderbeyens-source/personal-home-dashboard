import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { currentPath } from "./components/AppShell";
import { preloadPages } from "./routes";
// The two fonts come from Northstar itself (open-source Fontsource packages, OFL-1.1) instead of
// Google Fonts: no extra domains, nothing for Google to see, and the service worker keeps them.
import "@fontsource-variable/dm-sans/opsz.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "./styles.css";

// The app opens without network (the shopping list in the shop): see public/sw.js. Only in the
// built app, so the dev server never serves old files.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}

// The file for this page starts loading while the session is still being checked.
preloadPages(currentPath());

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
