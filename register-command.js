const applicationId = process.env.DISCORD_APPLICATION_ID;
const botToken = process.env.DISCORD_BOT_TOKEN;

if (!applicationId || !botToken) {
  console.error("Set DISCORD_APPLICATION_ID and DISCORD_BOT_TOKEN first.");
  process.exitCode = 1;
} else {
  const response = await fetch(
    `https://discord.com/api/v10/applications/${encodeURIComponent(applicationId)}/commands`,
    {
      method: "PUT",
      headers: {
        authorization: `Bot ${botToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify([
        {
          name: "status",
          description: "Check the Minecraft server status",
        },
        {
          name: "add",
          description: "Add a player to the ARCH SMP tierlist",
          options: [
            {
              name: "dc",
              description: "Discord username",
              type: 3,
              required: true,
              max_length: 100,
            },
            {
              name: "gtag",
              description: "Minecraft/Gamertag",
              type: 3,
              required: true,
              max_length: 100,
            },
            {
              name: "tier",
              description: "Player tier",
              type: 3,
              required: true,
              choices: ["S", "A", "B", "C", "D", "F"].map((value) => ({ name: value, value })),
            },
          ],
        },
        {
          name: "announce",
          description: "Send an announcement to a channel",
          options: [
            { name: "channel", description: "Announcement channel", type: 7, required: true, channel_types: [0] },
            { name: "message", description: "Announcement text", type: 3, required: true, max_length: 2000 },
          ],
        },
        {
          name: "banplayer",
          description: "Ban a Discord and Minecraft player",
          options: [
            { name: "user", description: "Discord user to ban", type: 6, required: true },
            { name: "reason", description: "Ban reason", type: 3, required: false, max_length: 500 },
            { name: "gtag", description: "Minecraft/Gamertag to ban", type: 3, required: false, max_length: 100 },
          ],
        },
        {
          name: "roster",
          description: "Set the channel used for the server roster",
          options: [
            { name: "channel", description: "Roster channel", type: 7, required: true, channel_types: [0] },
          ],
        },
        {
          name: "draft",
          description: "Manage the ARCH teams draft",
          options: [
            {
              name: "start",
              description: "Create the drafting stage and prepare S-tier captains",
              type: 1,
            },
          ],
        },
        {
          name: "startdrafting",
          description: "Create the ARCH TEAMS DRAFTING stage and start the draft",
        },
        {
          name: "selecttier",
          description: "Select the player tier available for bidding",
          options: [
            {
              name: "tier",
              description: "Tier pool to bid on",
              type: 3,
              required: true,
              choices: ["A", "B", "C", "D", "F"].map((value) => ({ name: value, value })),
            },
          ],
        },
        {
          name: "bid",
          description: "Bid coins for a player",
          options: [
            { name: "amount", description: "Bid amount", type: 4, required: true, min_value: 1 },
            { name: "gtag", description: "Player to bid for", type: 3, required: true, max_length: 100 },
          ],
        },
      ]),
    },
  );

  if (!response.ok) {
    console.error(`Discord command registration failed (${response.status}): ${await response.text()}`);
    process.exitCode = 1;
  } else {
    console.log("Registered the /status command.");
  }
}
