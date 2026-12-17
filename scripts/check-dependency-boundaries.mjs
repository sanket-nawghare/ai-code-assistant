import {
  findBoundaryViolations,
  loadBoundaryInputs,
} from "./dependency-boundaries.mjs";

const rootUrl = new URL("../", import.meta.url);
const violations = findBoundaryViolations(await loadBoundaryInputs(rootUrl));

if (violations.length > 0) {
  console.error(violations.join("\n"));
  process.exitCode = 1;
} else {
  console.log("Package dependency boundaries are valid.");
}
