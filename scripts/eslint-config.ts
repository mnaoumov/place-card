/**
 * @file
 *
 * The ESLint configuration of this repository: the shared one from `@mnaoumov/typescript-dev-toolkit`, plus the
 * JSDoc / TSDoc rules for the sources and the few settings this project holds on its own.
 */

import type { Linter } from 'eslint';

import {
  defineEslintConfigs,
  EslintConfigContext
} from '@mnaoumov/typescript-dev-toolkit/linters/eslint-config';
// eslint-disable-next-line import-x/no-rename-default, import-x/no-named-as-default -- The default export name `index` is too confusing.
import jsdoc from 'eslint-plugin-jsdoc';
import eslintPluginTsdoc from 'eslint-plugin-tsdoc';
import { defineConfig } from 'eslint/config';

function getJsdocsConfigs(context: EslintConfigContext): Linter.Config[] {
  return defineConfig([
    {
      ...jsdoc.configs['flat/recommended-typescript-error'],
      files: context.sourceFiles,
      ignores: context.testFiles
    },
    {
      files: context.sourceFiles,
      ignores: context.testFiles,
      plugins: {
        jsdoc
      },
      rules: {
        'jsdoc/check-tag-names': [
          'error',
          {
            definedTags: [
              'remarks',
              'typeParam'
            ]
          }
        ],
        /*
         * Empty JSDoc blocks are never a valid substitute for real documentation, regardless of how they appear
         * (hand-written or inserted by `jsdoc/require-jsdoc`'s autofix as a placeholder). `enableFixer: false` keeps
         * the empty block in place and reports it, forcing a real description to be written instead of silently
         * deleting the placeholder and re-triggering `require-jsdoc`.
         */
        'jsdoc/no-blank-blocks': ['error', { enableFixer: false }],
        'jsdoc/require-description': 'error',
        'jsdoc/require-file-overview': 'error',
        'jsdoc/require-jsdoc': [
          'error',
          {
            contexts: [
              {
                context: 'ExportNamedDeclaration > FunctionDeclaration'
              },
              {
                context: 'ExportDefaultDeclaration > FunctionDeclaration'
              },
              {
                context: 'ExportNamedDeclaration > VariableDeclaration > VariableDeclarator > ArrowFunctionExpression'
              },
              {
                context: 'ExportDefaultDeclaration > ArrowFunctionExpression'
              },
              {
                context: 'ExportNamedDeclaration MethodDefinition:not([accessibility="private"])'
              },
              {
                context: 'ExportDefaultDeclaration MethodDefinition:not([accessibility="private"])'
              },
              {
                context: 'ExportNamedDeclaration > ClassDeclaration > ClassBody > PropertyDefinition:not([accessibility=\'private\'])'
              },
              {
                context: 'ExportDefaultDeclaration > ClassDeclaration > ClassBody > PropertyDefinition:not([accessibility=\'private\'])'
              },
              {
                context: 'ExportNamedDeclaration > ClassDeclaration > ClassBody > TSAbstractPropertyDefinition:not([accessibility=\'private\'])'
              },
              {
                context: 'ExportDefaultDeclaration > ClassDeclaration > ClassBody > TSAbstractPropertyDefinition:not([accessibility=\'private\'])'
              },
              {
                context: 'ExportNamedDeclaration > TSInterfaceDeclaration'
              },
              {
                context: 'ExportNamedDeclaration > TSTypeAliasDeclaration'
              },
              {
                context: 'ExportNamedDeclaration > TSEnumDeclaration'
              },
              {
                context: 'ExportNamedDeclaration > ClassDeclaration'
              },
              {
                context: 'ExportDefaultDeclaration > ClassDeclaration'
              }
            ],
            publicOnly: false,
            require: {
              ArrowFunctionExpression: false,
              ClassDeclaration: false,
              ClassExpression: false,
              FunctionDeclaration: false,
              MethodDefinition: false
            }
          }
        ],
        'jsdoc/require-throws-type': 'off',
        'jsdoc/tag-lines': [
          'error',
          'any',
          {
            startLines: 1
          }
        ]
      },
      settings: {
        jsdoc: {
          tagNamePreference: {
            template: 'typeParam'
          }
        }
      }
    }
  ]);
}

/*
 * The shared configuration turns these off because its own floor is ES2022, where the built-ins they ask for do not
 * exist. This project compiles on `lib: ["ES2024"]` and runs on Node 22 or newer (`engines`), so every one of them
 * can be satisfied here. The ES2025 ones (`prefer-iterator-helpers`, `prefer-iterator-to-array`, `prefer-set-methods`)
 * stay off: their replacements do not type-check against ES2024.
 */
function getLanguageLevelConfigs(context: EslintConfigContext): Linter.Config[] {
  return defineConfig([
    {
      files: context.allFiles(),
      rules: {
        // `Array#toReversed` is ES2023.
        'unicorn/no-array-reverse': 'error',
        // `Array#toSorted` is ES2023.
        'unicorn/no-array-sort': 'error',
        // `Array.fromAsync` is ES2024.
        'unicorn/prefer-array-from-async': 'error',
        // `Promise.withResolvers` is ES2024.
        'unicorn/prefer-promise-with-resolvers': 'error',
        // `URL.canParse` needs Node 18.17, below the Node 22 floor.
        'unicorn/prefer-url-can-parse': 'error'
      }
    }
  ]);
}

/*
 * The page under `src/page` runs in the browser, never in Node, so `n/no-unsupported-features/node-builtins` measures
 * its browser APIs (`localStorage`, `URL.createObjectURL`) against the Node `engines` range, which does not apply to
 * it. The Worker under `src/worker` keeps the rule: nothing there reports it today.
 */
function getPageConfigs(): Linter.Config[] {
  return defineConfig([
    {
      files: ['src/page/**/*.ts'],
      rules: {
        'n/no-unsupported-features/node-builtins': 'off'
      }
    }
  ]);
}

function getTsdocsConfigs(context: EslintConfigContext): Linter.Config[] {
  return defineConfig([
    {
      files: context.sourceFiles,
      ignores: context.testFiles,
      plugins: {
        tsdoc: eslintPluginTsdoc
      }
    }
  ]);
}

/**
 * The ESLint configurations of this repository.
 */
export const configs: Linter.Config[] = defineEslintConfigs({
  customConfigs(context) {
    return defineConfig([
      ...getLanguageLevelConfigs(context),
      ...getPageConfigs(),
      ...getTsdocsConfigs(context),
      ...getJsdocsConfigs(context)
    ]);
  },
  editContext(context) {
    // The shared root config files are the commitlint, ESLint and Vitest ones; the Vite config builds the page.
    context.rootConfigFiles.push('vite.config.ts');
  }
});
