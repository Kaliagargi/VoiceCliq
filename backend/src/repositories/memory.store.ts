import type {
  AudioDescriptionRecord,
  ProcessingJobRecord,
  TranscriptDocument,
  TutorConversationRecord,
  UserRecord,
  VideoRecord,
} from "../types/domain";

export interface MockAuthAccount {
  userId: string;
  email: string;
  name: string;
  passwordHash: string;
  verified: boolean;
  verificationCode?: string;
  resetCode?: string;
}

class MemoryStore {
  users = new Map<string, UserRecord>();
  usersByEmail = new Map<string, string>();
  authAccounts = new Map<string, MockAuthAccount>();
  videos = new Map<string, VideoRecord>();
  jobs = new Map<string, ProcessingJobRecord>();
  descriptions = new Map<string, AudioDescriptionRecord[]>();
  conversations = new Map<string, TutorConversationRecord>();
  s3Objects = new Map<string, { body: Buffer; contentType: string; size: number }>();
  transcripts = new Map<string, TranscriptDocument>();
  queuedMessages: Array<{ id: string; body: unknown; createdAt: string }> = [];

  clear(): void {
    this.users.clear();
    this.usersByEmail.clear();
    this.authAccounts.clear();
    this.videos.clear();
    this.jobs.clear();
    this.descriptions.clear();
    this.conversations.clear();
    this.s3Objects.clear();
    this.transcripts.clear();
    this.queuedMessages = [];
  }
}

export const memoryStore = new MemoryStore();
