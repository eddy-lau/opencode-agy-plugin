export {
  DEFAULT_GATEWAY_URL,
  resolveGatewayUrl,
  isLoopbackUrl,
  redactUrl,
  redactText,
  canonicalizePath,
  toWorkspaceUri,
  fileUriToPath,
  basenameFromUri,
  cwdMatchRank,
  cwdMatches,
} from "./url.js";

export {
  GatewayError,
  isWorkspaceNotAllowedMessage,
  createHttpError,
  createUnreachableError,
} from "./errors.js";

export {
  INTERACTION_TYPES,
  AUTO_APPROVE_TYPES,
  hasNonDaemonRunningTasks,
  isPayloadBusy,
  resolveCascadeStatus,
  isSubagentTrajectory,
  interactionDedupKey,
  isActionableInteraction,
  normalizePendingInteraction,
  normalizeSessionSummary,
  summariesToSessions,
  normalizeMessage,
  normalizeMessagesPayload,
  mergeIncrementalMessages,
  normalizeModelsPayload,
  resolveCanonicalModel,
  normalizeSlashCommands,
  buildSendItems,
  normalizeStatusPayload,
  formatAge,
  truncateText,
} from "./normalize.js";

export {
  encodeWsFrame,
  parseWsFrames,
  resolveWsConnectOptions,
  openGatewayWebSocket,
} from "./ws.js";

export { createClientMessageId, createGatewayClient } from "./client.js";
export { createCascadeWatcher } from "./watcher.js";
