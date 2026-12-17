#!/bin/sh
set -e

if [ -z "$TARGET_TCP" ]; then
  echo "[ERRO] A variavel de ambiente TARGET_TCP nao foi definida!"
  echo "Configure TARGET_TCP com o IP:PORTA do seu servidor Aternos (ex: seu-servidor.aternos.me:25565)."
  exit 1
fi

BACKEND="$TARGET_TCP"
WS_PORT="${PORT:-10000}"

echo "[INFO] Configurando proxy na porta ${WS_PORT} -> Backend ${BACKEND}"

# Remove pasta antiga com nome incorreto caso exista
rm -rf /proxy/plugins/EaglercraftXServer

# Faz o Velocity escutar diretamente na porta exposta pelo Render (0.0.0.0:$PORT)
cat <<EOF > /proxy/velocity.toml
config-version = "2.7"
bind = "0.0.0.0:${WS_PORT}"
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

LISTENER_CFG="/proxy/plugins/eaglerxserver/listeners.toml"

# Na primeira inicializacao, deixa o plugin gerar os arquivos .toml oficiais
if [ ! -f "$LISTENER_CFG" ]; then
  echo "[INFO] Gerando configuracoes padrao do EaglerXServer..."
  java -Xms256M -Xmx384M -XX:+UseG1GC -jar /proxy/velocity.jar >/dev/null 2>&1 &
  BOOT_PID=$!
  TRIES=0
  while [ ! -f "$LISTENER_CFG" ] && [ $TRIES -lt 30 ]; do
    sleep 1
    TRIES=$((TRIES + 1))
  done
  kill "$BOOT_PID" 2>/dev/null || true
  wait "$BOOT_PID" 2>/dev/null || true
fi

# Injeta o EaglerXServer exatamente no mesmo endereco/porta do Velocity (0.0.0.0:${WS_PORT})
if [ -f "$LISTENER_CFG" ]; then
  sed -i "s|inject_address = .*|inject_address = \"0.0.0.0:${WS_PORT}\"|g" "$LISTENER_CFG"
  echo "[INFO] inject_address atualizado para 0.0.0.0:${WS_PORT} em $LISTENER_CFG"
else
  echo "[AVISO] Nao foi possivel encontrar $LISTENER_CFG"
fi

echo "[INFO] Iniciando Velocity + EaglerXServer na porta ${WS_PORT}..."
exec java -Xms256M -Xmx384M -XX:+UseG1GC -jar /proxy/velocity.jar
