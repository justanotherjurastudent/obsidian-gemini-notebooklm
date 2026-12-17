import { App, FuzzySuggestModal, Modal, Notice, Setting, TFile } from 'obsidian';
import {
	ArtifactCreateOptions,
	ArtifactDownloadFormat,
	ArtifactType,
	ComicLength,
	ComicOrientation,
	ComicStyle,
	ImmersiveMinutes,
	ImmersiveShowSuggestion,
} from '../types';
import { NlmBridge } from '../bridge/nlmBridge';
import { UILanguage, t } from '../i18n';
import { sanitizeVaultFolderPath } from '../utils/vaultFolder';
import { FolderSuggest } from './folderSuggest';

const SUPPORTED_EXTENSIONS = new Set([
	'md',
	'pdf',
	'txt',
	'docx',
	'csv',
	'pptx',
	'epub',
	'png',
	'jpg',
	'jpeg',
	'webp',
	'm4a',
	'mp3',
	'wav',
	'mp4',
]);

export class VaultFileSuggestModal extends FuzzySuggestModal<TFile> {
	private onChoose: (file: TFile) => void;
	private placeholderText: string;

	constructor(
		app: App,
		onChoose: (file: TFile) => void,
		placeholder: string
	) {
		super(app);
		this.onChoose = onChoose;
		this.placeholderText = placeholder;
		this.setPlaceholder(this.placeholderText);
	}

	getItems(): TFile[] {
		return this.app.vault
			.getFiles()
			.filter((f) => SUPPORTED_EXTENSIONS.has(f.extension.toLowerCase()))
			.sort((a, b) => b.stat.mtime - a.stat.mtime);
	}

	getItemText(item: TFile): string {
		return item.path;
	}

	onChooseItem(item: TFile): void {
		this.onChoose(item);
	}
}

export class CreateNotebookModal extends Modal {
	private titleValue = '';
	private uiLang: UILanguage;
	private onSubmit: (title: string) => void;

	constructor(
		app: App,
		defaultTitle: string,
		uiLang: UILanguage,
		onSubmit: (title: string) => void
	) {
		super(app);
		this.titleValue = defaultTitle;
		this.uiLang = uiLang;
		this.onSubmit = onSubmit;
	}

	onOpen(): void {
		const { contentEl } = this;
		const i18n = t(this.uiLang);
		contentEl.empty();
		contentEl.addClass('nlm-modal');

		new Setting(contentEl)
			.setName(i18n.modalCreateNotebookTitle)
			.setHeading();

		new Setting(contentEl)
			.setName(i18n.modalCreateNotebookName)
			.setDesc(i18n.modalCreateNotebookDesc)
			.addText((text) => {
				text.setPlaceholder(i18n.modalCreateNotebookPlaceholder)
					.setValue(this.titleValue)
					.onChange((val) => {
						this.titleValue = val;
					});
				text.inputEl.addEventListener('keydown', (e) => {
					if (e.key === 'Enter' && this.titleValue.trim()) {
						e.preventDefault();
						this.close();
						this.onSubmit(this.titleValue.trim());
					}
				});
				window.setTimeout(() => text.inputEl.focus(), 50);
			});

		const footer = contentEl.createDiv({ cls: 'nlm-modal-footer' });
		const cancelBtn = footer.createEl('button', { text: i18n.btnCancel });
		cancelBtn.addEventListener('click', () => this.close());

		const createBtn = footer.createEl('button', {
			text: i18n.btnCreateNotebook,
			cls: 'mod-cta',
		});
		createBtn.addEventListener('click', () => {
			if (!this.titleValue.trim()) {
				new Notice(i18n.noticeEnterTitle);
				return;
			}
			this.close();
			this.onSubmit(this.titleValue.trim());
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class ArtifactConfigModal extends Modal {
	private options: ArtifactCreateOptions;
	private defaultFolderRel: string;
	private uiLang: UILanguage;
	private onSubmit: (options: ArtifactCreateOptions) => void;
	private folderSuggest: FolderSuggest | null = null;
	private folderInputEl: HTMLInputElement | null = null;
	private bridge?: NlmBridge;
	private notebookId?: string;
	private autoDownload: boolean;
	private suggestedShows: ImmersiveShowSuggestion[] = [];
	private selectedShowTitle = '';

	constructor(
		app: App,
		initialType: ArtifactType,
		defaultLanguage: string,
		defaultFolderRel: string,
		uiLang: UILanguage,
		onSubmit: (options: ArtifactCreateOptions) => void,
		bridge?: NlmBridge,
		notebookId?: string,
		autoDownload = true
	) {
		super(app);
		this.defaultFolderRel = defaultFolderRel;
		this.uiLang = uiLang;
		this.bridge = bridge;
		this.notebookId = notebookId;
		this.autoDownload = autoDownload;
		this.options = {
			type: initialType,
			language: defaultLanguage || 'de',
			targetFolderRel: defaultFolderRel,
			audioFormat: 'deep_dive',
			audioLength: 'long',
			audioMinutes: 10,
			reportFormat: 'Study Guide',
			quizCount: 5,
			quizDifficulty: 3,
			flashcardsDifficulty: 'medium',
			comicStyle: 'default',
			comicLength: 'medium',
			comicOrientation: 'landscape',
			downloadFormat: 'default',
			focus: '',
		};
		this.onSubmit = onSubmit;
	}

	onOpen(): void {
		this.render(true);
		// Defer FolderSuggest until after Modal.open() auto-focuses the first input,
		// so the folder dropdown doesn't pop open immediately when the modal opens.
		queueMicrotask(() => {
			if (!this.contentEl.isConnected) return;
			if (this.folderInputEl && document.activeElement === this.folderInputEl) {
				this.folderInputEl.blur();
			}
			if (this.folderInputEl && !this.folderSuggest) {
				this.folderSuggest = new FolderSuggest(this.app, this.folderInputEl);
			}
		});
	}

	private render(deferFolderSuggest = false): void {
		this.folderSuggest?.close();
		this.folderSuggest = null;
		this.folderInputEl = null;
		const { contentEl } = this;
		const i18n = t(this.uiLang);
		contentEl.empty();
		contentEl.addClass('nlm-modal');

		new Setting(contentEl)
			.setName(i18n.modalArtifactTitle)
			.setHeading();

		if (this.autoDownload) {
			new Setting(contentEl)
				.setName(i18n.modalTargetFolderName)
				.setDesc(i18n.modalTargetFolderDesc)
				.addText((text) => {
					this.folderInputEl = text.inputEl;
					text.setPlaceholder(i18n.modalTargetFolderPlaceholder)
						.setValue(this.options.targetFolderRel ?? '')
						.onChange((val) => {
							this.options.targetFolderRel = sanitizeVaultFolderPath(val);
						});
					if (!deferFolderSuggest) {
						this.folderSuggest = new FolderSuggest(this.app, text.inputEl);
					}
				})
				.addExtraButton((btn) => {
					btn.setIcon('rotate-ccw')
						.setTooltip(i18n.btnResetToNoteFolder)
						.onClick(() => {
							this.options.targetFolderRel = this.defaultFolderRel;
							if (this.folderInputEl) {
								this.folderInputEl.value = this.defaultFolderRel;
							}
						});
				});
		}

		new Setting(contentEl)
			.setName(i18n.modalArtifactTypeName)
			.setDesc(i18n.modalArtifactTypeDesc)
			.addDropdown((dd) => {
				dd.addOption('audio', i18n.optTypeAudio)
					.addOption('report', i18n.optTypeReport)
					.addOption('quiz', i18n.optTypeQuiz)
					.addOption('flashcards', i18n.optTypeFlashcards)
					.addOption('mind_map', i18n.optTypeMindmap)
					.addOption('slide_deck', i18n.optTypeSlides)
					.addOption('infographic', i18n.optTypeInfographic)
					.addOption('comic', i18n.optTypeComic)
					.setValue(this.options.type)
					.onChange((val) => {
						this.options.type = val as ArtifactType;
						this.render();
					});
			});

		if (this.options.type === 'audio') {
			new Setting(contentEl)
				.setName(i18n.modalAudioFormatName)
				.setDesc(i18n.modalAudioFormatDesc)
				.addDropdown((dd) => {
					dd.addOption('deep_dive', i18n.optAudioDeepDive)
						.addOption('brief', i18n.optAudioBrief)
						.addOption('critique', i18n.optAudioCritique)
						.addOption('debate', i18n.optAudioDebate)
						.addOption('immersive', i18n.optAudioImmersive)
						.setValue(this.options.audioFormat || 'deep_dive')
						.onChange((val) => {
							this.options.audioFormat = val as ArtifactCreateOptions['audioFormat'];
							this.render();
						});
				});

			if (this.options.audioFormat === 'immersive') {
				new Setting(contentEl)
					.setName(i18n.modalAudioMinutesName)
					.setDesc(i18n.modalAudioMinutesDesc)
					.addDropdown((dd) => {
						for (const mins of [5, 10, 20, 30, 40]) {
							dd.addOption(String(mins), `${mins} min`);
						}
						dd.setValue(String(this.options.audioMinutes || 10))
							.onChange((val) => {
								this.options.audioMinutes = Number(val) as ImmersiveMinutes;
							});
					});

				new Setting(contentEl)
					.setName(i18n.modalAudioArchetypeName)
					.addText((text) => {
						text.setPlaceholder(i18n.modalAudioArchetypePlaceholder)
							.setValue(this.options.audioArchetype || '')
							.onChange((val) => {
								this.options.audioArchetype = val;
							});
					});

				if (this.bridge && this.notebookId) {
					const bridge = this.bridge;
					const nbId = this.notebookId;
					const showsSetting = new Setting(contentEl)
						.setName(i18n.modalImmersiveShowsName)
						.setDesc(
							this.selectedShowTitle
								? i18n.noticeShowSpecSelected(this.selectedShowTitle)
								: i18n.modalImmersiveShowsDesc
						);
					const showsContainer = contentEl.createDiv();

					const renderShows = (): void => {
						showsSetting.setDesc(
							this.selectedShowTitle
								? i18n.noticeShowSpecSelected(this.selectedShowTitle)
								: i18n.modalImmersiveShowsDesc
						);
						showsContainer.empty();

						if (this.suggestedShows.length > 0) {
							const listEl = showsContainer.createDiv({
								cls: 'nlm-immersive-shows-list',
							});
							this.suggestedShows.forEach((show) => {
								const isSelected = this.selectedShowTitle === show.title;
								const row = listEl.createDiv({
									cls: `nlm-immersive-show-row is-clickable ${isSelected ? 'is-selected' : ''}`,
									attr: { role: 'button', tabindex: '0' },
								});
								const info = row.createDiv({ cls: 'nlm-immersive-show-info' });
								info.createEl('strong', { text: show.title });
								if (show.description) {
									info.createDiv({
										cls: 'nlm-immersive-show-desc',
										text: show.description,
									});
								}
								const btns = row.createDiv({ cls: 'nlm-immersive-show-actions' });
								const useBtn = btns.createEl('button', {
									text: isSelected ? `✓ ${i18n.btnUseShowSpec}` : i18n.btnUseShowSpec,
									cls: isSelected ? 'mod-cta' : '',
								});

								const toggleSelect = (): void => {
									if (this.selectedShowTitle === show.title) {
										this.options.immersiveShowSpec = undefined;
										this.selectedShowTitle = '';
									} else {
										this.options.immersiveShowSpec =
											show.show_spec ??
											(show as unknown as Record<string, unknown>);
										this.selectedShowTitle = show.title;
									}
									renderShows();
								};

								row.addEventListener('click', toggleSelect);
								row.addEventListener('keydown', (e) => {
									if (e.key === 'Enter' || e.key === ' ') {
										e.preventDefault();
										toggleSelect();
									}
								});
								useBtn.addEventListener('click', (e) => {
									e.stopPropagation();
									toggleSelect();
								});
							});
						}
					};

					showsSetting.addButton((btn) => {
						btn.setButtonText(i18n.btnLoadImmersiveShows).onClick(() => {
							void (async () => {
								btn.setDisabled(true);
								btn.setButtonText('⏳ ...');
								try {
									this.suggestedShows = await bridge.getImmersiveShows(nbId);
									if (!this.contentEl.isConnected) return;
									renderShows();
								} catch (err) {
									if (!this.contentEl.isConnected) return;
									new Notice(err instanceof Error ? err.message : String(err));
								} finally {
									if (this.contentEl.isConnected) {
										btn.setDisabled(false);
										btn.setButtonText(i18n.btnLoadImmersiveShows);
									}
								}
							})();
						});
					});

					renderShows();
				}
			} else {
				new Setting(contentEl)
					.setName(i18n.modalAudioLengthName)
					.setDesc(i18n.modalAudioLengthDesc)
					.addDropdown((dd) => {
						dd.addOption('short', i18n.optLengthShort)
							.addOption('default', i18n.optLengthDefault)
							.addOption('long', i18n.optLengthLong)
							.setValue(this.options.audioLength || 'long')
							.onChange((val) => {
								this.options.audioLength = val as ArtifactCreateOptions['audioLength'];
							});
					});
			}
		}

		if (this.options.type === 'report') {
			new Setting(contentEl)
				.setName(i18n.modalReportFormatName)
				.addDropdown((dd) => {
					dd.addOption('Study Guide', i18n.optReportStudyGuide)
						.addOption('Briefing Doc', i18n.optReportBriefing)
						.addOption('Blog Post', i18n.optReportBlog)
						.addOption('Create Your Own', i18n.optReportCustom)
						.setValue(this.options.reportFormat || 'Study Guide')
						.onChange((val) => {
							this.options.reportFormat = val as ArtifactCreateOptions['reportFormat'];
						});
				});
		}

		if (this.options.type === 'quiz') {
			new Setting(contentEl)
				.setName(i18n.modalQuizCountName)
				.addSlider((slider) => {
					slider
						.setLimits(2, 15, 1)
						.setValue(this.options.quizCount || 5)
						.setDynamicTooltip()
						.onChange((val) => {
							this.options.quizCount = val;
						});
				});

			new Setting(contentEl)
				.setName(i18n.modalQuizDiffName)
				.addSlider((slider) => {
					slider
						.setLimits(1, 5, 1)
						.setValue(this.options.quizDifficulty || 3)
						.setDynamicTooltip()
						.onChange((val) => {
							this.options.quizDifficulty = val;
						});
				});
		}

		if (this.options.type === 'flashcards') {
			new Setting(contentEl)
				.setName(i18n.modalFlashcardsDiffName)
				.addDropdown((dd) => {
					dd.addOption('easy', i18n.optDiffEasy)
						.addOption('medium', i18n.optDiffMedium)
						.addOption('hard', i18n.optDiffHard)
						.setValue(this.options.flashcardsDifficulty || 'medium')
						.onChange((val) => {
							this.options.flashcardsDifficulty =
								val as ArtifactCreateOptions['flashcardsDifficulty'];
						});
				});
		}

		if (this.options.type === 'comic') {
			new Setting(contentEl)
				.setName(i18n.modalComicStyleName)
				.addDropdown((dd) => {
					dd.addOption('default', i18n.optComicDefault)
						.addOption('watercolor', i18n.optComicWatercolor)
						.addOption('kawaii', i18n.optComicKawaii)
						.addOption('fantasy', i18n.optComicFantasy)
						.setValue(this.options.comicStyle || 'default')
						.onChange((val) => {
							this.options.comicStyle = val as ComicStyle;
						});
				});

			new Setting(contentEl)
				.setName(i18n.modalComicLengthName)
				.addDropdown((dd) => {
					dd.addOption('one_page', i18n.optComicOnePage)
						.addOption('medium', i18n.optComicMedium)
						.addOption('long', i18n.optComicLong)
						.setValue(this.options.comicLength || 'medium')
						.onChange((val) => {
							this.options.comicLength = val as ComicLength;
						});
				});

			new Setting(contentEl)
				.setName(i18n.modalComicOrientationName)
				.addDropdown((dd) => {
					dd.addOption('landscape', i18n.optComicLandscape)
						.addOption('portrait', i18n.optComicPortrait)
						.setValue(this.options.comicOrientation || 'landscape')
						.onChange((val) => {
							this.options.comicOrientation = val as ComicOrientation;
						});
				});
		}

		if (this.options.type === 'slide_deck' || this.options.type === 'comic') {
			new Setting(contentEl)
				.setName(i18n.modalDownloadFormatName)
				.addDropdown((dd) => {
					dd.addOption('default', i18n.optFormatPdf)
						.addOption('png', i18n.optFormatPng)
						.setValue(this.options.downloadFormat || 'default')
						.onChange((val) => {
							this.options.downloadFormat = val as ArtifactDownloadFormat;
						});
				});
		}

		if (
			this.options.type === 'audio' ||
			this.options.type === 'report' ||
			this.options.type === 'slide_deck' ||
			this.options.type === 'infographic' ||
			this.options.type === 'comic'
		) {
			const defaultLangCode = this.options.language || 'de';
			new Setting(contentEl)
				.setName(i18n.modalLanguageName)
				.setDesc(i18n.modalLanguageDesc)
				.addText((text) => {
					text.setPlaceholder(defaultLangCode)
						.setValue(defaultLangCode)
						.onChange((val) => {
							this.options.language = val.trim();
						});
				});
		}

		const focusSetting = new Setting(contentEl)
			.setName(i18n.modalFocusName)
			.setDesc(i18n.modalFocusDesc);
		focusSetting.settingEl.addClass('nlm-focus-setting-block');
		focusSetting.addTextArea((ta) => {
			ta.setPlaceholder(i18n.modalFocusPlaceholder)
				.setValue(this.options.focus || '')
				.onChange((val) => {
					this.options.focus = val;
				});
			ta.inputEl.rows = 6;
			ta.inputEl.addClass('nlm-full-width-textarea');
		});

		const footer = contentEl.createDiv({ cls: 'nlm-modal-footer' });
		const cancelBtn = footer.createEl('button', { text: i18n.btnCancel });
		cancelBtn.addEventListener('click', () => this.close());

		const startBtn = footer.createEl('button', {
			text: i18n.btnStartGeneration,
			cls: 'mod-cta',
		});
		startBtn.addEventListener('click', () => {
			this.close();
			this.onSubmit(this.options);
		});
	}

	onClose(): void {
		this.folderSuggest?.close();
		this.folderSuggest = null;
		this.folderInputEl = null;
		this.contentEl.empty();
	}
}
