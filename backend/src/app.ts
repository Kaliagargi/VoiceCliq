import express from "express";
import cors from "cors";
import helmet from "helmet";
import { getConfig } from "./config/env";
import { openApiSpec, swaggerHtml } from "./config/openapi";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { createRateLimiter } from "./middleware/rateLimiter";
import { requestIdMiddleware } from "./middleware/requestId";
import authRoutes from "./routes/auth.routes";
import internalRoutes from "./routes/internal.routes";
import jobRoutes from "./routes/job.routes";
import tutorRoutes from "./routes/tutor.routes";
import userRoutes from "./routes/user.routes";
import videoRoutes from "./routes/video.routes";
import { logger } from "./utils/logger";

export function createApp() {
  const config = getConfig();
  const app = express();

  app.disable("x-powered-by");
  // Number of reverse proxies in front of the app (CloudFront + nginx = 2 on the Profile A host).
  // Needed so rate limits key on the client IP instead of the proxy's address.
  const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS ?? "0", 10);
  if (trustProxyHops > 0) app.set("trust proxy", trustProxyHops);
  app.use(requestIdMiddleware);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: false,
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || config.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id", "X-Internal-API-Key"],
    })
  );

  app.use(express.json({ limit: "2mb" }));
  app.use(
    createRateLimiter({
      windowMs: config.rateLimitWindowMs,
      maxRequests: config.rateLimitMaxRequests,
      keyPrefix: "api",
    })
  );

  app.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      if (req.path === "/api/health") return;
      logger.info("HTTP request", {
        requestId: req.requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - start,
      });
    });
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      success: true,
      message: "DrishtiAI backend is running",
      service: "backend",
      data: {
        status: "healthy",
        environment: config.environment,
        modes: {
          auth: config.authMode,
          aws: config.useMockAws ? "mock" : "live",
          aiService: config.useMockAi ? "mock-fixture" : "external-fastapi",
        },
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.get("/api/docs.json", (_req, res) => {
    res.json(openApiSpec);
  });

  app.get("/api/docs", (_req, res) => {
    res.type("html").send(swaggerHtml);
  });

  app.use("/api/auth", authRoutes);
  app.use("/api/videos", videoRoutes);
  app.use("/api/jobs", jobRoutes);
  app.use("/api/tutor", tutorRoutes);
  app.use("/api/users", userRoutes);
  app.use("/api/internal", internalRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
