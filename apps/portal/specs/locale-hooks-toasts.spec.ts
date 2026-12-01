import fs from 'fs';
import path from 'path';

// Only the hooks.toasts section is checked: the other sections of the portal locales are not all
// translated yet, and i18next falls back to English for a missing key.
const localesDir = path.resolve(__dirname, '../i18n/locales');
const locales = fs
  .readdirSync(localesDir)
  .filter((file) => file.endsWith('.json'));

const readToasts = (file: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8')).hooks
    ?.toasts ?? {};

const placeholders = (text: string): string[] =>
  (text.match(/\{\{\s*[\w.]+\s*\}\}/g) ?? []).sort();

const englishToasts = readToasts('en.json') as Record<string, string>;

const readLocale = (file: string): Record<string, any> =>
  JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));

// The toasts the services show (app/services/api/api.ts, videos.ts, workspace.ts, screenshots.ts),
// with the placeholders each one is called with.
const serviceToasts: [string, string[]][] = [
  ['insufficientPermissions', []],
  ['fileLoaded', []],
  ['fileLoadedNamed', ['{{name}}']],
  ['imageSaved', []],
  ['imageSaveError', []],
  ['videoUploadFailed', []],
];

// Strings outside hooks.toasts that the same services reuse.
const reusedStrings: [string, string][] = [
  ['extras', 'fileTypeNotSupported'],
  ['toasts', 'videoUploadedSuccess'],
  ['toasts', 'emailSent'],
];

describe('portal hooks.toasts locale strings', () => {
  it('finds all 13 locales', () => {
    expect(locales).toHaveLength(13);
  });

  it.each(locales.filter((file) => file !== 'en.json'))(
    '%s has every hooks.toasts string of en.json, with the same placeholders',
    (file) => {
      const toasts = readToasts(file);

      for (const [key, english] of Object.entries(englishToasts)) {
        const translated = toasts[key];
        expect({ key, type: typeof translated }).toEqual({
          key,
          type: 'string',
        });
        expect({ key, empty: (translated as string).trim() === '' }).toEqual({
          key,
          empty: false,
        });
        expect({
          key,
          placeholders: placeholders(translated as string),
        }).toEqual({
          key,
          placeholders: placeholders(english),
        });
      }
    },
  );

  it.each(locales)(
    '%s has the service toasts, with the placeholders the services pass',
    (file) => {
      const toasts = readToasts(file);

      for (const [key, expected] of serviceToasts) {
        const text = toasts[key];
        expect({ key, type: typeof text }).toEqual({ key, type: 'string' });
        expect({ key, empty: (text as string).trim() === '' }).toEqual({
          key,
          empty: false,
        });
        expect({ key, placeholders: placeholders(text as string) }).toEqual({
          key,
          placeholders: expected,
        });
      }
    },
  );

  it.each(locales)('%s has the strings the services reuse', (file) => {
    const locale = readLocale(file);

    for (const [section, key] of reusedStrings) {
      const text = locale[section]?.[key];
      expect({ section, key, type: typeof text }).toEqual({
        section,
        key,
        type: 'string',
      });
      expect({ section, key, empty: (text as string).trim() === '' }).toEqual({
        section,
        key,
        empty: false,
      });
    }
  });
});
