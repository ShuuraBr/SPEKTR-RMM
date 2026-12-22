import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cn,
  maskPhone,
  maskCNPJ,
  maskField,
  formatBRLNumber,
  unmaskCurrencyToNumber,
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
