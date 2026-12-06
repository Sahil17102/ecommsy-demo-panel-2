import { Router, type Request, type Response } from "express";
import { openApiSpec } from "../docs/openapi.js";

/**
 * Public, no-auth API documentation.
 *   GET /api-docs             → hosted Redoc page
 *   GET /api-docs/openapi.json → the raw OpenAPI 3 spec
 *
 * Redoc is loaded from a CDN, so we relax the CSP for this route only
 * (the global helmet policy would otherwise block the external script).
 */
const router = Router();

const REDOC_CDN = "https://cdn.redoc.ly/redoc/latest/bundles/redoc.standalone.js";

router.get("/openapi.json", (_req: Request, res: Response) => {
  res.json(openApiSpec);
});

router.get("/", (req: Request, res: Response) => {
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://cdn.redoc.ly",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: https:",
      "worker-src 'self' blob:",
      "connect-src 'self'",
    ].join("; "),
  );

  const specUrl = `${req.baseUrl}/openapi.json`;
  res.type("html").send(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Searchcraft API Reference</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="icon" href="data:," />
    <style>body { margin: 0; padding: 0; }</style>
  </head>
  <body>
    <redoc spec-url="${specUrl}" theme='{"colors":{"primary":{"main":"#4f46e5"}}}'></redoc>
    <script src="${REDOC_CDN}"></script>
  </body>
</html>`);
});

export default router;
