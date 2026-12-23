import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // Prisma CLI (migrate, studio) needs a direct connection; the app uses the pooled DATABASE_URL.
    // Read loosely so `prisma generate` also works in builds without database settings.
    url: process.env.DATABASE_URL_UNPOOLED,
  },
});
