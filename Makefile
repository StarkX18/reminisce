.PHONY: start stop restart build install status

start:
	@if lsof -ti:3333 > /dev/null 2>&1; then \
		echo "Server already running on port 3333"; \
	else \
		node server/server.js & echo $$! > .server.pid; \
		echo "Server started → http://localhost:3333"; \
	fi

stop:
	@if [ -f .server.pid ]; then \
		kill $$(cat .server.pid) 2>/dev/null && rm .server.pid && echo "Server stopped"; \
	else \
		lsof -ti:3333 | xargs kill -9 2>/dev/null && echo "Server stopped" || echo "Server not running"; \
	fi

restart: stop start

build:
	cd frontend && npm run build

install:
	cd frontend && npm install

status:
	@lsof -ti:3333 > /dev/null 2>&1 && echo "Server is running on :3333" || echo "Server is not running"
