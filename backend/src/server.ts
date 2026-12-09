import { PrismaClient } from '@prisma/client';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { startBackgroundJobs } from './jobs/scheduler';

const prisma = new PrismaClient();
const app = createApp();

const jobs = env.NODE_ENV !== 'test' ? startBackgroundJobs(prisma) : null;

const server = app.listen(env.PORT, () => {
  logger.info(
    {
      port: env.PORT,
      env: env.NODE_ENV,
      orgTimezone: env.ORG_TIMEZONE,
    },
    'GPMS backend server listening',
  );
});

function shutdown(signal: string): void {
  logger.info({ signal }, 'Shutdown signal received, closing HTTP server');
  jobs?.stop();
  server.close(async (err) => {
    await prisma.$disconnect().catch(() => {});
    if (err) {
      logger.error({ err }, 'Error while closing HTTP server');
      process.exit(1);
    }
    logger.info('HTTP server closed cleanly');
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
