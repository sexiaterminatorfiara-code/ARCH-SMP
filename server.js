import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { createPublicKey, verify } from "node:crypto";
import { fileURLToPath } from "node:url";
import { getServerStatus } from "./lib/status.js";

const root = resolve(fileURLToPath(new URL("./public", import.meta.url)));
const port = Number(process.env.PORT) || 3000;
const publicKeyHex = process.env.DISCORD_PUBLIC_KEY;
const discordKeyPrefix = Buffer.from("302a300506032b6570032100", "hex");
const tierFile = resolve(fileURLToPath(new URL("./data/tierlist.json", import.meta.url)));
const validTiers = new Set(["S", "A", "B", "C", "D"]);
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

function sendJson(response, status, value) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(value));
}

async function readBody(request, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) {
      throw new Error("Request body too large.");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function isValidDiscordRequest(request, body) {
  if (!/^[\da-f]{64}$/i.test(publicKeyHex ?? "")) return false;
  const signature = request.headers["x-signature-ed25519"];
  const timestamp = request.headers["x-signature-timestamp"];
  if (!/^[\da-f]{128}$/i.test(signature ?? "") || typeof timestamp !== "string") {
    return false;
  }
  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > 300) {
    return false;
  }

  try {
    const key = createPublicKey({
      key: Buffer.concat([discordKeyPrefix, Buffer.from(publicKeyHex, "hex")]),
      format: "der",
      type: "spki",
    });
    return verify(
      null,
      Buffer.from(timestamp + body),
      key,
      Buffer.from(signature, "hex"),
    );
  } catch {
    return false;
  }
}

function discordText(status) {
  const lines = [
    `**${status.serverName}** is **${status.online ? "online" : "offline"}**.`,
  ];
  if (status.players.online !== null && status.players.max !== null) {
    lines.push(`Players: **${status.players.online}/${status.players.max}**`);
  }

  async function readTierlist() {
    try {
      const data = await readFile(tierFile, "utf8");
      const parsed = JSON.parse(data);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      const result = {};
      for (const tier of ["S", "A", "B", "C", "D"]) {
        result[tier] = Array.isArray(parsed[tier])
          ? parsed[tier].filter((entry) => entry && typeof entry.dc === "string" && typeof entry.gtag === "string")
          : [];
      }
      return result;
    } catch (error) {
      if (error.code === "ENOENT") return { S: [], A: [], B: [], C: [], D: [] };
      throw error;
    }
  }

  async function saveTierlist(tierlist) {
    await mkdir(resolve(tierFile, ".."), { recursive: true });
    await writeFile(tierFile, `${JSON.stringify(tierlist, null, 2)}\n`, "utf8");
  }

  async function addTierEntry(dc, gtag, tier) {
    if (!dc || !gtag || !validTiers.has(tier)) {
      throw new Error("DC, GTAG, and a valid tier are required.");
    }
    const tierlist = await readTierlist();
    for (const entries of Object.values(tierlist)) {
      const existing = entries.find((entry) => entry.dc.toLowerCase() === dc.toLowerCase() || entry.gtag.toLowerCase() === gtag.toLowerCase());
      if (existing) {
        throw new Error(`This player is already on the tierlist as ${existing.gtag}.`);
      }
    }
    tierlist[tier].push({ dc, gtag, tier, updatedAt: new Date().toISOString() });
    await saveTierlist(tierlist);
    return tierlist[tier].at(-1);
  }
  if (status.version) lines.push(`Version: ${status.version}`);
  if (status.demo) lines.push("_Demo data — configure the addon status API to show live data._");
  return lines.join("\n");
}

async function handleInteraction(request, response) {
  const body = await readBody(request);
  if (!isValidDiscordRequest(request, body)) {
    sendJson(response, 401, { error: "Invalid Discord request signature." });
    return;
  }

  let interaction;
  try {
    interaction = JSON.parse(body);
  } catch {
    sendJson(response, 400, { error: "Invalid JSON body." });
    return;
  }

  if (interaction.type === 1) {
    sendJson(response, 200, { type: 1 });
    return;
  }

  if (interaction.type === 2 && interaction.data?.name === "status") {
    try {
      const status = await getServerStatus();
      sendJson(response, 200, {
        type: 4,
        data: { content: discordText(status), allowed_mentions: { parse: [] } },
      });
    } catch (error) {
      console.error("Could not retrieve Minecraft status:", error.message);
      sendJson(response, 200, {
        type: 4,
        data: {
          content: "I couldn’t reach the Minecraft status API. Please try again later.",
          allowed_mentions: { parse: [] },
        },
      });
    }
    return;
  }

  if (interaction.type === 2 && interaction.data?.name === "add") {
    const options = Object.fromEntries(
      (interaction.data.options ?? []).map((option) => [option.name, String(option.value).trim()]),
    );
    try {
      const entry = await addTierEntry(options.dc, options.gtag, options.tier?.toUpperCase());
      sendJson(response, 200, {
        type: 4,
        data: {
          content: `Added **${entry.gtag}** to **Tier ${entry.tier}**.\nDC: ${entry.dc}`,
          allowed_mentions: { parse: [] },
        },
      });
    } catch (error) {
      sendJson(response, 200, {
        type: 4,
        data: { content: error.message, allowed_mentions: { parse: [] } },
      });
    }
    return;
  }

  sendJson(response, 400, { error: "Unsupported Discord interaction." });
}

function serveStatic(pathname, response) {
  const requestedPath = pathname === "/" ? "/index.html" : decodeURIComponent(pathname);
  const file = resolve(root, `.${requestedPath}`);
  if (file !== root && !file.startsWith(`${root}${sep}`)) {
    response.writeHead(403).end("Forbidden");
    return;
  }

  createReadStream(file)
    .on("error", () => response.writeHead(404).end("Not found"))
    .on("open", () => {
      response.writeHead(200, {
        "content-type": contentTypes[extname(file)] ?? "application/octet-stream",
        "x-content-type-options": "nosniff",
      });
    })
    .pipe(response);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
  if (request.method === "GET" && url.pathname === "/api/status") {
    try {
      sendJson(response, 200, await getServerStatus());
    } catch (error) {
      console.error("Could not retrieve Minecraft status:", error.message);
      sendJson(response, 502, { error: "Minecraft status is temporarily unavailable." });
    }
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/config") {
    sendJson(response, 200, { discordInviteUrl: process.env.DISCORD_INVITE_URL ?? "" });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/tierlist") {
    try {
      sendJson(response, 200, await readTierlist());
    } catch (error) {
      console.error("Could not read tierlist:", error.message);
      sendJson(response, 500, { error: "Could not read the tierlist." });
    }
    return;
  }

  if (request.method === "POST" && url.pathname === "/interactions") {
    try {
      await handleInteraction(request, response);
    } catch (error) {
      const status = error.message === "Request body too large." ? 413 : 400;
      sendJson(response, status, { error: error.message });
    }
    return;
  }

  if (request.method === "GET") {
    serveStatic(url.pathname, response);
    return;
  }
  response.writeHead(405, { allow: "GET, POST" }).end("Method not allowed");
});

server.listen(port, () => {
  console.log(`Minecraft Status Hub running at http://localhost:${port}`);
});
