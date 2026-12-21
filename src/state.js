const { Schema, MapSchema, ArraySchema, defineTypes } = require("@colyseus/schema");

class Player extends Schema {
  constructor() {
    super();
    this.name = "Jogador";
    this.x = 0; this.y = 0; this.z = 0;
    this.yaw = 0; this.pitch = 0;
    this.posture = "stand"; // stand | crouch | prone | run
    this.hp = 100;
    this.kills = 0;
    this.deaths = 0;
    this.alive = true;
    this.isBot = false;
    this.weapon = "sniper";
  }
}
defineTypes(Player, {
  name: "string",
  x: "number", y: "number", z: "number",
  yaw: "number", pitch: "number",
  posture: "string",
  hp: "number",
  kills: "number",
  deaths: "number",
  alive: "boolean",
  isBot: "boolean",
  weapon: "string",
});

class KillEvent extends Schema {
  constructor() {
    super();
    this.killer = "";
    this.victim = "";
    this.headshot = false;
    this.at = 0;
  }
}
defineTypes(KillEvent, {
  killer: "string",
  victim: "string",
  headshot: "boolean",
  at: "number",
});

class MatchState extends Schema {
  constructor() {
    super();
    this.players = new MapSchema();
    this.killFeed = new ArraySchema();
    this.phase = "waiting"; // waiting | playing | ended
    this.timeLeft = 180; // segundos (partida de 3 min)
    this.wind = 0; // -5..5 m/s, igual para todos
  }
}
defineTypes(MatchState, {
  players: { map: Player },
  killFeed: [KillEvent],
  phase: "string",
  timeLeft: "number",
  wind: "number",
});

module.exports = { Player, KillEvent, MatchState };
