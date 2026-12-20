// End-to-end API journey against running services (no mocks inside this script):
//   register -> login -> upload-url -> PUT video -> complete-upload -> poll status ->
//   descriptions -> transcript -> tutor -> cross-user isolation -> delete.
//
// Start the stack first (see docs/LOCAL_DEVELOPMENT.md, "End-to-end test"). With
// scripts/e2e/ai_with_test_double.py the only substitute is the Gemini network call, and its
// outputs are marked "[TEST DOUBLE]"; this script asserts that marker so a run can never be
// reported as real model output by accident.
//
// Usage: node tests/integration/upload-to-descriptions.e2e.mjs path/to/video.mp4
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const API = process.env.E2E_API_URL ?? "http://localhost:4000/api";
const EXPECT_TEST_DOUBLE = (process.env.E2E_EXPECT_TEST_DOUBLE ?? "true") === "true";
const videoPath = process.argv[2];
assert.ok(videoPath, "pass the path of a small MP4");
const bytes = readFileSync(videoPath);

async function call(path, { token, method = "GET", body, raw } = {}) {
  const res = await fetch(raw ? path : `${API}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body && !(body instanceof Uint8Array) ? { "Content-Type": "application/json" } : {}),
    },
    body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* binary or empty */ }
  return { status: res.status, json, text };
}

async function account(name) {
  const email = `${name}.${Date.now()}@example.com`;
  const reg = await call("/auth/register", { method: "POST", body: { name, email, password: "Password1!" } });
  assert.equal(reg.status, 201, reg.text);
  const login = await call("/auth/login", { method: "POST", body: { email, password: "Password1!" } });
  assert.equal(login.status, 200, login.text);
  return login.json.data.accessToken;
}

const started = Date.now();
const log = (step, detail = "") => console.log(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${step} ${detail}`);

const alice = await account("Alice");
const bob = await account("Bob");
log("registered two users");

const up = await call("/videos/upload-url", {
  token: alice, method: "POST",
  body: { filename: "velocity-lesson.mp4", contentType: "video/mp4", fileSize: bytes.length,
          title: "Velocity lesson (E2E)", topic: "Physics" },
});
assert.equal(up.status, 201, up.text);
const { videoId, uploadUrl } = up.json.data;
const put = await fetch(uploadUrl, { method: "PUT", body: bytes, headers: { "Content-Type": "video/mp4" } });
assert.equal(put.status, 200);
log("uploaded", `${bytes.length} bytes as ${videoId}`);

const done = await call(`/videos/${videoId}/complete-upload`, { token: alice, method: "POST", body: {} });
assert.equal(done.status, 200, done.text);
const again = await call(`/videos/${videoId}/complete-upload`, { token: alice, method: "POST", body: {} });
assert.equal(again.json.data.job.jobId, done.json.data.job.jobId, "duplicate completion must reuse the job");
log("processing job created", done.json.data.job.jobId);

const seenStages = new Set();
let status;
for (let i = 0; i < 120; i++) {
  status = (await call(`/videos/${videoId}/status`, { token: alice })).json.data;
  const stage = status.job?.currentStage ?? status.latestJob?.currentStage ?? status.status;
  if (!seenStages.has(stage)) { seenStages.add(stage); log("stage", stage); }
  if (["completed", "failed"].includes(status.status ?? status.video?.status)) break;
  await new Promise((r) => setTimeout(r, 1000));
}
const finalStatus = status.status ?? status.video?.status;
assert.equal(finalStatus, "completed", JSON.stringify(status));

const video = (await call(`/videos/${videoId}`, { token: alice })).json.data;
const v = video.video ?? video;
assert.equal(v.analysisProvider?.review, "automatic");
assert.equal(v.analysisProvider?.name, "gemini");

const descs = (await call(`/videos/${videoId}/descriptions`, { token: alice })).json.data;
assert.ok(descs.count >= 1, "at least one description");
for (const d of descs.descriptions) {
  assert.ok(d.timestamp >= 0 && d.endTimestamp >= d.timestamp && d.endTimestamp <= 24.5, `bounds ${d.timestamp}`);
  assert.equal(d.confidence, null, "confidence must not be invented");
  assert.equal(d.reviewState, "automatic");
  if (EXPECT_TEST_DOUBLE) assert.match(d.description, /\[TEST DOUBLE\]/);
}
const graph = descs.descriptions.find((d) => d.visualType === "graph");
assert.ok(graph, "the graph is described");
assert.ok(graph.timestamp >= 12, "graph description is not before the graph appears");
log("descriptions", descs.descriptions.map((d) => `${d.timestamp}s ${d.visualType} [${d.playbackPolicy}] audio=${d.audioStatus}`).join(" | "));

const transcript = await call(`/videos/${videoId}/transcript`, { token: alice });
assert.equal(transcript.status, 200, transcript.text);
log("transcript provider", transcript.json.data.transcript?.provider ?? transcript.json.data.provider);

const tutor = await call("/tutor/ask", { token: alice, method: "POST",
  body: { videoId, question: "What does the graph show?", currentTimestamp: graph.timestamp + 1 } });
assert.equal(tutor.status, 200, tutor.text);
const answer = tutor.json.data.response ?? tutor.json.data.answer ?? tutor.json.data;
log("tutor", JSON.stringify(answer).slice(0, 240));
assert.match(JSON.stringify(tutor.json.data), EXPECT_TEST_DOUBLE ? /\[TEST DOUBLE\]/ : /./);

for (const path of [`/videos/${videoId}`, `/videos/${videoId}/descriptions`, `/videos/${videoId}/transcript`]) {
  assert.equal((await call(path, { token: bob })).status, 403, `bob must not read ${path}`);
}
const bobTutor = await call("/tutor/ask", { token: bob, method: "POST",
  body: { videoId, question: "leak?", currentTimestamp: 1 } });
assert.ok([403, 404].includes(bobTutor.status), `bob tutor status ${bobTutor.status}`);
log("cross-user access denied");

const del = await call(`/videos/${videoId}`, { token: alice, method: "DELETE" });
assert.equal(del.status, 200, del.text);
assert.equal((await call(`/videos/${videoId}`, { token: alice })).status, 404);
log("deleted; E2E PASSED");
