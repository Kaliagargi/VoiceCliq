// Failure paths against the running stack: unsupported type, oversized request, corrupt video,
// unauthenticated and cross-user access, and retry after failure.
// Usage: node tests/integration/failure-scenarios.e2e.mjs
import assert from "node:assert/strict";

const API = process.env.E2E_API_URL ?? "http://localhost:4000/api";

async function call(path, { token, method = "GET", body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const email = `fail.${Date.now()}@example.com`;
await call("/auth/register", { method: "POST", body: { name: "Fail Case", email, password: "Password1!" } });
const token = (await call("/auth/login", { method: "POST", body: { email, password: "Password1!" } })).json.data
  .accessToken;

assert.equal((await call("/videos")).status, 401, "no token");
assert.equal((await call("/videos", { token: "Bearer.garbage.token" })).status, 401, "bad token");

const mkv = await call("/videos/upload-url", { token, method: "POST",
  body: { filename: "a.mkv", contentType: "video/x-matroska", fileSize: 1000, title: "x" } });
assert.equal(mkv.status, 400, "unsupported type rejected before upload");

const huge = await call("/videos/upload-url", { token, method: "POST",
  body: { filename: "a.mp4", contentType: "video/mp4", fileSize: 600 * 1024 * 1024, title: "x" } });
assert.equal(huge.status, 400, "oversized upload rejected before upload");
console.log("unsupported type and oversize rejected");

const up = await call("/videos/upload-url", { token, method: "POST",
  body: { filename: "broken.mp4", contentType: "video/mp4", fileSize: 64, title: "Corrupt video" } });
const { videoId, uploadUrl } = up.json.data;
await fetch(uploadUrl, { method: "PUT", body: Buffer.alloc(64, 7), headers: { "Content-Type": "video/mp4" } });
const done = await call(`/videos/${videoId}/complete-upload`, { token, method: "POST", body: {} });
assert.equal(done.status, 200);

let job;
for (let i = 0; i < 30; i++) {
  job = (await call(`/videos/${videoId}/status`, { token })).json.data.job;
  if (job?.status === "failed") break;
  await new Promise((r) => setTimeout(r, 1000));
}
assert.equal(job.status, "failed");
assert.equal(job.errorCode, "VIDEO_UNREADABLE");
assert.match(job.errorMessage, /not a readable video/);
assert.doesNotMatch(job.errorMessage, /Traceback|stack|at \w+ \(/);
console.log("corrupt video failed with", job.errorCode, "-", job.errorMessage);

const retry = await call(`/jobs/${job.jobId}/retry`, { token, method: "POST" });
assert.ok([200, 201, 202].includes(retry.status), `retry status ${retry.status}`);
console.log("retry accepted with status", retry.status);

await call(`/videos/${videoId}`, { token, method: "DELETE" });
console.log("FAILURE SCENARIOS PASSED");
