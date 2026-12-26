import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminSession, AuthError, type Admin } from './auth';
import DealerRequests from './DealerRequests';
import scooter from './scooter.png';
import './styles.css';

const session = new AdminSession(window.sessionStorage);
const paths = {
  mail: 'M3 5h18v14H3z M3 6l9 7 9-7',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 15v2',
  eye: 'M2 12Q12 -2 22 12Q12 26 2 12Z M15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
  hidden:
    'M3 3l18 18 M9 5q7-2 13 7l-3 4 M5 8l-3 4q6 9 14 6 M10 10a3 3 0 0 0 4 4',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  exit: 'M10 4H4v16h6 M10 12h11m-5-5 5 5-5 5',
};
function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
function Brand() {
  return (
    <div className="brand">
      RENTO<span>.</span>
    </div>
  );
}
function Art() {
  return (
    <aside className="art" aria-label="Rento">
      <Brand />
      <svg
        className="map"
        viewBox="0 0 700 900"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <g stroke="#fffaf3" fill="none" strokeWidth="8">
          <path d="M-30 180L200 255 450 -40M130 230L-30 410M-60 60L280 161M-20 480L367 17M202 -60L40 202M275 -25L86 220M25 785L590 143 740 193M520 216L700 291 M109 683L465 949M710 711L278 361M752 791L582 937M620 640L343 930M470 924L746 627M-50 584L394 925M65 672L-40 783M420 115L734 426M494 39L788 312" />
          <path
            strokeWidth="18"
            d="M-30 365Q195 390 293 254L553 -50M-55 731L230 406Q294 340 389 352L765 381M-24 937L241 664Q346 571 442 660L775 961M590 -63Q444 100 564 198L740 313"
          />
        </g>
        <path
          d="M-35 330L104 348Q213 358 286 270L349 195Q407 127 487 162L584 203Q662 238 594 320L514 404M292 608L216 690Q193 718 225 746L334 840Q369 871 414 831L512 730Q562 675 609 716L757 837"
          stroke="currentColor"
          fill="none"
          strokeWidth="3"
          strokeDasharray="8 10"
          strokeLinecap="round"
        />
        <g fill="#ff7216" stroke="white" strokeWidth="5">
          <circle cx="349" cy="195" r="11" />
          <circle cx="512" cy="730" r="11" />
        </g>
      </svg>
      <img src={scooter} alt="" />
    </aside>
  );
}

function App() {
  const [admin, setAdmin] = useState<Admin>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(session.hasSession());
  const [visible, setVisible] = useState(false);
  const [retry, setRetry] = useState(false);

  function navigate(path: string) {
    history.replaceState(null, '', path);
  }
  async function authenticate(credentials?: {
    email: string;
    password: string;
  }) {
    setBusy(true);
    setError('');
    try {
      const next = credentials
        ? await session.login(credentials.email, credentials.password)
        : await session.refresh();
      setAdmin(next);
      setRetry(false);
      setVisible(false);
      if (
        credentials ||
        location.pathname === '/login' ||
        location.pathname === '/'
      )
        navigate('/dashboard');
      else if (location.pathname === '/kyc')
        navigate('/requests?filter=needs-review&page=1');
    } catch (e) {
      setAdmin(undefined);
      setRetry(session.hasSession());
      setError(
        e instanceof AuthError
          ? e.message
          : 'Session unavailable. Allow browser storage and retry.',
      );
      navigate('/login');
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    setAdmin(undefined);
    setBusy(true);
    setRetry(false);
    setError('');
    navigate('/login');
    try {
      await session.logout();
    } catch {
      setError('Signed out on this tab. The server could not confirm logout.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (session.hasSession()) void authenticate();
    else navigate('/login');
  }, []);
  useEffect(() => {
    function guard() {
      if (!admin) navigate('/login');
      else if (location.pathname === '/login') navigate('/dashboard');
    }
    window.addEventListener('popstate', guard);
    return () => window.removeEventListener('popstate', guard);
  }, [admin]);
  useEffect(() => {
    if (!admin || busy) return;
    const refresh = () => void authenticate();
    const check = () => {
      if (!document.hidden && Date.now() >= admin.refreshAt) refresh();
    };
    const timer = window.setTimeout(
      refresh,
      Math.max(0, admin.refreshAt - Date.now()),
    );
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [admin, busy]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    void authenticate({
      email: String(form.get('email')),
      password: String(form.get('password')),
    });
  }
  if (admin)
    return (
      <main className="workspace">
        <header>
          <Brand />
          <div className="identity">{admin.email}</div>
          <button className="logout" disabled={busy} onClick={signOut}>
            <Icon name="exit" /> Sign out
          </button>
        </header>
        <DealerRequests
          session={session}
          email={admin.email}
          signOut={signOut}
          busy={busy}
        />
      </main>
    );

  return (
    <main className="login">
      <Art />
      <section className="panel">
        <div className="content">
          <div className="kicker">Admin portal</div>
          <h1>Welcome back</h1>
          <p>Sign in to your Rento admin account.</p>
          {error && <div role="alert">{error}</div>}
          {retry ? (
            <div className="actions">
              <button
                className="primary"
                disabled={busy}
                onClick={() => authenticate()}
              >
                Retry connection
              </button>
              <button className="logout" disabled={busy} onClick={signOut}>
                Sign out
              </button>
            </div>
          ) : busy && session.hasSession() ? (
            <p role="status">Restoring your session…</p>
          ) : (
            <form onSubmit={submit}>
              <label htmlFor="email">Email address</label>
              <div className="input">
                <Icon name="mail" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  maxLength={320}
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="name@company.com"
                />
              </div>
              <label htmlFor="password">Password</label>
              <div className="input">
                <Icon name="lock" />
                <input
                  id="password"
                  name="password"
                  type={visible ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  required
                  maxLength={72}
                />
                <button
                  className="reveal"
                  type="button"
                  onClick={() => setVisible(!visible)}
                  aria-label={visible ? 'Hide password' : 'Show password'}
                >
                  <Icon name={visible ? 'hidden' : 'eye'} />
                </button>
              </div>
              <button className="primary" disabled={busy}>
                {busy ? 'Signing in…' : 'Sign in'}
                <Icon name="arrow" />
              </button>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
