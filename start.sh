#!/bin/sh
set -e

BACKEND="${TARGET_TCP:-127.0.0.1:25565}"
WS_PORT="${PORT:-10000}"

# 1. Configura o Velocity
cat <<EOF > /proxy/velocity.toml
config-version = "2.7"
bind = "0.0.0.0:${WS_PORT}"
motd = "${SERVER_MOTD_1:-&aServidor Eaglercraft}"
show-max-players = ${MAX_PLAYERS:-20}
online-mode = false
force-key-authentication = false
prevent-client-proxy-connections = false
player-info-forwarding-mode = "none"
forwarding-secret-file = "forwarding.secret"
announce-forge = false

[servers]
lobby = "${BACKEND}"
try = ["lobby"]

[forced-hosts]

[advanced]
connection-timeout = 10000
read-timeout = 30000
ping-passthrough = "ALL"
EOF

echo "eagler-aternos-secret" > /proxy/forwarding.secret

# 2. Cria icone 64x64 valido (PNG RGBA padrao) caso nao exista server-icon.png
if [ ! -f /proxy/server-icon.png ]; then
  python3 -c 'import zlib, struct
w, h = 64, 64
raw = bytearray()
for y in range(h):
    raw.append(0)
    for x in range(w):
        if y < 20:
            raw.extend((68, 189, 50, 255))
        else:
            raw.extend((120, 85, 58, 255))
def chunk(tag, data):
    return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data) & 0xffffffff)
png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack("!IIBBBBB", w, h, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(raw))) + chunk(b"IEND", b"")
open("/proxy/server-icon.png", "wb").write(png)'
fi

# 3. Configura o EaglerXServer (settings.toml e listeners.toml)
mkdir -p /proxy/plugins/eaglerxserver

cat <<EOF > /proxy/plugins/eaglerxserver/settings.toml
server_name = "${SERVER_NAME:-Servidor Eaglercraft}"
eagler_login_timeout = 15000
enable_is_eagler_player_property = false
use_modernized_channel_names = true
http_websocket_compression_level = 6
http_websocket_ping_intervention = true

[protocols]
min_minecraft_protocol = 3
max_minecraft_protocol = 340
max_minecraft_protocol_v5 = -1
protocol_legacy_allowed = true
protocol_v3_allowed = true
protocol_v4_allowed = true
protocol_v5_allowed = true
EOF

cat <<EOF > /proxy/plugins/eaglerxserver/listeners.toml
[[listener_list]]
listener_name = "listener0"
inject_address = "0.0.0.0:${WS_PORT}"
allow_motd = true
allow_query = true
show_motd_player_list = true
server_icon = "server-icon.png"
server_motd = ["${SERVER_MOTD_1:-&aServidor Eaglercraft}", "${SERVER_MOTD_2:-&7Conectado via Render}"]

[listener_list.ratelimit]
disable_ratelimit = ["127.0.0.0/8", "::1/128"]
http = { enable = false }
ip = { enable = false }
login = { enable = false }
motd = { enable = false }
query = { enable = false }
EOF

exec java -Xms256M -Xmx340M -XX:+UseG1GC -jar /proxy/velocity.jar
