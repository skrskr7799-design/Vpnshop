
# Append to the revision's Dockerfile to measure the deployed JS, Prisma and probe.
FROM postgres:17.12-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7 AS rte06
RUN apt-get update && apt-get install -y --no-install-recommends python3-psycopg libstdc++6 libgomp1 && rm -rf /var/lib/apt/lists/*
COPY --from=application /usr/local/bin/node /usr/local/bin/node
COPY --from=application /usr/local/bin/mzt-probe /usr/local/bin/mzt-probe
COPY --from=application /app /app
COPY apps/api/prisma/migrations /lab/apps/api/prisma/migrations
COPY ops/db/grants.sql /lab/ops/db/grants.sql
WORKDIR /lab
USER postgres
ENTRYPOINT ["python3", "/lab/lab.py"]
