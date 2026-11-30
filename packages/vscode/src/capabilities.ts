export interface EditorHostEnvironment {
  readonly trusted: boolean;
  readonly scheme: string;
  readonly remoteName?: string;
  readonly workspaceFolderCount: number;
}

export interface EditorHostCapabilities {
  readonly read: boolean;
  readonly edit: boolean;
  readonly execute: boolean;
  readonly kind: "local" | "remote" | "virtual" | "restricted";
  readonly multiRoot: boolean;
  readonly reason?: string;
}

export function evaluateHostCapabilities(
  environment: EditorHostEnvironment,
): EditorHostCapabilities {
  if (!environment.trusted) {
    return {
      read: false,
      edit: false,
      execute: false,
      kind: "restricted",
      multiRoot: environment.workspaceFolderCount > 1,
      reason: "Trust this workspace before sharing code or enabling effects.",
    };
  }
  if (environment.scheme !== "file") {
    return {
      read: false,
      edit: false,
      execute: false,
      kind: "virtual",
      multiRoot: environment.workspaceFolderCount > 1,
      reason:
        "Virtual workspaces are not supported by the desktop editor adapter.",
    };
  }
  return {
    read: true,
    edit: true,
    execute: true,
    kind: environment.remoteName ? "remote" : "local",
    multiRoot: environment.workspaceFolderCount > 1,
  };
}
