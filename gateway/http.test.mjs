import test from "node:test";
import assert from "node:assert/strict";
import { readBoundedJson } from "./http.js";

function streamedRequest(chunks, headers = { "content-type": "application/json" }) {
  return new Request("https://example.test/api", {
    method: "POST",
    headers,
    body: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      }
    }),
    duplex: "half"
  });
}

test("bounded JSON reader parses a valid streamed request", async () => {
  const request = streamedRequest(['{"ok":', "true}"]);
  assert.deepEqual(await readBoundedJson(request, 32), { ok: true });
});

test("bounded JSON reader rejects oversized chunked bodies without content length", async () => {
  const request = streamedRequest(['{"value":"', "12345678901234567890", '"}']);
  assert.equal(await readBoundedJson(request, 16), null);
});

test("bounded JSON reader rejects declared oversized bodies before reading", async () => {
  const request = streamedRequest(['{"ok":true}'], {
    "content-type": "application/json",
    "content-length": "100"
  });
  assert.equal(await readBoundedJson(request, 16), null);
});

test("bounded JSON reader requires the exact JSON media type", async () => {
  const request = streamedRequest(['{"ok":true}'], {
    "content-type": "application/jsonp"
  });
  assert.equal(await readBoundedJson(request, 32), null);
});
