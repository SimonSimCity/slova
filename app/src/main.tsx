import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initSettings } from "./lib/settings.ts";
import { App } from "./App.tsx";
import "@fontsource-variable/noto-sans";
import "./styles.css";

// Ask the browser to keep the database when storage runs low.
void navigator.storage?.persist?.();

void initSettings().then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
