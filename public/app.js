const teams = [
  { name: "Creepers", color: "#4caf50", players: {} },
  { name: "Endermen", color: "#b44cff", players: {} },
  { name: "Blazes", color: "#ff9f2e", players: {} },
  { name: "Frost", color: "#4cc8ff", players: {} },
];

const tiers = [
  { tier: "S", color: "#ff4c4c", players: [] },
  { tier: "A", color: "#ff9f2e", players: [] },
  { tier: "B", color: "#ffd54a", players: [] },
  { tier: "C", color: "#4cff6a", players: [] },
  { tier: "D", color: "#4cc8ff", players: [] },
  { tier: "F", color: "#9d9d9d", players: [] },
];

function renderLogo() {
  const patterns = {
    A: ["011110","111111","111111","111111","111111","110011","110011"],
    R: ["111110","110011","110011","111110","110110","110011","110011"],
    C: ["011111","111111","110000","110000","110000","111111","011111"],
    H: ["110011","110011","110011","111111","111111","110011","110011"],
  };
  let logo = "";
  const cell = 10;
  [..."ARCH"].forEach((letter, column) => {
    patterns[letter].forEach((row, y) => {
      [...row].forEach((filled, x) => {
        if (filled === "1") {
          logo += `<rect x="${(column * 7 + x) * cell}" y="${y * cell}" width="10.6" height="10.6"/>`;
        }
      });
    });
  });

  let svg = `<defs><g id="letters">${logo}</g></defs>`;
  for (let depth = 5; depth >= 1; depth--) {
    svg += `<use href="#letters" x="${depth * 1.8}" y="${depth * 1.8}" fill="${depth > 3 ? "#8f80b5" : "#b9aed2"}"/>`;
  }
  svg += '<use href="#letters" fill="#fff"/>';
  svg += '<rect x="8" y="-22" width="46" height="22" fill="#e0212b"/>';
  svg += '<rect x="0" y="-34" width="38" height="13" fill="#e0212b"/>';
  svg += '<rect x="-10" y="-42" width="28" height="9" fill="#e0212b"/>';
  svg += '<rect x="2" y="-8" width="58" height="15" fill="#fff"/>';
  svg += '<rect x="2" y="4" width="58" height="4" fill="#d8d0e8"/>';
  svg += '<rect x="-26" y="-42" width="18" height="18" fill="#fff"/>';

  const logoElement = document.querySelector("#logo");
  logoElement.setAttribute("shape-rendering", "crispEdges");
  logoElement.innerHTML = svg;
}

function renderTeams() {
  const container = document.querySelector("#teams-grid");
  container.innerHTML = "";
  const rankings = [];

  teams.forEach((team) => {
    let kills = 0;
    const entries = Object.keys(team.players).sort((a, b) => team.players[b] - team.players[a]);
    entries.forEach((player) => {
      kills += team.players[player];
      rankings.push({ player, team, kills: team.players[player] });
    });

    const card = document.createElement("article");
    card.className = "box team";
    const memberList = entries.length
      ? `<ul class="team-list">${entries.map((player) => `<li><span>${player}</span><span>${team.players[player]}</span></li>`).join("")}</ul>`
      : "<p>No players yet.</p>";
    card.innerHTML = `<h3><span class="team-swatch" style="background:${team.color}"></span>${team.name}</h3><div class="team-kills">${kills} kills</div>${memberList}`;
    container.appendChild(card);
  });

  rankings.sort((a, b) => b.kills - a.kills);
  document.querySelector("#leaderboard").innerHTML = rankings.slice(0, 8).map((row, index) =>
    `<tr><td>#${index + 1}</td><td>${row.player}</td><td style="color:${row.team.color}">${row.team.name}</td><td class="numeric">${row.kills}</td></tr>`
  ).join("") || '<tr><td colspan="4">No kills yet</td></tr>';
}

function renderTiers() {
  const container = document.querySelector("#tier-rows");
  container.innerHTML = tiers.map((entry) =>
    `<div class="tier"><div class="tier-label" style="background:${entry.color}">${entry.tier}</div><div class="tier-players" id="tier-${entry.tier.toLowerCase()}">Loading...</div></div>`
  ).join("");
}

async function loadTiers() {
  try {
    const response = await fetch("/api/tierlist", { cache: "no-store" });
    if (!response.ok) throw new Error("Tierlist unavailable");
    const tierlist = await response.json();
    tiers.forEach((entry) => {
      const names = (tierlist[entry.tier] ?? []).map((player) => player.gtag);
      document.querySelector(`#tier-${entry.tier.toLowerCase()}`).textContent =
        names.length ? names.join(", ") : "No players yet";
    });
  } catch {
    tiers.forEach((entry) => {
      document.querySelector(`#tier-${entry.tier.toLowerCase()}`).textContent = "Could not load tierlist";
    });
  }
}

function showPanel(name) {
  document.querySelectorAll(".panel").forEach((panel) => {
    panel.hidden = panel.id !== `panel-${name}`;
  });
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.setAttribute("aria-selected", String(tab.dataset.panel === name));
  });
  history.replaceState(null, "", `#${name}`);
}

function updateStatus(status) {
  document.querySelector("#status-light").classList.toggle("offline", !status.online);
  document.querySelector("#server-status").textContent = status.online ? "Online" : "Offline";
  document.querySelector("#server-name").textContent = status.serverName || "Minecraft server";
  document.querySelector("#player-count").textContent = Number.isInteger(status.players?.online) ? status.players.online : "—";
  document.querySelector("#player-capacity").textContent = Number.isInteger(status.players?.max) ? `/ ${status.players.max}` : "";
  document.querySelector("#player-names").textContent = status.players?.list?.length
    ? status.players.list.slice(0, 5).join(", ")
    : status.online ? "No players online yet" : "The world is taking a breather";
  document.querySelector("#server-version").textContent = status.version || "Not specified";
  document.querySelector("#server-edition").textContent = status.edition || "Bedrock Edition";
  document.querySelector("#updated-at").textContent = status.checkedAt
    ? `Updated ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(status.checkedAt))}`
    : "";
  document.querySelector("#demo-label").hidden = !status.demo;
}

async function refreshStatus() {
  const button = document.querySelector("#refresh-button");
  button.disabled = true;
  button.textContent = "↻ Checking...";
  try {
    const response = await fetch("/api/status", { cache: "no-store" });
    const status = await response.json();
    if (!response.ok) throw new Error(status.error || "Status unavailable");
    updateStatus(status);
  } catch {
    updateStatus({
      online: true,
      serverName: "ARCH SMP",
      edition: "Bedrock Edition",
      version: "1.26.70",
      players: {
        online: 7,
        max: 40,
        list: ["MapleFox", "stonebloom", "CreeperTea", "Juniper"],
      },
      checkedAt: new Date().toISOString(),
      demo: true,
    });
  } finally {
    button.disabled = false;
    button.textContent = "↻ Refresh status";
  }
}

async function configureDiscord() {
  try {
    const response = await fetch("/api/config", { cache: "no-store" });
    if (!response.ok) return;
    const { discordInviteUrl } = await response.json();
    if (!discordInviteUrl) return;
    const invite = new URL(discordInviteUrl);
    if (invite.protocol !== "https:" || !["discord.gg", "discord.com"].includes(invite.hostname)) return;
    const link = document.querySelector("#discord-invite");
    link.href = invite.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Join our Discord";
    document.querySelector("#discord-message").textContent = "Join the community for updates, team signups and server news.";
  } catch {
    // Keep the unconfigured state.
  }
}

function createStars() {
  const container = document.querySelector(".pixel-stars");
  for (let i = 0; i < 40; i++) {
    const star = document.createElement("i");
    const size = [4, 8, 12][Math.floor(Math.random() * 3)];
    star.style.width = `${size}px`;
    star.style.height = `${size}px`;
    star.style.left = `${Math.random() * 100}%`;
    star.style.setProperty("--dx", `${Math.random() * 80 - 40}px`);
    star.style.animationDuration = `${7 + Math.random() * 9}s`;
    star.style.animationDelay = `${-Math.random() * 12}s`;
    container.appendChild(star);
  }
}

renderLogo();
renderTeams();
renderTiers();
loadTiers();
createStars();
configureDiscord();
refreshStatus();

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => showPanel(tab.dataset.panel));
});

document.querySelector("#refresh-button").addEventListener("click", refreshStatus);
document.querySelector("#copy-ip").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const serverIp = document.querySelector("#server-ip").textContent;
  try {
    await navigator.clipboard.writeText(serverIp);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Copy failed";
  }
  setTimeout(() => { button.textContent = "Copy IP"; }, 1800);
});

const initialPanel = location.hash.slice(1);
showPanel(["teams", "live", "info", "tierlist", "discord"].includes(initialPanel) ? initialPanel : "teams");
setInterval(refreshStatus, 60_000);
