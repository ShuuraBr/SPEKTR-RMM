# Spektr RMM — Makefile
# Uso: make <target>
# Requisitos: Go 1.21+, Node.js 20+, Docker, Docker Compose

AGENT_VERSION := 2.3.1
AGENT_OUT     := dist/spektr-agent-$(AGENT_VERSION).exe
GO_FLAGS      := -ldflags="-s -w -H=windowsgui \
                  -X main.AgentVersion=$(AGENT_VERSION) \
                  -X main.ServerURL=$(AGENT_SERVER_URL)"

.PHONY: help dev stop build-agent sign-agent \
        backend frontend schema test clean

# ── Help ───────────────────────────────────────────────────────────────────────
help:
	@echo ""
	@echo "  Spektr RMM — comandos disponíveis:"
	@echo ""
	@echo "  Dev local:"
	@echo "    make dev          Sobe todos os serviços (Docker Compose)"
	@echo "    make stop         Para todos os serviços"
	@echo "    make schema       Aplica schema SQL no banco local"
	@echo "    make logs         Mostra logs de todos os containers"
	@echo ""
	@echo "  Build:"
	@echo "    make build-agent  Compila o agente Windows (.exe)"
	@echo "    make sign-agent   Assina o .exe com Microsoft Trusted Signing"
	@echo "    make backend      Compila o backend TypeScript"
	@echo "    make frontend     Build de produção do Next.js"
	@echo ""
	@echo "  Produção:"
	@echo "    make deploy-backend   Deploy do backend na instância EC2/ECS"
	@echo "    make deploy-frontend  Deploy do frontend no Vercel"
	@echo ""

# ── Dev Local ──────────────────────────────────────────────────────────────────
dev:
	@echo "→ Subindo ambiente de desenvolvimento..."
	cp -n .env.example backend/.env 2>/dev/null || true
	cp -n .env.example frontend/.env.local 2>/dev/null || true
	docker compose up -d --build
	@echo ""
	@echo "  ✓ Frontend:  http://localhost:3000"
	@echo "  ✓ API:       http://localhost:3001"
	@echo "  ✓ WebSocket: ws://localhost:3002"
	@echo "  ✓ Adminer:   http://localhost:8080"
	@echo ""

stop:
	docker compose down

logs:
	docker compose logs -f

schema:
	@echo "→ Aplicando schema SQL..."
	docker exec -i spektr-mysql mysql \
		-u spektr_app -pspektr_dev_pass spektr < db/schema.sql
	@echo "  ✓ Schema aplicado"

# ── Agent Build ────────────────────────────────────────────────────────────────
build-agent:
	@echo "→ Compilando agente Windows ($(AGENT_VERSION))..."
	@mkdir -p dist
	cd agent && \
	GOOS=windows GOARCH=amd64 CGO_ENABLED=1 \
	CC=x86_64-w64-mingw32-gcc \
	go build $(GO_FLAGS) -o ../$(AGENT_OUT) .
	@echo "  ✓ Gerado: $(AGENT_OUT)"
	@ls -lh $(AGENT_OUT)

# Build nativo (rode no próprio Windows)
build-agent-native:
	@echo "→ Compilando no Windows nativo..."
	@mkdir -p dist
	cd agent && \
	go build $(GO_FLAGS) -o ../$(AGENT_OUT) .
	@echo "  ✓ Gerado: $(AGENT_OUT)"

sign-agent: build-agent
	@echo "→ Assinando com Microsoft Trusted Signing..."
	az trusted-signing sign \
		--endpoint $(TRUSTED_SIGNING_ENDPOINT) \
		--account-name $(TRUSTED_SIGNING_ACCOUNT_NAME) \
		--certificate-profile-name $(TRUSTED_SIGNING_CERT_PROFILE_NAME) \
		--files $(AGENT_OUT) \
		--file-digest sha256
	@echo "  ✓ Assinado: $(AGENT_OUT)"

# ── Backend ────────────────────────────────────────────────────────────────────
backend:
	@echo "→ Compilando backend TypeScript..."
	cd backend && npm install && npm run build
	@echo "  ✓ Compilado em backend/dist/"

# ── Frontend ───────────────────────────────────────────────────────────────────
frontend:
	@echo "→ Build de produção do Next.js..."
	cd frontend && npm install && npm run build
	@echo "  ✓ Build em frontend/.next/"

# ── Deploy ─────────────────────────────────────────────────────────────────────
deploy-backend: backend
	@echo "→ Deploy do backend..."
	# Ajuste para seu método: rsync + PM2, Docker push, ou AWS ECS
	rsync -avz --exclude node_modules backend/ $(DEPLOY_HOST):~/spektr-backend/
	ssh $(DEPLOY_HOST) "cd ~/spektr-backend && pm2 restart spektr-api spektr-worker"

deploy-frontend: frontend
	@echo "→ Deploy frontend no Vercel..."
	cd frontend && npx vercel --prod

# ── Limpeza ────────────────────────────────────────────────────────────────────
clean:
	rm -rf dist/ backend/dist/ frontend/.next/
	docker compose down -v
