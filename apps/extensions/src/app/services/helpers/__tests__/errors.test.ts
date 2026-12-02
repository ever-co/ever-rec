import fs from 'fs';
import path from 'path';
import { createElement } from 'react';
import { createInstance } from 'i18next';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { render } from '@/test/render';
import { errorMessage } from '../toastMessages';
import { useErrorHandler } from '../errors';

// A wrong email or password on the sign-in showed the key text itself
// ("ext.errors.invalidloginOrPassword") because the key was misspelled: i18next answers a missing
// key with the key, in every language, without any error.

let mockTranslate: (key: string) => string = (key) => key;

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => mockTranslate(key) }),
}));
jest.mock('../toastMessages', () => ({
  errorMessage: jest.fn(),
}));

const localesDir = path.resolve(__dirname, '../../../../../i18n/locales');
const locales = fs
  .readdirSync(localesDir)
  .filter((file) => file.endsWith('.json'));

const readLocale = (file: string): any =>
  JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));

const firebaseError = (code: string) => ({ name: 'FirebaseError', code });

// The handler of a component that uses the hook, as the screens get it.
const mountErrorHandler = (): ((error: unknown) => void) => {
  let handler: (error: unknown) => void = () => undefined;
  const Probe = () => {
    handler = useErrorHandler().errorHandler;
    return null;
  };
  render(createElement(Probe));
  return handler;
};

describe('useErrorHandler sign-in messages', () => {
  beforeEach(() => {
    jest.mocked(errorMessage).mockClear();
  });

  it('finds all 13 locales', () => {
    expect(locales).toHaveLength(13);
  });

  it.each(locales)(
    '%s shows its own translation for a wrong email or password',
    async (file) => {
      const translation = readLocale(file);
      const expected: string = translation.ext.errors.invalidEmailOrPassword;
      expect(typeof expected).toBe('string');
      expect(expected.trim()).not.toBe('');

      const i18n = createInstance();
      await i18n.init({
        lng: 'en',
        fallbackLng: false,
        resources: { en: { ns1: translation } },
        defaultNS: 'ns1',
        interpolation: { escapeValue: false },
      });
      mockTranslate = (key) => i18n.t(key as any) as string;

      const errorHandler = mountErrorHandler();
      for (const code of [
        'auth/wrong-password',
        'auth/invalid-email',
        'auth/invalid-password',
      ]) {
        jest.mocked(errorMessage).mockClear();
        errorHandler(firebaseError(code));

        expect(jest.mocked(errorMessage)).toHaveBeenCalledTimes(1);
        const shown = jest.mocked(errorMessage).mock.calls[0][0];
        expect({ code, shown }).toEqual({ code, shown: expected });
        expect(shown).not.toMatch(/^ext\.errors\./);
      }
    },
  );

  it('keeps the other mapped messages', async () => {
    const translation = readLocale('en.json');
    const i18n = createInstance();
    await i18n.init({
      lng: 'en',
      resources: { en: { ns1: translation } },
      defaultNS: 'ns1',
    });
    mockTranslate = (key) => i18n.t(key as any) as string;

    const errorHandler = mountErrorHandler();

    errorHandler(firebaseError('auth/user-not-found'));
    expect(jest.mocked(errorMessage)).toHaveBeenLastCalledWith(
      translation.ext.errors.userNotFound,
    );

    // Codes with no friendly message keep showing the code.
    errorHandler(firebaseError('auth/too-many-requests'));
    expect(jest.mocked(errorMessage)).toHaveBeenLastCalledWith(
      'auth/too-many-requests',
    );

    // The popup closed by the user is not an error worth a toast.
    jest.mocked(errorMessage).mockClear();
    errorHandler(firebaseError('auth/popup-closed-by-user'));
    expect(jest.mocked(errorMessage)).not.toHaveBeenCalled();
  });
});
