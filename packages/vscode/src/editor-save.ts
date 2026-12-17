import { SdkError, type ChangeOperation } from "@ai-code-assistant/core";

export async function saveAppliedFiles(
  operations: readonly ChangeOperation[],
  save: (path: string) => Promise<boolean>,
): Promise<void> {
  let savedFiles = 0;
  for (const operation of operations) {
    if (operation.kind === "delete") continue;
    if (!(await save(operation.resource.path))) {
      throw new SdkError(
        "CHANGE_PARTIAL_FAILURE",
        `VS Code applied the reviewed edit but could not save ${operation.resource.path}.`,
        {
          userAction:
            "Save the dirty editor manually, then verify its contents.",
          details: {
            path: operation.resource.path,
            savedFiles,
          },
        },
      );
    }
    savedFiles += 1;
  }
}
