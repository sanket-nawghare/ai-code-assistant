import { authenticationMiddleware } from "./authentication-middleware.js";

export const protectedApiRoute = {
  path: "/api/account",
  before: authenticationMiddleware,
};
