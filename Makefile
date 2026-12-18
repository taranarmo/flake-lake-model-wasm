.PHONY: all build site jupyterlite clean serve deps lock test

all: build site test

deps:
	uv sync

lock:
	uv lock

build:
	bash ./build.sh

jupyterlite:
	bash ./scripts/build_jupyterlite.sh

site:
	uv run build_site.py

test:
	bash ./scripts/check_model_pin.sh
	node --test tests/*.test.js
	uv run python -m unittest discover -s tests -p "test_*.py" -v

clean:
	rm -rf _site _jupyterlite result

serve: site
	uv run python scripts/serve.py _site 8000
