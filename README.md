# ARCH SMP Bedrock Status Hub

A lightweight website showing Minecraft Bedrock server status and a Discord `/status` command that reads from the same addon API. It uses only Node.js built-ins.

## Run locally

```sh
npm start
```

Open [http://localhost:3000](http://localhost:3000). Without `MINECRAFT_STATUS_URL`, the page clearly labels sample data as a preview. Set the variable to your addon’s HTTP(S) status endpoint to show live data.

## Addon status API

The endpoint should return JSON. This format is supported:

```json
{
  "online": true,
  "serverName": "ARCH SMP",
  "edition": "Bedrock Edition",
  "version": "1.26.70",
  "motd": "Welcome to ARCH SMP",
  "players": {
    "online": 7,
    "max": 40,
    "list": ["MapleFox", "stonebloom"]
  }
}
```

Only `online` is required. The server also accepts the common flat fields `playerCount`, `maxPlayers`, and `onlinePlayers` in place of `players`. The website polls the local `/api/status` endpoint once per minute; the addon URL stays server-side.

## Connect the Discord bot

1. Create a Discord application in the [Discord Developer Portal](https://discord.com/developers/applications). Add a bot, then copy its token, application ID, and application public key.
2. Set `DISCORD_APPLICATION_ID` and `DISCORD_BOT_TOKEN`, then run `npm run register-command` to register `/status`.
3. Configure `MINECRAFT_STATUS_URL` and `DISCORD_PUBLIC_KEY`.
4. Deploy this server on a public HTTPS URL, then set the application’s **Interactions Endpoint URL** to `https://your-domain.example/interactions`.
5. Invite the application to your server with the `applications.commands` scope. No privileged gateway intents are needed.

The `/add` command is registered alongside `/status`:

```text
/add dc:<Discord username> gtag:<Minecraft or Xbox gamertag> tier:<S|A|B|C|D>
```

Entries are saved in `data/tierlist.json` and appear on the website's Tierlist tab. The server requires the Discord interaction public key for both commands.

Additional Discord commands:

- `/announce channel:<channel> message:<text>` posts an announcement.
- `/banplayer user:<Discord user> reason:<reason> gtag:<Minecraft gamertag>` bans the Discord user and optionally calls `MINECRAFT_BAN_URL`.
- `/roster channel:<channel>` saves the roster channel.
- `/draft start` or `/startdrafting` creates the **ARCH TEAMS DRAFTING** stage and grants every S-tier player 100 coins.
- `/selecttier tier:<A|B|C|D|F>` chooses a player tier pool.
- `/bid amount:<coins> gtag:<player>` lets an S-tier captain bid from their remaining balance.

The bot token is only used to register the command; keep it private and do not put it in website code. The interaction endpoint validates Discord’s Ed25519 request signature.

## Configuration

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | No | Web server port (default `3000`) |
| `MINECRAFT_STATUS_URL` | For live status | Addon status API URL |
| `DISCORD_APPLICATION_ID` | To register command | Discord application ID |
| `DISCORD_BOT_TOKEN` | To register command | Discord bot token |
| `DISCORD_PUBLIC_KEY` | For Discord interactions | Application public key from the Developer Portal |
| `DISCORD_INVITE_URL` | No | Optional `https://discord.gg/...` community invite link |

Run focused tests with `npm test`.
