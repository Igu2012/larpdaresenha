FROM eclipse-temurin:21-jre-alpine

RUN apk add --no-cache curl jq

WORKDIR /proxy
RUN mkdir -p /proxy/plugins

# Baixa a build mais recente do Velocity via PaperMC Fill API v3 (com User-Agent exigido pela API)
RUN UA="eaglercraft-aternos-proxy/1.0 (https://github.com)" && \
    VELOCITY_URL=$(curl -fsSL -A "$UA" "https://papermc.io" | jq -r '[.[] | select(.downloads."server:default".url != null)] | .[0].downloads."server:default".url') && \
    if [ -z "$VELOCITY_URL" ] || [ "$VELOCITY_URL" = "null" ]; then \
      LATEST_VER=$(curl -fsSL -A "$UA" "https://papermc.io" | jq -r '.versions | to_entries | .[-1].value[-1]'); \
      VELOCITY_URL=$(curl -fsSL -A "$UA" "https://papermc.io" | jq -r '[.[] | select(.downloads."server:default".url != null)] | .[0].downloads."server:default".url'); \
    fi && \
    echo "Baixando Velocity de: $VELOCITY_URL" && \
    curl -fsSL -A "$UA" -o /proxy/velocity.jar "$VELOCITY_URL"

# Baixa automaticamente a versao mais recente do EaglercraftXServer para Velocity via Modrinth
RUN UA="eaglercraft-aternos-proxy/1.0 (https://github.com)" && \
    EAGLER_URL=$(curl -fsSL -A "$UA" "https://modrinth.com" | jq -r '.[0].files[0].url') && \
    echo "Baixando EaglerXServer de: $EAGLER_URL" && \
    curl -fsSL -A "$UA" -o /proxy/plugins/EaglerXServer.jar "$EAGLER_URL"

COPY start.sh /proxy/start.sh
RUN chmod +x /proxy/start.sh

CMD ["/proxy/start.sh"]
