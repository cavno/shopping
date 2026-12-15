const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
const TOKEN_KEY = "purepick_access_token";

export function getToken(): string {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(t: string) {
  if (t.trim()) window.localStorage.setItem(TOKEN_KEY, t.trim());
  else window.localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getToken();
  if (token) headers["X-PurePick-Token"] = token;
  const res = await fetch(`${BASE_PATH}/api/v1${path}`, { ...init, headers: { ...headers, ...(init.headers || {}) } });
  if (!res.ok) {
    let msg = `请求失败（${res.status}）`;
    try {
      const j = await res.json();
      if (j.detail) msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch {}
    throw new ApiError(res.status, msg);
  }
  return res.json();
}

export type Point = { point: string; ids?: string[] };

export type ProductSummary = {
  verdict?: string;
  pros?: Point[];
  cons?: Point[];
  long_term?: Point[];
  install?: Point[];
};

export type Product = {
  key: string;
  site: string;
  site_name: string;
  title: string;
  shop: string;
  price: number | null;
  currency?: string;
  url: string;
  total: number;
  useful: number;
  noise: number;
  noise_ratio: number | null;
  followups: number;
  summary: ProductSummary | null;
  price_info: {
    final: number;
    final_label: string;
    listed: number | null;
    spec: string;
    day: string;
    count: number;
    min: number;
    max: number;
    history: { day: string; final: number; listed: number | null }[];
  } | null;
};

export type TopicSummary = {
  conclusion?: string;
  ranking?: { product_key: string; why: string; ids?: string[] }[];
  common_issues?: Point[];
  buying_tips?: Point[];
  marketing_watch?: string;
};

export type Report = {
  topic: { id: number; name: string; status: string; status_detail: string; summary_at: string | null };
  counts: { total: number; useful: number; thin: number; noise: number; irrelevant: number; pending: number; noise_types: Record<string, number> };
  summary: TopicSummary | null;
  products: Product[];
  noise: { 各来源: Record<string, Record<string, number>>; 噪音最多的账号: { 账号: string; 条数: number }[] };
};

export type Item = {
  id: string;
  site: string;
  kind: string;
  product_key: string | null;
  user: string;
  date: string;
  content: string;
  append_content: string;
  append_days: number | null;
  sku: string;
  likes: number | null;
  image_count: number;
  page_url: string;
  label: string;
  noise_type: string;
  reason: string;
  facts: string[];
  by_user: boolean;
  // English reviews (Amazon/eBay): content/append_content are the Chinese translation, original_* the English text
  lang?: string;
  original_content?: string;
  original_append?: string;
};

export type TopicRow = {
  id: number;
  name: string;
  status: string;
  status_detail: string;
  total: number;
  useful: number;
  noise: number;
  products: number;
  created_at: string;
};

export const SITE_NAMES: Record<string, string> = {
  jd: "京东", tmall: "天猫", taobao: "淘宝", xiaohongshu: "小红书", zhihu: "知乎", weibo: "微博", douyin: "抖音",
  amazon: "美国亚马逊", ebay: "eBay",
};
export const LABEL_NAMES: Record<string, string> = {
  useful: "真实有用", thin: "信息量低", noise: "营销噪音", irrelevant: "无关", pending: "待判断",
};
export const NOISE_NAMES: Record<string, string> = { fake: "刷单/水军", promo: "软广/导流", official: "官方/商家", none: "" };

export type Evidence = { source?: string; url?: string; quote?: string; type?: string };
export type Brand = { brand: string; position?: string; strengths?: string; weaknesses?: string; evidence?: Evidence[]; confidence?: string };
export type ModelInfo = {
  model: string; aliases?: string[]; year?: string; status?: string; params?: Record<string, string>;
  verified?: boolean; verify_urls?: string[]; conflicts?: { claim?: string; official?: string; source?: string }[];
};
export type Series = { series: string; positioning?: string; price_band?: string; generations?: { gen?: string; year?: string; changes?: string }[]; models?: ModelInfo[] };
export type BrandLine = { brand: string; official_site?: string; series?: Series[]; notes?: string; error?: string };
export type EnglishName = {
  brand?: string; model?: string; aliases?: string[]; search?: string; sold_overseas?: boolean;
  same_hardware?: "same" | "different" | "unknown"; differences?: string; evidence?: { source?: string; url?: string }[];
  confidence?: string;
};
export type Candidate = { brand: string; series?: string; model: string; aliases?: string[]; positioning?: string; price_band?: string; why?: string; watch?: string[]; search?: string; en?: EnglishName };

export type Research = {
  id: number;
  category: string;
  status: "queued" | "running" | "done" | "failed";
  stage: string;
  status_detail: string;
  model: string;
  topic_id: number | null;
  collect_status: "none" | "pending" | "collecting" | "done";
  collect_detail: string;
  created_at: string;
  updated_at: string;
  cached?: boolean;
  data: {
    definition?: {
      name?: string;
      forms?: { form: string; fit?: string }[];
      key_params?: { param: string; why?: string; how_to_read?: string; hype?: string }[];
      long_term_costs?: string[];
    };
    brands?: Brand[];
    marketing_sources?: { source: string; pattern?: string }[];
    lines?: Record<string, BrandLine>;
    selection?: { summary?: string; candidates?: Candidate[]; excluded?: { model: string; why?: string }[] };
    log?: { at: string; stage: string; msg: string }[];
  };
};

export type ResearchRow = Omit<Research, "data"> & { candidates: number };
