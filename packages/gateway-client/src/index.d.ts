export declare const DEFAULT_GATEWAY_URL: "http://127.0.0.1:58900";
export declare const INTERACTION_TYPES: readonly [
  "permission",
  "file_permission",
  "ask_question",
  "run_command",
  "approval",
  "browser_download",
  "mcp",
  "elicitation",
];
export declare const AUTO_APPROVE_TYPES: Set<string>;

export type ResolvedCascadeStatus = "RUNNING" | "ACTION" | "ERROR" | "IDLE";

export type GatewayErrorCode =
  | "unreachable"
  | "auth_required"
  | "not_found"
  | "workspace_not_allowed"
  | "http_error"
  | "invalid_model"
  | "invalid_input"
  | "ws_error"
  | "gateway_error";

export declare class GatewayError extends Error {
  code: GatewayErrorCode | string;
  status?: number;
  data?: unknown;
  url?: string;
  cascadeId?: string;
  constructor(
    message: string,
    opts?: {
      code?: string;
      status?: number;
      data?: unknown;
      url?: string;
      cascadeId?: string;
      cause?: unknown;
    }
  );
}

export interface WorkspaceEntry {
  workspaceFolderAbsoluteUri: string | null;
  gitRootAbsoluteUri: string | null;
  folderPath: string | null;
  gitRootPath: string | null;
  branchName: string | null;
}

export interface SessionSummary {
  id: string;
  cascadeId: string;
  trajectoryId: string;
  title: string;
  status: ResolvedCascadeStatus;
  resolvedStatus: ResolvedCascadeStatus;
  rawStatus: string;
  needsInput: boolean;
  actionKind: string | null;
  isWorking: boolean;
  hasRunningTasks: boolean;
  hasError: boolean;
  errorMessage: string | null;
  isUnread: boolean;
  triageBucket: string | null;
  workspaceName: string | null;
  repoName: string | null;
  currentBranch: string | null;
  environmentKind: string | null;
  stepCount: number;
  lastModifiedTime: string;
  createdTime: string;
  workspaces: WorkspaceEntry[];
  workspaceUris: string[];
  paths: string[];
}

export interface InteractionOption {
  id: string;
  text?: string;
  isDeny?: boolean;
  scope?: number;
  [key: string]: unknown;
}

export interface InteractionQuestion {
  question?: string;
  options: InteractionOption[];
  hasWriteIn?: boolean;
  isMultiSelect?: boolean;
  defaultOptionId?: string;
  [key: string]: unknown;
}

export interface PendingInteraction {
  type: string;
  stepIndex: number;
  substepIndex: number;
  trajectoryId: string;
  title: string;
  description: string;
  target: string;
  toolArguments: string;
  suggestedDirectoryScope: string;
  options: InteractionOption[];
  hasWriteIn: boolean;
  writeInLabel: string;
  defaultOptionId: string;
  questions: InteractionQuestion[];
  isMultiSelect: boolean;
  riskLevel: string | null;
  riskReason: string | null;
  dismissed: boolean;
  key: string;
}

export interface CascadeMessage {
  id: string;
  type: string;
  role: string;
  stepIndex?: number;
  text: string;
  content: string;
  model?: string;
  modelName?: string;
  timestamp?: string;
  completedAt?: string;
  startedAt?: string;
  durationMs?: number;
  imageUrls?: string[];
  slashCommands?: unknown[];
  toolCount?: number;
  toolNames?: string[];
  toolDetails?: unknown[];
  focusText?: string;
  thinking?: string;
  thinkingDuration?: number;
  thinkingBlocks?: unknown[];
  stepPlan?: {
    items?: Array<{ text?: string; title?: string; status?: string; [key: string]: unknown }>;
    [key: string]: unknown;
  };
  subagent?: Record<string, unknown>;
  workflow?: Record<string, unknown>;
}

export interface MessagesPayload {
  cascadeId: string;
  trajectoryId: string;
  title: string;
  status: string;
  resolvedStatus: ResolvedCascadeStatus;
  isBusy: boolean;
  hasError: boolean;
  errorMessage: string | null;
  duration: unknown;
  totalSteps: number;
  totalTools: number;
  totalMessages: number;
  hasMore: boolean;
  nextOffset: number | null;
  incremental: boolean;
  historyEpoch: string | null;
  messages: CascadeMessage[];
  queuedMessages: Array<Record<string, unknown>>;
  queueMode: string | null;
  managedQueueEnabled: boolean;
  deliveryStrategy: string | null;
  activeModel: string | null;
  activeModelName: string | null;
  desktopActiveModel: string | null;
  desktopActiveModelName: string | null;
  contextMeter: Record<string, unknown> | null;
  activePlan: Record<string, unknown> | null;
  subagents: Array<Record<string, unknown>>;
  hasRunningSubagents: boolean;
  runningTasks: Array<Record<string, unknown>>;
  pendingInteraction: PendingInteraction | null;
  interactionDismissed: boolean;
  canProceed: boolean;
  proceedDismissed: boolean;
  proceedArtifactUri: string | null;
  startedAt: string | null;
}

export interface GatewayModel {
  id: string;
  name: string;
  provider: string | null;
  enum: string | null;
  supportsImages: boolean;
  thinking: boolean;
  tag: string | null;
  maxTokens: number | null;
}

export interface ModelsPayload {
  models: GatewayModel[];
  defaults: Record<string, string>;
  live: boolean;
  desktopActiveModel: string | null;
  desktopActiveModelName: string | null;
}

export interface SlashCommand {
  name: string;
  title: string;
  description: string;
  icon: string | null;
  kind: string;
  usageCount: number;
}

export interface GatewayStatus {
  status: string;
  os: string | null;
  platform: string | null;
  gatewayId: string | null;
  gatewayName: string | null;
  gatewayVersion: string | null;
  gatewayArch: string | null;
  upstream: {
    isHealthy: boolean;
    is_healthy: boolean;
    pid: number | null;
    port: number | null;
    scheme: string | null;
    discoveredAt: string | null;
  };
  summary: {
    runningCount: number;
    actionCount: number;
    unreadCount: number;
    pendingCount: number;
    errorCount: number;
    queuedCount: number;
    totalActive: number;
    running_count: number;
    action_count: number;
    unread_count: number;
    pending_count: number;
    error_count: number;
    queued_count: number;
    total_active: number;
  };
  unifiedCursor: Record<string, unknown> | null;
  unified_cursor: Record<string, unknown> | null;
  compat: Record<string, unknown> | null;
  timestamp: string | null;
}

export interface GatewayClientOptions {
  gatewayUrl?: string;
  interactionSource?: string;
  userAgent?: string;
  fetchImpl?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  env?: Record<string, string | undefined>;
  wsOpenFn?: typeof openGatewayWebSocket;
  nowFn?: () => number;
}

export interface GatewayClient {
  readonly baseUrl: string;
  readonly origin: string;
  readonly redactedBaseUrl: string;
  requestJson(pathname: string, reqOpts?: RequestInit): Promise<any>;
  rpc(method: string, body?: Record<string, unknown>, headers?: Record<string, string>): Promise<any>;
  getStatus(): Promise<GatewayStatus>;
  listSessions(opts?: { includeArchived?: boolean }): Promise<SessionSummary[]>;
  getMessages(
    cascadeId: string,
    opts?: {
      limit?: number;
      offset?: number;
      afterOffset?: number;
      fallbackTrajectoryId?: string;
    }
  ): Promise<MessagesPayload>;
  getModels(opts?: { force?: boolean }): Promise<ModelsPayload>;
  resolveModel(query: string, opts?: { force?: boolean }): Promise<{ id: string; name: string; model: GatewayModel }>;
  getSlashCommands(opts?: { force?: boolean }): Promise<{ commands: SlashCommand[]; byLower: Map<string, SlashCommand> }>;
  buildItems(text: string): Promise<{
    items: Array<Record<string, unknown>>;
    isSlash: boolean;
    slashCommand: SlashCommand | null;
    display: string;
  }>;
  createSession(opts?: {
    workspaceDir?: string;
    workspaceUri?: string;
    prompt?: string;
    model?: string;
    clientMessageId?: string;
  }): Promise<{
    cascadeId: string;
    workspaceUri: string;
    model: string | null;
    isSlash: boolean;
    display: string;
    clientMessageId: string;
  }>;
  sendMessage(opts: {
    cascadeId: string;
    text?: string;
    items?: Array<Record<string, unknown>>;
    model?: string;
    deliveryStrategy?: number;
    queueIfBusy?: boolean | "auto" | "queue";
    isBusy?: boolean;
    clientMessageId?: string;
  }): Promise<{
    cascadeId: string;
    queued: boolean;
    deliveryStrategy: number | null;
    model: string | null;
    isSlash: boolean;
    display: string;
    items: Array<Record<string, unknown>>;
    clientMessageId: string;
  }>;
  submitInteraction(opts: {
    cascadeId: string;
    trajectoryId?: string;
    interaction?: PendingInteraction | null;
    stepIndex?: number;
    substepIndex?: number;
    type?: string;
    optionId?: string;
    allow?: boolean;
    scope?: number;
    target?: string;
    writeInResponse?: string;
    skipped?: boolean;
    questionResponses?: Array<{
      selectedOptionIds: string[];
      writeInResponse: string;
      skipped: boolean;
    }>;
    source?: string;
  }): Promise<any>;
  proceedPlan(opts: {
    cascadeId: string;
    proceedArtifactUri?: string;
    model?: string;
    clientMessageId?: string;
  }): Promise<{ cascadeId: string; proceedArtifactUri: string; clientMessageId: string }>;
  dismissProceed(opts: { cascadeId: string; totalSteps?: number }): Promise<any>;
  stopCascade(cascadeId: string): Promise<{ stoppedConversationIds: string[]; state: MessagesPayload | null }>;
  stopTask(opts: { cascadeId: string; stepIndex: number; taskId?: string }): Promise<any>;
  deleteSession(cascadeId: string): Promise<{ cascadeId: string; deleted: boolean }>;
  getWsTicket(): Promise<string | null>;
  openCascadeStream(
    cascadeId: string,
    handlers?: {
      onOpen?: () => void;
      onMessage?: (raw: string | Buffer) => void;
      onError?: (err: Error) => void;
      onClose?: () => void;
    }
  ): Promise<{ sendText(text: string): void; close(): void }>;
}

export interface CascadeWatcherOptions {
  limit?: number;
  activePollMs?: number;
  idlePollMs?: number;
  wsSafetyPollMs?: number;
  preferWs?: boolean;
  fallbackTrajectoryId?: string;
  onUpdate?: (snapshot: MessagesPayload) => void;
  onDeleted?: (info: { cascadeId: string; reason?: string }) => void;
  onError?: (err: Error) => void;
  onTransport?: (info: { transport: "ws" | "poll"; connected: boolean }) => void;
}

export interface CascadeWatcher {
  readonly cascadeId: string;
  start(): void;
  stop(): void;
  refresh(opts?: { forceFull?: boolean }): Promise<void>;
  getSnapshot(): MessagesPayload | null;
  isStopped(): boolean;
  isWsConnected(): boolean;
}

export declare function resolveGatewayUrl(explicitUrl?: string, env?: Record<string, string | undefined>): string;
export declare function isLoopbackUrl(urlStr: string): boolean;
export declare function redactUrl(rawUrl: string): string;
export declare function redactText(text: string): string;
export declare function canonicalizePath(dir: string): string;
export declare function toWorkspaceUri(dir: string): string;
export declare function fileUriToPath(uri: string): string;
export declare function basenameFromUri(uri: string): string;
export declare function cwdMatchRank(sessionPaths: string[], workspaceDir: string): number;
export declare function cwdMatches(sessionOrPaths: string[] | { paths?: string[] }, workspaceDir: string): boolean;
export declare function isWorkspaceNotAllowedMessage(message: string): boolean;
export declare function createHttpError(status: number, rawMessage: string, opts?: { url?: string; data?: unknown }): GatewayError;
export declare function createUnreachableError(url: string, cause?: unknown): GatewayError;
export declare function hasNonDaemonRunningTasks(runningTasks: unknown): boolean;
export declare function isPayloadBusy(data: unknown): boolean;
export declare function resolveCascadeStatus(data: unknown): ResolvedCascadeStatus;
export declare function isSubagentTrajectory(id: string, summary: unknown): boolean;
export declare function interactionDedupKey(pi: unknown, fallbackTrajectoryId?: string): string;
export declare function isActionableInteraction(pi: unknown): boolean;
export declare function normalizePendingInteraction(pi: unknown, fallbackTrajectoryId?: string): PendingInteraction | null;
export declare function normalizeSessionSummary(id: string, s?: Record<string, unknown>): SessionSummary;
export declare function summariesToSessions(data: unknown): SessionSummary[];
export declare function normalizeMessage(m?: Record<string, unknown>): CascadeMessage;
export declare function normalizeMessagesPayload(data?: Record<string, unknown>, opts?: { fallbackTrajectoryId?: string }): MessagesPayload;
export declare function mergeIncrementalMessages(existing: CascadeMessage[], incoming: CascadeMessage[]): CascadeMessage[];
export declare function normalizeModelsPayload(data?: Record<string, unknown>): ModelsPayload;
export declare function resolveCanonicalModel(query: string, models: GatewayModel[]): { id: string; name: string; model: GatewayModel };
export declare function normalizeSlashCommands(data?: Record<string, unknown>): { commands: SlashCommand[]; byLower: Map<string, SlashCommand> };
export declare function buildSendItems(
  text: string,
  slashCommandsMap: Map<string, SlashCommand> | Record<string, SlashCommand>
): {
  items: Array<Record<string, unknown>>;
  isSlash: boolean;
  slashCommand: SlashCommand | null;
  display: string;
};
export declare function normalizeStatusPayload(data?: Record<string, unknown>): GatewayStatus;
export declare function formatAge(ts: string | number | undefined, nowMs?: number): string;
export declare function truncateText(s: string | undefined, maxLen?: number): string;
export declare function encodeWsFrame(opcode: number, payload: Buffer | string): Buffer;
export declare function parseWsFrames(buf: Buffer): { frames: Array<{ fin: boolean; opcode: number; payload: Buffer }>; rest: Buffer };
export declare function resolveWsConnectOptions(urlStr: string): {
  url: URL;
  isSecure: boolean;
  host: string;
  port: number;
  servername: string;
  path: string;
  hostHeader: string;
  defaultOrigin: string;
  redactedUrl: string;
};
export declare function openGatewayWebSocket(
  urlStr: string,
  handlers?: {
    origin?: string;
    userAgent?: string;
    rejectUnauthorized?: boolean;
    connectFn?: (opts: ReturnType<typeof resolveWsConnectOptions>) => any;
    onOpen?: () => void;
    onMessage?: (raw: string | Buffer) => void;
    onError?: (err: Error) => void;
    onClose?: () => void;
  }
): { sendText(text: string): void; close(): void };
export declare function createClientMessageId(prefix?: string): string;
export declare function createGatewayClient(options?: GatewayClientOptions): GatewayClient;
export declare function createCascadeWatcher(client: GatewayClient, cascadeId: string, options?: CascadeWatcherOptions): CascadeWatcher;
