import { auth } from "./firebase";

/**
 * Backend URL: set VITE_API_URL in frontend/.env.local (e.g. http://localhost:5000).
 * Falls back to localhost in development and to the deployed backend in production builds.
 */
export const API_BASE =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? "http://localhost:5000" : "https://ai-negotiation-backend.onrender.com");

/** Development only: skip Firebase login (backend must run with AUTH_DISABLED=true). */
export const DEV_BYPASS_AUTH = import.meta.env.DEV && import.meta.env.VITE_DEV_BYPASS_AUTH === "true";

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function getToken() {
  if (DEV_BYPASS_AUTH) return "dev-token";
  const user = auth.currentUser;
  if (!user) throw new ApiError(401, "Please sign in first.");
  return user.getIdToken();
}

async function request(path, { method = "GET", body, authenticated = true, text = false } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (authenticated) headers.Authorization = `Bearer ${await getToken()}`;
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, "Cannot reach the negotiation server. Check that the backend is running and try again.");
  }
  const payload = text && response.ok ? await response.text() : await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(response.status, payload.error || "The request failed.", payload.details || payload);
  }
  return payload;
}

export const api = {
  scenarios: () => request("/api/scenarios", { authenticated: false }),
  validate: (config) => request("/api/config/validate", { method: "POST", body: config }).catch((error) => {
    if (error.status === 400 && error.details?.errors) return error.details; // { valid:false, errors }
    throw error;
  }),
  createSession: (config) => request("/api/sessions", { method: "POST", body: config }),
  getSession: (id) => request(`/api/sessions/${id}`),
  step: (id) => request(`/api/sessions/${id}/step`, { method: "POST" }),
  run: (id) => request(`/api/sessions/${id}/run`, { method: "POST" }),
  humanAction: (id, action) => request(`/api/sessions/${id}/human-action`, { method: "POST", body: action }),
  transcript: (id) => request(`/api/sessions/${id}/transcript`, { text: true }),
  summary: (id) => request(`/api/sessions/${id}/summary`).then((r) => r.summary),
  sentiment: (id) => request(`/api/sessions/${id}/sentiment`).then((r) => r.sentiment),
  health: () => request("/api/health", { authenticated: false }),
  analytics: (filters = {}) => {
    const q = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
    return request(`/api/analytics${q ? `?${q}` : ""}`);
  },
  runBatch: (count = 36) => request("/api/analytics/batch", { method: "POST", body: { count } }),
  clearAnalytics: (origin) => request(`/api/analytics${origin ? `?origin=${origin}` : ""}`, { method: "DELETE" }),
};
