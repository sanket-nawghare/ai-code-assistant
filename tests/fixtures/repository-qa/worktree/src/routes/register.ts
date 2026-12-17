import { cafeStatusHandler } from "./café/status.js";

export const cafeStatusRoute = {
  path: "/café/status",
  handler: cafeStatusHandler,
};
