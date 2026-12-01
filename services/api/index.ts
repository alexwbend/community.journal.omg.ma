// Base URL of the api, without a trailing slash.
export const API: string = (import.meta.env.VITE_API_URL ?? "http://localhost:3001").replace(/\/+$/, "");
