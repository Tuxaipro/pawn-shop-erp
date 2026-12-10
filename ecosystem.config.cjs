// PM2 apps for the SaaS server. Start: pm2 start ecosystem.config.cjs && pm2 save
//
// Log rotation for /var/log/pawn-erp (pick ONE):
//   a) pm2-logrotate (PM2 module):
//        pm2 install pm2-logrotate
//        pm2 set pm2-logrotate:max_size 50M
//        pm2 set pm2-logrotate:retain 14
//        pm2 set pm2-logrotate:compress true
//        pm2 set pm2-logrotate:rotateInterval '0 0 * * *'
//   b) system logrotate: sudo cp deploy/logrotate/pawn-erp /etc/logrotate.d/pawn-erp
module.exports = {
  apps: [
    {
      name: 'pawn-erp-api',
      cwd: '/var/www/pawn-shop-erp/pawn-ts',
      script: 'dist/index.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      env: {
        NODE_ENV: 'production',
      },
      error_file: '/var/log/pawn-erp/api-error.log',
      out_file: '/var/log/pawn-erp/api-out.log',
      merge_logs: true,
      time: true,
    },
    {
      // Background jobs: WhatsApp sending, daily reminders, at-risk scan (pg-boss).
      name: 'pawn-erp-worker',
      cwd: '/var/www/pawn-shop-erp/pawn-ts',
      script: 'dist/worker.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      env: {
        NODE_ENV: 'production',
      },
      error_file: '/var/log/pawn-erp/worker-error.log',
      out_file: '/var/log/pawn-erp/worker-out.log',
      merge_logs: true,
      time: true,
    },
    {
      // Control plane: admin API (port 3010) + landing/signup pages. DB pawn_admin (admin-api/.env).
      // Migrations on deploy: cd admin-api && npm run db:migrate:prod
      name: 'pawn-admin-api',
      cwd: '/var/www/pawn-shop-erp/admin-api',
      script: 'dist/index.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      env: {
        NODE_ENV: 'production',
      },
      error_file: '/var/log/pawn-erp/admin-api-error.log',
      out_file: '/var/log/pawn-erp/admin-api-out.log',
      merge_logs: true,
      time: true,
    },
    {
      // Control-plane background jobs (billing, subscription notices; pg-boss in pawn_admin).
      name: 'pawn-admin-worker',
      cwd: '/var/www/pawn-shop-erp/admin-api',
      script: 'dist/worker.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      env: {
        NODE_ENV: 'production',
      },
      error_file: '/var/log/pawn-erp/admin-worker-error.log',
      out_file: '/var/log/pawn-erp/admin-worker-out.log',
      merge_logs: true,
      time: true,
    },
  ],
};
