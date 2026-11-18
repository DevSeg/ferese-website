// Invoice number + customer helpers shared by the invoice generator.

export const PRODUCTION_DAYS = ['1-3 days', '5-7 days', '7-14 days', '15-30 days'];

export const nextInvoiceNumber = (existingNumbers = [], date = new Date()) => {
  const year = date.getFullYear();
  const prefix = `INV-${year}-`;
  const highest = existingNumbers.reduce((max, num) => {
    if (typeof num !== 'string' || !num.startsWith(prefix)) return max;
    const seq = parseInt(num.slice(prefix.length), 10);
    return Number.isFinite(seq) && seq > max ? seq : max;
  }, 0);
  return `${prefix}${String(highest + 1).padStart(3, '0')}`;
};

export const formatDate = (value) => {
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
};

export const formatDateShort = (value) => {
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB');
};
