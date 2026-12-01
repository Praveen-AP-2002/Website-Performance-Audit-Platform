DEV_API_PORT ?= 4003
DEV_UI_PORT ?= 5176

.PHONY: run dev stop

run:
	$(MAKE) -C .. start-frontend

dev:
	VITE_API_BASE_URL=http://127.0.0.1:$(DEV_API_PORT)/api npm run dev -- --port $(DEV_UI_PORT) --strictPort

stop:
	$(MAKE) -C .. stop-frontend
