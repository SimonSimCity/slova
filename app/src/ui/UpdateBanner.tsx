// Offline support and updates: the service worker caches the app; a new version is offered with a banner.

import { useEffect, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";

export function UpdateBanner() {
  const [later, setLater] = useState(false);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Look for a new version every hour while the app stays open.
      if (reg) setInterval(() => void reg.update(), 60 * 60_000);
    },
  });
  // "Later" hides the banner for this session only; the update installs on the next start anyway.
  useEffect(() => setLater(false), [needRefresh]);
  if (!needRefresh || later) return null;
  return (
    <div className="update-banner" role="status">
      New version
      <button className="later" onClick={() => setLater(true)}>
        Later
      </button>
      <button onClick={() => void updateServiceWorker(true)}>Reload</button>
    </div>
  );
}
