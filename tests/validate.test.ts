import { describe, expect, it } from 'vitest';
import { parseInventoryCsv, parseMoneyToCents, recordsToCsv } from '../src/data/validate';

const HEADER = 'record_id,sku,product_name,category,location_id,quantity,unit_cost,original_retail_price,age_days,condition,current_channel,allowed_channels,current_destination,notes';
const ROW = 'R-1,FTW-1,Runner,footwear,STR-001,10,200.00,300,120,new,liquidation,store_clearance|liquidation,,';
const csv = (...rows: string[]) => [HEADER, ...rows].join('\n');

describe('parseMoneyToCents', () => {
  it('parses exact cents without float error', () => {
    expect(parseMoneyToCents('0.29')).toBe(29);
    expect(parseMoneyToCents('1,234.5')).toBe(123450);
    expect(parseMoneyToCents('$19.99')).toBe(1999);
    expect(parseMoneyToCents('-1')).toBeNull();
    expect(parseMoneyToCents('1.999')).toBeNull();
    expect(parseMoneyToCents('abc')).toBeNull();
  });
});

describe('parseInventoryCsv', () => {
  it('imports a valid file', () => {
    const { records, errors } = parseInventoryCsv(csv(ROW));
    expect(errors).toEqual([]);
    expect(records[0]).toMatchObject({ recordId: 'R-1', quantity: 10, unitCostCents: 20000, originalRetailCents: 30000, allowedChannels: ['store_clearance', 'liquidation'] });
  });

  it('rejects duplicate record IDs with the line numbers', () => {
    const { records, errors } = parseInventoryCsv(csv(ROW, ROW));
    expect(records).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 3, field: 'record_id' });
    expect(errors[0].message).toMatch(/line 2/);
  });

  it('rejects malformed numbers and unknown codes with row-specific errors', () => {
    const bad = 'R-2,FTW-2,Runner,footwear,STR-001,1.5,abc,300,-4,mint,teleport,store_clearance|moon,,';
    const { records, errors } = parseInventoryCsv(csv(bad));
    expect(records).toHaveLength(0);
    const fields = errors.map((e) => e.field).sort();
    expect(fields).toEqual(['age_days', 'allowed_channels', 'condition', 'current_channel', 'quantity', 'unit_cost']);
    expect(errors.every((e) => e.line === 2 && e.recordId === 'R-2')).toBe(true);
  });

  it('never coerces a missing cost to zero: imports it as unknown with a warning', () => {
    const missing = 'R-3,FTW-3,Runner,footwear,STR-001,10,,300,120,new,liquidation,liquidation,,';
    const { records, errors, warnings } = parseInventoryCsv(csv(missing));
    expect(errors).toEqual([]);
    expect(records[0].unitCostCents).toBeNull();
    expect(warnings[0]).toMatchObject({ field: 'unit_cost', recordId: 'R-3' });
  });

  it('accepts a blank current channel (flagged later as an invalid baseline)', () => {
    const blank = 'R-4,FTW-4,Runner,footwear,STR-001,10,200,300,120,new,,liquidation,,';
    const { records, errors } = parseInventoryCsv(csv(blank));
    expect(errors).toEqual([]);
    expect(records[0].currentChannel).toBeNull();
  });

  it('reports missing required columns', () => {
    const { errors } = parseInventoryCsv('record_id,sku\nR-1,X');
    expect(errors[0].line).toBe(1);
    expect(errors[0].message).toMatch(/product_name/);
  });

  it('round-trips through recordsToCsv', () => {
    const { records } = parseInventoryCsv(csv(ROW));
    expect(parseInventoryCsv(recordsToCsv(records)).records).toEqual(records);
  });
});

describe('downloadable template', () => {
  it('parses cleanly', async () => {
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(new URL('../public/inventory_template.csv', import.meta.url), 'utf8');
    const { records, errors } = parseInventoryCsv(text);
    expect(errors).toEqual([]);
    expect(records).toHaveLength(5);
  });
});
