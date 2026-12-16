import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { getServerStatus, normalizeStatus } from "../lib/status.js";

test("normalizes the documented addon response", () => {
  const status = normalizeStatus({
    online: true,
    serverName: "Oakwood",
    edition: "Java",
    version: "1.26.70",
    motd: "Welcome",
    players: { online: 2, max: 20, list: ["MapleFox", "stonebloom"] },
  });

  assert.equal(status.online, true);
  assert.equal(status.players.online, 2);
  assert.deepEqual(status.players.list, ["MapleFox", "stonebloom"]);
  assert.equal(status.demo, false);
  assert.ok(Number.isFinite(Date.parse(status.checkedAt)));
});

test("accepts common flat player count fields and limits exposed names", () => {
  const status = normalizeStatus({
    online: false,
    playerCount: 1,
    maxPlayers: 10,
    onlinePlayers: Array.from({ length: 40 }, (_, index) => `Player${index}`),
  });

  assert.equal(status.online, false);
  assert.equal(status.players.online, 1);
  assert.equal(status.players.max, 10);
  assert.equal(status.players.list.length, 30);
});

test("rejects responses without an explicit online state", () => {
  assert.throws(() => normalizeStatus({ players: { online: 4 } }), /online" boolean/);
});

test("fetches and normalizes live addon status", async () => {
  const api = createServer((request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ online: true, playerCount: 3, maxPlayers: 12 }));
  });
  await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
  const previousUrl = process.env.MINECRAFT_STATUS_URL;
  process.env.MINECRAFT_STATUS_URL = `http://127.0.0.1:${api.address().port}/status`;

  try {
    const status = await getServerStatus();
    assert.equal(status.online, true);
    assert.equal(status.players.online, 3);
    assert.equal(status.players.max, 12);
    assert.equal(status.demo, false);
  } finally {
    if (previousUrl === undefined) delete process.env.MINECRAFT_STATUS_URL;
    else process.env.MINECRAFT_STATUS_URL = previousUrl;
    await new Promise((resolve, reject) => api.close((error) => error ? reject(error) : resolve()));
  }
});
