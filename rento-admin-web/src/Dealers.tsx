import { useEffect, useState } from 'react';
import type { AdminSession } from './auth';
import {
  accountAction,
  changeAccount,
  StaleRequest,
  dealerPage,
  fleetPage,
  type Vehicle,
  type FleetResult,
  type Dealer,
  type Directory,
  type Profile,
} from './requests';
import './dealers.css';

function label(value?: string) {
  if (!value) return '—';
  if (value === 'CNG') return value;
  return value
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (letter) => letter.toUpperCase())
    .replace(/^Kyc/, 'KYC');
}
function Badge({ status }: { status: string }) {
  return <span className={'state ' + status}>{label(status)}</span>;
}
function Identity({ dealer: d }: { dealer: Dealer }) {
  const name = d.businessName || 'Registration pending';
  return (
    <span className="dealer-name">
      <span className="dealer-initials">
        {d.businessName
          ?.split(/\s+/)
          .slice(0, 2)
          .map((part) => part[0])
          .join('')
          .toUpperCase() || '–'}
      </span>
      <span>
        <b>{name}</b>
        <small>{[d.city, d.state].filter(Boolean).join(', ') || d.phone}</small>
      </span>
    </span>
  );
}
function VehicleInfo({ vehicle: v }: { vehicle: Vehicle }) {
  return (
    <>
      <span>
        <b>
          {[v.make, v.model].filter(Boolean).join(' ') || label(v.vehicleType)}
        </b>
        <small>{v.registrationNumber}</small>
      </span>
      <span>
        {label(v.vehicleType)}
        <small>{label(v.fuelType)}</small>
      </span>
      <span>
        {v.pickupLocation || '—'}
        <small>
          {v.dailyRate != null
            ? new Intl.NumberFormat('en-IN', {
                style: 'currency',
                currency: v.currency || 'INR',
                minimumFractionDigits: 0,
                maximumFractionDigits: 4,
              }).format(v.dailyRate) + '/day'
            : 'Rate not set'}
        </small>
      </span>
      <Badge status={v.status} />
    </>
  );
}
type AccessProps = {
  session: AdminSession;
  onSaved: (updated: Dealer) => void;
};

function AccountAccess({
  dealer,
  session,
  onSaved,
}: AccessProps & { dealer: Dealer }) {
  const action = accountAction(dealer);
  const [editing, setEditing] = useState<typeof action>();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  if (!action) return null;
  async function save() {
    if (busy || !reason.trim()) return;
    setBusy(true);
    try {
      const updated = await changeAccount(session, dealer, reason);
      onSaved(updated);
      setReason('');
      setEditing(undefined);
      setFeedback(
        updated.accountStatus === 'ACTIVE'
          ? 'Dealer reactivated.'
          : 'Dealer suspended.',
      );
    } catch (e) {
      setFeedback(
        e instanceof StaleRequest
          ? 'Account changed. Refresh before trying again.'
          : e instanceof Error
            ? e.message
            : 'Refresh to check the account.',
      );
    } finally {
      setBusy(false);
    }
  }
  const suspend = action === 'suspend';
  const title = suspend ? 'Suspend dealer' : 'Reactivate dealer';
  const style = suspend ? 'reject' : 'approve';
  return (
    <section className="account-access" aria-label="Account access">
      {feedback && <p role="status">{feedback}</p>}
      {editing !== action ? (
        <div className="decisions">
          <button
            type="button"
            className={style}
            disabled={dealer.accountVersion == null}
            onClick={() => {
              setFeedback('');
              setEditing(action);
            }}
          >
            {title}
          </button>
        </div>
      ) : (
        <div className="decision">
          <h3>{title}?</h3>
          <p>
            {suspend
              ? 'Suspension hides the fleet and blocks new bookings. KYC approval stays unchanged.'
              : 'Reactivation restores dealer access and makes eligible vehicles visible again.'}
          </p>
          <label htmlFor="account-reason">
            Reason for {suspend ? 'suspension' : 'reactivation'}
          </label>
          <textarea
            id="account-reason"
            placeholder="This reason will be shared with the dealer"
            value={reason}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            rows={3}
          />
          <div className="decisions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setReason('');
                setFeedback('');
                setEditing(undefined);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className={style}
              onClick={save}
              disabled={busy || !reason.trim()}
            >
              {busy
                ? 'Saving…'
                : suspend
                  ? 'Confirm suspension'
                  : 'Confirm reactivation'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function Business({
  profile,
  view,
  session,
  onSaved,
}: AccessProps & {
  profile: Profile;
  view: (id: string) => void;
}) {
  const d = profile.dealer;
  const fields = [
    ['Business type', d.businessType],
    ['Legal name', d.legalName],
    ['Branch', d.branch],
    ['Contact person', d.contactName],
    ['Mobile', d.phone],
    ['Email', d.email],
    [
      'Address',
      [d.address, d.city, d.state, d.postalCode].filter(Boolean).join(', '),
    ],
    [
      'Account status',
      d.accountStatus ? label(d.accountStatus) : 'Not activated',
    ],
  ];
  return (
    <>
      <article className="panel-box">
        <div className="dealer-summary">
          <Identity dealer={d} />
          <Badge status={d.kyc} />
          {d.applicationId && !['DRAFT', 'KYC_IN_PROGRESS'].includes(d.kyc) && (
            <button onClick={() => view(d.applicationId!)}>
              View KYC request →
            </button>
          )}
        </div>
        <dl>
          {fields.map(([title, value]) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{value || '—'}</dd>
            </div>
          ))}
        </dl>
        <AccountAccess
          key={d.id}
          dealer={d}
          session={session}
          onSaved={onSaved}
        />
      </article>
      <article className="panel-box">
        <div className="box-title">
          <h2>Fleet · {d.vehicles}</h2>
        </div>
        {profile.fleet.map((v) => (
          <div className="vehicle-row" key={v.id}>
            <VehicleInfo vehicle={v} />
          </div>
        ))}
        {!profile.fleet.length && <p>No vehicles on this page.</p>}
      </article>
    </>
  );
}
type Props = {
  accessCount?: number;
  session: AdminSession;
  url: URL;
  go: (path: string) => void;
  view: (id: string) => void;
};
export default function Dealers({
  session,
  url,
  go,
  view,
  accessCount,
}: Props) {
  const id = url.pathname.split('/')[2];
  const query = url.searchParams;
  const fromFleet = id && query.get('from') === 'fleet';
  const search = query.get('search') || '';
  const approved = query.get('approved') === 'true';
  const pageKey = id ? 'fleetPage' : 'page';
  const n = Number(query.get(pageKey));
  const page = Number.isSafeInteger(n) && n > 0 ? n - 1 : 0;
  const [data, setData] = useState<Directory | Profile>();
  const [error, setError] = useState('');
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setData(undefined);
    dealerPage(session, id, page, search, approved, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e.message || 'Unable to load dealers.');
      });
    return () => controller.abort();
  }, [session, id, page, search, approved, revision]);
  const total = !data
    ? 0
    : 'items' in data
      ? data.totalItems
      : data.dealer.vehicles;
  const pages = Math.ceil(total / 10);
  function navigate(nextId?: string, changes: Record<string, string> = {}) {
    const params = new URLSearchParams(query);
    params.delete('fleetPage');
    for (const [key, value] of Object.entries(changes))
      if (value) params.set(key, value);
      else params.delete(key);
    go(
      '/dealers' +
        (nextId ? '/' + nextId : '') +
        (params.size ? '?' + params : ''),
    );
  }
  return (
    <div className="overview directory">
      <div className="box-title">
        <button
          onClick={() =>
            fromFleet
              ? go('/fleet?' + (query.get('back') || ''))
              : id
                ? navigate()
                : go('/dashboard')
          }
        >
          ←{' '}
          {fromFleet
            ? 'Fleet'
            : id && query.has('access')
              ? 'Account requests'
              : id
                ? 'Dealers'
                : 'Dashboard'}
        </button>
        <button onClick={() => refresh((x) => x + 1)}>Refresh ↻</button>
      </div>
      <div className="dealer-banner">
        <h1>{id ? 'Business details' : 'Dealers'}</h1>
        <p>
          {id
            ? 'Business profile, KYC status and fleet'
            : (approved ? 'Approved dealers' : 'All dealers') +
              (data ? ' · ' + total : '')}
        </p>
      </div>
      {(!id ||
        (data &&
          'dealer' in data &&
          data.dealer.accountStatus === 'SUSPENDED')) && (
        <button
          className="access-link"
          onClick={() => go('/dealers?access=true')}
        >
          Reactivation & support requests{' '}
          {accessCount != null && '· ' + accessCount} →
        </button>
      )}
      {!id && (
        <form
          className="dealer-tools"
          onSubmit={(e) => {
            e.preventDefault();
            navigate(undefined, {
              search: String(
                new FormData(e.currentTarget).get('search'),
              ).trim(),
              page: '',
            });
          }}
        >
          <input
            aria-label="Search dealers"
            name="search"
            maxLength={100}
            defaultValue={search}
            placeholder="Business, contact, city or mobile"
          />
          <button>Search</button>
          <select
            aria-label="KYC filter"
            value={approved ? 'true' : ''}
            onChange={(e) =>
              navigate(undefined, { approved: e.target.value, page: '' })
            }
          >
            <option value="">All dealers</option>
            <option value="true">Approved</option>
          </select>
        </form>
      )}
      {error ? (
        <div role="alert" className="console-error">
          {error}
          <button onClick={() => refresh((x) => x + 1)}>Retry</button>
        </div>
      ) : !data ? (
        <p role="status">Loading…</p>
      ) : 'dealer' in data ? (
        <Business
          profile={data}
          view={view}
          session={session}
          onSaved={(dealer) =>
            setData((current) =>
              current === data ? { ...data, dealer } : current,
            )
          }
        />
      ) : (
        <article className="panel-box">
          <div className="directory-row directory-labels">
            <span>Business</span>
            <span>Contact</span>
            <span>KYC / account</span>
            <span>Fleet</span>
          </div>
          {data.items.map((d) => (
            <button
              key={d.id}
              className="directory-row"
              onClick={() => navigate(d.id)}
            >
              <Identity dealer={d} />
              <span>
                {d.contactName || '—'}
                <small>{d.phone}</small>
              </span>
              <span className="dealer-status">
                <Badge status={d.kyc} />
                {d.accountStatus === 'SUSPENDED' && (
                  <Badge status="SUSPENDED" />
                )}
              </span>
              <span>
                {d.vehicles} {d.vehicles === 1 ? 'vehicle' : 'vehicles'}
              </span>
              <span>View details →</span>
            </button>
          ))}
          {!data.items.length && <p>No dealers found.</p>}
        </article>
      )}
      {data && (pages > 1 || page > 0) && (
        <div className="directory-pages">
          <button
            disabled={!page}
            onClick={() => navigate(id, { [pageKey]: String(page) })}
          >
            ← Previous
          </button>
          Page {page + 1} of {Math.max(1, pages)}
          <button
            disabled={page + 1 >= pages}
            onClick={() => navigate(id, { [pageKey]: String(page + 2) })}
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
}

export function Fleet({ session, url, go }: Omit<Props, 'view'>) {
  const query = url.searchParams;
  const search = query.get('search') || '';
  const status = query.get('status') || '';
  const n = Number(query.get('page'));
  const page = Number.isSafeInteger(n) && n > 0 ? n - 1 : 0;
  const [result, setResult] = useState<FleetResult>();
  const [revision, reload] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setResult(undefined);
    fleetPage(session, page, search, status, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e.message || 'Fleet unavailable.');
      });
    return () => controller.abort();
  }, [session, page, search, status, revision]);
  function navigate(next: number, term = search, filter = status) {
    const params = new URLSearchParams({ page: String(next + 1) });
    if (term) params.set('search', term);
    if (filter) params.set('status', filter);
    go('/fleet?' + params);
  }
  const pages = Math.ceil((result?.totalItems || 0) / 10);
  return (
    <div className="overview directory">
      <div className="box-title">
        <button onClick={() => go('/dashboard')}>← Dashboard</button>
        <button onClick={() => reload((x) => x + 1)}>Refresh ↻</button>
      </div>
      <div className="dealer-banner">
        <h1>Fleet</h1>
        <p>
          {status ? label(status) : 'All vehicles'}
          {result ? ' · ' + result.totalItems : ''}
        </p>
      </div>
      <form
        className="dealer-tools"
        onSubmit={(e) => {
          e.preventDefault();
          navigate(
            0,
            String(new FormData(e.currentTarget).get('search')).trim(),
          );
        }}
      >
        <input
          name="search"
          aria-label="Search fleet"
          placeholder="Model, registration or dealer"
          maxLength={100}
          defaultValue={search}
        />
        <button>Search</button>
        <select
          aria-label="Availability"
          value={status}
          onChange={(e) => navigate(0, search, e.target.value)}
        >
          <option value="">All statuses</option>
          {[
            'AVAILABLE',
            'RENTED',
            'MAINTENANCE',
            'INACTIVE',
            'DRAFT',
            'ARCHIVED',
          ].map((key) => (
            <option key={key} value={key}>
              {label(key)}
            </option>
          ))}
        </select>
      </form>
      {error ? (
        <div className="console-error" role="alert">
          {error}
          <button onClick={() => reload((x) => x + 1)}>Retry</button>
        </div>
      ) : !result ? (
        <p role="status">Loading fleet…</p>
      ) : (
        <article className="panel-box">
          <div className="vehicle-row fleet-grid directory-labels">
            <span>Vehicle</span>
            <span>Type / Fuel</span>
            <span>Pickup / Rate</span>
            <span>Availability</span>
            <span>Dealer</span>
          </div>
          {result.items.map(
            ({ vehicle, dealerId, businessName, phone, city, contactName }) => (
              <div className="vehicle-row fleet-grid" key={vehicle.id}>
                <VehicleInfo vehicle={vehicle} />
                <div className="fleet-owner">
                  {dealerId ? (
                    <button
                      onClick={() =>
                        go(
                          '/dealers/' +
                            dealerId +
                            '?from=fleet&back=' +
                            encodeURIComponent(query.toString()),
                        )
                      }
                    >
                      {businessName || 'Dealer profile'} →
                    </button>
                  ) : (
                    <b>Dealer unavailable</b>
                  )}
                  <small>
                    {[contactName, city].filter(Boolean).join(' · ')}
                  </small>
                  <small>{phone}</small>
                </div>
              </div>
            ),
          )}
          {!result.items.length && <p>No vehicles found.</p>}
        </article>
      )}
      {result && (page > 0 || pages > 1) && (
        <div className="directory-pages">
          <button disabled={!page} onClick={() => navigate(page - 1)}>
            ← Previous
          </button>
          Page {page + 1} of {Math.max(1, pages)}
          <button
            disabled={page + 1 >= pages}
            onClick={() => navigate(page + 1)}
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
}
