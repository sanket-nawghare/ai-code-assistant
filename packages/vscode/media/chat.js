(() => {
  const vscode = acquireVsCodeApi();
  const app = document.getElementById("app");
  const conversation = document.getElementById("conversation");
  const welcome = document.getElementById("welcome");
  const prompt = document.getElementById("prompt");
  const mode = document.getElementById("mode");
  const suggestions = document.getElementById("file-suggestions");
  let assistant;
  let refs;
  let active = false;
  let mention;
  let suggestionPaths = [];
  let suggestionIndex = 0;
  const approvalCards = new Map();

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const scroll = () => {
    conversation.scrollTop = conversation.scrollHeight;
  };
  const hideSuggestions = () => {
    suggestions.hidden = true;
    suggestions.replaceChildren();
    suggestionPaths = [];
    mention = undefined;
  };
  const currentMention = () => {
    const before = prompt.value.slice(0, prompt.selectionStart);
    const match = /(?:^|\s)@([^\s@"]*)$/.exec(before);
    if (!match) return undefined;
    return {
      start: before.lastIndexOf("@"),
      end: prompt.selectionStart,
      query: match[1],
    };
  };
  const chooseSuggestion = (path) => {
    if (!mention) return;
    const rendered = path.includes(" ") ? `@"${path}"` : `@${path}`;
    prompt.setRangeText(`${rendered} `, mention.start, mention.end, "end");
    hideSuggestions();
    prompt.focus();
  };
  const renderSuggestions = (paths) => {
    suggestionPaths = paths;
    suggestionIndex = 0;
    suggestions.replaceChildren();
    for (const [index, path] of paths.entries()) {
      const item = el(
        "button",
        `suggestion${index === 0 ? " active" : ""}`,
        path,
      );
      item.type = "button";
      item.setAttribute("role", "option");
      item.addEventListener("mousedown", (event) => {
        event.preventDefault();
        chooseSuggestion(path);
      });
      suggestions.append(item);
    }
    suggestions.hidden = paths.length === 0;
  };
  const moveSuggestion = (offset) => {
    if (suggestionPaths.length === 0) return;
    suggestionIndex =
      (suggestionIndex + offset + suggestionPaths.length) %
      suggestionPaths.length;
    for (const [index, item] of [...suggestions.children].entries())
      item.classList.toggle("active", index === suggestionIndex);
  };
  const clear = () => {
    conversation.replaceChildren(welcome);
    welcome.hidden = false;
    assistant = undefined;
    refs = undefined;
    active = false;
    approvalCards.clear();
    app.classList.remove("running");
    prompt.disabled = false;
    hideSuggestions();
    prompt.focus();
  };
  const begin = (message) => {
    welcome.hidden = true;
    const turn = el("section", "turn");
    turn.append(
      el("div", "bubble user", message.prompt),
      el("div", "meta", `${message.mode} · ${message.context}`),
    );
    assistant = el("div", "bubble assistant", "");
    refs = el("div", "refs");
    turn.append(assistant, refs);
    conversation.append(turn);
    active = true;
    app.classList.add("running");
    prompt.disabled = true;
    hideSuggestions();
    scroll();
  };
  const submit = () => {
    const value = prompt.value.trim();
    if (!value || active) return;
    vscode.postMessage({ type: "submit", prompt: value, mode: mode.value });
    prompt.value = "";
    hideSuggestions();
  };

  document.getElementById("new-chat").addEventListener("click", () => {
    vscode.postMessage({ type: "newChat" });
    clear();
  });
  document
    .getElementById("set-key")
    .addEventListener("click", () => vscode.postMessage({ type: "setApiKey" }));
  document.getElementById("send").addEventListener("click", submit);
  document
    .getElementById("stop")
    .addEventListener("click", () => vscode.postMessage({ type: "cancel" }));
  prompt.addEventListener("input", () => {
    mention = currentMention();
    if (!mention) hideSuggestions();
    else vscode.postMessage({ type: "fileQuery", query: mention.query });
  });
  prompt.addEventListener("keydown", (event) => {
    if (
      !suggestions.hidden &&
      ["ArrowDown", "ArrowUp", "Enter", "Escape"].includes(event.key)
    ) {
      event.preventDefault();
      if (event.key === "ArrowDown") moveSuggestion(1);
      else if (event.key === "ArrowUp") moveSuggestion(-1);
      else if (event.key === "Enter")
        chooseSuggestion(suggestionPaths[suggestionIndex]);
      else hideSuggestions();
      return;
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit();
    }
  });
  addEventListener("message", ({ data: message }) => {
    if (!message || typeof message.type !== "string") return;
    if (message.type === "newChat") clear();
    else if (message.type === "setMode") mode.value = message.mode;
    else if (
      message.type === "fileSuggestions" &&
      mention?.query === message.query
    )
      renderSuggestions(message.paths);
    else if (message.type === "turnStarted") begin(message);
    else if (message.type === "delta" && assistant) {
      assistant.append(document.createTextNode(message.text));
      scroll();
    } else if (message.type === "progress" && assistant) {
      assistant.parentElement.insertBefore(
        el("div", "progress", message.message),
        refs,
      );
      scroll();
    } else if (message.type === "reference" && refs) {
      const button = el(
        "button",
        "ref",
        `${message.path}:${message.startLine}`,
      );
      button.addEventListener("click", () =>
        vscode.postMessage({
          type: "openReference",
          path: message.path,
          startLine: message.startLine,
          endLine: message.endLine,
        }),
      );
      refs.append(button);
    } else if (message.type === "approvalRequested" && assistant) {
      const card = el("div", "approval");
      card.append(el("strong", "", message.request.payload.summary));
      const actions = el("div", "actions");
      const deny = el("button", "deny", "Deny");
      const approve = el(
        "button",
        "",
        message.intent === "apply"
          ? "Apply and save"
          : message.intent === "preview"
            ? "Accept preview"
            : "Approve once",
      );
      deny.type = "button";
      approve.type = "button";
      const approvalStatus = el(
        "div",
        "approval-status",
        message.intent === "apply"
          ? "Approval will change and save workspace files."
          : message.intent === "preview"
            ? "Preview only — no workspace files will be changed."
            : "Approval will execute the displayed validation command.",
      );
      approvalStatus.setAttribute("role", "status");
      const decide = (decision) => {
        vscode.postMessage({
          type: "approval",
          id: message.request.id,
          decision,
        });
        approve.disabled = true;
        deny.disabled = true;
        approvalStatus.textContent = "Submitting decision…";
      };
      deny.addEventListener("click", () => decide("deny"));
      approve.addEventListener("click", () => decide("approve_once"));
      actions.append(deny, approve);
      card.append(approvalStatus, actions);
      approvalCards.set(message.request.id, {
        card,
        deny,
        approve,
        status: approvalStatus,
      });
      assistant.parentElement.insertBefore(card, refs);
      scroll();
    } else if (
      message.type === "approvalResolved" ||
      message.type === "approvalRejected"
    ) {
      const pending = approvalCards.get(message.id);
      if (!pending) return;
      if (message.type === "approvalResolved") {
        pending.status.textContent =
          message.decision === "approve_once"
            ? "Approved — continuing…"
            : "Denied";
        pending.card.classList.add("resolved");
        approvalCards.delete(message.id);
      } else {
        pending.status.textContent = message.message;
        pending.approve.disabled = false;
        pending.deny.disabled = false;
      }
    } else if (message.type === "status") {
      active = message.status === "running" || message.status === "waiting";
      app.classList.toggle("running", active);
    } else if (message.type === "result") {
      assistant?.parentElement.append(
        el(
          "div",
          `result ${message.status === "completed" ? "" : "failed"}`,
          message.error || message.summary,
        ),
      );
      active = false;
      app.classList.remove("running");
      prompt.disabled = false;
      prompt.focus();
      scroll();
    } else if (message.type === "hostError") {
      conversation.append(el("div", "result failed", message.message));
      active = false;
      app.classList.remove("running");
      prompt.disabled = false;
      scroll();
    }
  });
  vscode.postMessage({ type: "ready" });
  prompt.focus();
})();
