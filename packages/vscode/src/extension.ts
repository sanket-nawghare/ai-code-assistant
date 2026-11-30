import { SDK_CONTRACT_VERSION } from "@ai-code-assistant/core";
import type { ExtensionContext } from "vscode";

export const VSCODE_BASELINE = "1.146.0" as const;

export function activate(_context: ExtensionContext): {
  sdkContractVersion: number;
  vscodeBaseline: string;
} {
  return {
    sdkContractVersion: SDK_CONTRACT_VERSION,
    vscodeBaseline: VSCODE_BASELINE,
  };
}

export function deactivate(): void {}
