FROM redis:8.0.6-bookworm@sha256:ae471bdc20de180beed36e347d170ec0bdf8faa327959ea1f24692f22b05b955 AS broker
FROM postgres:17.12-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv libgomp1 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=broker /usr/local/bin/redis-server /usr/local/bin/redis-server
COPY requirements.txt /experiment/requirements.txt
RUN python3 -m venv /experiment/venv \
    && /experiment/venv/bin/pip install --no-cache-dir -r /experiment/requirements.txt
COPY lab.py summary.py /experiment/
USER postgres
ENTRYPOINT ["/experiment/venv/bin/python", "/experiment/lab.py"]
