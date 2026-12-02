import assert from "node:assert/strict";
import test from "node:test";

import {
  CONVERSATION_MAX_CHARACTERS,
  CONVERSATION_MAX_MESSAGES,
} from "../../core/dist/index.js";
import { ConversationTranscript } from "../dist/conversation.js";

test("retains complete bounded turns until a new chat", () => {
  const transcript = new ConversationTranscript();
  assert.equal(transcript.bindWorkspace("file:///workspace"), false);
  transcript.appendTurn("Explain a.ts", "It exports a value.");
  transcript.appendTurn("Change it", "I prepared the change.");
  assert.deepEqual(transcript.snapshot(), [
    { role: "user", content: "Explain a.ts" },
    { role: "assistant", content: "It exports a value." },
    { role: "user", content: "Change it" },
    { role: "assistant", content: "I prepared the change." },
  ]);

  transcript.clear();
  assert.deepEqual(transcript.snapshot(), []);
  assert.equal(
    transcript.appendTurn("stale request", "stale answer", 0),
    false,
  );
  assert.deepEqual(transcript.snapshot(), []);
});

test("does not carry conversation across workspace roots", () => {
  const transcript = new ConversationTranscript();
  transcript.bindWorkspace("file:///first");
  transcript.appendTurn("first secret", "first answer");
  assert.equal(transcript.bindWorkspace("file:///second"), true);
  assert.deepEqual(transcript.snapshot(), []);
  assert.equal(transcript.bindWorkspace("file:///second"), false);
});

test("drops oldest complete turns to honor SDK conversation bounds", () => {
  const transcript = new ConversationTranscript();
  transcript.bindWorkspace("file:///workspace");
  for (let index = 0; index < CONVERSATION_MAX_MESSAGES; index += 2)
    transcript.appendTurn(`user-${index}`, `assistant-${index}`);
  transcript.appendTurn("latest user", "latest assistant");
  assert.equal(transcript.snapshot().length, CONVERSATION_MAX_MESSAGES);
  assert.equal(transcript.snapshot().at(-2).content, "latest user");

  transcript.clear();
  transcript.appendTurn(
    "x".repeat(CONVERSATION_MAX_CHARACTERS),
    "latest answer",
  );
  assert.ok(
    transcript
      .snapshot()
      .reduce((sum, message) => sum + message.content.length, 0) <=
      CONVERSATION_MAX_CHARACTERS,
  );
});
