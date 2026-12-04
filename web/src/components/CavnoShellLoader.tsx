"use client";

import { useEffect } from "react";

interface CavnoShellLoaderProps {
  enabled: boolean;
}

/**
 * Loads cavno.org's root `/projects-shell.js` strictly AFTER React 19 hydration completes,
 * preventing hydration reconciliation from stripping `#cavno-projects-shell` or `body.cv-embedded`.
 */
export function CavnoShellLoader({ enabled }: CavnoShellLoaderProps) {
  useEffect(() => {
    if (!enabled) return;

    const existingHost = document.getElementById("cavno-projects-shell");
    if (existingHost) {
      document.body.classList.add("cv-embedded");
      return;
    }

    // Avoid duplicate script injection across StrictMode double-effects
    const prevScript = document.querySelector<HTMLScriptElement>(
      'script[data-cavno-shell-loader="1"]'
    );
    if (prevScript) {
      prevScript.remove();
    }

    const script = document.createElement("script");
    script.src = "/projects-shell.js";
    script.async = true;
    script.dataset.cavnoShellLoader = "1";
    document.head.appendChild(script);
  }, [enabled]);

  return null;
}
