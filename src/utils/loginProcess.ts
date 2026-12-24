export interface LoginArgsOptions {
	switchAccount?: boolean;
}

export interface ParsedDoctorHealth {
	authenticated: boolean;
	version: string;
	account: string;
	profile: string;
}

const ANSI_ESCAPE_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'g');

export function buildLoginArgs(options?: LoginArgsOptions): string[] {
	if (options?.switchAccount) {
		return ['login', '--clear', '--force'];
	}
	return ['login'];
}

export function buildSignOutArgs(profile?: string): string[] {
	const name = profile?.trim() || 'default';
	return ['login', 'profile', 'delete', name, '--confirm'];
}

export function parseDoctorHealth(output: string): ParsedDoctorHealth {
	const versionMatch = /notebooklm-mcp-cli:\s*([^\r\n]+)/i.exec(output);
	const profileMatch = /Default profile:\s*([^\r\n]+)/i.exec(output);
	const accountMatch = /Account:\s*([^\r\n]+)/i.exec(output);
	const cookiesMatch = /Cookies:\s*present/i.exec(output);

	const version = versionMatch?.[1]?.trim() || 'installed';
	const profile = profileMatch?.[1]?.trim() || 'default';
	const account = accountMatch?.[1]?.trim() || '';
	const authenticated = Boolean(cookiesMatch || (account && account !== 'none'));

	return {
		authenticated,
		version,
		account: account || 'Google Account',
		profile,
	};
}

export function stripAnsi(text: string): string {
	return text.replace(ANSI_ESCAPE_RE, '');
}

export function appendBoundedTail(existing: string, chunk: string, maxChars = 16384): string {
	const combined = existing + chunk;
	if (combined.length <= maxChars) {
		return combined;
	}
	return combined.slice(combined.length - maxChars);
}

export function formatLoginError(
	stderr: string,
	stdout: string,
	exitCode: number | null
): string {
	const cleanStderr = stripAnsi(stderr).trim();
	if (cleanStderr) {
		return cleanStderr;
	}
	const cleanStdout = stripAnsi(stdout).trim();
	if (cleanStdout) {
		return cleanStdout;
	}
	return exitCode !== null
		? `nlm login exited with code ${exitCode}.`
		: 'nlm login terminated unexpectedly.';
}
