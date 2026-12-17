# Proxy Eaglercraft (Velocity + EaglerXServer) para Aternos

Este repositorio contem tudo pronto para hospedar uma ponte WebSocket (`wss://`) no Render, Koyeb ou Railway apontando para um servidor Minecraft no Aternos.

## Como usar

1. **Suba estes arquivos para a raiz do seu repositorio no GitHub** (`Dockerfile`, `start.sh`, `.dockerignore` e `README.md`).
2. **Crie um Web Service** no Render (ou plataforma de container equivalente) conectado ao seu repositorio, escolhendo o runtime **Docker**.
3. **Configure a variavel de ambiente** no painel da plataforma:
   - **Key:** `TARGET_TCP`
   - **Value:** O IP dinamico e porta do seu servidor Aternos (exemplo: `123.45.67.89:54321`)
4. **No Aternos:**
   - Ative a opcao **Cracked (Modo Pirata)** nas configuracoes do servidor.
   - Instale um plugin de autenticacao (como **AuthMeReloaded**) para proteger as contas.
   - Sempre que reiniciar o Aternos e a porta mudar, atualize o valor de `TARGET_TCP` na hospedagem e reinicie o servico.
5. **Conecte pelo Eaglercraft:**
   - Pegue a URL publica gerada pela hospedagem (ex.: `https://seu-servico.onrender.com`), troque `https://` por `wss://` (ficando `wss://seu-servico.onrender.com`) e adicione na lista de servidores do jogo.
