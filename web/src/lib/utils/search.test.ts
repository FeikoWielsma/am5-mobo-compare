import { describe, expect, it } from 'vitest';
import { bifurcationLabel, filterMobos, matchesQuickFilters, sortMobos } from '../table_logic';
import { matchesQuery, parseSearchQuery, unknownTerms } from './query_parser';

const board = (id: string, typed: object, rest: object = {}) => ({ id, brand: 'MSI', model: id, chipset: 'B850', specs: {}, typed, ...rest });
const cheap = board('Cheap', { price_usd: 120, wireless: 'MT7922 (Wi-Fi 6E)', audio_codec: 'ALC897', clear_cmos_btn: null });
const dear = board('Dear', { price_usd: 700, wireless: 'MT7925 (Wi-Fi 7)', audio_codec: 'ALC4080', clear_cmos_btn: true });
const unpriced = board('Unpriced', { price_usd: null, wireless: 'None' });
const all = [cheap, dear, unpriced];

/** What the catalog does: words to the text search, the rest to the query matcher. */
function search(query: string) {
  const parsed = parseSearchQuery(query);
  return filterMobos(
    all.filter((b) => matchesQuery(b, { ...parsed, freeText: [] })),
    { search: parsed.freeText.join(' ') }
  ).map((b) => b.id);
}

describe('search', () => {
  it.each([
    ['price<350', ['Cheap']],
    ['wifi:7', ['Dear']],
    ['wifi:6e', ['Cheap']],
    ['msi price>500', ['Dear']],
    ['audio:alc4080', ['Dear']],
    ['has:clear_cmos', ['Dear']],
    ['no:wifi', ['Unpriced']],
    ['cheap', ['Cheap']]
  ])('%s', (query, ids) => expect(search(query)).toEqual(ids));

  it('reports terms it does not know instead of dropping every board', () => {
    expect(unknownTerms(parseSearchQuery('has:rainbow socket:am5 price<350'))).toEqual(['socket:am5', 'has:rainbow']);
    expect(search('has:rainbow')).toHaveLength(3);
  });
});

it('the Wi-Fi 7 filter ignores a 7 in a chip name', () => {
  expect(all.filter((b) => matchesQuickFilters(b, { wifi7: true }))).toEqual([dear]);
});

it('sorts boards without a value last in both directions', () => {
  const keys = { dyn1: 'typed.price_usd' };
  const order = (direction: 'asc' | 'desc') => sortMobos(all, { column: 'dyn1', direction }, keys).map((b) => b.id);
  expect(order('asc')).toEqual(['Cheap', 'Dear', 'Unpriced']);
  expect(order('desc')).toEqual(['Dear', 'Cheap', 'Unpriced']);
});

it('names the bifurcation the sheet states, and none for unrelated lane notes', () => {
  const lanes = (comment: string, pcie_x16_lanes = '5x16') =>
    bifurcationLabel({ typed: { pcie_x16_lanes }, specs: { Expansion: { 'PCIe Slots': { 'Physical x16': { 'Electrical Lanes_comment': comment } } } } });
  expect(lanes('Bifurcates to x16/x0 or x8/x8')).toBe('x16/x0 or x8/x8');
  expect(lanes('Bifurcates to 5x8, 5x4', '5x16,5x8')).toBe('x16/x0 or x8/x4');
  expect(lanes('', '5x16,5x8')).toBe('x8/x8 supported');
  expect(lanes('4x16 prior to BIOS ver 4.6G', '4x16')).toBe('');
});
