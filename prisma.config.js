const dotenv = require('dotenv');
const { defineConfig, env } = require('prisma/config');

dotenv.config({ path: 'server/.env' });

module.exports = defineConfig({
  schema: 'server/prisma/schema.prisma',
  migrations: {
    path: 'server/prisma/migrations',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
