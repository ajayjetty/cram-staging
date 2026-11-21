export { COOKIE_NAME } from "@shared/const";

/**
 * Returns the sign-in URL with an optional return path encoded as a query param.
 * All pages that previously redirected to Manus OAuth now use this instead.
 */
export const getLoginUrl = (returnPath?: string): string => {
  if (returnPath) {
    return `/signin?return=${encodeURIComponent(returnPath)}`;
  }
  return "/signin";
};
