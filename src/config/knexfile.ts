import dotenv from 'dotenv';
import type { Knex } from 'knex';

dotenv.config();

const config: Record<string, Knex.Config> = {
  development: {
    client: 'pg',
    connection: process.env.DATABASE_URL || {
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 5432,
      database: process.env.DB_NAME || 'equity_exchange',
      user: process.env.DB_USER || 'user',
      password: process.env.DB_PASSWORD || 'password',
    },
    migrations: {
      directory: '../db/migrations',
      tableName: 'knex_migrations',
    },
    seeds: {
      directory: '../db/seeds',
    },
  },
  production: {
    client: 'pg',
    connection: process.env.DATABASE_URL,
    pool: { min: 2, max: 10 },
    migrations: {
      directory: '../db/migrations',
      tableName: 'knex_migrations',
    },
  },
};

export default config;
