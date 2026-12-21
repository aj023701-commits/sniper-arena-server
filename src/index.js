const express = require("express");
const cors = require("cors");
const { createServer } = require("http");
const { Server } = require("colyseus");
const { WebSocketTransport } = require("@colyseus/ws-transport");
const { MatchRoom } = require("./MatchRoom");

const port = Number(process.env.PORT) || 2567;

const app = express();
app.use(cors()); // cliente do jogo pode estar em outro domínio (Cloudflare Pages etc.)
app.use(express.json());

app.get("/health", (req, res) => {
  res.json({ ok: true, service: "sniper-arena-server", uptime: Math.round(process.uptime()) });
});
app.get("/", (req, res) => {
  res.json({ ok: true, message: "SNIPER ARENA multiplayer server", health: "/health" });
});

const httpServer = createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({ server: httpServer }),
});

gameServer.define("match", MatchRoom);

gameServer.listen(port).then(() => {
  console.log(`SNIPER ARENA server ouvindo na porta ${port}`);
});
