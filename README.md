# Proxy Eaglercraft (Bridge + Velocity + EaglerXServer) para Aternos

Este repositório contém uma ponte WebSocket (`wss://`) completa para hospedar no Render, Koyeb ou Railway apontando para um servidor Minecraft no Aternos — com sincronização automática de **ícone, descrição (MOTD), jogadores ativos/capacidade** e sistema **Anti-Sleep** via GitHub Actions.

## Estrutura de Arquivos

- `Dockerfile`: Prepara o ambiente com Java 21 + Node.js e baixa automaticamente o **Velocity** e o **EaglercraftXServer**.
- `package.json`: Dependências do roteador/ponte em Node.js (`http-proxy`).
- `bridge.js`: Resolve o endereço SRV do Aternos, faz o *Server List Ping* real para puxar ícone, MOTD e contagem de jogadores, expõe a rota `/health` e encaminha o tráfego WebSocket para o proxy.
- `.github/workflows/keep-alive.yml`: Workflow do GitHub Actions que envia um ping a cada 5 minutos na rota `/health` para evitar que o plano gratuito do Render entre em hibernação.

## Como usar

1. **Suba os arquivos para o seu repositório no GitHub:**
   - Na raiz: `Dockerfile`, `package.json`, `bridge.js`, `.dockerignore` e `README.md`.
   - Na pasta de workflows: `.github/workflows/keep-alive.yml`.
2. **Crie um Web Service no Render:**
   - Conecte ao seu repositório e selecione o runtime **Docker**.
   - Adicione a variável de ambiente no painel do Render:
     - **Key:** `TARGET_TCP`
     - **Value:** O endereço do seu servidor Aternos (ex.: `seu-servidor.aternos.me:25565` ou `123.45.67.89:54321`)
3. **Ative o Anti-Sleep no GitHub:**
   - Vá em **Settings** > **Secrets and variables** > **Actions** > aba **Variables** > **New repository variable**.
   - **Name:** `RENDER_URL`
   - **Value:** A URL pública do seu serviço no Render (ex.: `https://onrender.com`, sem barra no final).
4. **No Aternos:**
   - Ative a opção **Cracked (Modo Pirata)** nas configurações do servidor.
   - Instale um plugin de autenticação (como **AuthMeReloaded**) para proteger as contas.
   - Caso utilize plugins de compatibilidade de versão (**ViaVersion**, **ViaBackwards**, **ViaRewind**), garanta que estejam atualizados para a versão do seu servidor.
5. **Conecte pelo Eaglercraft:**
   - Pegue a URL pública gerada pela hospedagem (ex.: `https://onrender.com`), troque `https://` por `wss://` (ficando `wss://https://onrender.com`) e adicione na lista de servidores do jogo.
