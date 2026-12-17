import {
  CONVERSATION_MAX_CHARACTERS,
  CONVERSATION_MAX_MESSAGES,
  type ConversationMessage,
} from "@ai-code-assistant/core";

export class ConversationTranscript {
  readonly #messages: ConversationMessage[] = [];
  #characters = 0;
  #workspaceKey: string | undefined;
  #generation = 0;

  get generation(): number {
    return this.#generation;
  }

  bindWorkspace(workspaceKey: string): boolean {
    if (this.#workspaceKey === undefined) {
      this.#workspaceKey = workspaceKey;
      return false;
    }
    if (this.#workspaceKey === workspaceKey) return false;
    this.clear();
    this.#workspaceKey = workspaceKey;
    return true;
  }

  appendTurn(
    user: string,
    assistant: string,
    expectedGeneration = this.#generation,
  ): boolean {
    if (expectedGeneration !== this.#generation) return false;
    this.#append({ role: "user", content: user });
    this.#append({ role: "assistant", content: assistant });
    while (
      this.#messages.length > CONVERSATION_MAX_MESSAGES ||
      this.#characters > CONVERSATION_MAX_CHARACTERS
    ) {
      this.#removeOldestTurn();
    }
    return true;
  }

  snapshot(): readonly ConversationMessage[] {
    return Object.freeze(
      this.#messages.map((message) => Object.freeze({ ...message })),
    );
  }

  clear(): void {
    this.#messages.length = 0;
    this.#characters = 0;
    this.#generation += 1;
  }

  #append(message: ConversationMessage): void {
    const content = message.content.trim();
    if (!content) return;
    this.#messages.push(Object.freeze({ ...message, content }));
    this.#characters += content.length;
  }

  #removeOldestTurn(): void {
    const first = this.#messages.shift();
    if (first) this.#characters -= first.content.length;
    if (first?.role === "user" && this.#messages[0]?.role === "assistant") {
      const second = this.#messages.shift();
      if (second) this.#characters -= second.content.length;
    }
  }
}
