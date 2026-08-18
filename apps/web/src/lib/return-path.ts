import { isSafeReturnPath } from "@feedline-monorepo/api/authorization";

const DEFAULT_RETURN_PATH = "/dashboard";

export function getSafeReturnPath(value: unknown) {
  return isSafeReturnPath(value) ? value : DEFAULT_RETURN_PATH;
}
