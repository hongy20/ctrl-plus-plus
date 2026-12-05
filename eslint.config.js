import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const TEST_IGNORES = ['**/*.test.{ts,tsx}', 'src/__testing__/**', 'src/__integration__/**'];

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'coverage/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'TSEnumDeclaration',
          message:
            'Use an `as const` tuple/object and derive the union type via `(typeof X)[number]` instead of `enum`.',
        },
        {
          selector:
            'VariableDeclarator[id.typeAnnotation] > TSAsExpression[typeAnnotation.typeName.name="const"]',
          message:
            'Do not add an explicit type annotation to an `as const` declaration; define the `as const` tuple once and derive the type via `(typeof X)[number]`.',
        },
      ],
    },
  },
  {
    files: [
      'src/App.tsx',
      'src/components/**/*.{ts,tsx}',
      'src/hooks/**/*.{ts,tsx}',
      'src/lifecycle/**/*.{ts,tsx}',
      'src/bench/**/*.{ts,tsx}',
    ],
    ignores: TEST_IGNORES,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)lwp(/|$)',
              message: 'UI modules must use VehicleSession instead of importing src/lwp/* directly.',
            },
            {
              regex: '(^|/)driver(/|$)',
              message: 'UI modules must use VehicleSession instead of importing src/driver/* directly.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/session/**/*.{ts,tsx}'],
    ignores: TEST_IGNORES,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)(components|hooks|lifecycle|bench)(/|$)|(^|/)App(\\.[^/]+)?$',
              message: 'src/session/* must not import from UI modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/core/**/*.{ts,tsx}'],
    ignores: TEST_IGNORES,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex:
                '(^|/)(lwp|driver|session|components|hooks|lifecycle|bench)(/|$)|(^|/)App(\\.[^/]+)?$',
              message: 'src/core/* must not import from lwp/, driver/, session/, or UI modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/lwp/**/*.{ts,tsx}'],
    ignores: TEST_IGNORES,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)(driver|session|components|hooks|lifecycle|bench)(/|$)|(^|/)App(\\.[^/]+)?$',
              message: 'src/lwp/* must not import from driver/, session/, or UI modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/driver/**/*.{ts,tsx}'],
    ignores: TEST_IGNORES,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)(session|components|hooks|lifecycle|bench)(/|$)|(^|/)App(\\.[^/]+)?$',
              message: 'src/driver/* must not import from session/ or UI modules.',
            },
          ],
        },
      ],
    },
  },
);
