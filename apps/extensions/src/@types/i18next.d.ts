import en from '../../i18n/locales/en.json';

// Mirrors the runtime setup in i18n/config.ts: every locale is registered as
// `{ [language]: { ns1: <locale json> } }` and `ns1` is the default namespace,
// with the default separators (':' for namespaces, '.' for keys).
//
// `fallbackNS: 'ns1'` is for the types only. This package compiles with
// `strictNullChecks: false`, and then i18next's key types read the missing key
// prefix (`undefined`) as a string, so `defaultNS` alone accepts only
// `ns1:`-prefixed keys and every plain `t('group.key')` call fails to compile.
// The typed fallback namespace makes the plain keys of `ns1` valid again, and a
// misspelt key is still a type error. Runtime lookup is the same either way:
// `ns1` is the only namespace and the default one.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'ns1';
    fallbackNS: 'ns1';
    resources: {
      ns1: typeof en;
    };
  }
}
