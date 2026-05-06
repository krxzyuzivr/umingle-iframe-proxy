const TARGET_URL = process.env.TARGET_URL || 'https://umingle.com';
const PORT = parseInt(process.env.PORT || '3000', 10);
const SERVICE_WORKER_ENABLED = process.env.SERVICE_WORKER !== 'false';
const LOG_LEVEL = process.env.LOG_LEVEL || 'dev';

module.exports = {
  TARGET_URL,
  PORT,
  SERVICE_WORKER_ENABLED,
  LOG_LEVEL,
};
