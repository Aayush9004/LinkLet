import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { MongoClient, MongoServerError } from 'mongodb';
import { configureAccounts } from './accounts.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const publicOrigin = new URL(process.env.PUBLIC_ORIGIN ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${port}`);
if (!['http:', 'https:'].includes(publicOrigin.protocol)) {
  throw new Error('PUBLIC_ORIGIN must use HTTP or HTTPS.');
}

const mongo = new MongoClient(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017', {
  serverSelectionTimeoutMS: 5000,
});
const db = mongo.db(process.env.MONGODB_DATABASE ?? 'linklet');
const links = db.collection('links');
const app = express();
const server = createServer(app);
const validCode = /^[A-Za-z0-9_-]{8}$/;
const maxClickLimit = 1_000_000_000;

app.disable('x-powered-by');
app.use('/api', express.json({ limit: '8kb' }));
app.use(['/api', '/s'], (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const accounts = configureAccounts(app, db, publicOrigin.protocol === 'https:');

function linkResponse({ code, url, clicks, createdAt, lastClickedAt, clickLimit }) {
  return { code, url, clicks, createdAt, lastClickedAt: lastClickedAt ?? null,
    clickLimit: clickLimit ?? null,
    shortUrl: new URL(`/s/${code}`, publicOrigin).href };
}

app.get('/api/links', async (req, res) => {
  const user = await accounts.currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to view saved links.' });
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) {
    return res.status(400).json({ error: 'Invalid page.' });
  }
  const pageSize = 20;
  const [dashboard] = await links.aggregate([
    { $match: { ownerId: user._id } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $facet: {
      saved: [{ $skip: (page - 1) * pageSize }, { $limit: pageSize + 1 }],
      totals: [{ $group: { _id: null, links: { $sum: 1 }, clicks: { $sum: '$clicks' } } }],
    } },
  ]).toArray();
  const { saved, totals } = dashboard;
  const { links: totalLinks = 0, clicks: totalClicks = 0 } = totals[0] ?? {};
  res.json({ links: saved.slice(0, pageSize).map(linkResponse),
    hasMore: saved.length > pageSize, totalLinks, totalClicks });
});

app.post('/api/links', async (req, res) => {
  const user = await accounts.currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to create a short link.' });
  const input = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const destination = input.length <= 4096 && URL.canParse(input)
    ? new URL(input)
    : null;
  if (!destination || !['http:', 'https:'].includes(destination.protocol)
      || destination.username || destination.password) {
    return res.status(400).json({ error: 'Enter a full HTTP or HTTPS URL without credentials.' });
  }

  const clickLimit = req.body.clickLimit ?? null;
  if (clickLimit !== null && (!Number.isSafeInteger(clickLimit) || clickLimit < 1 || clickLimit > maxClickLimit)) {
    return res.status(400).json({ error: 'Click limit must be a whole number between 1 and 1,000,000,000.' });
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomBytes(6).toString('base64url');
    const link = { code, url: destination.href, clicks: 0, clickLimit, createdAt: new Date(), ownerId: user._id };
    try {
      await links.insertOne(link);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) continue;
      throw error;
    }
    return res.status(201).json({ ...linkResponse(link), saved: true });
  }

  res.status(503).json({ error: 'Could not generate a short link. Try again.' });
});

app.get('/api/links/:code', async (req, res) => {
  const user = await accounts.currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to view link details.' });
  const { code } = req.params;
  const link = validCode.test(code) && await links.findOne({ code, ownerId: user._id });
  if (!link) return res.status(404).json({ error: 'Short link not found.' });
  res.json(linkResponse(link));
});

app.get('/s/:code', async (req, res) => {
  const { code } = req.params;
  if (!validCode.test(code)) return res.status(404).send('Short link not found.');
  const available = { code, $or: [{ clickLimit: null }, { $expr: { $lt: ['$clicks', '$clickLimit'] } }] };
  const link = req.method === 'HEAD'
    ? await links.findOne(available)
    : await links.findOneAndUpdate(available, { $inc: { clicks: 1 }, $currentDate: { lastClickedAt: true } });
  if (!link) {
    const existing = await links.findOne({ code }, { projection: { _id: 1 } });
    if (existing) return res.status(410).send('This short link has reached its click limit.');
    return res.status(404).send('Short link not found.');
  }
  res.redirect(302, link.url);
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
app.use('/s', (_req, res) => res.status(404).send('Short link not found.'));

try {
  await mongo.connect();
  await links.createIndex({ code: 1 }, { unique: true });
  await links.createIndex({ ownerId: 1, createdAt: -1, _id: -1 });
  await accounts.createIndexes();

  if (process.argv.includes('--dev')) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: fileURLToPath(new URL('../frontend/', import.meta.url)),
      appType: 'mpa',
      server: { middlewareMode: true, hmr: { server } },
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(fileURLToPath(new URL('../frontend/dist/', import.meta.url))));
  }
  app.use((_req, res) => res.status(404).send('Page not found.'));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.status === 413) return res.status(413).json({ error: 'Request is too large.' });
    if (error.status === 400) return res.status(400).json({ error: 'Invalid request.' });
    console.error(error);
    res.status(500).json({ error: 'Something went wrong. Try again.' });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  console.log(`Linklet is listening on http://${host}:${port}`);
} catch (error) {
  console.error('Could not start Linklet:', error.message);
  await mongo.close();
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async () => {
      await mongo.close();
      process.exit(0);
    });
  });
}
