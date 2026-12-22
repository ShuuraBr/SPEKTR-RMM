import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cn,
  maskPhone,
  maskCPF,
  maskCNPJ,
  maskCpfCnpj,
  maskField,
  maskYearMonth,
  formatBRLNumber,
  maskCurrencyBRL,
  unmaskCurrencyToNumber,
  maskPercentBR,
  parsePercentBR,
  maskServiceCode,
  formatIntBR,
  formatPercentBR,
  formatDateBR,
} from '../lib/utils.ts';

test('cn merges conflicting Tailwind classes cleanly', () => {
  assert.equal(cn('px-2 py-1', 'px-4'), 'py-1 px-4');
});

test('maskPhone formats 10-digit landline and 11-digit mobile BR numbers', () => {
  assert.equal(maskPhone(''), '');
  assert.equal(maskPhone('62'), '(62');
  assert.equal(maskPhone('6232104567'), '(62) 3210-4567');
  assert.equal(maskPhone('62991234567'), '(62) 99123-4567');
  assert.equal(maskPhone('(62) 99123-4567999'), '(62) 99123-4567');
});

test('maskCNPJ formats up to 14 digits', () => {
  assert.equal(maskCNPJ('12345678000199'), '12.345.678/0001-99');
  assert.equal(maskCNPJ('12.345.678/0001-99 extra'), '12.345.678/0001-99');
  assert.equal(maskCNPJ('12345'), '12.345');
});

test('maskField dispatches cnpj and phone keys and passes through unknown keys', () => {
  assert.equal(maskField('cnpj', '12345678000199'), '12.345.678/0001-99');
  assert.equal(maskField('contact_phone', '62991234567'), '(62) 99123-4567');
  assert.equal(maskField('responsible_phone', '6232104567'), '(62) 3210-4567');
  assert.equal(maskField('notes', 'abc 123'), 'abc 123');
});

test('formatBRLNumber and unmaskCurrencyToNumber handle BR currency accurately', () => {
  assert.equal(formatBRLNumber(null), '0,00');
  assert.equal(formatBRLNumber(undefined), '0,00');
  assert.equal(formatBRLNumber(0), '0,00');
  assert.equal(formatBRLNumber(1234.5), '1.234,50');
  assert.equal(formatBRLNumber('99.9'), '99,90');

  assert.equal(unmaskCurrencyToNumber(''), 0);
  assert.equal(unmaskCurrencyToNumber('R$ 1.234,50'), 1234.5);
  assert.equal(unmaskCurrencyToNumber('0050'), 0.5);
});

test('maskCpfCnpj, maskCurrencyBRL, maskPercentBR, maskServiceCode and BR formatters work accurately', () => {
  assert.equal(maskCPF('12345678901'), '123.456.789-01');
  assert.equal(maskCpfCnpj('12345678901'), '123.456.789-01');
  assert.equal(maskCpfCnpj('12345678000199'), '12.345.678/0001-99');

  assert.equal(maskCurrencyBRL('59900'), '599,00');
  assert.equal(maskCurrencyBRL('125050'), '1.250,50');
  assert.equal(maskCurrencyBRL(''), '');

  assert.equal(maskPercentBR('2,50', 10), '2,50');
  assert.equal(maskPercentBR('15', 10), '10');
  assert.equal(parsePercentBR('2,50'), 2.5);

  assert.equal(maskServiceCode('1.05abc'), '1.05');
  assert.equal(formatIntBR(1250), '1.250');
  assert.equal(formatPercentBR(95, 1), '95,0%');
  assert.equal(formatDateBR('2026-12-22'), '22/12/2026');
  assert.equal(formatDateBR(null), '—');

  assert.equal(maskYearMonth('202612'), '2026-12');
  assert.equal(maskYearMonth('202699'), '2026-12');
  assert.equal(maskYearMonth('202600'), '2026-01');
  assert.equal(maskField('cnpj', '12345678901'), '123.456.789-01');
});
