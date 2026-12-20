import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateUploadUrl, verifyObjectExists, generateDownloadUrl, deleteObject } from "../src/services/s3.service";
import { getConfig } from "../src/config/env";

async function check() {
  const cfg = getConfig();
  assert.equal(cfg.environment, "development");
  assert.equal(cfg.useMockAws, false);
  assert.equal(cfg.awsS3Bucket, process.argv[3]);
  const bytes = readFileSync(process.argv[2]);
  assert.equal(bytes.toString("ascii", 4, 8), "ftyp");
  const { objectKey, uploadUrl } = await generateUploadUrl({
    userId: "usr_uploadcheck", filename: "check.mp4", contentType: "video/mp4", fileSize: bytes.length,
  });
  console.log(objectKey);
  const origin = "http://localhost:3000";
  const preflight = await fetch(uploadUrl, {method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":"PUT","Access-Control-Request-Headers":"content-type"}});
  assert.equal(preflight.headers.get("access-control-allow-origin"),origin);
  const put = await fetch(uploadUrl, {method:"PUT",body:bytes,headers:{Origin:origin,"Content-Type":"video/mp4"}});
  assert.equal(put.status,200);
  try {
    const head = await verifyObjectExists(objectKey);
    console.log(put.status, head, put.headers.get("x-amz-server-side-encryption"));
    assert.equal(head.contentLength, bytes.length);
    assert.equal(head.contentType, "video/mp4");
    const download = await fetch(await generateDownloadUrl(objectKey));
    assert.ok(bytes.equals(Buffer.from(await download.arrayBuffer())));
    const anonymous = new URL(uploadUrl);
    anonymous.search = "";
    const denied = await fetch(anonymous,{method:"HEAD"});
    assert.equal(denied.status,403);
    console.log("Exact round trip, anonymous access denied");
  } finally {
    await deleteObject(objectKey);
    assert.equal((await verifyObjectExists(objectKey)).exists,false);
    console.log("Temporary object removed");
  }
}
check().catch(error => { console.error(error.name, error.code, error.cause?.code, error.actual, error.expected); process.exitCode=1; });
