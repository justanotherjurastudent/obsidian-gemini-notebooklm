import { App, FileSystemAdapter, Notice, TFile, normalizePath } from 'obsidian';
import { ArtifactDownloadFormat, ArtifactJob, ArtifactType } from '../types';
import { NlmBridge } from '../bridge/nlmBridge';
import { UILanguage, resolveUILanguage, t } from '../i18n';
import { convertMindmapJsonToMarkdown } from '../utils/mindmapConverter';
import { normalizeArtifactType as normalizeType } from '../utils/artifactParser';
import { sanitizeVaultFolderPath } from '../utils/vaultFolder';

const MAX_STORED_JOBS = 30;

export class ArtifactTracker {
	private app: App;
	private bridge: NlmBridge;
	private getJobs: () => ArtifactJob[];
	private saveJobs: (jobs: ArtifactJob[]) => Promise<void>;
	private onUpdateCallbacks: Set<() => void> = new Set();
	private intervalId: number | null = null;
	private isPolling = false;
	private inFlightDownloads: Map<string, Promise<boolean>> = new Map();
	private autoInsertLink: () => boolean;
	private convertMindmap: () => boolean;
	private getLang: () => UILanguage;
	private registerIntervalFn: (id: number) => number;
	private autoDownload: () => boolean;

	constructor(
		app: App,
		bridge: NlmBridge,
		getJobs: () => ArtifactJob[],
		saveJobs: (jobs: ArtifactJob[]) => Promise<void>,
		autoInsertLink: () => boolean,
		convertMindmap: () => boolean,
		getLang: () => UILanguage,
		registerIntervalFn: (id: number) => number = (id) => id,
		autoDownload: () => boolean = () => true
	) {
		this.app = app;
		this.bridge = bridge;
		this.getJobs = getJobs;
		this.saveJobs = saveJobs;
		this.autoInsertLink = autoInsertLink;
		this.convertMindmap = convertMindmap;
		this.getLang = getLang;
		this.registerIntervalFn = registerIntervalFn;
		this.autoDownload = autoDownload;
	}

	public onUpdate(cb: () => void): () => void {
		this.onUpdateCallbacks.add(cb);
		return () => this.onUpdateCallbacks.delete(cb);
	}

	private notifyUpdate(): void {
		for (const cb of this.onUpdateCallbacks) {
			try {
				cb();
			} catch (e) {
				console.error('ArtifactTracker listener error:', e);
			}
		}
	}

	public startPolling(intervalSeconds = 15): void {
		this.stopPolling();
		const ms = Math.max(8, intervalSeconds) * 1000;
		this.intervalId = this.registerIntervalFn(
			window.setInterval(() => {
				void this.checkPendingJobs();
			}, ms)
		);
	}

	public stopPolling(): void {
		if (this.intervalId !== null) {
			window.clearInterval(this.intervalId);
			this.intervalId = null;
		}
	}

	public async addJob(job: ArtifactJob): Promise<void> {
		const jobs = this.getJobs();
		jobs.unshift(job);
		if (jobs.length > MAX_STORED_JOBS) {
			const active = jobs.filter((j) => !j.downloaded && j.status !== 'failed');
			const done = jobs
				.filter((j) => j.downloaded || j.status === 'failed')
				.slice(0, Math.max(5, MAX_STORED_JOBS - active.length));
			const keepIds = new Set([...active, ...done].map((j) => j.id));
			const pruned = jobs.filter((j) => keepIds.has(j.id));
			await this.saveJobs(pruned);
		} else {
			await this.saveJobs(jobs);
		}
		this.notifyUpdate();
	}

	public async removeJob(jobId: string): Promise<void> {
		const current = this.getJobs();
		const jobs = current.filter((j) => j.id !== jobId);
		if (jobs.length === current.length) return;
		await this.saveJobs(jobs);
		this.notifyUpdate();
	}

	public async clearCompletedJobs(): Promise<void> {
		const jobs = this.getJobs().filter((j) => !j.downloaded && j.status !== 'failed');
		await this.saveJobs(jobs);
		this.notifyUpdate();
	}

	public getExtensionForType(
		type: ArtifactType,
		downloadFormat: ArtifactDownloadFormat = 'default'
	): string {
		switch (type) {
			case 'audio':
				return '.m4a';
			case 'report':
			case 'quiz':
			case 'flashcards':
				return '.md';
			case 'mind_map':
				return this.convertMindmap() ? '.md' : '.json';
			case 'slide_deck':
			case 'comic':
				return downloadFormat === 'png' ? '.png' : '.pdf';
			case 'infographic':
				return '.png';
		}
	}

	public getTypeLabel(type: ArtifactType): string {
		switch (type) {
			case 'audio':
				return 'Audio Overview';
			case 'report':
				return 'Report';
			case 'quiz':
				return 'Quiz';
			case 'flashcards':
				return 'Flashcards';
			case 'mind_map':
				return 'Mind Map';
			case 'slide_deck':
				return 'Slides';
			case 'infographic':
				return 'Infographic';
			case 'comic':
				return 'Comic';
		}
	}

	public normalizeArtifactType(rawType: string): ArtifactType {
		return normalizeType(rawType);
	}

	private sanitizeFileName(name: string): string {
		return name.replace(/[\\/:*?"<>|]/g, '-').trim();
	}

	private formatLocalTimestamp(ms: number): string {
		const d = new Date(ms);
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(
			d.getHours()
		)}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
	}

	public async checkPendingJobs(): Promise<void> {
		if (this.isPolling) return;
		const initialPending = this.getJobs().filter(
			(j) =>
				!j.downloaded &&
				j.status !== 'failed' &&
				(this.autoDownload() || j.status !== 'completed')
		);
		if (initialPending.length === 0) return;

		this.isPolling = true;
		const i18n = t(this.getLang());
		try {
			const byNotebook = new Map<string, ArtifactJob[]>();
			for (const job of initialPending) {
				const list = byNotebook.get(job.notebookId) || [];
				list.push(job);
				byNotebook.set(job.notebookId, list);
			}

			let changed = false;

			for (const [notebookId, notebookJobs] of byNotebook.entries()) {
				try {
					const statuses = await this.bridge.getStudioStatus(notebookId);
					for (const snapshotJob of notebookJobs) {
						const liveJob = this.getJobs().find((j) => j.id === snapshotJob.id);
						if (!liveJob || liveJob.downloaded || liveJob.status === 'failed') {
							continue;
						}

						const remote = statuses.find(
							(s) => s.id === liveJob.id || s.artifact_id === liveJob.id
						);
						if (!remote) continue;

						const normalizedStatus =
							remote.status === 'in_progress' ? 'processing' : remote.status;

						if (
							normalizedStatus === 'processing' &&
							liveJob.status !== 'processing'
						) {
							liveJob.status = 'processing';
							changed = true;
						} else if (normalizedStatus === 'failed') {
							liveJob.status = 'failed';
							liveJob.error = i18n.artifactFailed;
							changed = true;
							new Notice(i18n.noticeArtifactFailedRemote(liveJob.label));
						} else if (normalizedStatus === 'completed' && !liveJob.downloaded) {
							if (!this.autoDownload()) {
								if (liveJob.status !== 'completed') {
									liveJob.status = 'completed';
									liveJob.remoteUrl =
										remote.artifact_url ||
										remote.url ||
										`https://notebooklm.google.com/notebook/${liveJob.notebookId}/artifact/${liveJob.id}`;
									changed = true;
									new Notice(i18n.noticeArtifactReadyRemote(liveJob.label));
									if (this.autoInsertLink() && liveJob.sourceNotePath && liveJob.remoteUrl) {
										const abstractFile = this.app.vault.getAbstractFileByPath(
											liveJob.sourceNotePath
										);
										if (abstractFile instanceof TFile) {
											await this.app.vault.append(
												abstractFile,
												`\n\n[${liveJob.label}](${liveJob.remoteUrl})\n`
											);
										}
									}
								}
							} else {
								const ok = await this.downloadCompletedJob(liveJob);
								if (ok) {
									changed = true;
								} else {
									liveJob.status = 'processing';
									changed = true;
								}
							}
						}
					}
				} catch (err) {
					console.warn(`Status check failed for notebook ${notebookId}:`, err);
				}
			}

			if (changed) {
				await this.saveJobs(this.getJobs());
				this.notifyUpdate();
			}
		} finally {
			this.isPolling = false;
		}
	}

	public isDownloading(jobId: string): boolean {
		return this.inFlightDownloads.has(jobId);
	}

	public downloadCompletedJob(job: ArtifactJob): Promise<boolean> {
		if (job.downloaded) {
			return Promise.resolve(true);
		}
		const existing = this.inFlightDownloads.get(job.id);
		if (existing) {
			return existing;
		}
		const task = this.performDownloadCompletedJob(job).finally(() => {
			this.inFlightDownloads.delete(job.id);
			this.notifyUpdate();
		});
		this.inFlightDownloads.set(job.id, task);
		this.notifyUpdate();
		return task;
	}

	private async performDownloadCompletedJob(job: ArtifactJob): Promise<boolean> {
		const i18n = t(this.getLang());
		const adapter = this.app.vault.adapter;

		try {
			const shouldConvertMindmap =
				job.type === 'mind_map' && this.convertMindmap();
			const isMultiPng =
				(job.type === 'slide_deck' || job.type === 'comic') &&
				job.downloadFormat === 'png';
			const ext = this.getExtensionForType(job.type, job.downloadFormat);
			const typeLabel = this.getTypeLabel(job.type);
			const baseNote = this.sanitizeFileName(job.sourceNoteName || 'NotebookLM');
			const dateSuffix = this.formatLocalTimestamp(job.createdAt);

			const folderRel = sanitizeVaultFolderPath(job.targetFolderRel || '');
			if (folderRel && folderRel !== '/' && folderRel !== '.') {
				const folderExists = await adapter.exists(folderRel);
				if (!folderExists) {
					await adapter.mkdir(folderRel);
				}
			}

			if (isMultiPng) {
				let dirName = `${baseNote} - ${typeLabel} (${dateSuffix})`;
				let relDirPath = normalizePath(
					folderRel && folderRel !== '/' && folderRel !== '.'
						? `${folderRel}/${dirName}`
						: dirName
				);
				let dirCounter = 2;
				while (await adapter.exists(relDirPath)) {
					dirName = `${baseNote} - ${typeLabel} (${dateSuffix}_${dirCounter})`;
					relDirPath = normalizePath(
						folderRel && folderRel !== '/' && folderRel !== '.'
							? `${folderRel}/${dirName}`
							: dirName
					);
					dirCounter++;
				}
				await adapter.mkdir(relDirPath);
				const dirAbsPath =
					adapter instanceof FileSystemAdapter
						? adapter.getFullPath(relDirPath)
						: relDirPath;

				new Notice(i18n.noticeDownloadingArtifact(dirName));
				await this.bridge.downloadArtifact(
					job.notebookId,
					job.id,
					job.type,
					dirAbsPath,
					'png'
				);

				const listed = await adapter.list(relDirPath);
				const pngFiles = listed.files
					.filter((f) => f.toLowerCase().endsWith('.png'))
					.sort();
				if (pngFiles.length === 0) {
					await adapter.rmdir(relDirPath, true).catch(() => {});
					throw new Error('No PNG files were downloaded');
				}
				job.downloaded = true;
				job.status = 'completed';
				job.error = undefined;
				job.downloadedFilePath = pngFiles[0] || relDirPath;

				new Notice(
					i18n.noticeArtifactSaved(typeLabel, job.downloadedFilePath),
					8000
				);

				if (this.autoInsertLink() && job.sourceNotePath) {
					const abstractFile = this.app.vault.getAbstractFileByPath(job.sourceNotePath);
					if (abstractFile instanceof TFile) {
						const embeds = pngFiles.map((p) => `![[${p}]]`).join('\n');
						await this.app.vault.append(abstractFile, `\n\n${embeds}\n`);
					}
				}
				return true;
			}

			let fileName = `${baseNote} - ${typeLabel} (${dateSuffix})${ext}`;
			let relFilePath = normalizePath(
				folderRel && folderRel !== '/' && folderRel !== '.'
					? `${folderRel}/${fileName}`
					: fileName
			);
			let counter = 2;
			while (await adapter.exists(relFilePath)) {
				fileName = `${baseNote} - ${typeLabel} (${dateSuffix}_${counter})${ext}`;
				relFilePath = normalizePath(
					folderRel && folderRel !== '/' && folderRel !== '.'
						? `${folderRel}/${fileName}`
						: fileName
				);
				counter++;
			}

			const outputAbsPath =
				adapter instanceof FileSystemAdapter
					? adapter.getFullPath(relFilePath)
					: relFilePath;

			new Notice(i18n.noticeDownloadingArtifact(fileName));

			if (shouldConvertMindmap) {
				const tempRelPath = normalizePath(`${relFilePath}.tmp.json`);
				const tempAbsPath =
					adapter instanceof FileSystemAdapter
						? adapter.getFullPath(tempRelPath)
						: tempRelPath;

				try {
					await this.bridge.downloadArtifact(
						job.notebookId,
						job.id,
						job.type,
						tempAbsPath
					);
				} catch (dlErr) {
					if (await adapter.exists(tempRelPath)) {
						try {
							await adapter.remove(tempRelPath);
						} catch {
							// Ignore cleanup error
						}
					}
					throw dlErr;
				}

				try {
					const rawJson = await adapter.read(tempRelPath);
					const markdownContent = convertMindmapJsonToMarkdown(
						rawJson,
						`${baseNote} - ${typeLabel}`,
						resolveUILanguage(this.getLang())
					);
					await adapter.write(relFilePath, markdownContent);
					await adapter.remove(tempRelPath);
				} catch (convErr) {
					console.warn(
						'Mindmap JSON to Mermaid conversion failed, keeping JSON file:',
						convErr
					);
					let jsonFileName = fileName.replace(/\.md$/, '.json');
					let jsonRelPath = normalizePath(
						folderRel && folderRel !== '/' && folderRel !== '.'
							? `${folderRel}/${jsonFileName}`
							: jsonFileName
					);
					let fallbackCounter = 2;
					while (await adapter.exists(jsonRelPath)) {
						jsonFileName = `${baseNote} - ${typeLabel} (${dateSuffix}_${fallbackCounter}).json`;
						jsonRelPath = normalizePath(
							folderRel && folderRel !== '/' && folderRel !== '.'
								? `${folderRel}/${jsonFileName}`
								: jsonFileName
						);
						fallbackCounter++;
					}
					fileName = jsonFileName;
					relFilePath = jsonRelPath;
					await adapter.rename(tempRelPath, jsonRelPath);
				}
			} else {
				await this.bridge.downloadArtifact(
					job.notebookId,
					job.id,
					job.type,
					outputAbsPath
				);
			}

			job.downloaded = true;
			job.status = 'completed';
			job.error = undefined;
			job.downloadedFilePath = relFilePath;

			new Notice(
				i18n.noticeArtifactSaved(typeLabel, job.downloadedFilePath),
				8000
			);

			if (this.autoInsertLink() && job.sourceNotePath) {
				const abstractFile = this.app.vault.getAbstractFileByPath(job.sourceNotePath);
				if (abstractFile instanceof TFile) {
					await this.app.vault.append(
						abstractFile,
						`\n\n![[${fileName}]]\n`
					);
				}
			}
			return true;
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			job.error = msg;
			new Notice(i18n.noticeDownloadRetry(job.label, msg));
			return false;
		}
	}
}
