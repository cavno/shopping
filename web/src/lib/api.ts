import type {
  AffiliateSearchItem,
  NoisePreviewItem,
  ProviderStatusItem,
  RuntimeSettings,
  ScoreWeights,
  ShoppingSessionDetail,
  ShoppingSessionSummary,
  SkuDetail,
} from "./types";

const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || BASE_PATH).replace(/\/+$/, "");
const TOKEN_STORAGE_KEY = "purepick_access_token";

export function getStoredAccessToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function setStoredAccessToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = token.trim();
    if (trimmed) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function authHeaders(): Record<string, string> {
  const token = getStoredAccessToken();
  return token ? { "X-PurePick-Token": token } : {};
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = String(body.detail);
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () =>
    request<{ status: string; service: string; auth_protected?: boolean; auth_mode?: string }>(
      "/api/v1/health"
    ),

  listSessions: () => request<ShoppingSessionSummary[]>("/api/v1/sessions"),

  getSession: (id: string) => request<ShoppingSessionDetail>(`/api/v1/sessions/${id}`),

  createSession: (payload: {
    user_query: string;
    budget_min?: number | null;
    budget_max?: number | null;
    category_hint?: string | null;
    use_llm?: boolean;
  }) =>
    request<ShoppingSessionDetail>("/api/v1/sessions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateWeights: (sessionId: string, weights: ScoreWeights) =>
    request<ShoppingSessionDetail>(`/api/v1/sessions/${sessionId}/weights`, {
      method: "PATCH",
      body: JSON.stringify({ weights }),
    }),

  deleteSession: (sessionId: string) =>
    request<{ ok: boolean; message: string }>(`/api/v1/sessions/${sessionId}`, {
      method: "DELETE",
    }),

  exportReport: async (sessionId: string): Promise<string> => {
    const res = await fetch(`${API_BASE}/api/v1/sessions/${sessionId}/report`, {
      headers: authHeaders(),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`导出失败 (HTTP ${res.status})`);
    return res.text();
  },

  getSkuDetail: (skuId: string) => request<SkuDetail>(`/api/v1/skus/${skuId}`),

  previewNoise: (payload: {
    texts: string[];
    platform: string;
    source_type: string;
    days_after_purchase: number;
    is_repeat_buyer: boolean;
    rating?: number | null;
  }) =>
    request<NoisePreviewItem[]>("/api/v1/ingest/noise-preview", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  captureItem: (payload: Record<string, unknown>) =>
    request<{
      sku_id: string;
      canonical_key: string;
      matched_existing_sku: boolean;
      offers_added: number;
      reviews_ingested: number;
      noise_filtered: number;
      clean_kept: number;
      updated_score: { composite_score: number };
    }>("/api/v1/ingest/capture", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getProviders: () => request<ProviderStatusItem[]>("/api/v1/ingest/providers"),

  affiliateSearch: (payload: {
    keyword: string;
    platforms: string[];
    session_id?: string | null;
    auto_import?: boolean;
  }) =>
    request<AffiliateSearchItem[]>("/api/v1/ingest/affiliate-search", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getSettings: () => request<RuntimeSettings>("/api/v1/settings"),

  updateSettings: (payload: Record<string, string>) =>
    request<RuntimeSettings>("/api/v1/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  testLlm: () =>
    request<{ ok: boolean; message: string }>("/api/v1/settings/test-llm", {
      method: "POST",
    }),
};
