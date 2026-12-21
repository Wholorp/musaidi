module.exports = {
  apps: [
    {
      name: 'whatsapp-bot',
      script: 'src/index.js',
      cwd: __dirname,
      exec_mode: 'fork',
      autorestart: true,
      exp_backoff_restart_delay: 1000,
      max_memory_restart: '1G',
      kill_timeout: 15000,
      time: true,
      out_file: 'logs/pm2-out.log',
      error_file: 'logs/pm2-error.log',
    },
  ],
};
