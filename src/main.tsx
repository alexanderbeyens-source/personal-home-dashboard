import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { currentPath } from "./components/AppShell";
import { preloadPages } from "./routes";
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
