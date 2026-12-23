import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { initSettings } from "./lib/settings.ts";
import { App } from "./App.tsx";
import "@fontsource-variable/noto-sans";
import "./styles.css";

registerSW({ immediate: true });
// Ask the browser to keep the database when storage runs low.
void navigator.storage?.persist?.();

void initSettings().then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
