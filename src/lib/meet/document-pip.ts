// Chrome's Document Picture-in-Picture: a small always-on-top window the page fills with its own HTML.
// TypeScript's DOM types don't have it yet, so the few parts used here are declared.
// https://developer.chrome.com/docs/web-platform/document-picture-in-picture

interface DocumentPictureInPicture extends EventTarget {
  readonly window: Window | null;
  requestWindow(options?: {
    width?: number;
    height?: number;
    disallowReturnToOpener?: boolean;
  }): Promise<Window>;
}

function api(): DocumentPictureInPicture | null {
  if (typeof window === "undefined") return null;
  return (
    (window as unknown as { documentPictureInPicture?: DocumentPictureInPicture })
      .documentPictureInPicture ?? null
  );
}

// Chrome and Edge 116+ on desktop. Firefox and Safari don't have it, so the option isn't offered there.
export function pipSupported(): boolean {
  return api() !== null;
}

export function currentPipWindow(): Window | null {
  return api()?.window ?? null;
}

export async function openPipWindow(width: number, height: number): Promise<Window> {
  const pip = api();
  if (!pip) throw new Error("Picture-in-picture isn't available in this browser");
  const win = await pip.requestWindow({ width, height });
  copyStyles(win.document);
  return win;
}

// The new window starts blank: bring the page's styles (Tailwind, theme variables, fonts) and the
// <html>/<body> classes along, so the content looks the same as in the tab.
function copyStyles(target: Document) {
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const css = Array.from(sheet.cssRules)
        .map((rule) => rule.cssText)
        .join("\n");
      const style = target.createElement("style");
      style.textContent = css;
      target.head.appendChild(style);
    } catch {
      // A stylesheet from another origin can't be read: link to it instead.
      if (sheet.href) {
        const link = target.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        target.head.appendChild(link);
      }
    }
  }
  target.documentElement.className = document.documentElement.className;
  for (const { name, value } of Array.from(document.documentElement.attributes)) {
    if (name.startsWith("data-") || name === "style")
      target.documentElement.setAttribute(name, value);
  }
  target.body.className = document.body.className;
}

// Chrome opens the window by itself when the person switches tabs during a call (camera or microphone
// in use), if the page asks for it through Media Session. Returns a function that stops asking.
export function onAutoPictureInPicture(handler: () => void): () => void {
  const session = typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
  if (!session || !pipSupported()) return () => undefined;
  try {
    // "enterpictureinpicture" is newer than TypeScript's list of actions.
    session.setActionHandler("enterpictureinpicture" as MediaSessionAction, handler);
  } catch {
    return () => undefined;
  }
  return () => {
    try {
      session.setActionHandler("enterpictureinpicture" as MediaSessionAction, null);
    } catch {
      // Already gone.
    }
  };
}
