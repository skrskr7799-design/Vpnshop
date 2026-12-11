#!/bin/sh
set -eu
case "${EDGE_HOST:-}" in ''|*[!a-zA-Z0-9.-]*) exit 64;; esac
case "${EDGE_SCOPE:-legacy}" in
    gateway)
        case "${EDGE_PUBLIC_HOST:-}" in ''|*[!a-z0-9.:-]*) exit 64;; esac
        case "${EDGE_GATEWAY_PEER:-}" in ''|*[!0-9a-fA-F.:]*) exit 64;; esac
        envsubst '${EDGE_HOST} ${EDGE_PUBLIC_HOST} ${EDGE_GATEWAY_PEER}' < /etc/nginx/gateway.conf > /tmp/mzt-edge.conf
        ;;
    public|legacy)
        EDGE_UPSTREAM_SCHEME=${EDGE_UPSTREAM_SCHEME:-http}
        EDGE_HOST_HEADER='$http_host'
        EDGE_FORWARDED_HOST='$http_host'
        export EDGE_UPSTREAM_SCHEME EDGE_HOST_HEADER EDGE_FORWARDED_HOST
        : > /tmp/mzt-ingress-http.conf
        : > /tmp/mzt-ingress-guard.conf
        case "${EDGE_INGRESS_MODE:-direct}" in
            direct|external-https)
                cat > /tmp/mzt-listen-default.conf <<'CONF'
listen 8443 ssl default_server;
ssl_reject_handshake on;
CONF
                cat > /tmp/mzt-listen.conf <<'CONF'
listen 8443 ssl;
ssl_protocols TLSv1.2 TLSv1.3;
ssl_certificate /run/secrets/edge_cert;
ssl_certificate_key /run/secrets/edge_key;
ssl_session_tickets off;
CONF
                printf 'if ($ssl_server_name != %s) { return 421; }\n' "$EDGE_HOST" > /tmp/mzt-ingress-guard.conf
                ;;
            external-http)
                printf 'listen 8080 default_server;\nreturn 421;\n' > /tmp/mzt-listen-default.conf
                printf 'listen 8080;\n' > /tmp/mzt-listen.conf
                ;;
            *) exit 64;;
        esac
        if [ "${EDGE_INGRESS_MODE:-direct}" != direct ]; then
            case "${EDGE_INGRESS_AUTHORITY:-}" in ''|*[!a-zA-Z0-9.:-]*) exit 64;; esac
            [ "${EDGE_INGRESS_AUTHORITY%%:*}" = "$EDGE_HOST" ] || exit 64
            case "${EDGE_TRUSTED_PROXIES:-}" in ''|,*|*,|*,,*) exit 64;; esac
            {
                # Evaluate the socket peer, even after Real IP has replaced remote_addr.
                printf 'geo $realip_remote_addr $mzt_trusted_peer {\n    default 0;\n'
                oldifs=$IFS; IFS=,
                set -f
                for peer in $EDGE_TRUSTED_PROXIES; do
                    case "$peer" in ''|*[!0-9a-fA-F.:/]*|*/0|0.0.0.0|::) exit 64;; esac
                    printf '    %s 1;\n' "$peer"
                done
                IFS=$oldifs
                printf '}\n'
                cat <<'CONF'
# Invalid literals map to the IPv4 broadcast sentinel. Validate the original
# value independently so a legitimate client can equal the socket peer.
geo $http_x_forwarded_for $mzt_valid_client {
    default 0;
    0.0.0.0/1 1;
    128.0.0.0/1 1;
    255.255.255.254/31 0;
    ::/1 1;
    8000::/1 1;
}
map $http_x_forwarded_for $mzt_single_client {
    default 0;
    ~^[0-9.]+$ 1;
    ~^[0-9A-Fa-f:]+$ 1;
    "~^::[fF]{4}:[0-9.]+$" 1;
}
# Record a rejected socket source only. Never record the claimed client, headers or URL.
log_format mzt_ingress_peer escape=json '{"service":"edge","event":"untrusted-ingress-peer","peer":"$realip_remote_addr"}';
map $mzt_trusted_peer $mzt_log_rejected_peer {
    0 1;
    default 0;
}
CONF
            } > /tmp/mzt-ingress-http.conf
            {
                printf 'if ($http_host != %s) { return 421; }\n' "$EDGE_INGRESS_AUTHORITY"
                printf '%s\n' 'real_ip_header X-Forwarded-For;' 'real_ip_recursive off;'
                oldifs=$IFS; IFS=,
                for peer in $EDGE_TRUSTED_PROXIES; do printf 'set_real_ip_from %s;\n' "$peer"; done
                IFS=$oldifs
                cat <<'CONF'
access_log /dev/stdout safe;
access_log /dev/stdout mzt_ingress_peer if=$mzt_log_rejected_peer;
if ($mzt_trusted_peer = 0) { return 403; }
if ($http_x_forwarded_proto != https) { return 403; }
if ($mzt_single_client = 0) { return 403; }
if ($mzt_valid_client = 0) { return 403; }
CONF
            } >> /tmp/mzt-ingress-guard.conf
            EDGE_HOST_HEADER=$EDGE_INGRESS_AUTHORITY
            EDGE_FORWARDED_HOST=$EDGE_INGRESS_AUTHORITY
        fi
        : > /tmp/mzt-upstream.conf
        : > /tmp/mzt-acl.conf
        case "${EDGE_SCOPE:-legacy}:${EDGE_STATIC:-}:${EDGE_UPSTREAM_SCHEME}" in
            public:web:8080:http|public:web:8080:https)
                app=$(printf '%s\n' "${EDGE_APP:-}" | grep -Ex '([a-zA-Z0-9.-]+|\[[a-fA-F0-9:]+\]):[0-9]{1,5}') || exit 64
                [ "$app" = "$EDGE_APP" ] || exit 64
                cat /etc/nginx/public-routes.conf > /tmp/mzt-routes.conf
                ;;
            legacy:web:8080:http|legacy:admin:8080:http)
                case "$EDGE_STATIC:$EDGE_APP" in web:8080:public-api:3000|admin:8080:admin-api:3001) ;; *) exit 64;; esac
                cat > /tmp/mzt-routes.conf <<'CONF'
location /webhooks/ {
    client_max_body_size 16k;
    proxy_pass $app$request_uri;
}
location /api/ { proxy_pass $app$request_uri; }
CONF
                ;;
            *) exit 64;;
        esac
        EDGE_BROWSER_PWA="'self'"
        if [ "$EDGE_STATIC" = admin:8080 ]; then
            EDGE_BROWSER_PWA="'none'"
            case "${EDGE_ADMIN_MODE:-private}" in private|public|local) ;; *) exit 64;; esac
            if [ "${EDGE_ADMIN_MODE:-private}:${EDGE_ADMIN_CIDRS:-}" != public:internet ]; then
                case "${EDGE_ADMIN_CIDRS:-}" in ''|,*|*,|*,,*) exit 64;; esac
                oldifs=$IFS; IFS=,
                set -f
                for network in $EDGE_ADMIN_CIDRS; do
                    case "$network" in ''|*[!0-9a-fA-F.:/]*|*/0) exit 64;; esac
                    printf 'allow %s;\n' "$network"
                done > /tmp/mzt-acl.conf
                IFS=$oldifs
                printf 'deny all;\n' >> /tmp/mzt-acl.conf
            fi
        fi
        if [ "$EDGE_UPSTREAM_SCHEME" = https ]; then
            case "${EDGE_CORE_HOST:-}" in ''|*[!a-z0-9.-]*) exit 64;; esac
            EDGE_HOST_HEADER=$EDGE_CORE_HOST
            case "${EDGE_PRIVATE_CA:-0}" in
                0) EDGE_CORE_CA=/etc/ssl/certs/ca-certificates.crt;;
                1) EDGE_CORE_CA=/run/secrets/core_gw_ca;;
                *) exit 64;;
            esac
            export EDGE_CORE_CA
            envsubst '${EDGE_CORE_HOST} ${EDGE_CORE_CA}' > /tmp/mzt-upstream.conf <<'CONF'
proxy_ssl_certificate /run/secrets/edge_client_cert;
proxy_ssl_certificate_key /run/secrets/edge_client_key;
proxy_ssl_trusted_certificate ${EDGE_CORE_CA};
proxy_ssl_server_name on;
proxy_ssl_name ${EDGE_CORE_HOST};
proxy_ssl_verify on;
proxy_ssl_verify_depth 3;
CONF
        fi
        export EDGE_BROWSER_PWA
        envsubst '${EDGE_HOST} ${EDGE_APP} ${EDGE_STATIC} ${EDGE_UPSTREAM_SCHEME} ${EDGE_HOST_HEADER} ${EDGE_FORWARDED_HOST} ${EDGE_BROWSER_PWA}' < /etc/nginx/edge.conf > /tmp/mzt-edge.conf
        if [ "${EDGE_INGRESS_MODE:-direct}" != direct ]; then
            envsubst '${EDGE_APP} ${EDGE_STATIC} ${EDGE_UPSTREAM_SCHEME} ${EDGE_HOST_HEADER} ${EDGE_FORWARDED_HOST}' >> /tmp/mzt-edge.conf <<'CONF'
server {
    listen 127.0.0.1:8082;
    access_log off;
    resolver 127.0.0.11 valid=10s ipv6=off;
    set $static ${EDGE_STATIC};
    location = / { proxy_pass http://$static/; }
    location / { return 404; }
CONF
            if [ "$EDGE_STATIC" = web:8080 ]; then
                envsubst '${EDGE_APP} ${EDGE_UPSTREAM_SCHEME} ${EDGE_HOST_HEADER} ${EDGE_FORWARDED_HOST}' >> /tmp/mzt-edge.conf <<'CONF'
    location = /api/ready {
        set $app ${EDGE_UPSTREAM_SCHEME}://${EDGE_APP};
        include /tmp/mzt-upstream.conf;
        proxy_set_header Host ${EDGE_HOST_HEADER};
        proxy_set_header X-Forwarded-Host ${EDGE_FORWARDED_HOST};
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For 127.0.0.1;
        proxy_set_header X-MZT-Edge-Client-IP 127.0.0.1;
        proxy_set_header Forwarded "";
        proxy_pass $app/api/ready;
    }
CONF
            fi
            printf '}\n' >> /tmp/mzt-edge.conf
        fi
        ;;
    *) exit 64;;
esac
sed 's@/etc/nginx/conf.d/\*.conf@/tmp/mzt-edge.conf@' /etc/nginx/nginx.conf > /tmp/mzt-nginx.conf
nginx -t -c /tmp/mzt-nginx.conf
exec nginx -c /tmp/mzt-nginx.conf -g 'daemon off;'
