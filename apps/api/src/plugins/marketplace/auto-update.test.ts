import assert from "node:assert/strict";
import { test } from "node:test";
import { manifest as alerts } from "s4n-donate-system-2.0-plugin-alerts";
import { manifest as goals } from "s4n-donate-system-2.0-plugin-goals";
import { manifest as ticker } from "s4n-donate-system-2.0-plugin-ticker";
import { createTestApp } from "../../test/fixture.js";
import type { InstallationRecord } from "../installations.js";

function record(pluginId: string, version: string, permissions: readonly string[], pinned: boolean): InstallationRecord {
  return {
    id: pluginId,
    enabled: true,
    installed: true,
    version,
    pinned,
    source: "official",
    sha256: "ab",
    previousVersion: null,
    previousSha256: null,
    permissions: [...permissions],
  };
}

test("official updates without new permissions bump on startup, and pins or new permissions do not", async () => {
  const { marketplace, installations } = createTestApp();
  await installations.save(record("official.ticker", "0.0.9", ticker.permissions, false));
  await installations.save(record("official.goals", "0.0.1", goals.permissions, true));
  await installations.save(record("official.alerts", "0.1.0", ["events.subscribe"], false));
  await marketplace.ready();

  const updated = await installations.get("official.ticker");
  assert.equal(updated?.version, ticker.version);
  assert.equal(updated?.previousVersion, "0.0.9");
  assert.equal(updated?.pinned, false);

  const pinned = await installations.get("official.goals");
  assert.equal(pinned?.version, "0.0.1");
  assert.equal(pinned?.pinned, true);

  const review = await installations.get("official.alerts");
  assert.equal(review?.version, "0.1.0");
  assert.notEqual(alerts.version, review?.version);
});
