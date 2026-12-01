COMPOSE ?= docker compose

STACK := $(COMPOSE) -f docker-compose.yml -f compose.app.yml

.PHONY: help start stop start-frontend stop-frontend start-backend stop-backend restart down status logs config

help:
	@echo "make start          Build and start PostgreSQL, Redis, API, dashboard, and scan worker"
	@echo "make stop           Stop services and keep containers and data"
	@echo "make start-frontend Build and start the dashboard"
	@echo "make stop-frontend  Stop the dashboard"
	@echo "make start-backend  Build and start PostgreSQL, Redis, API, and scan worker"
	@echo "make stop-backend   Stop PostgreSQL, Redis, API, and scan worker"
	@echo "make restart        Build images, then restart services"
	@echo "make down           Remove containers and network, keeping data volumes"
	@echo "make status         Show service status"
	@echo "make logs           Follow service logs (optional SERVICE=api)"
	@echo "make config         Validate the Compose configuration"

start:
	$(STACK) up -d --build --wait

stop:
	$(STACK) stop

start-frontend:
	$(STACK) up -d --build --wait frontend

stop-frontend:
	$(STACK) stop frontend

start-backend:
	$(STACK) up -d --build --wait api worker

stop-backend:
	$(STACK) stop worker api redis postgres

restart:
	$(STACK) build
	$(STACK) stop
	$(STACK) up -d --no-build --wait

down:
	$(STACK) down

status:
	$(STACK) ps -a

logs:
	$(STACK) logs -f $(SERVICE)

config:
	$(STACK) config --quiet
