import { readdir, readFile } from "node:fs/promises";

const importPatterns = [
  /\b(?:import|export)\s+(?:type\s+)?(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g,
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
];

async function sourceFiles(directoryUrl) {
  const entries = await readdir(directoryUrl, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const entryUrl = new URL(entry.name, directoryUrl);
    if (entry.isDirectory()) {
      files.push(
        ...(await sourceFiles(new URL(`${entry.name}/`, directoryUrl))),
      );
    } else if (entry.name.endsWith(".ts")) {
      files.push(entryUrl);
    }
  }

  return files;
}

function importedSpecifiers(source) {
  return importPatterns.flatMap((pattern) =>
    [...source.matchAll(pattern)].map((match) => match[1]),
  );
}

export function findBoundaryViolations(packageInputs) {
  const workspaceNames = new Set(packageInputs.map((input) => input.name));
  const violations = [];

  for (const input of packageInputs) {
    const declaredDependencies = {
      ...input.manifest.dependencies,
      ...input.manifest.optionalDependencies,
      ...input.manifest.peerDependencies,
    };

    for (const dependency of Object.keys(declaredDependencies)) {
      if (
        workspaceNames.has(dependency) &&
        !input.allowedWorkspaceDependencies.includes(dependency)
      ) {
        violations.push(
          `${input.name} must not depend on workspace package ${dependency}`,
        );
      }
    }

    for (const source of input.sources) {
      for (const specifier of importedSpecifiers(source.content)) {
        if (specifier.startsWith(".") || specifier.startsWith("node:")) {
          continue;
        }

        const workspaceImport = [...workspaceNames].find(
          (name) => specifier === name || specifier.startsWith(`${name}/`),
        );

        if (
          workspaceImport &&
          !input.allowedWorkspaceDependencies.includes(workspaceImport)
        ) {
          violations.push(
            `${input.name}:${source.path} must not import ${specifier}`,
          );
        } else if (input.name === "@ai-code-assistant/core") {
          violations.push(
            `${input.name}:${source.path} must not import external package ${specifier}`,
          );
        }
      }
    }
  }

  return violations;
}

export async function loadBoundaryInputs(rootUrl) {
  const definitions = [
    {
      directory: "packages/core/",
      allowedWorkspaceDependencies: [],
    },
    {
      directory: "packages/provider-gemini/",
      allowedWorkspaceDependencies: ["@ai-code-assistant/core"],
    },
    {
      directory: "packages/workspace-local/",
      allowedWorkspaceDependencies: ["@ai-code-assistant/core"],
    },
    {
      directory: "packages/storage-local/",
      allowedWorkspaceDependencies: ["@ai-code-assistant/core"],
    },
    {
      directory: "packages/cli/",
      allowedWorkspaceDependencies: [
        "@ai-code-assistant/core",
        "@ai-code-assistant/provider-gemini",
        "@ai-code-assistant/storage-local",
        "@ai-code-assistant/workspace-local",
      ],
    },
    {
      directory: "packages/vscode/",
      allowedWorkspaceDependencies: [
        "@ai-code-assistant/core",
        "@ai-code-assistant/executor-local",
        "@ai-code-assistant/provider-gemini",
        "@ai-code-assistant/storage-local",
        "@ai-code-assistant/workspace-local",
      ],
    },
    {
      directory: "examples/embedded-host/",
      allowedWorkspaceDependencies: ["@ai-code-assistant/core"],
    },
  ];

  return Promise.all(
    definitions.map(async (definition) => {
      const directoryUrl = new URL(definition.directory, rootUrl);
      const manifest = JSON.parse(
        await readFile(new URL("package.json", directoryUrl), "utf8"),
      );
      const sources = await Promise.all(
        (await sourceFiles(new URL("src/", directoryUrl))).map(
          async (sourceUrl) => ({
            path: sourceUrl.pathname.slice(directoryUrl.pathname.length),
            content: await readFile(sourceUrl, "utf8"),
          }),
        ),
      );

      return {
        name: manifest.name,
        manifest,
        sources,
        allowedWorkspaceDependencies: definition.allowedWorkspaceDependencies,
      };
    }),
  );
}
