import { Hono, type Context, type MiddlewareHandler } from "hono";
import { clientRateLimitKey } from "../core/client-ip";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { RuntimeConfig } from "../core/config";
import { shouldRegisterCleanup } from "../core/config";
import { AppError } from "../core/errors";
import type { RateLimiter, RateLimitPolicy } from "../core/rate-limit";
import { constantTimeSecretEqual, isValidOpaqueToken, sha256 } from "../core/security";
import type { ProductService } from "../services/product-service";
import type { SessionRecord, SessionService } from "../services/session-service";
import { HttpError, mapApplicationError, mapHttpError } from "./errors";
import {
  parseAdminReservation,
  parseAvailability,
  parseDateQuery,
  parseHistoryList,
  parseMemo,
  parsePublicPassword,
  parsePublicReservation,
  parseRecurrenceCreate,
  parseRecurrenceList,
  parseRecurrencePreview,
  parseReservationFilter,
  parseReservationList,
  parseReservationTimetable,
  parseRoomEnabled,
  parseRoomList,
  parseSaveRoom,
  parseSaveRoomOrder,
  parseSaveTag,
  parseTagList,
  parseUpdateSettings,
  parseUuidPath,
} from "./product-input";

const SESSION_COOKIE = "ROOM-SESSION";
const CSRF_COOKIE = "XSRF-TOKEN";
const CSRF_HEADER = "X-XSRF-TOKEN";
const LOGIN_SESSION_HEADER = "X-Login-Session";
const MAX_JSON_BODY_BYTES = 65_536;
const safeMethods = new Set(["GET", "HEAD", "OPTIONS", "TRACE"]);

type Variables = {
  rateLimitActorKey: string;
  session: SessionRecord | null;
  adminUsername: string | null;
  jsonBodyBytes: Uint8Array | null;
};

interface Dependencies {
  products: ProductService;
  sessions: SessionService;
  rateLimiter: RateLimiter;
  resolveClientIp(request: Request): string | null;
  adminUsername: string;
  adminPassword: string;
}

function jsonBody(context: Context): Promise<unknown> {
  const contentType = context.req.header("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) return Promise.resolve(undefined);
  try {
    const bytes = context.get("jsonBodyBytes") ?? new Uint8Array();
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return Promise.resolve(JSON.parse(text));
  } catch {
    throw new HttpError(400, "VALIDATION_ERROR", "Please check the request fields.");
  }
}

function uuidParam(context: Context, name: string): string {
  return parseUuidPath(context.req.param(name), name);
}

function queryParams(context: Context): URLSearchParams {
  return new URL(context.req.url).searchParams;
}

function setSessionCookies(context: Context, config: RuntimeConfig, sessionId: string, csrfToken: string, expires: Date) {
  setCookie(context, SESSION_COOKIE, sessionId, {
    expires, httpOnly: true, path: "/", sameSite: "Lax", secure: config.secureCookies,
  });
  setCookie(context, CSRF_COOKIE, csrfToken, {
    expires, httpOnly: false, path: "/", sameSite: "Lax", secure: config.secureCookies,
  });
}

function adminGuard(): MiddlewareHandler<{ Variables: Variables }> {
  return async (context, next) => {
    const username = context.get("adminUsername");
    if (!username) throw new HttpError(401, "ADMIN_UNAUTHORIZED", "Admin login is required.");
    await next();
  };
}

export function createHttpApp(config: RuntimeConfig, dependencies: Dependencies): Hono<{ Variables: Variables }> {
  const app = new Hono<{ Variables: Variables }>();

  async function enforceRateLimit(
    context: Context,
    policy: RateLimitPolicy,
    actorKey: string,
  ): Promise<void> {
    let allowed: boolean;
    try {
      ({ allowed } = await dependencies.rateLimiter.check({ policy, actorKey }));
    } catch {
      console.error(JSON.stringify({
        event: "rate_limiter_failed",
        policy,
        path: new URL(context.req.url).pathname,
        method: context.req.method,
        environment: config.appEnvironment,
      }));
      throw new HttpError(
        503,
        "RATE_LIMIT_UNAVAILABLE",
        "The rate limit service is temporarily unavailable.",
      );
    }
    if (!allowed) {
      throw new HttpError(
        429,
        "RATE_LIMIT_EXCEEDED",
        "Too many requests. Please retry later.",
        { retryAfterSeconds: 60 },
      );
    }
  }

  app.onError((error, context) => {
    if (error instanceof AppError) {
      const mapped = mapApplicationError(error);
      return context.json({
        ...mapped.body,
        path: new URL(context.req.url).pathname,
      }, mapped.status);
    }
    if (error instanceof HttpError) {
      const mapped = mapHttpError(error);
      if (error.code === "RATE_LIMIT_EXCEEDED") context.header("Retry-After", "60");
      return context.json({
        ...mapped.body,
        path: new URL(context.req.url).pathname,
      }, mapped.status);
    }
    const databaseCode = error && typeof error === "object" && "code" in error ? String(error.code) : undefined;
    console.error(JSON.stringify({
      event: "request_failed",
      path: new URL(context.req.url).pathname,
      method: context.req.method,
      databaseCode,
    }));
    return context.json({ code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." }, 500);
  });

  app.use("/api/*", async (context, next) => {
    const clientIp = dependencies.resolveClientIp(context.req.raw);
    const actorKey = clientIp ? clientRateLimitKey(clientIp) : null;
    if (!actorKey) {
      console.error(JSON.stringify({
        event: "trusted_client_ip_unavailable",
        policy: "INGRESS",
        path: new URL(context.req.url).pathname,
        method: context.req.method,
        environment: config.appEnvironment,
      }));
      throw new HttpError(
        503,
        "RATE_LIMIT_UNAVAILABLE",
        "The rate limit service is temporarily unavailable.",
      );
    }

    await enforceRateLimit(context, "INGRESS", actorKey);
    context.set("rateLimitActorKey", actorKey);

    // Only login accepts an explicitly prepared anonymous session. It never grants API access.
    const loginSession = context.req.method === "POST" && context.req.path === "/api/auth/admin/login"
      ? context.req.header(LOGIN_SESSION_HEADER)
      : undefined;
    const sessionCookie = loginSession ?? getCookie(context, SESSION_COOKIE);
    const session = isValidOpaqueToken(sessionCookie)
      ? await dependencies.sessions.find(sessionCookie)
      : null;
    context.set("session", session);
    context.set("adminUsername", session?.adminUsername ?? null);
    if (!session?.adminUsername) {
      const policy: RateLimitPolicy = context.req.method.toUpperCase() === "GET" ? "READ" : "WRITE";
      await enforceRateLimit(context, policy, actorKey);
    }
    if (!safeMethods.has(context.req.method.toUpperCase())) {
      if (loginSession !== undefined && (!session || session.adminUsername !== null)) {
        throw new HttpError(403, "INVALID_CSRF_TOKEN", "Invalid CSRF token.");
      }
      const valid = await dependencies.sessions.validateCsrf(
        session,
        // Recovery uses the server-stored synchronizer token, supplied in a same-origin custom header.
        loginSession !== undefined ? context.req.header(CSRF_HEADER) : getCookie(context, CSRF_COOKIE),
        context.req.header(CSRF_HEADER),
      );
      if (!valid) throw new HttpError(403, "INVALID_CSRF_TOKEN", "Invalid CSRF token.");
    }
    await next();
  });

  app.use("/api/*", async (context, next) => {
    const contentType = context.req.header("content-type") || "";
    if (!contentType.toLowerCase().includes("application/json")) {
      await next();
      return;
    }

    const contentLength = context.req.header("content-length");
    if (contentLength && /^\d+$/.test(contentLength) && BigInt(contentLength) > BigInt(MAX_JSON_BODY_BYTES)) {
      throw new HttpError(413, "PAYLOAD_TOO_LARGE", "JSON request body must not exceed 64 KiB.");
    }

    const bytes = new Uint8Array(MAX_JSON_BODY_BYTES);
    const reader = context.req.raw.body?.getReader();
    let byteLength = 0;
    if (reader) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (byteLength + value.byteLength > MAX_JSON_BODY_BYTES) {
            void reader.cancel().catch(() => undefined);
            throw new HttpError(413, "PAYLOAD_TOO_LARGE", "JSON request body must not exceed 64 KiB.");
          }
          bytes.set(value, byteLength);
          byteLength += value.byteLength;
        }
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, "VALIDATION_ERROR", "Please check the request fields.");
      }
    }
    context.set("jsonBodyBytes", bytes.subarray(0, byteLength));
    await next();
  });

  app.get("/health", (context) => context.json({ status: "UP" }));

  app.get("/api/auth/csrf", async (context) => {
    const existingSession = context.get("session");
    const existingToken = getCookie(context, CSRF_COOKIE);
    if (existingSession && existingToken && existingSession.csrfTokenHash === await sha256(existingToken)) {
      return context.json({ headerName: CSRF_HEADER, parameterName: "_csrf", token: existingToken });
    }
    // A stale session request must not overwrite cookies from a completed login.
    if (getCookie(context, SESSION_COOKIE)) {
      throw new HttpError(403, "INVALID_CSRF_TOKEN", "Invalid CSRF token.");
    }
    await enforceRateLimit(context, "SESSION_CREATE", context.get("rateLimitActorKey"));
    const issued = await dependencies.sessions.issue();
    setSessionCookies(context, config, issued.sessionId, issued.csrfToken, issued.record.expiresAt);
    return context.json({ headerName: CSRF_HEADER, parameterName: "_csrf", token: issued.csrfToken });
  });

  app.get("/api/auth/admin/login-session", async (context) => {
    // Never set cookies here: a delayed/duplicate preparation must not replace a completed login.
    // These anonymous credentials are held only for the next login, which still verifies the password
    // and atomically consumes the session before issuing the authenticated cookies.
    await enforceRateLimit(context, "SESSION_CREATE", context.get("rateLimitActorKey"));
    const issued = await dependencies.sessions.issue();
    context.header("Cache-Control", "no-store");
    return context.json({ sessionId: issued.sessionId, csrfToken: issued.csrfToken });
  });

  app.post("/api/auth/admin/login", async (context) => {
    const body = await jsonBody(context);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "VALIDATION_ERROR", "Please check the request fields.");
    const username = (body as Record<string, unknown>).username;
    const password = (body as Record<string, unknown>).password;
    if (typeof username !== "string" || typeof password !== "string") throw new HttpError(400, "VALIDATION_ERROR", "Please check the request fields.");
    const [usernameMatches, passwordMatches] = await Promise.all([
      constantTimeSecretEqual(username, dependencies.adminUsername),
      constantTimeSecretEqual(password, dependencies.adminPassword),
    ]);
    if (!usernameMatches || !passwordMatches) throw new HttpError(401, "ADMIN_UNAUTHORIZED", "Admin login is required.");
    const session = context.get("session");
    if (!session) throw new HttpError(403, "INVALID_CSRF_TOKEN", "Invalid CSRF token.");
    const authenticated = await dependencies.sessions.authenticate(session, dependencies.adminUsername);
    if (!authenticated) throw new HttpError(403, "INVALID_CSRF_TOKEN", "Invalid CSRF token.");
    setSessionCookies(context, config, authenticated.sessionId, authenticated.csrfToken, authenticated.record.expiresAt);
    return context.json({ id: dependencies.adminUsername, username: dependencies.adminUsername, role: "OPERATOR" });
  });

  app.get("/api/auth/admin/me", adminGuard(), (context) => {
    const username = context.get("adminUsername")!;
    return context.json({ id: username, username, role: "OPERATOR" });
  });

  app.post("/api/auth/admin/logout", adminGuard(), async (context) => {
    if (await dependencies.sessions.delete(context.get("session"))) {
      deleteCookie(context, SESSION_COOKIE, { path: "/", secure: config.secureCookies });
      deleteCookie(context, CSRF_COOKIE, { path: "/", secure: config.secureCookies });
    }
    return context.body(null, 204);
  });

  app.get("/api/public/settings", async (context) => context.json(await dependencies.products.getPublicSettings()));
  app.get("/api/public/rooms", async (context) => context.json(await dependencies.products.listPublicRooms()));
  app.get("/api/public/rooms/:roomId", async (context) => context.json(await dependencies.products.getPublicRoom(uuidParam(context, "roomId"))));
  app.get("/api/public/rooms/:roomId/weekly-reservations", async (context) => {
    const weekStart = parseDateQuery(context.req.query("weekStart"), "weekStart");
    return context.json(await dependencies.products.getWeeklyReservations(uuidParam(context, "roomId"), weekStart));
  });
  app.get("/api/public/availability", async (context) => context.json(
    await dependencies.products.checkAvailability(parseAvailability(queryParams(context))),
  ));
  app.post("/api/public/reservations", async (context) => {
    const result = await dependencies.products.createPublicReservation(
      parsePublicReservation(await jsonBody(context)),
    );
    context.header("Location", `/api/public/reservations/${result.id}`);
    return context.json(result, 201);
  });
  app.get("/api/public/reservations/:reservationId", async (context) => context.json(await dependencies.products.getPublicReservation(uuidParam(context, "reservationId"))));
  app.post("/api/public/reservations/:reservationId/edit", async (context) => context.json(
    await dependencies.products.verifyPublicReservationForEdit(
      uuidParam(context, "reservationId"),
      parsePublicPassword(await jsonBody(context)),
    ),
  ));
  app.put("/api/public/reservations/:reservationId", async (context) => context.json(
    await dependencies.products.updatePublicReservation(
      uuidParam(context, "reservationId"),
      parsePublicReservation(await jsonBody(context)),
    ),
  ));
  app.post("/api/public/reservations/:reservationId/cancel", async (context) => context.json(
    await dependencies.products.cancelPublicReservation(
      uuidParam(context, "reservationId"),
      parsePublicPassword(await jsonBody(context)),
    ),
  ));

  app.use("/api/admin/*", adminGuard());
  app.get("/api/admin/settings", async (context) => context.json(await dependencies.products.getSettings()));
  app.put("/api/admin/settings", async (context) => context.json(
    await dependencies.products.updateSettings(
      parseUpdateSettings(await jsonBody(context)),
      context.get("adminUsername")!,
    ),
  ));

  app.get("/api/admin/rooms", async (context) => context.json(
    await dependencies.products.listRooms(parseRoomList(queryParams(context))),
  ));
  app.get("/api/admin/rooms/order", async (context) => context.json(
    await dependencies.products.getRoomOrder(),
  ));
  app.put("/api/admin/rooms/order", async (context) => context.json(
    await dependencies.products.saveRoomOrder(parseSaveRoomOrder(await jsonBody(context))),
  ));
  app.get("/api/admin/rooms/:roomId", async (context) => context.json(await dependencies.products.getAdminRoomResponse(uuidParam(context, "roomId"))));
  app.get("/api/admin/rooms/:roomId/deletion-check", async (context) => context.json(await dependencies.products.getRoomDeletionCheck(uuidParam(context, "roomId"))));
  app.post("/api/admin/rooms", async (context) => {
    const result = await dependencies.products.createRoom(parseSaveRoom(await jsonBody(context)));
    context.header("Location", `/api/admin/rooms/${result.id}`);
    return context.json(result, 201);
  });
  app.put("/api/admin/rooms/:roomId", async (context) => context.json(
    await dependencies.products.updateRoom(
      uuidParam(context, "roomId"),
      parseSaveRoom(await jsonBody(context)),
    ),
  ));
  app.patch("/api/admin/rooms/:roomId/enabled", async (context) => context.json(
    await dependencies.products.updateRoomEnabled(
      uuidParam(context, "roomId"),
      parseRoomEnabled(await jsonBody(context)),
    ),
  ));
  app.delete("/api/admin/rooms/:roomId", async (context) => { await dependencies.products.deleteRoom(uuidParam(context, "roomId")); return context.body(null, 204); });

  app.get("/api/admin/tags", async (context) => context.json(
    await dependencies.products.listTags(parseTagList(queryParams(context))),
  ));
  app.post("/api/admin/tags", async (context) => {
    const result = await dependencies.products.createTag(parseSaveTag(await jsonBody(context)));
    context.header("Location", `/api/admin/tags/${result.id}`);
    return context.json(result, 201);
  });
  app.put("/api/admin/tags/:tagId", async (context) => context.json(
    await dependencies.products.updateTag(
      uuidParam(context, "tagId"),
      parseSaveTag(await jsonBody(context)),
    ),
  ));
  app.delete("/api/admin/tags/:tagId", async (context) => { await dependencies.products.deleteTag(uuidParam(context, "tagId")); return context.body(null, 204); });

  app.get("/api/admin/reservations", async (context) => context.json(
    await dependencies.products.listReservations(parseReservationList(queryParams(context))),
  ));
  app.get("/api/admin/timetable/reservations", async (context) => context.json(
    await dependencies.products.getTimetableReservations(parseReservationTimetable(queryParams(context))),
  ));
  app.post("/api/admin/reservations", async (context) => {
    const result = await dependencies.products.createAdminReservation(
      parseAdminReservation(await jsonBody(context), "CONFIRMED"),
      context.get("adminUsername")!,
    );
    context.header("Location", `/api/admin/reservations/${result.id}`);
    return context.json(result, 201);
  });
  app.get("/api/admin/reservations/:reservationId", async (context) => context.json(await dependencies.products.getReservationDetail(uuidParam(context, "reservationId"))));
  app.put("/api/admin/reservations/:reservationId", async (context) => context.json(
    await dependencies.products.updateAdminReservation(
      uuidParam(context, "reservationId"),
      parseAdminReservation(await jsonBody(context)),
      context.get("adminUsername")!,
    ),
  ));
  app.post("/api/admin/reservations/:reservationId/approve", async (context) => context.json(
    await dependencies.products.changeReservationStatus(
      uuidParam(context, "reservationId"),
      "APPROVED",
      parseMemo(await jsonBody(context)),
      context.get("adminUsername")!,
    ),
  ));
  app.post("/api/admin/reservations/:reservationId/cancel", async (context) => context.json(
    await dependencies.products.changeReservationStatus(
      uuidParam(context, "reservationId"),
      "CANCELLED",
      parseMemo(await jsonBody(context)),
      context.get("adminUsername")!,
    ),
  ));
  app.delete("/api/admin/reservations/:reservationId", async (context) => {
    await dependencies.products.deleteReservation(
      uuidParam(context, "reservationId"),
      parseMemo(await jsonBody(context)),
      context.get("adminUsername")!,
    );
    return context.body(null, 204);
  });
  app.get("/api/admin/reservations/:reservationId/histories", async (context) => context.json(await dependencies.products.getReservationHistories(uuidParam(context, "reservationId"))));
  app.get("/api/admin/audit/reservation-histories", async (context) => context.json(
    await dependencies.products.listHistories(parseHistoryList(queryParams(context))),
  ));
  app.get("/api/admin/exports/reservations.csv", async (context) => {
    const csv = await dependencies.products.exportReservationsCsv(
      parseReservationFilter(queryParams(context)),
    );
    return new Response(csv, { headers: { "Content-Type": "text/csv;charset=UTF-8", "Content-Disposition": 'attachment; filename="reservations.csv"' } });
  });

  app.post("/api/admin/recurrences/preview", async (context) => context.json(
    await dependencies.products.previewRecurrence(parseRecurrencePreview(await jsonBody(context))),
  ));
  app.post("/api/admin/recurrences", async (context) => {
    const result = await dependencies.products.createRecurrence(
      parseRecurrenceCreate(await jsonBody(context)),
      context.get("adminUsername")!,
    );
    context.header("Location", `/api/admin/recurrences/${result.recurrenceId}`);
    return context.json(result, 201);
  });
  app.get("/api/admin/recurrences", async (context) => context.json(
    await dependencies.products.listRecurrences(parseRecurrenceList(queryParams(context))),
  ));
  app.get("/api/admin/recurrences/:recurrenceId", async (context) => context.json(await dependencies.products.getRecurrence(uuidParam(context, "recurrenceId"))));
  app.delete("/api/admin/recurrences/:recurrenceId", async (context) => {
    await dependencies.products.deleteRecurrence(
      uuidParam(context, "recurrenceId"),
      parseMemo(await jsonBody(context)),
      context.get("adminUsername")!,
    );
    return context.body(null, 204);
  });

  if (shouldRegisterCleanup(config)) {
    app.get("/api/admin/test-data/e2e/preview", async (context) => context.json(await dependencies.products.cleanupE2e(context.req.query("prefix") || "testing-", true)));
    app.delete("/api/admin/test-data/e2e", async (context) => context.json(await dependencies.products.cleanupE2e(context.req.query("prefix") || "testing-", false)));
  }

  app.notFound((context) => context.json({ code: "NOT_FOUND", message: "Resource not found." }, 404));
  return app;
}
