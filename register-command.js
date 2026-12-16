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
