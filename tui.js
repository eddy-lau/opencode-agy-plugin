// @bun
// src/tui.tsx
import { createComponent as _$createComponent9 } from "@opentui/solid";
import { Plugin } from "@opencode/plugin/tui";
import { Show as Show9, createSignal as createSignal7 } from "solid-js";

// src/rpc.ts
function formatRpcError(err) {
  if (!err)
    return "Unknown error";
  if (typeof err === "string")
    return err;
  if (typeof err === "object") {
    const e = err;
    if (e.message)
      return e.message;
    if (e.type)
      return e.type;
  }
  return String(err);
}
var ErrorDataSchema = {
  type: "object",
  properties: {
    code: { type: "string" },
    status: { type: "number" },
    cascadeId: { type: "string" }
  },
  additionalProperties: false
};
var CommonErrors = {
  gateway_offline: ErrorDataSchema,
  auth_required: ErrorDataSchema,
  not_found: ErrorDataSchema,
  workspace_not_allowed: ErrorDataSchema,
  invalid_input: ErrorDataSchema,
  gateway_error: ErrorDataSchema
};
var SummaryCountsSchema = {
  type: "object",
  properties: {
    runningCount: { type: "number" },
    actionCount: { type: "number" },
    unreadCount: { type: "number" },
    errorCount: { type: "number" },
    queuedCount: { type: "number" },
    totalActive: { type: "number" }
  },
  required: ["runningCount", "actionCount", "unreadCount", "errorCount", "queuedCount", "totalActive"],
  additionalProperties: false
};
var InteractionOptionSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    text: { type: "string" },
    isDeny: { type: "boolean" },
    scope: { type: "number" }
  },
  required: ["id"],
  additionalProperties: false
};
var InteractionQuestionSchema = {
  type: "object",
  properties: {
    question: { type: "string" },
    options: { type: "array", items: InteractionOptionSchema },
    hasWriteIn: { type: "boolean" },
    isMultiSelect: { type: "boolean" },
    defaultOptionId: { type: "string" }
  },
  required: ["options"],
  additionalProperties: false
};
var PendingInteractionSchema = {
  type: "object",
  properties: {
    key: { type: "string" },
    type: { type: "string" },
    stepIndex: { type: "number" },
    substepIndex: { type: "number" },
    trajectoryId: { type: "string" },
    title: { type: "string" },
    description: { type: "string" },
    target: { type: "string" },
    toolArguments: { type: "string" },
    suggestedDirectoryScope: { type: "string" },
    options: { type: "array", items: InteractionOptionSchema },
    hasWriteIn: { type: "boolean" },
    writeInLabel: { type: "string" },
    defaultOptionId: { type: "string" },
    questions: { type: "array", items: InteractionQuestionSchema },
    isMultiSelect: { type: "boolean" },
    riskLevel: { type: "string" },
    riskReason: { type: "string" }
  },
  required: [
    "key",
    "type",
    "stepIndex",
    "substepIndex",
    "trajectoryId",
    "title",
    "description",
    "target",
    "toolArguments",
    "suggestedDirectoryScope",
    "options",
    "hasWriteIn",
    "writeInLabel",
    "defaultOptionId",
    "questions",
    "isMultiSelect"
  ],
  additionalProperties: false
};
var MessageSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    type: { type: "string" },
    role: { type: "string" },
    stepIndex: { type: "number" },
    text: { type: "string" },
    model: { type: "string" },
    modelName: { type: "string" },
    timestamp: { type: "string" },
    durationMs: { type: "number" },
    imageUrls: { type: "array", items: { type: "string" } },
    slashCommands: { type: "array", items: { type: "string" } },
    toolCount: { type: "number" },
    toolNames: { type: "array", items: { type: "string" } },
    focusText: { type: "string" },
    thinkingSummary: { type: "string" },
    thinkingDuration: { type: "number" },
    planDoneCount: { type: "number" },
    planTotalCount: { type: "number" },
    subagentLabel: { type: "string" },
    workflowLabel: { type: "string" }
  },
  required: ["id", "type", "role", "text"],
  additionalProperties: false
};
var SessionSnapshotSchema = {
  type: "object",
  properties: {
    cascadeId: { type: "string" },
    trajectoryId: { type: "string" },
    title: { type: "string" },
    resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] },
    isBusy: { type: "boolean" },
    hasError: { type: "boolean" },
    errorMessage: { type: "string" },
    totalSteps: { type: "number" },
    totalTools: { type: "number" },
    totalMessages: { type: "number" },
    hasMore: { type: "boolean" },
    historyEpoch: { type: "string" },
    messages: { type: "array", items: MessageSchema },
    queuedMessages: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          text: { type: "string" }
        },
        required: ["text"],
        additionalProperties: false
      }
    },
    queueMode: { type: "string" },
    deliveryStrategy: { type: "string" },
    activeModel: { type: "string" },
    activeModelName: { type: "string" },
    contextMeter: {
      type: "object",
      properties: {
        usedTokens: { type: "number" },
        maxTokens: { type: "number" },
        percentage: { type: "number" },
        isOverflow: { type: "boolean" },
        cacheHitRate: { type: "number" }
      },
      additionalProperties: false
    },
    activePlan: {
      type: "object",
      properties: {
        doneCount: { type: "number" },
        totalCount: { type: "number" },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              text: { type: "string" },
              status: { type: "string" }
            },
            required: ["text", "status"],
            additionalProperties: false
          }
        }
      },
      required: ["doneCount", "totalCount", "items"],
      additionalProperties: false
    },
    hasRunningSubagents: { type: "boolean" },
    runningTaskCount: { type: "number" },
    pendingInteraction: PendingInteractionSchema,
    canProceed: { type: "boolean" },
    proceedArtifactUri: { type: "string" }
  },
  required: [
    "cascadeId",
    "trajectoryId",
    "title",
    "resolvedStatus",
    "isBusy",
    "hasError",
    "totalSteps",
    "totalTools",
    "totalMessages",
    "hasMore",
    "messages",
    "queuedMessages",
    "hasRunningSubagents",
    "runningTaskCount",
    "canProceed"
  ],
  additionalProperties: false
};
var SessionSummarySchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    cascadeId: { type: "string" },
    trajectoryId: { type: "string" },
    title: { type: "string" },
    resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] },
    needsInput: { type: "boolean" },
    actionKind: { type: "string" },
    isWorking: { type: "boolean" },
    hasRunningTasks: { type: "boolean" },
    hasError: { type: "boolean" },
    errorMessage: { type: "string" },
    isUnread: { type: "boolean" },
    triageBucket: { type: "string" },
    workspaceName: { type: "string" },
    repoName: { type: "string" },
    currentBranch: { type: "string" },
    environmentKind: { type: "string" },
    stepCount: { type: "number" },
    lastModifiedTime: { type: "string" },
    paths: { type: "array", items: { type: "string" } },
    cwdMatchRank: { type: "number" }
  },
  required: [
    "id",
    "cascadeId",
    "trajectoryId",
    "title",
    "resolvedStatus",
    "needsInput",
    "isWorking",
    "hasRunningTasks",
    "hasError",
    "isUnread",
    "stepCount",
    "lastModifiedTime",
    "paths"
  ],
  additionalProperties: false
};
var TrafficEntrySchema = {
  type: "object",
  properties: {
    seq: { type: "number" },
    timestamp: { type: "string" },
    layer: { type: "string", enum: ["acp", "aisdk"] },
    direction: { type: "string", enum: ["out", "in", "event"] },
    kind: {
      type: "string",
      enum: [
        "acp.request",
        "acp.response",
        "acp.notification",
        "acp.server_request",
        "acp.server_response",
        "acp.lifecycle",
        "aisdk.prompt",
        "aisdk.stream",
        "aisdk.interaction",
        "aisdk.finish"
      ]
    },
    method: { type: "string" },
    target: { type: "string" },
    summary: { type: "string" },
    sessionID: { type: "string" },
    cascadeId: { type: "string" },
    status: { type: "number" },
    durationMs: { type: "number" },
    isError: { type: "boolean" },
    isNoise: { type: "boolean" },
    bytes: { type: "number" },
    truncated: { type: "boolean" },
    headers: { type: "object", additionalProperties: { type: "string" } },
    payload: { type: "string" }
  },
  required: ["seq", "timestamp", "layer", "direction", "kind", "target", "summary", "isNoise", "bytes", "payload"],
  additionalProperties: false
};
var AgyRpc = {
  id: "agy",
  methods: {
    status: {
      input: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          connected: { type: "boolean" },
          status: { type: "string" },
          gatewayVersion: { type: "string" },
          gatewayName: { type: "string" },
          upstreamHealthy: { type: "boolean" },
          summary: SummaryCountsSchema,
          unifiedCursorCascadeId: { type: "string" },
          error: { type: "string" }
        },
        required: ["connected", "status", "upstreamHealthy", "summary"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    sessionsList: {
      input: {
        type: "object",
        properties: {
          workspaceDir: { type: "string" },
          includeArchived: { type: "boolean" },
          query: { type: "string" },
          scope: { type: "string", enum: ["cwd", "all"] }
        },
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          workspaceDir: { type: "string" },
          sessions: { type: "array", items: SessionSummarySchema }
        },
        required: ["workspaceDir", "sessions"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    sessionMessages: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          limit: { type: "number" },
          offset: { type: "number" },
          afterOffset: { type: "number" }
        },
        required: ["cascadeId"],
        additionalProperties: false
      },
      output: SessionSnapshotSchema,
      errors: CommonErrors
    },
    sessionCreate: {
      input: {
        type: "object",
        properties: {
          workspaceDir: { type: "string" },
          prompt: { type: "string" },
          model: { type: "string" }
        },
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          workspaceUri: { type: "string" },
          model: { type: "string" },
          isSlash: { type: "boolean" }
        },
        required: ["cascadeId", "workspaceUri", "isSlash"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    sendMessage: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          text: { type: "string" },
          model: { type: "string" },
          deliveryStrategy: { type: "number" },
          queueIfBusy: { type: "string", enum: ["auto", "queue", "immediate"] }
        },
        required: ["cascadeId", "text"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          queued: { type: "boolean" },
          deliveryStrategy: { type: "number" },
          model: { type: "string" },
          display: { type: "string" }
        },
        required: ["cascadeId", "queued", "display"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    submitInteraction: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          trajectoryId: { type: "string" },
          stepIndex: { type: "number" },
          substepIndex: { type: "number" },
          type: { type: "string" },
          optionId: { type: "string" },
          allow: { type: "boolean" },
          scope: { type: "number" },
          target: { type: "string" },
          writeInResponse: { type: "string" },
          skipped: { type: "boolean" },
          questionResponses: {
            type: "array",
            items: {
              type: "object",
              properties: {
                selectedOptionIds: { type: "array", items: { type: "string" } },
                writeInResponse: { type: "string" },
                skipped: { type: "boolean" }
              },
              required: ["selectedOptionIds", "writeInResponse", "skipped"],
              additionalProperties: false
            }
          }
        },
        required: ["cascadeId", "stepIndex", "type"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" }
        },
        required: ["ok"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    proceed: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          proceedArtifactUri: { type: "string" },
          model: { type: "string" }
        },
        required: ["cascadeId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          proceedArtifactUri: { type: "string" }
        },
        required: ["cascadeId", "proceedArtifactUri"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    stop: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" }
        },
        required: ["cascadeId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          stoppedConversationIds: { type: "array", items: { type: "string" } },
          isBusy: { type: "boolean" },
          resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] }
        },
        required: ["cascadeId", "stoppedConversationIds", "isBusy", "resolvedStatus"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    sessionDelete: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" }
        },
        required: ["cascadeId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          deleted: { type: "boolean" }
        },
        required: ["cascadeId", "deleted"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    watch: {
      input: {
        type: "object",
        properties: {
          clientId: { type: "string" },
          cascadeId: { type: "string" },
          limit: { type: "number" }
        },
        required: ["clientId", "cascadeId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          watching: { type: "boolean" },
          leaseMs: { type: "number" },
          snapshot: SessionSnapshotSchema
        },
        required: ["cascadeId", "watching", "leaseMs"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    heartbeat: {
      input: {
        type: "object",
        properties: {
          clientId: { type: "string" },
          cascadeId: { type: "string" }
        },
        required: ["clientId", "cascadeId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          leaseMs: { type: "number" }
        },
        required: ["ok", "leaseMs"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    unwatch: {
      input: {
        type: "object",
        properties: {
          clientId: { type: "string" },
          cascadeId: { type: "string" }
        },
        required: ["clientId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" }
        },
        required: ["ok"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    modelsList: {
      input: {
        type: "object",
        properties: {
          force: { type: "boolean" }
        },
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          models: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                name: { type: "string" },
                provider: { type: "string" },
                supportsImages: { type: "boolean" },
                thinking: { type: "boolean" },
                tag: { type: "string" },
                maxTokens: { type: "number" }
              },
              required: ["id", "name", "supportsImages", "thinking"],
              additionalProperties: false
            }
          },
          defaults: { type: "object", additionalProperties: { type: "string" } },
          desktopActiveModel: { type: "string" },
          desktopActiveModelName: { type: "string" }
        },
        required: ["models", "defaults"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    slashCommandsList: {
      input: {
        type: "object",
        properties: {
          force: { type: "boolean" }
        },
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          commands: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                title: { type: "string" },
                description: { type: "string" },
                kind: { type: "string" }
              },
              required: ["name", "title", "description", "kind"],
              additionalProperties: false
            }
          }
        },
        required: ["commands"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    sessionAttachNative: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          workspaceDir: { type: "string" },
          model: { type: "string" }
        },
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          created: { type: "boolean" },
          title: { type: "string" },
          resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] },
          stepCount: { type: "number" }
        },
        required: ["sessionID", "created"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    sessionBindingGet: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" }
        },
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          title: { type: "string" }
        },
        additionalProperties: false
      },
      errors: CommonErrors
    },
    trafficList: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          sinceSeq: { type: "number" },
          limit: { type: "number" },
          includeNoise: { type: "boolean" },
          layer: { type: "string", enum: ["all", "acp", "aisdk"] }
        },
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          entries: { type: "array", items: TrafficEntrySchema },
          boundCascadeId: { type: "string" },
          totalBuffered: { type: "number" }
        },
        required: ["entries", "totalBuffered"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    trafficSubscribe: {
      input: {
        type: "object",
        properties: {
          clientId: { type: "string" }
        },
        required: ["clientId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          leaseMs: { type: "number" }
        },
        required: ["ok", "leaseMs"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    trafficUnsubscribe: {
      input: {
        type: "object",
        properties: {
          clientId: { type: "string" }
        },
        required: ["clientId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" }
        },
        required: ["ok"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    trafficClear: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" }
        },
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          cleared: { type: "number" }
        },
        required: ["cleared"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    pendingInteractionGet: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" }
        },
        required: ["sessionID"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          interaction: PendingInteractionSchema,
          proceedArtifactUri: { type: "string" }
        },
        required: ["sessionID"],
        additionalProperties: false
      },
      errors: CommonErrors
    }
  },
  events: {
    "session.updated": {
      schema: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          historyEpoch: { type: "string" },
          snapshot: SessionSnapshotSchema
        },
        required: ["cascadeId", "snapshot"],
        additionalProperties: false
      }
    },
    "approval.pending": {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          historyEpoch: { type: "string" },
          interaction: PendingInteractionSchema,
          proceedArtifactUri: { type: "string" }
        },
        required: ["cascadeId"],
        additionalProperties: false
      }
    },
    "approval.cleared": {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          historyEpoch: { type: "string" },
          previousKey: { type: "string" }
        },
        required: ["cascadeId"],
        additionalProperties: false
      }
    },
    "session.deleted": {
      schema: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          reason: { type: "string" }
        },
        required: ["cascadeId"],
        additionalProperties: false
      }
    },
    "gateway.status": {
      schema: {
        type: "object",
        properties: {
          connected: { type: "boolean" },
          status: { type: "string" },
          gatewayVersion: { type: "string" },
          gatewayName: { type: "string" },
          upstreamHealthy: { type: "boolean" },
          summary: SummaryCountsSchema,
          unifiedCursorCascadeId: { type: "string" },
          error: { type: "string" }
        },
        required: ["connected", "status", "upstreamHealthy", "summary"],
        additionalProperties: false
      }
    },
    "session.error": {
      schema: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          historyEpoch: { type: "string" },
          message: { type: "string" },
          code: { type: "string" }
        },
        required: ["cascadeId", "message"],
        additionalProperties: false
      }
    },
    "session.bound": {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          title: { type: "string" }
        },
        additionalProperties: false
      }
    },
    "traffic.entry": {
      schema: {
        type: "object",
        properties: {
          entry: TrafficEntrySchema
        },
        required: ["entry"],
        additionalProperties: false
      }
    },
    "traffic.cleared": {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" }
        },
        additionalProperties: false
      }
    }
  }
};

// src/ui/AgyApp.tsx
import { memo as _$memo5 } from "@opentui/solid";
import { createComponent as _$createComponent6 } from "@opentui/solid";
import { effect as _$effect6 } from "@opentui/solid";
import { createTextNode as _$createTextNode6 } from "@opentui/solid";
import { insertNode as _$insertNode6 } from "@opentui/solid";
import { insert as _$insert6 } from "@opentui/solid";
import { setProp as _$setProp6 } from "@opentui/solid";
import { createElement as _$createElement6 } from "@opentui/solid";
import { usePlugin as usePlugin6 } from "@opencode/plugin/tui";
import { Show as Show6, createEffect as createEffect5, createMemo as createMemo2, createSignal as createSignal4, onCleanup as onCleanup2, onMount as onMount2 } from "solid-js";

// src/ui/ApprovalOverlay.tsx
import { memo as _$memo } from "@opentui/solid";
import { createTextNode as _$createTextNode } from "@opentui/solid";
import { insertNode as _$insertNode } from "@opentui/solid";
import { effect as _$effect } from "@opentui/solid";
import { insert as _$insert } from "@opentui/solid";
import { setProp as _$setProp } from "@opentui/solid";
import { createElement as _$createElement } from "@opentui/solid";
import { createComponent as _$createComponent } from "@opentui/solid";
import { usePlugin } from "@opencode/plugin/tui";
import { For, Show, createEffect, createSignal } from "solid-js";

// src/ui/rpc-client.ts
import fs from "fs";
import path from "path";
function createTypedAgyRpc(client, getLocation) {
  const raw = client.rpc(AgyRpc);
  const opts = () => {
    const location = getLocation?.();
    return location ? { location } : undefined;
  };
  return {
    status: () => raw.status({}, opts()),
    sessionsList: (input = {}) => raw.sessionsList(input, opts()),
    sessionMessages: (input) => raw.sessionMessages(input, opts()),
    sessionCreate: (input = {}) => raw.sessionCreate(input, opts()),
    sendMessage: (input) => raw.sendMessage(input, opts()),
    submitInteraction: (input) => raw.submitInteraction(input, opts()),
    proceed: (input) => raw.proceed(input, opts()),
    stop: (input) => raw.stop(input, opts()),
    sessionDelete: (input) => raw.sessionDelete(input, opts()),
    watch: (input) => raw.watch(input, opts()),
    heartbeat: (input) => raw.heartbeat(input, opts()),
    unwatch: (input) => raw.unwatch(input, opts()),
    modelsList: (input = {}) => raw.modelsList(input, opts()),
    slashCommandsList: (input = {}) => raw.slashCommandsList(input, opts()),
    sessionAttachNative: (input = {}) => raw.sessionAttachNative(input, opts()),
    sessionBindingGet: (input = {}) => raw.sessionBindingGet(input, opts()),
    trafficList: (input = {}) => raw.trafficList(input, opts()),
    trafficSubscribe: (input) => raw.trafficSubscribe(input, opts()),
    trafficUnsubscribe: (input) => raw.trafficUnsubscribe(input, opts()),
    trafficClear: (input = {}) => raw.trafficClear(input, opts()),
    pendingInteractionGet: (input) => raw.pendingInteractionGet(input, opts()),
    on(name, handler) {
      return raw.events.on(name, (event) => handler(event));
    }
  };
}
function canonicalizeDir(dir) {
  const fallback = dir && dir.trim() ? dir.trim() : "/";
  const resolved = path.resolve(fallback);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}
function shortDirName(dir) {
  if (!dir)
    return "workspace";
  const clean = dir.replace(/\/+$/, "");
  return path.basename(clean) || clean;
}
function formatShortAge(ts) {
  if (!ts)
    return "";
  const ms = Date.parse(ts);
  if (!Number.isFinite(ms))
    return "";
  const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (sec < 60)
    return `${sec}s`;
  if (sec < 3600)
    return `${Math.floor(sec / 60)}m`;
  if (sec < 86400)
    return `${Math.floor(sec / 3600)}h`;
  return `${Math.floor(sec / 86400)}d`;
}
function truncate(text, max) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (max < 2)
    return s;
  return s.length > max ? `${s.slice(0, max - 1)}\u2026` : s;
}
function formatTokens(n) {
  if (typeof n !== "number" || !Number.isFinite(n))
    return "";
  if (n >= 1e6)
    return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1000)
    return `${Math.round(n / 1000)}k`;
  return String(n);
}

// src/ui/ApprovalOverlay.tsx
function ApprovalOverlay(props) {
  const context = usePlugin();
  const [questionIdx, setQuestionIdx] = createSignal(0);
  const [questionResponses, setQuestionResponses] = createSignal([]);
  const [multiSelected, setMultiSelected] = createSignal([]);
  const [lastKey, setLastKey] = createSignal("");
  createEffect(() => {
    const pi = props.interaction();
    const key = pi?.key ?? "";
    if (key !== lastKey()) {
      setLastKey(key);
      setQuestionIdx(0);
      setQuestionResponses([]);
      setMultiSelected([]);
    }
  });
  const currentQuestion = () => {
    const pi = props.interaction();
    if (!pi || pi.questions.length === 0)
      return null;
    return pi.questions[questionIdx()] ?? null;
  };
  const pickDefaultOption = (pi) => {
    const opts = pi.options || [];
    if (opts.length === 0)
      return null;
    return opts.find((o) => o.id === pi.defaultOptionId) || opts.find((o) => !o.isDeny) || opts[0];
  };
  const submitDefaultAllow = () => {
    const pi = props.interaction();
    if (!pi || props.submitting())
      return;
    const def = pickDefaultOption(pi);
    if (def) {
      props.onSubmit({
        optionId: def.id,
        allow: !def.isDeny,
        scope: def.scope ?? 1,
        target: pi.target,
        writeInResponse: "",
        skipped: false
      });
    } else {
      props.onSubmit({
        optionId: "1",
        allow: true,
        scope: 1,
        target: pi.target,
        writeInResponse: "",
        skipped: false
      });
    }
  };
  const submitDeny = () => {
    const pi = props.interaction();
    if (!pi || props.submitting())
      return;
    const denyOpt = pi.options.find((o) => o.isDeny) || pi.options.find((o) => o.id === "5" || o.id === "deny");
    props.onSubmit({
      optionId: denyOpt?.id ?? "5",
      allow: false,
      scope: 0,
      target: pi.target,
      writeInResponse: "",
      skipped: false
    });
  };
  const submitSkip = () => {
    const pi = props.interaction();
    if (!pi || props.submitting())
      return;
    if (pi.questions.length > 0) {
      advanceQuestion({
        selectedOptionIds: [],
        writeInResponse: "",
        skipped: true
      });
      return;
    }
    props.onSubmit({
      optionId: "",
      allow: false,
      scope: 0,
      target: pi.target,
      writeInResponse: "",
      skipped: true
    });
  };
  const advanceQuestion = (response) => {
    const pi = props.interaction();
    if (!pi || props.submitting())
      return;
    const nextList = [...questionResponses(), response];
    const nextIdx = questionIdx() + 1;
    setMultiSelected([]);
    if (nextIdx >= pi.questions.length) {
      props.onSubmit({
        optionId: "",
        allow: true,
        scope: 0,
        target: pi.target,
        writeInResponse: "",
        skipped: false,
        questionResponses: nextList
      });
    } else {
      setQuestionResponses(nextList);
      setQuestionIdx(nextIdx);
    }
  };
  const chooseOptionByIndex = (idx) => {
    const pi = props.interaction();
    if (!pi || props.submitting())
      return;
    const q = currentQuestion();
    if (q) {
      const opt = q.options[idx];
      if (!opt)
        return;
      if (q.isMultiSelect) {
        setMultiSelected((prev) => prev.includes(opt.id) ? prev.filter((id) => id !== opt.id) : [...prev, opt.id]);
      } else {
        advanceQuestion({
          selectedOptionIds: [opt.id],
          writeInResponse: "",
          skipped: false
        });
      }
      return;
    }
    const opt = pi.options[idx];
    if (!opt)
      return;
    if (opt.id === "__write_in__") {
      promptWriteIn();
      return;
    }
    const isDeny = Boolean(opt.isDeny) || /deny|reject/i.test(opt.text || "");
    props.onSubmit({
      optionId: opt.id,
      allow: !isDeny,
      scope: opt.scope ?? (isDeny ? 0 : 1),
      target: pi.target,
      writeInResponse: "",
      skipped: false
    });
  };
  const confirmMultiSelect = () => {
    const q = currentQuestion();
    if (!q || !q.isMultiSelect || props.submitting())
      return;
    const ids = multiSelected();
    if (ids.length === 0)
      return;
    advanceQuestion({
      selectedOptionIds: ids,
      writeInResponse: "",
      skipped: false
    });
  };
  const promptWriteIn = async () => {
    const pi = props.interaction();
    if (!pi || props.submitting())
      return;
    props.onDialogStateChange(true);
    try {
      const q = currentQuestion();
      const answer = await context.ui.dialog.prompt({
        title: q?.question || pi.title || "Custom response",
        description: pi.writeInLabel || "Enter custom write-in answer",
        placeholder: "Type response\u2026"
      });
      if (answer === undefined)
        return;
      if (q) {
        advanceQuestion({
          selectedOptionIds: [],
          writeInResponse: answer.trim(),
          skipped: false
        });
      } else {
        await props.onSubmit({
          optionId: "__write_in__",
          allow: false,
          scope: 0,
          target: pi.target,
          writeInResponse: answer.trim(),
          skipped: false
        });
      }
    } finally {
      props.onDialogStateChange(false);
    }
  };
  context.keymap.layer(() => ({
    mode: "agy",
    priority: 120,
    enabled: () => Boolean(props.interaction()) && !props.submitting(),
    commands: [...Array.from({
      length: 9
    }, (_, i) => ({
      id: `agy.approval.opt.${i + 1}`,
      bind: String(i + 1),
      run: () => chooseOptionByIndex(i)
    })), {
      id: "agy.approval.allow",
      bind: "y",
      enabled: () => !currentQuestion(),
      run: () => submitDefaultAllow()
    }, {
      id: "agy.approval.deny",
      bind: "n",
      enabled: () => !currentQuestion(),
      run: () => submitDeny()
    }, {
      id: "agy.approval.skip",
      bind: "s",
      run: () => submitSkip()
    }, {
      id: "agy.approval.writein",
      bind: "w",
      enabled: () => Boolean(currentQuestion()?.hasWriteIn || props.interaction()?.hasWriteIn),
      run: () => void promptWriteIn()
    }, {
      id: "agy.approval.confirm-multi",
      bind: "return",
      enabled: () => Boolean(currentQuestion()?.isMultiSelect),
      run: () => confirmMultiSelect()
    }, {
      id: "agy.approval.confirm-multi-enter",
      bind: "enter",
      enabled: () => Boolean(currentQuestion()?.isMultiSelect),
      run: () => confirmMultiSelect()
    }]
  }));
  const innerW = () => Math.max(24, props.width() - 6);
  return _$createComponent(Show, {
    get when() {
      return props.interaction();
    },
    children: (pi) => (() => {
      var _el$ = _$createElement("box"), _el$2 = _$createElement("box"), _el$3 = _$createElement("text");
      _$insertNode(_el$, _el$2);
      _$setProp(_el$, "flexDirection", "column");
      _$setProp(_el$, "flexShrink", 0);
      _$setProp(_el$, "width", "100%");
      _$setProp(_el$, "border", true);
      _$setProp(_el$, "paddingLeft", 1);
      _$setProp(_el$, "paddingRight", 1);
      _$insertNode(_el$2, _el$3);
      _$setProp(_el$2, "flexDirection", "row");
      _$setProp(_el$2, "justifyContent", "space-between");
      _$setProp(_el$2, "width", "100%");
      _$insert(_el$3, () => `APPROVAL \xB7 ${pi().type}${pi().substepIndex ? ` step ${pi().stepIndex}.${pi().substepIndex}` : ` step ${pi().stepIndex}`}`);
      _$insert(_el$2, _$createComponent(Show, {
        get when() {
          return pi().questions.length > 1;
        },
        get children() {
          var _el$4 = _$createElement("text");
          _$insert(_el$4, () => `Question ${questionIdx() + 1}/${pi().questions.length}`);
          _$effect((_$p) => _$setProp(_el$4, "fg", context.theme.text.feedback.info.base, _$p));
          return _el$4;
        }
      }), null);
      _$insert(_el$, _$createComponent(Show, {
        get when() {
          return pi().title;
        },
        get children() {
          var _el$5 = _$createElement("text");
          _$insert(_el$5, () => truncate(pi().title, innerW()));
          _$effect((_$p) => _$setProp(_el$5, "fg", context.theme.text.base, _$p));
          return _el$5;
        }
      }), null);
      _$insert(_el$, _$createComponent(Show, {
        get when() {
          return pi().description;
        },
        get children() {
          var _el$6 = _$createElement("text");
          _$insert(_el$6, () => truncate(pi().description, innerW() * 2));
          _$effect((_$p) => _$setProp(_el$6, "fg", context.theme.text.muted, _$p));
          return _el$6;
        }
      }), null);
      _$insert(_el$, _$createComponent(Show, {
        get when() {
          return pi().target;
        },
        get children() {
          var _el$7 = _$createElement("text");
          _$insert(_el$7, () => `target: ${truncate(pi().target, innerW() - 8)}`);
          _$effect((_$p) => _$setProp(_el$7, "fg", context.theme.text.faint, _$p));
          return _el$7;
        }
      }), null);
      _$insert(_el$, _$createComponent(Show, {
        get when() {
          return pi().toolArguments;
        },
        get children() {
          var _el$8 = _$createElement("text");
          _$insert(_el$8, () => `args: ${truncate(pi().toolArguments, innerW() * 2)}`);
          _$effect((_$p) => _$setProp(_el$8, "fg", context.theme.text.faint, _$p));
          return _el$8;
        }
      }), null);
      _$insert(_el$, _$createComponent(Show, {
        get when() {
          return pi().suggestedDirectoryScope;
        },
        get children() {
          var _el$9 = _$createElement("text");
          _$insert(_el$9, () => `scope: ${truncate(pi().suggestedDirectoryScope, innerW() - 7)}`);
          _$effect((_$p) => _$setProp(_el$9, "fg", context.theme.text.faint, _$p));
          return _el$9;
        }
      }), null);
      _$insert(_el$, _$createComponent(Show, {
        get when() {
          return currentQuestion();
        },
        get fallback() {
          return (() => {
            var _el$11 = _$createElement("box");
            _$setProp(_el$11, "flexDirection", "column");
            _$setProp(_el$11, "marginTop", 1);
            _$insert(_el$11, _$createComponent(Show, {
              get when() {
                return pi().options.length > 0;
              },
              get fallback() {
                return (() => {
                  var _el$16 = _$createElement("box"), _el$17 = _$createElement("text"), _el$19 = _$createElement("text"), _el$21 = _$createElement("text");
                  _$insertNode(_el$16, _el$17);
                  _$insertNode(_el$16, _el$19);
                  _$insertNode(_el$16, _el$21);
                  _$setProp(_el$16, "flexDirection", "row");
                  _$setProp(_el$16, "gap", 2);
                  _$insertNode(_el$17, _$createTextNode(`[y] Allow`));
                  _$setProp(_el$17, "onMouseDown", () => submitDefaultAllow());
                  _$insertNode(_el$19, _$createTextNode(`[n] Deny`));
                  _$setProp(_el$19, "onMouseDown", () => submitDeny());
                  _$insertNode(_el$21, _$createTextNode(`[s] Skip`));
                  _$setProp(_el$21, "onMouseDown", () => submitSkip());
                  _$effect((_p$) => {
                    var _v$4 = context.theme.text.feedback.success.base, _v$5 = context.theme.text.feedback.error.base, _v$6 = context.theme.text.muted;
                    _v$4 !== _p$.e && (_p$.e = _$setProp(_el$17, "fg", _v$4, _p$.e));
                    _v$5 !== _p$.t && (_p$.t = _$setProp(_el$19, "fg", _v$5, _p$.t));
                    _v$6 !== _p$.a && (_p$.a = _$setProp(_el$21, "fg", _v$6, _p$.a));
                    return _p$;
                  }, {
                    e: undefined,
                    t: undefined,
                    a: undefined
                  });
                  return _el$16;
                })();
              },
              get children() {
                return [_$createComponent(For, {
                  get each() {
                    return pi().options;
                  },
                  children: (opt, idx) => (() => {
                    var _el$23 = _$createElement("text");
                    _$setProp(_el$23, "onMouseDown", () => chooseOptionByIndex(idx()));
                    _$insert(_el$23, () => `  [${idx() + 1}] ${opt.text || opt.id}${opt.isDeny ? " (deny)" : ""}`);
                    _$effect((_$p) => _$setProp(_el$23, "fg", opt.isDeny ? context.theme.text.feedback.error.base : opt.id === pi().defaultOptionId ? context.theme.text.feedback.success.base : context.theme.text.base, _$p));
                    return _el$23;
                  })()
                }), (() => {
                  var _el$12 = _$createElement("box"), _el$13 = _$createElement("text");
                  _$insertNode(_el$12, _el$13);
                  _$setProp(_el$12, "flexDirection", "row");
                  _$setProp(_el$12, "gap", 2);
                  _$setProp(_el$12, "marginTop", 1);
                  _$insertNode(_el$13, _$createTextNode(`y=allow \xB7 n=deny \xB7 s=skip`));
                  _$insert(_el$12, _$createComponent(Show, {
                    get when() {
                      return pi().hasWriteIn;
                    },
                    get children() {
                      var _el$15 = _$createElement("text");
                      _$setProp(_el$15, "onMouseDown", () => void promptWriteIn());
                      _$insert(_el$15, () => `[w] ${pi().writeInLabel || "write-in"}`);
                      _$effect((_$p) => _$setProp(_el$15, "fg", context.theme.text.action.primary.base, _$p));
                      return _el$15;
                    }
                  }), null);
                  _$effect((_$p) => _$setProp(_el$13, "fg", context.theme.text.faint, _$p));
                  return _el$12;
                })()];
              }
            }));
            return _el$11;
          })();
        },
        children: (q) => (() => {
          var _el$24 = _$createElement("box"), _el$26 = _$createElement("box"), _el$30 = _$createElement("text");
          _$insertNode(_el$24, _el$26);
          _$setProp(_el$24, "flexDirection", "column");
          _$setProp(_el$24, "marginTop", 1);
          _$insert(_el$24, _$createComponent(Show, {
            get when() {
              return q().question;
            },
            get children() {
              var _el$25 = _$createElement("text");
              _$insert(_el$25, () => truncate(q().question, innerW() * 2));
              _$effect((_$p) => _$setProp(_el$25, "fg", context.theme.text.base, _$p));
              return _el$25;
            }
          }), _el$26);
          _$insert(_el$24, _$createComponent(For, {
            get each() {
              return q().options;
            },
            children: (opt, idx) => {
              const checked = () => multiSelected().includes(opt.id);
              return (() => {
                var _el$32 = _$createElement("text");
                _$setProp(_el$32, "onMouseDown", () => chooseOptionByIndex(idx()));
                _$insert(_el$32, (() => {
                  var _c$ = _$memo(() => !!q().isMultiSelect);
                  return () => _c$() ? `  [${idx() + 1}] ${checked() ? "[x]" : "[ ]"} ${opt.text || opt.id}` : `  [${idx() + 1}] ${opt.text || opt.id}`;
                })());
                _$effect((_$p) => _$setProp(_el$32, "fg", checked() ? context.theme.text.feedback.success.base : opt.isDeny ? context.theme.text.feedback.error.base : context.theme.text.base, _$p));
                return _el$32;
              })();
            }
          }), _el$26);
          _$insertNode(_el$26, _el$30);
          _$setProp(_el$26, "flexDirection", "row");
          _$setProp(_el$26, "gap", 2);
          _$setProp(_el$26, "marginTop", 1);
          _$insert(_el$26, _$createComponent(Show, {
            get when() {
              return q().isMultiSelect;
            },
            get children() {
              var _el$27 = _$createElement("text");
              _$setProp(_el$27, "onMouseDown", () => confirmMultiSelect());
              _$insert(_el$27, () => `[Enter] Confirm (${multiSelected().length} selected)`);
              _$effect((_$p) => _$setProp(_el$27, "fg", context.theme.text.feedback.success.base, _$p));
              return _el$27;
            }
          }), _el$30);
          _$insert(_el$26, _$createComponent(Show, {
            get when() {
              return q().hasWriteIn;
            },
            get children() {
              var _el$28 = _$createElement("text");
              _$insertNode(_el$28, _$createTextNode(`[w] Custom answer`));
              _$setProp(_el$28, "onMouseDown", () => void promptWriteIn());
              _$effect((_$p) => _$setProp(_el$28, "fg", context.theme.text.action.primary.base, _$p));
              return _el$28;
            }
          }), _el$30);
          _$insertNode(_el$30, _$createTextNode(`[s] Skip`));
          _$setProp(_el$30, "onMouseDown", () => submitSkip());
          _$effect((_$p) => _$setProp(_el$30, "fg", context.theme.text.muted, _$p));
          return _el$24;
        })()
      }), null);
      _$insert(_el$, _$createComponent(Show, {
        get when() {
          return props.submitting();
        },
        get children() {
          var _el$0 = _$createElement("text");
          _$insertNode(_el$0, _$createTextNode(`Submitting response\u2026`));
          _$effect((_$p) => _$setProp(_el$0, "fg", context.theme.text.feedback.info.base, _$p));
          return _el$0;
        }
      }), null);
      _$insert(_el$, _$createComponent(Show, {
        get when() {
          return props.error();
        },
        get children() {
          var _el$10 = _$createElement("text");
          _$insert(_el$10, () => `Error: ${props.error()}`);
          _$effect((_$p) => _$setProp(_el$10, "fg", context.theme.text.feedback.error.base, _$p));
          return _el$10;
        }
      }), null);
      _$effect((_p$) => {
        var _v$ = context.theme.text.feedback.warning.base, _v$2 = context.theme.background.raised.high, _v$3 = context.theme.text.feedback.warning.base;
        _v$ !== _p$.e && (_p$.e = _$setProp(_el$, "borderColor", _v$, _p$.e));
        _v$2 !== _p$.t && (_p$.t = _$setProp(_el$, "backgroundColor", _v$2, _p$.t));
        _v$3 !== _p$.a && (_p$.a = _$setProp(_el$3, "fg", _v$3, _p$.a));
        return _p$;
      }, {
        e: undefined,
        t: undefined,
        a: undefined
      });
      return _el$;
    })()
  });
}

// src/ui/ChatView.tsx
import { use as _$use } from "@opentui/solid";
import { createTextNode as _$createTextNode2 } from "@opentui/solid";
import { effect as _$effect2 } from "@opentui/solid";
import { insertNode as _$insertNode2 } from "@opentui/solid";
import { createComponent as _$createComponent2 } from "@opentui/solid";
import { insert as _$insert2 } from "@opentui/solid";
import { memo as _$memo2 } from "@opentui/solid";
import { setProp as _$setProp2 } from "@opentui/solid";
import { createElement as _$createElement2 } from "@opentui/solid";
import { usePlugin as usePlugin2 } from "@opencode/plugin/tui";
import { For as For2, Match, Show as Show2, Switch } from "solid-js";

// src/ui/theme.ts
import { SyntaxStyle } from "@opentui/core";
function buildSyntaxStyle(theme, nativeScene) {
  const syn = theme.syntax;
  const md = theme.markdown;
  const textBase = theme.text.base;
  const textMuted = theme.text.muted;
  return SyntaxStyle.fromStyles({
    default: { fg: md.text ?? textBase },
    keyword: { fg: syn.keyword ?? textBase, bold: true },
    string: { fg: syn.string ?? textBase },
    comment: { fg: syn.comment ?? textMuted, italic: true },
    number: { fg: syn.number ?? textBase },
    boolean: { fg: syn.number ?? textBase },
    constant: { fg: syn.number ?? textBase },
    function: { fg: syn.function ?? textBase },
    "function.call": { fg: syn.function ?? textBase },
    type: { fg: syn.type ?? textBase },
    constructor: { fg: syn.type ?? textBase },
    variable: { fg: syn.variable ?? textBase },
    "variable.member": { fg: syn.variable ?? textBase },
    property: { fg: syn.variable ?? textBase },
    operator: { fg: syn.operator ?? textBase },
    punctuation: { fg: syn.punctuation ?? textMuted },
    "punctuation.bracket": { fg: syn.punctuation ?? textMuted },
    "punctuation.delimiter": { fg: syn.punctuation ?? textMuted },
    "markup.heading": { fg: md.heading ?? textBase, bold: true },
    "markup.heading.1": { fg: md.heading ?? textBase, bold: true, underline: true },
    "markup.heading.2": { fg: md.heading ?? textBase, bold: true },
    "markup.heading.3": { fg: md.heading ?? textBase, bold: true },
    bold: { fg: md.strong ?? textBase, bold: true },
    "markup.bold": { fg: md.strong ?? textBase, bold: true },
    "markup.strong": { fg: md.strong ?? textBase, bold: true },
    "markup.italic": { fg: md.emphasis ?? textBase, italic: true },
    "markup.list": { fg: md.listItem ?? textMuted },
    "markup.quote": { fg: md.blockQuote ?? textMuted, italic: true },
    "markup.raw": { fg: md.code ?? textBase },
    "markup.raw.block": { fg: md.codeBlock ?? md.code ?? textBase },
    "markup.link": { fg: md.link ?? textBase, underline: true },
    "markup.link.url": { fg: md.link ?? textMuted, underline: true },
    "markup.link.label": { fg: md.linkText ?? md.link ?? textBase }
  }, nativeScene);
}
function statusColor(status, theme) {
  switch (String(status).toUpperCase()) {
    case "RUNNING":
      return theme.text.feedback.warning.base;
    case "ACTION":
      return theme.text.feedback.info.base;
    case "ERROR":
      return theme.text.feedback.error.base;
    default:
      return theme.text.muted;
  }
}
function statusShortLabel(status) {
  switch (String(status).toUpperCase()) {
    case "RUNNING":
      return "RUN";
    case "ACTION":
      return "ACT";
    case "ERROR":
      return "ERR";
    default:
      return "IDL";
  }
}

// src/ui/ChatView.tsx
function imagePlaceholder(url) {
  const clean = url.split("?")[0] || url;
  const name = clean.slice(clean.lastIndexOf("/") + 1);
  return name && name.length <= 40 ? `[image: ${name}]` : "[image attachment]";
}
function ChatView(props) {
  const context = usePlugin2();
  const innerW = () => Math.max(24, props.width() - 4);
  const contextLabel = () => {
    const cm = props.snapshot()?.contextMeter;
    if (!cm)
      return "";
    const pct = typeof cm.percentage === "number" ? `${Math.round(cm.percentage)}%` : "";
    const used = formatTokens(cm.usedTokens);
    const max = formatTokens(cm.maxTokens);
    if (used && max && pct)
      return `ctx ${used}/${max} (${pct})`;
    if (pct)
      return `ctx ${pct}`;
    return "";
  };
  const planLabel = () => {
    const plan = props.snapshot()?.activePlan;
    if (!plan || plan.totalCount === 0)
      return "";
    return `plan ${plan.doneCount}/${plan.totalCount}`;
  };
  const toolsSummary = (m) => {
    let base = m.text?.trim() || "";
    if (!base) {
      const count = m.toolCount ?? m.toolNames?.length ?? 0;
      const uniqueNames = m.toolNames ? [...new Set(m.toolNames)].slice(0, 4).join(", ") : "";
      base = count ? `ran ${count} tool${count === 1 ? "" : "s"}${uniqueNames ? ` (${uniqueNames})` : ""}` : "tools";
    }
    if (m.focusText)
      base += ` \u2014 ${m.focusText}`;
    return truncate(base, innerW() - 4);
  };
  return (() => {
    var _el$ = _$createElement2("box"), _el$2 = _$createElement2("box"), _el$3 = _$createElement2("box"), _el$4 = _$createElement2("text"), _el$5 = _$createElement2("box"), _el$6 = _$createElement2("box"), _el$7 = _$createElement2("text"), _el$0 = _$createElement2("box"), _el$20 = _$createElement2("scrollbox");
    _$insertNode2(_el$, _el$2);
    _$insertNode2(_el$, _el$20);
    _$setProp2(_el$, "flexDirection", "column");
    _$setProp2(_el$, "flexGrow", 1);
    _$setProp2(_el$, "minHeight", 0);
    _$setProp2(_el$, "width", "100%");
    _$insertNode2(_el$2, _el$3);
    _$insertNode2(_el$2, _el$5);
    _$setProp2(_el$2, "flexDirection", "column");
    _$setProp2(_el$2, "flexShrink", 0);
    _$setProp2(_el$2, "width", "100%");
    _$setProp2(_el$2, "border", true);
    _$setProp2(_el$2, "paddingLeft", 1);
    _$setProp2(_el$2, "paddingRight", 1);
    _$insertNode2(_el$3, _el$4);
    _$setProp2(_el$3, "flexDirection", "row");
    _$setProp2(_el$3, "justifyContent", "space-between");
    _$setProp2(_el$3, "width", "100%");
    _$insert2(_el$4, (() => {
      var _c$ = _$memo2(() => !!props.activeCascadeId());
      return () => _c$() ? truncate(props.snapshot()?.title || "Loading session\u2026", Math.max(12, innerW() - 16)) : `New session \xB7 ${shortDirName(props.workspaceDir())}`;
    })());
    _$insert2(_el$3, _$createComponent2(Show2, {
      get when() {
        return props.snapshot();
      },
      children: (snap) => (() => {
        var _el$34 = _$createElement2("text");
        _$insert2(_el$34, () => `${snap().resolvedStatus}${snap().queuedMessages.length > 0 ? ` (+${snap().queuedMessages.length}q)` : ""}`);
        _$effect2((_$p) => _$setProp2(_el$34, "fg", statusColor(snap().resolvedStatus, context.theme), _$p));
        return _el$34;
      })()
    }), null);
    _$insertNode2(_el$5, _el$6);
    _$insertNode2(_el$5, _el$0);
    _$setProp2(_el$5, "flexDirection", "row");
    _$setProp2(_el$5, "justifyContent", "space-between");
    _$setProp2(_el$5, "width", "100%");
    _$insertNode2(_el$6, _el$7);
    _$setProp2(_el$6, "flexDirection", "row");
    _$setProp2(_el$6, "gap", 1);
    _$setProp2(_el$7, "onMouseDown", () => props.onPickModel());
    _$insert2(_el$7, () => `model: ${truncate(props.modelLabel(), 30)}`);
    _$insert2(_el$6, _$createComponent2(Show2, {
      get when() {
        return props.snapshot();
      },
      children: (snap) => (() => {
        var _el$35 = _$createElement2("text");
        _$insert2(_el$35, () => `${snap().totalSteps} steps`);
        _$effect2((_$p) => _$setProp2(_el$35, "fg", context.theme.text.faint, _$p));
        return _el$35;
      })()
    }), null);
    _$insert2(_el$6, _$createComponent2(Show2, {
      get when() {
        return contextLabel();
      },
      get children() {
        var _el$8 = _$createElement2("text");
        _$insert2(_el$8, contextLabel);
        _$effect2((_$p) => _$setProp2(_el$8, "fg", props.snapshot()?.contextMeter?.isOverflow ? context.theme.text.feedback.error.base : context.theme.text.faint, _$p));
        return _el$8;
      }
    }), null);
    _$insert2(_el$6, _$createComponent2(Show2, {
      get when() {
        return planLabel();
      },
      get children() {
        var _el$9 = _$createElement2("text");
        _$insert2(_el$9, planLabel);
        _$effect2((_$p) => _$setProp2(_el$9, "fg", context.theme.text.feedback.info.base, _$p));
        return _el$9;
      }
    }), null);
    _$setProp2(_el$0, "flexDirection", "row");
    _$setProp2(_el$0, "gap", 1);
    _$insert2(_el$0, _$createComponent2(Show2, {
      get when() {
        return props.snapshot()?.isBusy;
      },
      get children() {
        var _el$1 = _$createElement2("text");
        _$insertNode2(_el$1, _$createTextNode2(`[Ctrl+X Stop]`));
        _$setProp2(_el$1, "onMouseDown", () => props.onStop());
        _$effect2((_$p) => _$setProp2(_el$1, "fg", context.theme.text.feedback.error.base, _$p));
        return _el$1;
      }
    }), null);
    _$insert2(_el$0, _$createComponent2(Show2, {
      get when() {
        return props.activeCascadeId();
      },
      get children() {
        var _el$11 = _$createElement2("text");
        _$insertNode2(_el$11, _$createTextNode2(`[c] Copy CLI`));
        _$setProp2(_el$11, "onMouseDown", () => props.onCopyAttach());
        _$effect2((_$p) => _$setProp2(_el$11, "fg", context.theme.text.faint, _$p));
        return _el$11;
      }
    }), null);
    _$insert2(_el$, _$createComponent2(Show2, {
      get when() {
        return _$memo2(() => !!props.snapshot()?.canProceed)() && !props.snapshot()?.isBusy;
      },
      get children() {
        var _el$13 = _$createElement2("box"), _el$14 = _$createElement2("text"), _el$16 = _$createElement2("text");
        _$insertNode2(_el$13, _el$14);
        _$insertNode2(_el$13, _el$16);
        _$setProp2(_el$13, "flexDirection", "row");
        _$setProp2(_el$13, "flexShrink", 0);
        _$setProp2(_el$13, "justifyContent", "space-between");
        _$setProp2(_el$13, "width", "100%");
        _$setProp2(_el$13, "border", true);
        _$setProp2(_el$13, "paddingLeft", 1);
        _$setProp2(_el$13, "paddingRight", 1);
        _$insertNode2(_el$14, _$createTextNode2(`Plan ready to proceed \u2014 review above or send feedback`));
        _$insertNode2(_el$16, _$createTextNode2(`[Ctrl+P / p] Proceed`));
        _$setProp2(_el$16, "onMouseDown", () => props.onProceed());
        _$effect2((_p$) => {
          var _v$ = context.theme.text.feedback.info.base, _v$2 = context.theme.background.raised.high, _v$3 = context.theme.text.feedback.info.base, _v$4 = context.theme.text.feedback.success.base;
          _v$ !== _p$.e && (_p$.e = _$setProp2(_el$13, "borderColor", _v$, _p$.e));
          _v$2 !== _p$.t && (_p$.t = _$setProp2(_el$13, "backgroundColor", _v$2, _p$.t));
          _v$3 !== _p$.a && (_p$.a = _$setProp2(_el$14, "fg", _v$3, _p$.a));
          _v$4 !== _p$.o && (_p$.o = _$setProp2(_el$16, "fg", _v$4, _p$.o));
          return _p$;
        }, {
          e: undefined,
          t: undefined,
          a: undefined,
          o: undefined
        });
        return _el$13;
      }
    }), _el$20);
    _$insert2(_el$, _$createComponent2(Show2, {
      get when() {
        return props.error();
      },
      get children() {
        var _el$18 = _$createElement2("box"), _el$19 = _$createElement2("text");
        _$insertNode2(_el$18, _el$19);
        _$setProp2(_el$18, "flexShrink", 0);
        _$setProp2(_el$18, "paddingLeft", 1);
        _$setProp2(_el$18, "paddingRight", 1);
        _$insert2(_el$19, () => truncate(props.error(), innerW()));
        _$effect2((_p$) => {
          var _v$5 = context.theme.background.feedback.error.base, _v$6 = context.theme.text.feedback.error.base;
          _v$5 !== _p$.e && (_p$.e = _$setProp2(_el$18, "backgroundColor", _v$5, _p$.e));
          _v$6 !== _p$.t && (_p$.t = _$setProp2(_el$19, "fg", _v$6, _p$.t));
          return _p$;
        }, {
          e: undefined,
          t: undefined
        });
        return _el$18;
      }
    }), _el$20);
    _$use((el) => props.onScrollRef(el), _el$20);
    _$setProp2(_el$20, "width", "100%");
    _$setProp2(_el$20, "flexGrow", 1);
    _$setProp2(_el$20, "minHeight", 0);
    _$setProp2(_el$20, "stickyStart", "bottom");
    _$setProp2(_el$20, "paddingLeft", 1);
    _$setProp2(_el$20, "paddingRight", 1);
    _$insert2(_el$20, _$createComponent2(Show2, {
      get when() {
        return props.activeCascadeId();
      },
      get fallback() {
        return (() => {
          var _el$36 = _$createElement2("box"), _el$37 = _$createElement2("text"), _el$39 = _$createElement2("text"), _el$40 = _$createElement2("text"), _el$42 = _$createElement2("text");
          _$insertNode2(_el$36, _el$37);
          _$insertNode2(_el$36, _el$39);
          _$insertNode2(_el$36, _el$40);
          _$insertNode2(_el$36, _el$42);
          _$setProp2(_el$36, "flexDirection", "column");
          _$setProp2(_el$36, "gap", 1);
          _$setProp2(_el$36, "paddingTop", 1);
          _$insertNode2(_el$37, _$createTextNode2(`Start a new Antigravity (\`agy\`) session`));
          _$insert2(_el$39, () => `Workspace: ${props.workspaceDir()}`);
          _$insertNode2(_el$40, _$createTextNode2(`Sessions run via official Antigravity CLI (\`agy acp\`) and stay saved in \`~/.gemini/antigravity-cli\`.`));
          _$insertNode2(_el$42, _$createTextNode2(`Type a prompt or agy slash command (e.g. /plan) below. Use //help for local route commands.`));
          _$effect2((_p$) => {
            var _v$13 = context.theme.text.base, _v$14 = context.theme.text.muted, _v$15 = context.theme.text.faint, _v$16 = context.theme.text.faint;
            _v$13 !== _p$.e && (_p$.e = _$setProp2(_el$37, "fg", _v$13, _p$.e));
            _v$14 !== _p$.t && (_p$.t = _$setProp2(_el$39, "fg", _v$14, _p$.t));
            _v$15 !== _p$.a && (_p$.a = _$setProp2(_el$40, "fg", _v$15, _p$.a));
            _v$16 !== _p$.o && (_p$.o = _$setProp2(_el$42, "fg", _v$16, _p$.o));
            return _p$;
          }, {
            e: undefined,
            t: undefined,
            a: undefined,
            o: undefined
          });
          return _el$36;
        })();
      },
      get children() {
        return [_$createComponent2(Show2, {
          get when() {
            return _$memo2(() => !!props.loading())() && !props.snapshot();
          },
          get children() {
            var _el$21 = _$createElement2("text");
            _$insertNode2(_el$21, _$createTextNode2(`Loading transcript\u2026`));
            _$effect2((_$p) => _$setProp2(_el$21, "fg", context.theme.text.muted, _$p));
            return _el$21;
          }
        }), _$createComponent2(Show2, {
          get when() {
            return props.snapshot()?.hasMore;
          },
          get children() {
            var _el$23 = _$createElement2("text");
            _$insertNode2(_el$23, _$createTextNode2(`\u2191 Older history hidden \u2014 click or run //history N to load more`));
            _$setProp2(_el$23, "onMouseDown", () => props.onLoadMoreHistory());
            _$effect2((_$p) => _$setProp2(_el$23, "fg", context.theme.text.action.primary.base, _$p));
            return _el$23;
          }
        }), _$createComponent2(For2, {
          get each() {
            return props.snapshot()?.messages ?? [];
          },
          children: (msg) => (() => {
            var _el$44 = _$createElement2("box");
            _$setProp2(_el$44, "flexDirection", "column");
            _$setProp2(_el$44, "width", "100%");
            _$insert2(_el$44, _$createComponent2(Switch, {
              get children() {
                return [_$createComponent2(Match, {
                  get when() {
                    return msg.type === "user";
                  },
                  get children() {
                    var _el$45 = _$createElement2("box"), _el$46 = _$createElement2("box"), _el$47 = _$createElement2("text");
                    _$insertNode2(_el$45, _el$46);
                    _$setProp2(_el$45, "flexDirection", "column");
                    _$setProp2(_el$45, "width", "100%");
                    _$insertNode2(_el$46, _el$47);
                    _$setProp2(_el$46, "flexDirection", "row");
                    _$setProp2(_el$46, "gap", 1);
                    _$insertNode2(_el$47, _$createTextNode2(`you`));
                    _$insert2(_el$46, _$createComponent2(Show2, {
                      get when() {
                        return _$memo2(() => !!msg.slashCommands)() && msg.slashCommands.length > 0;
                      },
                      get children() {
                        var _el$49 = _$createElement2("text");
                        _$insert2(_el$49, () => msg.slashCommands.map((c) => `/${c}`).join(" "));
                        _$effect2((_$p) => _$setProp2(_el$49, "fg", context.theme.text.feedback.info.base, _$p));
                        return _el$49;
                      }
                    }), null);
                    _$insert2(_el$46, _$createComponent2(Show2, {
                      get when() {
                        return _$memo2(() => !!msg.imageUrls)() && msg.imageUrls.length > 0;
                      },
                      get children() {
                        var _el$50 = _$createElement2("text");
                        _$insert2(_el$50, () => msg.imageUrls.map(imagePlaceholder).join(" "));
                        _$effect2((_$p) => _$setProp2(_el$50, "fg", context.theme.text.faint, _$p));
                        return _el$50;
                      }
                    }), null);
                    _$insert2(_el$45, _$createComponent2(Show2, {
                      get when() {
                        return msg.text;
                      },
                      get children() {
                        var _el$51 = _$createElement2("text");
                        _$insert2(_el$51, () => msg.text);
                        _$effect2((_$p) => _$setProp2(_el$51, "fg", context.theme.text.base, _$p));
                        return _el$51;
                      }
                    }), null);
                    _$effect2((_$p) => _$setProp2(_el$47, "fg", context.theme.text.action.primary.base, _$p));
                    return _el$45;
                  }
                }), _$createComponent2(Match, {
                  get when() {
                    return msg.type === "agent";
                  },
                  get children() {
                    var _el$52 = _$createElement2("box"), _el$53 = _$createElement2("box"), _el$54 = _$createElement2("text");
                    _$insertNode2(_el$52, _el$53);
                    _$setProp2(_el$52, "flexDirection", "column");
                    _$setProp2(_el$52, "width", "100%");
                    _$insertNode2(_el$53, _el$54);
                    _$setProp2(_el$53, "flexDirection", "row");
                    _$setProp2(_el$53, "gap", 1);
                    _$insertNode2(_el$54, _$createTextNode2(`agy`));
                    _$insert2(_el$53, _$createComponent2(Show2, {
                      get when() {
                        return msg.modelName;
                      },
                      get children() {
                        var _el$56 = _$createElement2("text");
                        _$insert2(_el$56, () => msg.modelName);
                        _$effect2((_$p) => _$setProp2(_el$56, "fg", context.theme.text.faint, _$p));
                        return _el$56;
                      }
                    }), null);
                    _$insert2(_el$52, _$createComponent2(Show2, {
                      get when() {
                        return props.syntaxStyle();
                      },
                      get fallback() {
                        return (() => {
                          var _el$68 = _$createElement2("text");
                          _$insert2(_el$68, () => msg.text);
                          _$effect2((_$p) => _$setProp2(_el$68, "fg", context.theme.text.base, _$p));
                          return _el$68;
                        })();
                      },
                      get children() {
                        var _el$57 = _$createElement2("markdown");
                        _$setProp2(_el$57, "conceal", true);
                        _$effect2((_p$) => {
                          var _v$17 = msg.text, _v$18 = props.syntaxStyle();
                          _v$17 !== _p$.e && (_p$.e = _$setProp2(_el$57, "content", _v$17, _p$.e));
                          _v$18 !== _p$.t && (_p$.t = _$setProp2(_el$57, "syntaxStyle", _v$18, _p$.t));
                          return _p$;
                        }, {
                          e: undefined,
                          t: undefined
                        });
                        return _el$57;
                      }
                    }), null);
                    _$effect2((_$p) => _$setProp2(_el$54, "fg", context.theme.text.feedback.success.base, _$p));
                    return _el$52;
                  }
                }), _$createComponent2(Match, {
                  get when() {
                    return msg.type === "tools";
                  },
                  get children() {
                    var _el$58 = _$createElement2("box"), _el$59 = _$createElement2("text");
                    _$insertNode2(_el$58, _el$59);
                    _$setProp2(_el$58, "flexDirection", "column");
                    _$setProp2(_el$58, "width", "100%");
                    _$insert2(_el$59, () => `  \xB7 ${toolsSummary(msg)}`);
                    _$insert2(_el$58, _$createComponent2(Show2, {
                      get when() {
                        return msg.thinkingSummary;
                      },
                      get children() {
                        var _el$60 = _$createElement2("text");
                        _$insert2(_el$60, () => `    thought${typeof msg.thinkingDuration === "number" ? ` (${msg.thinkingDuration.toFixed(1)}s)` : ""}: ${truncate(msg.thinkingSummary, innerW() - 16)}`);
                        _$effect2((_$p) => _$setProp2(_el$60, "fg", context.theme.text.faint, _$p));
                        return _el$60;
                      }
                    }), null);
                    _$effect2((_$p) => _$setProp2(_el$59, "fg", context.theme.text.faint, _$p));
                    return _el$58;
                  }
                }), _$createComponent2(Match, {
                  get when() {
                    return msg.type === "error";
                  },
                  get children() {
                    var _el$61 = _$createElement2("text");
                    _$insert2(_el$61, () => `[error] ${msg.text}`);
                    _$effect2((_$p) => _$setProp2(_el$61, "fg", context.theme.text.feedback.error.base, _$p));
                    return _el$61;
                  }
                }), _$createComponent2(Match, {
                  get when() {
                    return msg.type === "step_plan";
                  },
                  get children() {
                    var _el$62 = _$createElement2("text");
                    _$insert2(_el$62, () => `  plan: ${msg.planDoneCount ?? 0}/${msg.planTotalCount ?? 0} done`);
                    _$effect2((_$p) => _$setProp2(_el$62, "fg", context.theme.text.feedback.info.base, _$p));
                    return _el$62;
                  }
                }), _$createComponent2(Match, {
                  get when() {
                    return msg.type === "subagent";
                  },
                  get children() {
                    var _el$63 = _$createElement2("text");
                    _$insert2(_el$63, () => `  subagent: ${msg.subagentLabel || msg.text || "running"}`);
                    _$effect2((_$p) => _$setProp2(_el$63, "fg", context.theme.text.muted, _$p));
                    return _el$63;
                  }
                }), _$createComponent2(Match, {
                  get when() {
                    return msg.type === "workflow";
                  },
                  get children() {
                    var _el$64 = _$createElement2("text");
                    _$insert2(_el$64, () => `  workflow: ${msg.workflowLabel || msg.text || "running"}`);
                    _$effect2((_$p) => _$setProp2(_el$64, "fg", context.theme.text.muted, _$p));
                    return _el$64;
                  }
                }), _$createComponent2(Match, {
                  get when() {
                    return msg.type === "ask_question";
                  },
                  get children() {
                    var _el$65 = _$createElement2("text");
                    _$insertNode2(_el$65, _$createTextNode2(`  \xB7 question answered`));
                    _$effect2((_$p) => _$setProp2(_el$65, "fg", context.theme.text.faint, _$p));
                    return _el$65;
                  }
                }), _$createComponent2(Match, {
                  get when() {
                    return Boolean(msg.text);
                  },
                  get children() {
                    var _el$67 = _$createElement2("text");
                    _$insert2(_el$67, () => `  ${msg.text}`);
                    _$effect2((_$p) => _$setProp2(_el$67, "fg", context.theme.text.muted, _$p));
                    return _el$67;
                  }
                })];
              }
            }));
            _$effect2((_$p) => _$setProp2(_el$44, "marginTop", msg.type === "user" || msg.type === "agent" ? 1 : 0, _$p));
            return _el$44;
          })()
        }), _$createComponent2(Show2, {
          get when() {
            return (props.snapshot()?.queuedMessages?.length ?? 0) > 0;
          },
          get children() {
            var _el$25 = _$createElement2("box"), _el$26 = _$createElement2("text");
            _$insertNode2(_el$25, _el$26);
            _$setProp2(_el$25, "flexDirection", "column");
            _$setProp2(_el$25, "marginTop", 1);
            _$setProp2(_el$25, "paddingLeft", 1);
            _$insert2(_el$26, () => `Queued (${props.snapshot().queuedMessages.length}, WHEN_IDLE):`);
            _$insert2(_el$25, _$createComponent2(For2, {
              get each() {
                return props.snapshot().queuedMessages;
              },
              children: (q) => (() => {
                var _el$69 = _$createElement2("text");
                _$insert2(_el$69, () => `  \u23F3 ${truncate(q.text, innerW() - 6)}`);
                _$effect2((_$p) => _$setProp2(_el$69, "fg", context.theme.text.muted, _$p));
                return _el$69;
              })()
            }), null);
            _$effect2((_$p) => _$setProp2(_el$26, "fg", context.theme.text.feedback.warning.base, _$p));
            return _el$25;
          }
        }), _$createComponent2(Show2, {
          get when() {
            return props.snapshot()?.isBusy;
          },
          get children() {
            var _el$27 = _$createElement2("box"), _el$28 = _$createElement2("text");
            _$insertNode2(_el$27, _el$28);
            _$setProp2(_el$27, "marginTop", 1);
            _$insert2(_el$28, (() => {
              var _c$2 = _$memo2(() => !!props.snapshot()?.hasRunningSubagents);
              return () => _c$2() ? "\u25CF agy is working (subagents running)\u2026" : _$memo2(() => (props.snapshot()?.runningTaskCount ?? 0) > 0)() ? `\u25CF agy is working (${props.snapshot().runningTaskCount} running task${props.snapshot().runningTaskCount === 1 ? "" : "s"})\u2026` : "\u25CF agy is working\u2026";
            })());
            _$effect2((_$p) => _$setProp2(_el$28, "fg", context.theme.text.feedback.warning.base, _$p));
            return _el$27;
          }
        })];
      }
    }));
    _$insert2(_el$, _$createComponent2(Show2, {
      get when() {
        return props.scrollPaused();
      },
      get children() {
        var _el$29 = _$createElement2("box"), _el$30 = _$createElement2("text"), _el$32 = _$createElement2("text");
        _$insertNode2(_el$29, _el$30);
        _$insertNode2(_el$29, _el$32);
        _$setProp2(_el$29, "flexDirection", "row");
        _$setProp2(_el$29, "flexShrink", 0);
        _$setProp2(_el$29, "justifyContent", "space-between");
        _$setProp2(_el$29, "paddingLeft", 1);
        _$setProp2(_el$29, "paddingRight", 1);
        _$insertNode2(_el$30, _$createTextNode2(`Scroll paused (manual)`));
        _$insertNode2(_el$32, _$createTextNode2(`[G] Jump to bottom`));
        _$setProp2(_el$32, "onMouseDown", () => props.onResumeFollow());
        _$effect2((_p$) => {
          var _v$7 = context.theme.background.raised.high, _v$8 = context.theme.text.feedback.warning.base, _v$9 = context.theme.text.action.primary.base;
          _v$7 !== _p$.e && (_p$.e = _$setProp2(_el$29, "backgroundColor", _v$7, _p$.e));
          _v$8 !== _p$.t && (_p$.t = _$setProp2(_el$30, "fg", _v$8, _p$.t));
          _v$9 !== _p$.a && (_p$.a = _$setProp2(_el$32, "fg", _v$9, _p$.a));
          return _p$;
        }, {
          e: undefined,
          t: undefined,
          a: undefined
        });
        return _el$29;
      }
    }), null);
    _$effect2((_p$) => {
      var _v$0 = context.theme.border.base, _v$1 = context.theme.background.raised.base, _v$10 = context.theme.text.base, _v$11 = props.isModelOverride() ? context.theme.text.feedback.info.base : context.theme.text.muted, _v$12 = !props.scrollPaused();
      _v$0 !== _p$.e && (_p$.e = _$setProp2(_el$2, "borderColor", _v$0, _p$.e));
      _v$1 !== _p$.t && (_p$.t = _$setProp2(_el$2, "backgroundColor", _v$1, _p$.t));
      _v$10 !== _p$.a && (_p$.a = _$setProp2(_el$4, "fg", _v$10, _p$.a));
      _v$11 !== _p$.o && (_p$.o = _$setProp2(_el$7, "fg", _v$11, _p$.o));
      _v$12 !== _p$.i && (_p$.i = _$setProp2(_el$20, "stickyScroll", _v$12, _p$.i));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined
    });
    return _el$;
  })();
}

// src/ui/Composer.tsx
import { memo as _$memo3 } from "@opentui/solid";
import { use as _$use2 } from "@opentui/solid";
import { effect as _$effect3 } from "@opentui/solid";
import { insert as _$insert3 } from "@opentui/solid";
import { createComponent as _$createComponent3 } from "@opentui/solid";
import { createTextNode as _$createTextNode3 } from "@opentui/solid";
import { insertNode as _$insertNode3 } from "@opentui/solid";
import { setProp as _$setProp3 } from "@opentui/solid";
import { createElement as _$createElement3 } from "@opentui/solid";
import { usePlugin as usePlugin3 } from "@opencode/plugin/tui";
import { defaultTextareaKeyBindings } from "@opentui/core";
import { For as For3, Show as Show3, createEffect as createEffect2, createMemo, createSignal as createSignal2 } from "solid-js";
var COMPOSER_KEYBINDINGS = [...defaultTextareaKeyBindings.filter((b) => !(b.name === "return" && !b.shift && !b.meta && !b.ctrl)), {
  name: "return",
  action: "submit"
}, {
  name: "return",
  shift: true,
  action: "newline"
}, {
  name: "return",
  meta: true,
  action: "newline"
}, {
  name: "j",
  ctrl: true,
  action: "newline"
}];
function Composer(props) {
  const context = usePlugin3();
  const [slashIndex, setSlashIndex] = createSignal2(0);
  let textareaRef;
  createEffect2(() => {
    if (props.focused()) {
      textareaRef?.focus();
    } else {
      textareaRef?.blur();
    }
  });
  createEffect2(() => {
    const desired = props.draft();
    if (textareaRef && textareaRef.plainText !== desired) {
      textareaRef.setText(desired);
    }
  });
  const slashMatches = createMemo(() => {
    const val = props.draft();
    if (!props.focused() || !val.startsWith("/") || val.startsWith("//") || /\s/.test(val)) {
      return [];
    }
    const query = val.slice(1).toLowerCase();
    const all = props.slashCommands();
    const filtered = query ? all.filter((c) => c.name.toLowerCase().includes(query) || c.title.toLowerCase().includes(query) || c.description.toLowerCase().includes(query)) : all;
    return filtered.slice(0, 6);
  });
  createEffect2(() => {
    if (slashIndex() >= slashMatches().length) {
      setSlashIndex(0);
    }
  });
  const applySlashCompletion = (cmd) => {
    const next = `/${cmd.name} `;
    props.onDraftChange(next);
    if (textareaRef) {
      textareaRef.setText(next);
      textareaRef.gotoBufferEnd();
    }
  };
  context.keymap.layer(() => ({
    mode: "agy",
    priority: 110,
    enabled: () => props.focused() && slashMatches().length > 0,
    commands: [{
      id: "agy.composer.slash.tab",
      bind: "tab",
      run: () => {
        const match = slashMatches()[slashIndex()];
        if (match)
          applySlashCompletion(match);
      }
    }, {
      id: "agy.composer.slash.down",
      bind: "down",
      run: () => setSlashIndex((i) => (i + 1) % Math.max(1, slashMatches().length))
    }, {
      id: "agy.composer.slash.up",
      bind: "up",
      run: () => setSlashIndex((i) => (i - 1 + Math.max(1, slashMatches().length)) % Math.max(1, slashMatches().length))
    }]
  }));
  const handleSubmit = () => {
    if (props.sending())
      return;
    const text = (textareaRef ? textareaRef.plainText : props.draft()).trim();
    if (!text)
      return;
    if (textareaRef)
      textareaRef.setText("");
    props.onDraftChange("");
    props.onSubmit(text).then((ok) => {
      if (!ok) {
        props.onDraftChange(text);
        if (textareaRef && textareaRef.plainText === "") {
          textareaRef.setText(text);
          textareaRef.gotoBufferEnd();
        }
      }
    });
  };
  const innerW = () => Math.max(24, props.width() - 4);
  const textareaHeight = () => {
    const lines = Math.max(1, props.draft().split(`
`).length);
    return Math.min(6, Math.max(2, lines));
  };
  return (() => {
    var _el$ = _$createElement3("box"), _el$5 = _$createElement3("box"), _el$6 = _$createElement3("textarea"), _el$7 = _$createElement3("box"), _el$8 = _$createElement3("text"), _el$9 = _$createElement3("text");
    _$insertNode3(_el$, _el$5);
    _$setProp3(_el$, "flexDirection", "column");
    _$setProp3(_el$, "flexShrink", 0);
    _$setProp3(_el$, "width", "100%");
    _$insert3(_el$, _$createComponent3(Show3, {
      get when() {
        return slashMatches().length > 0;
      },
      get children() {
        var _el$2 = _$createElement3("box"), _el$3 = _$createElement3("text");
        _$insertNode3(_el$2, _el$3);
        _$setProp3(_el$2, "flexDirection", "column");
        _$setProp3(_el$2, "width", "100%");
        _$setProp3(_el$2, "border", true);
        _$setProp3(_el$2, "paddingLeft", 1);
        _$setProp3(_el$2, "paddingRight", 1);
        _$insertNode3(_el$3, _$createTextNode3(`agy slash commands (Tab to complete \xB7 //help for local commands)`));
        _$insert3(_el$2, _$createComponent3(For3, {
          get each() {
            return slashMatches();
          },
          children: (cmd, idx) => (() => {
            var _el$1 = _$createElement3("box"), _el$10 = _$createElement3("text"), _el$11 = _$createElement3("text");
            _$insertNode3(_el$1, _el$10);
            _$insertNode3(_el$1, _el$11);
            _$setProp3(_el$1, "flexDirection", "row");
            _$setProp3(_el$1, "justifyContent", "space-between");
            _$setProp3(_el$1, "width", "100%");
            _$setProp3(_el$1, "onMouseDown", () => applySlashCompletion(cmd));
            _$insert3(_el$10, () => `/${cmd.name} [${cmd.kind}]`);
            _$insert3(_el$11, () => truncate(cmd.description, Math.max(10, innerW() - cmd.name.length - 14)));
            _$effect3((_p$) => {
              var _v$15 = idx() === slashIndex() ? context.theme.background.raised.max : undefined, _v$16 = idx() === slashIndex() ? context.theme.text.action.primary.base : context.theme.text.base, _v$17 = context.theme.text.faint;
              _v$15 !== _p$.e && (_p$.e = _$setProp3(_el$1, "backgroundColor", _v$15, _p$.e));
              _v$16 !== _p$.t && (_p$.t = _$setProp3(_el$10, "fg", _v$16, _p$.t));
              _v$17 !== _p$.a && (_p$.a = _$setProp3(_el$11, "fg", _v$17, _p$.a));
              return _p$;
            }, {
              e: undefined,
              t: undefined,
              a: undefined
            });
            return _el$1;
          })()
        }), null);
        _$effect3((_p$) => {
          var _v$ = context.theme.border.base, _v$2 = context.theme.background.raised.high, _v$3 = context.theme.text.faint;
          _v$ !== _p$.e && (_p$.e = _$setProp3(_el$2, "borderColor", _v$, _p$.e));
          _v$2 !== _p$.t && (_p$.t = _$setProp3(_el$2, "backgroundColor", _v$2, _p$.t));
          _v$3 !== _p$.a && (_p$.a = _$setProp3(_el$3, "fg", _v$3, _p$.a));
          return _p$;
        }, {
          e: undefined,
          t: undefined,
          a: undefined
        });
        return _el$2;
      }
    }), _el$5);
    _$insertNode3(_el$5, _el$6);
    _$insertNode3(_el$5, _el$7);
    _$setProp3(_el$5, "flexDirection", "column");
    _$setProp3(_el$5, "width", "100%");
    _$setProp3(_el$5, "border", true);
    _$setProp3(_el$5, "paddingLeft", 1);
    _$setProp3(_el$5, "paddingRight", 1);
    _$setProp3(_el$5, "onMouseDown", () => props.onFocus());
    _$use2((el) => {
      textareaRef = el;
    }, _el$6);
    _$setProp3(_el$6, "width", "100%");
    _$setProp3(_el$6, "wrapMode", "word");
    _$setProp3(_el$6, "keyBindings", COMPOSER_KEYBINDINGS);
    _$setProp3(_el$6, "onContentChange", () => {
      if (textareaRef)
        props.onDraftChange(textareaRef.plainText);
    });
    _$setProp3(_el$6, "onSubmit", handleSubmit);
    _$insertNode3(_el$7, _el$8);
    _$insertNode3(_el$7, _el$9);
    _$setProp3(_el$7, "flexDirection", "row");
    _$setProp3(_el$7, "justifyContent", "space-between");
    _$setProp3(_el$7, "width", "100%");
    _$insert3(_el$8, (() => {
      var _c$ = _$memo3(() => !!props.sending());
      return () => _c$() ? "Sending\u2026" : props.busy() ? "Enter steer turn \xB7 Shift+Enter/Ctrl+J newline \xB7 Ctrl+X stop" : "Enter send \xB7 Shift+Enter/Ctrl+J newline \xB7 Esc nav";
    })());
    _$insertNode3(_el$9, _$createTextNode3(`Ctrl+M model \xB7 Ctrl+N new \xB7 //help`));
    _$effect3((_p$) => {
      var _v$4 = props.focused() ? context.theme.text.action.primary.base : context.theme.border.base, _v$5 = context.theme.background.formfield.base, _v$6 = props.draft(), _v$7 = props.focused(), _v$8 = textareaHeight(), _v$9 = props.busy() ? "Steer active turn\u2026 Enter send \xB7 Shift+Enter newline \xB7 //help" : props.hasActiveSession() ? "Message agy (or /plan, //help)\u2026 Enter send \xB7 Shift+Enter newline" : "New session prompt (or /plan)\u2026 Enter create & send", _v$0 = context.theme.background.formfield.base, _v$1 = context.theme.background.formfield.focused, _v$10 = context.theme.text.formfield.base, _v$11 = context.theme.text.formfield.focused, _v$12 = context.theme.text.faint, _v$13 = props.busy() ? context.theme.text.feedback.warning.base : context.theme.text.faint, _v$14 = context.theme.text.faint;
      _v$4 !== _p$.e && (_p$.e = _$setProp3(_el$5, "borderColor", _v$4, _p$.e));
      _v$5 !== _p$.t && (_p$.t = _$setProp3(_el$5, "backgroundColor", _v$5, _p$.t));
      _v$6 !== _p$.a && (_p$.a = _$setProp3(_el$6, "initialValue", _v$6, _p$.a));
      _v$7 !== _p$.o && (_p$.o = _$setProp3(_el$6, "focused", _v$7, _p$.o));
      _v$8 !== _p$.i && (_p$.i = _$setProp3(_el$6, "height", _v$8, _p$.i));
      _v$9 !== _p$.n && (_p$.n = _$setProp3(_el$6, "placeholder", _v$9, _p$.n));
      _v$0 !== _p$.s && (_p$.s = _$setProp3(_el$6, "backgroundColor", _v$0, _p$.s));
      _v$1 !== _p$.h && (_p$.h = _$setProp3(_el$6, "focusedBackgroundColor", _v$1, _p$.h));
      _v$10 !== _p$.r && (_p$.r = _$setProp3(_el$6, "textColor", _v$10, _p$.r));
      _v$11 !== _p$.d && (_p$.d = _$setProp3(_el$6, "focusedTextColor", _v$11, _p$.d));
      _v$12 !== _p$.l && (_p$.l = _$setProp3(_el$6, "placeholderColor", _v$12, _p$.l));
      _v$13 !== _p$.u && (_p$.u = _$setProp3(_el$8, "fg", _v$13, _p$.u));
      _v$14 !== _p$.c && (_p$.c = _$setProp3(_el$9, "fg", _v$14, _p$.c));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined,
      n: undefined,
      s: undefined,
      h: undefined,
      r: undefined,
      d: undefined,
      l: undefined,
      u: undefined,
      c: undefined
    });
    return _el$;
  })();
}

// src/ui/SessionList.tsx
import { createComponent as _$createComponent4 } from "@opentui/solid";
import { effect as _$effect4 } from "@opentui/solid";
import { use as _$use3 } from "@opentui/solid";
import { createTextNode as _$createTextNode4 } from "@opentui/solid";
import { insertNode as _$insertNode4 } from "@opentui/solid";
import { memo as _$memo4 } from "@opentui/solid";
import { insert as _$insert4 } from "@opentui/solid";
import { setProp as _$setProp4 } from "@opentui/solid";
import { createElement as _$createElement4 } from "@opentui/solid";
import { usePlugin as usePlugin4 } from "@opencode/plugin/tui";
import { For as For4, Show as Show4, createEffect as createEffect3 } from "solid-js";
function SessionList(props) {
  const context = usePlugin4();
  let searchRef;
  createEffect3(() => {
    if (props.searchFocused()) {
      searchRef?.focus();
    } else {
      searchRef?.blur();
    }
  });
  createEffect3(() => {
    const q = props.searchQuery();
    if (searchRef && searchRef.value !== q) {
      searchRef.value = q;
    }
  });
  const maxVisibleRows = () => Math.max(3, Math.floor((props.height() - 9) / 2));
  const windowStart = () => {
    const total = props.sessions().length;
    const limit = maxVisibleRows();
    const sel = props.selectedIndex();
    return Math.max(0, Math.min(sel - limit + 1, Math.max(0, total - limit)));
  };
  const visibleSessions = () => props.sessions().slice(windowStart(), windowStart() + maxVisibleRows());
  const innerWidth = () => Math.max(16, props.width() - 4);
  const rowSubtitle = (s) => {
    const ws = s.repoName || s.workspaceName || (s.paths[0] ? shortDirName(s.paths[0]) : "chat");
    const branch = s.currentBranch ? `:${s.currentBranch}` : "";
    const model = props.cachedModelBySession()[s.cascadeId];
    const parts = [`${ws}${branch}`, `${s.stepCount}s`, formatShortAge(s.lastModifiedTime), s.resolvedStatus === "ACTION" && s.actionKind ? s.actionKind : "", model ? truncate(model, 16) : ""].filter(Boolean);
    return truncate(parts.join(" \xB7 "), innerWidth() - 2);
  };
  return (() => {
    var _el$ = _$createElement4("box"), _el$2 = _$createElement4("box"), _el$3 = _$createElement4("text"), _el$4 = _$createElement4("text"), _el$5 = _$createElement4("box"), _el$6 = _$createElement4("text"), _el$8 = _$createElement4("input"), _el$9 = _$createElement4("box"), _el$0 = _$createElement4("text"), _el$10 = _$createElement4("text"), _el$12 = _$createElement4("text"), _el$21 = _$createElement4("box"), _el$22 = _$createElement4("box"), _el$24 = _$createElement4("text");
    _$insertNode4(_el$, _el$2);
    _$insertNode4(_el$, _el$5);
    _$insertNode4(_el$, _el$9);
    _$insertNode4(_el$, _el$21);
    _$insertNode4(_el$, _el$22);
    _$setProp4(_el$, "flexDirection", "column");
    _$setProp4(_el$, "flexShrink", 0);
    _$setProp4(_el$, "height", "100%");
    _$setProp4(_el$, "border", true);
    _$setProp4(_el$, "paddingLeft", 1);
    _$setProp4(_el$, "paddingRight", 1);
    _$insertNode4(_el$2, _el$3);
    _$insertNode4(_el$2, _el$4);
    _$setProp4(_el$2, "flexDirection", "row");
    _$setProp4(_el$2, "flexShrink", 0);
    _$setProp4(_el$2, "justifyContent", "space-between");
    _$setProp4(_el$2, "width", "100%");
    _$insert4(_el$3, () => `agy \xB7 ${truncate(shortDirName(props.workspaceDir()), Math.max(8, innerWidth() - 14))}`);
    _$setProp4(_el$4, "onMouseDown", () => props.onToggleScope());
    _$insert4(_el$4, () => props.scope() === "cwd" ? "[CWD]" : "[All]");
    _$insertNode4(_el$5, _el$6);
    _$insertNode4(_el$5, _el$8);
    _$setProp4(_el$5, "flexDirection", "row");
    _$setProp4(_el$5, "flexShrink", 0);
    _$setProp4(_el$5, "width", "100%");
    _$setProp4(_el$5, "onMouseDown", () => props.onFocusSearch());
    _$insertNode4(_el$6, _$createTextNode4(`/ `));
    _$use3((el) => {
      searchRef = el;
    }, _el$8);
    _$setProp4(_el$8, "placeholder", "filter sessions\u2026");
    _$setProp4(_el$8, "onInput", (val) => props.onSearchChange(val));
    _$setProp4(_el$8, "onSubmit", () => props.onSearchBlur());
    _$insertNode4(_el$9, _el$0);
    _$insertNode4(_el$9, _el$10);
    _$insertNode4(_el$9, _el$12);
    _$setProp4(_el$9, "flexDirection", "row");
    _$setProp4(_el$9, "flexShrink", 0);
    _$setProp4(_el$9, "gap", 1);
    _$setProp4(_el$9, "width", "100%");
    _$insertNode4(_el$0, _$createTextNode4(`[n] New`));
    _$setProp4(_el$0, "onMouseDown", () => props.onNewSession());
    _$insertNode4(_el$10, _$createTextNode4(`[f] Scope`));
    _$setProp4(_el$10, "onMouseDown", () => props.onToggleScope());
    _$insertNode4(_el$12, _$createTextNode4(`[r] Sync`));
    _$setProp4(_el$12, "onMouseDown", () => props.onRefresh());
    _$insert4(_el$, _$createComponent4(Show4, {
      get when() {
        return props.error();
      },
      get children() {
        var _el$14 = _$createElement4("text");
        _$insert4(_el$14, () => truncate(props.error(), innerWidth()));
        _$effect4((_$p) => _$setProp4(_el$14, "fg", context.theme.text.feedback.error.base, _$p));
        return _el$14;
      }
    }), _el$21);
    _$insert4(_el$, _$createComponent4(Show4, {
      get when() {
        return _$memo4(() => !!props.loading())() && props.sessions().length === 0;
      },
      get children() {
        var _el$15 = _$createElement4("text");
        _$insertNode4(_el$15, _$createTextNode4(`Loading sessions\u2026`));
        _$effect4((_$p) => _$setProp4(_el$15, "fg", context.theme.text.muted, _$p));
        return _el$15;
      }
    }), _el$21);
    _$insert4(_el$, _$createComponent4(Show4, {
      get when() {
        return _$memo4(() => !!(!props.loading() && props.sessions().length === 0))() && !props.error();
      },
      get children() {
        var _el$17 = _$createElement4("box"), _el$18 = _$createElement4("text"), _el$19 = _$createElement4("text");
        _$insertNode4(_el$17, _el$18);
        _$insertNode4(_el$17, _el$19);
        _$setProp4(_el$17, "flexDirection", "column");
        _$setProp4(_el$17, "marginTop", 1);
        _$insert4(_el$18, () => props.scope() === "cwd" ? "No sessions in this folder." : "No sessions found.");
        _$insertNode4(_el$19, _$createTextNode4(`Press [n] new or [f] all.`));
        _$effect4((_p$) => {
          var _v$ = context.theme.text.muted, _v$2 = context.theme.text.faint;
          _v$ !== _p$.e && (_p$.e = _$setProp4(_el$18, "fg", _v$, _p$.e));
          _v$2 !== _p$.t && (_p$.t = _$setProp4(_el$19, "fg", _v$2, _p$.t));
          return _p$;
        }, {
          e: undefined,
          t: undefined
        });
        return _el$17;
      }
    }), _el$21);
    _$setProp4(_el$21, "flexDirection", "column");
    _$setProp4(_el$21, "flexGrow", 1);
    _$setProp4(_el$21, "minHeight", 0);
    _$setProp4(_el$21, "width", "100%");
    _$setProp4(_el$21, "marginTop", 1);
    _$insert4(_el$21, _$createComponent4(For4, {
      get each() {
        return visibleSessions();
      },
      children: (session, localIdx) => {
        const globalIdx = () => windowStart() + localIdx();
        const isSelected = () => globalIdx() === props.selectedIndex();
        const isActive = () => session.cascadeId === props.activeCascadeId();
        const bg = () => isSelected() ? context.theme.background.raised.high : isActive() ? context.theme.background.raised.max : undefined;
        const unreadDot = () => session.isUnread ? "\u25CF " : "";
        const marker = () => isActive() ? "\u25B8 " : isSelected() ? "\u203A " : "  ";
        const titleBudget = () => Math.max(8, innerWidth() - 8);
        return (() => {
          var _el$25 = _$createElement4("box"), _el$26 = _$createElement4("box"), _el$27 = _$createElement4("text"), _el$28 = _$createElement4("text"), _el$29 = _$createElement4("text");
          _$insertNode4(_el$25, _el$26);
          _$insertNode4(_el$25, _el$29);
          _$setProp4(_el$25, "flexDirection", "column");
          _$setProp4(_el$25, "width", "100%");
          _$setProp4(_el$25, "onMouseDown", () => {
            props.onSelectIndex(globalIdx());
            props.onOpenSession(session);
          });
          _$insertNode4(_el$26, _el$27);
          _$insertNode4(_el$26, _el$28);
          _$setProp4(_el$26, "flexDirection", "row");
          _$setProp4(_el$26, "justifyContent", "space-between");
          _$setProp4(_el$26, "width", "100%");
          _$insert4(_el$27, () => `${marker()}${unreadDot()}${truncate(session.title, titleBudget())}`);
          _$insert4(_el$28, () => statusShortLabel(session.resolvedStatus));
          _$insert4(_el$29, () => `  ${rowSubtitle(session)}`);
          _$effect4((_p$) => {
            var _v$20 = bg(), _v$21 = isActive() || isSelected() ? context.theme.text.base : context.theme.text.muted, _v$22 = statusColor(session.resolvedStatus, context.theme), _v$23 = context.theme.text.faint;
            _v$20 !== _p$.e && (_p$.e = _$setProp4(_el$25, "backgroundColor", _v$20, _p$.e));
            _v$21 !== _p$.t && (_p$.t = _$setProp4(_el$27, "fg", _v$21, _p$.t));
            _v$22 !== _p$.a && (_p$.a = _$setProp4(_el$28, "fg", _v$22, _p$.a));
            _v$23 !== _p$.o && (_p$.o = _$setProp4(_el$29, "fg", _v$23, _p$.o));
            return _p$;
          }, {
            e: undefined,
            t: undefined,
            a: undefined,
            o: undefined
          });
          return _el$25;
        })();
      }
    }));
    _$insertNode4(_el$22, _el$24);
    _$setProp4(_el$22, "flexDirection", "column");
    _$setProp4(_el$22, "flexShrink", 0);
    _$setProp4(_el$22, "width", "100%");
    _$insert4(_el$22, _$createComponent4(Show4, {
      get when() {
        return props.sessions().length > maxVisibleRows();
      },
      get children() {
        var _el$23 = _$createElement4("text");
        _$insert4(_el$23, () => `${windowStart() + 1}-${Math.min(props.sessions().length, windowStart() + maxVisibleRows())} / ${props.sessions().length}`);
        _$effect4((_$p) => _$setProp4(_el$23, "fg", context.theme.text.faint, _$p));
        return _el$23;
      }
    }), _el$24);
    _$insert4(_el$24, () => truncate("j/k nav \xB7 Enter open \xB7 d del \xB7 c copy", innerWidth()));
    _$effect4((_p$) => {
      var _v$3 = props.width(), _v$4 = props.focused() ? context.theme.text.action.primary.base : context.theme.border.base, _v$5 = context.theme.background.raised.base, _v$6 = context.theme.text.action.primary.base, _v$7 = context.theme.text.action.secondary.base, _v$8 = context.theme.background.formfield.base, _v$9 = context.theme.text.faint, _v$0 = props.searchQuery(), _v$1 = props.searchFocused(), _v$10 = Math.max(8, innerWidth() - 2), _v$11 = context.theme.background.formfield.base, _v$12 = context.theme.background.formfield.focused, _v$13 = context.theme.text.formfield.base, _v$14 = context.theme.text.formfield.focused, _v$15 = context.theme.text.faint, _v$16 = context.theme.text.feedback.success.base, _v$17 = context.theme.text.muted, _v$18 = context.theme.text.muted, _v$19 = context.theme.text.faint;
      _v$3 !== _p$.e && (_p$.e = _$setProp4(_el$, "width", _v$3, _p$.e));
      _v$4 !== _p$.t && (_p$.t = _$setProp4(_el$, "borderColor", _v$4, _p$.t));
      _v$5 !== _p$.a && (_p$.a = _$setProp4(_el$, "backgroundColor", _v$5, _p$.a));
      _v$6 !== _p$.o && (_p$.o = _$setProp4(_el$3, "fg", _v$6, _p$.o));
      _v$7 !== _p$.i && (_p$.i = _$setProp4(_el$4, "fg", _v$7, _p$.i));
      _v$8 !== _p$.n && (_p$.n = _$setProp4(_el$5, "backgroundColor", _v$8, _p$.n));
      _v$9 !== _p$.s && (_p$.s = _$setProp4(_el$6, "fg", _v$9, _p$.s));
      _v$0 !== _p$.h && (_p$.h = _$setProp4(_el$8, "value", _v$0, _p$.h));
      _v$1 !== _p$.r && (_p$.r = _$setProp4(_el$8, "focused", _v$1, _p$.r));
      _v$10 !== _p$.d && (_p$.d = _$setProp4(_el$8, "width", _v$10, _p$.d));
      _v$11 !== _p$.l && (_p$.l = _$setProp4(_el$8, "backgroundColor", _v$11, _p$.l));
      _v$12 !== _p$.u && (_p$.u = _$setProp4(_el$8, "focusedBackgroundColor", _v$12, _p$.u));
      _v$13 !== _p$.c && (_p$.c = _$setProp4(_el$8, "textColor", _v$13, _p$.c));
      _v$14 !== _p$.w && (_p$.w = _$setProp4(_el$8, "focusedTextColor", _v$14, _p$.w));
      _v$15 !== _p$.m && (_p$.m = _$setProp4(_el$8, "placeholderColor", _v$15, _p$.m));
      _v$16 !== _p$.f && (_p$.f = _$setProp4(_el$0, "fg", _v$16, _p$.f));
      _v$17 !== _p$.y && (_p$.y = _$setProp4(_el$10, "fg", _v$17, _p$.y));
      _v$18 !== _p$.g && (_p$.g = _$setProp4(_el$12, "fg", _v$18, _p$.g));
      _v$19 !== _p$.p && (_p$.p = _$setProp4(_el$24, "fg", _v$19, _p$.p));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined,
      n: undefined,
      s: undefined,
      h: undefined,
      r: undefined,
      d: undefined,
      l: undefined,
      u: undefined,
      c: undefined,
      w: undefined,
      m: undefined,
      f: undefined,
      y: undefined,
      g: undefined,
      p: undefined
    });
    return _el$;
  })();
}

// src/ui/StatusSlots.tsx
import { createTextNode as _$createTextNode5 } from "@opentui/solid";
import { createComponent as _$createComponent5 } from "@opentui/solid";
import { effect as _$effect5 } from "@opentui/solid";
import { insertNode as _$insertNode5 } from "@opentui/solid";
import { insert as _$insert5 } from "@opentui/solid";
import { setProp as _$setProp5 } from "@opentui/solid";
import { createElement as _$createElement5 } from "@opentui/solid";
import { usePlugin as usePlugin5 } from "@opencode/plugin/tui";
import { Show as Show5, createEffect as createEffect4, createSignal as createSignal3, onCleanup, onMount } from "solid-js";

// src/ui/clipboard.ts
import { spawnSync } from "child_process";
function copyToClipboard(text) {
  const candidates = process.platform === "darwin" ? [["pbcopy", []]] : process.platform === "win32" ? [["clip", []]] : [
    ["wl-copy", []],
    ["xclip", ["-selection", "clipboard"]],
    ["xsel", ["--clipboard", "--input"]]
  ];
  for (const [cmd, args] of candidates) {
    try {
      const res = spawnSync(cmd, args, {
        input: text,
        encoding: "utf8",
        stdio: ["pipe", "ignore", "ignore"],
        timeout: 1500
      });
      if (res.status === 0)
        return true;
    } catch {}
  }
  return false;
}

// src/ui/StatusSlots.tsx
var SLOT_POLL_INTERVAL_MS = 20000;
var [sharedStatus, setSharedStatus] = createSignal3(null);
var activeSubscribers = 0;
var pollTimer = null;
var unsubscribeStatusEvent = null;
var inflight = false;
function updateSharedGatewayStatus(next) {
  setSharedStatus(next);
}
function subscribeSharedGatewayStatus(context) {
  activeSubscribers += 1;
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default());
  const refresh = async () => {
    if (inflight)
      return;
    inflight = true;
    try {
      const st = await rpc.status();
      setSharedStatus(st);
    } catch {
      setSharedStatus((prev) => prev ? {
        ...prev,
        connected: false,
        status: "offline",
        upstreamHealthy: false
      } : {
        connected: false,
        status: "offline",
        upstreamHealthy: false,
        summary: {
          runningCount: 0,
          actionCount: 0,
          unreadCount: 0,
          errorCount: 0,
          queuedCount: 0,
          totalActive: 0
        }
      });
    } finally {
      inflight = false;
    }
  };
  if (activeSubscribers === 1) {
    refresh();
    pollTimer = setInterval(() => void refresh(), SLOT_POLL_INTERVAL_MS);
    pollTimer.unref?.();
    unsubscribeStatusEvent = rpc.on("gateway.status", (event) => {
      const here = context.location?.directory;
      if (here && event.location?.directory && event.location.directory !== here)
        return;
      setSharedStatus(event.data);
    });
  }
  let released = false;
  return () => {
    if (released)
      return;
    released = true;
    activeSubscribers = Math.max(0, activeSubscribers - 1);
    if (activeSubscribers === 0) {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (unsubscribeStatusEvent) {
        unsubscribeStatusEvent();
        unsubscribeStatusEvent = null;
      }
    }
  };
}
function AgyPromptFooterSlot(props) {
  const context = usePlugin5();
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default());
  const [binding, setBinding] = createSignal3(null);
  const isAgyModel = () => context.ui.model.current()?.providerID === "agy";
  const refreshBinding = async (sid) => {
    try {
      const st = await rpc.sessionBindingGet(sid ? {
        sessionID: sid
      } : {});
      setBinding(st);
    } catch {}
  };
  createEffect4(() => {
    const sid = props.sessionID;
    if (!isAgyModel())
      return;
    refreshBinding(sid);
  });
  onMount(() => {
    const unsub = rpc.on("session.bound", (event) => {
      const here = context.location?.directory;
      if (here && event.location?.directory && event.location.directory !== here)
        return;
      const payload = event.data;
      const sid = props.sessionID;
      if (!payload.sessionID || !sid || payload.sessionID === sid) {
        refreshBinding(sid);
      }
    });
    onCleanup(unsub);
  });
  const label = () => {
    const cid = binding()?.cascadeId;
    return cid ? `agy:${cid.slice(0, 8)}` : "agy";
  };
  return _$createComponent5(Show5, {
    get when() {
      return isAgyModel();
    },
    get children() {
      var _el$ = _$createElement5("box"), _el$2 = _$createElement5("text");
      _$insertNode5(_el$, _el$2);
      _$setProp5(_el$, "flexShrink", 0);
      _$setProp5(_el$, "onMouseDown", () => context.keymap.dispatch("agy.traffic"));
      _$setProp5(_el$2, "wrapMode", "none");
      _$insert5(_el$2, () => ` \xB7 ${label()}`);
      _$effect5((_$p) => _$setProp5(_el$2, "fg", context.theme.text.muted, _$p));
      return _el$;
    }
  });
}
function AgySidebarSlot(props) {
  const context = usePlugin5();
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default());
  const [binding, setBinding] = createSignal3(null);
  const refreshBinding = async (sid) => {
    try {
      const st = await rpc.sessionBindingGet(sid ? {
        sessionID: sid
      } : {});
      setBinding(st);
    } catch {}
  };
  onMount(() => {
    const release = subscribeSharedGatewayStatus(context);
    const unsubBound = rpc.on("session.bound", (event) => {
      const here = context.location?.directory;
      if (here && event.location?.directory && event.location.directory !== here)
        return;
      const payload = event.data;
      const sid = props.sessionID;
      if (!payload.sessionID || !sid || payload.sessionID === sid) {
        refreshBinding(sid);
      }
    });
    onCleanup(() => {
      release();
      unsubBound();
    });
  });
  createEffect4(() => {
    const sid = props.sessionID;
    context.ui.model.current()?.providerID;
    refreshBinding(sid);
  });
  const isAgyActive = () => context.ui.model.current()?.providerID === "agy" || Boolean(binding()?.cascadeId);
  const stateColor = () => {
    const st = sharedStatus();
    if (!st)
      return context.theme.text.muted;
    if (!st.connected)
      return context.theme.text.feedback.error.base;
    if (!st.upstreamHealthy)
      return context.theme.text.feedback.warning.base;
    if (st.summary.actionCount > 0)
      return context.theme.text.feedback.info.base;
    if (st.summary.runningCount > 0)
      return context.theme.text.feedback.warning.base;
    return context.theme.text.feedback.success.base;
  };
  const label = () => {
    const st = sharedStatus();
    if (!st)
      return "agy: checking\u2026";
    if (!st.connected)
      return "agy: offline";
    if (!st.upstreamHealthy)
      return "agy: upstream disconnected";
    const parts = [`${st.summary.totalActive} sessions`];
    if (st.summary.runningCount > 0)
      parts.push(`${st.summary.runningCount} running`);
    if (st.summary.actionCount > 0)
      parts.push(`${st.summary.actionCount} action`);
    if (st.summary.errorCount > 0)
      parts.push(`${st.summary.errorCount} err`);
    return `agy: ${parts.join(" \xB7 ")}`;
  };
  const copyAttachCmd = async () => {
    const cid = binding()?.cascadeId;
    if (!cid)
      return;
    const cmd = `agy --resume ${cid}`;
    const ok = await copyToClipboard(cmd);
    context.ui.toast.show({
      title: "Antigravity",
      message: ok ? `Copied: ${cmd}` : cmd,
      variant: ok ? "success" : "info",
      duration: 2500
    });
  };
  return (() => {
    var _el$3 = _$createElement5("box"), _el$4 = _$createElement5("box"), _el$5 = _$createElement5("text");
    _$insertNode5(_el$3, _el$4);
    _$setProp5(_el$3, "flexDirection", "column");
    _$setProp5(_el$3, "paddingLeft", 1);
    _$setProp5(_el$3, "paddingRight", 1);
    _$setProp5(_el$3, "marginTop", 1);
    _$insertNode5(_el$4, _el$5);
    _$setProp5(_el$4, "onMouseDown", () => context.keymap.dispatch("agy.open"));
    _$insert5(_el$5, label);
    _$insert5(_el$3, _$createComponent5(Show5, {
      get when() {
        return isAgyActive();
      },
      get fallback() {
        return (() => {
          var _el$10 = _$createElement5("box"), _el$11 = _$createElement5("text");
          _$insertNode5(_el$10, _el$11);
          _$setProp5(_el$10, "onMouseDown", () => context.keymap.dispatch("agy.open"));
          _$insertNode5(_el$11, _$createTextNode5(`/agy to attach \xB7 /agy-board`));
          _$effect5((_$p) => _$setProp5(_el$11, "fg", context.theme.text.faint, _$p));
          return _el$10;
        })();
      },
      get children() {
        return [_$createComponent5(Show5, {
          get when() {
            return binding()?.cascadeId;
          },
          children: (cid) => (() => {
            var _el$13 = _$createElement5("box"), _el$14 = _$createElement5("text");
            _$insertNode5(_el$13, _el$14);
            _$setProp5(_el$13, "onMouseDown", () => void copyAttachCmd());
            _$insert5(_el$14, () => `cascade ${cid().slice(0, 8)} (click to copy)`);
            _$effect5((_$p) => _$setProp5(_el$14, "fg", context.theme.text.muted, _$p));
            return _el$13;
          })()
        }), (() => {
          var _el$6 = _$createElement5("box"), _el$7 = _$createElement5("text");
          _$insertNode5(_el$6, _el$7);
          _$setProp5(_el$6, "onMouseDown", () => context.ui.router.navigate({
            type: "plugin",
            name: "agy-board"
          }));
          _$insertNode5(_el$7, _$createTextNode5(`open /agy-board`));
          _$effect5((_$p) => _$setProp5(_el$7, "fg", context.theme.text.faint, _$p));
          return _el$6;
        })(), (() => {
          var _el$9 = _$createElement5("box"), _el$0 = _$createElement5("text");
          _$insertNode5(_el$9, _el$0);
          _$setProp5(_el$9, "onMouseDown", () => context.keymap.dispatch("agy.traffic"));
          _$insertNode5(_el$0, _$createTextNode5(`open /agy-traffic`));
          _$effect5((_$p) => _$setProp5(_el$0, "fg", context.theme.text.faint, _$p));
          return _el$9;
        })()];
      }
    }), null);
    _$effect5((_$p) => _$setProp5(_el$5, "fg", stateColor(), _$p));
    return _el$3;
  })();
}
function AgyHomeFooterSlot() {
  const context = usePlugin5();
  onMount(() => {
    const release = subscribeSharedGatewayStatus(context);
    onCleanup(release);
  });
  const summaryText = () => {
    const st = sharedStatus();
    if (!st)
      return "";
    if (!st.connected)
      return "agy:off";
    if (!st.upstreamHealthy)
      return "agy:warn";
    const tags = [];
    if (st.summary.runningCount > 0)
      tags.push(`${st.summary.runningCount} run`);
    if (st.summary.actionCount > 0)
      tags.push(`${st.summary.actionCount} act`);
    return tags.length > 0 ? `agy:${tags.join("/")}` : `agy:${st.summary.totalActive}`;
  };
  const fg = () => {
    const st = sharedStatus();
    if (!st || !st.connected)
      return context.theme.text.faint;
    if (!st.upstreamHealthy)
      return context.theme.text.feedback.warning.base;
    if (st.summary.actionCount > 0)
      return context.theme.text.feedback.info.base;
    if (st.summary.runningCount > 0)
      return context.theme.text.feedback.warning.base;
    return context.theme.text.muted;
  };
  return _$createComponent5(Show5, {
    get when() {
      return summaryText();
    },
    get children() {
      var _el$15 = _$createElement5("box"), _el$16 = _$createElement5("text");
      _$insertNode5(_el$15, _el$16);
      _$setProp5(_el$15, "flexShrink", 0);
      _$setProp5(_el$15, "onMouseDown", () => context.keymap.dispatch("agy.open"));
      _$setProp5(_el$16, "wrapMode", "none");
      _$insert5(_el$16, () => ` \xB7 ${summaryText()}`);
      _$effect5((_$p) => _$setProp5(_el$16, "fg", fg(), _$p));
      return _el$15;
    }
  });
}

// src/ui/AgyApp.tsx
var HEARTBEAT_INTERVAL_MS = 1e4;
var DEFAULT_HISTORY_LIMIT = 50;
var WIDE_BREAKPOINT = 100;
function AgyApp(props) {
  const context = usePlugin6();
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default());
  const clientId = `agy-tui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const rawDir = () => context.location?.directory ?? context.data.location.default().directory;
  const canonicalDir = createMemo2(() => canonicalizeDir(rawDir()));
  const [prefs, updatePrefs] = context.storage.store("agy.prefs", {
    initial: {
      lastSessionByDir: {},
      draftBySession: {},
      newDraftByDir: {},
      filterModeByDir: {},
      defaultNewSessionModel: null
    }
  });
  const [pane, updatePane] = context.storage.memory("agy.pane", {
    initial: {
      activeCascadeId: null,
      searchQuery: "",
      scrollPaused: false,
      showListOnNarrow: false,
      modelOverrideBySession: {},
      cachedModelBySession: {},
      historyLimit: DEFAULT_HISTORY_LIMIT
    }
  });
  const [gatewayStatus, setGatewayStatus] = createSignal4(null);
  const [sessions, setSessions] = createSignal4([]);
  const [sessionsLoading, setSessionsLoading] = createSignal4(false);
  const [sessionsError, setSessionsError] = createSignal4("");
  const [selectedIdx, setSelectedIdx] = createSignal4(0);
  const [snapshot, setSnapshot] = createSignal4(null);
  const [chatLoading, setChatLoading] = createSignal4(false);
  const [chatError, setChatError] = createSignal4("");
  const [sending, setSending] = createSignal4(false);
  const [pendingApproval, setPendingApproval] = createSignal4(null);
  const [approvalSubmitting, setApprovalSubmitting] = createSignal4(false);
  const [approvalError, setApprovalError] = createSignal4("");
  const [models, setModels] = createSignal4([]);
  const [slashCommands, setSlashCommands] = createSignal4([]);
  const [focusZone, setFocusZone] = createSignal4("composer");
  const [dialogOpen, setDialogOpen] = createSignal4(false);
  const [resizeTick, setResizeTick] = createSignal4(0);
  const [syntaxStyle, setSyntaxStyle] = createSignal4(undefined);
  let scrollboxRef;
  let locallySubmittedApprovalKey = null;
  let previousBusy = false;
  const activeCascadeId = () => pane.activeCascadeId;
  const scope = () => prefs.filterModeByDir[canonicalDir()] ?? "cwd";
  const composerFocused = () => focusZone() === "composer" && !dialogOpen() && !pendingApproval();
  const searchFocused = () => focusZone() === "search" && !dialogOpen();
  const singleKeyEnabled = () => !composerFocused() && !searchFocused() && !dialogOpen() && !pendingApproval();
  const termWidth = () => {
    resizeTick();
    return process.stdout.columns || 120;
  };
  const termHeight = () => {
    resizeTick();
    return process.stdout.rows || 40;
  };
  const isWide = () => termWidth() >= WIDE_BREAKPOINT;
  const listWidth = () => isWide() ? Math.min(38, Math.max(28, Math.floor(termWidth() * 0.28))) : termWidth();
  const chatWidth = () => isWide() ? Math.max(40, termWidth() - listWidth()) : termWidth();
  createEffect5(() => {
    context.themeMode;
    const next = buildSyntaxStyle(context.theme, context.renderer.nativeScene);
    setSyntaxStyle(next);
    onCleanup2(() => {
      context.renderer.idle().then(() => next.destroy());
    });
  });
  const currentDraft = () => {
    const cid = activeCascadeId();
    if (cid)
      return prefs.draftBySession[cid] ?? "";
    return prefs.newDraftByDir[canonicalDir()] ?? "";
  };
  const setCurrentDraft = (text) => {
    const cid = activeCascadeId();
    const dir = canonicalDir();
    updatePrefs((draft) => {
      if (cid) {
        if (text)
          draft.draftBySession[cid] = text;
        else
          delete draft.draftBySession[cid];
      } else {
        if (text)
          draft.newDraftByDir[dir] = text;
        else
          delete draft.newDraftByDir[dir];
      }
    });
  };
  const validatedDefaultNewModel = createMemo2(() => {
    const saved = prefs.defaultNewSessionModel;
    if (!saved)
      return;
    const list = models();
    if (list.length === 0)
      return;
    return list.some((m) => m.id === saved) ? saved : undefined;
  });
  const currentModelDisplay = createMemo2(() => {
    const cid = activeCascadeId();
    const list = models();
    const findName = (id) => list.find((m) => m.id === id)?.name || id;
    if (!cid) {
      const defNew = validatedDefaultNewModel();
      return {
        label: defNew ? `${findName(defNew)} (new default)` : "agy default",
        isOverride: Boolean(defNew)
      };
    }
    const override = pane.modelOverrideBySession[cid];
    if (override) {
      return {
        label: `${findName(override)} (override)`,
        isOverride: true
      };
    }
    const snap = snapshot();
    const label = snap?.activeModelName || (snap?.activeModel ? findName(snap.activeModel) : "session default");
    return {
      label,
      isOverride: false
    };
  });
  const loadStatus = async () => {
    try {
      const st = await rpc.status();
      setGatewayStatus(st);
      updateSharedGatewayStatus(st);
    } catch (err) {
      const offline = {
        connected: false,
        status: "offline",
        upstreamHealthy: false,
        summary: {
          runningCount: 0,
          actionCount: 0,
          unreadCount: 0,
          errorCount: 0,
          queuedCount: 0,
          totalActive: 0
        },
        error: formatRpcError(err)
      };
      setGatewayStatus(offline);
      updateSharedGatewayStatus(offline);
    }
  };
  const loadSessions = async () => {
    setSessionsLoading(true);
    setSessionsError("");
    try {
      const res = await rpc.sessionsList({
        workspaceDir: canonicalDir(),
        scope: scope(),
        query: pane.searchQuery
      });
      setSessions(res.sessions);
      if (selectedIdx() >= res.sessions.length) {
        setSelectedIdx(Math.max(0, res.sessions.length - 1));
      }
    } catch (err) {
      setSessionsError(formatRpcError(err));
    } finally {
      setSessionsLoading(false);
    }
  };
  const loadMetadata = async () => {
    try {
      const [modelsRes, slashRes] = await Promise.all([rpc.modelsList(), rpc.slashCommandsList()]);
      setModels(modelsRes.models);
      setSlashCommands(slashRes.commands);
    } catch {}
  };
  const applyIncomingSnapshot = (snap) => {
    setSnapshot(snap);
    setChatError(snap.hasError && snap.errorMessage ? snap.errorMessage : "");
    if (snap.activeModelName || snap.activeModel) {
      const modelLabel = snap.activeModelName || snap.activeModel || "";
      if (modelLabel && pane.cachedModelBySession[snap.cascadeId] !== modelLabel) {
        updatePane((d) => {
          d.cachedModelBySession[snap.cascadeId] = modelLabel;
        });
      }
    }
    if (snap.pendingInteraction) {
      setPendingApproval(snap.pendingInteraction);
    } else if (pendingApproval()) {
      setPendingApproval(null);
    }
    if (previousBusy && !snap.isBusy) {
      loadSessions();
      if (!snap.pendingInteraction) {
        context.attention.notify({
          title: "Antigravity",
          message: `${truncate(snap.title, 48)} finished (${snap.totalSteps} steps)`,
          notification: {
            when: "blurred"
          },
          sound: {
            name: "done",
            when: "blurred"
          }
        });
      }
    }
    previousBusy = snap.isBusy;
  };
  const attachToSession = (cascadeId, {
    persist = true
  } = {}) => {
    setChatError("");
    setApprovalError("");
    setPendingApproval(null);
    previousBusy = false;
    updatePane((d) => {
      d.activeCascadeId = cascadeId;
      d.scrollPaused = false;
      d.showListOnNarrow = false;
      d.historyLimit = DEFAULT_HISTORY_LIMIT;
    });
    if (persist) {
      const dir = canonicalDir();
      updatePrefs((d) => {
        d.lastSessionByDir[dir] = cascadeId;
      });
    }
    setFocusZone("composer");
  };
  const startNewSessionMode = () => {
    setSnapshot(null);
    setChatError("");
    setApprovalError("");
    setPendingApproval(null);
    previousBusy = false;
    updatePane((d) => {
      d.activeCascadeId = null;
      d.scrollPaused = false;
      d.showListOnNarrow = false;
      d.historyLimit = DEFAULT_HISTORY_LIMIT;
    });
    setFocusZone("composer");
  };
  createEffect5(() => {
    const cid = activeCascadeId();
    const limit = pane.historyLimit;
    if (!cid)
      return;
    let cancelled = false;
    setChatLoading(true);
    rpc.watch({
      clientId,
      cascadeId: cid,
      limit
    }).then((res) => {
      if (cancelled)
        return;
      if (res.snapshot)
        applyIncomingSnapshot(res.snapshot);
    }).catch((err) => {
      if (cancelled)
        return;
      const e = err;
      if (e?.type === "not_found") {
        handleSessionRemoved(cid, "Session no longer exists on gateway");
      } else {
        setChatError(formatRpcError(err));
      }
    }).finally(() => {
      if (!cancelled)
        setChatLoading(false);
    });
    const hb = setInterval(() => {
      rpc.heartbeat({
        clientId,
        cascadeId: cid
      }).catch(() => {});
    }, HEARTBEAT_INTERVAL_MS);
    hb.unref?.();
    onCleanup2(() => {
      cancelled = true;
      clearInterval(hb);
      rpc.unwatch({
        clientId,
        cascadeId: cid
      }).catch(() => {});
    });
  });
  const handleSessionRemoved = (cascadeId, toastMessage) => {
    const dir = canonicalDir();
    if (prefs.lastSessionByDir[dir] === cascadeId) {
      updatePrefs((d) => {
        delete d.lastSessionByDir[dir];
        delete d.draftBySession[cascadeId];
      });
    }
    if (activeCascadeId() === cascadeId) {
      setSnapshot(null);
      setPendingApproval(null);
      updatePane((d) => {
        d.activeCascadeId = null;
        delete d.modelOverrideBySession[cascadeId];
      });
    }
    context.ui.toast.show({
      title: "agy",
      message: toastMessage,
      variant: "info"
    });
    loadSessions();
  };
  createEffect5(() => {
    scope();
    pane.searchQuery;
    loadSessions();
  });
  onMount2(() => {
    const popMode = context.keymap.mode.push("agy");
    const onResize = () => setResizeTick((t) => t + 1);
    process.stdout.on("resize", onResize);
    const matchesLocation = (evLoc) => {
      if (!evLoc?.directory)
        return true;
      return canonicalizeDir(evLoc.directory) === canonicalDir();
    };
    const unsubs = [rpc.on("session.updated", (event) => {
      if (!matchesLocation(event.location))
        return;
      if (event.data.cascadeId !== activeCascadeId())
        return;
      applyIncomingSnapshot(event.data.snapshot);
    }), rpc.on("approval.pending", (event) => {
      if (!matchesLocation(event.location))
        return;
      if (event.data.cascadeId !== activeCascadeId())
        return;
      if (!event.data.interaction)
        return;
      setPendingApproval(event.data.interaction);
      setApprovalError("");
      context.attention.notify({
        title: "Antigravity approval",
        message: event.data.interaction.title || event.data.interaction.type,
        notification: {
          when: "blurred"
        },
        sound: {
          name: "permission",
          when: "blurred"
        }
      });
    }), rpc.on("approval.cleared", (event) => {
      if (!matchesLocation(event.location))
        return;
      if (event.data.cascadeId !== activeCascadeId())
        return;
      const prevKey = event.data.previousKey || pendingApproval()?.key || null;
      setPendingApproval(null);
      setApprovalError("");
      if (prevKey && prevKey === locallySubmittedApprovalKey) {
        locallySubmittedApprovalKey = null;
      } else {
        context.ui.toast.show({
          title: "agy",
          message: "Approval resolved on another client",
          variant: "info"
        });
      }
    }), rpc.on("session.deleted", (event) => {
      if (!matchesLocation(event.location))
        return;
      if (event.data.cascadeId === activeCascadeId() || prefs.lastSessionByDir[canonicalDir()] === event.data.cascadeId) {
        handleSessionRemoved(event.data.cascadeId, "Session was deleted");
      } else {
        loadSessions();
      }
    }), rpc.on("session.error", (event) => {
      if (!matchesLocation(event.location))
        return;
      if (event.data.cascadeId !== activeCascadeId())
        return;
      setChatError(event.data.message);
    }), rpc.on("gateway.status", (event) => {
      if (!matchesLocation(event.location))
        return;
      setGatewayStatus(event.data);
      updateSharedGatewayStatus(event.data);
    })];
    loadStatus();
    loadMetadata();
    const arg = typeof props.initialData?.arg === "string" ? props.initialData.arg.trim() : "";
    if (arg.toLowerCase() === "new") {
      startNewSessionMode();
    } else if (arg) {
      rpc.sessionsList({
        workspaceDir: canonicalDir(),
        scope: "all",
        query: arg
      }).then((res) => {
        const exact = res.sessions.find((s) => s.cascadeId === arg || s.cascadeId.startsWith(arg));
        const target = exact ?? res.sessions[0];
        if (target)
          attachToSession(target.cascadeId);
        else {
          context.ui.toast.show({
            title: "agy",
            message: `Session not found: ${arg}`,
            variant: "warning"
          });
        }
      }).catch(() => {});
    } else if (!activeCascadeId()) {
      const lastForDir = prefs.lastSessionByDir[canonicalDir()];
      if (lastForDir) {
        attachToSession(lastForDir, {
          persist: false
        });
      }
    }
    onCleanup2(() => {
      popMode();
      process.stdout.off("resize", onResize);
      for (const u of unsubs)
        u();
      rpc.unwatch({
        clientId
      }).catch(() => {});
    });
  });
  const handleCopyAttach = (cascadeId) => {
    const id = cascadeId ?? activeCascadeId();
    if (!id) {
      context.ui.toast.show({
        title: "agy",
        message: "No active session to copy",
        variant: "warning"
      });
      return;
    }
    const cmd = `agy --resume ${id}`;
    const copied = copyToClipboard(cmd);
    context.ui.toast.show({
      title: "agy",
      message: copied ? `Copied: ${cmd}` : cmd,
      variant: copied ? "success" : "info"
    });
  };
  const handleDeleteSession = async (target) => {
    const cid = target?.cascadeId ?? activeCascadeId();
    if (!cid)
      return;
    const title = target?.title ?? snapshot()?.title ?? cid.slice(0, 8);
    setDialogOpen(true);
    try {
      const ok = await context.ui.dialog.confirm({
        title: "Delete agy session?",
        message: `Permanently delete "${title}" (${cid.slice(0, 8)}) via \`agy conversations clean\`?`,
        label: {
          confirm: "Delete",
          cancel: "Cancel"
        }
      });
      if (!ok)
        return;
      await rpc.sessionDelete({
        cascadeId: cid
      });
      handleSessionRemoved(cid, `Deleted "${truncate(title, 36)}"`);
    } catch (err) {
      context.ui.toast.show({
        title: "agy",
        message: `Delete failed: ${formatRpcError(err)}`,
        variant: "error"
      });
    } finally {
      setDialogOpen(false);
    }
  };
  const handleStop = async () => {
    const cid = activeCascadeId();
    if (!cid)
      return;
    try {
      const res = await rpc.stop({
        cascadeId: cid
      });
      context.ui.toast.show({
        title: "agy",
        message: res.isBusy ? "Stop sent (background tasks still active)" : "Stopped cascade",
        variant: res.isBusy ? "warning" : "success"
      });
      const refreshed = await rpc.sessionMessages({
        cascadeId: cid,
        limit: pane.historyLimit
      });
      applyIncomingSnapshot(refreshed);
    } catch (err) {
      context.ui.toast.show({
        title: "agy",
        message: `Stop failed: ${formatRpcError(err)}`,
        variant: "error"
      });
    }
  };
  const handleProceed = async () => {
    const cid = activeCascadeId();
    const snap = snapshot();
    if (!cid || !snap?.canProceed)
      return;
    try {
      const override = pane.modelOverrideBySession[cid];
      await rpc.proceed({
        cascadeId: cid,
        proceedArtifactUri: snap.proceedArtifactUri,
        model: override
      });
      context.ui.toast.show({
        title: "agy",
        message: "Plan proceed sent",
        variant: "success"
      });
    } catch (err) {
      context.ui.toast.show({
        title: "agy",
        message: `Proceed failed: ${formatRpcError(err)}`,
        variant: "error"
      });
    }
  };
  const handlePickModel = async () => {
    setDialogOpen(true);
    try {
      let list = models();
      if (list.length === 0) {
        const res = await rpc.modelsList({
          force: true
        });
        list = res.models;
        setModels(list);
      }
      if (list.length === 0) {
        context.ui.toast.show({
          title: "agy",
          message: "No models returned by Antigravity CLI",
          variant: "warning"
        });
        return;
      }
      const cid = activeCascadeId();
      const currentValue = cid ? pane.modelOverrideBySession[cid] ?? "__clear__" : prefs.defaultNewSessionModel ?? "__clear__";
      const options = [{
        title: cid ? "Use session default (clear override)" : "Use agy default for new sessions",
        value: "__clear__",
        description: cid ? "Preserve session active model selection" : "Let agy pick default model"
      }, ...list.map((m) => ({
        title: m.name,
        value: m.id,
        description: `${m.id}${m.tag ? ` \xB7 ${m.tag}` : ""}`
      }))];
      const chosen = await context.ui.dialog.select({
        title: cid ? "Session model override (this session only)" : "Default model for new agy sessions",
        placeholder: "Search models\u2026",
        current: currentValue,
        options
      });
      if (!chosen)
        return;
      if (cid) {
        updatePane((d) => {
          if (chosen === "__clear__")
            delete d.modelOverrideBySession[cid];
          else
            d.modelOverrideBySession[cid] = chosen;
        });
        context.ui.toast.show({
          title: "agy",
          message: chosen === "__clear__" ? "Cleared session model override" : `Session model override set to ${chosen}`,
          variant: "success"
        });
      } else {
        await updatePrefs((d) => {
          d.defaultNewSessionModel = chosen === "__clear__" ? null : chosen;
        });
        context.ui.toast.show({
          title: "agy",
          message: chosen === "__clear__" ? "Cleared default model for new sessions" : `Default new-session model set to ${chosen}`,
          variant: "success"
        });
      }
    } catch (err) {
      context.ui.toast.show({
        title: "agy",
        message: `Model list failed: ${formatRpcError(err)}`,
        variant: "error"
      });
    } finally {
      setDialogOpen(false);
    }
  };
  const handleLoadHistory = async (requestedLimit) => {
    const cid = activeCascadeId();
    if (!cid)
      return;
    const nextLimit = Math.max(10, Math.min(200, requestedLimit ?? pane.historyLimit + 30));
    updatePane((d) => {
      d.historyLimit = nextLimit;
    });
    try {
      const snap = await rpc.sessionMessages({
        cascadeId: cid,
        limit: nextLimit
      });
      applyIncomingSnapshot(snap);
    } catch (err) {
      setChatError(formatRpcError(err));
    }
  };
  const showHelpDialog = async () => {
    setDialogOpen(true);
    try {
      await context.ui.dialog.alert({
        title: "Antigravity (/agy-board) shortcuts & commands",
        message: ["Composer local commands (// escapes so /plan etc. go to agy):", "  //new [prompt]   start a new session in this workspace", "  //history [N]    load N messages", "  //model          open model picker", "  //proceed        proceed with pending plan", "  //stop           stop running cascade tree", "  //copy           copy `agy --resume <id>`", "  //delete         delete active session (confirmed)", "  //list           focus/toggle session browser", "  //refresh        refresh gateway status & sessions", "  //back           return to OpenCode", "", "Global shortcuts in /agy-board:", "  Ctrl+N new \xB7 Ctrl+M model \xB7 Ctrl+X stop \xB7 Ctrl+P proceed", "  Ctrl+L toggle list \xB7 Ctrl+R refresh \xB7 Ctrl+Y copy CLI \xB7 Esc unfocus/exit", "Nav mode (after Esc): i composer \xB7 / search \xB7 j/k move/scroll \xB7 f scope \xB7 d delete \xB7 q back"].join(`
`)
      });
    } finally {
      setDialogOpen(false);
    }
  };
  const handleSubmitApproval = async (payload) => {
    const cid = activeCascadeId();
    const pi = pendingApproval();
    if (!cid || !pi || approvalSubmitting())
      return;
    setApprovalSubmitting(true);
    setApprovalError("");
    try {
      locallySubmittedApprovalKey = pi.key;
      await rpc.submitInteraction({
        cascadeId: cid,
        trajectoryId: pi.trajectoryId || snapshot()?.trajectoryId || "",
        stepIndex: pi.stepIndex,
        substepIndex: pi.substepIndex,
        type: pi.type,
        optionId: payload.optionId,
        allow: payload.allow,
        scope: payload.scope,
        target: payload.target ?? pi.target,
        writeInResponse: payload.writeInResponse,
        skipped: payload.skipped,
        questionResponses: payload.questionResponses
      });
      setPendingApproval(null);
      context.ui.toast.show({
        title: "agy",
        message: "Response submitted",
        variant: "success"
      });
    } catch (err) {
      locallySubmittedApprovalKey = null;
      setApprovalError(formatRpcError(err));
    } finally {
      setApprovalSubmitting(false);
    }
  };
  const handleComposerSubmit = async (rawText) => {
    const trimmed = rawText.trim();
    if (!trimmed)
      return true;
    if (trimmed.startsWith("//")) {
      const m = trimmed.match(/^\/\/([^\s]+)(?:\s+([\s\S]*))?$/);
      const cmd = (m?.[1] || "").toLowerCase();
      const arg = (m?.[2] || "").trim();
      setCurrentDraft("");
      switch (cmd) {
        case "help":
          await showHelpDialog();
          return true;
        case "new":
          startNewSessionMode();
          if (arg)
            return await handleComposerSubmit(arg);
          return true;
        case "list":
          if (!isWide()) {
            updatePane((d) => {
              d.showListOnNarrow = !d.showListOnNarrow;
            });
          }
          setFocusZone("list");
          return true;
        case "history": {
          const n = arg ? parseInt(arg, 10) : undefined;
          await handleLoadHistory(Number.isFinite(n) ? n : undefined);
          return true;
        }
        case "model":
          await handlePickModel();
          return true;
        case "stop":
        case "cancel":
          await handleStop();
          return true;
        case "proceed":
          await handleProceed();
          return true;
        case "copy":
          handleCopyAttach();
          return true;
        case "delete":
          await handleDeleteSession();
          return true;
        case "refresh":
          await Promise.all([loadStatus(), loadSessions(), loadMetadata()]);
          return true;
        case "back":
        case "quit":
        case "exit":
          context.ui.router.navigate({
            type: "home"
          });
          return true;
        default:
          context.ui.toast.show({
            title: "agy",
            message: `Unknown local command //${cmd} (try //help)`,
            variant: "warning"
          });
          return true;
      }
    }
    setSending(true);
    setChatError("");
    try {
      const cid = activeCascadeId();
      if (!cid) {
        const created = await rpc.sessionCreate({
          workspaceDir: canonicalDir(),
          prompt: trimmed,
          model: validatedDefaultNewModel()
        });
        setCurrentDraft("");
        attachToSession(created.cascadeId);
        loadSessions();
        context.ui.toast.show({
          title: "agy",
          message: `Created session ${created.cascadeId.slice(0, 8)}`,
          variant: "success"
        });
        return true;
      }
      const override = pane.modelOverrideBySession[cid];
      const res = await rpc.sendMessage({
        cascadeId: cid,
        text: trimmed,
        model: override,
        queueIfBusy: "auto"
      });
      setCurrentDraft("");
      if (res.queued) {
        context.ui.toast.show({
          title: "agy",
          message: `Queued: ${truncate(res.display, 50)}`,
          variant: "info"
        });
      }
      updatePane((d) => {
        d.scrollPaused = false;
      });
      return true;
    } catch (err) {
      const e = err;
      if (e?.data?.cascadeId) {
        attachToSession(e.data.cascadeId);
        loadSessions();
      }
      const msg = formatRpcError(err);
      setChatError(msg);
      context.ui.toast.show({
        title: "agy",
        message: msg,
        variant: "error"
      });
      return false;
    } finally {
      setSending(false);
    }
  };
  context.keymap.layer(() => ({
    mode: "agy",
    priority: 50,
    enabled: () => !dialogOpen(),
    commands: [
      {
        id: "agy.ctrl.new",
        bind: "ctrl+n",
        run: () => startNewSessionMode()
      },
      {
        id: "agy.ctrl.model",
        bind: "ctrl+m",
        run: () => void handlePickModel()
      },
      {
        id: "agy.ctrl.stop",
        bind: "ctrl+x",
        run: () => void handleStop()
      },
      {
        id: "agy.ctrl.proceed",
        bind: "ctrl+p",
        enabled: () => Boolean(snapshot()?.canProceed && !snapshot()?.isBusy),
        run: () => void handleProceed()
      },
      {
        id: "agy.ctrl.list",
        bind: "ctrl+l",
        run: () => {
          if (!isWide()) {
            updatePane((d) => {
              d.showListOnNarrow = !d.showListOnNarrow;
            });
            setFocusZone(pane.showListOnNarrow ? "list" : "composer");
          } else {
            setFocusZone((z) => z === "list" ? "composer" : "list");
          }
        }
      },
      {
        id: "agy.ctrl.refresh",
        bind: "ctrl+r",
        run: () => {
          loadStatus();
          loadSessions();
          loadMetadata();
        }
      },
      {
        id: "agy.ctrl.copy",
        bind: "ctrl+y",
        run: () => handleCopyAttach()
      },
      {
        id: "agy.escape",
        bind: "escape",
        run: () => {
          if (focusZone() === "search") {
            setFocusZone("list");
            return;
          }
          if (focusZone() === "composer") {
            setFocusZone(isWide() ? "chat" : "list");
            return;
          }
          context.ui.router.navigate({
            type: "home"
          });
        }
      },
      {
        id: "agy.nav.composer",
        bind: "i",
        enabled: singleKeyEnabled,
        run: () => {
          if (!isWide()) {
            updatePane((d) => {
              d.showListOnNarrow = false;
            });
          }
          setFocusZone("composer");
        }
      },
      {
        id: "agy.nav.search",
        bind: "/",
        enabled: singleKeyEnabled,
        run: () => {
          if (!isWide()) {
            updatePane((d) => {
              d.showListOnNarrow = true;
            });
          }
          setFocusZone("search");
        }
      },
      {
        id: "agy.nav.down",
        bind: "j",
        enabled: singleKeyEnabled,
        run: () => {
          if (focusZone() === "list") {
            setSelectedIdx((i) => Math.min(Math.max(0, sessions().length - 1), i + 1));
          } else {
            updatePane((d) => {
              d.scrollPaused = true;
            });
            scrollboxRef?.scrollBy(3);
          }
        }
      },
      {
        id: "agy.nav.up",
        bind: "k",
        enabled: singleKeyEnabled,
        run: () => {
          if (focusZone() === "list") {
            setSelectedIdx((i) => Math.max(0, i - 1));
          } else {
            updatePane((d) => {
              d.scrollPaused = true;
            });
            scrollboxRef?.scrollBy(-3);
          }
        }
      },
      {
        id: "agy.nav.arrow-down",
        bind: "down",
        enabled: singleKeyEnabled,
        run: () => {
          if (focusZone() === "list") {
            setSelectedIdx((i) => Math.min(Math.max(0, sessions().length - 1), i + 1));
          } else {
            updatePane((d) => {
              d.scrollPaused = true;
            });
            scrollboxRef?.scrollBy(3);
          }
        }
      },
      {
        id: "agy.nav.arrow-up",
        bind: "up",
        enabled: singleKeyEnabled,
        run: () => {
          if (focusZone() === "list") {
            setSelectedIdx((i) => Math.max(0, i - 1));
          } else {
            updatePane((d) => {
              d.scrollPaused = true;
            });
            scrollboxRef?.scrollBy(-3);
          }
        }
      },
      {
        id: "agy.nav.pgup",
        bind: "pageup",
        enabled: singleKeyEnabled,
        run: () => {
          updatePane((d) => {
            d.scrollPaused = true;
          });
          scrollboxRef?.scrollBy(-1, "viewport");
        }
      },
      {
        id: "agy.nav.pgdn",
        bind: "pagedown",
        enabled: singleKeyEnabled,
        run: () => scrollboxRef?.scrollBy(1, "viewport")
      },
      {
        id: "agy.nav.top",
        bind: "g",
        enabled: singleKeyEnabled,
        run: () => {
          updatePane((d) => {
            d.scrollPaused = true;
          });
          scrollboxRef?.scrollTo(0);
        }
      },
      {
        id: "agy.nav.bottom",
        bind: "shift+g",
        enabled: singleKeyEnabled,
        run: () => {
          updatePane((d) => {
            d.scrollPaused = false;
          });
          scrollboxRef?.scrollBy(Number.MAX_SAFE_INTEGER);
        }
      },
      {
        id: "agy.nav.open",
        bind: "return",
        enabled: () => singleKeyEnabled() && focusZone() === "list",
        run: () => {
          const s = sessions()[selectedIdx()];
          if (s)
            attachToSession(s.cascadeId);
        }
      },
      {
        id: "agy.nav.open-enter",
        bind: "enter",
        enabled: () => singleKeyEnabled() && focusZone() === "list",
        run: () => {
          const s = sessions()[selectedIdx()];
          if (s)
            attachToSession(s.cascadeId);
        }
      },
      {
        id: "agy.nav.new",
        bind: "n",
        enabled: singleKeyEnabled,
        run: () => startNewSessionMode()
      },
      {
        id: "agy.nav.model",
        bind: "m",
        enabled: singleKeyEnabled,
        run: () => void handlePickModel()
      },
      {
        id: "agy.nav.proceed",
        bind: "p",
        enabled: () => singleKeyEnabled() && Boolean(snapshot()?.canProceed && !snapshot()?.isBusy),
        run: () => void handleProceed()
      },
      {
        id: "agy.nav.stop",
        bind: "s",
        enabled: singleKeyEnabled,
        run: () => void handleStop()
      },
      {
        id: "agy.nav.delete",
        bind: "d",
        enabled: singleKeyEnabled,
        run: () => {
          const target = focusZone() === "list" ? sessions()[selectedIdx()] : null;
          handleDeleteSession(target);
        }
      },
      {
        id: "agy.nav.copy",
        bind: "c",
        enabled: singleKeyEnabled,
        run: () => {
          const target = focusZone() === "list" ? sessions()[selectedIdx()] : null;
          handleCopyAttach(target?.cascadeId);
        }
      },
      {
        id: "agy.nav.scope",
        bind: "f",
        enabled: singleKeyEnabled,
        run: () => {
          const dir = canonicalDir();
          const next = scope() === "cwd" ? "all" : "cwd";
          updatePrefs((d) => {
            d.filterModeByDir[dir] = next;
          });
        }
      },
      {
        id: "agy.nav.refresh",
        bind: "r",
        enabled: singleKeyEnabled,
        run: () => {
          loadStatus();
          loadSessions();
          loadMetadata();
        }
      },
      {
        id: "agy.nav.toggle-pane",
        bind: "tab",
        enabled: singleKeyEnabled,
        run: () => {
          if (!isWide()) {
            updatePane((d) => {
              d.showListOnNarrow = !d.showListOnNarrow;
            });
            setFocusZone(pane.showListOnNarrow ? "list" : "chat");
          } else {
            setFocusZone((z) => z === "list" ? "chat" : "list");
          }
        }
      },
      {
        id: "agy.nav.quit",
        bind: "q",
        enabled: singleKeyEnabled,
        run: () => context.ui.router.navigate({
          type: "home"
        })
      }
    ]
  }));
  const gwBannerText = () => {
    const st = gatewayStatus();
    if (!st)
      return "";
    if (!st.connected)
      return `agy acp unavailable: ${st.error || "unreachable"} \u2014 verify \`agy --version\` / \`agy acp --login\` then [r]`;
    if (!st.upstreamHealthy)
      return "agy acp disconnected \u2014 verify `agy --version` / `agy acp --login`";
    return "";
  };
  return (() => {
    var _el$ = _$createElement6("box"), _el$6 = _$createElement6("box"), _el$8 = _$createElement6("box"), _el$9 = _$createElement6("text"), _el$0 = _$createElement6("text");
    _$insertNode6(_el$, _el$6);
    _$insertNode6(_el$, _el$8);
    _$setProp6(_el$, "flexDirection", "column");
    _$setProp6(_el$, "width", "100%");
    _$setProp6(_el$, "height", "100%");
    _$insert6(_el$, _$createComponent6(Show6, {
      get when() {
        return gwBannerText();
      },
      get children() {
        var _el$2 = _$createElement6("box"), _el$3 = _$createElement6("text"), _el$4 = _$createElement6("text");
        _$insertNode6(_el$2, _el$3);
        _$insertNode6(_el$2, _el$4);
        _$setProp6(_el$2, "flexDirection", "row");
        _$setProp6(_el$2, "flexShrink", 0);
        _$setProp6(_el$2, "justifyContent", "space-between");
        _$setProp6(_el$2, "width", "100%");
        _$setProp6(_el$2, "paddingLeft", 1);
        _$setProp6(_el$2, "paddingRight", 1);
        _$insert6(_el$3, () => truncate(gwBannerText(), termWidth() - 12));
        _$insertNode6(_el$4, _$createTextNode6(`[r] Retry`));
        _$setProp6(_el$4, "onMouseDown", () => {
          loadStatus();
          loadSessions();
        });
        _$effect6((_p$) => {
          var _v$ = context.theme.background.feedback.warning.base, _v$2 = context.theme.text.feedback.warning.base, _v$3 = context.theme.text.action.primary.base;
          _v$ !== _p$.e && (_p$.e = _$setProp6(_el$2, "backgroundColor", _v$, _p$.e));
          _v$2 !== _p$.t && (_p$.t = _$setProp6(_el$3, "fg", _v$2, _p$.t));
          _v$3 !== _p$.a && (_p$.a = _$setProp6(_el$4, "fg", _v$3, _p$.a));
          return _p$;
        }, {
          e: undefined,
          t: undefined,
          a: undefined
        });
        return _el$2;
      }
    }), _el$6);
    _$setProp6(_el$6, "flexDirection", "row");
    _$setProp6(_el$6, "flexGrow", 1);
    _$setProp6(_el$6, "minHeight", 0);
    _$setProp6(_el$6, "width", "100%");
    _$insert6(_el$6, _$createComponent6(Show6, {
      get when() {
        return isWide() || pane.showListOnNarrow;
      },
      get children() {
        return _$createComponent6(SessionList, {
          sessions,
          loading: sessionsLoading,
          error: sessionsError,
          workspaceDir: canonicalDir,
          scope,
          searchQuery: () => pane.searchQuery,
          searchFocused,
          selectedIndex: selectedIdx,
          activeCascadeId,
          cachedModelBySession: () => pane.cachedModelBySession,
          width: listWidth,
          height: termHeight,
          focused: () => focusZone() === "list" || focusZone() === "search",
          onSelectIndex: (idx) => setSelectedIdx(idx),
          onOpenSession: (s) => attachToSession(s.cascadeId),
          onNewSession: startNewSessionMode,
          onDeleteSession: (s) => void handleDeleteSession(s),
          onCopyAttach: (s) => handleCopyAttach(s.cascadeId),
          onToggleScope: () => {
            const dir = canonicalDir();
            const next = scope() === "cwd" ? "all" : "cwd";
            updatePrefs((d) => {
              d.filterModeByDir[dir] = next;
            });
          },
          onSearchChange: (q) => updatePane((d) => {
            d.searchQuery = q;
          }),
          onSearchBlur: () => setFocusZone("list"),
          onFocusSearch: () => setFocusZone("search"),
          onRefresh: () => {
            loadStatus();
            loadSessions();
          }
        });
      }
    }), null);
    _$insert6(_el$6, _$createComponent6(Show6, {
      get when() {
        return isWide() || !pane.showListOnNarrow;
      },
      get children() {
        var _el$7 = _$createElement6("box");
        _$setProp6(_el$7, "flexDirection", "column");
        _$setProp6(_el$7, "flexGrow", 1);
        _$setProp6(_el$7, "minHeight", 0);
        _$setProp6(_el$7, "height", "100%");
        _$insert6(_el$7, _$createComponent6(ChatView, {
          snapshot,
          activeCascadeId,
          workspaceDir: canonicalDir,
          modelLabel: () => currentModelDisplay().label,
          isModelOverride: () => currentModelDisplay().isOverride,
          loading: chatLoading,
          error: chatError,
          scrollPaused: () => pane.scrollPaused,
          syntaxStyle,
          width: chatWidth,
          onScrollRef: (el) => {
            scrollboxRef = el;
          },
          onResumeFollow: () => {
            updatePane((d) => {
              d.scrollPaused = false;
            });
            scrollboxRef?.scrollBy(Number.MAX_SAFE_INTEGER);
          },
          onLoadMoreHistory: () => void handleLoadHistory(),
          onProceed: () => void handleProceed(),
          onStop: () => void handleStop(),
          onPickModel: () => void handlePickModel(),
          onCopyAttach: () => handleCopyAttach()
        }), null);
        _$insert6(_el$7, _$createComponent6(ApprovalOverlay, {
          interaction: pendingApproval,
          submitting: approvalSubmitting,
          error: approvalError,
          width: chatWidth,
          onSubmit: handleSubmitApproval,
          onDialogStateChange: setDialogOpen
        }), null);
        _$insert6(_el$7, _$createComponent6(Composer, {
          draft: currentDraft,
          focused: composerFocused,
          busy: () => Boolean(snapshot()?.isBusy),
          sending,
          hasActiveSession: () => Boolean(activeCascadeId()),
          slashCommands,
          width: chatWidth,
          onDraftChange: setCurrentDraft,
          onSubmit: handleComposerSubmit,
          onFocus: () => setFocusZone("composer"),
          onBlur: () => setFocusZone("chat")
        }), null);
        _$effect6((_$p) => _$setProp6(_el$7, "width", chatWidth(), _$p));
        return _el$7;
      }
    }), null);
    _$insertNode6(_el$8, _el$9);
    _$insertNode6(_el$8, _el$0);
    _$setProp6(_el$8, "flexDirection", "row");
    _$setProp6(_el$8, "flexShrink", 0);
    _$setProp6(_el$8, "justifyContent", "space-between");
    _$setProp6(_el$8, "width", "100%");
    _$setProp6(_el$8, "paddingLeft", 1);
    _$setProp6(_el$8, "paddingRight", 1);
    _$insert6(_el$9, () => truncate(`${shortDirName(canonicalDir())} \xB7 ${focusZone()} \xB7 ${isWide() ? "Ctrl+L list" : "Ctrl+L sessions/chat"} \xB7 i compose \xB7 Esc back`, Math.max(20, termWidth() - 24)));
    _$insert6(_el$0, (() => {
      var _c$ = _$memo5(() => !!gatewayStatus()?.connected);
      return () => _c$() ? `agy acp v${gatewayStatus()?.gatewayVersion || "?"} \xB7 ${gatewayStatus()?.summary.totalActive ?? 0}` : "agy offline";
    })());
    _$effect6((_p$) => {
      var _v$4 = context.theme.background.base, _v$5 = context.theme.background.raised.base, _v$6 = context.theme.text.faint, _v$7 = context.theme.text.faint;
      _v$4 !== _p$.e && (_p$.e = _$setProp6(_el$, "backgroundColor", _v$4, _p$.e));
      _v$5 !== _p$.t && (_p$.t = _$setProp6(_el$8, "backgroundColor", _v$5, _p$.t));
      _v$6 !== _p$.a && (_p$.a = _$setProp6(_el$9, "fg", _v$6, _p$.a));
      _v$7 !== _p$.o && (_p$.o = _$setProp6(_el$0, "fg", _v$7, _p$.o));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined
    });
    return _el$;
  })();
}

// src/ui/PendingActionSlot.tsx
import { effect as _$effect7 } from "@opentui/solid";
import { createTextNode as _$createTextNode7 } from "@opentui/solid";
import { insertNode as _$insertNode7 } from "@opentui/solid";
import { insert as _$insert7 } from "@opentui/solid";
import { setProp as _$setProp7 } from "@opentui/solid";
import { createElement as _$createElement7 } from "@opentui/solid";
import { createComponent as _$createComponent7 } from "@opentui/solid";
import { usePlugin as usePlugin7 } from "@opencode/plugin/tui";
import { Show as Show7, createEffect as createEffect6, createMemo as createMemo3, createSignal as createSignal5, onCleanup as onCleanup3, onMount as onMount3 } from "solid-js";
function summarizePending(state) {
  if (!state)
    return null;
  if (state.interaction) {
    const pi = state.interaction;
    const title = pi.title?.trim() || `${pi.type.replace(/_/g, " ")} approval`;
    const detail = pi.target?.trim() || pi.description?.trim() || "";
    const risk = [pi.riskLevel?.trim(), pi.riskReason?.trim()].filter(Boolean).join(" \xB7 ");
    return {
      headline: title,
      detail,
      risk
    };
  }
  if (state.proceedArtifactUri) {
    const name = state.proceedArtifactUri.split("/").filter(Boolean).pop() || "plan";
    return {
      headline: "Plan ready to proceed",
      detail: name,
      risk: ""
    };
  }
  return null;
}
function AgyPendingActionSlot(props) {
  const context = usePlugin7();
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default());
  const [pending, setPending] = createSignal5(null);
  const refresh = async (sid) => {
    if (!sid) {
      setPending(null);
      return;
    }
    try {
      const state = await rpc.pendingInteractionGet({
        sessionID: sid
      });
      if (props.sessionID !== sid)
        return;
      if (state.interaction || state.proceedArtifactUri) {
        setPending(state);
        context.data.session.form.invalidate(sid);
        context.data.session.form.sync(sid).catch(() => {});
      } else {
        setPending(null);
      }
    } catch {}
  };
  createEffect6(() => {
    const sid = props.sessionID;
    refresh(sid);
  });
  onMount3(() => {
    const matchesLoc = (loc) => {
      const here = context.location?.directory;
      return !here || !loc?.directory || loc.directory === here;
    };
    const unsubPending = rpc.on("approval.pending", (event) => {
      if (!matchesLoc(event.location))
        return;
      const data = event.data;
      const curSid = props.sessionID;
      const curCid = pending()?.cascadeId;
      if (data.sessionID === curSid || curCid && data.cascadeId === curCid) {
        setPending({
          sessionID: curSid,
          cascadeId: data.cascadeId,
          ...data.interaction ? {
            interaction: data.interaction
          } : {},
          ...data.proceedArtifactUri ? {
            proceedArtifactUri: data.proceedArtifactUri
          } : {}
        });
      }
    });
    const unsubCleared = rpc.on("approval.cleared", (event) => {
      if (!matchesLoc(event.location))
        return;
      const data = event.data;
      const curSid = props.sessionID;
      const curCid = pending()?.cascadeId;
      if (data.sessionID === curSid || curCid && data.cascadeId === curCid) {
        setPending(null);
      }
    });
    const unsubForm = context.data.listen(({
      details: event
    }) => {
      const sid = props.sessionID;
      if (!sid)
        return;
      if (event.type === "form.created" && event.data?.form?.sessionID === sid) {
        refresh(sid);
      } else if ((event.type === "form.replied" || event.type === "form.cancelled") && event.data?.sessionID === sid) {
        setPending(null);
      }
    });
    onCleanup3(() => {
      unsubPending();
      unsubCleared();
      unsubForm();
    });
  });
  const bannerInfo = createMemo3(() => {
    const fromAgy = summarizePending(pending());
    if (fromAgy)
      return fromAgy;
    if (context.ui.model.current()?.providerID === "agy") {
      const forms = context.data.session.form.list(props.sessionID);
      const first = forms?.[0];
      if (first) {
        const firstField = first.fields?.[0];
        return {
          headline: firstField?.title || first.title || "Approval required",
          detail: firstField?.description?.split(`
`)[0] || "",
          risk: ""
        };
      }
    }
    return null;
  });
  return _$createComponent7(Show7, {
    get when() {
      return bannerInfo();
    },
    children: (info) => (() => {
      var _el$ = _$createElement7("box"), _el$2 = _$createElement7("text"), _el$3 = _$createElement7("text");
      _$insertNode7(_el$, _el$2);
      _$insertNode7(_el$, _el$3);
      _$setProp7(_el$, "flexDirection", "row");
      _$setProp7(_el$, "justifyContent", "space-between");
      _$setProp7(_el$, "gap", 1);
      _$setProp7(_el$, "width", "100%");
      _$setProp7(_el$, "paddingLeft", 1);
      _$setProp7(_el$, "paddingRight", 1);
      _$setProp7(_el$, "border", true);
      _$setProp7(_el$, "onMouseDown", () => props.onOpenApproval(props.sessionID));
      _$setProp7(_el$2, "wrapMode", "none");
      _$insert7(_el$2, () => truncate(`\u2691 agy waiting: ${info().headline}${info().risk ? ` [${info().risk}]` : ""}${info().detail ? ` \u2014 ${info().detail}` : ""}`, 92));
      _$insertNode7(_el$3, _$createTextNode7(`[click or /agy-approve]`));
      _$setProp7(_el$3, "flexShrink", 0);
      _$setProp7(_el$3, "wrapMode", "none");
      _$effect7((_p$) => {
        var _v$ = context.theme.text.feedback.warning.base, _v$2 = context.theme.background.feedback.warning.base, _v$3 = context.theme.text.feedback.warning.base, _v$4 = context.theme.text.action.primary.base;
        _v$ !== _p$.e && (_p$.e = _$setProp7(_el$, "borderColor", _v$, _p$.e));
        _v$2 !== _p$.t && (_p$.t = _$setProp7(_el$, "backgroundColor", _v$2, _p$.t));
        _v$3 !== _p$.a && (_p$.a = _$setProp7(_el$2, "fg", _v$3, _p$.a));
        _v$4 !== _p$.o && (_p$.o = _$setProp7(_el$3, "fg", _v$4, _p$.o));
        return _p$;
      }, {
        e: undefined,
        t: undefined,
        a: undefined,
        o: undefined
      });
      return _el$;
    })()
  });
}

// src/ui/TrafficPane.tsx
import { use as _$use4 } from "@opentui/solid";
import { createComponent as _$createComponent8 } from "@opentui/solid";
import { effect as _$effect8 } from "@opentui/solid";
import { createTextNode as _$createTextNode8 } from "@opentui/solid";
import { insertNode as _$insertNode8 } from "@opentui/solid";
import { memo as _$memo6 } from "@opentui/solid";
import { insert as _$insert8 } from "@opentui/solid";
import { setProp as _$setProp8 } from "@opentui/solid";
import { createElement as _$createElement8 } from "@opentui/solid";
import { usePlugin as usePlugin8 } from "@opencode/plugin/tui";
import { For as For5, Show as Show8, createEffect as createEffect7, createMemo as createMemo4, createSignal as createSignal6, onCleanup as onCleanup4, onMount as onMount4 } from "solid-js";
var SUBSCRIBE_HEARTBEAT_MS = 25000;
var MAX_CLIENT_ENTRIES = 300;
var WIDE_PANEL_BREAKPOINT = 100;
function formatClock(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()))
    return iso.slice(11, 19) || "--:--:--";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0)
    return "0B";
  if (bytes >= 1048576)
    return `${(bytes / 1048576).toFixed(1)}MB`;
  if (bytes >= 1024)
    return `${(bytes / 1024).toFixed(1)}KB`;
  return `${bytes}B`;
}
function directionBadge(entry) {
  if (entry.layer === "acp") {
    if (entry.direction === "out")
      return "\u2192 acp";
    if (entry.direction === "in")
      return "\u2190 acp";
    return "\u2022 acp";
  }
  if (entry.direction === "in")
    return "\u2190 oc ";
  if (entry.direction === "out")
    return "\u2192 oc ";
  return "\u2022 sdk";
}
function formatRawPayload(payload, pretty) {
  if (!payload)
    return "(empty payload)";
  try {
    const parsed = JSON.parse(payload);
    return pretty ? JSON.stringify(parsed, null, 2) : JSON.stringify(parsed);
  } catch {
    return payload;
  }
}
function TrafficPane(props) {
  const context = usePlugin8();
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default());
  const clientId = `agy-traffic-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const [scope, setScope] = createSignal6("session");
  const [layer, setLayer] = createSignal6("all");
  const [includeNoise, setIncludeNoise] = createSignal6(false);
  const [prettyJson, setPrettyJson] = createSignal6(true);
  const [showHeaders, setShowHeaders] = createSignal6(false);
  const [autoFollow, setAutoFollow] = createSignal6(true);
  const [subFocus, setSubFocus] = createSignal6("list");
  const [entries, setEntries] = createSignal6([]);
  const [boundCascadeId, setBoundCascadeId] = createSignal6("");
  const [totalBuffered, setTotalBuffered] = createSignal6(0);
  const [selectedSeq, setSelectedSeq] = createSignal6(null);
  const [loading, setLoading] = createSignal6(false);
  const [error, setError] = createSignal6("");
  let listScrollRef;
  let rawScrollRef;
  let lastAppliedPresetVersion = -1;
  let loadSeq = 0;
  const isWide = () => props.panel.width >= WIDE_PANEL_BREAKPOINT;
  const listWidth = () => isWide() ? Math.min(54, Math.max(34, Math.floor(props.panel.width * 0.38))) : props.panel.width;
  const selectedEntry = createMemo4(() => {
    const list = entries();
    if (list.length === 0)
      return;
    const target = selectedSeq();
    if (target !== null) {
      const found = list.find((e) => e.seq === target);
      if (found)
        return found;
    }
    return list[list.length - 1];
  });
  const selectedIndex = createMemo4(() => {
    const list = entries();
    const current = selectedEntry();
    if (!current)
      return -1;
    return list.findIndex((e) => e.seq === current.seq);
  });
  const formattedPayload = createMemo4(() => {
    const cur = selectedEntry();
    if (!cur)
      return "";
    return formatRawPayload(cur.payload, prettyJson());
  });
  const matchesCurrentFilter = (entry) => {
    if (!includeNoise() && entry.isNoise)
      return false;
    const activeLayer = layer();
    if (activeLayer !== "all" && entry.layer !== activeLayer)
      return false;
    if (scope() === "session") {
      const sid = props.panel.sessionID;
      const cid = boundCascadeId();
      const matchSession = Boolean(sid && entry.sessionID === sid);
      const matchCascade = Boolean(cid && entry.cascadeId === cid);
      if (!matchSession && !matchCascade)
        return false;
    }
    return true;
  };
  const entryColor = (entry) => {
    if (entry.isError)
      return context.theme.text.feedback.error.base;
    if (entry.isNoise)
      return context.theme.text.faint;
    if (entry.layer === "acp") {
      if (entry.direction === "out")
        return context.theme.text.action.primary.base;
      if (entry.direction === "in")
        return context.theme.text.feedback.success.base;
      return context.theme.text.muted;
    }
    if (entry.direction === "in")
      return context.theme.text.feedback.warning.base;
    if (entry.direction === "out")
      return context.theme.text.feedback.info.base;
    return context.theme.text.muted;
  };
  const scrollListToBottom = () => {
    queueMicrotask(() => {
      listScrollRef?.scrollBy(Number.MAX_SAFE_INTEGER);
    });
  };
  const loadEntries = async () => {
    const ticket = ++loadSeq;
    setLoading(true);
    setError("");
    try {
      const currentScope = scope();
      const sid = props.panel.sessionID;
      const res = await rpc.trafficList({
        ...currentScope === "session" && sid ? {
          sessionID: sid
        } : {},
        includeNoise: includeNoise(),
        layer: layer(),
        limit: MAX_CLIENT_ENTRIES
      });
      if (ticket !== loadSeq)
        return;
      if (currentScope === "session") {
        setBoundCascadeId(res.boundCascadeId ?? "");
      }
      setTotalBuffered(res.totalBuffered);
      setEntries(res.entries);
      if (res.entries.length === 0) {
        setSelectedSeq(null);
      } else if (autoFollow()) {
        setSelectedSeq(res.entries[res.entries.length - 1].seq);
        scrollListToBottom();
      } else {
        const cur = selectedSeq();
        if (cur === null || !res.entries.some((e) => e.seq === cur)) {
          setSelectedSeq(res.entries[res.entries.length - 1].seq);
        }
      }
    } catch (err) {
      if (ticket !== loadSeq)
        return;
      setError(formatRpcError(err));
    } finally {
      if (ticket === loadSeq)
        setLoading(false);
    }
  };
  createEffect7(() => {
    const p = props.preset();
    if (p.version === lastAppliedPresetVersion)
      return;
    lastAppliedPresetVersion = p.version;
    if (p.scope)
      setScope(p.scope);
    if (p.layer)
      setLayer(p.layer);
    if (typeof p.includeNoise === "boolean")
      setIncludeNoise(p.includeNoise);
  });
  createEffect7(() => {
    props.panel.sessionID;
    scope();
    layer();
    includeNoise();
    loadEntries();
  });
  const moveSelection = (delta) => {
    const list = entries();
    if (list.length === 0)
      return;
    const curIdx = selectedIndex();
    const base = curIdx < 0 ? list.length - 1 : curIdx;
    const nextIdx = Math.max(0, Math.min(list.length - 1, base + delta));
    const next = list[nextIdx];
    if (!next)
      return;
    setSelectedSeq(next.seq);
    setAutoFollow(nextIdx === list.length - 1);
    rawScrollRef?.scrollTo(0);
  };
  const jumpLatest = () => {
    const list = entries();
    setAutoFollow(true);
    if (list.length > 0) {
      setSelectedSeq(list[list.length - 1].seq);
      rawScrollRef?.scrollTo(0);
    }
    scrollListToBottom();
  };
  const handleClear = async () => {
    try {
      const sid = props.panel.sessionID;
      const isSession = scope() === "session";
      await rpc.trafficClear(isSession && sid ? {
        sessionID: sid
      } : {});
      setEntries([]);
      setSelectedSeq(null);
      context.ui.toast.show({
        title: "Antigravity traffic",
        message: isSession ? "Cleared session traffic" : "Cleared all buffered traffic",
        variant: "info",
        duration: 2000
      });
    } catch (err) {
      context.ui.toast.show({
        title: "Antigravity traffic",
        message: formatRpcError(err),
        variant: "error"
      });
    }
  };
  const handleCopy = async () => {
    const cur = selectedEntry();
    if (!cur)
      return;
    const text = formatRawPayload(cur.payload, prettyJson());
    const ok = await copyToClipboard(text);
    context.ui.toast.show({
      title: "Antigravity traffic",
      message: ok ? `Copied #${cur.seq} raw payload (${formatBytes(cur.bytes)})` : "Clipboard copy failed",
      variant: ok ? "success" : "warning",
      duration: 2200
    });
  };
  const cycleLayer = () => {
    setLayer((cur) => cur === "all" ? "acp" : cur === "acp" ? "aisdk" : "all");
  };
  onMount4(() => {
    rpc.trafficSubscribe({
      clientId
    }).catch(() => {});
    const hb = setInterval(() => {
      rpc.trafficSubscribe({
        clientId
      }).catch(() => {});
    }, SUBSCRIBE_HEARTBEAT_MS);
    hb.unref?.();
    const unsubEntry = rpc.on("traffic.entry", (event) => {
      const here = context.location?.directory;
      if (here && event.location?.directory && event.location.directory !== here)
        return;
      const incoming = event.data?.entry;
      if (!incoming)
        return;
      if (incoming.sessionID && incoming.sessionID === props.panel.sessionID && incoming.cascadeId) {
        if (boundCascadeId() !== incoming.cascadeId) {
          setBoundCascadeId(incoming.cascadeId);
        }
      }
      setTotalBuffered((n) => Math.min(MAX_CLIENT_ENTRIES, n + 1));
      if (!matchesCurrentFilter(incoming))
        return;
      setEntries((prev) => {
        if (prev.some((e) => e.seq === incoming.seq))
          return prev;
        const next = [...prev, incoming];
        return next.length > MAX_CLIENT_ENTRIES ? next.slice(next.length - MAX_CLIENT_ENTRIES) : next;
      });
      if (autoFollow()) {
        setSelectedSeq(incoming.seq);
        rawScrollRef?.scrollTo(0);
        scrollListToBottom();
      }
    });
    const unsubCleared = rpc.on("traffic.cleared", (event) => {
      const here = context.location?.directory;
      if (here && event.location?.directory && event.location.directory !== here)
        return;
      const payload = event.data || {};
      const sid = props.panel.sessionID;
      const cid = boundCascadeId();
      if (!payload.sessionID && !payload.cascadeId) {
        setEntries([]);
        setSelectedSeq(null);
        setTotalBuffered(0);
        return;
      }
      if (scope() === "all" || payload.sessionID && payload.sessionID === sid || payload.cascadeId && payload.cascadeId === cid) {
        loadEntries();
      }
    });
    const unsubBound = rpc.on("session.bound", (event) => {
      const here = context.location?.directory;
      if (here && event.location?.directory && event.location.directory !== here)
        return;
      const data = event.data;
      if (data.sessionID === props.panel.sessionID && data.cascadeId && data.cascadeId !== boundCascadeId()) {
        setBoundCascadeId(data.cascadeId);
        if (scope() === "session")
          loadEntries();
      }
    });
    onCleanup4(() => {
      clearInterval(hb);
      unsubEntry();
      unsubCleared();
      unsubBound();
      rpc.trafficUnsubscribe({
        clientId
      }).catch(() => {});
    });
  });
  context.keymap.layer(() => ({
    mode: "global",
    priority: 25,
    enabled: () => props.panel.focused,
    commands: [{
      id: "agy.traffic.down",
      bind: "j",
      run: () => {
        if (subFocus() === "raw")
          rawScrollRef?.scrollBy(4);
        else
          moveSelection(1);
      }
    }, {
      id: "agy.traffic.down.arrow",
      bind: "down",
      run: () => {
        if (subFocus() === "raw")
          rawScrollRef?.scrollBy(4);
        else
          moveSelection(1);
      }
    }, {
      id: "agy.traffic.up",
      bind: "k",
      run: () => {
        if (subFocus() === "raw")
          rawScrollRef?.scrollBy(-4);
        else
          moveSelection(-1);
      }
    }, {
      id: "agy.traffic.up.arrow",
      bind: "up",
      run: () => {
        if (subFocus() === "raw")
          rawScrollRef?.scrollBy(-4);
        else
          moveSelection(-1);
      }
    }, {
      id: "agy.traffic.raw.down",
      bind: "shift+j",
      run: () => rawScrollRef?.scrollBy(8)
    }, {
      id: "agy.traffic.raw.up",
      bind: "shift+k",
      run: () => rawScrollRef?.scrollBy(-8)
    }, {
      id: "agy.traffic.pgdn",
      bind: "pagedown",
      run: () => {
        if (subFocus() === "list")
          listScrollRef?.scrollBy(1, "viewport");
        else
          rawScrollRef?.scrollBy(1, "viewport");
      }
    }, {
      id: "agy.traffic.pgup",
      bind: "pageup",
      run: () => {
        if (subFocus() === "list")
          listScrollRef?.scrollBy(-1, "viewport");
        else
          rawScrollRef?.scrollBy(-1, "viewport");
      }
    }, {
      id: "agy.traffic.top",
      bind: "g",
      run: () => {
        if (subFocus() === "raw") {
          rawScrollRef?.scrollTo(0);
        } else {
          const list = entries();
          if (list.length > 0) {
            setAutoFollow(false);
            setSelectedSeq(list[0].seq);
            listScrollRef?.scrollTo(0);
            rawScrollRef?.scrollTo(0);
          }
        }
      }
    }, {
      id: "agy.traffic.bottom",
      bind: "shift+g",
      run: () => {
        if (subFocus() === "raw") {
          rawScrollRef?.scrollBy(Number.MAX_SAFE_INTEGER);
        } else {
          jumpLatest();
        }
      }
    }, {
      id: "agy.traffic.switch-pane",
      bind: "tab",
      run: () => setSubFocus((z) => z === "list" ? "raw" : "list")
    }, {
      id: "agy.traffic.scope",
      bind: "a",
      run: () => setScope((s) => s === "session" ? "all" : "session")
    }, {
      id: "agy.traffic.layer",
      bind: "l",
      run: () => cycleLayer()
    }, {
      id: "agy.traffic.noise",
      bind: "n",
      run: () => setIncludeNoise((v) => !v)
    }, {
      id: "agy.traffic.format",
      bind: "r",
      run: () => setPrettyJson((v) => !v)
    }, {
      id: "agy.traffic.headers",
      bind: "h",
      run: () => setShowHeaders((v) => !v)
    }, {
      id: "agy.traffic.copy",
      bind: "y",
      run: () => void handleCopy()
    }, {
      id: "agy.traffic.clear",
      bind: "c",
      run: () => void handleClear()
    }, {
      id: "agy.traffic.fullscreen",
      bind: "f",
      run: () => props.panel.toggleFullscreen()
    }, {
      id: "agy.traffic.close",
      bind: "escape",
      run: () => props.panel.close()
    }]
  }));
  const headerTitle = () => {
    if (scope() === "all")
      return "agy traffic \xB7 all";
    const cid = boundCascadeId();
    return cid ? `agy traffic \xB7 ${cid.slice(0, 8)}` : "agy traffic \xB7 session";
  };
  const rawMetaLine = () => {
    const cur = selectedEntry();
    if (!cur)
      return "";
    const parts = [`#${cur.seq}`, directionBadge(cur).trim(), cur.kind];
    if (cur.method)
      parts.push(cur.method);
    parts.push(cur.target);
    if (typeof cur.status === "number")
      parts.push(`${cur.status}`);
    if (typeof cur.durationMs === "number")
      parts.push(`${cur.durationMs}ms`);
    parts.push(formatBytes(cur.bytes));
    if (cur.truncated)
      parts.push("TRUNCATED");
    return parts.join(" \xB7 ");
  };
  const rawIdLine = () => {
    const cur = selectedEntry();
    if (!cur)
      return "";
    const parts = [formatClock(cur.timestamp)];
    if (cur.cascadeId)
      parts.push(`cas:${cur.cascadeId.slice(0, 8)}`);
    if (cur.sessionID)
      parts.push(`ses:${cur.sessionID.slice(0, 12)}`);
    if (cur.isNoise)
      parts.push("noise");
    return parts.join(" \xB7 ");
  };
  const headerEntries = createMemo4(() => {
    const cur = selectedEntry();
    if (!cur?.headers)
      return [];
    return Object.entries(cur.headers);
  });
  return (() => {
    var _el$ = _$createElement8("box"), _el$2 = _$createElement8("box"), _el$3 = _$createElement8("box"), _el$4 = _$createElement8("text"), _el$5 = _$createElement8("box"), _el$6 = _$createElement8("text"), _el$7 = _$createElement8("text"), _el$8 = _$createElement8("text"), _el$0 = _$createElement8("box"), _el$1 = _$createElement8("box"), _el$10 = _$createElement8("text"), _el$11 = _$createElement8("text"), _el$12 = _$createElement8("text"), _el$13 = _$createElement8("box"), _el$14 = _$createElement8("text"), _el$15 = _$createElement8("text"), _el$17 = _$createElement8("box"), _el$18 = _$createElement8("box"), _el$22 = _$createElement8("box"), _el$23 = _$createElement8("box"), _el$24 = _$createElement8("text");
    _$insertNode8(_el$, _el$2);
    _$insertNode8(_el$, _el$17);
    _$insertNode8(_el$, _el$23);
    _$setProp8(_el$, "flexDirection", "column");
    _$setProp8(_el$, "width", "100%");
    _$setProp8(_el$, "height", "100%");
    _$setProp8(_el$, "onMouseDown", () => props.panel.focus());
    _$insertNode8(_el$2, _el$3);
    _$insertNode8(_el$2, _el$0);
    _$setProp8(_el$2, "flexDirection", "column");
    _$setProp8(_el$2, "flexShrink", 0);
    _$setProp8(_el$2, "width", "100%");
    _$setProp8(_el$2, "paddingLeft", 1);
    _$setProp8(_el$2, "paddingRight", 1);
    _$setProp8(_el$2, "border", true);
    _$insertNode8(_el$3, _el$4);
    _$insertNode8(_el$3, _el$5);
    _$setProp8(_el$3, "flexDirection", "row");
    _$setProp8(_el$3, "justifyContent", "space-between");
    _$setProp8(_el$3, "width", "100%");
    _$setProp8(_el$4, "wrapMode", "none");
    _$insert8(_el$4, () => truncate(headerTitle(), Math.max(16, props.panel.width - 20)));
    _$insertNode8(_el$5, _el$6);
    _$insertNode8(_el$5, _el$7);
    _$insertNode8(_el$5, _el$8);
    _$setProp8(_el$5, "flexDirection", "row");
    _$setProp8(_el$5, "gap", 1);
    _$setProp8(_el$5, "flexShrink", 0);
    _$setProp8(_el$6, "wrapMode", "none");
    _$setProp8(_el$6, "onMouseDown", () => jumpLatest());
    _$insert8(_el$6, () => autoFollow() ? "[LIVE]" : "[PAUSED]");
    _$setProp8(_el$7, "wrapMode", "none");
    _$insert8(_el$7, () => `${entries().length}/${totalBuffered()}`);
    _$insertNode8(_el$8, _$createTextNode8(`[x]`));
    _$setProp8(_el$8, "wrapMode", "none");
    _$setProp8(_el$8, "onMouseDown", () => props.panel.close());
    _$insertNode8(_el$0, _el$1);
    _$insertNode8(_el$0, _el$13);
    _$setProp8(_el$0, "flexDirection", "row");
    _$setProp8(_el$0, "justifyContent", "space-between");
    _$setProp8(_el$0, "width", "100%");
    _$insertNode8(_el$1, _el$10);
    _$insertNode8(_el$1, _el$11);
    _$insertNode8(_el$1, _el$12);
    _$setProp8(_el$1, "flexDirection", "row");
    _$setProp8(_el$1, "gap", 1);
    _$setProp8(_el$1, "flexShrink", 1);
    _$setProp8(_el$10, "wrapMode", "none");
    _$setProp8(_el$10, "onMouseDown", () => setScope((s) => s === "session" ? "all" : "session"));
    _$insert8(_el$10, () => `[a] ${scope() === "session" ? "ses" : "all"}`);
    _$setProp8(_el$11, "wrapMode", "none");
    _$setProp8(_el$11, "onMouseDown", () => cycleLayer());
    _$insert8(_el$11, () => `[l] ${layer()}`);
    _$setProp8(_el$12, "wrapMode", "none");
    _$setProp8(_el$12, "onMouseDown", () => setIncludeNoise((v) => !v));
    _$insert8(_el$12, () => `[n] noise:${includeNoise() ? "on" : "off"}`);
    _$insertNode8(_el$13, _el$14);
    _$insertNode8(_el$13, _el$15);
    _$setProp8(_el$13, "flexDirection", "row");
    _$setProp8(_el$13, "gap", 1);
    _$setProp8(_el$13, "flexShrink", 0);
    _$setProp8(_el$14, "wrapMode", "none");
    _$setProp8(_el$14, "onMouseDown", () => props.panel.toggleFullscreen());
    _$insert8(_el$14, () => props.panel.presentation === "fullscreen" ? "[f] pane" : "[f] full");
    _$insertNode8(_el$15, _$createTextNode8(`[c] clr`));
    _$setProp8(_el$15, "wrapMode", "none");
    _$setProp8(_el$15, "onMouseDown", () => void handleClear());
    _$insertNode8(_el$17, _el$18);
    _$insertNode8(_el$17, _el$22);
    _$setProp8(_el$17, "flexGrow", 1);
    _$setProp8(_el$17, "minHeight", 0);
    _$setProp8(_el$17, "width", "100%");
    _$setProp8(_el$18, "flexDirection", "column");
    _$setProp8(_el$18, "minHeight", 6);
    _$setProp8(_el$18, "flexShrink", 0);
    _$setProp8(_el$18, "border", true);
    _$setProp8(_el$18, "onMouseDown", () => {
      props.panel.focus();
      setSubFocus("list");
    });
    _$insert8(_el$18, _$createComponent8(Show8, {
      get when() {
        return error();
      },
      get children() {
        var _el$19 = _$createElement8("box"), _el$20 = _$createElement8("text");
        _$insertNode8(_el$19, _el$20);
        _$setProp8(_el$19, "paddingLeft", 1);
        _$setProp8(_el$19, "paddingRight", 1);
        _$insert8(_el$20, () => truncate(error(), Math.max(16, listWidth() - 4)));
        _$effect8((_$p) => _$setProp8(_el$20, "fg", context.theme.text.feedback.error.base, _$p));
        return _el$19;
      }
    }), null);
    _$insert8(_el$18, _$createComponent8(Show8, {
      get when() {
        return entries().length > 0;
      },
      get fallback() {
        return (() => {
          var _el$25 = _$createElement8("box"), _el$26 = _$createElement8("text"), _el$27 = _$createElement8("text");
          _$insertNode8(_el$25, _el$26);
          _$insertNode8(_el$25, _el$27);
          _$setProp8(_el$25, "flexDirection", "column");
          _$setProp8(_el$25, "padding", 1);
          _$setProp8(_el$25, "gap", 1);
          _$setProp8(_el$25, "flexGrow", 1);
          _$insert8(_el$26, () => loading() ? "Loading traffic\u2026" : "No raw traffic captured yet.");
          _$insert8(_el$27, () => scope() === "session" ? "Prompt agy in this session, or press [a] all / [n] noise." : "Send a prompt on any agy/* session, or press [n] noise.");
          _$effect8((_p$) => {
            var _v$21 = context.theme.text.muted, _v$22 = context.theme.text.faint;
            _v$21 !== _p$.e && (_p$.e = _$setProp8(_el$26, "fg", _v$21, _p$.e));
            _v$22 !== _p$.t && (_p$.t = _$setProp8(_el$27, "fg", _v$22, _p$.t));
            return _p$;
          }, {
            e: undefined,
            t: undefined
          });
          return _el$25;
        })();
      },
      get children() {
        var _el$21 = _$createElement8("scrollbox");
        var _ref$ = listScrollRef;
        typeof _ref$ === "function" ? _$use4(_ref$, _el$21) : listScrollRef = _el$21;
        _$setProp8(_el$21, "width", "100%");
        _$setProp8(_el$21, "flexGrow", 1);
        _$setProp8(_el$21, "minHeight", 0);
        _$insert8(_el$21, _$createComponent8(For5, {
          get each() {
            return entries();
          },
          children: (entry) => {
            const isSel = () => selectedEntry()?.seq === entry.seq;
            const rowWidth = () => Math.max(20, (isWide() ? listWidth() : props.panel.width) - 4);
            const headline = () => {
              const marker = isSel() ? "\u25B8" : " ";
              const badge = directionBadge(entry);
              const time = formatClock(entry.timestamp);
              const prefix = `${marker}#${entry.seq} ${time} ${badge} `;
              return truncate(`${prefix}${entry.summary}`, rowWidth());
            };
            return (() => {
              var _el$28 = _$createElement8("box"), _el$29 = _$createElement8("text");
              _$insertNode8(_el$28, _el$29);
              _$setProp8(_el$28, "flexDirection", "column");
              _$setProp8(_el$28, "width", "100%");
              _$setProp8(_el$28, "paddingLeft", 1);
              _$setProp8(_el$28, "paddingRight", 1);
              _$setProp8(_el$28, "onMouseDown", () => {
                props.panel.focus();
                setSubFocus("list");
                setSelectedSeq(entry.seq);
                const list = entries();
                setAutoFollow(list.length > 0 && list[list.length - 1]?.seq === entry.seq);
                rawScrollRef?.scrollTo(0);
              });
              _$setProp8(_el$29, "wrapMode", "none");
              _$insert8(_el$29, headline);
              _$effect8((_p$) => {
                var _v$23 = isSel() ? context.theme.background.raised.high : undefined, _v$24 = entryColor(entry);
                _v$23 !== _p$.e && (_p$.e = _$setProp8(_el$28, "backgroundColor", _v$23, _p$.e));
                _v$24 !== _p$.t && (_p$.t = _$setProp8(_el$29, "fg", _v$24, _p$.t));
                return _p$;
              }, {
                e: undefined,
                t: undefined
              });
              return _el$28;
            })();
          }
        }));
        return _el$21;
      }
    }), null);
    _$setProp8(_el$22, "flexDirection", "column");
    _$setProp8(_el$22, "flexGrow", 1);
    _$setProp8(_el$22, "minHeight", 6);
    _$setProp8(_el$22, "border", true);
    _$setProp8(_el$22, "onMouseDown", () => {
      props.panel.focus();
      setSubFocus("raw");
    });
    _$insert8(_el$22, _$createComponent8(Show8, {
      get when() {
        return selectedEntry();
      },
      get fallback() {
        return (() => {
          var _el$30 = _$createElement8("box"), _el$31 = _$createElement8("text");
          _$insertNode8(_el$30, _el$31);
          _$setProp8(_el$30, "padding", 1);
          _$setProp8(_el$30, "flexGrow", 1);
          _$insertNode8(_el$31, _$createTextNode8(`Select an entry to inspect its raw payload.`));
          _$effect8((_$p) => _$setProp8(_el$31, "fg", context.theme.text.faint, _$p));
          return _el$30;
        })();
      },
      children: (cur) => [(() => {
        var _el$33 = _$createElement8("box"), _el$34 = _$createElement8("box"), _el$35 = _$createElement8("text"), _el$36 = _$createElement8("box"), _el$38 = _$createElement8("text"), _el$39 = _$createElement8("text"), _el$41 = _$createElement8("text");
        _$insertNode8(_el$33, _el$34);
        _$insertNode8(_el$33, _el$41);
        _$setProp8(_el$33, "flexDirection", "column");
        _$setProp8(_el$33, "flexShrink", 0);
        _$setProp8(_el$33, "width", "100%");
        _$setProp8(_el$33, "paddingLeft", 1);
        _$setProp8(_el$33, "paddingRight", 1);
        _$insertNode8(_el$34, _el$35);
        _$insertNode8(_el$34, _el$36);
        _$setProp8(_el$34, "flexDirection", "row");
        _$setProp8(_el$34, "justifyContent", "space-between");
        _$setProp8(_el$34, "gap", 1);
        _$setProp8(_el$34, "width", "100%");
        _$setProp8(_el$35, "wrapMode", "none");
        _$insert8(_el$35, () => truncate(rawMetaLine(), Math.max(12, (isWide() ? props.panel.width - listWidth() : props.panel.width) - 30)));
        _$insertNode8(_el$36, _el$38);
        _$insertNode8(_el$36, _el$39);
        _$setProp8(_el$36, "flexDirection", "row");
        _$setProp8(_el$36, "gap", 1);
        _$setProp8(_el$36, "flexShrink", 0);
        _$insert8(_el$36, _$createComponent8(Show8, {
          get when() {
            return headerEntries().length > 0;
          },
          get children() {
            var _el$37 = _$createElement8("text");
            _$setProp8(_el$37, "wrapMode", "none");
            _$setProp8(_el$37, "onMouseDown", () => setShowHeaders((v) => !v));
            _$insert8(_el$37, () => `[h] hdr(${headerEntries().length})`);
            _$effect8((_$p) => _$setProp8(_el$37, "fg", showHeaders() ? context.theme.text.feedback.info.base : context.theme.text.faint, _$p));
            return _el$37;
          }
        }), _el$38);
        _$setProp8(_el$38, "wrapMode", "none");
        _$setProp8(_el$38, "onMouseDown", () => setPrettyJson((v) => !v));
        _$insert8(_el$38, () => prettyJson() ? "[r] pretty" : "[r] raw");
        _$insertNode8(_el$39, _$createTextNode8(`[y] copy`));
        _$setProp8(_el$39, "wrapMode", "none");
        _$setProp8(_el$39, "onMouseDown", () => void handleCopy());
        _$setProp8(_el$41, "wrapMode", "none");
        _$insert8(_el$41, () => truncate(rawIdLine(), Math.max(16, (isWide() ? props.panel.width - listWidth() : props.panel.width) - 4)));
        _$effect8((_p$) => {
          var _v$25 = context.theme.background.raised.base, _v$26 = entryColor(cur()), _v$27 = context.theme.text.muted, _v$28 = context.theme.text.action.primary.base, _v$29 = context.theme.text.faint;
          _v$25 !== _p$.e && (_p$.e = _$setProp8(_el$33, "backgroundColor", _v$25, _p$.e));
          _v$26 !== _p$.t && (_p$.t = _$setProp8(_el$35, "fg", _v$26, _p$.t));
          _v$27 !== _p$.a && (_p$.a = _$setProp8(_el$38, "fg", _v$27, _p$.a));
          _v$28 !== _p$.o && (_p$.o = _$setProp8(_el$39, "fg", _v$28, _p$.o));
          _v$29 !== _p$.i && (_p$.i = _$setProp8(_el$41, "fg", _v$29, _p$.i));
          return _p$;
        }, {
          e: undefined,
          t: undefined,
          a: undefined,
          o: undefined,
          i: undefined
        });
        return _el$33;
      })(), (() => {
        var _el$42 = _$createElement8("scrollbox"), _el$46 = _$createElement8("text");
        _$insertNode8(_el$42, _el$46);
        var _ref$2 = rawScrollRef;
        typeof _ref$2 === "function" ? _$use4(_ref$2, _el$42) : rawScrollRef = _el$42;
        _$setProp8(_el$42, "width", "100%");
        _$setProp8(_el$42, "flexGrow", 1);
        _$setProp8(_el$42, "minHeight", 0);
        _$setProp8(_el$42, "paddingLeft", 1);
        _$setProp8(_el$42, "paddingRight", 1);
        _$insert8(_el$42, _$createComponent8(Show8, {
          get when() {
            return _$memo6(() => !!showHeaders())() && headerEntries().length > 0;
          },
          get children() {
            var _el$43 = _$createElement8("box"), _el$44 = _$createElement8("text");
            _$insertNode8(_el$43, _el$44);
            _$setProp8(_el$43, "flexDirection", "column");
            _$setProp8(_el$43, "marginBottom", 1);
            _$insertNode8(_el$44, _$createTextNode8(`Headers:`));
            _$insert8(_el$43, _$createComponent8(For5, {
              get each() {
                return headerEntries();
              },
              children: ([k, v]) => (() => {
                var _el$49 = _$createElement8("text");
                _$insert8(_el$49, `  ${k}: ${v}`);
                _$effect8((_$p) => _$setProp8(_el$49, "fg", context.theme.text.muted, _$p));
                return _el$49;
              })()
            }), null);
            _$effect8((_$p) => _$setProp8(_el$44, "fg", context.theme.text.faint, _$p));
            return _el$43;
          }
        }), _el$46);
        _$insert8(_el$46, formattedPayload);
        _$insert8(_el$42, _$createComponent8(Show8, {
          get when() {
            return cur().truncated;
          },
          get children() {
            var _el$47 = _$createElement8("box"), _el$48 = _$createElement8("text");
            _$insertNode8(_el$47, _el$48);
            _$setProp8(_el$47, "marginTop", 1);
            _$insert8(_el$48, () => `[truncated for RPC safety \u2014 original size ${formatBytes(cur().bytes)}]`);
            _$effect8((_$p) => _$setProp8(_el$48, "fg", context.theme.text.feedback.warning.base, _$p));
            return _el$47;
          }
        }), null);
        _$effect8((_$p) => _$setProp8(_el$46, "fg", context.theme.text.base, _$p));
        return _el$42;
      })()]
    }));
    _$insertNode8(_el$23, _el$24);
    _$setProp8(_el$23, "flexDirection", "row");
    _$setProp8(_el$23, "flexShrink", 0);
    _$setProp8(_el$23, "justifyContent", "space-between");
    _$setProp8(_el$23, "width", "100%");
    _$setProp8(_el$23, "paddingLeft", 1);
    _$setProp8(_el$23, "paddingRight", 1);
    _$setProp8(_el$24, "wrapMode", "none");
    _$insert8(_el$24, () => truncate(props.panel.focused ? "\u2191\u2193/jk nav \xB7 Tab pane \xB7 J/K raw \xB7 a scope \xB7 l layer \xB7 n noise \xB7 h hdr \xB7 r fmt \xB7 y copy \xB7 f full \xB7 esc close" : "click pane to focus \xB7 live streaming", Math.max(18, props.panel.width - 2)));
    _$effect8((_p$) => {
      var _v$ = context.theme.background.base, _v$2 = context.theme.background.raised.base, _v$3 = props.panel.focused ? context.theme.text.action.primary.base : context.theme.border.base, _v$4 = context.theme.text.base, _v$5 = autoFollow() ? context.theme.text.feedback.success.base : context.theme.text.feedback.warning.base, _v$6 = context.theme.text.faint, _v$7 = context.theme.text.muted, _v$8 = scope() === "all" ? context.theme.text.feedback.info.base : context.theme.text.muted, _v$9 = layer() !== "all" ? context.theme.text.feedback.info.base : context.theme.text.muted, _v$0 = includeNoise() ? context.theme.text.feedback.warning.base : context.theme.text.faint, _v$1 = context.theme.text.muted, _v$10 = context.theme.text.faint, _v$11 = isWide() ? "row" : "column", _v$12 = isWide() ? listWidth() : "100%", _v$13 = isWide() ? "100%" : "42%", _v$14 = props.panel.focused && subFocus() === "list" ? context.theme.text.action.primary.base : context.theme.border.base, _v$15 = context.theme.background.raised.base, _v$16 = isWide() ? undefined : "100%", _v$17 = props.panel.focused && subFocus() === "raw" ? context.theme.text.action.primary.base : context.theme.border.base, _v$18 = context.theme.background.base, _v$19 = context.theme.background.raised.base, _v$20 = context.theme.text.faint;
      _v$ !== _p$.e && (_p$.e = _$setProp8(_el$, "backgroundColor", _v$, _p$.e));
      _v$2 !== _p$.t && (_p$.t = _$setProp8(_el$2, "backgroundColor", _v$2, _p$.t));
      _v$3 !== _p$.a && (_p$.a = _$setProp8(_el$2, "borderColor", _v$3, _p$.a));
      _v$4 !== _p$.o && (_p$.o = _$setProp8(_el$4, "fg", _v$4, _p$.o));
      _v$5 !== _p$.i && (_p$.i = _$setProp8(_el$6, "fg", _v$5, _p$.i));
      _v$6 !== _p$.n && (_p$.n = _$setProp8(_el$7, "fg", _v$6, _p$.n));
      _v$7 !== _p$.s && (_p$.s = _$setProp8(_el$8, "fg", _v$7, _p$.s));
      _v$8 !== _p$.h && (_p$.h = _$setProp8(_el$10, "fg", _v$8, _p$.h));
      _v$9 !== _p$.r && (_p$.r = _$setProp8(_el$11, "fg", _v$9, _p$.r));
      _v$0 !== _p$.d && (_p$.d = _$setProp8(_el$12, "fg", _v$0, _p$.d));
      _v$1 !== _p$.l && (_p$.l = _$setProp8(_el$14, "fg", _v$1, _p$.l));
      _v$10 !== _p$.u && (_p$.u = _$setProp8(_el$15, "fg", _v$10, _p$.u));
      _v$11 !== _p$.c && (_p$.c = _$setProp8(_el$17, "flexDirection", _v$11, _p$.c));
      _v$12 !== _p$.w && (_p$.w = _$setProp8(_el$18, "width", _v$12, _p$.w));
      _v$13 !== _p$.m && (_p$.m = _$setProp8(_el$18, "height", _v$13, _p$.m));
      _v$14 !== _p$.f && (_p$.f = _$setProp8(_el$18, "borderColor", _v$14, _p$.f));
      _v$15 !== _p$.y && (_p$.y = _$setProp8(_el$18, "backgroundColor", _v$15, _p$.y));
      _v$16 !== _p$.g && (_p$.g = _$setProp8(_el$22, "width", _v$16, _p$.g));
      _v$17 !== _p$.p && (_p$.p = _$setProp8(_el$22, "borderColor", _v$17, _p$.p));
      _v$18 !== _p$.b && (_p$.b = _$setProp8(_el$22, "backgroundColor", _v$18, _p$.b));
      _v$19 !== _p$.T && (_p$.T = _$setProp8(_el$23, "backgroundColor", _v$19, _p$.T));
      _v$20 !== _p$.A && (_p$.A = _$setProp8(_el$24, "fg", _v$20, _p$.A));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined,
      n: undefined,
      s: undefined,
      h: undefined,
      r: undefined,
      d: undefined,
      l: undefined,
      u: undefined,
      c: undefined,
      w: undefined,
      m: undefined,
      f: undefined,
      y: undefined,
      g: undefined,
      p: undefined,
      b: undefined,
      T: undefined,
      A: undefined
    });
    return _el$;
  })();
}

// src/tui.tsx
var PICKER_NEW_VALUE = "__agy_new__";
var PICKER_BOARD_VALUE = "__agy_board__";
var TRAFFIC_PANEL_NAME = "agy.traffic";
var APPROVAL_CUSTOM_VALUE = "__agy_custom__";
var APPROVAL_SKIP_VALUE = "__agy_skip__";
function statusTag(s) {
  switch (s.resolvedStatus) {
    case "ACTION":
      return "[ACTION]";
    case "RUNNING":
      return "[RUN]";
    case "ERROR":
      return "[ERR]";
    default:
      return "[IDLE]";
  }
}
var tui_default = Plugin.define({
  id: "agy.tui",
  setup(context) {
    const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default());
    const resolveWorkspaceDir = () => canonicalizeDir((context.location ?? context.data.location.default())?.directory);
    const currentSessionID = () => {
      const route = context.ui.router.current();
      return route.type === "session" ? route.sessionID : undefined;
    };
    const openNativeSession = async (cascadeId) => {
      const workspaceDir = resolveWorkspaceDir();
      try {
        const res = await rpc.sessionAttachNative({
          ...cascadeId ? {
            cascadeId
          } : {},
          workspaceDir
        });
        context.ui.router.navigate({
          type: "session",
          sessionID: res.sessionID
        });
        if (cascadeId) {
          const short = cascadeId.slice(0, 8);
          const detail = typeof res.stepCount === "number" && res.stepCount > 0 ? ` (${res.stepCount} steps \xB7 ${res.resolvedStatus ?? "IDLE"})` : "";
          context.ui.toast.show({
            title: "Antigravity",
            message: res.created ? `Attached cascade ${short}${detail}` : `Switched to cascade ${short}`,
            variant: "info",
            duration: 3000
          });
        } else {
          context.ui.toast.show({
            title: "Antigravity",
            message: "New agy session ready (model: agy/default)",
            variant: "success",
            duration: 2500
          });
        }
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity",
          message: formatRpcError(err),
          variant: "error"
        });
      }
    };
    const openSessionPicker = async (rawArg) => {
      const arg = (rawArg ?? "").trim();
      const workspaceDir = resolveWorkspaceDir();
      if (arg.toLowerCase() === "new") {
        await openNativeSession();
        return;
      }
      if (arg.toLowerCase() === "board") {
        context.ui.router.navigate({
          type: "plugin",
          name: "agy-board"
        });
        return;
      }
      let sessions = [];
      try {
        const res = await rpc.sessionsList({
          workspaceDir,
          scope: "all"
        });
        sessions = res.sessions;
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity CLI (agy acp) unavailable",
          message: formatRpcError(err),
          variant: "error"
        });
        return;
      }
      if (arg) {
        const lower = arg.toLowerCase();
        const exact = sessions.find((s) => s.cascadeId.toLowerCase() === lower);
        const prefix = exact || sessions.find((s) => s.cascadeId.toLowerCase().startsWith(lower)) || sessions.find((s) => s.title.toLowerCase().includes(lower));
        if (prefix) {
          await openNativeSession(prefix.cascadeId);
          return;
        }
        context.ui.toast.show({
          title: "Antigravity",
          message: `No cascade matching "${arg}". Opening session picker\u2026`,
          variant: "warning",
          duration: 2500
        });
      }
      const options = [{
        title: "+ New agy session",
        value: PICKER_NEW_VALUE,
        category: "Actions",
        description: "Start a new native OpenCode session backed by agy/default"
      }, {
        title: "Open full /agy-board dashboard",
        value: PICKER_BOARD_VALUE,
        category: "Actions",
        description: "Multi-session split board with full transcript & approval overlay"
      }];
      const ordered = [...sessions].sort((a, b) => {
        const aLocal = (a.cwdMatchRank ?? 0) > 0 ? 1 : 0;
        const bLocal = (b.cwdMatchRank ?? 0) > 0 ? 1 : 0;
        if (aLocal !== bLocal)
          return bLocal - aLocal;
        return String(b.lastModifiedTime).localeCompare(String(a.lastModifiedTime));
      });
      for (const s of ordered) {
        const ws = s.repoName || s.workspaceName || "";
        const branch = s.currentBranch ? `@${s.currentBranch}` : "";
        const meta = [ws + branch, `${s.stepCount} steps`, s.cascadeId.slice(0, 8)].filter(Boolean).join(" \xB7 ");
        options.push({
          title: `${statusTag(s)} ${truncate(s.title, 64)}`,
          value: s.cascadeId,
          category: (s.cwdMatchRank ?? 0) > 0 ? "Current Workspace" : "Other Workspaces",
          description: meta,
          footer: formatShortAge(s.lastModifiedTime)
        });
      }
      const picked = await context.ui.dialog.select({
        title: "Antigravity CLI (agy) Sessions",
        placeholder: "Filter sessions by title, repo, or ID\u2026",
        options
      });
      if (!picked)
        return;
      if (picked === PICKER_NEW_VALUE) {
        await openNativeSession();
        return;
      }
      if (picked === PICKER_BOARD_VALUE) {
        context.ui.router.navigate({
          type: "plugin",
          name: "agy-board"
        });
        return;
      }
      await openNativeSession(picked);
    };
    const [trafficPreset, setTrafficPreset] = createSignal7({
      version: 0
    });
    const handleTrafficCommand = async (rawArg) => {
      const tokens = (rawArg ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (tokens.includes("close") || tokens.includes("off")) {
        context.ui.panel.close();
        return;
      }
      if (tokens.includes("clear")) {
        const sid = currentSessionID();
        const clearAll = tokens.includes("all") || !sid;
        try {
          const res = await rpc.trafficClear(clearAll ? {} : {
            sessionID: sid
          });
          context.ui.toast.show({
            title: "Antigravity traffic",
            message: clearAll ? `Cleared ${res.cleared} traffic entr${res.cleared === 1 ? "y" : "ies"}` : `Cleared ${res.cleared} session traffic entr${res.cleared === 1 ? "y" : "ies"}`,
            variant: "info",
            duration: 2200
          });
        } catch (err) {
          context.ui.toast.show({
            title: "Antigravity traffic",
            message: formatRpcError(err),
            variant: "error"
          });
        }
        return;
      }
      const patch = {};
      let presentation;
      for (const tok of tokens) {
        if (tok === "all")
          patch.scope = "all";
        else if (tok === "session" || tok === "ses")
          patch.scope = "session";
        else if (tok === "acp" || tok === "gateway" || tok === "gw")
          patch.layer = "acp";
        else if (tok === "aisdk" || tok === "sdk")
          patch.layer = "aisdk";
        else if (tok === "both")
          patch.layer = "all";
        else if (tok === "noise")
          patch.includeNoise = true;
        else if (tok === "quiet")
          patch.includeNoise = false;
        else if (tok === "full" || tok === "fullscreen")
          presentation = "fullscreen";
        else if (tok === "pane" || tok === "panel")
          presentation = "panel";
      }
      if (Object.keys(patch).length > 0) {
        setTrafficPreset((prev) => ({
          ...patch,
          version: prev.version + 1
        }));
      }
      const opened = context.ui.panel.open(TRAFFIC_PANEL_NAME, presentation ? {
        presentation
      } : undefined);
      if (!opened) {
        context.ui.toast.show({
          title: "Antigravity traffic",
          message: "Open a session first \u2014 /agy-traffic opens in the session pane (use /agy)",
          variant: "warning",
          duration: 3000
        });
      }
    };
    const hydrationTimers = new Set;
    const ensureFormHydrated = (sessionID, expectedFormID) => {
      if (!sessionID)
        return;
      const runSync = () => {
        const list = context.data.session.form.list(sessionID);
        if (expectedFormID && list?.some((f) => f.id === expectedFormID))
          return;
        if (!expectedFormID && list && list.length > 0)
          return;
        context.data.session.form.invalidate(sessionID);
        context.data.session.form.sync(sessionID).catch(() => {});
      };
      queueMicrotask(runSync);
      const timer = setTimeout(() => {
        hydrationTimers.delete(timer);
        runSync();
      }, 350);
      timer.unref?.();
      hydrationTimers.add(timer);
    };
    const answerOpenCodeForm = async (sessionID, form) => {
      const answer = {};
      for (const field of form.fields) {
        if (field.type === "external")
          continue;
        const title = field.title || form.title || "Approval";
        const desc = field.description?.trim() || "";
        if (field.type === "string" || field.type === "multiselect") {
          const fieldOpts = "options" in field && Array.isArray(field.options) ? field.options : [];
          if (fieldOpts.length > 0) {
            const options = fieldOpts.map((opt) => ({
              title: opt.label || opt.value,
              value: opt.value,
              ...opt.description ? {
                description: opt.description
              } : {},
              category: desc ? truncate(desc.replace(/\s+/g, " "), 72) : undefined
            }));
            if ("custom" in field && field.custom) {
              options.push({
                title: "Type a custom response\u2026",
                value: APPROVAL_CUSTOM_VALUE,
                description: "Send custom instructions to agy",
                category: "Other"
              });
            }
            const picked = await context.ui.dialog.select({
              title,
              placeholder: desc ? truncate(desc.replace(/\s+/g, " "), 72) : "Choose an option\u2026",
              options
            });
            if (!picked)
              return false;
            let chosen = picked;
            if (picked === APPROVAL_CUSTOM_VALUE) {
              const typed = await context.ui.dialog.prompt({
                title,
                description: desc || undefined,
                placeholder: "Type your response\u2026"
              });
              if (!typed || !typed.trim())
                return false;
              chosen = typed.trim();
            }
            answer[field.key] = field.type === "multiselect" ? [chosen] : chosen;
            continue;
          }
        }
        const typed = await context.ui.dialog.prompt({
          title,
          description: desc || undefined,
          placeholder: "Type your response\u2026"
        });
        if (typed === undefined)
          return false;
        answer[field.key] = field.type === "multiselect" ? [typed] : typed;
      }
      await context.data.session.form.reply({
        sessionID,
        formID: form.id,
        answer
      });
      return true;
    };
    const answerAgyInteractionDirect = async (cascadeId, pi) => {
      const title = pi.title?.trim() || `${pi.type.replace(/_/g, " ")} approval`;
      const risk = [pi.riskLevel?.trim(), pi.riskReason?.trim()].filter(Boolean).join(" \xB7 ");
      const summaryLine = [risk ? `[${risk}]` : "", pi.target?.trim(), pi.description?.trim()].filter(Boolean).join(" \u2014 ");
      const rawOptions = pi.options.length > 0 ? pi.options : [{
        id: "1",
        text: "Allow",
        isDeny: false,
        scope: 1
      }, {
        id: "5",
        text: "Deny",
        isDeny: true,
        scope: 0
      }];
      const options = rawOptions.map((opt) => {
        const hints = [];
        if (opt.id === pi.defaultOptionId)
          hints.push("Default");
        if (opt.isDeny)
          hints.push("Deny");
        return {
          title: opt.text || opt.id,
          value: `opt:${opt.id}`,
          ...hints.length > 0 ? {
            description: hints.join(" \xB7 ")
          } : {},
          category: summaryLine ? truncate(summaryLine, 72) : undefined
        };
      });
      if (pi.hasWriteIn) {
        options.push({
          title: pi.writeInLabel || "Type a custom response\u2026",
          value: APPROVAL_CUSTOM_VALUE,
          description: "Send custom instructions to agy",
          category: "Actions"
        });
      }
      options.push({
        title: "Skip",
        value: APPROVAL_SKIP_VALUE,
        description: "Skip without selecting an option",
        category: "Actions"
      });
      const picked = await context.ui.dialog.select({
        title,
        placeholder: summaryLine ? truncate(summaryLine, 72) : "Choose an option\u2026",
        options
      });
      if (!picked)
        return false;
      if (picked === APPROVAL_SKIP_VALUE) {
        await rpc.submitInteraction({
          cascadeId,
          trajectoryId: pi.trajectoryId || undefined,
          stepIndex: pi.stepIndex,
          substepIndex: pi.substepIndex,
          type: pi.type,
          skipped: true,
          target: pi.target
        });
        return true;
      }
      if (picked === APPROVAL_CUSTOM_VALUE) {
        const typed = await context.ui.dialog.prompt({
          title,
          description: summaryLine || undefined,
          placeholder: "Tell agy what to do instead\u2026"
        });
        if (!typed || !typed.trim())
          return false;
        await rpc.submitInteraction({
          cascadeId,
          trajectoryId: pi.trajectoryId || undefined,
          stepIndex: pi.stepIndex,
          substepIndex: pi.substepIndex,
          type: pi.type,
          optionId: "__write_in__",
          allow: false,
          scope: 0,
          target: pi.target,
          writeInResponse: typed.trim()
        });
        return true;
      }
      const optId = picked.replace(/^opt:/, "");
      const matched = rawOptions.find((o) => o.id === optId);
      const deny = Boolean(matched?.isDeny) || /\b(deny|reject)\b/i.test(matched?.text || "");
      await rpc.submitInteraction({
        cascadeId,
        trajectoryId: pi.trajectoryId || undefined,
        stepIndex: pi.stepIndex,
        substepIndex: pi.substepIndex,
        type: pi.type,
        optionId: matched?.id ?? optId,
        allow: !deny,
        scope: matched?.scope ?? (deny ? 0 : 1),
        target: pi.target
      });
      return true;
    };
    const openApprovalDialog = async (explicitSessionID) => {
      const sid = explicitSessionID || currentSessionID();
      if (!sid) {
        context.ui.toast.show({
          title: "Antigravity",
          message: "Open a session first to answer pending approvals",
          variant: "warning",
          duration: 2500
        });
        return;
      }
      try {
        context.data.session.form.invalidate(sid);
        const [, pending] = await Promise.all([context.data.session.form.sync(sid).catch(() => {}), rpc.pendingInteractionGet({
          sessionID: sid
        }).catch(() => null)]);
        const forms = context.data.session.form.list(sid);
        const firstForm = forms?.[0];
        if (firstForm) {
          try {
            const replied = await answerOpenCodeForm(sid, firstForm);
            if (replied) {
              context.ui.toast.show({
                title: "Antigravity",
                message: "Submitted approval response",
                variant: "success",
                duration: 2000
              });
            }
            return;
          } catch (err) {
            if (!pending?.interaction && !pending?.proceedArtifactUri)
              throw err;
          }
        }
        if (pending?.cascadeId && pending.interaction) {
          const submitted = await answerAgyInteractionDirect(pending.cascadeId, pending.interaction);
          if (submitted) {
            context.ui.toast.show({
              title: "Antigravity",
              message: "Submitted approval to agy",
              variant: "success",
              duration: 2000
            });
          }
          return;
        }
        if (pending?.cascadeId && pending.proceedArtifactUri) {
          const artifactName = pending.proceedArtifactUri.split("/").filter(Boolean).pop() || "plan";
          const picked = await context.ui.dialog.select({
            title: "Plan ready to proceed",
            placeholder: artifactName,
            options: [{
              title: "Proceed with plan",
              value: "proceed",
              description: "Approve the plan and let agy execute"
            }, {
              title: "Wait (reply with feedback)",
              value: "wait",
              description: "Keep paused to reply in chat"
            }]
          });
          if (picked === "proceed") {
            await rpc.proceed({
              cascadeId: pending.cascadeId,
              proceedArtifactUri: pending.proceedArtifactUri
            });
            context.ui.toast.show({
              title: "Antigravity",
              message: "Proceeding with agy plan",
              variant: "success",
              duration: 2000
            });
          }
          return;
        }
        context.ui.toast.show({
          title: "Antigravity",
          message: "No pending approval for this session",
          variant: "info",
          duration: 2200
        });
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity",
          message: formatRpcError(err),
          variant: "error"
        });
      }
    };
    const unsubFormHydration = context.data.listen(({
      details: event
    }) => {
      if (event.type !== "form.created")
        return;
      const form = event.data?.form;
      const sid = form?.sessionID;
      if (!sid || sid === "global")
        return;
      ensureFormHydrated(sid, form.id);
    });
    const unsubApprovalPending = rpc.on("approval.pending", (event) => {
      const here = context.location?.directory;
      if (here && event.location?.directory && event.location.directory !== here)
        return;
      const sid = event.data.sessionID;
      if (!sid)
        return;
      ensureFormHydrated(sid);
      const label = event.data.interaction?.title || event.data.interaction?.type || (event.data.proceedArtifactUri ? "Plan ready to proceed" : "Approval required");
      const target = event.data.interaction?.target;
      context.attention.notify({
        title: "Antigravity approval needed",
        message: target ? `${label}: ${target}` : label,
        notification: {
          when: "blurred"
        },
        sound: {
          name: "permission",
          when: "blurred"
        }
      });
    });
    const unregisterRoute = context.ui.router.register({
      name: "agy-board",
      render: (input) => _$createComponent9(AgyApp, {
        get initialData() {
          return input.data;
        }
      })
    });
    const unregisterTrafficPanel = context.ui.slot({
      append: "session.panel",
      render: (panel) => _$createComponent9(Show9, {
        get when() {
          return panel.name === TRAFFIC_PANEL_NAME;
        },
        get children() {
          return _$createComponent9(TrafficPane, {
            panel,
            preset: trafficPreset
          });
        }
      })
    });
    const unregisterComposerTop = context.ui.slot({
      append: "session.composer.top",
      render: (input) => _$createComponent9(AgyPendingActionSlot, {
        get sessionID() {
          return input.sessionID;
        },
        onOpenApproval: (sid) => void openApprovalDialog(sid)
      })
    });
    const unregisterPromptFooter = context.ui.slot({
      append: "prompt.footer.status",
      render: (input) => _$createComponent9(AgyPromptFooterSlot, input)
    });
    const unregisterSidebar = context.ui.slot({
      append: "sidebar.content",
      render: (input) => _$createComponent9(AgySidebarSlot, {
        get sessionID() {
          return input.sessionID;
        }
      })
    });
    const unregisterFooter = context.ui.slot({
      append: "home.footer.status",
      render: () => _$createComponent9(AgyHomeFooterSlot, {})
    });
    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [{
        id: "agy.open",
        title: "Antigravity: open agy session (native)",
        group: "Antigravity",
        description: "Pick or create a live Antigravity CLI (agy acp) session in OpenCode's native UI",
        palette: true,
        suggested: true,
        slash: {
          name: "agy",
          arguments: true
        },
        run: (input) => void openSessionPicker(input)
      }, {
        id: "agy.new",
        title: "Antigravity: new agy session",
        group: "Antigravity",
        description: "Start a new native OpenCode session backed by agy/default (agy acp)",
        palette: true,
        run: () => void openNativeSession()
      }, {
        id: "agy.approve",
        title: "Antigravity: answer pending approval",
        group: "Antigravity",
        description: "Open a modal to approve, deny, or respond to a pending agy permission or question",
        palette: true,
        slash: {
          name: "agy-approve"
        },
        run: () => void openApprovalDialog()
      }, {
        id: "agy.traffic",
        title: "Antigravity: open raw ACP traffic pane",
        group: "Antigravity",
        description: "Open the OpenCode side pane showing raw ACP JSON-RPC & AI SDK traffic between agy and the plugin",
        palette: true,
        slash: {
          name: "agy-traffic",
          arguments: true
        },
        run: (input) => void handleTrafficCommand(input)
      }, {
        id: "agy.board",
        title: "Antigravity: open custom /agy-board dashboard",
        group: "Antigravity",
        description: "Open the full-screen multi-session Antigravity CLI dashboard",
        palette: true,
        slash: {
          name: "agy-board",
          arguments: true
        },
        run: (input) => {
          const arg = (input ?? "").trim();
          context.ui.router.navigate({
            type: "plugin",
            name: "agy-board",
            data: arg ? {
              arg
            } : undefined
          });
        }
      }]
    }));
    return () => {
      for (const timer of hydrationTimers)
        clearTimeout(timer);
      hydrationTimers.clear();
      unsubFormHydration();
      unsubApprovalPending();
      unregisterRoute();
      unregisterTrafficPanel();
      unregisterComposerTop();
      unregisterPromptFooter();
      unregisterSidebar();
      unregisterFooter();
    };
  }
});
export {
  tui_default as default
};
