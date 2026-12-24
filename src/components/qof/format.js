const whole = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const pounds = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });
const pence = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });

const real = (value) => Number.isFinite(value);
// Rounding a tiny negative would print "-£0".
const tidy = (value) => (Math.abs(value) < 0.5 ? 0 : value);

export const count = (value) => (real(value) ? whole.format(tidy(value)) : '–');
export const money = (value) => (real(value) ? pounds.format(tidy(value)) : '–');
export const exactMoney = (value) => (real(value) ? pence.format(value) : '–');
export const percent = (value, places = 1) => (real(value) ? `${value.toFixed(places)}%` : '–');
export const points = (value) => (real(value) ? String(Number(value.toFixed(1))) : '–');
export const plural = (value, one, many = `${one}s`) => `${count(value)} ${Math.round(value) === 1 ? one : many}`;
export const day = (value) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const joined = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
