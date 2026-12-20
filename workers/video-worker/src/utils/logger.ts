export const workerLogger = {
  info(message: string, meta?: Record<string, unknown>) {
    console.log(JSON.stringify({ ts: new Date().toISOString(), level: "info", service: "video-worker", message, ...(meta ?? {}) }));
  },
  warn(message: string, meta?: Record<string, unknown>) {
    console.warn(JSON.stringify({ ts: new Date().toISOString(), level: "warn", service: "video-worker", message, ...(meta ?? {}) }));
  },
  error(message: string, meta?: Record<string, unknown>) {
    console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", service: "video-worker", message, ...(meta ?? {}) }));
  },
};
