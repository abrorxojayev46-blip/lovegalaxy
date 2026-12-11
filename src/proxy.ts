import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

// Next.js 16 renamed `middleware` to `proxy`. This handles locale detection and
// redirects `/` → `/en` or `/uz` based on the visitor's language.
export default createMiddleware(routing);

export const config = {
  // Skip API routes, Next internals and any file with an extension (assets).
  matcher: ["/((?!api|_next|_vercel|.*\\..*).*)"],
};
