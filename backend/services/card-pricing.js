const currencies = { US: 'USD', UK: 'GBP', CA: 'CAD' };

function priceTrade(card, region, format, amount) {
  if (typeof region !== 'string' || !Object.hasOwn(currencies, region) ||
      !card.regions.includes(region) || !['physical', 'ecode'].includes(format)) return null;

  const denomination = Number(amount);
  const regional = card.regionalRates?.get(region);
  const ratePerUnit = regional?.[format] ?? (region === 'US' ? card.rates[format] : 0);
  const nairaAmount = Math.round(denomination * ratePerUnit);
  if (!Number.isFinite(denomination) || denomination <= 0 ||
      !Number.isSafeInteger(nairaAmount) || nairaAmount <= 0) return null;

  return { region, currency: currencies[region], denomination, ratePerUnit, nairaAmount };
}

module.exports = { currencies, priceTrade };
