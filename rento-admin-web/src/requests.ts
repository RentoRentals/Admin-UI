import type { AdminSession } from './auth.ts';

export const labels = {
  SUBMITTED: 'Awaiting review',
  UNDER_REVIEW: 'Under review',
  CHANGES_REQUESTED: 'Changes required',
  APPROVED: 'Approved',
  REJECTED: 'Declined',
};
export const actions = {
  approve: 'Approve',
  'request-changes': 'Request changes',
  reject: 'Decline',
  reopen: 'Reopen application',
};
const outcomes = {
  approve: 'APPROVED',
  'request-changes': 'CHANGES_REQUESTED',
  reject: 'REJECTED',
  reopen: 'CHANGES_REQUESTED',
};
export const filters = { 'needs-review': 'Needs review', all: 'All requests' };
export type Filter = keyof typeof filters;
export type Status = keyof typeof labels;
export const pending = (status: string) =>
  status === 'SUBMITTED' || status === 'UNDER_REVIEW';
export type Action = keyof typeof actions;
export function actionsFor(status: string): Action[] {
  if (status === 'REJECTED') return ['reopen'];
  return pending(status) ? ['approve', 'request-changes', 'reject'] : [];
}
export type Application = {
  id: string;
  version: number;
  status: string;
  businessName: string;
  businessType?: string;
  legalName?: string;
  branchName?: string;
  contactName: string;
  email?: string;
  phone: string;
  address: {
    line1: string;
    line2?: string;
    city: string;
    district?: string;
    state: string;
    postalCode: string;
    countryCode: string;
  };
  updatedAt?: string;
  documents?: {
    id: string;
    documentType: string;
    fileName: string;
    status: string;
  }[];
  reviewHistory: {
    decision: string;
    occurredAt: string;
    reason?: string;
    requestedChanges?: string[];
  }[];
};
export type Page = {
  items: Application[];
  page: number;
  totalPages: number;
  totalItems: number;
};

export function submittedAt(item: Application) {
  const times = item.reviewHistory
    .filter((event) => event.decision === 'SUBMITTED')
    .map((event) => Date.parse(event.occurredAt))
    .filter(Number.isFinite);
  return times.length
    ? new Date(Math.max(...times)).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      })
    : 'Unavailable';
}

export function decisionBody(action: Action, reason: string, changes: string) {
  if (action === 'approve') return {};
  reason = reason.trim();
  if (!reason || reason.length > 2000)
    throw new Error('Enter a reason of up to 2,000 characters.');
  if (action === 'reject') return { reason };
  const requestedChanges = changes
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (
    !requestedChanges.length ||
    requestedChanges.some((line) => line.length > 500)
  ) {
    throw new Error(
      'Enter at least one correction. Use up to 500 characters per line.',
    );
  }
  return { reason, requestedChanges };
}

export class StaleRequest extends Error {
  constructor() {
    super('This request changed. Check the latest details before deciding.');
  }
}

const base = '/api/v1/admin/dealer-applications';

async function call<T>(
  session: AdminSession,
  path: string,
  options: { signal?: AbortSignal; key?: string; body?: object } = {},
): Promise<T> {
  const headers = new Headers({
    Authorization: session.authorization(),
    Accept: 'application/json',
  });
  if (options.key) headers.set('Idempotency-Key', options.key);
  if (options.body) headers.set('Content-Type', 'application/json');
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(base + path, {
    method: options.key ? 'POST' : 'GET',
    headers,
    redirect: 'error',
    cache: 'no-store',
    body: options.body && JSON.stringify(options.body),
    signal: options.signal
      ? AbortSignal.any([timeout, options.signal])
      : timeout,
  }).catch(() => {
    throw new Error(
      'Admin Service did not respond. Refresh to check the latest status.',
    );
  });
  if (response.status === 409 || response.status === 412)
    throw new StaleRequest();
  if (response.status === 401 || response.status === 403)
    throw new Error('Access denied. Sign in again with an admin account.');
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    if (error?.code === 'ONBOARDING_DOCUMENT_POLICY_NOT_CONFIGURED')
      throw new Error(
        'Dealer Service has disabled approval until its document policy is configured.',
      );
    throw new Error(
      'Admin Service could not confirm the request. Refresh to check its status.',
    );
  }
  return response.json().catch(() => {
    throw new Error(
      'Invalid response from Admin Service. Refresh to check its status.',
    );
  });
}

export async function listRequests(
  session: AdminSession,
  status: Status | 'DRAFT' | undefined,
  page: number,
  signal?: AbortSignal,
  size = 10,
) {
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  query.set('page', String(page));
  query.set('size', String(size));
  const data = await call<Page>(session, '?' + query, { signal });
  if (
    !Array.isArray(data?.items) ||
    data.page !== page ||
    !Number.isInteger(data.totalPages) ||
    !Number.isInteger(data.totalItems) ||
    data.items.some(
      (item) =>
        !item?.id ||
        (status
          ? item.status !== status
          : !Object.hasOwn(labels, item.status) && item.status !== 'DRAFT') ||
        !Array.isArray(item.reviewHistory),
    )
  ) {
    throw new Error('Unexpected dealer list. Refresh to try again.');
  }
  return data;
}

export function eventTime(value?: string) {
  const time = Date.parse(value ?? '');
  return Number.isFinite(time)
    ? new Date(time).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      })
    : 'Unavailable';
}

export function lastUpdate(item: Application) {
  // Older Dealer instances only provide the review timeline.
  return eventTime(item.updatedAt ?? item.reviewHistory.at(-1)?.occurredAt);
}

export async function pendingCount(session: AdminSession, signal: AbortSignal) {
  const pages = await Promise.all(
    (['SUBMITTED', 'UNDER_REVIEW'] as const).map((status) =>
      listRequests(session, status, 0, signal, 1),
    ),
  );
  return pages[0].totalItems + pages[1].totalItems;
}

const pageSize = 10;
export async function queuePage(
  session: AdminSession,
  filter: Filter,
  page: number,
  signal: AbortSignal,
): Promise<Page> {
  const offset = page * pageSize;
  let totalItems: number;
  let items: Application[];
  if (filter === 'needs-review') {
    // One status per API call. Fill the page with submitted, then in-review requests.
    const submitted = await listRequests(session, 'SUBMITTED', page, signal);
    const start = Math.max(0, offset - submitted.totalItems);
    const index = Math.floor(start / pageSize);
    const reviewing = await listRequests(
      session,
      'UNDER_REVIEW',
      index,
      signal,
      submitted.items.length === pageSize ? 1 : pageSize,
    );
    totalItems = submitted.totalItems + reviewing.totalItems;
    items = [...submitted.items, ...reviewing.items.slice(start % pageSize)];
    if (items.length < pageSize && index + 1 < reviewing.totalPages) {
      const more = await listRequests(
        session,
        'UNDER_REVIEW',
        index + 1,
        signal,
      );
      items.push(...more.items);
    }
    items = items.slice(0, pageSize);
  } else {
    // Preserve creation order across decisions. Exclude drafts before applying UI pagination.
    const [first, drafts] = await Promise.all([
      listRequests(session, undefined, 0, signal, 50),
      listRequests(session, 'DRAFT', 0, signal, 1),
    ]);
    totalItems = Math.max(0, first.totalItems - drafts.totalItems);
    const visible = first.items.filter((item) => item.status !== 'DRAFT');
    for (
      let i = 1;
      i < first.totalPages &&
      visible.length < offset + pageSize &&
      offset < totalItems;
      i++
    ) {
      const next = await listRequests(session, undefined, i, signal, 50);
      visible.push(...next.items.filter((item) => item.status !== 'DRAFT'));
    }
    items = visible.slice(offset, offset + pageSize);
  }
  return {
    items,
    page,
    totalItems,
    totalPages: Math.ceil(totalItems / pageSize),
  };
}

export async function getRequest(
  session: AdminSession,
  id: string,
  signal?: AbortSignal,
) {
  const data = await call<Application>(session, '/' + encodeURIComponent(id), {
    signal,
  });
  if (
    data?.id !== id ||
    !Number.isInteger(data.version) ||
    !data.address ||
    !Array.isArray(data.reviewHistory)
  ) {
    throw new Error('Incomplete request details. Refresh to try again.');
  }
  return data;
}

export async function decide(
  session: AdminSession,
  viewed: Application,
  action: Action,
  reason: string,
  changes: string,
) {
  const body = decisionBody(action, reason, changes);
  const path = '/' + encodeURIComponent(viewed.id) + '/';
  if (!actionsFor(viewed.status).includes(action)) throw new StaleRequest();
  let current = await getRequest(session, viewed.id);
  if (current.version !== viewed.version || current.status !== viewed.status)
    throw new StaleRequest();
  if (current.status === 'SUBMITTED') {
    current = await call<Application>(session, path + 'start-review', {
      body: { version: viewed.version },
      key: crypto.randomUUID(),
    });
    if (current?.id !== viewed.id || current.version !== viewed.version + 1)
      throw new StaleRequest();
  }
  const required = action === 'reopen' ? 'REJECTED' : 'UNDER_REVIEW';
  if (current.status !== required) throw new StaleRequest();
  const result = await call<Application>(session, path + action, {
    key: crypto.randomUUID(),
    body: { ...body, version: current.version },
  });
  if (
    result?.id !== viewed.id ||
    result.status !== outcomes[action] ||
    result.version !== current.version + 1
  ) {
    throw new StaleRequest();
  }
  return result;
}

export async function overview(session: AdminSession, signal: AbortSignal) {
  const [recent, counts] = await Promise.all([
    queuePage(session, 'all', 0, signal),
    Promise.all(
      (Object.keys(labels) as Status[]).map(async (status) => {
        const { totalItems } = await listRequests(
          session,
          status,
          0,
          signal,
          1,
        );
        return [status, totalItems] as const;
      }),
    ),
  ]);
  const totals = Object.fromEntries(counts) as Record<Status, number>;
  return {
    totals,
    pending: totals.SUBMITTED + totals.UNDER_REVIEW,
    total: counts.reduce((sum, [, count]) => sum + count, 0),
    recent: recent.items.slice(0, 3),
  };
}

export type Dealer = {
  id: string;
  applicationId?: string;
  businessName?: string;
  businessType?: string;
  legalName?: string;
  contactName?: string;
  phone: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  branch?: string;
  accountStatus?: string;
  accountVersion?: number;
  kyc: string;
  vehicles: number;
};
export type Vehicle = {
  id: string;
  make?: string;
  model?: string;
  registrationNumber: string;
  vehicleType?: string;
  fuelType?: string;
  pickupLocation?: string;
  dailyRate?: number;
  currency?: string;
  status: string;
};
export type Directory = { items: Dealer[]; totalItems: number };
export type Profile = { dealer: Dealer; fleet: Vehicle[] };
export function accountAction(dealer: Dealer) {
  if (dealer.kyc !== 'APPROVED') return;
  if (dealer.accountStatus === 'ACTIVE') return 'suspend';
  if (dealer.accountStatus === 'SUSPENDED') return 'reactivate';
}

export async function changeAccount(
  session: AdminSession,
  dealer: Dealer,
  reason: string,
) {
  const action = accountAction(dealer);
  const version = dealer.accountVersion;
  if (!action || version == null || !Number.isInteger(version))
    throw new StaleRequest();
  if (!reason.trim() || reason.length > 500)
    throw new Error('Enter a reason of up to 500 characters.');
  const updated = await call<Dealer>(
    session,
    '/directory/' + encodeURIComponent(dealer.id) + '/' + action,
    {
      key: crypto.randomUUID(),
      body: { version, reason: reason.trim() },
    },
  );
  if (
    updated?.id !== dealer.id ||
    updated.accountVersion !== version + 1 ||
    updated.kyc !== 'APPROVED' ||
    updated.accountStatus !== (action === 'suspend' ? 'SUSPENDED' : 'ACTIVE')
  ) {
    throw new StaleRequest();
  }
  return updated;
}

export type AccessRequest = {
  id: string;
  dealerId: string;
  businessName: string;
  message: string;
  submittedAt: string;
  kind: 'REACTIVATION' | 'SUPPORT';
  suspensionReason?: string;
};
export function accessQueue(
  session: AdminSession,
  page: number,
  signal?: AbortSignal,
  size = 10,
) {
  return call<{ items: AccessRequest[]; totalItems: number }>(
    session,
    '/directory/access-requests?page=' + page + '&size=' + size,
    { signal },
  );
}
export async function resolveAccess(
  session: AdminSession,
  request: AccessRequest,
  action: 'approve' | 'reject' | 'reply',
  input: string,
) {
  const reason = input.trim();
  if (!reason || input.length > 500)
    throw new Error('Enter a response of up to 500 characters.');
  if ((request.kind === 'SUPPORT') !== (action === 'reply'))
    throw new StaleRequest();
  const result = await call<{
    status: string;
    reactivation?: { id: string; status: string };
    support?: { id: string; status: string };
  }>(
    session,
    '/directory/' +
      encodeURIComponent(request.dealerId) +
      '/access-requests/' +
      encodeURIComponent(request.id) +
      '/' +
      action,
    { key: crypto.randomUUID(), body: { reason } },
  );
  if (action === 'approve') {
    if (result?.status !== 'ACTIVE') throw new StaleRequest();
  } else {
    const record = action === 'reply' ? result?.support : result?.reactivation;
    if (
      (result?.status !== 'SUSPENDED' &&
        !(action === 'reply' && result?.status === 'ACTIVE')) ||
      record?.id !== request.id ||
      record.status !== (action === 'reply' ? 'ANSWERED' : 'REJECTED')
    )
      throw new StaleRequest();
  }
}

export function dealerPage(
  session: AdminSession,
  id: string | undefined,
  page: number,
  search: string,
  approved: boolean,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ page: String(page), size: '10' });
  if (id)
    return call<Profile>(
      session,
      '/directory/' + encodeURIComponent(id) + '?' + query,
      { signal },
    );
  if (search) query.set('search', search);
  if (approved) query.set('approved', 'true');
  return call<Directory>(session, '/directory?' + query, { signal });
}

export type FleetResult = {
  totalItems: number;
  items: {
    vehicle: Vehicle;
    dealerId?: string;
    businessName?: string;
    phone?: string;
    contactName?: string;
    city?: string;
  }[];
};

export async function fleetPage(
  session: AdminSession,
  page: number,
  search: string,
  status: string,
  signal: AbortSignal,
  size = 10,
) {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (search) query.set('search', search);
  if (status) query.set('status', status);
  const result = await call<FleetResult>(session, '/directory/fleet?' + query, {
    signal,
  });
  if (
    !Array.isArray(result?.items) ||
    !Number.isSafeInteger(result.totalItems) ||
    result.totalItems < result.items.length ||
    result.items.some(
      (item) =>
        !item?.vehicle?.id ||
        !item.vehicle.registrationNumber ||
        !item.vehicle.status ||
        (status && status !== item.vehicle.status),
    )
  )
    throw new Error('Unexpected fleet response. Refresh to try again.');
  return result;
}

export async function fleetSummary(session: AdminSession, signal: AbortSignal) {
  return Promise.all(
    [
      '',
      'AVAILABLE',
      'RENTED',
      'MAINTENANCE',
      'DRAFT',
      'INACTIVE',
      'ARCHIVED',
    ].map(async (status) => {
      const { totalItems } = await fleetPage(session, 0, '', status, signal, 1);
      return { status, totalItems };
    }),
  );
}
