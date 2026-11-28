export class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export const requireValue = (ok, message, status = 400) => {
  if (!ok) throw new AppError(message, status);
};
export const now = () => new Date().toISOString();
export const parse = (row) =>
  row ? { ...JSON.parse(row.body ?? '{}'), ...row, body: undefined } : null;
export const positive = (value) => Number.isFinite(Number(value)) && Number(value) > 0;
export function publicImage(url) {
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[|0\.)/i.test(u.hostname) &&
      u.hostname.includes('.')
    );
  } catch {
    return false;
  }
}
