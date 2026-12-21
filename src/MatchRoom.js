const { Room } = require("colyseus");
const { Player, KillEvent, MatchState } = require("./state");

const MAX_PLAYERS = 8;
const MATCH_SECONDS = 180;
const MAP_HALF = 80;
const MAX_HEIGHT = 40;
const SHOT_COOLDOWN_MS = 1200;
const DAMAGE_BODY = 70;
const DAMAGE_HEAD = 100;
const MAX_MOVE_SPEED = 9;
const RESPAWN_MS = 3000;
const FILL_WITH_BOTS = process.env.FILL_WITH_BOTS !== "0";

const BOT_NAMES = ["Vetor", "Sombra", "Eco", "Falcão", "Lobo", "Trovão", "Névoa", "Águia"];
const SPAWNS = [
  [-60, 12, -60], [60, 12, -60], [-60, 12, 60], [60, 12, 60],
  [0, 18, -70], [0, 18, 70], [-70, 18, 0], [70, 18, 0],
];

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

class MatchRoom extends Room {
  onCreate() {
    this.maxClients = MAX_PLAYERS;
    this.setState(new MatchState());
    this.state.wind = Math.round((Math.random() * 10 - 5) * 10) / 10;
    this.lastShotAt = new Map();
    this.lastMoveAt = new Map();
    this.botTimers = [];

    this.onMessage("move", (client, msg) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || !p.alive || !msg) return;
      const now = Date.now();
      const last = this.lastMoveAt.get(client.sessionId) || now;
      const dt = Math.max((now - last) / 1000, 0.001);
      this.lastMoveAt.set(client.sessionId, now);
      const nx = clamp(Number(msg.x) || 0, -MAP_HALF, MAP_HALF);
      const ny = clamp(Number(msg.y) || 0, 0, MAX_HEIGHT);
      const nz = clamp(Number(msg.z) || 0, -MAP_HALF, MAP_HALF);
      const moved = Math.hypot(nx - p.x, ny - p.y, nz - p.z);
      if (moved / dt > MAX_MOVE_SPEED * 1.6) return;
      p.x = nx; p.y = ny; p.z = nz;
      p.yaw = Number(msg.yaw) || 0;
      p.pitch = clamp(Number(msg.pitch) || 0, -1.5, 1.5);
      if (["stand", "crouch", "prone", "run"].includes(msg.posture)) p.posture = msg.posture;
    });

    this.onMessage("shoot", (client, msg) => {
      const shooter = this.state.players.get(client.sessionId);
      if (!shooter || !shooter.alive || this.state.phase !== "playing" || !msg) return;
      const now = Date.now();
      if (now - (this.lastShotAt.get(client.sessionId) || 0) < SHOT_COOLDOWN_MS) return;
      this.lastShotAt.set(client.sessionId, now);
      this.broadcast("shot", { from: client.sessionId, x: shooter.x, y: shooter.y, z: shooter.z }, { except: client });
      const target = this.state.players.get(String(msg.targetId || ""));
      if (!target || !target.alive || target === shooter) return;
      const realDist = dist3(shooter, target);
      if (realDist > 220) return;
      this.applyDamage(client.sessionId, String(msg.targetId), msg.headshot ? DAMAGE_HEAD : DAMAGE_BODY, !!msg.headshot);
    });

    this.onMessage("chat", (client, msg) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || !msg) return;
      this.broadcast("chat", { from: p.name, text: String(msg.text || "").slice(0, 120) });
    });

    this.clock.setInterval(() => {
      if (this.state.phase !== "playing") return;
      this.state.timeLeft -= 1;
      if (this.state.timeLeft <= 0) {
        this.state.phase = "ended";
        this.broadcast("matchEnd", { ranking: this.ranking() });
        this.clock.setTimeout(() => this.resetMatch(), 10000);
      }
    }, 1000);
  }

  ranking() {
    return [...this.state.players.values()]
      .map((p) => ({ name: p.name, kills: p.kills, deaths: p.deaths, isBot: p.isBot }))
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  }

  resetMatch() {
    this.state.timeLeft = MATCH_SECONDS;
    this.state.phase = this.clients.length ? "playing" : "waiting";
    this.state.wind = Math.round((Math.random() * 10 - 5) * 10) / 10;
    this.state.killFeed.clear();
    let i = 0;
    this.state.players.forEach((p) => {
      p.kills = 0; p.deaths = 0; p.hp = 100; p.alive = true;
      const s = SPAWNS[i++ % SPAWNS.length];
      p.x = s[0]; p.y = s[1]; p.z = s[2];
    });
  }

  applyDamage(killerId, victimId, damage, headshot) {
    const victim = this.state.players.get(victimId);
    const killer = this.state.players.get(killerId);
    if (!victim || !victim.alive) return;
    victim.hp -= damage;
    if (victim.hp > 0) return;
    victim.hp = 0;
    victim.alive = false;
    victim.deaths += 1;
    if (killer) killer.kills += 1;
    const ev = new KillEvent();
    ev.killer = killer ? killer.name : "?";
    ev.victim = victim.name;
    ev.headshot = headshot;
    ev.at = Date.now();
    this.state.killFeed.push(ev);
    if (this.state.killFeed.length > 8) this.state.killFeed.shift();
    this.broadcast("kill", { killer: ev.killer, victim: ev.victim, headshot });
    this.clock.setTimeout(() => {
      if (!this.state.players.has(victimId)) return;
      const s = SPAWNS[Math.floor(Math.random() * SPAWNS.length)];
      victim.x = s[0]; victim.y = s[1]; victim.z = s[2];
      victim.hp = 100; victim.alive = true; victim.posture = "stand";
    }, RESPAWN_MS);
  }

  addBot() {
    const id = "bot-" + Math.random().toString(36).slice(2, 8);
    const bot = new Player();
    const used = new Set([...this.state.players.values()].map((p) => p.name));
    bot.name = BOT_NAMES.find((n) => !used.has(n)) || "Bot";
    bot.isBot = true;
    const s = SPAWNS[Math.floor(Math.random() * SPAWNS.length)];
    bot.x = s[0]; bot.y = s[1]; bot.z = s[2];
    this.state.players.set(id, bot);
    const timer = this.clock.setInterval(() => {
      if (!bot.alive || this.state.phase !== "playing") return;
      if (Math.random() < 0.5) {
        bot.x = clamp(bot.x + (Math.random() * 16 - 8), -MAP_HALF, MAP_HALF);
        bot.z = clamp(bot.z + (Math.random() * 16 - 8), -MAP_HALF, MAP_HALF);
        bot.yaw = Math.random() * Math.PI * 2;
        bot.posture = ["stand", "crouch", "prone"][Math.floor(Math.random() * 3)];
      }
      const targets = [...this.state.players.entries()].filter(([tid, p]) => tid !== id && p.alive && dist3(bot, p) < 120);
      if (targets.length && Math.random() < 0.35) {
        const [tid] = targets[Math.floor(Math.random() * targets.length)];
        this.broadcast("shot", { from: id, x: bot.x, y: bot.y, z: bot.z });
        if (Math.random() < 0.45) this.applyDamage(id, tid, Math.random() < 0.25 ? DAMAGE_HEAD : DAMAGE_BODY, Math.random() < 0.25);
      }
    }, 2500);
    this.botTimers.push(timer);
    return id;
  }

  removeBots() {
    this.botTimers.forEach((t) => t.clear());
    this.botTimers = [];
    [...this.state.players.keys()].filter((id) => id.startsWith("bot-")).forEach((id) => this.state.players.delete(id));
  }

  syncBots() {
    if (!FILL_WITH_BOTS) return;
    const humans = this.clients.length;
    const bots = [...this.state.players.keys()].filter((id) => id.startsWith("bot-")).length;
    const wanted = humans > 0 ? MAX_PLAYERS - humans : 0;
    if (bots < wanted) for (let i = bots; i < wanted; i++) this.addBot();
    if (bots > wanted) {
      const ids = [...this.state.players.keys()].filter((id) => id.startsWith("bot-"));
      ids.slice(0, bots - wanted).forEach((id) => this.state.players.delete(id));
    }
  }

  onJoin(client, options = {}) {
    const p = new Player();
    p.name = String(options.name || "Jogador").slice(0, 16) || "Jogador";
    const s = SPAWNS[this.clients.length % SPAWNS.length];
    p.x = s[0]; p.y = s[1]; p.z = s[2];
    this.state.players.set(client.sessionId, p);
    if (this.state.phase === "waiting") {
      this.state.phase = "playing";
      this.state.timeLeft = MATCH_SECONDS;
    }
    this.syncBots();
    console.log("[match] " + p.name + " entrou (" + this.clients.length + " humanos)");
  }

  onLeave(client) {
    const p = this.state.players.get(client.sessionId);
    console.log("[match] " + (p ? p.name : client.sessionId) + " saiu");
    this.state.players.delete(client.sessionId);
    this.lastShotAt.delete(client.sessionId);
    this.lastMoveAt.delete(client.sessionId);
    if (this.clients.length === 0) {
      this.state.phase = "waiting";
      this.removeBots();
    } else {
      this.syncBots();
    }
  }

  onDispose() {
    this.removeBots();
    console.log("[match] sala encerrada");
  }
}

module.exports = { MatchRoom };
