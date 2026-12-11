import assert from "node:assert/strict";
import { test } from "node:test";
import { loadEnv } from "./env.js";

const master = { S4N_MASTER_KEY: "local-test-key" };

test("development defaults the public callback origin and donation bounds", () => {
  const env = loadEnv({ ...master, S4N_ENV: "development" });
  assert.equal(env.publicBaseUrl, "http://127.0.0.1:8787");
  assert.equal(env.dashboardOrigin, "http://localhost:5180");
  assert.equal(env.overlayOrigin, "http://localhost:5181");
  assert.equal(env.donationMin, 30);
  assert.equal(env.donationMax, 20_000);
  assert.equal(env.eventRetentionDays, 7);
  assert.equal(env.eventChatRetentionHours, 24);
  assert.equal(env.eventReplayLimit, 200);
});

test("production requires a bare public origin and a distinct overlay origin", () => {
  const database = { DATABASE_URL: "postgresql://s4n:s4n@localhost:5432/s4n" };
  const distinct = {
    S4N_DASHBOARD_ORIGIN: "https://donate.example",
    S4N_OVERLAY_ORIGIN: "https://overlay.donate.example",
  };
  assert.throws(
    () => loadEnv({ ...master, ...database, S4N_ENV: "production", ...distinct }),
    /S4N_PUBLIC_BASE_URL/,
  );
  assert.throws(
    () =>
      loadEnv({
        ...master,
        ...database,
        ...distinct,
        S4N_ENV: "production",
        S4N_PUBLIC_BASE_URL: "https://donate.example/api",
      }),
    /S4N_PUBLIC_BASE_URL/,
  );
  assert.throws(
    () =>
      loadEnv({
        ...master,
        ...database,
        S4N_ENV: "production",
        S4N_PUBLIC_BASE_URL: "https://donate.example",
        S4N_DASHBOARD_ORIGIN: "https://donate.example",
      }),
    /S4N_OVERLAY_ORIGIN is required/,
  );
  assert.throws(
    () =>
      loadEnv({
        ...master,
        ...database,
        S4N_ENV: "production",
        S4N_PUBLIC_BASE_URL: "https://donate.example",
        S4N_DASHBOARD_ORIGIN: "https://donate.example",
        S4N_OVERLAY_ORIGIN: "   ",
      }),
    /S4N_OVERLAY_ORIGIN is required/,
  );
  assert.throws(
    () =>
      loadEnv({
        ...master,
        ...database,
        S4N_ENV: "production",
        S4N_PUBLIC_BASE_URL: "https://donate.example",
        S4N_DASHBOARD_ORIGIN: "https://donate.example",
        S4N_OVERLAY_ORIGIN: "https://donate.example",
      }),
    /S4N_OVERLAY_ORIGIN must differ/,
  );
  assert.throws(
    () =>
      loadEnv({
        ...master,
        S4N_DASHBOARD_ORIGIN: "http://localhost:5180",
        S4N_OVERLAY_ORIGIN: "http://localhost:5180/",
      }),
    /S4N_OVERLAY_ORIGIN must differ/,
  );
  const env = loadEnv({
    ...master,
    ...database,
    ...distinct,
    S4N_ENV: "production",
    S4N_PUBLIC_BASE_URL: "https://donate.example",
  });
  assert.equal(env.publicBaseUrl, "https://donate.example");
  assert.equal(env.dashboardOrigin, "https://donate.example");
  assert.equal(env.overlayOrigin, "https://overlay.donate.example");
});

test("event retention rejects zero and chat can be shorter than the default", () => {
  assert.throws(() => loadEnv({ ...master, S4N_EVENT_RETENTION_DAYS: "0" }), /S4N_EVENT_RETENTION_DAYS/);
  const env = loadEnv({ ...master, S4N_EVENT_RETENTION_DAYS: "7", S4N_EVENT_CHAT_RETENTION_HOURS: "6" });
  assert.equal(env.eventRetentionDays, 7);
  assert.equal(env.eventChatRetentionHours, 6);
});

test("trust proxy is off unless explicitly enabled", () => {
  assert.equal(loadEnv({ ...master }).trustProxy, false);
  assert.equal(loadEnv({ ...master, S4N_TRUST_PROXY: "1" }).trustProxy, true);
  assert.equal(loadEnv({ ...master, S4N_TRUST_PROXY: "true" }).trustProxy, true);
  assert.equal(loadEnv({ ...master, S4N_TRUST_PROXY: "0" }).trustProxy, false);
  assert.throws(() => loadEnv({ ...master, S4N_TRUST_PROXY: "yes" }), /S4N_TRUST_PROXY/);
});

test("donation bounds must be ordered integers", () => {
  assert.throws(
    () => loadEnv({ ...master, S4N_DONATION_MIN_TWD: "100", S4N_DONATION_MAX_TWD: "50" }),
    /S4N_DONATION_MIN_TWD/,
  );
  assert.throws(() => loadEnv({ ...master, S4N_DONATION_MAX_TWD: "10.5" }), /S4N_DONATION_MAX_TWD/);
});
