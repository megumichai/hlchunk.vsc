/** @type {import('lint-staged').Configuration} */
export default {
  '*.{js,cjs,mjs,ts,cts,mts}': ['oxlint --fix', 'oxfmt'],
  '*.{json,jsonc,md,yml,yaml}': 'oxfmt',
}
