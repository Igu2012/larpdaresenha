FROM eclipse-temurin:21-jre-alpine

RUN apk add --no-cache curl python3

WORKDIR /proxy
RUN mkdir -p /proxy/plugins

RUN python3 -c 'import urllib.request, json; \
    headers = {"User-Agent": "Mozilla/5.0 (compatible; EaglerProxy/1.0; +https://github.com/Igu2012/larpdaresenha)"}; \
    req = lambda u: json.loads(urllib.request.urlopen(urllib.request.Request(u, headers=headers)).read()); \
    proj = req("https://fill.papermc.io/v3/projects/velocity"); \
    all_vers = [v for group in proj["versions"].values() for v in group]; \
    ver = next(v for v in all_vers if v.startswith("3.")); \
    builds = req(f"https://fill.papermc.io/v3/projects/velocity/versions/{ver}/builds"); \
    url = next(b["downloads"]["server:default"]["url"] for b in builds if b.get("downloads", {}).get("server:default")); \
    print("Baixando Velocity:", ver, url); \
    r = urllib.request.urlopen(urllib.request.Request(url, headers=headers)); \
    open("/proxy/velocity.jar", "wb").write(r.read())'

RUN python3 -c 'import urllib.request, json; \
    headers = {"User-Agent": "Mozilla/5.0 (compatible; EaglerProxy/1.0; +https://github.com/Igu2012/larpdaresenha)"}; \
    req = urllib.request.Request("https://api.modrinth.com/v2/project/eaglercraftxserver/version?loaders=%5B%22velocity%22%5D", headers=headers); \
    data = json.loads(urllib.request.urlopen(req).read()); \
    url = data[0]["files"][0]["url"]; \
    print("Baixando EaglerXServer:", url); \
    r = urllib.request.urlopen(urllib.request.Request(url, headers=headers)); \
    open("/proxy/plugins/EaglerXServer.jar", "wb").write(r.read())'

COPY start.sh /proxy/start.sh
RUN chmod +x /proxy/start.sh

CMD ["/proxy/start.sh"]
