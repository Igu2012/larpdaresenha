FROM eclipse-temurin:21-jre-alpine

RUN apk add --no-cache curl python3

WORKDIR /proxy
RUN mkdir -p /proxy/plugins

RUN python3 -c 'import urllib.request, json; \
    req = lambda u: json.loads(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "eagler-proxy/1.0"})).read()); \
    proj = req("https://fill.papermc.io/v3/projects/velocity"); \
    ver = list(proj["versions"].values())[-1][-1]; \
    builds = req(f"https://fill.papermc.io/v3/projects/velocity/versions/{ver}/builds"); \
    url = next(b["downloads"]["server:default"]["url"] for b in builds if b.get("downloads", {}).get("server:default")); \
    print("Baixando Velocity:", url); \
    urllib.request.urlretrieve(url, "/proxy/velocity.jar")'

RUN python3 -c 'import urllib.request, json; \
    req = urllib.request.Request("https://api.modrinth.com/v2/project/eaglercraftxserver/version?loaders=%5B%22velocity%22%5D", headers={"User-Agent": "eagler-proxy/1.0"}); \
    data = json.loads(urllib.request.urlopen(req).read()); \
    url = data[0]["files"][0]["url"]; \
    print("Baixando EaglerXServer:", url); \
    urllib.request.urlretrieve(url, "/proxy/plugins/EaglerXServer.jar")'

COPY start.sh /proxy/start.sh
RUN chmod +x /proxy/start.sh

CMD ["/proxy/start.sh"]
