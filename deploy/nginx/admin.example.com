# Admin panel (admin-web static build). /v1 is proxied to the admin API on the same host, so
# the panel is built with the default VITE_ADMIN_API_URL=/v1 and needs no CORS.
#   cd admin-web && npm ci && npm run build      -> /var/www/pawn-shop-erp/admin-web/dist
#
# PLACEHOLDER DOMAIN: replace every "admin.example.com" below (and rename this file) with the
# real admin host, and set ADMIN_APP_URL=https://admin.example.com in admin-api/.env.
# Consider restricting this host to office / VPN IPs (allow ...; deny all;).
#
# Install:
#   sudo cp deploy/nginx/conf.d/pawn-erp-ratelimit.conf /etc/nginx/conf.d/     # once
#   sudo cp deploy/nginx/admin.example.com /etc/nginx/sites-available/
#   sudo ln -s /etc/nginx/sites-available/admin.example.com /etc/nginx/sites-enabled/
#   sudo certbot certonly --nginx -d admin.example.com
#   sudo nginx -t && sudo systemctl reload nginx
server {
    server_name admin.example.com;

    root /var/www/pawn-shop-erp/admin-web/dist;
    index index.html;

    client_max_body_size 10M;

    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
    add_header X-Frame-Options DENY always;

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

    # Admin login / TOTP / MPIN: strict limit.
    location ~ ^/v1/admin/auth/(login|login/totp|totp/enable|mpin)$ {
        limit_req zone=pe_login burst=10 nodelay;
        proxy_pass http://127.0.0.1:3010;
    }

    location /v1/admin/auth/ {
        limit_req zone=pe_public burst=30 nodelay;
        proxy_pass http://127.0.0.1:3010;
    }

    # ^~ keeps API paths away from the static-file regex below.
    location ^~ /v1/ {
        proxy_pass http://127.0.0.1:3010;
    }

    # SPA fallback: client-side routes load index.html.
    location / {
        try_files $uri $uri/ /index.html;
    }

    location ~ /\.(?!well-known).* {
        deny all;
    }

    location ~* \.(?:css|js|jpg|jpeg|gif|png|svg|ico|webp|woff2?|ttf|eot)$ {
        expires 30d;
        access_log off;
        add_header Cache-Control "public, max-age=2592000";
        add_header Strict-Transport-Security "max-age=31536000" always;
        add_header X-Content-Type-Options nosniff always;
        try_files $uri =404;
    }

    access_log /var/log/nginx/pawn-admin-web_access.log;
    error_log  /var/log/nginx/pawn-admin-web_error.log warn;

    listen [::]:443 ssl;
    listen 443 ssl;
    ssl_certificate /etc/letsencrypt/live/admin.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/admin.example.com/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;
}

server {
    listen 80;
    listen [::]:80;
    server_name admin.example.com;
    return 301 https://$host$request_uri;
}
