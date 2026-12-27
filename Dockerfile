FROM eclipse-temurin:21-jre-alpine

RUN apk add --no-cache nodejs npm python3

WORKDIR /proxy
RUN mkdir -p /proxy/plugins

RUN python3 -c 'import urllib.request, json; \
    hdr = {"User-Agent": "eagler-aternos-proxy/2.0"}; \
    req = lambda u: json.loads(urllib.request.urlopen(urllib.request.Request(u, headers=hdr)).read()); \
    proj = req("https://fill.papermc.io/v3/projects/velocity"); \
    ver = proj["versions"]["3.0.0"][0]; \
    builds = req(f"https://fill.papermc.io/v3/projects/velocity/versions/{ver}/builds"); \
    url = next(b["downloads"]["server:default"]["url"] for b in builds if b.get("downloads", {}).get("server:default")); \
    data = urllib.request.urlopen(urllib.request.Request(url, headers=hdr)).read(); \
    open("/proxy/velocity.jar", "wb").write(data)'

RUN python3 -c 'import urllib.request, json; \
    hdr = {"User-Agent": "eagler-aternos-proxy/2.0"}; \
    api = "https://api.modrinth.com/v2/project/eaglercraftxserver/version?loaders=%5B%22velocity%22%5D"; \
    versions = json.loads(urllib.request.urlopen(urllib.request.Request(api, headers=hdr)).read()); \
    url = versions[0]["files"][0]["url"]; \
    data = urllib.request.urlopen(urllib.request.Request(url, headers=hdr)).read(); \
    open("/proxy/plugins/EaglerXServer.jar", "wb").write(data)'

WORKDIR /app
COPY package.json ./
RUN npm install --production
COPY bridge.js ./

CMD ["node", "bridge.js"]
