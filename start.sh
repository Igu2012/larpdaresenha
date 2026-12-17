#!/bin/sh
set -e

if [ -z "$TARGET_TCP" ]; then
  echo "[ERRO] A variavel de ambiente TARGET_TCP nao foi definida!"
  echo "Configure TARGET_TCP com o IP:PORTA do seu servidor Aternos (ex: 123.45.67.89:54321)."
  exit 1
fi

BACKEND="$TARGET_TCP"
WS_PORT="${PORT:-10000}"

echo "[INFO] Iniciando proxy Eaglercraft na porta WebSocket ${WS_PORT} -> Backend ${BACKEND}"

cat <<EOF > /proxy/velocity.toml
config-version = "2.7"
bind = "0.0.0.0:25577"
motd = "Servidor Eaglercraft"
show-max-players = 100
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
EOF

echo "segredo123" > /proxy/forwarding.secret

mkdir -p /proxy/plugins/EaglercraftXServer
cat <<EOF > /proxy/plugins/EaglercraftXServer/listeners.yml
listener_01:
  address: 0.0.0.0:${WS_PORT}
  max_players: 100
  tab_list:
    show_ping: true
  motd:
    - "&aServidor Eaglercraft"
    - "&7Conectado ao Aternos"
  ratelimit:
    enable: false
EOF

exec java -Xms256M -Xmx384M -XX:+UseG1GC -jar /proxy/velocity.jar
