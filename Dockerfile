FROM eclipse-temurin:21-jre-alpine

RUN apk add --no-cache curl jq

WORKDIR /proxy
RUN mkdir -p /proxy/plugins

# Baixa automaticamente a build mais recente do Velocity via API oficial do PaperMC
RUN BASE_URL="https://api.papermc.io/v2/projects/velocity" && \
    VERSION=$(curl -fsSL "$BASE_URL" | jq -r '.versions[-1]') && \
    LATEST_BUILD=$(curl -fsSL "$BASE_URL/versions/$VERSION" | jq -r '.builds[-1]') && \
    curl -fsSL -o /proxy/velocity.jar "$BASE_URL/versions/$VERSION/builds/$LATEST_BUILD/downloads/velocity-$VERSION-$LATEST_BUILD.jar"

# Baixa automaticamente a versao mais recente do EaglercraftXServer para Velocity via Modrinth
RUN EAGLER_URL=$(curl -fsSL "https://api.modrinth.com/v2/project/eaglercraftxserver/version?loaders=%5B%22velocity%22%5D" | jq -r '.[0].files[0].url') && \
    curl -fsSL -o /proxy/plugins/EaglerXServer.jar "$EAGLER_URL"

COPY start.sh /proxy/start.sh
RUN chmod +x /proxy/start.sh

CMD ["/proxy/start.sh"]
