/**
 * Where the default assumptions come from. Update this with DEFAULT_ASSUMPTIONS.
 *
 * Off-price freight is a straight-line fit to the five multi-pallet LTL costs on the
 * WarehousingCosts page (2 pallets $650, 5 $1,250, 9 $1,700, 14 $2,600, 24 $4,400):
 * about $299 + $169 per pallet. Eight Walmart apparel lot titles average 404 units per
 * pallet space, which gives $0.42 per unit.
 */
export type Basis = 'published' | 'fitted' | 'check' | 'guess';
export const BASIS_LABEL: Record<Basis, string> = { published: 'Published figure', fitted: 'Fitted to published examples', check: 'Guess, loosely checked', guess: 'Guess' };

export interface Source { what: string; value: string; basis: Basis; note: string; links: { label: string; url: string }[] }
export const SOURCES: Source[] = [
  {
    what: 'Auction fee', value: '10% of the sale, no fee per lot', basis: 'published',
    note: 'B-Stock Supply publishes a 10% premium paid by the buyer. It covers the $50 listing fee on lots of $500 or more. The app counts the premium as your cost, because buyers bid less to make room for it. Large retailers negotiate their own terms, which are not public.',
    links: [{ label: 'B-Stock seller guide', url: 'https://bstock.com/blog/selling-basics-getting-started-selling-on-b-stock-supply/' }],
  },
  {
    what: 'Off-price freight', value: '$300 per shipment and $0.42 per unit', basis: 'fitted',
    note: 'Based on example costs for 2 to 24 pallets over 800 miles, at about 400 apparel units per pallet (the average in eight Walmart lot titles). The source calls its costs directional, not quotes. This may be low: truck rates were higher in early December, and boxed shoes take more room.',
    links: [{ label: 'WarehousingCosts, October 2026', url: 'https://warehousingcosts.com/guides/ltl-vs-ftl-shipping-costs' }, { label: 'DAT truck rates, December 2026', url: 'https://ajot.com/news/dat-spot-truckload-data-for-nov-28-dec-4-2026-week-49' }],
  },
  {
    what: 'Off-price sale price', value: '27% of cost', basis: 'check',
    note: 'One liquidation company says off-price buyers often pay 20% to 40% of wholesale cost. It names no data and sells this service, so the number was left alone.',
    links: [{ label: 'Liquidate Products', url: 'https://liquidateproducts.com/blog/how-apparel-fashion-brands-can-recover-value-from-unsold-seasonal-stock/' }],
  },
  {
    what: 'Auction sale price', value: '22% of cost', basis: 'check',
    note: 'No reliable closing prices for apparel or shoes were found. Two shoe lots described on a reseller blog sold for about 12% of retail, or roughly 24% of cost if cost is half of retail. The one large study found 26% of retail, but for electronics.',
    links: [
      { label: 'PalletIQ shoe lots', url: 'https://palletiqai.com/blog/profit-margins-on-shoe-liquidation-pallets-p-l-guide' },
      { label: 'University of Maryland study', url: 'https://api.drum.lib.umd.edu/server/api/core/bitstreams/7ed077ac-d956-4d6a-8da6-689ec99b064e/content' },
    ],
  },
  { what: 'Auction freight', value: '$0, the buyer pays', basis: 'check', note: 'B-Stock says either side may pay, depending on the lot.', links: [{ label: 'B-Stock shipping FAQ', url: 'https://bstock.com/faq/seller-faq/seller-shipping/who-pays-shipping-is-it-included-in-the-purchase-price/' }] },
  { what: 'Everything else', value: 'Rescue, outlet, donation, off-price fee, handling, days, and the category, condition and mixed-lot adjustments', basis: 'guess', note: 'No public figure was used. Your own records are the right source.', links: [] },
];
