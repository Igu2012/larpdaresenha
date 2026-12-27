FROM eclipse-temurin:21-jre-alpine

RUN apk add --no-cache curl python3 nodejs npm

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

WORKDIR /proxy
RUN mkdir -p /proxy/plugins

RUN python3 -c 'import urllib.request, json; \
    headers = {"User-Agent": "eaglercraft-aternos-proxy/1.0 (https://github.com/Igu2012/larpdaresenha)"}; \
    req = lambda u: json.loads(urllib.request.urlopen(urllib.request.Request(u, headers=headers)).read()); \
    proj = req("https://fill.papermc.io/v3/projects/velocity"); \
    ver = next((v for v in proj["versions"].get("3.0.0", []) if not v.endswith("-SNAPSHOT")), "3.5.1"); \
    builds = req(f"https://fill.papermc.io/v3/projects/velocity/versions/{ver}/builds"); \
    url = next(b["downloads"]["server:default"]["url"] for b in builds if b.get("downloads", {}).get("server:default")); \
    print("Baixando Velocity:", ver, url); \
    data = urllib.request.urlopen(urllib.request.Request(url, headers=headers)).read(); \
    open("/proxy/velocity.jar", "wb").write(data)'

RUN python3 -c 'import urllib.request, json; \
    headers = {"User-Agent": "eaglercraft-aternos-proxy/1.0 (https://github.com/Igu2012/larpdaresenha)"}; \
    req = urllib.request.Request("https://api.modrinth.com/v2/project/eaglercraftxserver/version?loaders=%5B%22velocity%22%5D", headers=headers); \
    data = json.loads(urllib.request.urlopen(req).read()); \
    url = data[0]["files"][0]["url"]; \
    print("Baixando EaglerXServer:", url); \
    jar = urllib.request.urlopen(urllib.request.Request(url, headers=headers)).read(); \
    open("/proxy/plugins/EaglerXServer.jar", "wb").write(jar)'

WORKDIR /app
COPY bridge.js ./

CMD ["node", "bridge.js"]
