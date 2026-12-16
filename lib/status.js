const DEMO_STATUS = {
  online: true,
  serverName: "ARCH SMP",
  edition: "Bedrock Edition",
  version: "1.26.70",
  motd: "A cozy place to build something brilliant.",
  players: {
    online: 7,
    max: 40,
    list: ["MapleFox", "stonebloom", "CreeperTea", "Juniper"],
  },
};

function text(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

export function normalizeStatus(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Status API must return a JSON object.");
  }
  if (typeof input.online !== "boolean") {
    throw new Error('Status API response must include an "online" boolean.');
  }

  const players = input.players && typeof input.players === "object" ? input.players : {};
  const onlineCount = Number.isInteger(players.online) ? players.online : input.playerCount;
  const maxCount = Number.isInteger(players.max) ? players.max : input.maxPlayers;
  const names = Array.isArray(players.list) ? players.list : input.onlinePlayers;

  return {
    online: input.online,
    serverName: text(input.serverName, "Minecraft server"),
    edition: text(input.edition),
    version: text(input.version),
    motd: text(input.motd),
    players: {
      online: Number.isInteger(onlineCount) && onlineCount >= 0 ? onlineCount : null,
      max: Number.isInteger(maxCount) && maxCount >= 0 ? maxCount : null,
      list: Array.isArray(names) ? names.filter((name) => typeof name === "string").slice(0, 30) : [],
    },
    checkedAt: new Date().toISOString(),
    demo: false,
  };
}

export async function getServerStatus() {
  const endpoint = process.env.MINECRAFT_STATUS_URL;
  if (!endpoint) {
    return {
      ...DEMO_STATUS,
      players: { ...DEMO_STATUS.players, list: [...DEMO_STATUS.players.list] },
      checkedAt: new Date().toISOString(),
      demo: true,
    };
  }

  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error("MINECRAFT_STATUS_URL must be a valid URL.");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("MINECRAFT_STATUS_URL must use HTTP or HTTPS.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Status API returned HTTP ${response.status}.`);
    }
    return normalizeStatus(await response.json());
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Minecraft status API timed out.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
