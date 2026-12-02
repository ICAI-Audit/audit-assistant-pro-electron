'use strict';

/**
 * S-12: inputs that reach Tally / ODBC connections. Tally runs on this computer or on
 * another machine in the office network, so hosts are limited to loopback, private
 * IPv4 ranges and single-label LAN machine names. Ports must be TCP port numbers.
 */

function isPrivateIPv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function isAllowedTallyHost(host) {
  if (host === undefined || host === null || host === '') return true; // module default (localhost)
  if (typeof host !== 'string') return false;
  const h = host.trim().toLowerCase();
  if (['localhost', '::1', '[::1]'].includes(h)) return true;
  if (isPrivateIPv4(h)) return true;
  // Single-label Windows machine name, e.g. "ACCOUNTS-PC".
  return /^[a-z0-9][a-z0-9-]{0,62}$/.test(h) && !/^\d+$/.test(h);
}

function assertTallyHost(host) {
  if (!isAllowedTallyHost(host)) {
    throw new Error('Tally host must be this computer, a private network address or a local machine name.');
  }
}

function parsePort(value, fallback) {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return fallback;
  const n = Number(typeof value === 'string' ? value.trim() : value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error('Port must be a whole number between 1 and 65535.');
  return n;
}

function assertFinancialYearStart(value) {
  const s = String(value ?? '').trim();
  if (!/^\d{4}$/.test(s) || Number(s) < 1990 || Number(s) > 2100) {
    throw new Error('Financial year must be a four-digit year.');
  }
  return Number(s);
}

module.exports = { assertFinancialYearStart, assertTallyHost, isAllowedTallyHost, parsePort };
