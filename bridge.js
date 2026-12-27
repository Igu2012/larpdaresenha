const http = require('http');
const net = require('net');
const dns = require('dns').promises;
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn } = require('child_process');
const httpProxy = require('http-proxy');
const WebSocket = require('ws');

const PORT = parseInt(process.env.PORT || '10000', 10);
const VELOCITY_PORT = 25577;
const TARGET_TCP = (process.env.TARGET_TCP || '127.0.0.1:25565').trim();
const PROXY_DIR = '/proxy';
const SERVER_UUID = crypto.randomUUID();

const proxy = httpProxy.createProxyServer({
  ws: false,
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

// Gera buffer RGBA 64x64 padrao caso o servidor ainda nao tenha enviado favicon
function buildDefaultIconRGBA() {
  const buf = Buffer.alloc(64 * 64 * 4);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const i = (y * 64 + x) * 4;
      if (y < 20) {
        buf[i] = 68; buf[i + 1] = 189; buf[i + 2] = 50; buf[i + 3] = 255;
      } else {
        buf[i] = 120; buf[i + 1] = 85; buf[i + 2] = 58; buf[i + 3] = 255;
      }
    }
  }
  return buf;
}

// Decodifica PNG 64x64 (qualquer tipo de cor PNG) em buffer RGBA puro de 16384 bytes para o Eaglercraft
function decodePng64ToRGBA(pngBuffer) {
  try {
    if (!pngBuffer || pngBuffer.length < 33) return null;
    if (pngBuffer.readUInt32BE(0) !== 0x89504e47) return null;

    let pos = 8;
    let width = 0, height = 0, bitDepth = 0, colorType = 0;
    let palette = null;
    let trns = null;
    const idatChunks = [];

    while (pos + 8 <= pngBuffer.length) {
      const len = pngBuffer.readUInt32BE(pos);
      const type = pngBuffer.toString('ascii', pos + 4, pos + 8);
      const data = pngBuffer.slice(pos + 8, pos + 8 + len);
      pos += 12 + len;

      if (type === 'IHDR') {
        width = data.readUInt32BE(0);
        height = data.readUInt32BE(4);
        bitDepth = data[8];
        colorType = data[9];
      } else if (type === 'PLTE') {
        palette = data;
      } else if (type === 'tRNS') {
        trns = data;
      } else if (type === 'IDAT') {
        idatChunks.push(data);
      } else if (type === 'IEND') {
        break;
      }
    }

    if (width !== 64 || height !== 64 || bitDepth !== 8) return null;

    const channelsMap = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
    const bpp = channelsMap[colorType];
    if (!bpp) return null;

    const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
    const stride = width * bpp;
    const raw = Buffer.alloc(height * stride);

    const paeth = (a, b, c) => {
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      if (pa <= pb && pa <= pc) return a;
      if (pb <= pc) return b;
      return c;
    };

    let inPos = 0;
    for (let y = 0; y < height; y++) {
      const filter = inflated[inPos++];
      const rowOut = y * stride;
      const prevOut = (y - 1) * stride;

      for (let x = 0; x < stride; x++) {
        const val = inflated[inPos++];
        const a = x >= bpp ? raw[rowOut + x - bpp] : 0;
        const b = y > 0 ? raw[prevOut + x] : 0;
        const c = (x >= bpp && y > 0) ? raw[prevOut + x - bpp] : 0;

        if (filter === 0) raw[rowOut + x] = val;
        else if (filter === 1) raw[rowOut + x] = (val + a) & 0xff;
        else if (filter === 2) raw[rowOut + x] = (val + b) & 0xff;
        else if (filter === 3) raw[rowOut + x] = (val + ((a + b) >> 1)) & 0xff;
        else if (filter === 4) raw[rowOut + x] = (val + paeth(a, b, c)) & 0xff;
      }
    }

    const rgba = Buffer.alloc(64 * 64 * 4);
    for (let i = 0; i < 64 * 64; i++) {
      const src = i * bpp;
      const dst = i * 4;
      if (colorType === 6) {
        rgba[dst] = raw[src]; rgba[dst + 1] = raw[src + 1]; rgba[dst + 2] = raw[src + 2]; rgba[dst + 3] = raw[src + 3];
      } else if (colorType === 2) {
        rgba[dst] = raw[src]; rgba[dst + 1] = raw[src + 1]; rgba[dst + 2] = raw[src + 2]; rgba[dst + 3] = 255;
      } else if (colorType === 3 && palette) {
        const idx = raw[src];
        rgba[dst] = palette[idx * 3] || 0;
        rgba[dst + 1] = palette[idx * 3 + 1] || 0;
        rgba[dst + 2] = palette[idx * 3 + 2] || 0;
        rgba[dst + 3] = (trns && idx < trns.length) ? trns[idx] : 255;
      } else if (colorType === 4) {
        rgba[dst] = raw[src]; rgba[dst + 1] = raw[src]; rgba[dst + 2] = raw[src]; rgba[dst + 3] = raw[src + 1];
      } else if (colorType === 0) {
        rgba[dst] = raw[src]; rgba[dst + 1] = raw[src]; rgba[dst + 2] = raw[src]; rgba[dst + 3] = 255;
      }
    }
    return rgba;
  } catch (_) {
    return null;
  }
}

const DEFAULT_ONLINE_RGBA = buildDefaultIconRGBA();

let currentStatus = {
  online: false,
  playersOnline: 0,
  playersMax: 0,
  playerSample: [],
  motd1: '',
  motd2: '',
  iconRGBA: DEFAULT_ONLINE_RGBA
};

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

          let iconRGBA = DEFAULT_ONLINE_RGBA;
          if (json.favicon && json.favicon.startsWith('data:image/png;base64,')) {
            const pngBuf = Buffer.from(json.favicon.split(',')[1], 'base64');
            const decoded = decodePng64ToRGBA(pngBuf);
            if (decoded) iconRGBA = decoded;
          }

          done({
            online: true,
            playersOnline: json.players && typeof json.players.online === 'number' ? json.players.online : 0,
            playersMax: json.players && typeof json.players.max === 'number' ? json.players.max : 20,
            playerSample: sample,
            motd1: (lines[0] || '&aServidor Online').replace(/"/g, "'"),
            motd2: (lines[1] || '').replace(/"/g, "'"),
            iconRGBA
          });
        } catch (_) {}
      }
    });
  });
}

let velocityProc = null;

function setupAndStartVelocity() {
  fs.mkdirSync(path.join(PROXY_DIR, 'plugins', 'eaglerxserver'), { recursive: true });

  const velocityToml = `config-version = "2.7"
bind = "127.0.0.1:${VELOCITY_PORT}"
motd = "Eaglercraft Proxy"
show-max-players = 100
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

  const settingsToml = `server_name = "Eaglercraft Proxy"
eagler_login_timeout = 15000
enable_is_eagler_player_property = false
use_modernized_channel_names = true
http_websocket_compression_level = 6
http_websocket_ping_intervention = true
protocol_v4_defrag_send_delay = 0

[protocols]
min_minecraft_protocol = 3
max_minecraft_protocol = 340
max_minecraft_protocol_v5 = -1
protocol_legacy_allowed = true
protocol_v3_allowed = true
protocol_v4_allowed = true
protocol_v5_allowed = true

[skin_service]
download_vanilla_skins_to_clients = false
valid_skin_download_urls = []

[update_service]
enable_update_system = false
download_latest_certs = false
download_certs_from = []
`;
  fs.writeFileSync(path.join(PROXY_DIR, 'plugins', 'eaglerxserver', 'settings.toml'), settingsToml);

  const listenersToml = `[[listener_list]]
listener_name = "listener0"
inject_address = "127.0.0.1:${VELOCITY_PORT}"
allow_motd = true
allow_query = true
show_motd_player_list = true
server_motd = ["&aServidor Eaglercraft", "&7Conectado ao Aternos"]

[listener_list.ratelimit]
disable_ratelimit = ["127.0.0.0/8", "::1/128"]
http = { enable = false }
ip = { enable = false }
login = { enable = false }
motd = { enable = false }
query = { enable = false }
`;
  fs.writeFileSync(path.join(PROXY_DIR, 'plugins', 'eaglerxserver', 'listeners.toml'), listenersToml);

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

let lastLogKey = '';

// Atualiza o cache do status (Online com dados reais ou Offline nativo) a cada 10 segundos
async function syncServerMetadata() {
  const status = await fetchServerStatus();
  if (status) {
    currentStatus = status;
    const key = `ON:${status.playersOnline}/${status.playersMax}:${status.motd1}`;
    if (key !== lastLogKey) {
      console.log(`[Sync] ONLINE (${status.playersOnline}/${status.playersMax}): ${status.motd1}`);
      lastLogKey = key;
    }
  } else {
    currentStatus = {
      online: false,
      playersOnline: 0,
      playersMax: 0,
      playerSample: [],
      motd1: '',
      motd2: '',
      iconRGBA: DEFAULT_ONLINE_RGBA
    };
    if (lastLogKey !== 'OFF') {
      console.log('[Sync] OFFLINE: Servidor Aternos desligado (exibindo Offline padrao do Minecraft).');
      lastLogKey = 'OFF';
    }
  }
  setupAndStartVelocity();
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      status: 'ok',
      target: TARGET_TCP,
      minecraftOnline: currentStatus.online,
      players: `${currentStatus.playersOnline}/${currentStatus.playersMax}`
    }));
  }
  proxy.web(req, res, {
    target: `http://127.0.0.1:${VELOCITY_PORT}`
  });
});

// Intercepta WebSockets:
// - Se o Aternos estiver ONLINE, responde "Accept: MOTD" com os dados reais (icone + MOTD + players online/max)
// - Se o Aternos estiver OFFLINE, fecha a conexao sem responder MOTD para o Eaglercraft exibir o visual Offline nativo
const wss = new WebSocket.Server({ noServer: true });

wss.on('connection', (clientWs) => {
  let upstreamWs = null;
  const pendingMessages = [];

  clientWs.on('message', (data, isBinary) => {
    if (!isBinary && data.toString() === 'Accept: MOTD') {
      if (!currentStatus.online) {
        try { clientWs.close(1000); } catch (_) {}
        return;
      }

      const cleanName = currentStatus.motd1.replace(/&[0-9a-fk-or]/gi, '').trim() || 'Servidor Minecraft';
      const motdPayload = {
        name: cleanName,
        brand: 'lax1dude',
        vers: 'EaglerXServer/1.1.1',
        cracked: true,
        time: Date.now(),
        uuid: SERVER_UUID,
        type: 'motd',
        data: {
          cache: true,
          motd: [currentStatus.motd1, currentStatus.motd2],
          icon: true,
          online: currentStatus.playersOnline,
          max: currentStatus.playersMax,
          players: currentStatus.playerSample
        }
      };

      try {
        clientWs.send(JSON.stringify(motdPayload), { binary: false });
        clientWs.send(currentStatus.iconRGBA, { binary: true });
      } catch (_) {}
      setTimeout(() => {
        try { clientWs.close(1000); } catch (_) {}
      }, 100);
      return;
    }

    // Conexao real de jogo: abre ponte WebSocket direta para o Velocity (127.0.0.1:25577)
    if (!upstreamWs) {
      upstreamWs = new WebSocket(`ws://127.0.0.1:${VELOCITY_PORT}`);

      upstreamWs.on('open', () => {
        while (pendingMessages.length > 0) {
          const item = pendingMessages.shift();
          upstreamWs.send(item.data, { binary: item.isBinary });
        }
      });

      upstreamWs.on('message', (upData, upIsBinary) => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(upData, { binary: upIsBinary });
        }
      });

      upstreamWs.on('close', (code) => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.close(code && code >= 1000 && code <= 4999 ? code : 1000);
        }
      });

      upstreamWs.on('error', () => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.close(1011);
        }
      });
    }

    if (upstreamWs.readyState === WebSocket.OPEN) {
      upstreamWs.send(data, { binary: isBinary });
    } else if (upstreamWs.readyState === WebSocket.CONNECTING) {
      pendingMessages.push({ data, isBinary });
    }
  });

  clientWs.on('close', () => {
    if (upstreamWs && upstreamWs.readyState === WebSocket.OPEN) {
      upstreamWs.close();
    }
  });

  clientWs.on('error', () => {
    if (upstreamWs && upstreamWs.readyState === WebSocket.OPEN) {
      upstreamWs.close();
    }
  });
});

server.on('upgrade', (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

(async () => {
  await syncServerMetadata();
  setInterval(syncServerMetadata, 10000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Bridge] Rodando na porta ${PORT} -> encaminhando WSS para ${TARGET_TCP}`);
  });
})();
