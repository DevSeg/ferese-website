export const QUOTE_VALIDITY_DAYS = 14;

export const nextQuoteNumber = (existingNumbers = [], date = new Date()) => {
  const year = date.getFullYear();
  const prefix = `QUO-${year}-`;
  const highest = existingNumbers.reduce((max, number) => {
    if (typeof number !== 'string' || !number.startsWith(prefix)) return max;
    const sequence = parseInt(number.slice(prefix.length), 10);
    return Number.isFinite(sequence) && sequence > max ? sequence : max;
  }, 0);
  return `${prefix}${String(highest + 1).padStart(3, '0')}`;
};
