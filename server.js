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
const draftFile = resolve(fileURLToPath(new URL("./data/draft.json", import.meta.url)));
const serverConfigFile = resolve(fileURLToPath(new URL("./data/server.json", import.meta.url)));
const validTiers = new Set(["S", "A", "B", "C", "D", "F"]);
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
      for (const tier of ["S", "A", "B", "C", "D", "F"]) {
        result[tier] = Array.isArray(parsed[tier])
          ? parsed[tier].filter((entry) => entry && typeof entry.dc === "string" && typeof entry.gtag === "string")
          : [];
      }
      return result;
    } catch (error) {
      if (error.code === "ENOENT") return { S: [], A: [], B: [], C: [], D: [], F: [] };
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

async function discordApi(path, method = "GET", body) {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) throw new Error("DISCORD_BOT_TOKEN is not configured.");
  const response = await fetch(`https://discord.com/api/v10${path}`, {
    method,
    headers: {
      authorization: `Bot ${token}`,
      "content-type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Discord API returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : "."}`);
  }
  if (response.status === 204) return null;
  return response.json();
}

function hasPermission(interaction, permission) {
  if (!interaction.member?.permissions) return false;
  try {
    const permissions = BigInt(interaction.member.permissions);
    return (permissions & 8n) !== 0n || (permissions & permission) !== 0n;
  } catch {
    return false;
  }
}

function interactionOptions(interaction) {
  return Object.fromEntries(
    (interaction.data?.options ?? []).map((option) => [option.name, option.value]),
  );
}

async function readJsonFile(path, fallback) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

async function readDraft() {
  return readJsonFile(draftFile, {
    active: false,
    stageId: null,
    selectedTier: null,
    balances: {},
    bids: {},
  });
}

async function saveDraft(draft) {
  await mkdir(resolve(draftFile, ".."), { recursive: true });
  await writeFile(draftFile, `${JSON.stringify(draft, null, 2)}\n`, "utf8");
}

async function saveJsonFile(path, value) {
  await mkdir(resolve(path, ".."), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function matchesTierEntry(member, entry) {
  const values = [
    member.user?.id,
    member.user?.username,
    member.user?.global_name,
    member.nick,
    entry.dc,
    entry.gtag,
  ].filter((value) => typeof value === "string").map((value) => value.toLower());
  const expected = [entry.dc.toLowerCase(), entry.gtag.toLowerCase()];
  return values.some((value) => expected.includes(value) || value.includes(expected[0]) || value.includes(expected[1]));
}

async function startDraft(interaction) {
  if (!interaction.guild_id) throw new Error("Run this command inside the ARCH SMP Discord server.");
  if (!hasPermission(interaction, 0x100000n)) throw new Error("You need the Manage Channels or Move Members permission.");

  const tierlist = await readTierlist();
  const stage = await discordApi(`/guilds/${interaction.guild_id}/channels`, "POST", {
    name: "ARCH TEAMS DRAFTING",
    type: 13,
  });

  const members = await discordApi(`/guilds/${interaction.guild_id}/members?limit=1000`);
  const balances = {};
  for (const entry of tierlist.S) {
    balances[entry.dc.toLowerCase()] = 100;
    balances[entry.gtag.toLowerCase()] = 100;
  }
  for (const member of members) {
    if (tierlist.S.some((entry) => matchesTierEntry(member, entry))) {
      await discordApi(`/guilds/${interaction.guild_id}/members/${member.user.id}`, "PATCH", {
        channel_id: stage.id,
      }).catch(() => undefined);
    }
  }

  const draft = {
    active: true,
    stageId: stage.id,
    selectedTier: null,
    balances,
    bids: {},
  };
  await saveDraft(draft);
  return { stage, sCount: tierlist.S.length };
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

  if (interaction.type === 2 && interaction.data?.name === "announce") {
    if (!hasPermission(interaction, 0x20n)) {
      sendJson(response, 200, { type: 4, data: { content: "You need the Manage Server permission.", flags: 64 } });
      return;
    }
    const options = interactionOptions(interaction);
    try {
      await discordApi(`/channels/${options.channel}/messages`, "POST", {
        content: String(options.message),
        allowed_mentions: { parse: ["everyone", "roles", "users"] },
      });
      sendJson(response, 200, { type: 4, data: { content: "Announcement sent.", flags: 64 } });
    } catch (error) {
      sendJson(response, 200, { type: 4, data: { content: error.message, flags: 64 } });
    }
    return;
  }

  if (interaction.type === 2 && interaction.data?.name === "banplayer") {
    if (!hasPermission(interaction, 0x4n)) {
      sendJson(response, 200, { type: 4, data: { content: "You need the Ban Members permission.", flags: 64 } });
      return;
    }
    const options = interactionOptions(interaction);
    const reason = String(options.reason ?? "No reason provided");
    try {
      await discordApi(`/guilds/${interaction.guild_id}/bans/${options.user}`, "PUT", {
        delete_message_seconds: 0,
        reason,
      });
      let minecraftResult = "";
      if (options.gtag) {
        const endpoint = process.env.MINECRAFT_BAN_URL;
        if (!endpoint) {
          minecraftResult = "\nMinecraft ban skipped: MINECRAFT_BAN_URL is not configured.";
        } else {
          const banResponse = await fetch(endpoint, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ gtag: String(options.gtag), reason }),
          });
          if (!banResponse.ok) throw new Error(`Minecraft ban API returned HTTP ${banResponse.status}.`);
          minecraftResult = `\nMinecraft player **${options.gtag}** banned.`;
        }
      }
      sendJson(response, 200, {
        type: 4,
        data: { content: `Discord user banned.${minecraftResult}`, allowed_mentions: { parse: [] }, flags: 64 },
      });
    } catch (error) {
      sendJson(response, 200, { type: 4, data: { content: error.message, flags: 64 } });
    }
    return;
  }

  if (interaction.type === 2 && interaction.data?.name === "roster") {
    if (!hasPermission(interaction, 0x10n)) {
      sendJson(response, 200, { type: 4, data: { content: "You need the Manage Channels permission.", flags: 64 } });
      return;
    }
    const options = interactionOptions(interaction);
    try {
      await saveJsonFile(serverConfigFile, { rosterChannelId: String(options.channel) });
      sendJson(response, 200, {
        type: 4,
        data: { content: `Roster channel set to <#${options.channel}>.`, allowed_mentions: { parse: [] }, flags: 64 },
      });
    } catch (error) {
      sendJson(response, 200, { type: 4, data: { content: error.message, flags: 64 } });
    }
    return;
  }

  if (interaction.type === 2 &&
      (interaction.data?.name === "draft" || interaction.data?.name === "startdrafting")) {
    try {
      const result = await startDraft(interaction);
      sendJson(response, 200, {
        type: 4,
        data: {
          content: `Created **ARCH TEAMS DRAFTING**. Moved ${result.sCount} S-tier player(s) and gave each captain 100 coins.`,
          allowed_mentions: { parse: [] },
        },
      });
    } catch (error) {
      sendJson(response, 200, { type: 4, data: { content: error.message, flags: 64 } });
    }
    return;
  }

  if (interaction.type === 2 && interaction.data?.name === "selecttier") {
    const draft = await readDraft();
    if (!draft.active) {
      sendJson(response, 200, { type: 4, data: { content: "Start the draft with /startdrafting first.", flags: 64 } });
      return;
    }
    const options = interactionOptions(interaction);
    const tier = String(options.tier).toUpperCase();
    const tierlist = await readTierlist();
    const captainEntry = tierlist.S.find((entry) => matchesTierEntry(interaction.member, entry));
    if (!captainEntry) {
      sendJson(response, 200, { type: 4, data: { content: "Only S-tier players can select a bidding tier.", flags: 64 } });
      return;
    }
    draft.selectedTier = tier;
    draft.bids = {};
    await saveDraft(draft);
    const count = (tierlist[tier] ?? []).length;
    sendJson(response, 200, {
      type: 4,
      data: { content: `Tier **${tier}** selected. ${count} player(s) are available for bidding.`, allowed_mentions: { parse: [] } },
    });
    return;
  }

  if (interaction.type === 2 && interaction.data?.name === "bid") {
    const draft = await readDraft();
    if (!draft.active) {
      sendJson(response, 200, { type: 4, data: { content: "The draft is not active.", flags: 64 } });
      return;
    }
    if (!draft.selectedTier) {
      sendJson(response, 200, { type: 4, data: { content: "An S-tier captain must select a tier first.", flags: 64 } });
      return;
    }
    const options = interactionOptions(interaction);
    const amount = Number(options.amount);
    const gtag = String(options.gtag).trim();
    try {
      const tierlist = await readTierlist();
      const captainEntry = tierlist.S.find((entry) => matchesTierEntry(interaction.member, entry));
      if (!captainEntry) throw new Error("Only S-tier captains can bid.");
      const target = (tierlist[draft.selectedTier] ?? []).find((entry) => entry.gtag.toLowerCase() === gtag.toLowerCase());
      if (!target) throw new Error(`${gtag} is not in Tier ${draft.selectedTier}.`);
      if (draft.bids[target.gtag]?.locked) throw new Error(`${target.gtag} has already been drafted.`);
      const balanceKey = captainEntry.gtag.toLowerCase();
      const balance = draft.balances[balanceKey] ?? draft.balances[captainEntry.dc.toLowerCase()] ?? 0;
      if (!Number.isSafeInteger(amount) || amount < 1) throw new Error("Enter a valid bid amount.");
      if (amount > balance) throw new Error(`You only have ${balance} coins remaining.`);
      const previous = draft.bids[target.gtag]?.amount ?? 0;
      if (amount <= previous) throw new Error(`The highest bid is ${previous} coins.`);
      draft.balances[balanceKey] = balance - amount;
      draft.bids[target.gtag] = { amount, captain: captainEntry.gtag, bidderId: interaction.member.user.id };
      await saveDraft(draft);
      sendJson(response, 200, {
        type: 4,
        data: { content: `**${captainEntry.gtag}** bid **${amount} coins** for **${target.gtag}**.`, allowed_mentions: { parse: [] } },
      });
    } catch (error) {
      sendJson(response, 200, { type: 4, data: { content: error.message, flags: 64 } });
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
