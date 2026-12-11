import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

// Checks that the type checker does not: the rules of hooks, effects that miss what they depend on, unused code,
// and common mistakes in JavaScript and TypeScript. Run with `npm run lint`.
export default tseslint.config(
  { ignores: ['dist', 'dist-server', 'node_modules', 'data', '.vercel', 'coverage'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2022, globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // A leading underscore marks a value that is left out on purpose, such as a field removed from a copy.
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_', ignoreRestSiblings: true, caughtErrors: 'none',
      }],
    },
  },
  // Tests stand in for the AI providers' SDKs and the browser's speech objects, which are loosely typed.
  { files: ['tests/**'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
)
