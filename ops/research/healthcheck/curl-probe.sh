#!/bin/sh
# Curl returns zero for redirects and HTTP errors with no --fail, so test the final status.
status=$(curl --silent --noproxy '*' --location --max-redirs 20 --proto '=http' \
  --proto-redir '=http' --max-time 4 --output /dev/null --write-out '%{http_code}' "$1") || exit 1
case "$status" in 2[0-9][0-9]) exit 0 ;; *) exit 1 ;; esac
