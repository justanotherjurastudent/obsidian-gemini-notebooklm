import { UILanguage } from './i18n';

export interface NotebookInfo {
	id: string;
	title: string;
	source_count: number;
	updated_at: string;
}

export interface SourceInfo {
	id: string;
	title: string;
	type: string;
	url: string | null;
	status: number;
}

export interface QueryReference {
	source_id: string;
	citation_number: number;
	cited_text: string;
}

export interface QueryResult {
	answer: string;
	question: string;
	conversation_id?: string;
	sources_used?: string[];
	citations?: Record<string, string>;
	references?: QueryReference[];
}

export interface ChatMessage {
	id: string;
	role: 'user' | 'assistant' | 'system';
	content: string;
	timestamp: number;
	references?: QueryReference[];
	contextFiles?: string[];
}

export type ArtifactType =
	| 'audio'
	| 'report'
	| 'quiz'
	| 'flashcards'
	| 'mind_map'
	| 'slide_deck'
	| 'infographic'
	| 'comic';

export type AudioFormat =
	| 'deep_dive'
	| 'brief'
	| 'critique'
	| 'debate'
	| 'immersive';

export type ImmersiveMinutes = 5 | 10 | 20 | 30 | 40;
export type ComicStyle = 'default' | 'watercolor' | 'kawaii' | 'fantasy';
export type ComicLength = 'one_page' | 'medium' | 'long';
export type ComicOrientation = 'landscape' | 'portrait';
export type ArtifactDownloadFormat = 'default' | 'png';

export interface ImmersiveShowSuggestion {
	index?: number;
	title: string;
	description?: string;
	archetype?: string;
	archetype_id?: string;
	show_spec?: Record<string, unknown>;
}

export interface ArtifactCreateOptions {
	type: ArtifactType;
	focus?: string;
	language?: string;
	targetFolderRel?: string;
	audioFormat?: AudioFormat;
	audioLength?: 'short' | 'default' | 'long';
	audioMinutes?: ImmersiveMinutes;
	audioArchetype?: string;
	immersiveShowSpec?: Record<string, unknown>;
	reportFormat?: 'Briefing Doc' | 'Study Guide' | 'Blog Post' | 'Create Your Own';
	quizCount?: number;
	quizDifficulty?: number;
	flashcardsDifficulty?: 'easy' | 'medium' | 'hard';
	mindmapTitle?: string;
	comicStyle?: ComicStyle;
	comicLength?: ComicLength;
	comicOrientation?: ComicOrientation;
	downloadFormat?: ArtifactDownloadFormat;
	sourceIds?: string[];
}

export interface ArtifactJob {
	id: string;
	notebookId: string;
	notebookTitle: string;
	type: ArtifactType;
	label: string;
	focusPrompt?: string;
	targetFolderRel: string;
	targetFolderAbs?: string;
	sourceNoteName: string;
	sourceNotePath: string;
	createdAt: number;
	status: 'queued' | 'processing' | 'completed' | 'failed';
	downloaded: boolean;
	downloadedFilePath?: string;
	downloadFormat?: ArtifactDownloadFormat;
	remoteUrl?: string;
	error?: string;
}

export interface StudioArtifactStatus {
	id: string;
	artifact_id: string;
	type: string;
	status: string;
	custom_instructions?: string | null;
	title?: string | null;
	created_at?: string | null;
	url?: string | null;
	artifact_url?: string | null;
	audio_url?: string | null;
	audio_format?: string | null;
	target_duration_minutes?: number | null;
	archetype_id?: string | null;
	show_description?: string | null;
	speaker_descriptions?: unknown;
	sound_direction?: string | null;
	video_url?: string | null;
	infographic_url?: string | null;
	slide_deck_url?: string | null;
	slide_deck_page_count?: number | null;
	comic_url?: string | null;
	comic_page_count?: number | null;
	report_content?: string | null;
	flashcard_count?: number | null;
	duration_seconds?: number | null;
	source_ids?: string[];
}

export interface NlmHealthStatus {
	installed: boolean;
	authenticated: boolean;
	version: string;
	account: string;
	profile?: string;
	resolvedPath: string;
}

export interface NotebookLMPluginSettings {
	uiLanguage: UILanguage;
	nlmPath: string;
	defaultLanguage: string;
	pollIntervalSeconds: number;
	autoIncludeActiveNote: boolean;
	autoDownloadArtifacts: boolean;
	autoInsertLinkIntoNote: boolean;
	convertMindmapToMermaid: boolean;
	activeNotebookId: string;
	artifactJobs: ArtifactJob[];
	chatHistories: Record<
		string,
		{ conversationId?: string; scopeKey?: string; messages: ChatMessage[] }
	>;
	uploadedFileMap: Record<string, Record<string, string>>;
	uploadedFileMtimes: Record<string, Record<string, number>>;
	disabledSourceIds: Record<string, string[]>;
}

export const DEFAULT_SETTINGS: NotebookLMPluginSettings = {
	uiLanguage: 'auto',
	nlmPath: '',
	defaultLanguage: 'de',
	pollIntervalSeconds: 15,
	autoIncludeActiveNote: true,
	autoDownloadArtifacts: true,
	autoInsertLinkIntoNote: false,
	convertMindmapToMermaid: true,
	activeNotebookId: '',
	artifactJobs: [],
	chatHistories: {},
	uploadedFileMap: {},
	uploadedFileMtimes: {},
	disabledSourceIds: {},
};
