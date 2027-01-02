import { useEffect, useRef, useState } from 'react';
import type { AdminSession } from './auth';
import {
  accessQueue,
  overview,
  fleetSummary,
  labels,
  submittedAt,
  type Status,
} from './requests';
import './dashboard.css';
import AccessQueue from './AccessQueue';
import Dealers, { Fleet } from './Dealers';

const paths = {
  home: 'M2 11 12 3l10 8M5 10v11h5v-6h4v6h5V10',
  kyc: 'M12 2 3 6v6q0 7 9 10 9-3 9-10V6ZM8 12l3 3 5-6',
  store:
    'M3 10l2-7h14l2 7q-2 4-6 1-3 3-6 0-4 3-6-1ZM5 13v8h14v-8M9 10l1-7m5 7-1-7M10 21v-5h4v5',
  car: 'M3 11l3-7h12l3 7v8H3zM3 11h18M6 15h2m8 0h2M5 19v2m14-2v2',
  calendar: 'M3 5h18v16H3zM7 2v6m10-6v6M3 10h18M9 15l2 2 4-4',
  users:
    'M16 21v-2a7 5 0 0 0-14 0v2M9 3a4 4 0 1 0 .01 0M16 4q6 3 0 7m2 4q4 1 4 6',
  wallet: 'M4 6h17v15H3V4l14-2v4M21 11h-6v5h6',
  report: 'M3 21v-8h4v8zM10 21V8h4v13zM17 21V3h4v18z',
  support: 'M3 14v-3a9 9 0 0 1 18 0v6q0 4-8 4M3 12h4v6H3zM21 12h-4v6h4',
  file: 'M5 2h10l4 4v16H5zM9 11h6m-6 5h6M14 2v5h5',
  settings:
    'M5 3v6m0 4v8M12 3v11m0 4v3M19 3v3m0 4v11M3 9h4v4H3zM10 14h4v4h-4zM17 6h4v4h-4z',
  bell: 'M3 17h18l-2-4V9a7 7 0 0 0-14 0v4ZM10 20q2 3 4 0',
  refresh: 'M21 4v6h-6M3 20v-6h6M21 10A9 9 0 0 0 4 7m-1 7a9 9 0 0 0 17 3',
  exit: 'M10 4H4v16h6M10 12h11m-5-5 5 5-5 5',
};
type SymbolName = keyof typeof paths;
function Glyph({ name }: { name: SymbolName }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
const nav: [SymbolName, string][] = [
  ['home', 'Dashboard'],
  ['kyc', 'KYC & Approvals'],
  ['store', 'Dealers'],
  ['car', 'Fleet'],
  ['support', 'Account requests'],
];
const colors: Record<Status, string> = {
  APPROVED: '#26a755',
  SUBMITTED: '#ff7900',
  UNDER_REVIEW: '#537cd0',
  CHANGES_REQUESTED: '#e6ac32',
  REJECTED: '#d06361',
};
type Props = {
  url: URL;
  go: (path: string) => void;
  session: AdminSession;
  email: string;
  busy: boolean;
  signOut: () => void;
  review: () => void;
  all: () => void;
  view: (id: string) => void;
};
export default function Dashboard({
  url,
  go,
  session,
  email,
  busy,
  signOut,
  review,
  all,
  view,
}: Props) {
  const access = url.pathname === '/dealers' && url.searchParams.has('access');
  const home =
    !access &&
    !url.pathname.startsWith('/dealers') &&
    url.pathname !== '/fleet';
  const [vehicles, setVehicles] =
    useState<Awaited<ReturnType<typeof fleetSummary>>>();
  const fleet = url.pathname === '/fleet';
  const directory =
    url.pathname === '/dealers' || url.pathname.startsWith('/dealers/');
  const [data, setData] = useState<Awaited<ReturnType<typeof overview>>>();
  const [error, setError] = useState('');
  const [revision, reload] = useState(0);
  const [accessCount, setAccessCount] = useState<number | null>();
  const [changed, notify] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const check = () =>
      accessQueue(session, 0, controller.signal, 1)
        .then((data) => {
          if (!controller.signal.aborted) setAccessCount(data.totalItems);
        })
        .catch(() => {
          if (!controller.signal.aborted) setAccessCount(null);
        });
    check();
    const timer = setInterval(check, 30000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [session, url.href, changed, revision]);
  const [fleetFailed, setFleetFailed] = useState(false);
  useEffect(() => {
    if (!home) return;
    const c = new AbortController();
    setFleetFailed(false);
    setVehicles(undefined);
    fleetSummary(session, c.signal)
      .then((rows) => {
        if (!c.signal.aborted) setVehicles(rows);
      })
      .catch(() => {
        if (!c.signal.aborted) setFleetFailed(true);
      });
    return () => c.abort();
  }, [session, home, revision]);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    if (!home) return;
    setError('');
    setData(undefined);
    overview(session, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setData(value);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(
            e instanceof Error ? e.message : 'Could not load dashboard.',
          );
      });
    return () => controller.abort();
  }, [session, revision, home]);
  const accountRequests = () => go('/dealers?access=true');
  const hour = new Date().getHours();
  const stats: [SymbolName, string, number | undefined, () => void][] = [
    [
      'store',
      'Approved dealers',
      data?.totals.APPROVED,
      () => go('/dealers?approved=true'),
    ],
    ['file', 'Applications', data?.total, all],
    ['kyc', 'Requests to review', data?.pending, review],
    ['calendar', 'Changes requested', data?.totals.CHANGES_REQUESTED, all],
  ];
  const statuses = Object.keys(colors) as Status[];
  let end = 0;
  const segments = statuses.map((key) => {
    const start = end;
    end += data?.total ? (data.totals[key] / data.total) * 100 : 0;
    return colors[key] + ' ' + start + '% ' + end + '%';
  });
  const count = (value?: number) =>
    value?.toLocaleString('en-IN') ?? (error ? '—' : '…');
  return (
    <div className="console">
      <aside>
        <div className="console-brand">
          <strong>
            RENT<span>O</span>
          </strong>
          Admin Console
        </div>
        <nav aria-label="Admin">
          {nav.map(([icon, label]) => (
            <button
              key={icon}
              aria-current={
                icon ===
                (access
                  ? 'support'
                  : fleet
                    ? 'car'
                    : directory
                      ? 'store'
                      : 'home')
                  ? 'page'
                  : undefined
              }
              onClick={
                icon === 'home'
                  ? () =>
                      directory || fleet
                        ? go('/dashboard')
                        : reload((n) => n + 1)
                  : icon === 'kyc'
                    ? review
                    : icon === 'store'
                      ? () => go('/dealers')
                      : icon === 'car'
                        ? () => go('/fleet')
                        : accountRequests
              }
            >
              <Glyph name={icon} />
              {label}
              {icon === 'support' && !!accessCount && (
                <b title="Pending account requests">{accessCount}</b>
              )}
              {icon === 'kyc' && data && <b>{data.pending}</b>}
            </button>
          ))}
        </nav>
        <button
          className="console-exit"
          disabled={busy}
          onClick={() => dialog.current?.showModal()}
        >
          <Glyph name="exit" />
          Sign out
        </button>
      </aside>
      {fleet ? (
        <Fleet key={url.href} session={session} url={url} go={go} />
      ) : url.pathname === '/dealers' && url.searchParams.has('access') ? (
        <AccessQueue
          session={session}
          go={go}
          changed={() => notify((n) => n + 1)}
        />
      ) : directory ? (
        <Dealers
          accessCount={accessCount ?? undefined}
          key={url.href}
          session={session}
          url={url}
          go={go}
          view={view}
        />
      ) : (
        <div className="overview">
          <div className="console-head">
            <div>
              <h1>
                Good{' '}
                {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'},
                Admin 👋
              </h1>
              <p>Dealer applications, account requests and fleet status.</p>
            </div>
            <button
              aria-label="Refresh dashboard"
              title="Refresh dashboard"
              onClick={() => reload((n) => n + 1)}
            >
              <Glyph name="refresh" />
            </button>
            <button
              aria-label="Review requests"
              title="Review requests"
              onClick={review}
            >
              <Glyph name="bell" />
              {!!data?.pending && <i />}
            </button>
            <button
              className="avatar"
              aria-label="Account"
              onClick={() => dialog.current?.showModal()}
            >
              {email[0]?.toUpperCase() || 'A'}
            </button>
          </div>
          <div className="console-hero">
            <h2>
              Manage. Monitor. <em>Grow.</em>
            </h2>
            <p>Keep your rental ecosystem running smoothly.</p>
          </div>
          {error && (
            <div className="console-error" role="alert">
              {error}
              <button onClick={() => reload((n) => n + 1)}>Retry</button>
            </div>
          )}
          <div className="console-stats">
            {stats.map(([icon, label, value, action]) => (
              <button key={label} className="panel-box" onClick={action}>
                <span className="tile-icon">
                  <Glyph name={icon} />
                </span>
                <span>
                  <strong>{count(value)}</strong>
                  {label}
                </span>
              </button>
            ))}
          </div>
          <div className="console-row">
            <article className="panel-box">
              <div className="box-title">
                <h2>Application status</h2>
                <button onClick={all}>View all requests →</button>
              </div>
              <div className="breakdown">
                <div
                  className="ring"
                  style={{
                    background: data?.total
                      ? 'conic-gradient(' + segments.join(',') + ')'
                      : undefined,
                  }}
                >
                  <div>
                    <strong>{count(data?.total)}</strong>Applications
                  </div>
                </div>
                <div>
                  {statuses.map((key) => (
                    <div className="legend" key={key}>
                      <i style={{ background: colors[key] }} />
                      {labels[key]}
                      <b>{count(data?.totals[key])}</b>
                    </div>
                  ))}
                </div>
              </div>
            </article>
            <article className="panel-box">
              <div className="box-title">
                <h2>
                  <Glyph name="bell" />
                  Needs attention
                </h2>
              </div>
              <button className="task" onClick={review}>
                <span className="tile-icon">
                  <Glyph name="kyc" />
                </span>
                <b>{count(data?.pending)}</b>
                {data?.pending === 0 ? 'All caught up' : 'KYC requests pending'}
                <span>Review requests →</span>
              </button>
              {accessCount === null ? (
                <div role="alert" className="console-error">
                  Account requests unavailable.
                  <button onClick={() => notify((n) => n + 1)}>Retry</button>
                </div>
              ) : (
                <button className="task" onClick={accountRequests}>
                  <span className="tile-icon">
                    <Glyph name="support" />
                  </span>
                  <b>{accessCount ?? '…'}</b>Reactivation and support
                  <span>View queue →</span>
                </button>
              )}
            </article>
          </div>
          <div className="console-row lower">
            <article className="panel-box">
              <div className="box-title">
                <h2>
                  <Glyph name="store" />
                  Recent applications
                </h2>
                <button onClick={all}>View all →</button>
              </div>
              {data?.recent.map((item) => (
                <button
                  className="recent-app"
                  key={item.id}
                  onClick={() => view(item.id)}
                >
                  <span className="tile-icon">
                    <Glyph name="store" />
                  </span>
                  <span>
                    <b>{item.businessName}</b>
                    <small>
                      {[item.address?.city, submittedAt(item)]
                        .filter((v) => v && v !== 'Unavailable')
                        .join(' · ')}
                    </small>
                  </span>
                  <span className={'state ' + item.status}>
                    {labels[item.status as Status]}
                  </span>
                  ›
                </button>
              ))}
              {!data?.recent.length && (
                <p>
                  {data
                    ? 'No applications yet'
                    : error
                      ? 'Applications unavailable'
                      : 'Loading applications…'}
                </p>
              )}
            </article>
            <article className="panel-box">
              <div className="box-title">
                <h2>Fleet status</h2>
                <button onClick={() => go('/fleet')}>View fleet →</button>
              </div>
              {fleetFailed ? (
                <div role="alert" className="console-error">
                  Fleet unavailable.
                  <button onClick={() => reload((n) => n + 1)}>Retry</button>
                </div>
              ) : !vehicles ? (
                <p role="status">Loading fleet…</p>
              ) : vehicles[0].totalItems === 0 ? (
                <p role="status">No vehicles yet.</p>
              ) : (
                vehicles
                  .filter(
                    (row) =>
                      row.totalItems > 0 ||
                      !['ARCHIVED', 'INACTIVE', 'DRAFT'].includes(row.status),
                  )
                  .map(({ status, totalItems }) => (
                    <button
                      key={status}
                      className="task"
                      onClick={() =>
                        go(status ? '/fleet?status=' + status : '/fleet')
                      }
                    >
                      <span className="tile-icon">
                        <Glyph name="car" />
                      </span>
                      {status
                        ? status[0] + status.slice(1).toLowerCase()
                        : 'All vehicles'}
                      <span>{totalItems.toLocaleString('en-IN')} →</span>
                    </button>
                  ))
              )}
            </article>
          </div>
        </div>
      )}
      <dialog ref={dialog} aria-labelledby="feature-title">
        <h2 id="feature-title">Admin account</h2>
        <p>{email}</p>
        <button disabled={busy} onClick={signOut}>
          Sign out
        </button>
        <button
          className="account-close"
          onClick={() => dialog.current?.close()}
        >
          Close
        </button>
      </dialog>
    </div>
  );
}
