import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validate,
  LoginSchema,
  ChangePasswordSchema,
  ClientPlanSchema,
  CompanyUserCreateSchema,
  MachineLocationSchema,
} from '../src/lib/schemas';

test('LoginSchema strips zero-width and bidi hidden characters from email', () => {
  const dirtyEmail = ' \u200Badmin\u200D@spektr.com\uFEFF\u202E ';
  const res = validate(LoginSchema, { email: dirtyEmail, password: 'secret' });
  assert.ok('data' in res);
  assert.equal(res.data.email, 'admin@spektr.com');
});

test('LoginSchema rejects invalid email and missing password', () => {
  const badEmail = validate(LoginSchema, { email: 'not-an-email', password: 'secret' });
  assert.ok('error' in badEmail);
  assert.match(badEmail.error, /email/i);

  const emptyPwd = validate(LoginSchema, { email: 'a@b.com', password: '' });
  assert.ok('error' in emptyPwd);
  assert.match(emptyPwd.error, /password/i);
});

test('ChangePasswordSchema requires at least 8 characters for new_password', () => {
  const tooShort = validate(ChangePasswordSchema, {
    current_password: 'old-password',
    new_password: 'short',
  });
  assert.ok('error' in tooShort);

  const valid = validate(ChangePasswordSchema, {
    current_password: 'old-password',
    new_password: 'new-strong-password',
  });
  assert.ok('data' in valid);
});

test('ClientPlanSchema only allows supported plan tiers', () => {
  for (const plan of ['Básico', 'Intermediário', 'Premium']) {
    const res = validate(ClientPlanSchema, { plan });
    assert.ok('data' in res, `expected ${plan} to be valid`);
  }
  const invalid = validate(ClientPlanSchema, { plan: 'Gratuito' });
  assert.ok('error' in invalid);
});

test('CompanyUserCreateSchema applies default technician role and strips hidden chars', () => {
  const res = validate(CompanyUserCreateSchema, {
    email: '\u200Btech@empresa.com',
    name: '\uFEFFJoão Silva',
  });
  assert.ok('data' in res);
  assert.equal(res.data.role, 'technician');
  assert.equal(res.data.email, 'tech@empresa.com');
  assert.equal(res.data.name, 'João Silva');
});

test('MachineLocationSchema coerces numeric strings to numbers', () => {
  const res = validate(MachineLocationSchema, {
    latitude: '-16.6869',
    longitude: '-49.2648',
  });
  assert.ok('data' in res);
  assert.equal(res.data.latitude, -16.6869);
  assert.equal(res.data.longitude, -49.2648);
});
