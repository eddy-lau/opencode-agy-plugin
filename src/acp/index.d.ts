export type ResolvedStatus = "RUNNING" | "ACTION" | "ERROR" | "IDLE";

export type AcpWireEventKind =
  | "acp.request"
  | "acp.response"
  | "acp.notification"
  | "acp.server_request"
  | "acp.server_response"
  | "acp.lifecycle";

export interface AcpWireEvent {
  kind: AcpWireEventKind;
  direction: "in" | "out" | "event";
  timestamp: string;
  id?: string | number | null;
  method?: string;
  sessionId?: string;
  params?: unknown;
  result?: unknown;
  error?: unknown;
  durationMs?: number;
  event?: string;
  detail?: unknown;
}

export class GatewayError extends Error {
  code: string;
  status: number | null;
  rpcCode: number | null;
  details: unknown;
  cascadeId: string | null;
  constructor(
    message: string,
    opts?: {
      code?: string;
      status?: number | null;
      rpcCode?: number | null;
      details?: unknown;
      cause?: unknown;
      cascadeId?: string | null;
    }
  );
}

export const AcpError: typeof GatewayError;
export function classifyAcpError(
  rpcError: { code?: number; message?: string; data?: unknown },
  context?: { method?: string; cascadeId?: string | null }
): GatewayError;
export function isRecoverableTransportError(errOrMessage: unknown): boolean;

export const DEFAULT_AGY_BIN: string;
export const INTERACTION_TYPES: readonly string[];

export function resolveAgyBin(
  explicit?: string,
  env?: NodeJS.ProcessEnv,
  fsHooks?: { existsSync?: (p: string) => boolean; homedir?: () => string }
): string;
export function redactText(rawText: string): string;
export function sanitizeAcpChildEnv(env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export function canonicalizePath(dir: string): string;
export function toWorkspaceUri(dir: string): string;
export function fileUriToPath(uriOrPath: string | null | undefined): string | null;
export function basenameFromUri(uriOrPath: string | null | undefined): string;
export function cwdMatchRank(sessionPaths: string[], targetDir: string): 0 | 1 | 2 | 3;
export function cwdMatches(session: { paths?: string[] }, targetDir: string): boolean;

export function buildAcpSpawnArgs(opts?: {
  processPerSession?: boolean;
  sandbox?: boolean;
  dangerouslySkipPermissions?: boolean;
  addDirs?: string[];
  agent?: string;
  logFile?: string;
  disableTelemetry?: boolean;
}): string[];

export interface WorkspaceRef {
  path: string | null;
  gitRoot: string | null;
  branchName: string | null;
  uri: string | null;
}

export interface SessionSummary {
  id: string;
  cascadeId: string;
  trajectoryId: string;
  title: string;
  status: ResolvedStatus;
  resolvedStatus: ResolvedStatus;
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
  workspaces: WorkspaceRef[];
  workspaceUris: string[];
  paths: string[];
}

export interface InteractionOption {
  id: string;
  text: string;
  kind?: string;
  isDeny: boolean;
  scope: number;
}

export interface InteractionQuestion {
  fieldName?: string;
  fieldType?: string;
  question: string;
  isMultiSelect: boolean;
  hasWriteIn: boolean;
  defaultOptionId?: string;
  options: InteractionOption[];
}

export interface ElicitationFieldSpec {
  name: string;
  type: string;
  itemType?: string;
  writeInFieldName?: string;
  enumValues?: unknown[];
  oneOfValues?: unknown[];
}

export interface AcpToolDiff {
  path: string;
  oldText: string | null;
  newText: string;
}

export type AcpPromptBlock =
  | { type: "text"; text: string }
  | { type: "image"; mimeType: string; data: string; uri?: string }
  | { type: "audio"; mimeType: string; data: string }
  | {
      type: "resource";
      resource:
        | { uri: string; mimeType?: string; text: string }
        | { uri: string; mimeType?: string; blob: string };
    }
  | { type: "resource_link"; uri: string; name: string; mimeType?: string; title?: string; description?: string; size?: number };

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
  defaultOptionId: string;
  hasWriteIn: boolean;
  writeInLabel: string;
  isMultiSelect: boolean;
  riskLevel: string;
  riskReason: string;
  rpcRequestId?: string | number;
  toolCallId?: string;
  toolName?: string;
  elicitationFields?: string[];
  elicitationFieldSpecs?: ElicitationFieldSpec[];
  options: InteractionOption[];
  questions: InteractionQuestion[];
  key: string;
}

export interface CascadeMessage {
  id: string;
  type: string;
  role: string;
  text: string;
  content: string;
  modelName: string | null;
  imageUrls: string[];
  slashCommands: Array<string | { name?: string }>;
  timestamp?: string;
  toolCount?: number;
  toolNames?: string[];
  toolDetails?: unknown[];
  focusText?: string;
  thinking?: string;
  thinkingDuration?: number;
  stepPlan?: { items?: Array<{ text?: string; title?: string; status: string }> };
  subagent?: Record<string, unknown>;
  workflow?: Record<string, unknown>;
}

export interface MessagesPayload {
  cascadeId: string;
  trajectoryId: string;
  title: string;
  status: ResolvedStatus;
  resolvedStatus: ResolvedStatus;
  rawStatus: string;
  isWorking: boolean;
  isBusy: boolean;
  hasRunningSubagents: boolean;
  runningTaskCount: number;
  hasError: boolean;
  errorMessage: string | null;
  historyEpoch: string;
  incremental: boolean;
  totalMessages: number;
  totalSteps: number;
  hasMore: boolean;
  canProceed: boolean;
  proceedArtifactUri: string | null;
  messages: CascadeMessage[];
  pendingInteraction: PendingInteraction | null;
  queuedMessages: Array<Record<string, unknown>>;
  contextMeter: Record<string, unknown> | null;
  activePlan: Record<string, unknown> | null;
  currentModelId?: string | null;
  currentModeId?: string | null;
  currentThoughtLevel?: string | null;
}

export interface ThoughtLevelOption {
  value: string;
  name: string;
  description?: string;
}

export interface ThoughtLevelInfo {
  available: boolean;
  currentValue: string;
  options: ThoughtLevelOption[];
}

export type AcpMcpServer =
  | {
      name: string;
      command: string;
      args: string[];
      env: Array<{ name: string; value: string }>;
    }
  | {
      type: "http";
      name: string;
      url: string;
      headers: Array<{ name: string; value: string }>;
    };

export interface ModelRecord {
  id: string;
  name: string;
  provider: string;
  supportsImages: boolean;
  thinking: boolean;
  tag?: string | null;
  maxTokens?: number;
}

export interface ModelsPayload {
  models: ModelRecord[];
  defaults: Record<string, string>;
  desktopActiveModel: string | null;
  desktopActiveModelName: string | null;
}

export interface UsageBucket {
  id: string;
  name: string;
  window?: string;
  remainingFraction: number;
  remainingPercent: number;
  resetTime?: string;
  description?: string;
}

export interface UsageGroup {
  name: string;
  description?: string;
  buckets: UsageBucket[];
}

export interface UsagePayload {
  groups: UsageGroup[];
  description?: string;
  fetchedAt: string;
  cached?: boolean;
}

export interface ModeRecord {
  id: string;
  name: string;
  description: string;
}

export interface SlashCommand {
  name: string;
  title: string;
  description: string;
  kind: string;
}

export interface GatewayStatus {
  status: string;
  transport: "acp";
  agyBin: string;
  gateway: {
    name: string;
    version: string;
  };
  upstream: {
    isHealthy: boolean;
    connected: boolean;
    protocolVersion: number;
    agentName: string;
    agentVersion: string;
    tier: Record<string, unknown> | null;
    authMethods: Array<Record<string, unknown>>;
    canLogout?: boolean;
  };
  summary: {
    total: number;
    running: number;
    action: number;
    error: number;
    idle: number;
  };
  skipPermissions?: boolean;
  unifiedCursorCascadeId: string | null;
  raw: Record<string, unknown>;
}

export function formatAge(iso: string | number | Date | null | undefined): string;
export function formatUnifiedDiff(
  filePath: string,
  oldText: string | null | undefined,
  newText: string | null | undefined,
  opts?: { contextLines?: number; maxOutputLines?: number }
): string;
export function truncateText(s: string, max: number): string;
export function normalizeResolvedStatus(
  rawStatus: string | null | undefined,
  hints?: {
    resolvedStatus?: string;
    needsInput?: boolean;
    hasError?: boolean;
    isWorking?: boolean;
    hasRunningTasks?: boolean;
  }
): ResolvedStatus;
export function interactionDedupKey(pi: PendingInteraction | Record<string, unknown> | null | undefined): string;
export function isActionableInteraction(pi: PendingInteraction | Record<string, unknown> | null | undefined): boolean;
export function normalizePendingInteraction(
  raw: Record<string, unknown> | null | undefined,
  fallbackTrajectoryId?: string
): PendingInteraction | null;
export function normalizeMessage(m: Record<string, unknown>, idx?: number): CascadeMessage;
export function normalizeMessagesPayload(
  raw: Record<string, unknown>,
  opts?: { fallbackTrajectoryId?: string }
): MessagesPayload;
export function mergeIncrementalMessages(
  existing: CascadeMessage[],
  incoming: Array<Record<string, unknown>>
): CascadeMessage[];
export function normalizeModelsPayload(raw: Record<string, unknown>): ModelsPayload;
export function parseAgyModelsOutput(stdout: string): ModelRecord[];
export function parseAgyUsageOutput(stdout: string, now?: Date): UsagePayload;
export function resolveCanonicalModel(query: string, models: ModelRecord[]): ModelRecord;
export function normalizeSlashCommands(raw: unknown): SlashCommand[];
export function canonicalizePromptSlash(
  text: string,
  slashCommandMap?: Map<string, SlashCommand> | null
): {
  isSlash: boolean;
  commandName: string | null;
  text: string;
  display: string;
};
export function normalizeSessionSummary(raw: Record<string, unknown>): SessionSummary;

export interface AcpClientOptions {
  agyBin?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  processPerSession?: boolean;
  sandbox?: boolean;
  dangerouslySkipPermissions?: boolean;
  addDirs?: string[];
  agent?: string;
  logFile?: string;
  disableTelemetry?: boolean;
  mcpServers?: AcpMcpServer[] | (() => AcpMcpServer[]);
  clientName?: string;
  clientVersion?: string;
  requestTimeoutMs?: number;
  spawnFn?: typeof import("node:child_process").spawn;
  execFileFn?: (
    file: string,
    args: string[],
    opts?: Record<string, unknown>
  ) => Promise<{ stdout: string; stderr: string }>;
  onWireEvent?: (event: AcpWireEvent) => void;
}

export type GatewayClientOptions = AcpClientOptions;

export interface SessionSubscriptionEvent {
  type: "update" | "deleted" | "error";
  snapshot?: MessagesPayload;
  cascadeId?: string;
  reason?: string;
  error?: Error;
}

export interface GatewayClient {
  agyBin: string;
  transport: "acp";
  isConnected(): boolean;
  isClosed?(): boolean;
  reconnect?(opts?: { cascadeId?: string; cwd?: string }): Promise<{
    ok: boolean;
    connected: boolean;
    skipPermissions: boolean;
    cascadeId: string | null;
  }>;
  hasActiveTurns?(): boolean;
  onIdle?(listener: () => void): () => void;
  setWireEventListener?(listener: ((event: AcpWireEvent) => void) | null | undefined): void;
  setMcpServersSource?(source: AcpMcpServer[] | (() => AcpMcpServer[]) | undefined): void;
  terminateSync?(): void;
  getDangerouslySkipPermissions(): boolean;
  getPendingDangerouslySkipPermissions?(): boolean | null;
  setDangerouslySkipPermissions(enabled: boolean): Promise<{ skipPermissions: boolean; restarted: boolean }>;
  scheduleDangerouslySkipPermissions?(enabled: boolean): void;
  enableDangerouslySkipPermissionsNow?(opts: {
    cascadeId: string;
    interaction?: PendingInteraction;
    optionId?: string;
    scope?: number;
    continueText?: string;
  }): Promise<{
    ok: boolean;
    immediate: boolean;
    scheduled: boolean;
    skipPermissions: boolean;
    turnPromise?: Promise<unknown>;
  }>;
  onSkipPermissionsChanged?(
    listener: (event: { skipPermissions: boolean; restarted: boolean }) => void,
  ): () => void;
  scheduleSettingsReload?(): void;
  getStatus(): Promise<GatewayStatus>;
  authenticate?(opts: { methodId: string; apiKey?: string }): Promise<{ ok: boolean; methodId: string; result: unknown }>;
  logout?(): Promise<{ ok: boolean }>;
  listSessions(opts?: { includeArchived?: boolean; cwd?: string }): Promise<SessionSummary[]>;
  getMessages(
    cascadeId: string,
    opts?: { limit?: number; offset?: number; afterOffset?: number; cwd?: string; forceReload?: boolean }
  ): Promise<MessagesPayload>;
  getCachedSnapshot(cascadeId: string, opts?: { limit?: number }): MessagesPayload | null;
  getModels(opts?: { force?: boolean }): Promise<ModelsPayload>;
  resolveModel(query: string, opts?: { force?: boolean }): Promise<ModelRecord>;
  getUsage(opts?: { force?: boolean; cacheTtlMs?: number }): Promise<UsagePayload>;
  getModes(): Promise<ModeRecord[]>;
  setMode(cascadeId: string, modeId: string): Promise<{ cascadeId: string; modeId: string }>;
  setModel(cascadeId: string, modelId: string): Promise<{ cascadeId: string; modelId: string }>;
  setConfigOption(cascadeId: string, configId: string, value: string): Promise<unknown>;
  getThoughtLevelOptions?(cascadeId?: string): ThoughtLevelInfo;
  getSlashCommands(opts?: { force?: boolean }): Promise<SlashCommand[]>;
  getSlashCommandMap(opts?: { force?: boolean }): Promise<Map<string, SlashCommand>>;
  onCommandsChanged?(listener: (commands: SlashCommand[]) => void): () => void;
  createSession(opts?: {
    workspaceDir?: string;
    prompt?: string;
    promptBlocks?: AcpPromptBlock[];
    model?: string;
    mode?: string;
    thoughtLevel?: string;
    additionalDirectories?: string[];
    waitForCompletion?: boolean;
  }): Promise<{
    cascadeId: string;
    trajectoryId: string;
    workspaceUri: string;
    model: string | null;
    mode: string;
    isSlash: boolean;
    display: string;
    clientMessageId: string;
    turnPromise?: Promise<unknown>;
  }>;
  forkSession?(opts: {
    cascadeId: string;
    cwd?: string;
    cursorId?: string;
    additionalDirectories?: string[];
  }): Promise<{
    cascadeId: string;
    sourceCascadeId: string;
    trajectoryId: string;
    workspaceUri: string;
    model: string | null;
    mode: string;
  }>;
  sendMessage(opts: {
    cascadeId: string;
    text: string;
    promptBlocks?: AcpPromptBlock[];
    model?: string;
    mode?: string;
    thoughtLevel?: string;
    cwd?: string;
    deliveryStrategy?: number;
    queueIfBusy?: boolean | "auto" | "queue" | "immediate";
    waitForCompletion?: boolean;
  }): Promise<{
    cascadeId: string;
    queued: boolean;
    deliveryStrategy: number | null;
    model: string | null;
    isSlash: boolean;
    display: string;
    items: unknown[];
    clientMessageId: string;
    turnPromise?: Promise<unknown>;
  }>;
  steerSession?(opts: {
    cascadeId: string;
    text?: string;
    promptBlocks?: AcpPromptBlock[];
  }): Promise<{
    steered: boolean;
    reason?: string;
    turnPromise?: Promise<unknown>;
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
      selectedOptionIds?: string[];
      writeInResponse?: string;
      skipped?: boolean;
    }>;
    source?: string;
  }): Promise<{ ok: boolean; alreadyResolved?: boolean }>;
  proceedPlan(opts: {
    cascadeId: string;
    proceedArtifactUri?: string;
    model?: string;
    restoreMode?: string;
    comment?: string;
  }): Promise<{ cascadeId: string; proceedArtifactUri: string; clientMessageId: string }>;
  stopCascade(cascadeId: string): Promise<{
    stoppedConversationIds: string[];
    state: MessagesPayload | null;
  }>;
  closeSession(cascadeId: string): Promise<{ cascadeId: string; closed: boolean }>;
  deleteSession(cascadeId: string): Promise<{ cascadeId: string; deleted: boolean }>;
  subscribeSession(cascadeId: string, listener: (event: SessionSubscriptionEvent) => void): () => void;
  close(): Promise<void>;
  dispose(): Promise<void>;
}

export type AcpClient = GatewayClient;

export function createAcpClient(options?: AcpClientOptions): GatewayClient;
export function createGatewayClient(options?: GatewayClientOptions): GatewayClient;

export interface CascadeWatcherOptions {
  limit?: number;
  cwd?: string;
  activePollMs?: number;
  idlePollMs?: number;
  preferWs?: boolean;
  onUpdate?: (snapshot: MessagesPayload) => void;
  onError?: (error: Error) => void;
  onDeleted?: (info: { cascadeId: string; reason: string }) => void;
}

export interface CascadeWatcher {
  cascadeId: string;
  start(): void;
  stop(): void;
  refresh(opts?: { forceFull?: boolean }): Promise<void>;
  getSnapshot(): MessagesPayload | null;
  isStopped(): boolean;
  isWsConnected(): boolean;
}

export function createCascadeWatcher(
  client: GatewayClient,
  cascadeId: string,
  options?: CascadeWatcherOptions
): CascadeWatcher;
