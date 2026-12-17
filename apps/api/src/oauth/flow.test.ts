import assert from "node:assert/strict";
import { test } from "node:test";
import { openSecret, providerSecretAad } from "../crypto/secret-box.js";
import { createTestApp, setupOperator, TEST_ORIGIN } from "../test/fixture.js";
import { readTwitchAlertsPhase, writeTwitchAlertsPhase } from "../twitch/phase.js";

test("youtube oauth rejects a reused state and stores only a sealed refresh token", async () => {
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("oauth2.googleapis.com/token")) {
      const params = init?.body instanceof URLSearchParams ? init.body : new URLSearchParams(String(init?.body ?? ""));
      assert.equal(params.get("client_secret"), "client-secret-value");
      assert.equal(params.get("code_verifier") !== null && params.get("code_verifier") !== "", true);
      return Response.json({ access_token: "access-1", refresh_token: "refresh-1", expires_in: 3600 });
    }
    if (url.includes("youtube/v3/channels")) {
      return Response.json({ items: [{ id: "UCchannelchannelchannelch", snippet: { title: "小光頻道" } }] });
    }
    if (url.includes("oauth2.googleapis.com/revoke")) return new Response(null, { status: 200 });
    return new Response("no", { status: 404 });
  };
  const oauthEvents: string[] = [];
  const fixture = createTestApp({
    oauthFetch: fetchImpl,
    onOAuthChanged: (provider) => {
      oauthEvents.push(provider);
    },
  });
  const cookie = await setupOperator(fixture.app);
  const headers = { origin: TEST_ORIGIN, cookie, "content-type": "application/json" };

  const missing = await fixture.app.request("/api/oauth/youtube/start", { method: "POST", headers, body: "{}" });
  assert.equal(missing.status, 409);

  const saved = await fixture.app.request("/api/plugins/official.youtube-chat/settings", {
    method: "PUT",
    headers,
    body: JSON.stringify({ values: { clientId: "client-id-value", clientSecret: "client-secret-value" } }),
  });
  assert.equal(saved.status, 200);
  const savedText = await saved.text();
  assert.equal(savedText.includes("client-secret-value"), false);
  assert.equal(savedText.includes("client-id-value"), false);
  assert.equal(savedText.includes("已設定") || savedText.includes("true"), true);

  const started = await fixture.app.request("/api/oauth/youtube/start", { method: "POST", headers, body: "{}" });
  assert.equal(started.status, 200);
  const startBody = (await started.json()) as { url: string };
  const auth = new URL(startBody.url);
  assert.equal(auth.origin, "https://accounts.google.com");
  assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
  assert.equal(auth.searchParams.get("scope"), "https://www.googleapis.com/auth/youtube.readonly");
  assert.equal(auth.searchParams.get("redirect_uri"), `${TEST_ORIGIN}/api/oauth/youtube/callback`);
  assert.equal(startBody.url.includes("client-secret-value"), false);
  const state = auth.searchParams.get("state") ?? "";
  const challenge = auth.searchParams.get("code_challenge") ?? "";
  assert.equal(challenge.length > 20, true);

  const stranger = await fixture.app.request(
    `/api/oauth/youtube/callback?code=good-code-value&state=${encodeURIComponent(state)}`,
    { headers: { cookie: "s4n_session=someone-else" } },
  );
  assert.equal(stranger.status, 303);
  assert.equal(stranger.headers.get("location")?.includes("/login"), true);

  const ok = await fixture.app.request(
    `/api/oauth/youtube/callback?code=good-code-value&state=${encodeURIComponent(state)}`,
    { headers: { cookie } },
  );
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get("location")?.includes("youtube=linked"), true);
  assert.deepEqual(oauthEvents, ["youtube"]);
  assert.equal(calls.some((url) => url.includes("oauth2.googleapis.com/token")), true);

  const replay = await fixture.app.request(
    `/api/oauth/youtube/callback?code=good-code-value&state=${encodeURIComponent(state)}`,
    { headers: { cookie } },
  );
  assert.equal(replay.headers.get("location")?.includes("youtube=error"), true);

  const status = await fixture.app.request("/api/oauth/youtube/status", { headers: { cookie } });
  const statusText = await status.text();
  const statusBody = JSON.parse(statusText) as { linked: boolean; channelName: string; phase: string; redirectUri: string };
  assert.equal(statusBody.linked, true);
  assert.equal(statusBody.channelName, "小光頻道");
  assert.equal(statusBody.redirectUri, `${TEST_ORIGIN}/api/oauth/youtube/callback`);
  assert.equal(statusText.includes("refresh-1"), false);
  assert.equal(statusText.includes("access-1"), false);

  const sealed = await fixture.providerStore.readSealed("oauth.youtube");
  const plaintext = openSecret(sealed.bundle!, fixture.masterKey, providerSecretAad("oauth.youtube", "bundle"));
  assert.equal(plaintext.includes("refresh-1"), true);

  const off = await fixture.app.request("/api/oauth/youtube/disconnect", { method: "POST", headers, body: "{}" });
  assert.equal(off.status, 200);
  assert.deepEqual(oauthEvents, ["youtube", "youtube"]);
  const after = (await (await fixture.app.request("/api/oauth/youtube/status", { headers: { cookie } })).json()) as { linked: boolean };
  assert.equal(after.linked, false);
});

test("a twitch test alert reaches the overlay bus and not the donation ledger", async () => {
  const fixture = createTestApp();
  const cookie = await setupOperator(fixture.app);
  const headers = { origin: TEST_ORIGIN, cookie, "content-type": "application/json" };
  const alerts: Array<{ test: boolean; kind: string }> = [];
  fixture.bus.subscribe((event) => {
    if (event.type === "s4n.twitch.alert") alerts.push({ test: event.payload.test, kind: event.payload.kind });
  });
  const response = await fixture.app.request("/api/plugins/official.twitch-alerts/test", {
    method: "POST",
    headers,
    body: JSON.stringify({ kind: "cheer" }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(alerts, [{ test: true, kind: "cheer" }]);
  assert.deepEqual(await fixture.ledger.listRecent(20), []);
});

test("twitch oauth stays linked after the callback, before EventSub connects", async () => {
  writeTwitchAlertsPhase("unlinked");
  const oauthEvents: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("id.twitch.tv/oauth2/token")) {
      const params = init?.body instanceof URLSearchParams ? init.body : new URLSearchParams(String(init?.body ?? ""));
      assert.equal(params.get("client_secret"), "twitch-secret");
      assert.equal(params.get("code_verifier") !== null && params.get("code_verifier") !== "", true);
      return Response.json({ access_token: "access-twitch", refresh_token: "refresh-twitch", expires_in: 3600 });
    }
    if (url.includes("api.twitch.tv/helix/users")) {
      return Response.json({ data: [{ id: "4242", login: "testchannel", display_name: "測試頻道" }] });
    }
    if (url.includes("id.twitch.tv/oauth2/revoke")) return new Response(null, { status: 200 });
    return new Response("no", { status: 404 });
  };
  const fixture = createTestApp({
    oauthFetch: fetchImpl,
    onOAuthChanged: (provider) => {
      oauthEvents.push(provider);
    },
  });
  const cookie = await setupOperator(fixture.app);
  const headers = { origin: TEST_ORIGIN, cookie, "content-type": "application/json" };

  const saved = await fixture.app.request("/api/platform-providers/twitch", {
    method: "PUT",
    headers,
    body: JSON.stringify({ clientId: "twitch-client", clientSecret: "twitch-secret" }),
  });
  assert.equal(saved.status, 200);

  const started = await fixture.app.request("/api/oauth/twitch/start", { method: "POST", headers, body: "{}" });
  assert.equal(started.status, 200);
  const startBody = (await started.json()) as { url: string };
  const auth = new URL(startBody.url);
  assert.equal(auth.origin, "https://id.twitch.tv");
  assert.equal(startBody.url.includes("twitch-secret"), false);
  const state = auth.searchParams.get("state") ?? "";

  const ok = await fixture.app.request(
    `/api/oauth/twitch/callback?code=good-code-value&state=${encodeURIComponent(state)}`,
    { headers: { cookie } },
  );
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get("location")?.includes("twitch=linked"), true);
  assert.deepEqual(oauthEvents, ["twitch"]);
  assert.equal(readTwitchAlertsPhase(), "unlinked");

  const status = await fixture.app.request("/api/oauth/twitch/status", { headers: { cookie } });
  const statusText = await status.text();
  const statusBody = JSON.parse(statusText) as { linked: boolean; channelName: string | null; phase: string };
  assert.equal(statusBody.linked, true);
  assert.equal(statusBody.channelName, "測試頻道");
  assert.notEqual(statusBody.phase, "unlinked");
  assert.equal(statusBody.phase, "disabled");
  assert.equal(statusText.includes("refresh-twitch"), false);
  assert.equal(statusText.includes("access-twitch"), false);

  const enabled = await fixture.app.request("/api/plugins/official.twitch-alerts/enabled", {
    method: "PUT",
    headers,
    body: JSON.stringify({ enabled: true }),
  });
  assert.equal(enabled.status, 200);
  const connecting = (await (await fixture.app.request("/api/oauth/twitch/status", { headers: { cookie } })).json()) as {
    linked: boolean;
    phase: string;
  };
  assert.equal(connecting.linked, true);
  assert.equal(connecting.phase, "connecting");

  writeTwitchAlertsPhase("connected");
  const connected = (await (await fixture.app.request("/api/oauth/twitch/status", { headers: { cookie } })).json()) as {
    phase: string;
  };
  assert.equal(connected.phase, "connected");

  writeTwitchAlertsPhase("unlinked");
  const stillLinked = (await (await fixture.app.request("/api/oauth/twitch/status", { headers: { cookie } })).json()) as {
    linked: boolean;
    phase: string;
  };
  assert.equal(stillLinked.linked, true);
  assert.notEqual(stillLinked.phase, "unlinked");
  assert.equal(stillLinked.phase, "connecting");

  const paused = await fixture.app.request("/api/plugins/official.twitch-alerts/enabled", {
    method: "PUT",
    headers,
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(paused.status, 200);
  const disabled = (await (await fixture.app.request("/api/oauth/twitch/status", { headers: { cookie } })).json()) as {
    linked: boolean;
    phase: string;
  };
  assert.equal(disabled.linked, true);
  assert.equal(disabled.phase, "disabled");

  const off = await fixture.app.request("/api/oauth/twitch/disconnect", { method: "POST", headers, body: "{}" });
  assert.equal(off.status, 200);
  assert.deepEqual(oauthEvents, ["twitch", "twitch"]);
  const after = (await (await fixture.app.request("/api/oauth/twitch/status", { headers: { cookie } })).json()) as {
    linked: boolean;
    phase: string;
  };
  assert.equal(after.linked, false);
  assert.equal(after.phase, "unlinked");
  writeTwitchAlertsPhase("unlinked");
});
