import { describe, expect, it } from 'vitest';
import { validateCredentials, validateStatePayload, validateStatusInput, validateUserInput } from './validation.js';
import { emptyDB } from './schema.js';

describe('validation', () => {
  it('validates credentials', () => {
    expect(validateCredentials({ email: ' User@Example.com ', password: 'secret123' }))
      .toEqual({ email: 'user@example.com', password: 'secret123' });
    expect(() => validateCredentials({ email: 'not-an-email', password: 'secret123' })).toThrow('Invalid email');
    expect(() => validateCredentials({ email: 'a@b.co' })).toThrow('Invalid password');
  });

  it('validates user creation input', () => {
    expect(validateUserInput({ name: 'Ann', email: 'ann@bebone.ug', password: 'password123' }).role).toBe('Field Officer');
    expect(() => validateUserInput({ name: 'Ann', email: 'ann@bebone.ug', password: 'short' })).toThrow('Invalid password');
    expect(() => validateUserInput({ name: 'Ann', email: 'ann@bebone.ug', password: 'password123', role: 'Superuser' })).toThrow('Invalid role');
    expect(validateUserInput({ name: 'Ann', email: 'ann@bebone.ug', password: 'password123', role: 'GM / Executive' }, 'GM / Executive').role)
      .toBe('GM / Executive');
  });

  it('requires explicit Active/Inactive status', () => {
    expect(validateStatusInput({ status: 'Inactive' })).toBe('Inactive');
    expect(() => validateStatusInput({ status: 'Unknown' })).toThrow('Invalid status');
  });

  it('validates state payload and strips session', () => {
    const data = { ...emptyDB(), session: { name: 'x', role: 'Admin', branch: 'HQ', email: 'a@b.co', mfa: false, signedInAt: 't' } };
    const result = validateStatePayload({ data, version: 3 });
    expect(result.version).toBe(3);
    expect(result.data.session).toBeNull();
    expect(() => validateStatePayload({ data, version: 1.5 })).toThrow('Invalid version');
    expect(() => validateStatePayload({ data: { ...emptyDB(), bogus: [] }, version: 1 })).toThrow('Invalid state key bogus');
    expect(() => validateStatePayload({ data: { ...emptyDB(), stock: {} }, version: 1 })).toThrow('Invalid stock');
    expect(() => validateStatePayload({ data: { ...emptyDB(), settings: { dailyTarget: -1 } }, version: 1 })).toThrow('Invalid settings.dailyTarget');
  });
});
