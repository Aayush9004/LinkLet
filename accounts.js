import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { MongoServerError } from 'mongodb';

const derive = promisify(scrypt);
const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
const cookieName = 'linklet_session';
const missingUserSalt = randomBytes(16).toString('hex');
const missingUserHash = Buffer.alloc(64);

function sessionId(req) {
  const cookie = req.headers.cookie?.match(/(?:^|;\s*)linklet_session=([A-Za-z0-9_-]{43})(?=;|$)/);
  return cookie ? digest(cookie[1]) : null;
}

function digest(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function configureAccounts(app, db, secure) {
  const users = db.collection('users');
  const sessions = db.collection('sessions');
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure, path: '/' };

  async function currentUser(req) {
    const id = sessionId(req);
    if (!id) return null;
    const session = await sessions.findOne({ _id: id, expiresAt: { $gt: new Date() } });
    return session
      ? users.findOne({ _id: session.userId }, { projection: { email: 1 } })
      : null;
  }

  async function startSession(req, res, user) {
    const token = randomBytes(32).toString('base64url');
    await sessions.insertOne({
      _id: digest(token),
      userId: user._id,
      expiresAt: new Date(Date.now() + sessionLifetime),
    });
    const previous = sessionId(req);
    if (previous) await sessions.deleteOne({ _id: previous });
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionLifetime });
  }

  function credentials(req) {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    return { email, password };
  }

  function validEmail(email) {
    return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  app.post('/api/account/register', async (req, res) => {
    const { email, password } = credentials(req);
    if (!validEmail(email) || password.length < 12 || password.length > 128) {
      return res.status(400).json({ error: 'Enter a valid email and a password of 12 to 128 characters.' });
    }
    const salt = randomBytes(16).toString('hex');
    const passwordHash = (await derive(password, salt, 64)).toString('hex');
    const user = { email, salt, passwordHash };
    try {
      await users.insertOne(user);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        return res.status(409).json({ error: 'An account already uses this email.' });
      }
      throw error;
    }
    await startSession(req, res, user);
    res.status(201).json({ user: { email } });
  });

  app.post('/api/account/login', async (req, res) => {
    const { email, password } = credentials(req);
    if (!validEmail(email) || !password || password.length > 128) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    const user = await users.findOne({ email });
    const supplied = await derive(password, user?.salt ?? missingUserSalt, 64);
    const expected = user ? Buffer.from(user.passwordHash, 'hex') : missingUserHash;
    if (!timingSafeEqual(supplied, expected) || !user) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    await startSession(req, res, user);
    res.json({ user: { email } });
  });

  app.post('/api/account/logout', async (req, res) => {
    if (!req.is('application/json')) return res.status(415).json({ error: 'Send a JSON request.' });
    const id = sessionId(req);
    if (id) await sessions.deleteOne({ _id: id });
    res.clearCookie(cookieName, cookieOptions).json({ user: null });
  });

  app.get('/api/account/session', async (req, res) => {
    const user = await currentUser(req);
    res.json({ user: user ? { email: user.email } : null });
  });

  return {
    currentUser,
    createIndexes: () => Promise.all([
      users.createIndex({ email: 1 }, { unique: true }),
      sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]),
  };
}
