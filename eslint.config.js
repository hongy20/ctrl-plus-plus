import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**'],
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
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)lwp(/|$)',
              message:
                'UI modules must control the vehicle through VehicleDriver, not import src/lwp/* directly.',
            },
            {
              regex: '(^|/)driver/(telemetry|watchdog|calibration|braking)(\\.[^/]+)?$',
              message:
                'UI modules must use the public VehicleDriver API instead of internal src/driver/* submodules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/core/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)(lwp|driver|components|hooks|lifecycle)(/|$)|(^|/)App(\\.[^/]+)?$',
              message: 'src/core/* must not import from lwp/, driver/, or UI modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/lwp/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)(driver|components|hooks|lifecycle)(/|$)|(^|/)App(\\.[^/]+)?$',
              message: 'src/lwp/* must not import from driver/ or UI modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/driver/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)(components|hooks|lifecycle)(/|$)|(^|/)App(\\.[^/]+)?$',
              message: 'src/driver/* must not import from UI modules.',
            },
          ],
        },
      ],
    },
  },
);
