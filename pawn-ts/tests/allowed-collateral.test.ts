import { describe, expect, it } from 'vitest';
import { assertMetalCategory, assertMetalItemNames, metalOfCategoryName, nonMetalWord } from '../src/lib/allowed-collateral.js';

describe('allowed collateral (gold and silver only)', () => {
  it('accepts Gold and Silver categories only', () => {
    expect(metalOfCategoryName('Gold')).toBe('gold');
    expect(metalOfCategoryName(' silver ornaments')).toBe('silver');
    expect(metalOfCategoryName('Electronics')).toBeNull();
    expect(metalOfCategoryName('Golden vehicles')).toBeNull();
    expect(() => assertMetalCategory('Vehicles')).toThrow(/Only gold and silver/);
    expect(assertMetalCategory('Gold')).toBe('gold');
  });

  it('refuses renaming a gold category to silver', () => {
    expect(() => assertMetalCategory('Silver', 'Gold')).toThrow(/cannot be renamed/);
    expect(assertMetalCategory('Gold ornaments', 'Gold')).toBe('gold');
  });

  it('flags non-metal goods in any language', () => {
    expect(nonMetalWord(['Mobile phone'])).toBe('Mobile');
    expect(nonMetalWord(['Two wheeler'])).toBe('Two wheeler');
    expect(nonMetalWord(['Vandi', 'இருசக்கர வாகனம்'])).toBeTruthy();
    expect(nonMetalWord(['Land documents'])).toBe('Land');
    expect(nonMetalWord(['RC Book'])).toBe('RC Book');
    expect(() => assertMetalItemNames({ nameEn: 'Laptop' })).toThrow(/Only gold and silver/);
  });

  it('keeps real ornament names', () => {
    for (const n of ['TV Ring', 'Kolusu', 'Chain', 'Pooja Articles', 'Silver Jewellery', 'Diamond Jewellery', 'Kasu Malai', 'Bangle', 'Watch Chain']) {
      expect(nonMetalWord([n])).toBeNull();
    }
    expect(() => assertMetalItemNames({ nameEn: 'Necklace', nameTa: 'நெக்லஸ்', names: { hi: 'हार' } })).not.toThrow();
  });
});
