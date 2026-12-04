// These labels identify variants whose region and amount rules fit Fliqo's selector.
// Keep the labels exact so a provider rename cannot silently alter eligibility.
const tiers = [
  ['iTunes', 'US', 'USA iTunes/Apple Card (300,400 & 500)', [300, 400, 500]],
  ['iTunes', 'US', 'USA iTunes /Apple 100 & 200', [100, 200]],
  ['iTunes', 'US', 'USA iTunes/Apple Card (below 100)', 10, 99],
  ['iTunes', 'US', 'USA iTunes/Apple Card (101-199 & 201-499)', 101, 199],
  ['iTunes', 'US', 'USA iTunes/Apple Card (101-199 & 201-499)', 201, 499],
  ['iTunes', 'US', 'USA iTunes/Apple Card (501 & Above)', 501, null],
  ['iTunes', 'US', 'USA iTunes/Apple e-code ( 100 - 500 )', 100, 500],
  ['iTunes', 'US', 'USA iTunes/Apple e-code (Below 100 )', 10, 99],
  ['iTunes', 'UK', 'UK iTunes Physical (100,200,300,400,500)', [100, 200, 300, 400, 500]],
  ['iTunes', 'UK', 'UK iTunes Physical 50', [50]],
  ['iTunes', 'UK', 'UK iTunes Ecode', 10, null],
  ['iTunes', 'CA', 'Canada iTunes Physical Card 100, 200, 300, 400 & 500', [100, 200, 300, 400, 500]],
  ['iTunes', 'CA', 'Canada iTunes Physical (10 - 99)', 10, 99],
  ['iTunes', 'CA', 'Canada iTunes Ecode', 10, null],
  ['iTunes', 'AU', 'Australia iTunes Physical Card (100) Above', 100, null],
  ['iTunes', 'AU', 'Australia iTunes Physical Card (10 - 99)', 10, 99],
  ['iTunes', 'AU', 'Australia iTunes Ecode', 10, null],
  ['iTunes', 'DE', 'Germany iTunes Physical 100 above', 100, null],
  ['iTunes', 'DE', 'Germany iTunes Physical (10 - 99)', 10, 99],
  ['iTunes', 'CH', 'Switzerland iTunes Physical 100 Above', 100, null],
  ['iTunes', 'CH', 'Switzerland iTunes Physical (10-99)', 10, 99],
  ['iTunes', 'CH', 'Switzerland iTunes Ecode', 10, null],
  ['Steam', 'US', 'USA Steam', 10, null],
  ['Steam', 'UK', 'UK Steam Giftcard', 10, null],
  ['Steam', 'CH', 'Switzerland Steam ( 20 above )', 20, null],
  ['Steam', 'CA', 'Canada Steam', 10, null],
  ['Steam', 'AU', 'Australia Steam', 20, null],
  ['Steam', 'EU', 'EURO Steam Giftcard', 10, null],
  ['Xbox', 'US', 'US XBOX Gift card', 10, null],
  ['Xbox', 'UK', 'UK XBOX Gift card', 10, null],
  ['Xbox', 'AU', 'Australia Xbox Gift Card', 25, null],
  ['Xbox', 'CA', 'CAD Xbox Gift Card', 25, null],
  ['GooglePlay', 'US', 'USA Google Play Physical', 10, null],
  ['GooglePlay', 'US', 'USA Google Play Ecode', 10, null],
  ['GooglePlay', 'UK', 'UK Google Play Physical Gift Card', 25, null],
  ['GooglePlay', 'UK', 'UK Google Play Ecode', 15, null],
  ['GooglePlay', 'CA', 'CAD Google Play Physical', 25, null],
  ['GooglePlay', 'AU', 'AUD Google Play Physical', 25, null],
  ['Amazon', 'US', 'USA Amazon E-code', 25, null],
  ['Amazon', 'US', 'USA Amazon Gift card ( 10-49 )', 10, 49],
  ['Amazon', 'UK', 'UK Amazon 50 Above', 50, null],
  ['Amazon', 'UK', 'UK Amazon (10-49)', 10, 49],
  ['Amazon', 'UK', 'UK Amazon E-code', 25, null],
  ['Amazon', 'CA', 'Canada Amazon', 25, null],
  ['Amazon', 'CA', 'Canada Amazon Ecode', 10, null],
  ['Amazon', 'DE', 'Germany Amazon', 25, null],
  ['Amazon', 'DE', 'Germany Amazon Ecode', 10, null],
  ['Amazon', 'AU', 'Australia Amazon', 10, null],
  ['Nike', 'US', 'USA Nike Gift Card (100 to 299 )', 100, 299],
  ['Nike', 'US', 'USA Nike Gift Card (300 Above )', 300, null],
  ['Nike', 'US', 'USA Nike Gift Card (Below 100)', 25, 99],
  ['Nike', 'US', 'USA NIKE ECODE (100 and above)', 100, null],
  ['Walmart', 'US', 'USA Walmart Physical 100 below', 10, 99],
  ['Walmart', 'US', 'USA Walmart Physical ( 100 - 299 )', 100, 299],
  ['Walmart', 'US', 'USA Walmart Physical ( 300 above )', 300, null],
  ['Walmart', 'US', 'USA Walmart e-code ($50 - $299)', 50, 299],
  ['Walmart', 'US', 'USA Walmart ecode ( 300 above )', 300, null],
  ['Roblox', 'US', 'USA Roblox Gift Card (25 & Above)', 25, null],
  ['PlayStation', 'US', 'USA Play Station Card', 20, null],
  ['GameStop', 'US', 'GAMESTOP Gift card (100)', [100]],
  ['eBay', 'US', 'USA eBay Physical 100', [100]],
  ['eBay', 'US', 'USA eBay Physical 200', [200]],
  ['eBay', 'US', 'USA eBay Physical (50-99)', 50, 99],
  ['Target', 'US', 'USA Target Gift Card ( 100 -400)', 100, 400]
];

function parsePrestmitPage(page) {
  const script = page.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  const variants = script && JSON.parse(script[1]).props?.pageProps?.initialData?.sellableGiftcards;
  if (!Array.isArray(variants)) throw new Error('Prestmit public rates are missing.');

  const byName = new Map(variants.map(variant => [variant.name.trim().replace(/\s+/g, ' '), variant]));
  const formats = { Physical: 'physical', Ecode: 'ecode', 'Physical and Ecode': 'any' };
  const quotes = [];
  for (const [cardType, region, name, lower, upper] of tiers) {
    const variant = byName.get(name);
    const format = formats[variant?.form];
    if (!format || !Number.isFinite(variant.rate) || variant.rate <= 0 ||
        !Number.isFinite(variant.minimum)) continue;
    const allowedAmounts = Array.isArray(lower) ? lower.filter(amount => amount >= variant.minimum) : [];
    const amountRanges = Array.isArray(lower) ? [] : [{ min: Math.max(lower, variant.minimum), max: upper }];
    quotes.push({ cardType, region, format, rate: variant.rate, allowedAmounts, amountRanges });
  }
  if (!quotes.length) throw new Error('No mapped Prestmit rates were found.');
  return quotes;
}

module.exports = { parsePrestmitPage };
