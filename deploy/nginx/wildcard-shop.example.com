# OPTIONAL TEMPLATE: one sub-domain per shop (https://<slug>.example.com), see pawn-ts/src/lib/shop-host.ts.
# Only needed if the shop API runs with ERP_APP_URL=https://{slug}.example.com. Otherwise use
# the single-host vhosts (ps.cyberzio.com + psapi.cyberzio.com) and ignore this file.
#
# PLACEHOLDER DOMAIN: replace "example.com" below (and rename this file) with the real shop domain.
# Exact names (www., admin., psapi. ...) always win over the wildcard, so they keep their own vhosts.
#
# How it works: the shop web app and its API are served from the shop's own host. Build the web
# app with a same-origin API so every call carries the shop's host (the API reads the shop slug
# from it):
#   cd pawn-erp && VITE_API_URL=/api/v1 npm run build
# Shop API env: ERP_APP_URL=https://{slug}.example.com and CORS_ORIGIN covering the shop hosts.
# DNS: a wildcard record  *.example.com  A/AAAA -> this server.
#
# Wildcard certificate (Let's Encrypt issues wildcards ONLY with the DNS-01 challenge):
#   Preferred, auto-renewing - a DNS provider plugin, e.g. Cloudflare:
#     sudo apt install python3-certbot-dns-cloudflare
#     # /root/.secrets/cloudflare.ini (chmod 600):  dns_cloudflare_api_token = CHANGE_ME
#     sudo certbot certonly --dns-cloudflare --dns-cloudflare-credentials /root/.secrets/cloudflare.ini \
#       -d 'example.com' -d '*.example.com'
#   Manual (does NOT auto-renew; you add a TXT record every 90 days):
#     sudo certbot certonly --manual --preferred-challenges dns -d 'example.com' -d '*.example.com'
#   Check renewal: sudo certbot renew --dry-run
#
# Install:
#   sudo cp deploy/nginx/conf.d/pawn-erp-ratelimit.conf /etc/nginx/conf.d/     # once
#   sudo cp deploy/nginx/wildcard-shop.example.com /etc/nginx/sites-available/
#   sudo ln -s /etc/nginx/sites-available/wildcard-shop.example.com /etc/nginx/sites-enabled/
#   sudo nginx -t && sudo systemctl reload nginx
server {
    # Shop slugs: lower-case letters, digits, hyphens (same rule as the API).
    # Quoted because the regex contains { }.
    server_name "~^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?\.example\.com$";

    root /var/www/pawn-shop-erp/pawn-erp/dist;
    index index.html;

    client_max_body_size 10M;

    # No includeSubDomains here: set it on the apex domain only once every host is HTTPS.
    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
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

    # Same limits as psapi.cyberzio.com.
    location ~ ^/api/v1/(auth/(login|handoff|me/mpin)|portal/[^/]+/(otp|verify))$ {
        limit_req zone=pe_login burst=10 nodelay;
        proxy_pass http://127.0.0.1:3002;
    }

    # No ^~ on these two: the login/OTP regex above must still be checked for them.
    location /api/v1/portal/ {
        limit_req zone=pe_public burst=30 nodelay;
        proxy_buffering off;
        proxy_pass http://127.0.0.1:3002;
    }

    location /api/v1/auth/ {
        limit_req zone=pe_public burst=60 nodelay;
        proxy_pass http://127.0.0.1:3002;
    }

    location ^~ /api/ {
        proxy_pass http://127.0.0.1:3002;
    }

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

    access_log /var/log/nginx/pawn-erp-shops_access.log;
    error_log  /var/log/nginx/pawn-erp-shops_error.log warn;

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
    server_name ~^[a-z0-9-]+\.example\.com$;
    return 301 https://$host$request_uri;
}
