// Minimal typings + accessor for the Telegram Mini App (WebApp) SDK.
//
// The SDK is injected by https://telegram.org/js/telegram-web-app.js and is
// only available in the browser, inside the Telegram client. `initDataUnsafe`
// is used for display only; identity is always taken from server-verified
// `initData` (see src/server/validate-telegram-init-data.ts).

export interface TelegramWebAppUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
  is_premium?: boolean;
}

export interface TelegramWebApp {
  /** Signed init data string — verified server-side before it is trusted. */
  initData: string;
  /** Parsed init data. "Unsafe" because it isn't verified on the client. */
  initDataUnsafe: {
    user?: TelegramWebAppUser;
    auth_date?: number;
    hash?: string;
    [key: string]: unknown;
  };
  version: string;
  platform: string;
  colorScheme: "light" | "dark";
  ready: () => void;
  expand: () => void;
  /** Opens a t.me link inside Telegram (share sheet, bot chat, channel). */
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  HapticFeedback?: {
    impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
    notificationOccurred: (type: "error" | "success" | "warning") => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

/** Returns the Telegram WebApp instance, or null outside the Telegram client. */
export function getTelegramWebApp(): TelegramWebApp | null {
  if (typeof window === "undefined") return null;
  const webApp = window.Telegram?.WebApp ?? null;
  // The SDK script also loads in a normal browser, with empty initData.
  return webApp && webApp.initData ? webApp : null;
}

export function haptic(kind: "tap" | "success" | "error"): void {
  const h = getTelegramWebApp()?.HapticFeedback;
  if (!h) return;
  try {
    if (kind === "tap") h.impactOccurred("medium");
    else h.notificationOccurred(kind);
  } catch {
    // Older clients: haptics are a nicety, never a failure.
  }
}

/**
 * Open Telegram's "share to chat" sheet with a link and a ready message.
 * Falls back to the system share sheet, then to copying the text.
 * Returns how the text left the app.
 */
export async function shareText(
  text: string,
  url: string | null,
): Promise<"telegram" | "system" | "copied"> {
  const webApp = getTelegramWebApp();
  if (webApp?.openTelegramLink) {
    const target = url ?? "https://t.me/";
    const link = `https://t.me/share/url?url=${encodeURIComponent(target)}&text=${encodeURIComponent(text)}`;
    webApp.openTelegramLink(link);
    return "telegram";
  }
  const full = url ? `${text}\n${url}` : text;
  if (typeof navigator !== "undefined" && navigator.share) {
    try {
      await navigator.share({ text: full });
      return "system";
    } catch {
      // cancelled — fall through to copy
    }
  }
  await navigator.clipboard?.writeText(full);
  return "copied";
}
