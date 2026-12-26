import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initSettings } from "./lib/settings.ts";
import { finishSignIn, initTutor } from "./lib/tutor.ts";
import { navigate } from "./lib/router.ts";
import { App } from "./App.tsx";
import "@fontsource-variable/noto-sans";
import "./styles.css";

// Ask the browser to keep the database when storage runs low.
void navigator.storage?.persist?.();

void Promise.all([initSettings(), initTutor()]).then(() => {
  // Back from signing in to OpenRouter.
  if (finishSignIn()) navigate("/tutor-setup", { replace: true });
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
