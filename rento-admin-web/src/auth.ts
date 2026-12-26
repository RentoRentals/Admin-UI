const storageKey = 'rento.admin.refresh';
export const earlyRefreshMs = 60_000;

type Identity = { userId: string; email: string; role: string };
type Login = {
  user: Identity;
  accessToken: string;
  expiresAt: string;
  refreshToken: string;
};
export type Admin = { email: string; userId: string; refreshAt: number };

export class AuthError extends Error {
  constructor(
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }
}

async function request<T>(
  endpoint: string,
  body?: object,
  token?: string,
): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' });
  if (body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', 'Bearer ' + token);
  try {
    const response = await fetch('/api/v1/auth/' + endpoint, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body && JSON.stringify(body),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
    if (response.status === 401 || response.status === 403) {
      throw new AuthError(
        endpoint === 'admin/login'
          ? 'Check your admin email and password.'
          : 'Your session has expired. Sign in again.',
      );
    }
    if (response.status === 429)
      throw new AuthError('Too many attempts. Try again later.', true);
    if (!response.ok)
      throw new AuthError('Authentication is unavailable. Please retry.', true);
    return response.status === 204 ? (undefined as T) : await response.json();
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError(
      'Cannot reach Rento Auth. Check your connection and retry.',
      true,
    );
  }
}

export class AdminSession {
  private current?: Admin;
  private accessToken?: string;

  authorization() {
    if (!this.accessToken || !this.current)
      throw new AuthError('Sign in again.');
    return 'Bearer ' + this.accessToken;
  }

  private pending?: Promise<Admin>;
  private generation = 0;

  constructor(
    private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  ) {}

  hasSession() {
    return !!this.storage.getItem(storageKey);
  }

  login(email: string, password: string) {
    return this.authenticate('admin/login', { email: email.trim(), password });
  }

  refresh() {
    if (this.pending) return this.pending;
    const refreshToken = this.storage.getItem(storageKey);
    if (!refreshToken) return Promise.reject(new AuthError('Sign in again.'));
    const job = this.authenticate('refresh', { refreshToken }).finally(() => {
      if (this.pending === job) this.pending = undefined;
    });
    this.pending = job;
    return job;
  }

  private async authenticate(endpoint: string, body: object) {
    const generation = ++this.generation;
    try {
      const login = await request<Login>(endpoint, body);
      const expires = Date.parse(login?.expiresAt);
      if (
        login?.user?.role !== 'ADMIN' ||
        !login.user.userId ||
        !login.accessToken ||
        !login.refreshToken ||
        !(expires > Date.now())
      ) {
        throw new AuthError('A valid administrator account is required.');
      }
      const me = await request<Identity>('me', undefined, login.accessToken);
      if (
        me?.role !== 'ADMIN' ||
        !me.email ||
        me.userId !== login.user.userId ||
        (this.current && this.current.userId !== me.userId)
      ) {
        throw new AuthError('Administrator access required.');
      }
      if (generation !== this.generation) throw new AuthError('Session ended.');
      this.storage.setItem(storageKey, login.refreshToken);
      this.accessToken = login.accessToken;
      this.current = {
        userId: me.userId,
        email: me.email,
        refreshAt: expires - earlyRefreshMs,
      };
      return this.current;
    } catch (error) {
      if (
        generation === this.generation &&
        !(error instanceof AuthError && error.retryable)
      ) {
        this.clear();
      }
      throw error;
    }
  }

  private clear() {
    this.generation++;
    this.accessToken = undefined;
    this.current = undefined;
    this.pending = undefined;
    this.storage.removeItem(storageKey);
  }

  async logout() {
    const refreshToken = this.storage.getItem(storageKey);
    this.clear();
    if (refreshToken) await request<void>('logout', { refreshToken });
  }
}
