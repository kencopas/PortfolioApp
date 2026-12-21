# ========================================
# Config
# ========================================

# Environment (default: dev)
ENV ?= dev

# SSH / Server
REMOTE_HOST=home-server
SERVER_REPO_PATH=~/PortfolioApp
SERVER_OS=linux/amd64

# Directories
ENV_DIR=./infra/env
COMPOSE_DIR=./infra/compose
SERVICES_DIR=./services

# Compose File
COMPOSE_FILE=$(COMPOSE_DIR)/docker-compose.$(ENV).yml

# Service Paths
BACKEND_PATH=$(SERVICES_DIR)/backend
FRONTEND_PATH=$(SERVICES_DIR)/frontend
BAKERY_PATH=$(SERVICES_DIR)/bakery
BAKERY_IMAGE ?= ghcr.io/kencopas/portfolio-bakery
NGINX_PATH=./infra/nginx

# Tagging
TAG := $(shell git rev-parse --short HEAD)

# Images (defined in env files)
ENV_PATH=./infra/env/.env.$(ENV)
include $(ENV_PATH)
export

# ========================================
# Local Testing
# ========================================

test:
	docker compose -f $(COMPOSE_FILE) up --build
	docker compose -f $(COMPOSE_FILE) down

delete-volumes:
	docker compose -f $(COMPOSE_FILE) down -v

test-backend:
	docker compose -f $(COMPOSE_FILE) up postgres migrate backend --build
	docker compose -f $(COMPOSE_FILE) down

# ========================================
# Database Administration
# ========================================

psql:
	docker exec -it postgres-$(ENV) psql -U ${POSTGRES_USER} -d ${POSTGRES_DB}

backend-exec:
	docker compose -f $(COMPOSE_FILE) exec backend /bin/bash

# ========================================
# Build + Push
# ========================================

build-push:
	docker buildx build \
		--platform $(SERVER_OS) \
		-t ${BAKERY_IMAGE}:$(TAG) \
		--push $(BAKERY_PATH)

	docker buildx build \
		--platform $(SERVER_OS) \
		-t ${BACKEND_IMAGE}:$(TAG) \
		--push $(BACKEND_PATH)

	docker buildx build \
		--platform $(SERVER_OS) \
		-t ${FRONTEND_IMAGE}:$(TAG) \
		--push $(FRONTEND_PATH)

	docker buildx build \
		--platform $(SERVER_OS) \
		-t ${NGINX_IMAGE}:$(TAG) \
		--push $(NGINX_PATH)

# ========================================
# Deploy
# ========================================

deploy:
	@echo "Deploying $(ENV) with tag $(DEPLOY_TAG)..."
	TAG=$(DEPLOY_TAG) docker compose --progress=plain -f $(COMPOSE_FILE) pull
	TAG=$(DEPLOY_TAG) docker compose --progress=plain -f $(COMPOSE_FILE) up -d --remove-orphans

# Include the private staging services on provisioned hosts. Otherwise
# --remove-orphans would remove the kitchen, database and worker.
STAGE_TAG ?= $(TAG)
stage_files = files=./infra/compose/docker-compose.stage.yml; if test -f "$$HOME/velvet-paw-stage/stage.yml"; then files="$$files -f $$HOME/velvet-paw-stage/stage.yml --env-file $$HOME/velvet-paw-stage/.env"; fi

deploy-stage:
	ssh $(REMOTE_HOST) 'set -e; cd $(SERVER_REPO_PATH); git pull --ff-only origin main; $(stage_files); ENV=stage DEPLOY_TAG=$(STAGE_TAG) make deploy COMPOSE_FILE="$$files"'

# Keep production bakery services in the Compose project on full-stack deploys.
prod_files = files=./infra/compose/docker-compose.prod.yml; if test -f "$$HOME/velvet-paw-prod/prod.yml"; then files="$$files -f $$HOME/velvet-paw-prod/prod.yml --env-file $$HOME/velvet-paw-prod/.env"; fi

deploy-prod:
	ssh $(REMOTE_HOST) 'set -e; cd $(SERVER_REPO_PATH); git pull --ff-only origin main; $(prod_files); ENV=prod DEPLOY_TAG=$(TAG) make deploy COMPOSE_FILE="$$files"'

# Promote a prebuilt release without replacing the portfolio or telemetry.
.PHONY: deploy-bakery-prod
deploy-bakery-prod:
	ssh $(REMOTE_HOST) 'set -e; cd $(SERVER_REPO_PATH); test -f "$$HOME/velvet-paw-prod/prod.yml"; $(prod_files); \
		export TAG=$$(git rev-parse --short HEAD); \
		docker compose --env-file infra/env/.env.prod -f $$files config --quiet; \
		docker exec nginx-prod nginx -t; \
		docker compose --env-file infra/env/.env.prod -f $$files up -d --wait bakery kitchen worker backup; \
		docker exec nginx-prod nginx -s reload'

deploy-env-vars:
	@echo "Removing previous backup and creating new infra/env-backup on server..."
	ssh $(REMOTE_HOST) "cd $(SERVER_REPO_PATH) && rm -rf infra/env-backup && mv infra/env infra/env-backup"

	@echo "Copying local environment files to infra/env on server..."
	scp -r $(ENV_DIR) $(REMOTE_HOST):$(SERVER_REPO_PATH)/infra/

# ========================================
# Maintenance
# ========================================

down:
	docker compose -f $(COMPOSE_FILE) down

stage-down:
	ssh $(REMOTE_HOST) 'set -e; cd $(SERVER_REPO_PATH); $(stage_files); ENV=stage make down COMPOSE_FILE="$$files"'

down-all-local:
	ENV=dev make down
	ENV=stage make down
	ENV=prod make down
