import { PASTED_LINK_MAX_LENGTH } from './series.constants';

/** The earliest `publishedOn` accepted: LinkedIn launched in 2003. */
const EARLIEST_PUBLISHED_ON = '2003-01-01';
/** UTC+14 (Line Islands) is the time zone furthest ahead. */
const FURTHEST_AHEAD_MS = 14 * 60 * 60 * 1000;

/**
 * A pasted post's date as midnight UTC, or `undefined` unless it is a real
 * `YYYY-MM-DD` calendar date that is today or earlier somewhere on Earth.
 */
export function pastedPublishedAt(
  value: unknown,
  now = Date.now(),
): Date | undefined {
  if (typeof value !== 'string') return;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return;
  const latest = new Date(now + FURTHEST_AHEAD_MS).toISOString().slice(0, 10);
  if (value < EARLIEST_PUBLISHED_ON || value > latest) return;
  return date;
}

/**
 * The link to a pasted post as a normalised `https` address on linkedin.com
 * or a subdomain, or `undefined` for anything else: another scheme or host,
 * a lookalike (`linkedin.com.evil.test`, `evil-linkedin.com`), credentials,
 * a port, or a link longer than `PASTED_LINK_MAX_LENGTH`.
 */
export function pastedLink(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > PASTED_LINK_MAX_LENGTH)
    return;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return;
  }
  const host = url.hostname;
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    (host !== 'linkedin.com' && !host.endsWith('.linkedin.com')) ||
    host.split('.').some((label) => !label) ||
    url.href.length > PASTED_LINK_MAX_LENGTH
  )
    return;
  return url.href;
}
