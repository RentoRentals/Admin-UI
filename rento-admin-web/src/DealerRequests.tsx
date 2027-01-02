import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AdminSession } from './auth';
import {
  actions,
  actionsFor,
  decide,
  filters,
  getRequest,
  labels,
  lastUpdate,
  eventTime,
  pending,
  queuePage,
  submittedAt,
  type Application,
  type Action,
  type Filter,
  type Page,
} from './requests';
import Dashboard from './Dashboard';
import './requests.css';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Unable to load requests.';
}

function Status({ status }: { status: string }) {
  return (
    <span className={'state ' + status}>
      {labels[status as keyof typeof labels] ?? status}
    </span>
  );
}

type Navigate = (path: string, replace?: boolean, keepNotice?: Notice) => void;
type Props = { session: AdminSession; go: Navigate };
type Notice = { id: string; text: string };
function listPath(filter: Filter, page = 0) {
  return '/requests?filter=' + filter + '&page=' + (page + 1);
}

export default function DealerRequests({
  session,
  email,
  signOut,
  busy,
}: {
  session: AdminSession;
  email: string;
  signOut: () => void;
  busy: boolean;
}) {
  const [url, setUrl] = useState(() => new URL(location.href));
  const [notice, setNotice] = useState<Notice>();
  const result = useRef<Notice | undefined>(undefined);
  function showLocation() {
    setNotice(result.current);
    result.current = undefined;
    setUrl(new URL(location.href));
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    window.addEventListener('popstate', showLocation);
    return () => window.removeEventListener('popstate', showLocation);
  }, []);
  function go(path: string, replace = false, keepNotice?: Notice) {
    if (keepNotice) result.current = keepNotice;
    if (replace) history.replaceState(null, '', path);
    else
      history.pushState(
        { from: location.pathname + location.search },
        '',
        path,
      );
    showLocation();
  }
  const filter =
    url.searchParams.get('filter') === 'all' ? 'all' : 'needs-review';
  const number = Number(url.searchParams.get('page'));
  const page = Number.isSafeInteger(number) && number > 0 ? number - 1 : 0;
  const list = listPath(filter, page);
  const id = url.pathname.match(/^\/requests\/([a-f\d-]{36})$/i)?.[1];
  if (id)
    return (
      <Review
        key={id}
        session={session}
        id={id}
        close={(text) => {
          if (text) result.current = { id, text };
          if (
            history.state?.from === '/dashboard' ||
            history.state?.from?.startsWith('/dealers/') ||
            history.state?.from === list
          )
            history.back();
          else go(list, true);
        }}
      />
    );
  if (url.pathname === '/requests')
    return (
      <Queue
        key={list}
        session={session}
        go={go}
        filter={filter}
        page={page}
        notice={notice}
      />
    );
  return (
    <Dashboard
      url={url}
      go={go}
      session={session}
      email={email}
      busy={busy}
      signOut={signOut}
      review={() => go(listPath('needs-review'))}
      all={() => go(listPath('all'))}
      view={(id) => go('/requests/' + id + '?filter=all&page=1')}
    />
  );
}

function Queue({
  session,
  go,
  filter,
  page,
  notice,
}: Props & { filter: Filter; page: number; notice?: Notice }) {
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Page>();
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState(notice);
  function open(id: string) {
    go('/requests/' + id + '?filter=' + filter + '&page=' + (page + 1));
  }
  function refresh() {
    setError('');
    setData(undefined);
    setConfirmation(undefined);
    setRevision((n) => n + 1);
  }
  useEffect(() => {
    const controller = new AbortController();
    queuePage(session, filter, page, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        if (page && page >= next.totalPages) {
          go(
            listPath(filter, Math.max(0, next.totalPages - 1)),
            true,
            confirmation,
          );
        } else setData(next);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(message(e));
      });
    return () => controller.abort();
  }, [filter, page, revision, session]);
  return (
    <section className="requests">
      <button className="back" onClick={() => go('/dashboard')}>
        ← Dashboard
      </button>
      <div className="queue-title">
        <h1>Dealer requests</h1>
        <button className="bordered" onClick={() => refresh()}>
          <svg
            width="17"
            height="17"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M20 10a8 8 0 1 0-1 6M20 4v6h-6" />
          </svg>
          Refresh
        </button>
      </div>
      <div className="filters" role="group" aria-label="Request status">
        {(Object.keys(filters) as Filter[]).map((key) => (
          <button
            key={key}
            aria-pressed={filter === key}
            onClick={() => {
              if (filter !== key) go(listPath(key));
            }}
          >
            {filters[key]}
            {filter === key && data && <span>{data.totalItems}</span>}
          </button>
        ))}
      </div>
      {confirmation && (
        <div className="confirmation" role="status">
          <span>{confirmation.text}</span>
          <button className="text-link" onClick={() => open(confirmation.id)}>
            View request
          </button>
        </div>
      )}
      {error ? (
        <div role="alert">
          {error}{' '}
          <button className="bordered" onClick={refresh}>
            Retry
          </button>
        </div>
      ) : !data ? (
        <p role="status">Loading requests…</p>
      ) : !data.items.length ? (
        <div className="empty">
          {filter === 'needs-review' ? (
            <>
              <strong>All caught up</strong>
              <button className="text-link" onClick={() => go(listPath('all'))}>
                View all requests
              </button>
            </>
          ) : (
            'No dealer requests yet.'
          )}
        </div>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th>Dealer</th>
                <th>Last update (IST)</th>
                <th>Status</th>
                <th aria-label="Action" />
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <strong>{item.businessName}</strong>
                    <small>{item.contactName}</small>
                  </td>
                  <td>
                    <span className="mobile-label">Last update </span>
                    {lastUpdate(item)}
                  </td>
                  <td>
                    <Status status={item.status} />
                  </td>
                  <td>
                    <button
                      className="review"
                      aria-label={
                        (pending(item.status) ? 'Review ' : 'View ') +
                        item.businessName
                      }
                      onClick={() => open(item.id)}
                    >
                      {pending(item.status) ? 'Review' : 'View'}{' '}
                      <span aria-hidden="true">→</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.totalPages > 1 && (
            <div className="paging">
              <button
                className="bordered"
                disabled={!page}
                onClick={() => go(listPath(filter, page - 1))}
              >
                Previous
              </button>
              Page {page + 1} of {data.totalPages}
              <button
                className="bordered"
                disabled={page + 1 >= data.totalPages}
                onClick={() => go(listPath(filter, page + 1))}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function History({ item }: { item: Application }) {
  const events: Record<string, string> = {
    ...labels,
    SUBMITTED: 'Submitted',
    REVIEW_STARTED: 'Review started',
    CHANGES_REQUESTED: 'Changes requested',
  };
  const history = item.reviewHistory.map((event, index) => ({
    ...event,
    label:
      event.decision === 'CHANGES_REQUESTED' &&
      item.reviewHistory[index - 1]?.decision === 'REJECTED'
        ? 'Reopened for corrections'
        : (events[event.decision] ?? event.decision),
  }));
  return (
    <aside className="timeline">
      <h2>Decision history</h2>
      {!item.reviewHistory.length && <p>No decisions recorded.</p>}
      <ol>
        {history.reverse().map((event, index) => (
          <li key={index}>
            <strong>{event.label}</strong>
            <small>{eventTime(event.occurredAt)} IST</small>
            {event.reason && <p>{event.reason}</p>}
            {!!event.requestedChanges?.length && (
              <ul>
                {event.requestedChanges.map((change, i) => (
                  <li key={i}>{change}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </aside>
  );
}

function Review({
  session,
  id,
  close,
}: {
  session: AdminSession;
  id: string;
  close: (result?: string) => void;
}) {
  const decision = useRef<HTMLFormElement>(null);
  const [item, setItem] = useState<Application>();
  const [action, setAction] = useState<Action>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [warning, setWarning] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [reason, setReason] = useState('');
  const [changes, setChanges] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    getRequest(session, id, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setItem(value);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(message(e));
      });
    return () => controller.abort();
  }, [id, session, revision]);
  useEffect(() => {
    if (action) decision.current?.scrollIntoView({ block: 'nearest' });
    else if (warning) window.scrollTo(0, 0);
  }, [action, warning]);
  function choose(value?: Action) {
    setAction(value);
    setReason('');
    setChanges('');
    setWarning('');
  }
  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!item || !action || saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      await decide(session, item, action, reason, changes);
      const result = {
        approve: 'Approved',
        reject: 'Declined',
        reopen: 'Reopened',
        'request-changes': 'Requested changes for',
      };
      close(result[action] + ' ' + item.businessName + '.');
    } catch (e) {
      setAction(undefined);
      setItem(undefined);
      setWarning(message(e));
      setRevision((n) => n + 1);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const address = item?.address;
  const available = actionsFor(item?.status ?? '');
  const corrections = action === 'request-changes' || action === 'reopen';
  const valid =
    action === 'approve' ||
    (reason.trim() &&
      (!corrections ||
        (changes.trim() &&
          changes.split('\n').every((line) => line.trim().length <= 500))));
  return (
    <section className="requests details">
      <button className="back" disabled={busy} onClick={() => close()}>
        ← Back to requests
      </button>
      <h1>{item?.businessName || 'Dealer details'}</h1>
      {warning && <div role="alert">{warning}</div>}
      {error ? (
        <div role="alert">
          {error}{' '}
          <button
            className="bordered"
            onClick={() => {
              setError('');
              setItem(undefined);
              setRevision((n) => n + 1);
            }}
          >
            Retry
          </button>
        </div>
      ) : !item ? (
        <p role="status">Loading details…</p>
      ) : (
        <>
          <div className="review-meta">
            <Status status={item.status} />
            <span>Submitted {submittedAt(item)}</span>
          </div>
          <div className="detail-grid">
            <div className="business">
              <h2>Dealer details</h2>
              <dl>
                <div>
                  <dt>Contact</dt>
                  <dd>{item.contactName}</dd>
                </div>
                <div>
                  <dt>Business type</dt>
                  <dd>{item.businessType || 'Not provided'}</dd>
                </div>
                <div>
                  <dt>Mobile</dt>
                  <dd>{item.phone}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{item.email || 'Not provided'}</dd>
                </div>
                {item.legalName && (
                  <div>
                    <dt>Legal name</dt>
                    <dd>{item.legalName}</dd>
                  </div>
                )}
                {item.branchName && (
                  <div>
                    <dt>Branch</dt>
                    <dd>{item.branchName}</dd>
                  </div>
                )}
                {address && (
                  <div className="address">
                    <dt>Business address</dt>
                    <dd>
                      {[
                        address.line1,
                        address.line2,
                        address.city,
                        address.district,
                        address.state,
                        address.postalCode,
                        address.countryCode,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </dd>
                  </div>
                )}
              </dl>
              <h2>Documents</h2>
              {item.documents?.length ? (
                <ul>
                  {item.documents.map((doc) => (
                    <li key={doc.id}>
                      {doc.fileName} · {doc.status}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No documents available.</p>
              )}
              {!available.length ? (
                <p className="readonly">Read-only request</p>
              ) : !action ? (
                <div className="decisions">
                  {available.map((key) => (
                    <button
                      key={key}
                      className={key}
                      onClick={() => choose(key)}
                    >
                      {actions[key]}
                    </button>
                  ))}
                </div>
              ) : (
                <form ref={decision} className="decision" onSubmit={confirm}>
                  <h3>
                    {action === 'approve'
                      ? 'Approve this dealer?'
                      : action === 'reject'
                        ? 'Decline this request?'
                        : action === 'reopen'
                          ? 'Reopen this application?'
                          : 'Request changes'}
                  </h3>
                  {action === 'approve' ? (
                    <p>Approval activates this dealer.</p>
                  ) : (
                    <>
                      {action === 'reopen' && (
                        <p>
                          The dealer can edit and resubmit. Approval still
                          requires a new review.
                        </p>
                      )}
                      <label htmlFor="reason">Reason</label>
                      <textarea
                        id="reason"
                        required
                        rows={2}
                        maxLength={2000}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                      {corrections && (
                        <>
                          <label htmlFor="changes">
                            What should the dealer correct?
                          </label>
                          <textarea
                            id="changes"
                            required
                            rows={3}
                            value={changes}
                            onChange={(e) => setChanges(e.target.value)}
                            placeholder="One correction per line, up to 500 characters each"
                          />
                        </>
                      )}
                    </>
                  )}
                  <div className="decisions">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => choose()}
                    >
                      Cancel
                    </button>
                    <button className={action} disabled={busy || !valid}>
                      {busy
                        ? 'Saving…'
                        : action === 'approve'
                          ? 'Confirm approval'
                          : action === 'reject'
                            ? 'Confirm decline'
                            : action === 'reopen'
                              ? 'Confirm reopen'
                              : 'Send changes'}
                    </button>
                  </div>
                </form>
              )}
            </div>
            <History item={item} />
          </div>
        </>
      )}
    </section>
  );
}
