import en from '../../i18n/locales/en.json';

// Mirrors the runtime setup in i18n/config.ts: every locale is registered as
// `{ [language]: { ns1: <locale json> } }` and `ns1` is the default namespace.
// Typing the json as the default namespace (rather than as the resources
// themselves) keeps `t('group.key', { value })` resolving to a string; with the
// top-level groups taken for namespaces, `t()` returned `never` and the
// interpolation options were rejected.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'ns1';
    resources: {
      ns1: typeof en;
    };
  }
}
