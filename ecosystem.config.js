module.exports = {
  apps: [{
    name: "bts-delivery-bot",
    script: "dist/index.js",
    cwd: "/srv/apps/bts-delivery-bot",
    exec_mode: "fork",
    instances: 1,
    autorestart: true,
    watch: false,
    max_memory_restart: "500M",
    restart_delay: 5000,
    max_restarts: 10,
    env: {
      NODE_ENV: "production",
    },
    error_file: "/var/log/bts-delivery-bot/pm2-error.log",
    out_file: "/var/log/bts-delivery-bot/pm2-out.log",
    log_file: "/var/log/bts-delivery-bot/pm2-combined.log",
    time: true,
  }]
};
