import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { STORAGE_ROOT, ensureStorageDirectories } from './server/config';
import { markInterruptedJobsOnStartup } from './server/db';
import { createApiRouter } from './server/routes/api';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST?.trim() || '0.0.0.0';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

async function startServer() {
  ensureStorageDirectories();
  markInterruptedJobsOnStartup();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use('/api', createApiRouter());

  // Structured JSON error handler for API routes
  app.use(
    '/api',
    (
      err: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('[API Error]', err.message);
      res.status(500).json({ error: err.message || 'Internal server error.' });
    }
  );

  if (IS_PRODUCTION) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
    app.use('*', async (req, res, next) => {
      try {
        const url = req.originalUrl;
        const indexPath = path.resolve(process.cwd(), 'index.html');
        let html = fs.readFileSync(indexPath, 'utf-8');
        html = await vite.transformIndexHtml(url, html);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        next(e);
      }
    });
  }

  app.listen(PORT, HOST, () => {
    const displayHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
    console.log(`Cutline studio ready at http://${displayHost}:${PORT} (bound to ${HOST}:${PORT})`);
    console.log(`Local storage directory: ${STORAGE_ROOT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Cutline server:', err);
  process.exit(1);
});
