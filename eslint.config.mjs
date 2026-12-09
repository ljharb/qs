import ljharbConfig from '@ljharb/eslint-config/flat';

export default [
	{
		ignores: ['dist/'],
	},

	...ljharbConfig,

	{
		rules: {
			complexity: 'off',
			'consistent-return': 'warn',
			'func-name-matching': 'off',
			'id-length': [
				'error',
				{
					max: 25,
					min: 1,
					properties: 'never',
				},
			],
			indent: ['error', 4],
			'max-lines-per-function': [
				'error',
				{ max: 150 },
			],
			'max-params': ['error', 14],
			'max-statements': ['error', 52],
			'multiline-comment-style': 'off',
			'no-continue': 'warn',
			'no-magic-numbers': 'off',
			'no-param-reassign': 'warn',
			'no-restricted-syntax': [
				'error',
				'BreakStatement',
				'DebuggerStatement',
				'ForInStatement',
				'LabeledStatement',
				'WithStatement',
			],
			'operator-linebreak': ['error', 'before'],
		},
	},

	{
		files: ['test/**'],
		rules: {
			'function-paren-newline': 'off',
			'max-lines-per-function': 'off',
			'max-statements': 'off',
			'no-extend-native': 'off',
		},
	},

	...ljharbConfig.map((x) => ({
		files: ['eslint.config.mjs'],
		...x,
	})),

	{
		files: ['eslint.config.mjs'],
		rules: {
			'no-magic-numbers': 'off',
		},
	},
];
