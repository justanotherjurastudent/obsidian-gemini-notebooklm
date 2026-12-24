import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
	appendBoundedTail,
	buildLoginArgs,
	buildSignOutArgs,
	formatLoginError,
	parseDoctorHealth,
	stripAnsi,
} from './loginProcess';

void test('buildLoginArgs uses bare login by default and --clear --force when switching accounts', () => {
	assert.deepEqual(buildLoginArgs(), ['login']);
	assert.deepEqual(buildLoginArgs({ switchAccount: false }), ['login']);
	assert.deepEqual(buildLoginArgs({ switchAccount: true }), ['login', '--clear', '--force']);
});

void test('stripAnsi removes terminal color sequences', () => {
	const esc = String.fromCharCode(27);
	assert.equal(stripAnsi(`${esc}[31mError:${esc}[0m Login timeout`), 'Error: Login timeout');
	assert.equal(stripAnsi('plain message'), 'plain message');
});

void test('appendBoundedTail caps retained output length', () => {
	assert.equal(appendBoundedTail('abc', 'def', 10), 'abcdef');
	assert.equal(appendBoundedTail('123456', '7890', 5), '67890');
});

void test('formatLoginError prefers stderr, then stdout, then exit code fallback', () => {
	const esc = String.fromCharCode(27);
	assert.equal(
		formatLoginError(`${esc}[31mBad auth${esc}[0m\n`, 'stdout msg', 1),
		'Bad auth'
	);
	assert.equal(formatLoginError('   ', '  Login timeout  ', 1), 'Login timeout');
	assert.equal(formatLoginError('', '', 2), 'nlm login exited with code 2.');
	assert.equal(formatLoginError('', '', null), 'nlm login terminated unexpectedly.');
});

void test('parseDoctorHealth only falls back to Google Account when Account line is absent', () => {
	const missingAccount = [
		'Installation',
		'  notebooklm-mcp-cli: 0.21.2',
		'Authentication',
		'  Default profile: default',
		'  Cookies: present (42 cookies)',
	].join('\n');
	assert.deepEqual(parseDoctorHealth(missingAccount), {
		authenticated: true,
		version: '0.21.2',
		account: 'Google Account',
		profile: 'default',
	});

	const unknownAccount = [
		'  notebooklm-mcp-cli: 0.21.2',
		'  Default profile: default',
		'  Cookies: present (42 cookies)',
		'  Account: unknown',
	].join('\n');
	assert.deepEqual(parseDoctorHealth(unknownAccount), {
		authenticated: true,
		version: '0.21.2',
		account: 'unknown',
		profile: 'default',
	});
});

void test('parseDoctorHealth preserves real email and non-default profile', () => {
	const out = [
		'  notebooklm-mcp-cli: 0.21.2',
		'  Default profile: work',
		'  Cookies: present (38 cookies)',
		'  Account: user@example.com',
	].join('\n');
	assert.deepEqual(parseDoctorHealth(out), {
		authenticated: true,
		version: '0.21.2',
		account: 'user@example.com',
		profile: 'work',
	});
});

void test('parseDoctorHealth reports unauthenticated when no profiles exist', () => {
	const out = [
		'  notebooklm-mcp-cli: 0.21.2',
		'  Profiles: none',
	].join('\n');
	assert.deepEqual(parseDoctorHealth(out), {
		authenticated: false,
		version: '0.21.2',
		account: 'Google Account',
		profile: 'default',
	});
});

void test('buildSignOutArgs uses default profile or explicit profile name', () => {
	assert.deepEqual(buildSignOutArgs(), ['login', 'profile', 'delete', 'default', '--confirm']);
	assert.deepEqual(buildSignOutArgs('  '), ['login', 'profile', 'delete', 'default', '--confirm']);
	assert.deepEqual(buildSignOutArgs('work'), ['login', 'profile', 'delete', 'work', '--confirm']);
});
