import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";

import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFound } from "./middleware/notFound.js";
import { routes } from "./routes.js";

export const app = express();

// Through the tunnel (Cloudflare → cloudflared → vite's /api proxy → here) every request comes from a loopback hop,
// with the visitor's address appended to X-Forwarded-For by Cloudflare. Trusting ONLY loopback hops makes req.ip that
// address: one rate-limit key per visitor, the real IP in consent_record, and a header the browser sends itself cannot
// choose the key (the walk stops at the rightmost untrusted address). Never `true` (anyone could pick their key).
export const TRUST_PROXY = "loopback";
app.set("trust proxy", TRUST_PROXY);

app.use(helmet());
app.use(cors({ origin: env.WEB_ORIGIN, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(
  pinoHttp({
    logger,
    // Method, path, and status only: query strings can carry search terms (names).
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, url: req.url.split("?")[0] }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  }),
);

app.use("/api", routes);

app.use(notFound);
app.use(errorHandler);
