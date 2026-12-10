# Shop API (pawn-ts, port 3002).
# Needs the shared rate-limit zones: deploy/nginx/conf.d/pawn-erp-ratelimit.conf -> /etc/nginx/conf.d/
server {
    server_name psapi.cyberzio.com;

    client_max_body_size 10M;

    # Security headers (inherited by every location below that has no add_header of its own).
    # HSTS without includeSubDomains: other *.cyberzio.com hosts may not all be on HTTPS.
    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
    add_header X-Frame-Options DENY always;

    # The Node apps set these headers too; hide theirs so each header is sent once (nginx wins).
    proxy_hide_header Strict-Transport-Security;
    proxy_hide_header X-Content-Type-Options;
    proxy_hide_header X-Frame-Options;
    proxy_hide_header Referrer-Policy;

    # Proxy settings shared by all locations.
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 300;

    # Sign-in, MPIN change and customer-portal OTP send/verify: strict limit.
    location ~ ^/api/v1/(auth/(login|handoff|me/mpin)|portal/[^/]+/(otp|verify))$ {
        limit_req zone=pe_login burst=10 nodelay;
        proxy_pass http://127.0.0.1:3002;
    }

    # Rest of the customer portal (unauthenticated entry + SSE events stream).
    location /api/v1/portal/ {
        limit_req zone=pe_public burst=30 nodelay;
        proxy_buffering off;
        proxy_pass http://127.0.0.1:3002;
    }

    # Other staff /auth endpoints (me, roles, users).
    location /api/v1/auth/ {
        limit_req zone=pe_public burst=60 nodelay;
        proxy_pass http://127.0.0.1:3002;
    }

    location / {
        proxy_pass http://127.0.0.1:3002;
    }

    access_log /var/log/nginx/pawn-erp-api_access.log;
    error_log  /var/log/nginx/pawn-erp-api_error.log warn;

    listen [::]:443 ssl; # managed by Certbot
    listen 443 ssl; # managed by Certbot
    ssl_certificate /etc/letsencrypt/live/ps.cyberzio.com/fullchain.pem; # managed by Certbot
    ssl_certificate_key /etc/letsencrypt/live/ps.cyberzio.com/privkey.pem; # managed by Certbot
    include /etc/letsencrypt/options-ssl-nginx.conf; # managed by Certbot
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem; # managed by Certbot
}

server {
    if ($host = psapi.cyberzio.com) {
        return 301 https://$host$request_uri;
    } # managed by Certbot

    listen 80;
    listen [::]:80;
    server_name psapi.cyberzio.com;
    return 404; # managed by Certbot
}
