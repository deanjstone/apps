export const SESSION_EXPIRED_MESSAGE = "Your session expired — reload to sign in again.";

const ACCESS_HOST_SUFFIX = ".cloudflareaccess.com";

export interface AccessResponseLike {
  type?: string;
  redirected?: boolean;
  url?: string;
}

function isSameOriginApiPath(url: string, origin: string): boolean {
  try {
    const resolved = new URL(url, origin);
    if (resolved.origin !== new URL(origin).origin) return false;
    return resolved.pathname === "/api" || resolved.pathname.startsWith("/api/");
  } catch {
    return false;
  }
}

function isAccessHost(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return new URL(url).hostname.endsWith(ACCESS_HOST_SUFFIX);
  } catch {
    return false;
  }
}

// When the Access session lapses, the edge answers every /api request with a
// 302 to <team>.cloudflareaccess.com. Requests are made with redirect: "manual",
// which turns that into an opaque redirect instead of a cross-origin redirect
// that makes fetch throw. A bare fetch TypeError is therefore an ordinary
// network failure (offline, DNS, Worker down) and is deliberately not matched.
export function isAccessSessionExpired(
  _error: unknown,
  response: AccessResponseLike | undefined,
  url: string,
  origin: string,
): boolean {
  if (!response || !isSameOriginApiPath(url, origin)) return false;
  if (response.type === "opaqueredirect") return true;
  return response.redirected === true && isAccessHost(response.url);
}

export interface SessionExpiredStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): boolean;
  markExpired(): void;
}

export function createSessionExpiredStore(): SessionExpiredStore {
  let expired = false;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => expired,
    markExpired() {
      if (expired) return;
      expired = true;
      for (const listener of listeners) listener();
    },
  };
}
