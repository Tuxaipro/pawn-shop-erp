# Control plane: admin API (admin-api, port 3010) + public landing / signup / sign-in pages.
# admin-api serves the landing/ pages itself, so everything is proxied.
#
# PLACEHOLDER DOMAIN: replace every "www.example.com" / "example.com" below (and rename this
# file) with the real public site name before installing. Then set in admin-api/.env:
#   PUBLIC_SITE_URL=https://www.example.com   CORS_ORIGINS=https://admin.example.com,https://www.example.com
#
# Install:
#   sudo cp deploy/nginx/conf.d/pawn-erp-ratelimit.conf /etc/nginx/conf.d/     # once
#   sudo cp deploy/nginx/www.example.com /etc/nginx/sites-available/
#   sudo ln -s /etc/nginx/sites-available/www.example.com /etc/nginx/sites-enabled/
#   sudo certbot certonly --nginx -d example.com -d www.example.com   # before nginx -t (cert files must exist)
#   sudo nginx -t && sudo systemctl reload nginx
server {
    server_name example.com www.example.com;

    client_max_body_size 10M;

    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
    # SAMEORIGIN, not DENY: the landing pages are HTML. Change to DENY if nothing frames them.
    add_header X-Frame-Options SAMEORIGIN always;

    # The Node apps set these headers too; hide theirs so each header is sent once (nginx wins).
    proxy_hide_header Strict-Transport-Security;
    proxy_hide_header X-Content-Type-Options;
    proxy_hide_header X-Frame-Options;
    proxy_hide_header Referrer-Policy;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 300;

    # Signup OTP, shop sign-in hand-off, admin login / TOTP / MPIN: strict limit.
    location ~ ^/v1/(public/(signup/otp|signin)|admin/auth/(login|login/totp|totp/enable|mpin))$ {
        limit_req zone=pe_login burst=10 nodelay;
        proxy_pass http://127.0.0.1:3010;
    }

    # Other public endpoints (plans, demo/contact forms, signup, quote, payment status).
    location /v1/public/ {
        limit_req zone=pe_public burst=30 nodelay;
        proxy_pass http://127.0.0.1:3010;
    }

    location /v1/admin/auth/ {
        limit_req zone=pe_public burst=30 nodelay;
        proxy_pass http://127.0.0.1:3010;
    }

    # Optional: if the admin panel always uses its own host (admin.example.com), hide the
    # admin API from the public site:
    # location /v1/admin/ { return 404; }

    # Webhooks (payment gateway), /v1/erp (shop API -> control plane, signed), receipts, health,
    # landing pages. Not rate limited: gateways retry in bursts.
    location / {
        proxy_pass http://127.0.0.1:3010;
    }

    location ~ /\.(?!well-known).* {
        deny all;
    }

    access_log /var/log/nginx/pawn-admin-api_access.log;
    error_log  /var/log/nginx/pawn-admin-api_error.log warn;

    listen [::]:443 ssl;
    listen 443 ssl;
    ssl_certificate /etc/letsencrypt/live/example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/example.com/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;
}

server {
    listen 80;
    listen [::]:80;
    server_name example.com www.example.com;
    return 301 https://$host$request_uri;
}
