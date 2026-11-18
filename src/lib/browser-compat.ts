/**
 * Browser compatibility checks for WebRTC and modern CSS features.
 * Used to show friendly error messages on unsupported browsers.
 */

export interface BrowserCheck {
  supported: boolean;
  reason?: string;
}

/**
 * Check if WebRTC is available (required for video calls).
 */
export function checkWebRTC(): BrowserCheck {
  if (typeof window === "undefined") {
    return { supported: true }; // SSR, assume supported
  }

  const hasRTCPeerConnection =
    typeof RTCPeerConnection !== "undefined" ||
    typeof (window as unknown as { webkitRTCPeerConnection?: unknown }).webkitRTCPeerConnection !==
      "undefined";

  if (!hasRTCPeerConnection) {
    return {
      supported: false,
      reason: "This browser can't join live classes. Please open in Chrome or Safari.",
    };
  }

  return { supported: true };
}

/**
 * Check if browser version meets minimum requirements.
 * Tailwind v4 CSS needs Chrome 99+ / Safari 15.4+ / Firefox 103+
 */
export function checkBrowserVersion(): BrowserCheck {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { supported: true }; // SSR
  }

  const ua = navigator.userAgent;

  // Chrome/Chromium check (also covers Edge, Opera, etc.)
  const chromeMatch = ua.match(/Chrome\/(\d+)/);
  if (chromeMatch) {
    const version = parseInt(chromeMatch[1], 10);
    if (version < 99) {
      return {
        supported: false,
        reason: `Your browser (Chrome ${version}) is outdated. Please update to Chrome 99+ or use a modern browser.`,
      };
    }
    return { supported: true };
  }

  // Safari check (iOS and macOS)
  const safariMatch = ua.match(/Version\/(\d+)\.(\d+)/);
  const isSafari = ua.includes("Safari") && !ua.includes("Chrome");
  if (isSafari && safariMatch) {
    const major = parseInt(safariMatch[1], 10);
    const minor = parseInt(safariMatch[2], 10);
    const version = major + minor / 10;
    if (version < 15.4) {
      return {
        supported: false,
        reason: `Your browser (Safari ${major}.${minor}) is outdated. Please update to Safari 15.4+ or use Chrome.`,
      };
    }
    return { supported: true };
  }

  // Firefox check
  const firefoxMatch = ua.match(/Firefox\/(\d+)/);
  if (firefoxMatch) {
    const version = parseInt(firefoxMatch[1], 10);
    if (version < 103) {
      return {
        supported: false,
        reason: `Your browser (Firefox ${version}) is outdated. Please update to Firefox 103+ or use Chrome.`,
      };
    }
    return { supported: true };
  }

  // Android WebView / in-app browsers often lack WebRTC
  if (ua.includes("wv") || ua.includes("Instagram") || ua.includes("FBAN")) {
    return {
      supported: false,
      reason: "In-app browsers can't join live classes. Please open in Chrome or Safari.",
    };
  }

  // Opera Mini doesn't support WebRTC
  if (ua.includes("Opera Mini")) {
    return {
      supported: false,
      reason: "Opera Mini can't join live classes. Please use Chrome or Safari.",
    };
  }

  // Unknown browser - allow but warn
  return { supported: true };
}

/**
 * Run all browser compatibility checks.
 */
export function checkBrowserCompatibility(): BrowserCheck {
  const webrtc = checkWebRTC();
  if (!webrtc.supported) {
    return webrtc;
  }

  const version = checkBrowserVersion();
  if (!version.supported) {
    return version;
  }

  return { supported: true };
}
