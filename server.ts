import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createCompetitionsRouter } from './server/competitionsRouter.ts';
import { loadCompetitionsDb } from './server/competitionsDb.ts';
import { startServerSheetsLiveSync } from './server/competitionsSheetsBridge.ts';
import { getCoverMimeTypeFromExt, injectCompetitionOgMeta } from './server/competitionsCovers.ts';
import {
  COMPETITION_PREVIEW_SITE_NAME,
  formatCompetitionPreviewTitle,
  getCompetitionSlugAliases,
} from './src/utils/competitionsShared.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function resolveRequestOrigin(req: express.Request): string {
  const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https';
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  const safeHost = /^[a-z0-9.\-:[\]]+$/i.test(rawHost) ? rawHost : '';
  if (safeHost) return `${proto}://${safeHost}`;
  const envUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) return envUrl;
  return `http://localhost:${PORT}`;
}

function buildCompetitionOgHtml(
  req: express.Request,
  rawHtml: string,
  rawSlug: string
): string | null {
  const slug = String(rawSlug || '').trim();
  if (!slug || slug.includes('.') || slug === 'admin' || slug === 'account') {
    return null;
  }
  const db = loadCompetitionsDb();
  const aliases = new Set(getCompetitionSlugAliases(slug).map((a) => a.toLowerCase()));
  aliases.add(slug.toLowerCase());
  const comp = db.competitions.find(
    (c) => c.status === 'published' && aliases.has(c.slug.toLowerCase())
  );
  if (!comp) return null;

  const series = db.series.find((s) => s.id === comp.seriesId);
  const seriesLabel = series?.title ? `${series.title} · ` : '';
  const questionCount = db.questions.filter((q) => q.competitionId === comp.id).length;
  const origin = resolveRequestOrigin(req);
  const encodedSlug = encodeURIComponent(comp.slug);

  let imageUrl: string | null = null;
  let imageMimeType: string | undefined;
  if (comp.coverImageUrl) {
    if (comp.coverImageUrl.startsWith('/api/competitions/covers/')) {
      imageUrl = `${origin}${comp.coverImageUrl}`;
      const ext = path.extname(comp.coverImageUrl).replace('.', '');
      imageMimeType = getCoverMimeTypeFromExt(ext);
    } else if (/^https:\/\//i.test(comp.coverImageUrl)) {
      imageUrl = comp.coverImageUrl;
      const ext = path.extname(comp.coverImageUrl.split('?')[0]).replace('.', '');
      imageMimeType = ext ? getCoverMimeTypeFromExt(ext) : 'image/jpeg';
    }
  }

  const description =
    comp.description?.trim() ||
    `${seriesLabel}الجزء (${comp.partNumber}) (${questionCount} سؤال) - ${COMPETITION_PREVIEW_SITE_NAME}`;

  // Normalize relative favicon path so nested /competitions/:slug loads cleanly
  const normalizedHtml = rawHtml.replace(
    /href=["']\.\/assets\//g,
    'href="/assets/'
  );

  return injectCompetitionOgMeta(normalizedHtml, {
    title: formatCompetitionPreviewTitle({
      title: comp.title,
      seriesTitle: series?.title,
      partNumber: comp.partNumber,
    }),
    description,
    url: `${origin}/competitions/${encodedSlug}`,
    imageUrl,
    imageMimeType,
  });
}

async function startServer() {
  // Ensure competitions database initializes cleanly and starts live Google Sheets sync
  loadCompetitionsDb();
  startServerSheetsLiveSync();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  // Mount Competitions backend API
  app.use('/api/competitions', createCompetitionsRouter());

  // Always serve public assets from root so nested SPA routes like /competitions/matthew-part-1 resolve images cleanly
  const publicAssetsPath = path.resolve(process.cwd(), 'public', 'assets');
  if (fs.existsSync(publicAssetsPath)) {
    app.use('/assets', express.static(publicAssetsPath));
  }

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'disable-hmr-websocket',
          enforce: 'post',
          transform(code, id) {
            if (!id.replace(/\\/g, '/').includes('/vite/dist/client/client.mjs')) {
              return null;
            }
            return {
              code: code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled in middleware mode */'
                )
                .replace(
                  'ws.send(JSON.stringify(data));',
                  'ws?.send(JSON.stringify(data));'
                )
                .replace(
                  'setupForwardConsoleHandler(transport, forwardConsole);',
                  '/* Console forwarding disabled without WebSocket */'
                ),
              map: null,
            };
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Inject dynamic OpenGraph preview tags for published competition links before Vite SPA fallback
    app.get(['/competitions/:slug', '/competition/:slug'], async (req, res, next) => {
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const injected = buildCompetitionOgHtml(req, rawHtml, req.params.slug);
        if (!injected) {
          next();
          return;
        }
        const transformed = await vite.transformIndexHtml(req.originalUrl, injected);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(transformed);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const distAssets = path.resolve(distDir, 'assets');
    if (fs.existsSync(distAssets)) {
      app.use('/assets', express.static(distAssets));
    }
    app.use(express.static(distDir));

    // Inject dynamic OpenGraph preview tags for published competition links in production
    app.get(['/competitions/:slug', '/competition/:slug'], (req, res, next) => {
      try {
        const indexPath = path.resolve(distDir, 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const injected = buildCompetitionOgHtml(req, rawHtml, req.params.slug);
        if (!injected) {
          next();
          return;
        }
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(injected);
      } catch (err) {
        next(err);
      }
    });

    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ ok: false, error: 'المسار غير موجود' });
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
