import js from '@eslint/js';
import parser from '@typescript-eslint/parser';

export default [{
  files: ['src/**/*.ts', 'src/**/*.tsx', 'tests/**/*.ts'],
  languageOptions: { parser },
  rules: {
    ...js.configs.recommended.rules,
    'no-undef': 'off',
    'no-unused-vars': 'off',
    'no-empty': ['error', { allowEmptyCatch: true }],
  },
}];
