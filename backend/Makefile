DEV_API_PORT ?= 4003
DEV_UI_PORT ?= 5176

.PHONY: run dev migrate stop logs

run:
	$(MAKE) -C .. start-backend

dev: migrate
	PORT=$(DEV_API_PORT) FRONTEND_ORIGIN=http://127.0.0.1:$(DEV_UI_PORT) npm run dev

migrate:
	npm run db:migrate

stop:
	$(MAKE) -C .. stop-backend

logs:
	$(MAKE) -C .. logs SERVICE=api
