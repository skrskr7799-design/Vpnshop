ARG APPLICATION
FROM ${APPLICATION}
COPY --chmod=0555 probe /usr/local/bin/mzt-research-probe
