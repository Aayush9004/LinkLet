import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LinkQr } from './LinkQr.jsx';
import { BrandMark, Intro, Features } from './Studio.jsx';
import './style.css';

async function readResponse(response) {
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error ?? 'Something went wrong.');
    error.status = response.status;
    throw error;
  }
  return data;
}

async function sendJson(path, body) {
  return readResponse(await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function clickSummary({ clicks, clickLimit }) {
  if (clickLimit == null) return `${clicks.toLocaleString()} · Unlimited`;
  const remaining = Math.max(0, clickLimit - clicks);
  return `${clicks.toLocaleString()} / ${clickLimit.toLocaleString()} · ${remaining
    ? `${remaining.toLocaleString()} remaining`
    : 'Limit reached'}`;
}

function LinkDashboard() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/links?page=${page}`, { signal: controller.signal })
      .then(readResponse)
      .then(result => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch(failure => {
        if (!controller.signal.aborted) setError(failure.message);
      });
    return () => controller.abort();
  }, [page, revision]);

  function load(nextPage) {
    setData(null);
    setError('');
    if (nextPage === page) setRevision(value => value + 1);
    else setPage(nextPage);
  }

  return (
    <section id="dashboard" className="saved" aria-labelledby="saved-title">
      <div className="section-header">
        <h2 id="saved-title">Link dashboard</h2>
        <button className="refresh" type="button" onClick={() => load(page)}>Refresh</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!error && !data && <p role="status">Loading dashboard…</p>}
      {data && (
        <dl className="dashboard-totals">
          <div><dt>Short links</dt><dd>{data.totalLinks.toLocaleString()}</dd></div>
          <div><dt>Total clicks</dt><dd>{data.totalClicks.toLocaleString()}</dd></div>
        </dl>
      )}
      {data?.links.length === 0 && <p className="empty-state">Your collection is empty. Create a short link to start tracking clicks.</p>}
      {data?.links.length > 0 && (
        <div className="collection">
          <h3>Saved links</h3>
          <ul className="saved-list">
          {data.links.map(saved => (
            <li key={saved.code}>
              <div className="link-heading">
                <strong>{new URL(saved.url).hostname}</strong>
                <span className={saved.clickLimit != null && saved.clicks >= saved.clickLimit ? 'badge ended' : 'badge'}>
                  {saved.clickLimit != null && saved.clicks >= saved.clickLimit ? 'Limit reached' : 'Active'}
                </span>
              </div>
              <a href={saved.shortUrl} target="_blank" rel="noreferrer">{saved.shortUrl}</a>
              <dl className="link-details">
                <div><dt>Destination</dt><dd>{saved.url}</dd></div>
                <div><dt>Clicks</dt><dd>{clickSummary(saved)}</dd></div>
                <div><dt>Created</dt><dd><time dateTime={saved.createdAt}>{dateTime.format(new Date(saved.createdAt))}</time></dd></div>
                <div><dt>Last click</dt><dd>{saved.lastClickedAt
                  ? <time dateTime={saved.lastClickedAt}>{dateTime.format(new Date(saved.lastClickedAt))}</time>
                  : 'No timestamp recorded'}</dd></div>
              </dl>
              <LinkQr link={saved} />
            </li>
          ))}
          </ul>
        </div>
      )}
      {(page > 1 || data?.hasMore) && (
        <nav className="actions" aria-label="Saved links pages">
          <button disabled={page === 1} onClick={() => load(page - 1)}>Previous</button>
          <button disabled={!data?.hasMore} onClick={() => load(page + 1)}>Next</button>
          <span>Page {page}</span>
        </nav>
      )}
    </section>
  );
}

function App() {
  const [url, setUrl] = useState('');
  const [clickLimit, setClickLimit] = useState('');
  const [link, setLink] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [user, setUser] = useState(null);
  const [accountMode, setAccountMode] = useState('login');
  const [accountError, setAccountError] = useState('');
  const [accountBusy, setAccountBusy] = useState(true);
  const [savedRevision, setSavedRevision] = useState(0);

  useEffect(() => {
    fetch('/api/account/session')
      .then(readResponse)
      .then(result => setUser(result.user))
      .catch(() => setAccountError('Could not check your session. Sign in to see saved links.'))
      .finally(() => setAccountBusy(false));
  }, []);

  function showAccount(mode) {
    setAccountMode(mode);
    setAccountError('');
  }

  async function authenticate(action, body) {
    setAccountBusy(true);
    setAccountError('');
    try {
      const result = await sendJson('/api/account/' + action, body);
      setUser(result.user);
      setAccountMode('login');
      setLink(null);
      setMessage('');
    } catch (failure) {
      setAccountError(failure.message);
    } finally {
      setAccountBusy(false);
    }
  }

  function submitAccount(event) {
    event.preventDefault();
    authenticate(accountMode, Object.fromEntries(new FormData(event.currentTarget)));
  }

  async function shorten(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const created = await sendJson('/api/links', { url, clickLimit: clickLimit === '' ? null : Number(clickLimit) });
      setLink(created);
      setSavedRevision(value => value + 1);
      setMessage('Saved to your account.');
    } catch (failure) {
      if (failure.status === 401) {
        setUser(null);
        setLink(null);
        setAccountMode('login');
        setAccountError(failure.message);
      } else {
        setError(failure.message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.shortUrl);
      setMessage('Copied to clipboard.');
    } catch {
      setMessage('Select and copy the short link manually.');
    }
  }

  async function refresh() {
    const code = link.code;
    try {
      const updated = await readResponse(await fetch(`/api/links/${code}`));
      setLink(current => current?.code === code
        ? { ...current, clicks: Math.max(current.clicks, updated.clicks) }
        : current);
    } catch {
      setMessage('Could not refresh clicks. Try again.');
    }
  }

  return (
    <main>
      <header className="site-header">
        <div className="brand"><BrandMark /> Linklet</div>
        <div className="account-actions">
          {user ? (
            <>
              <span className="account-email">{user.email}</span>
              <a className="refresh" href="#dashboard">Dashboard</a>
              <button className="refresh" disabled={busy || accountBusy} onClick={() => authenticate('logout', {})}>Sign out</button>
            </>
          ) : (
            <>
            <a className="nav-link" href="#features">Features</a>
            <button className="secondary" disabled={accountBusy}
              onClick={() => showAccount(accountMode === 'register' ? 'login' : 'register')}>
              {accountMode === 'register' ? 'Sign in' : 'Create account'}
            </button>
            </>
          )}
        </div>
      </header>
      <section className={user ? 'content workspace' : 'content welcome'} aria-labelledby="title">
        <Intro signedIn={Boolean(user)} />
        {!user && (
          <form className="account-form" key={accountMode} onSubmit={submitAccount}>
            <div className="form-heading"><BrandMark />
            <h2>{accountMode === 'register' ? 'Create account' : 'Welcome back'}</h2>
            <p>{accountMode === 'register' ? 'Save your links in a private workspace.' : 'Sign in to your link workspace.'}</p></div>
            <label htmlFor="email">Email</label>
            <input id="email" placeholder="you@example.com" name="email" type="email" autoComplete="username" maxLength={254} required />
            <label htmlFor="password">Password</label>
            <input id="password" name="password" type="password" maxLength={128} required
              minLength={accountMode === 'register' ? 12 : undefined}
              autoComplete={accountMode === 'register' ? 'new-password' : 'current-password'}
              aria-describedby={accountMode === 'register' ? 'password-hint' : undefined} />
            {accountMode === 'register' && <p id="password-hint">Use at least 12 characters.</p>}
            <button type="submit" disabled={busy || accountBusy}>
              {accountBusy ? 'Please wait…' : accountMode === 'register' ? 'Create account' : 'Sign in'}
            </button>
            <div className="account-switch">
              {accountMode === 'register' ? 'Already have an account?' : 'New to Linklet?'}{' '}
              <button className="refresh" type="button" disabled={accountBusy}
                onClick={() => showAccount(accountMode === 'register' ? 'login' : 'register')}>
                {accountMode === 'register' ? 'Sign in' : 'Create an account'}
              </button>
            </div>
            {accountError && <p className="error" role="alert">{accountError}</p>}
          </form>
        )}
        {!user && <Features />}
        {user && <section className="composer" aria-labelledby="compose-title">
          <h2 id="compose-title">Create a link</h2>
        {accountError && <p className="error" role="alert">{accountError}</p>}
        <form onSubmit={shorten}>
          <label htmlFor="destination">Destination URL</label>
          <div className="field-row">
            <input id="destination" type="url" placeholder="https://example.com/your-long-link"
              value={url} onChange={event => setUrl(event.target.value)} required maxLength={4096} />
            <button type="submit" disabled={busy || accountBusy}>{busy ? 'Shortening…' : 'Shorten link'}</button>
          </div>
          <details className="limit-field">
            <summary>Click limit{clickLimit && ` (${clickLimit})`}</summary>
            <label htmlFor="click-limit">Maximum clicks</label>
            <input id="click-limit" type="number" min="1" max="1000000000" step="1"
              aria-describedby="limit-hint" value={clickLimit}
              onChange={event => setClickLimit(event.target.value)} />
            <small id="limit-hint">Leave blank for unlimited visits.</small>
          </details>
          {error && <p className="error" role="alert">{error}</p>}
        </form>
        {link && (
          <section className="result" aria-label="Short link">
            <label htmlFor="short-url">Your short link</label>
            <div className="field-row">
              <input id="short-url" value={link.shortUrl} readOnly onFocus={event => event.target.select()} />
              <button type="button" onClick={copy}>Copy</button>
            </div>
            <div className="actions">
              <a href={link.shortUrl} target="_blank" rel="noreferrer">Open link ↗</a>
              <button type="button" className="refresh" onClick={refresh}>Refresh clicks</button>
              <span aria-live="polite">{clickSummary(link)}</span>
            </div>
            <LinkQr key={link.code} link={link} />
          </section>
        )}
        <p className="status" role="status">{message}</p>
        </section>}
        {user && <LinkDashboard key={user.email + ':' + savedRevision} />}
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
