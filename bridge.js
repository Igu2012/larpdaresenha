const http = require('http');
const net = require('net');
const dns = require('dns').promises;
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const httpProxy = require('http-proxy');

const PORT = parseInt(process.env.PORT || '10000', 10);
const VELOCITY_PORT = 25577;
const TARGET_TCP = (process.env.TARGET_TCP || '127.0.0.1:25565').trim();
const PROXY_DIR = '/proxy';

const proxy = httpProxy.createProxyServer({
  ws: true,
  changeOrigin: false,
  xfwd: false
});

proxy.on('error', (err, req, res) => {
  if (res && !res.headersSent && typeof res.writeHead === 'function') {
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('Proxy iniciando...');
  }
});

// Resolve SRV (_minecraft._tcp.dominio) igual o Minecraft Java faz
async function resolveMinecraftTarget(targetStr) {
  let [host, portStr] = targetStr.split(':');
  let port = parseInt(portStr || '25565', 10);
  if (!portStr || port === 25565) {
    try {
      const srv = await dns.resolveSrv(`_minecraft._tcp.${host}`);
      if (srv && srv.length > 0) {
        host = srv[0].name;
        port = srv[0].port;
      }
    } catch (_) {}
  }
  return { host, port };
}

function writeVarInt(val) {
  const bytes = [];
  do {
    let temp = val & 0b01111111;
    val >>>= 7;
    if (val !== 0) temp |= 0b10000000;
    bytes.push(temp);
  } while (val !== 0);
  return Buffer.from(bytes);
}

// Converte objeto JSON description do Minecraft 1.20+ / 26.x para string com codigos de cor (&a, &l, etc.)
function parseMotdComponent(comp) {
  if (!comp) return '';
  if (typeof comp === 'string') return comp;
  if (Array.isArray(comp)) return comp.map(parseMotdComponent).join('');

  const colorMap = {
    black: '&0', dark_blue: '&1', dark_green: '&2', dark_aqua: '&3',
    dark_red: '&4', dark_purple: '&5', gold: '&6', gray: '&7',
    dark_gray: '&8', blue: '&9', green: '&a', aqua: '&b',
    red: '&c', light_purple: '&d', yellow: '&e', white: '&f'
  };

  let prefix = '';
  if (comp.color && colorMap[comp.color]) prefix += colorMap[comp.color];
  if (comp.bold) prefix += '&l';
  if (comp.italic) prefix += '&o';
  if (comp.underlined) prefix += '&n';
  if (comp.strikethrough) prefix += '&m';
  if (comp.obfuscated) prefix += '&k';

  let text = comp.text || '';
  let extra = '';
  if (Array.isArray(comp.extra)) {
    extra = comp.extra.map(parseMotdComponent).join('');
  }
  return prefix + text + extra;
}

// Faz Server List Ping (SLP) no servidor de destino para pegar icone real, MOTD e players online/max
async function fetchServerStatus() {
  const { host, port } = await resolveMinecraftTarget(TARGET_TCP);

  return new Promise((resolve) => {
    const socket = new net.Socket();
    let finished = false;
    const done = (res) => {
      if (finished) return;
      finished = true;
      socket.destroy();
      resolve(res);
    };

    socket.setTimeout(5000);
    socket.on('timeout', () => done(null));
    socket.on('error', () => done(null));

    socket.connect(port, host, () => {
      const hostBuf = Buffer.from(host, 'utf8');
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(port, 0);

      const handshakeData = Buffer.concat([
        writeVarInt(0x00),
        writeVarInt(765),
        writeVarInt(hostBuf.length),
        hostBuf,
        portBuf,
        writeVarInt(1)
      ]);
      const handshakePacket = Buffer.concat([writeVarInt(handshakeData.length), handshakeData]);
      const statusRequest = Buffer.from([0x01, 0x00]);
      socket.write(Buffer.concat([handshakePacket, statusRequest]));
    });

    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const str = buffer.toString('utf8');
      const start = str.indexOf('{');
      const end = str.lastIndexOf('}');
      if (start !== -1 && end > start) {
        try {
          const json = JSON.parse(str.slice(start, end + 1));
          const rawMotd = parseMotdComponent(json.description) || '&aServidor Online';
          const lines = rawMotd.split('\n');
          const sample = (json.players && Array.isArray(json.players.sample))
            ? json.players.sample.map(p => p.name).filter(Boolean)
            : [];
          done({
            online: true,
            playersOnline: json.players && typeof json.players.online === 'number' ? json.players.online : 0,
            playersMax: json.players && typeof json.players.max === 'number' ? json.players.max : 20,
            playerSample: sample,
            motd1: (lines[0] || '&aServidor Online').replace(/"/g, "'"),
            motd2: (lines[1] || '').replace(/"/g, "'"),
            favicon: json.favicon || null
          });
        } catch (_) {}
      }
    });
  });
}

// PNG 64x64 RGBA fallback caso o servidor destino ainda nao tenha enviado favicon
function writeFallbackIcon(filePath) {
  const zlib = require('zlib');
  const w = 64, h = 64;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const rowStart = y * (w * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < w; x++) {
      const px = rowStart + 1 + x * 4;
      if (y < 20) {
        raw[px] = 68; raw[px + 1] = 189; raw[px + 2] = 50; raw[px + 3] = 255;
      } else {
        raw[px] = 120; raw[px + 1] = 85; raw[px + 2] = 58; raw[px + 3] = 255;
      }
    }
  }
  const chunk = (tag, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(tag), data])) >>> 0, 0);
    return Buffer.concat([len, Buffer.from(tag), data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  fs.writeFileSync(filePath, png);
}

let lastSnapshot = '';
let velocityProc = null;

function writeConfigFiles(status) {
  fs.mkdirSync(path.join(PROXY_DIR, 'plugins', 'eaglerxserver'), { recursive: true });

  const iconPath = path.join(PROXY_DIR, 'server-icon.png');
  if (status && status.favicon && status.favicon.startsWith('data:image/png;base64,')) {
    const b64 = status.favicon.split(',')[1];
    fs.writeFileSync(iconPath, Buffer.from(b64, 'base64'));
  } else if (!fs.existsSync(iconPath)) {
    writeFallbackIcon(iconPath);
  }

  const maxPlayers = status ? status.playersMax : parseInt(process.env.MAX_PLAYERS || '20', 10);
  const onlinePlayers = status ? status.playersOnline : 0;
  const motd1 = status ? status.motd1 : (process.env.SERVER_MOTD_1 || '&aServidor Eaglercraft');
  const motd2 = status ? status.motd2 : (process.env.SERVER_MOTD_2 || '&7Conectado ao servidor');

  const velocityToml = `config-version = "2.7"
bind = "127.0.0.1:${VELOCITY_PORT}"
motd = "${motd1}"
show-max-players = ${maxPlayers}
online-mode = false
force-key-authentication = false
prevent-client-proxy-connections = false
player-info-forwarding-mode = "none"
forwarding-secret-file = "forwarding.secret"
announce-forge = false

[servers]
lobby = "${TARGET_TCP}"
try = ["lobby"]

[forced-hosts]

[advanced]
connection-timeout = 10000
read-timeout = 30000
ping-passthrough = "ALL"
`;
  fs.writeFileSync(path.join(PROXY_DIR, 'velocity.toml'), velocityToml);
  fs.writeFileSync(path.join(PROXY_DIR, 'forwarding.secret'), 'eagler-aternos-secret');

  // Configura handshake direto sem bloqueio de skin/certificado para login instantaneo
  const settingsToml = `server_name = "Eaglercraft Proxy"
eagler_login_timeout = 15000
enable_is_eagler_player_property = false
use_modernized_channel_names = true
http_websocket_compression_level = 6
http_websocket_ping_intervention = true
download_vanilla_skins_to_clients = false
valid_skin_download_urls = []
update_service_urls = []

[protocols]
min_minecraft_protocol = 3
max_minecraft_protocol = 340
max_minecraft_protocol_v5 = -1
protocol_legacy_allowed = true
protocol_v3_allowed = true
protocol_v4_allowed = true
protocol_v5_allowed = true
`;
  fs.writeFileSync(path.join(PROXY_DIR, 'plugins', 'eaglerxserver', 'settings.toml'), settingsToml);

  // force_motd_player_count e force_motd_max_players refletem os jogadores reais do Aternos (incluindo Java/Bedrock)
  const sampleLines = (status && status.playerSample && status.playerSample.length > 0)
    ? status.playerSample.map(n => `"&a${n.replace(/"/g, '')}"`).join(', ')
    : (onlinePlayers > 0 ? `"&a${onlinePlayers} jogador(es) online no servidor"` : '');

  const listenersToml = `[[listener_list]]
listener_name = "listener0"
inject_address = "127.0.0.1:${VELOCITY_PORT}"
allow_motd = true
allow_query = true
show_motd_player_list = true
force_motd_player_count = ${onlinePlayers}
force_motd_max_players = ${maxPlayers}
server_icon = "server-icon.png"
server_motd = ["${motd1}", "${motd2}"]
motd_player_list = [${sampleLines}]

[listener_list.ratelimit]
disable_ratelimit = ["127.0.0.0/8", "::1/128"]
http = { enable = false }
ip = { enable = false }
login = { enable = false }
motd = { enable = false }
query = { enable = false }
`;
  fs.writeFileSync(path.join(PROXY_DIR, 'plugins', 'eaglerxserver', 'listeners.toml'), listenersToml);
}

function ensureVelocityRunning() {
  if (!velocityProc) {
    velocityProc = spawn('java', [
      '-Xms240M',
      '-Xmx350M',
      '-XX:+UseG1GC',
      '-jar',
      path.join(PROXY_DIR, 'velocity.jar')
    ], { cwd: PROXY_DIR, stdio: 'inherit' });

    velocityProc.on('exit', () => {
      velocityProc = null;
    });
  }
}

function sendReloadToVelocity() {
  // Recarrega o listeners.toml em tempo real sem derrubar jogadores conectados
  const reloadMarker = path.join(PROXY_DIR, 'plugins', 'eaglerxserver', '.reload_ts');
  fs.writeFileSync(reloadMarker, String(Date.now()));
}

// Sincroniza icone, descricao e contagem de jogadores reais a cada 15 segundos
async function syncServerMetadata() {
  const status = await fetchServerStatus();
  if (status) {
    const snap = JSON.stringify({
      on: status.playersOnline,
      max: status.playersMax,
      m1: status.motd1,
      m2: status.motd2,
      fav: status.favicon ? status.favicon.slice(0, 64) : ''
    });
    if (snap !== lastSnapshot) {
      console.log(`[Sync] Atualizado (${status.playersOnline}/${status.playersMax}): ${status.motd1}`);
      lastSnapshot = snap;
      writeConfigFiles(status);
      sendReloadToVelocity();
    }
    ensureVelocityRunning();
  } else if (!velocityProc) {
    console.log('[Sync] Servidor destino offline/inacessivel no ping, subindo com config padrao...');
    writeConfigFiles(null);
    ensureVelocityRunning();
  }
}

// Servidor HTTP principal (responde /health para o Anti-Sleep e encaminha HTTP/WS para o Velocity na porta 25577)
const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'ok', target: TARGET_TCP }));
  }
  proxy.web(req, res, {
    target: `http://127.0.0.1:${VELOCITY_PORT}`
  });
});

const CRLF = String.fromCharCode(13, 10);

server.on('upgrade', (req, clientSocket, head) => {
  clientSocket.setNoDelay(true);
  const upstream = net.connect(VELOCITY_PORT, '127.0.0.1', () => {
    upstream.setNoDelay(true);
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const key = req.rawHeaders[i];
      if (key.toLowerCase() === 'host') {
        lines.push(`Host: 127.0.0.1:${VELOCITY_PORT}`);
      } else {
        lines.push(`${key}: ${req.rawHeaders[i + 1]}`);
      }
    }
    upstream.write(lines.join(CRLF) + CRLF + CRLF);
    if (head && head.length > 0) upstream.write(head);

    clientSocket.pipe(upstream);
    upstream.pipe(clientSocket);
  });

  const closeBoth = () => {
    if (!clientSocket.destroyed) clientSocket.destroy();
    if (!upstream.destroyed) upstream.destroy();
  };

  upstream.on('error', closeBoth);
  clientSocket.on('error', closeBoth);
  upstream.on('close', closeBoth);
  clientSocket.on('close', closeBoth);
});

(async () => {
  await syncServerMetadata();
  setInterval(syncServerMetadata, 15000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Bridge] Rodando na porta ${PORT} -> encaminhando HTTP/WSS para ${TARGET_TCP}`);
  });
})();
