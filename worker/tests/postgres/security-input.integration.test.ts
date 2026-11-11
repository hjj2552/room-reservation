import { afterAll, beforeAll, expect, it } from "vitest";
import { createHttpApp } from "../../src/http/app";
import { parseUpdateSettings } from "../../src/http/product-input";
import { parseRuntimeConfig } from "../../src/core/config";
import { ProductService } from "../../src/services/product-service";
import { SessionService } from "../../src/services/session-service";
import type { Database } from "../../src/infra/database";
import { allowAllRateLimiter, fixedClientIpResolver } from "../helpers/rate-limit";
import { PgDatabase } from "./pg-database";
import { recurrenceNow, setupRecurrenceFixture } from "./recurrence-fixture";

const database = new PgDatabase(process.env.DATABASE_URL!);
const statements: string[] = [];
const traced: Database = {
  query: async (sql, values) => { statements.push(sql); return database.query(sql, values); },
  transaction: work => database.transaction(client => work({
    query: async (sql, values) => { statements.push(sql); return client.query(sql, values); },
  })),
};
const sessions = new SessionService(database, () => recurrenceNow);
const app = createHttpApp(parseRuntimeConfig({ APP_ENV: "test", E2E_CLEANUP_ENABLED: "false" }), {
  products: new ProductService(traced, () => recurrenceNow), sessions,
  rateLimiter: allowAllRateLimiter, resolveClientIp: fixedClientIpResolver,
  adminUsername: "testing-security-input", adminPassword: "testing-password",
});
let fixture: Awaited<ReturnType<typeof setupRecurrenceFixture>>;
let anonymous: Awaited<ReturnType<SessionService["issue"]>>;
beforeAll(async () => {
  fixture = await setupRecurrenceFixture(database);
  await fixture.products.updateSettings(parseUpdateSettings({
    ...await fixture.products.getSettings(), reservationEnabled: true,
  }), "testing-security-input");
  anonymous = await sessions.issue();
});
afterAll(async () => {
  if (anonymous) await sessions.delete(anonymous.record);
  if (fixture) await fixture.close();
  await database.close();
});
function body() {
  return { roomId: fixture.room.id, applicantName: "testing-신청자", applicantEmail: "testing-input@example.test",
    applicantPhone: "01012345678", purpose: `${fixture.purpose}\n정상 입력`, cancelPassword: "Test1!",
    startAt: "2030-01-02T10:00:00+09:00", endAt: "2030-01-02T11:00:00+09:00" };
}
function submit(payload: ReturnType<typeof body>) {
  statements.length = 0;
  return app.request("/api/public/reservations", { method: "POST",
    headers: { "content-type": "application/json", "X-XSRF-TOKEN": anonymous.csrfToken,
      cookie: `ROOM-SESSION=${anonymous.sessionId}; XSRF-TOKEN=${anonymous.csrfToken}` },
    body: JSON.stringify(payload),
  });
}

it.each(["startAt", "endAt"] as const)("rejects sub-millisecond %s before product SQL", async field => {
  const payload = body();
  payload[field] = payload[field].replace(":00+", ":00.000001+");
  const response = await submit(payload);
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({ code: "INVALID_SLOT_UNIT" });
  expect(statements).toEqual([]);
});

it("rejects NUL in anonymous reservation text before product SQL", async () => {
  const response = await submit({ ...body(), purpose: `${fixture.purpose}\0invalid` });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ code: "VALIDATION_ERROR" });
  expect(statements).toEqual([]);
});

it("rejects NUL searches before list, count or CSV queries", async () => {
  const issued = await sessions.issue();
  const authenticated = await sessions.authenticate(issued.record, "testing-security-input");
  try {
    for (const path of ["reservations", "exports/reservations.csv", "audit/reservation-histories", "rooms", "tags", "recurrences"]) {
      statements.length = 0;
      const response = await app.request(`/api/admin/${path}?keyword=testing%00search`, {
        headers: { cookie: `ROOM-SESSION=${authenticated!.sessionId}` },
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: "VALIDATION_ERROR" });
      expect(statements).toEqual([]);
    }
  } finally {
    await sessions.delete(authenticated!.record);
    await sessions.delete(issued.record);
  }
});

it("rejects a weekly range beyond year 9999 before product SQL", async () => {
  statements.length = 0;
  const response = await app.request(`/api/public/rooms/${fixture.room.id}/weekly-reservations?weekStart=9999-12-31`);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ code: "VALIDATION_ERROR" });
  expect(statements).toEqual([]);
});

it("preserves zero fractions, Korean text, newlines and the last supported week boundary", async () => {
  const response = await submit({ ...body(), startAt: "2030-01-02T01:00:00.000000000Z",
    endAt: "2030-01-02T11:00:00.000000+09:00" });
  expect(response.status).toBe(201);
  const saved = await response.json() as { id: string };
  const row = await database.query("SELECT purpose FROM reservations WHERE id=$1", [saved.id]);
  expect(row.rows[0]?.purpose).toBe(body().purpose);
  const weekly = await app.request(`/api/public/rooms/${fixture.room.id}/weekly-reservations?weekStart=9999-12-24`);
  expect(weekly.status).toBe(200);
  expect(await weekly.json()).toMatchObject({ weekStart: "9999-12-24", weekEnd: "9999-12-30", reservations: [] });
});
