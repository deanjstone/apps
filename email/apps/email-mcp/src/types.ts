export interface MessageSummary {
  id: number;
  messageId: string | null;
  sender: string;
  subject: string;
  recipientsJson: string;
  threadId: string;
  readState: boolean;
  trashState: boolean;
  receivedAt: number;
}

export interface Attachment {
  filename: string | null;
  mimeType: string;
  contentBase64: string;
}

export interface MessageDetail extends MessageSummary {
  bodyText: string;
  bodyHtml: string | null;
  attachments: Attachment[];
}

export interface ListFilter {
  limit: number;
  cursor?: string;
  threadId?: string;
  readState?: boolean;
  // Omitted (undefined) defaults to excluding trashed messages — matches
  // normal inbox semantics (trash hidden unless explicitly asked for).
  trashState?: boolean;
}

export interface ListResult {
  messages: MessageSummary[];
  nextCursor: string | null;
}

export interface SearchFilter {
  query: string;
  sender?: string;
  dateFrom?: number;
  dateTo?: number;
  readState?: boolean;
  trashState?: boolean;
  limit: number;
}

export interface EmailStore {
  listEmails(filter: ListFilter): Promise<ListResult>;
  getEmail(id: number): Promise<MessageDetail | null>;
  searchEmails(filter: SearchFilter): Promise<MessageSummary[]>;
  markRead(id: number): Promise<boolean>;
  setTrash(id: number, trashed: boolean): Promise<boolean>;
}
