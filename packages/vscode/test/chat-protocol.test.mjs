import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { parseChatInbound } from "../dist/chat-protocol.js";

test("chat protocol accepts bounded known messages and rejects malformed input", () => {
  assert.deepEqual(
    parseChatInbound({
      type: "submit",
      prompt: "  explain this  ",
      mode: "question",
    }),
    { type: "submit", prompt: "explain this", mode: "question" },
  );
  assert.equal(
    parseChatInbound({ type: "submit", prompt: "x", mode: "autonomous" }),
    undefined,
  );
  assert.deepEqual(
    parseChatInbound({ type: "approval", id: "a1", decision: "deny" }),
    { type: "approval", id: "a1", decision: "deny" },
  );
  assert.equal(
    parseChatInbound({ type: "approval", id: "a1", decision: "always" }),
    undefined,
  );
  assert.equal(
    parseChatInbound({
      type: "submit",
      prompt: "x".repeat(25_000),
      mode: "apply",
    }).prompt.length,
    20_000,
  );
  assert.deepEqual(parseChatInbound({ type: "fileQuery", query: "approval" }), {
    type: "fileQuery",
    query: "approval",
  });
  assert.equal(
    parseChatInbound({ type: "fileQuery", query: "x".repeat(201) }),
    undefined,
  );
});

test("sidebar manifest and source enforce a constrained accessible webview", async () => {
  const root = new URL("../", import.meta.url);
  const manifest = JSON.parse(
    await readFile(new URL("package.json", root), "utf8"),
  );
  const source = await readFile(new URL("src/chat-view.ts", root), "utf8");
  const client = await readFile(new URL("media/chat.js", root), "utf8");
  assert.equal(manifest.contributes.views.aiCodeAssistant[0].type, "webview");
  assert.equal(
    manifest.contributes.views.aiCodeAssistant[0].id,
    "aiCodeAssistant.chat",
  );
  assert.match(source, /default-src 'none'/);
  assert.match(source, /script-src \$\{webview\.cspSource\}/);
  assert.match(source, /aria-live="polite"/);
  assert.match(source, /aria-label="Workflow"/);
  assert.match(client, /document\.createTextNode\(message\.text\)/);
  assert.match(client, /Approved — continuing/);
  assert.match(client, /Apply and save/);
  assert.match(client, /Preview only — no workspace files will be changed/);
  assert.match(client, /approvalRejected/);
  assert.match(client, /approve\.type = "button"/);
  assert.doesNotMatch(`${source}\n${client}`, /innerHTML|eval\(/);
  assert.match(source, /#history\.length > 300/);
  assert.match(source, /#historyBytes > 262_144/);
  assert.ok(
    source.indexOf("this.#approvals.set(request.id, resolve)") <
      source.indexOf(
        'this.post({ type: "approvalRequested", request, intent })',
      ),
    "approval handlers must be registered before the card is dispatched",
  );
});
