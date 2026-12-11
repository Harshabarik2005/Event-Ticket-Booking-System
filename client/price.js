const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function formatPrice(amount) {
  return currency.format(amount);
}
