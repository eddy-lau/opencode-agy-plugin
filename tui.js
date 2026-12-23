// @bun
// src/tui.tsx
import { createComponent as _$createComponent5 } from "@opentui/solid";
import { Plugin } from "@opencode/plugin/tui";
import { Switch, Match, createEffect as createEffect5, createSignal as createSignal5 } from "solid-js";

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
    riskReason: { type: "string" },
    persistRule: {
      type: "object",
      properties: {
        rule: { type: "string" },
        label: { type: "string" },
        description: { type: "string" }
      },
      required: ["rule", "label", "description"],
      additionalProperties: false
    }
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
var UsageBucketSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    window: { type: "string" },
    remainingFraction: { type: "number" },
    remainingPercent: { type: "number" },
    resetTime: { type: "string" },
    description: { type: "string" }
  },
  required: ["id", "name", "remainingFraction", "remainingPercent"],
  additionalProperties: false
};
var UsageGroupSchema = {
  type: "object",
  properties: {
    name: { type: "string" },
    description: { type: "string" },
    buckets: { type: "array", items: UsageBucketSchema }
  },
  required: ["name", "buckets"],
  additionalProperties: false
};
var UsageResponseSchema = {
  type: "object",
  properties: {
    groups: { type: "array", items: UsageGroupSchema },
    description: { type: "string" },
    fetchedAt: { type: "string" },
    cached: { type: "boolean" }
  },
  required: ["groups", "fetchedAt"],
  additionalProperties: false
};
var AuthMethodSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    description: { type: "string" }
  },
  required: ["id", "name"],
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
          skipPermissions: { type: "boolean" },
          tierName: { type: "string" },
          canLogout: { type: "boolean" },
          authMethods: { type: "array", items: AuthMethodSchema },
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
          persistAllowRule: { type: "string" },
          dangerouslySkipPermissions: { type: "boolean" },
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
          title: { type: "string" },
          mode: { type: "string" },
          thoughtLevel: { type: "string" },
          skipPermissions: { type: "boolean" }
        },
        additionalProperties: false
      },
      errors: CommonErrors
    },
    skipPermissionsSet: {
      input: {
        type: "object",
        properties: {
          enabled: { type: "boolean" }
        },
        required: ["enabled"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          skipPermissions: { type: "boolean" },
          restarted: { type: "boolean" }
        },
        required: ["skipPermissions", "restarted"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    modesList: {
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
          modes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                name: { type: "string" },
                description: { type: "string" }
              },
              required: ["id", "name", "description"],
              additionalProperties: false
            }
          },
          currentModeId: { type: "string" },
          cascadeId: { type: "string" }
        },
        required: ["modes", "currentModeId"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    modeSet: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          modeId: { type: "string" }
        },
        required: ["modeId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          modeId: { type: "string" },
          cascadeId: { type: "string" },
          applied: { type: "boolean" }
        },
        required: ["modeId", "applied"],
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
    usageGet: {
      input: {
        type: "object",
        properties: {
          force: { type: "boolean" }
        },
        additionalProperties: false
      },
      output: UsageResponseSchema,
      errors: CommonErrors
    },
    sessionHistoryPrepare: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          workspaceDir: { type: "string" },
          model: { type: "string" },
          limit: { type: "number" }
        },
        required: ["cascadeId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          existingSessionID: { type: "string" },
          workspaceDir: { type: "string" },
          title: { type: "string" },
          mode: { type: "string" },
          modelId: { type: "string" },
          resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] },
          totalSteps: { type: "number" },
          totalMessages: { type: "number" },
          isBusy: { type: "boolean" },
          hasPendingInteraction: { type: "boolean" },
          tokens: {
            type: "object",
            properties: {
              input: { type: "number" },
              output: { type: "number" },
              reasoning: { type: "number" },
              cache: {
                type: "object",
                properties: {
                  read: { type: "number" },
                  write: { type: "number" }
                },
                required: ["read", "write"],
                additionalProperties: false
              }
            },
            required: ["input", "output", "reasoning", "cache"],
            additionalProperties: false
          },
          messages: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                type: { type: "string", enum: ["user", "thinking", "tools", "step_plan", "agent", "error"] },
                text: { type: "string" },
                thinking: { type: "string" },
                planSummary: { type: "string" },
                tools: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      callId: { type: "string" },
                      toolName: { type: "string" },
                      title: { type: "string" },
                      inputJson: { type: "string" },
                      resultText: { type: "string" },
                      isError: { type: "boolean" }
                    },
                    required: ["callId", "toolName", "title", "inputJson", "resultText"],
                    additionalProperties: false
                  }
                }
              },
              required: ["id", "type"],
              additionalProperties: false
            }
          }
        },
        required: [
          "cascadeId",
          "workspaceDir",
          "title",
          "mode",
          "modelId",
          "resolvedStatus",
          "totalSteps",
          "totalMessages",
          "isBusy",
          "hasPendingInteraction",
          "messages"
        ],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    sessionBindImported: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          workspaceDir: { type: "string" },
          title: { type: "string" },
          mode: { type: "string" },
          lastStepCount: { type: "number" },
          lastMessageCount: { type: "number" },
          isBusy: { type: "boolean" },
          hasPendingInteraction: { type: "boolean" },
          resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] }
        },
        required: ["sessionID", "cascadeId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          title: { type: "string" },
          resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] },
          stepCount: { type: "number" }
        },
        required: ["sessionID", "cascadeId"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    sessionForkCascade: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          workspaceDir: { type: "string" }
        },
        required: ["cascadeId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          sourceCascadeId: { type: "string" },
          title: { type: "string" },
          mode: { type: "string" }
        },
        required: ["cascadeId", "sourceCascadeId", "mode"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    thoughtLevelList: {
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
          available: { type: "boolean" },
          currentValue: { type: "string" },
          options: {
            type: "array",
            items: {
              type: "object",
              properties: {
                value: { type: "string" },
                name: { type: "string" },
                description: { type: "string" }
              },
              required: ["value", "name"],
              additionalProperties: false
            }
          },
          cascadeId: { type: "string" }
        },
        required: ["available", "currentValue", "options"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    thoughtLevelSet: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          value: { type: "string" }
        },
        required: ["value"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          value: { type: "string" },
          cascadeId: { type: "string" },
          applied: { type: "boolean" }
        },
        required: ["value", "applied"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    permissionsList: {
      input: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          path: { type: "string" },
          allow: { type: "array", items: { type: "string" } },
          deny: { type: "array", items: { type: "string" } },
          ask: { type: "array", items: { type: "string" } }
        },
        required: ["path", "allow", "deny", "ask"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    permissionRemove: {
      input: {
        type: "object",
        properties: {
          bucket: { type: "string", enum: ["allow", "deny", "ask"] },
          rule: { type: "string" }
        },
        required: ["bucket", "rule"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          removed: { type: "boolean" },
          bucket: { type: "string", enum: ["allow", "deny", "ask"] },
          rule: { type: "string" },
          path: { type: "string" }
        },
        required: ["removed", "bucket", "rule", "path"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    authLogin: {
      input: {
        type: "object",
        properties: {
          methodId: { type: "string" },
          apiKey: { type: "string" }
        },
        required: ["methodId"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          methodId: { type: "string" }
        },
        required: ["ok", "methodId"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    authLogout: {
      input: {
        type: "object",
        properties: {},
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
    artifactsList: {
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
          cascadeId: { type: "string" },
          brainDir: { type: "string" },
          artifacts: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                path: { type: "string" },
                kind: { type: "string", enum: ["markdown", "text", "binary"] },
                sizeBytes: { type: "number" },
                updatedAt: { type: "string" },
                summary: { type: "string" },
                userFacing: { type: "boolean" },
                requestFeedback: { type: "boolean" }
              },
              required: ["name", "path", "kind", "sizeBytes", "updatedAt"],
              additionalProperties: false
            }
          }
        },
        required: ["artifacts"],
        additionalProperties: false
      },
      errors: CommonErrors
    },
    artifactRead: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          name: { type: "string" }
        },
        required: ["name"],
        additionalProperties: false
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          artifact: {
            type: "object",
            properties: {
              name: { type: "string" },
              path: { type: "string" },
              kind: { type: "string", enum: ["markdown", "text", "binary"] },
              sizeBytes: { type: "number" },
              updatedAt: { type: "string" },
              summary: { type: "string" },
              userFacing: { type: "boolean" },
              requestFeedback: { type: "boolean" }
            },
            required: ["name", "path", "kind", "sizeBytes", "updatedAt"],
            additionalProperties: false
          },
          content: { type: "string" },
          isBinary: { type: "boolean" },
          truncated: { type: "boolean" },
          lineCount: { type: "number" }
        },
        required: ["cascadeId", "artifact", "content", "isBinary", "truncated", "lineCount"],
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
          skipPermissions: { type: "boolean" },
          tierName: { type: "string" },
          canLogout: { type: "boolean" },
          authMethods: { type: "array", items: AuthMethodSchema },
          unifiedCursorCascadeId: { type: "string" },
          error: { type: "string" }
        },
        required: ["connected", "status", "upstreamHealthy", "summary"],
        additionalProperties: false
      }
    },
    "session.bound": {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          title: { type: "string" },
          mode: { type: "string" },
          thoughtLevel: { type: "string" },
          skipPermissions: { type: "boolean" }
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
    "usage.updated": {
      schema: UsageResponseSchema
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

// src/ui/ArtifactPane.tsx
import { use as _$use } from "@opentui/solid";
import { memo as _$memo } from "@opentui/solid";
import { createTextNode as _$createTextNode } from "@opentui/solid";
import { insertNode as _$insertNode } from "@opentui/solid";
import { createComponent as _$createComponent } from "@opentui/solid";
import { effect as _$effect } from "@opentui/solid";
import { insert as _$insert } from "@opentui/solid";
import { setProp as _$setProp } from "@opentui/solid";
import { createElement as _$createElement } from "@opentui/solid";
import { usePlugin } from "@opencode/plugin/tui";
import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js";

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
    submitInteraction: (input) => raw.submitInteraction(input, opts()),
    proceed: (input) => raw.proceed(input, opts()),
    stop: (input) => raw.stop(input, opts()),
    sessionDelete: (input) => raw.sessionDelete(input, opts()),
    modelsList: (input = {}) => raw.modelsList(input, opts()),
    modesList: (input = {}) => raw.modesList(input, opts()),
    modeSet: (input) => raw.modeSet(input, opts()),
    slashCommandsList: (input = {}) => raw.slashCommandsList(input, opts()),
    sessionAttachNative: (input = {}) => raw.sessionAttachNative(input, opts()),
    sessionHistoryPrepare: (input) => raw.sessionHistoryPrepare(input, opts()),
    sessionBindImported: (input) => raw.sessionBindImported(input, opts()),
    sessionForkCascade: (input) => raw.sessionForkCascade(input, opts()),
    thoughtLevelList: (input = {}) => raw.thoughtLevelList(input, opts()),
    thoughtLevelSet: (input) => raw.thoughtLevelSet(input, opts()),
    permissionsList: () => raw.permissionsList({}, opts()),
    permissionRemove: (input) => raw.permissionRemove(input, opts()),
    authLogin: (input) => raw.authLogin(input, opts()),
    authLogout: () => raw.authLogout({}, opts()),
    artifactsList: (input = {}) => raw.artifactsList(input, opts()),
    artifactRead: (input) => raw.artifactRead(input, opts()),
    sessionBindingGet: (input = {}) => raw.sessionBindingGet(input, opts()),
    skipPermissionsSet: (input) => raw.skipPermissionsSet(input, opts()),
    trafficList: (input = {}) => raw.trafficList(input, opts()),
    trafficSubscribe: (input) => raw.trafficSubscribe(input, opts()),
    trafficUnsubscribe: (input) => raw.trafficUnsubscribe(input, opts()),
    trafficClear: (input = {}) => raw.trafficClear(input, opts()),
    usageGet: (input = {}) => raw.usageGet(input, opts()),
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

// src/ui/ArtifactPane.tsx
var WIDE_PANEL_BREAKPOINT = 100;
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0)
    return "0B";
  if (bytes >= 1048576)
    return `${(bytes / 1048576).toFixed(1)}MB`;
  if (bytes >= 1024)
    return `${(bytes / 1024).toFixed(1)}KB`;
  return `${bytes}B`;
}
function cleanInlineMarkdown(line) {
  return line.replace(/!\[([^\]]*)\]\([^)]+\)/g, (_m, alt) => `[image: ${alt || "file"}]`).replace(/\[([^\]]+)\]\((?:file:\/\/|https?:\/\/|#)[^)]+\)/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, "$1$2");
}
function parseArtifactLines(content, rawMode) {
  if (!content)
    return [];
  const rawLines = content.replace(/\r\n/g, `
`).split(`
`);
  if (rawMode) {
    return rawLines.map((line) => ({
      kind: line ? "text" : "blank",
      text: line
    }));
  }
  const out = [];
  let inFence = false;
  let fenceChar = "`";
  let fenceLen = 3;
  let activeAlert = null;
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const lang = (fenceMatch[2] || "").trim();
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        activeAlert = null;
        out.push({
          kind: "code_fence",
          text: lang ? `\u2500\u2500\u2500 ${lang} \u2500\u2500\u2500` : "\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500"
        });
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && !lang) {
        inFence = false;
        out.push({
          kind: "code_fence",
          text: "\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500"
        });
        continue;
      }
    }
    if (inFence) {
      out.push({
        kind: "code_line",
        text: `  ${raw}`
      });
      continue;
    }
    if (!trimmed) {
      activeAlert = null;
      out.push({
        kind: "blank",
        text: ""
      });
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      activeAlert = null;
      out.push({
        kind: "hr",
        text: "\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500"
      });
      continue;
    }
    const headingMatch = raw.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      activeAlert = null;
      const level = headingMatch[1].length;
      const body = cleanInlineMarkdown(headingMatch[2].trim());
      if (level === 1) {
        out.push({
          kind: "h1",
          text: body.toUpperCase()
        });
      } else if (level === 2) {
        out.push({
          kind: "h2",
          text: `\u258C ${body}`
        });
      } else {
        out.push({
          kind: "h3",
          text: `${"#".repeat(level)} ${body}`
        });
      }
      continue;
    }
    const quoteMatch = raw.match(/^\s*>\s?(.*)$/);
    if (quoteMatch) {
      const inner = quoteMatch[1].trim();
      const alertMatch = inner.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
      if (alertMatch) {
        const tag = alertMatch[1].toUpperCase();
        const rest = cleanInlineMarkdown(alertMatch[2].trim());
        const kindMap = {
          NOTE: "alert_note",
          TIP: "alert_tip",
          IMPORTANT: "alert_important",
          WARNING: "alert_warning",
          CAUTION: "alert_caution"
        };
        activeAlert = kindMap[tag] ?? "quote";
        out.push({
          kind: activeAlert,
          text: rest ? `\u2502 [${tag}] ${rest}` : `\u2502 [${tag}]`
        });
      } else {
        out.push({
          kind: activeAlert ?? "quote",
          text: `\u2502 ${cleanInlineMarkdown(quoteMatch[1])}`
        });
      }
      continue;
    }
    activeAlert = null;
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      out.push({
        kind: "table",
        text: cleanInlineMarkdown(raw)
      });
      continue;
    }
    const listMatch = raw.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
    if (listMatch) {
      const indent = listMatch[1];
      const marker = listMatch[2];
      let body = cleanInlineMarkdown(listMatch[3]);
      body = body.replace(/^\[x\]\s+/i, "[\u2713] ").replace(/^\[\s\]\s+/, "[ ] ");
      const bullet = /^\d+\.$/.test(marker) ? marker : "\u2022";
      out.push({
        kind: "list",
        text: `${indent}${bullet} ${body}`
      });
      continue;
    }
    out.push({
      kind: "text",
      text: cleanInlineMarkdown(raw)
    });
  }
  return out;
}
function ArtifactPane(props) {
  const context = usePlugin();
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default());
  const [artifacts, setArtifacts] = createSignal([]);
  const [cascadeId, setCascadeId] = createSignal("");
  const [selectedName, setSelectedName] = createSignal("");
  const [loaded, setLoaded] = createSignal(null);
  const [rawMode, setRawMode] = createSignal(false);
  const [subFocus, setSubFocus] = createSignal("content");
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  let listScrollRef;
  let contentScrollRef;
  let listSeq = 0;
  let readSeq = 0;
  const showSideList = () => props.panel.width >= WIDE_PANEL_BREAKPOINT && artifacts().length > 1;
  const listWidth = () => showSideList() ? Math.min(36, Math.max(24, Math.floor(props.panel.width * 0.28))) : 0;
  const selectedIndex = createMemo(() => {
    const cur = selectedName();
    if (!cur)
      return -1;
    return artifacts().findIndex((a) => a.name === cur);
  });
  const renderedLines = createMemo(() => {
    const doc = loaded();
    if (!doc || doc.isBinary)
      return [];
    const treatRaw = rawMode() || doc.artifact.kind !== "markdown";
    return parseArtifactLines(doc.content, treatRaw);
  });
  const loadContent = async (name) => {
    const sid = props.panel.sessionID;
    if (!sid || !name) {
      setLoaded(null);
      return;
    }
    const ticket = ++readSeq;
    setLoading(true);
    setError("");
    try {
      const res = await rpc.artifactRead({
        sessionID: sid,
        name
      });
      if (ticket !== readSeq)
        return;
      setLoaded(res);
      queueMicrotask(() => contentScrollRef?.scrollTo(0));
    } catch (err) {
      if (ticket !== readSeq)
        return;
      setError(formatRpcError(err));
      setLoaded(null);
    } finally {
      if (ticket === readSeq)
        setLoading(false);
    }
  };
  const refreshList = async (preferredName) => {
    const sid = props.panel.sessionID;
    if (!sid)
      return;
    const ticket = ++listSeq;
    setLoading(true);
    setError("");
    try {
      const res = await rpc.artifactsList({
        sessionID: sid
      });
      if (ticket !== listSeq)
        return;
      setCascadeId(res.cascadeId || "");
      setArtifacts(res.artifacts);
      if (res.artifacts.length === 0) {
        setSelectedName("");
        setLoaded(null);
        return;
      }
      const wanted = preferredName || selectedName();
      const target = wanted && res.artifacts.find((a) => a.name === wanted)?.name || res.artifacts[0].name;
      setSelectedName(target);
      await loadContent(target);
    } catch (err) {
      if (ticket !== listSeq)
        return;
      setError(formatRpcError(err));
    } finally {
      if (ticket === listSeq)
        setLoading(false);
    }
  };
  createEffect(() => {
    props.panel.sessionID;
    const p = props.preset();
    p.version;
    refreshList(p.name);
  });
  createEffect(() => {
    if (!showSideList() && subFocus() === "list") {
      setSubFocus("content");
    }
  });
  const selectRelative = (delta) => {
    const list = artifacts();
    if (list.length === 0)
      return;
    const cur = selectedIndex();
    const base = cur < 0 ? 0 : cur;
    const nextIdx = Math.max(0, Math.min(list.length - 1, base + delta));
    const next = list[nextIdx];
    if (!next || next.name === selectedName())
      return;
    setSelectedName(next.name);
    loadContent(next.name);
  };
  const handleCopyContent = () => {
    const doc = loaded();
    if (!doc)
      return;
    if (doc.isBinary) {
      handleCopyPath();
      return;
    }
    const ok = copyToClipboard(doc.content);
    context.ui.toast.show({
      title: "Antigravity artifact",
      message: ok ? `Copied ${doc.artifact.name} (${formatBytes(doc.artifact.sizeBytes)})` : "Clipboard copy failed",
      variant: ok ? "success" : "warning",
      duration: 2200
    });
  };
  const handleCopyPath = () => {
    const doc = loaded();
    const pathText = doc?.artifact.path;
    if (!pathText)
      return;
    const ok = copyToClipboard(pathText);
    context.ui.toast.show({
      title: "Antigravity artifact",
      message: ok ? `Copied path: ${pathText}` : pathText,
      variant: ok ? "success" : "info",
      duration: 2400
    });
  };
  const hasFileViewer = () => context.keymap.commands().some((c) => c.id === "fileviewer.view");
  const handleOpenInFileViewer = () => {
    const doc = loaded();
    if (!doc?.artifact.path || !hasFileViewer())
      return;
    props.panel.close();
    context.keymap.dispatch("fileviewer.view", doc.artifact.path);
  };
  context.keymap.layer(() => ({
    mode: "global",
    priority: 25,
    enabled: () => props.panel.focused,
    commands: [{
      id: "agy.artifact.down",
      bind: "j",
      run: () => {
        if (subFocus() === "list")
          selectRelative(1);
        else
          contentScrollRef?.scrollBy(3);
      }
    }, {
      id: "agy.artifact.down.arrow",
      bind: "down",
      run: () => {
        if (subFocus() === "list")
          selectRelative(1);
        else
          contentScrollRef?.scrollBy(3);
      }
    }, {
      id: "agy.artifact.up",
      bind: "k",
      run: () => {
        if (subFocus() === "list")
          selectRelative(-1);
        else
          contentScrollRef?.scrollBy(-3);
      }
    }, {
      id: "agy.artifact.up.arrow",
      bind: "up",
      run: () => {
        if (subFocus() === "list")
          selectRelative(-1);
        else
          contentScrollRef?.scrollBy(-3);
      }
    }, {
      id: "agy.artifact.fast.down",
      bind: "shift+j",
      run: () => contentScrollRef?.scrollBy(12)
    }, {
      id: "agy.artifact.fast.up",
      bind: "shift+k",
      run: () => contentScrollRef?.scrollBy(-12)
    }, {
      id: "agy.artifact.pgdn",
      bind: "pagedown",
      run: () => contentScrollRef?.scrollBy(1, "viewport")
    }, {
      id: "agy.artifact.pgup",
      bind: "pageup",
      run: () => contentScrollRef?.scrollBy(-1, "viewport")
    }, {
      id: "agy.artifact.top",
      bind: "g",
      run: () => contentScrollRef?.scrollTo(0)
    }, {
      id: "agy.artifact.bottom",
      bind: "shift+g",
      run: () => contentScrollRef?.scrollBy(Number.MAX_SAFE_INTEGER)
    }, {
      id: "agy.artifact.next",
      bind: "n",
      run: () => selectRelative(1)
    }, {
      id: "agy.artifact.prev",
      bind: "p",
      run: () => selectRelative(-1)
    }, {
      id: "agy.artifact.switch-pane",
      bind: "tab",
      run: () => {
        if (showSideList()) {
          setSubFocus((z) => z === "list" ? "content" : "list");
        }
      }
    }, {
      id: "agy.artifact.pick",
      bind: "o",
      run: () => props.onPickArtifact()
    }, {
      id: "agy.artifact.raw",
      bind: "w",
      run: () => setRawMode((v) => !v)
    }, {
      id: "agy.artifact.copy-content",
      bind: "y",
      run: () => handleCopyContent()
    }, {
      id: "agy.artifact.copy-path",
      bind: "c",
      run: () => handleCopyPath()
    }, {
      id: "agy.artifact.fileviewer",
      bind: "v",
      run: () => handleOpenInFileViewer()
    }, {
      id: "agy.artifact.refresh",
      bind: "r",
      run: () => void refreshList(selectedName())
    }, {
      id: "agy.artifact.fullscreen",
      bind: "f",
      run: () => props.panel.toggleFullscreen()
    }, {
      id: "agy.artifact.close",
      bind: "escape",
      run: () => props.panel.close()
    }]
  }));
  onCleanup(() => {
    listSeq += 1;
    readSeq += 1;
  });
  const lineColor = (kind) => {
    switch (kind) {
      case "h1":
      case "h2":
      case "h3":
        return context.theme.markdown.heading;
      case "hr":
        return context.theme.markdown.horizontalRule;
      case "code_fence":
        return context.theme.text.faint;
      case "code_line":
        return context.theme.markdown.codeBlock;
      case "quote":
        return context.theme.markdown.blockQuote;
      case "alert_note":
        return context.theme.text.feedback.info.base;
      case "alert_tip":
        return context.theme.text.feedback.success.base;
      case "alert_important":
        return context.theme.text.action.primary.base;
      case "alert_warning":
        return context.theme.text.feedback.warning.base;
      case "alert_caution":
        return context.theme.text.feedback.error.base;
      case "table":
        return context.theme.markdown.code;
      case "list":
        return context.theme.markdown.text;
      default:
        return context.theme.markdown.text;
    }
  };
  const activeSummary = () => loaded()?.artifact ?? artifacts().find((a) => a.name === selectedName());
  const headerTitle = () => {
    const active = activeSummary();
    if (active) {
      const reviewTag = active.requestFeedback ? " [review]" : "";
      return `${active.name}${reviewTag}`;
    }
    const cid = cascadeId();
    return cid ? `artifacts \xB7 ${cid.slice(0, 8)}` : "artifacts";
  };
  const metaLine = () => {
    const doc = loaded();
    if (!doc)
      return "";
    const parts = [formatBytes(doc.artifact.sizeBytes), doc.isBinary ? "binary" : `${doc.lineCount} lines`, formatShortAge(doc.artifact.updatedAt)];
    if (doc.truncated)
      parts.push("TRUNCATED");
    return parts.join(" \xB7 ");
  };
  return (() => {
    var _el$ = _$createElement("box"), _el$2 = _$createElement("box"), _el$3 = _$createElement("box"), _el$4 = _$createElement("text"), _el$5 = _$createElement("box"), _el$7 = _$createElement("text"), _el$9 = _$createElement("box"), _el$0 = _$createElement("box"), _el$1 = _$createElement("text"), _el$12 = _$createElement("text"), _el$14 = _$createElement("text"), _el$18 = _$createElement("box"), _el$19 = _$createElement("text"), _el$21 = _$createElement("text"), _el$22 = _$createElement("box"), _el$25 = _$createElement("box"), _el$28 = _$createElement("box"), _el$29 = _$createElement("text");
    _$insertNode(_el$, _el$2);
    _$insertNode(_el$, _el$22);
    _$insertNode(_el$, _el$28);
    _$setProp(_el$, "flexDirection", "column");
    _$setProp(_el$, "width", "100%");
    _$setProp(_el$, "height", "100%");
    _$setProp(_el$, "onMouseDown", () => props.panel.focus());
    _$insertNode(_el$2, _el$3);
    _$insertNode(_el$2, _el$9);
    _$setProp(_el$2, "flexDirection", "column");
    _$setProp(_el$2, "flexShrink", 0);
    _$setProp(_el$2, "width", "100%");
    _$setProp(_el$2, "paddingLeft", 1);
    _$setProp(_el$2, "paddingRight", 1);
    _$setProp(_el$2, "border", true);
    _$insertNode(_el$3, _el$4);
    _$insertNode(_el$3, _el$5);
    _$setProp(_el$3, "flexDirection", "row");
    _$setProp(_el$3, "justifyContent", "space-between");
    _$setProp(_el$3, "width", "100%");
    _$setProp(_el$4, "wrapMode", "none");
    _$insert(_el$4, () => truncate(headerTitle(), Math.max(14, props.panel.width - 18)));
    _$insertNode(_el$5, _el$7);
    _$setProp(_el$5, "flexDirection", "row");
    _$setProp(_el$5, "gap", 1);
    _$setProp(_el$5, "flexShrink", 0);
    _$insert(_el$5, _$createComponent(Show, {
      get when() {
        return artifacts().length > 0;
      },
      get children() {
        var _el$6 = _$createElement("text");
        _$setProp(_el$6, "wrapMode", "none");
        _$insert(_el$6, () => `${Math.max(1, selectedIndex() + 1)}/${artifacts().length}`);
        _$effect((_$p) => _$setProp(_el$6, "fg", context.theme.text.faint, _$p));
        return _el$6;
      }
    }), _el$7);
    _$insertNode(_el$7, _$createTextNode(`[x]`));
    _$setProp(_el$7, "wrapMode", "none");
    _$setProp(_el$7, "onMouseDown", () => props.panel.close());
    _$insertNode(_el$9, _el$0);
    _$insertNode(_el$9, _el$18);
    _$setProp(_el$9, "flexDirection", "row");
    _$setProp(_el$9, "justifyContent", "space-between");
    _$setProp(_el$9, "width", "100%");
    _$insertNode(_el$0, _el$1);
    _$insertNode(_el$0, _el$12);
    _$insertNode(_el$0, _el$14);
    _$setProp(_el$0, "flexDirection", "row");
    _$setProp(_el$0, "gap", 1);
    _$setProp(_el$0, "flexShrink", 1);
    _$insertNode(_el$1, _$createTextNode(`[o] list`));
    _$setProp(_el$1, "wrapMode", "none");
    _$setProp(_el$1, "onMouseDown", () => props.onPickArtifact());
    _$insert(_el$0, _$createComponent(Show, {
      get when() {
        return loaded()?.artifact.kind === "markdown";
      },
      get children() {
        var _el$11 = _$createElement("text");
        _$setProp(_el$11, "wrapMode", "none");
        _$setProp(_el$11, "onMouseDown", () => setRawMode((v) => !v));
        _$insert(_el$11, () => rawMode() ? "[w] raw" : "[w] md");
        _$effect((_$p) => _$setProp(_el$11, "fg", rawMode() ? context.theme.text.feedback.info.base : context.theme.text.muted, _$p));
        return _el$11;
      }
    }), _el$12);
    _$insertNode(_el$12, _$createTextNode(`[y] copy`));
    _$setProp(_el$12, "wrapMode", "none");
    _$setProp(_el$12, "onMouseDown", () => handleCopyContent());
    _$insertNode(_el$14, _$createTextNode(`[c] path`));
    _$setProp(_el$14, "wrapMode", "none");
    _$setProp(_el$14, "onMouseDown", () => handleCopyPath());
    _$insert(_el$0, _$createComponent(Show, {
      get when() {
        return hasFileViewer();
      },
      get children() {
        var _el$16 = _$createElement("text");
        _$insertNode(_el$16, _$createTextNode(`[v] viewer`));
        _$setProp(_el$16, "wrapMode", "none");
        _$setProp(_el$16, "onMouseDown", () => handleOpenInFileViewer());
        _$effect((_$p) => _$setProp(_el$16, "fg", context.theme.text.feedback.info.base, _$p));
        return _el$16;
      }
    }), null);
    _$insertNode(_el$18, _el$19);
    _$insertNode(_el$18, _el$21);
    _$setProp(_el$18, "flexDirection", "row");
    _$setProp(_el$18, "gap", 1);
    _$setProp(_el$18, "flexShrink", 0);
    _$insertNode(_el$19, _$createTextNode(`[r]`));
    _$setProp(_el$19, "wrapMode", "none");
    _$setProp(_el$19, "onMouseDown", () => void refreshList(selectedName()));
    _$setProp(_el$21, "wrapMode", "none");
    _$setProp(_el$21, "onMouseDown", () => props.panel.toggleFullscreen());
    _$insert(_el$21, () => props.panel.presentation === "fullscreen" ? "[f] pane" : "[f] full");
    _$insertNode(_el$22, _el$25);
    _$setProp(_el$22, "flexDirection", "row");
    _$setProp(_el$22, "flexGrow", 1);
    _$setProp(_el$22, "minHeight", 0);
    _$setProp(_el$22, "width", "100%");
    _$insert(_el$22, _$createComponent(Show, {
      get when() {
        return showSideList();
      },
      get children() {
        var _el$23 = _$createElement("box"), _el$24 = _$createElement("scrollbox");
        _$insertNode(_el$23, _el$24);
        _$setProp(_el$23, "flexDirection", "column");
        _$setProp(_el$23, "height", "100%");
        _$setProp(_el$23, "flexShrink", 0);
        _$setProp(_el$23, "border", true);
        _$setProp(_el$23, "onMouseDown", () => {
          props.panel.focus();
          setSubFocus("list");
        });
        var _ref$ = listScrollRef;
        typeof _ref$ === "function" ? _$use(_ref$, _el$24) : listScrollRef = _el$24;
        _$setProp(_el$24, "width", "100%");
        _$setProp(_el$24, "flexGrow", 1);
        _$setProp(_el$24, "minHeight", 0);
        _$insert(_el$24, _$createComponent(For, {
          get each() {
            return artifacts();
          },
          children: (item) => {
            const isSel = () => selectedName() === item.name;
            const rowMax = () => Math.max(12, listWidth() - 4);
            return (() => {
              var _el$30 = _$createElement("box"), _el$31 = _$createElement("text"), _el$32 = _$createElement("text");
              _$insertNode(_el$30, _el$31);
              _$insertNode(_el$30, _el$32);
              _$setProp(_el$30, "flexDirection", "column");
              _$setProp(_el$30, "width", "100%");
              _$setProp(_el$30, "paddingLeft", 1);
              _$setProp(_el$30, "paddingRight", 1);
              _$setProp(_el$30, "onMouseDown", () => {
                props.panel.focus();
                setSubFocus("list");
                if (selectedName() !== item.name) {
                  setSelectedName(item.name);
                  loadContent(item.name);
                }
              });
              _$setProp(_el$31, "wrapMode", "none");
              _$insert(_el$31, () => truncate(`${isSel() ? "\u25B8 " : "  "}${item.name}`, rowMax()));
              _$setProp(_el$32, "wrapMode", "none");
              _$insert(_el$32, () => truncate(`  ${formatShortAge(item.updatedAt)} \xB7 ${formatBytes(item.sizeBytes)}${item.requestFeedback ? " \xB7 review" : ""}`, rowMax()));
              _$effect((_p$) => {
                var _v$16 = isSel() ? context.theme.background.raised.high : undefined, _v$17 = isSel() ? context.theme.text.action.primary.base : item.requestFeedback ? context.theme.text.feedback.info.base : context.theme.text.base, _v$18 = context.theme.text.faint;
                _v$16 !== _p$.e && (_p$.e = _$setProp(_el$30, "backgroundColor", _v$16, _p$.e));
                _v$17 !== _p$.t && (_p$.t = _$setProp(_el$31, "fg", _v$17, _p$.t));
                _v$18 !== _p$.a && (_p$.a = _$setProp(_el$32, "fg", _v$18, _p$.a));
                return _p$;
              }, {
                e: undefined,
                t: undefined,
                a: undefined
              });
              return _el$30;
            })();
          }
        }));
        _$effect((_p$) => {
          var _v$ = listWidth(), _v$2 = props.panel.focused && subFocus() === "list" ? context.theme.text.action.primary.base : context.theme.border.base, _v$3 = context.theme.background.raised.base;
          _v$ !== _p$.e && (_p$.e = _$setProp(_el$23, "width", _v$, _p$.e));
          _v$2 !== _p$.t && (_p$.t = _$setProp(_el$23, "borderColor", _v$2, _p$.t));
          _v$3 !== _p$.a && (_p$.a = _$setProp(_el$23, "backgroundColor", _v$3, _p$.a));
          return _p$;
        }, {
          e: undefined,
          t: undefined,
          a: undefined
        });
        return _el$23;
      }
    }), _el$25);
    _$setProp(_el$25, "flexDirection", "column");
    _$setProp(_el$25, "flexGrow", 1);
    _$setProp(_el$25, "minHeight", 0);
    _$setProp(_el$25, "border", true);
    _$setProp(_el$25, "onMouseDown", () => {
      props.panel.focus();
      setSubFocus("content");
    });
    _$insert(_el$25, _$createComponent(Show, {
      get when() {
        return error();
      },
      get children() {
        var _el$26 = _$createElement("box"), _el$27 = _$createElement("text");
        _$insertNode(_el$26, _el$27);
        _$setProp(_el$26, "padding", 1);
        _$insert(_el$27, error);
        _$effect((_$p) => _$setProp(_el$27, "fg", context.theme.text.feedback.error.base, _$p));
        return _el$26;
      }
    }), null);
    _$insert(_el$25, _$createComponent(Show, {
      get when() {
        return loaded();
      },
      get fallback() {
        return (() => {
          var _el$33 = _$createElement("box"), _el$34 = _$createElement("text"), _el$35 = _$createElement("text");
          _$insertNode(_el$33, _el$34);
          _$insertNode(_el$33, _el$35);
          _$setProp(_el$33, "flexDirection", "column");
          _$setProp(_el$33, "padding", 1);
          _$setProp(_el$33, "gap", 1);
          _$setProp(_el$33, "flexGrow", 1);
          _$insert(_el$34, () => loading() ? "Loading artifact\u2026" : "No artifacts found for this agy session.");
          _$insert(_el$35, (() => {
            var _c$ = _$memo(() => !!cascadeId());
            return () => _c$() ? `Brain dir: ~/.gemini/antigravity-cli/brain/${cascadeId()}` : "Open or attach an agy session with /agy first.";
          })());
          _$effect((_p$) => {
            var _v$19 = context.theme.text.muted, _v$20 = context.theme.text.faint;
            _v$19 !== _p$.e && (_p$.e = _$setProp(_el$34, "fg", _v$19, _p$.e));
            _v$20 !== _p$.t && (_p$.t = _$setProp(_el$35, "fg", _v$20, _p$.t));
            return _p$;
          }, {
            e: undefined,
            t: undefined
          });
          return _el$33;
        })();
      },
      children: (doc) => [(() => {
        var _el$36 = _$createElement("box"), _el$37 = _$createElement("text");
        _$insertNode(_el$36, _el$37);
        _$setProp(_el$36, "flexDirection", "column");
        _$setProp(_el$36, "flexShrink", 0);
        _$setProp(_el$36, "width", "100%");
        _$setProp(_el$36, "paddingLeft", 1);
        _$setProp(_el$36, "paddingRight", 1);
        _$setProp(_el$37, "wrapMode", "none");
        _$insert(_el$37, () => truncate(metaLine(), Math.max(16, props.panel.width - listWidth() - 4)));
        _$insert(_el$36, _$createComponent(Show, {
          get when() {
            return doc().artifact.summary;
          },
          children: (sum) => (() => {
            var _el$39 = _$createElement("text");
            _$setProp(_el$39, "wrapMode", "word");
            _$insert(_el$39, () => truncate(sum(), 240));
            _$effect((_$p) => _$setProp(_el$39, "fg", context.theme.text.muted, _$p));
            return _el$39;
          })()
        }), null);
        _$effect((_p$) => {
          var _v$21 = context.theme.background.raised.base, _v$22 = context.theme.text.faint;
          _v$21 !== _p$.e && (_p$.e = _$setProp(_el$36, "backgroundColor", _v$21, _p$.e));
          _v$22 !== _p$.t && (_p$.t = _$setProp(_el$37, "fg", _v$22, _p$.t));
          return _p$;
        }, {
          e: undefined,
          t: undefined
        });
        return _el$36;
      })(), _$createComponent(Show, {
        get when() {
          return !doc().isBinary;
        },
        get fallback() {
          return (() => {
            var _el$40 = _$createElement("box"), _el$41 = _$createElement("text"), _el$42 = _$createElement("text"), _el$43 = _$createElement("text"), _el$44 = _$createElement("text");
            _$insertNode(_el$40, _el$41);
            _$insertNode(_el$40, _el$42);
            _$insertNode(_el$40, _el$43);
            _$insertNode(_el$40, _el$44);
            _$setProp(_el$40, "flexDirection", "column");
            _$setProp(_el$40, "padding", 1);
            _$setProp(_el$40, "gap", 1);
            _$setProp(_el$40, "flexGrow", 1);
            _$insert(_el$41, () => `Binary artifact (${doc().artifact.name})`);
            _$insert(_el$42, () => `Size: ${formatBytes(doc().artifact.sizeBytes)} \xB7 Updated: ${formatShortAge(doc().artifact.updatedAt)}`);
            _$setProp(_el$43, "wrapMode", "word");
            _$insert(_el$43, () => `Path: ${doc().artifact.path}`);
            _$insertNode(_el$44, _$createTextNode(`Press [c] to copy file path to clipboard.`));
            _$setProp(_el$44, "onMouseDown", () => handleCopyPath());
            _$effect((_p$) => {
              var _v$23 = context.theme.text.feedback.info.base, _v$24 = context.theme.text.muted, _v$25 = context.theme.text.faint, _v$26 = context.theme.text.action.primary.base;
              _v$23 !== _p$.e && (_p$.e = _$setProp(_el$41, "fg", _v$23, _p$.e));
              _v$24 !== _p$.t && (_p$.t = _$setProp(_el$42, "fg", _v$24, _p$.t));
              _v$25 !== _p$.a && (_p$.a = _$setProp(_el$43, "fg", _v$25, _p$.a));
              _v$26 !== _p$.o && (_p$.o = _$setProp(_el$44, "fg", _v$26, _p$.o));
              return _p$;
            }, {
              e: undefined,
              t: undefined,
              a: undefined,
              o: undefined
            });
            return _el$40;
          })();
        },
        get children() {
          var _el$38 = _$createElement("scrollbox");
          var _ref$2 = contentScrollRef;
          typeof _ref$2 === "function" ? _$use(_ref$2, _el$38) : contentScrollRef = _el$38;
          _$setProp(_el$38, "width", "100%");
          _$setProp(_el$38, "flexGrow", 1);
          _$setProp(_el$38, "minHeight", 0);
          _$setProp(_el$38, "paddingLeft", 1);
          _$setProp(_el$38, "paddingRight", 1);
          _$insert(_el$38, _$createComponent(For, {
            get each() {
              return renderedLines();
            },
            children: (line) => (() => {
              var _el$46 = _$createElement("box"), _el$47 = _$createElement("text");
              _$insertNode(_el$46, _el$47);
              _$setProp(_el$46, "width", "100%");
              _$setProp(_el$47, "wrapMode", "word");
              _$insert(_el$47, () => line.text || " ");
              _$effect((_p$) => {
                var _v$27 = line.kind === "code_line" ? context.theme.background.raised.base : undefined, _v$28 = lineColor(line.kind);
                _v$27 !== _p$.e && (_p$.e = _$setProp(_el$46, "backgroundColor", _v$27, _p$.e));
                _v$28 !== _p$.t && (_p$.t = _$setProp(_el$47, "fg", _v$28, _p$.t));
                return _p$;
              }, {
                e: undefined,
                t: undefined
              });
              return _el$46;
            })()
          }));
          return _el$38;
        }
      })]
    }), null);
    _$insertNode(_el$28, _el$29);
    _$setProp(_el$28, "flexDirection", "row");
    _$setProp(_el$28, "flexShrink", 0);
    _$setProp(_el$28, "justifyContent", "space-between");
    _$setProp(_el$28, "width", "100%");
    _$setProp(_el$28, "paddingLeft", 1);
    _$setProp(_el$28, "paddingRight", 1);
    _$setProp(_el$29, "wrapMode", "none");
    _$insert(_el$29, () => truncate(props.panel.focused ? `\u2191\u2193/jk scroll \xB7 J/K fast \xB7 n/p file \xB7 o list \xB7 w md/raw \xB7 y copy \xB7 c path${hasFileViewer() ? " \xB7 v viewer" : ""} \xB7 r reload \xB7 f full \xB7 esc close` : "click pane to focus \xB7 /artifact", Math.max(18, props.panel.width - 2)));
    _$effect((_p$) => {
      var _v$4 = context.theme.background.base, _v$5 = context.theme.background.raised.base, _v$6 = props.panel.focused ? context.theme.text.action.primary.base : context.theme.border.base, _v$7 = context.theme.text.base, _v$8 = context.theme.text.muted, _v$9 = context.theme.text.action.primary.base, _v$0 = context.theme.text.muted, _v$1 = context.theme.text.faint, _v$10 = context.theme.text.faint, _v$11 = context.theme.text.muted, _v$12 = props.panel.focused && subFocus() === "content" ? context.theme.text.action.primary.base : context.theme.border.base, _v$13 = context.theme.background.base, _v$14 = context.theme.background.raised.base, _v$15 = context.theme.text.faint;
      _v$4 !== _p$.e && (_p$.e = _$setProp(_el$, "backgroundColor", _v$4, _p$.e));
      _v$5 !== _p$.t && (_p$.t = _$setProp(_el$2, "backgroundColor", _v$5, _p$.t));
      _v$6 !== _p$.a && (_p$.a = _$setProp(_el$2, "borderColor", _v$6, _p$.a));
      _v$7 !== _p$.o && (_p$.o = _$setProp(_el$4, "fg", _v$7, _p$.o));
      _v$8 !== _p$.i && (_p$.i = _$setProp(_el$7, "fg", _v$8, _p$.i));
      _v$9 !== _p$.n && (_p$.n = _$setProp(_el$1, "fg", _v$9, _p$.n));
      _v$0 !== _p$.s && (_p$.s = _$setProp(_el$12, "fg", _v$0, _p$.s));
      _v$1 !== _p$.h && (_p$.h = _$setProp(_el$14, "fg", _v$1, _p$.h));
      _v$10 !== _p$.r && (_p$.r = _$setProp(_el$19, "fg", _v$10, _p$.r));
      _v$11 !== _p$.d && (_p$.d = _$setProp(_el$21, "fg", _v$11, _p$.d));
      _v$12 !== _p$.l && (_p$.l = _$setProp(_el$25, "borderColor", _v$12, _p$.l));
      _v$13 !== _p$.u && (_p$.u = _$setProp(_el$25, "backgroundColor", _v$13, _p$.u));
      _v$14 !== _p$.c && (_p$.c = _$setProp(_el$28, "backgroundColor", _v$14, _p$.c));
      _v$15 !== _p$.w && (_p$.w = _$setProp(_el$29, "fg", _v$15, _p$.w));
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
      w: undefined
    });
    return _el$;
  })();
}

// src/ui/history-import.ts
var ID_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
var ID_LENGTH = 26;
function encodeIdentifier(descending, timestamp, seq) {
  const current = BigInt(Math.max(1, Math.trunc(timestamp))) * 0x1000n + BigInt(Math.max(1, seq));
  const value = descending ? ~current : current;
  const timeHex = Array.from({ length: 6 }, (_, index) => Number(value >> BigInt(40 - 8 * index) & 0xffn).toString(16).padStart(2, "0")).join("");
  const randomLen = ID_LENGTH - 12;
  const bytes = new Uint8Array(randomLen);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0;i < randomLen; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const suffix = Array.from(bytes, (b) => ID_CHARS[b % 62]).join("");
  return `${timeHex}${suffix}`;
}
function createOpenCodeSessionId(nowMs = Date.now()) {
  return `ses_${encodeIdentifier(true, nowMs, 1)}`;
}
function createOpenCodeMessageId(tsMs, seq) {
  return `msg_${encodeIdentifier(false, tsMs, seq)}`;
}
function safeParseJsonObject(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {}
  return {};
}
function buildOpenCodeImportPayload(prepared, opts = {}) {
  const nowMs = typeof opts.nowMs === "number" && Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const projectID = opts.projectID?.trim() || "global";
  const sessionID = opts.sessionID?.trim() || createOpenCodeSessionId(nowMs);
  const mode = (prepared.mode || "default").trim().toLowerCase();
  const agent = mode === "plan" ? "plan" : "build";
  const variant = mode === "accept-edits" || mode === "auto" ? mode : undefined;
  const model = {
    providerID: "agy",
    id: prepared.modelId?.trim() || "default",
    ...variant ? { variant } : {}
  };
  const tokens = prepared.tokens ?? {
    input: 0,
    output: 0,
    reasoning: 0,
    cache: { read: 0, write: 0 }
  };
  const rawMsgs = Array.isArray(prepared.messages) ? prepared.messages : [];
  const baseTs = Math.max(1000, nowMs - Math.max(1, rawMsgs.length + 2) * 1000);
  let seq = 0;
  let planToolSeq = 0;
  const nextTs = () => baseTs + ++seq * 1000;
  const outMessages = [];
  let pendingAssistantParts = [];
  let pendingAssistantStartTs = 0;
  const flushAssistant = () => {
    if (pendingAssistantParts.length === 0)
      return;
    const createdTs = pendingAssistantStartTs || nextTs();
    const completedTs = nextTs();
    outMessages.push({
      id: createOpenCodeMessageId(createdTs, seq),
      type: "assistant",
      agent,
      model,
      content: pendingAssistantParts,
      finish: "stop",
      time: {
        created: createdTs,
        completed: completedTs
      }
    });
    pendingAssistantParts = [];
    pendingAssistantStartTs = 0;
  };
  const ensureAssistantStart = () => {
    if (!pendingAssistantStartTs) {
      pendingAssistantStartTs = nextTs();
    }
  };
  for (const m of rawMsgs) {
    if (m.type === "user") {
      flushAssistant();
      const text = (m.text || "").trim();
      if (!text)
        continue;
      const ts = nextTs();
      outMessages.push({
        id: createOpenCodeMessageId(ts, seq),
        type: "user",
        text,
        time: { created: ts }
      });
      continue;
    }
    if (m.type === "thinking") {
      const thinking = (m.thinking || m.text || "").trim();
      if (!thinking)
        continue;
      ensureAssistantStart();
      const ts = nextTs();
      pendingAssistantParts.push({
        type: "reasoning",
        text: thinking,
        time: { created: ts, completed: ts }
      });
      continue;
    }
    if (m.type === "tools") {
      const tools = Array.isArray(m.tools) ? m.tools : [];
      if (tools.length === 0)
        continue;
      ensureAssistantStart();
      for (const tool of tools) {
        const ts = nextTs();
        const resultText = (tool.resultText || tool.title || tool.toolName || "done").trim() || "done";
        pendingAssistantParts.push({
          type: "tool",
          id: tool.callId || `agy-hist-tool-${seq}`,
          name: tool.toolName || "agy_tool",
          executed: true,
          state: {
            status: "completed",
            input: safeParseJsonObject(tool.inputJson || "{}"),
            content: [{ type: "text", text: resultText }]
          },
          time: {
            created: ts,
            completed: ts
          }
        });
      }
      continue;
    }
    if (m.type === "step_plan") {
      const summary = (m.planSummary || "").trim();
      if (!summary)
        continue;
      ensureAssistantStart();
      const ts = nextTs();
      pendingAssistantParts.push({
        type: "tool",
        id: `agy-hist-plan-${++planToolSeq}`,
        name: "todowrite",
        executed: true,
        state: {
          status: "completed",
          input: { summary },
          content: [{ type: "text", text: summary }]
        },
        time: {
          created: ts,
          completed: ts
        }
      });
      continue;
    }
    if (m.type === "error") {
      const text = (m.text || "").trim();
      if (!text)
        continue;
      ensureAssistantStart();
      pendingAssistantParts.push({
        type: "text",
        text: `**Error:** ${text}`
      });
      continue;
    }
    const thinking = (m.thinking || "").trim();
    const text = (m.text || "").trim();
    if (!thinking && !text)
      continue;
    ensureAssistantStart();
    if (thinking) {
      const ts = nextTs();
      pendingAssistantParts.push({
        type: "reasoning",
        text: thinking,
        time: { created: ts, completed: ts }
      });
    }
    if (text) {
      pendingAssistantParts.push({
        type: "text",
        text
      });
    }
  }
  flushAssistant();
  for (let i = outMessages.length - 1;i >= 0; i--) {
    const msg = outMessages[i];
    if (msg.type === "assistant") {
      msg.tokens = tokens;
      break;
    }
  }
  const idleTs = nextTs();
  outMessages.push({
    id: createOpenCodeMessageId(idleTs, seq),
    type: "idle",
    outcome: "succeeded",
    time: { created: idleTs }
  });
  return {
    info: {
      id: sessionID,
      projectID,
      agent,
      model,
      cost: 0,
      tokens,
      outcome: "succeeded",
      time: {
        created: baseTs,
        updated: idleTs,
        idle: idleTs
      },
      title: prepared.title || `agy ${prepared.cascadeId.slice(0, 8)}`,
      metadata: {
        agySessionId: prepared.cascadeId
      },
      location: {
        directory: prepared.workspaceDir
      }
    },
    messages: outMessages,
    location: {
      directory: prepared.workspaceDir
    }
  };
}

// src/ui/PendingActionSlot.tsx
import { effect as _$effect2 } from "@opentui/solid";
import { createTextNode as _$createTextNode2 } from "@opentui/solid";
import { insertNode as _$insertNode2 } from "@opentui/solid";
import { insert as _$insert2 } from "@opentui/solid";
import { setProp as _$setProp2 } from "@opentui/solid";
import { createElement as _$createElement2 } from "@opentui/solid";
import { createComponent as _$createComponent2 } from "@opentui/solid";
import { usePlugin as usePlugin2 } from "@opencode/plugin/tui";
import { Show as Show2, createEffect as createEffect2, createMemo as createMemo2, createSignal as createSignal2, onCleanup as onCleanup2, onMount } from "solid-js";

// src/ui/mouse.ts
function createClickHandlers(onClick) {
  let pressed = false;
  return {
    onMouseDown(event) {
      if (event.button !== 0)
        return;
      pressed = true;
      event.stopPropagation();
    },
    onMouseUp(event) {
      const wasPressed = pressed;
      pressed = false;
      if (!wasPressed || event.button !== 0)
        return;
      const target = event.currentTarget;
      if (target && target.width > 0 && target.height > 0 && (event.x < target.x || event.x >= target.x + target.width || event.y < target.y || event.y >= target.y + target.height)) {
        return;
      }
      event.stopPropagation();
      onClick();
    }
  };
}

// src/ui/PendingActionSlot.tsx
function summarizePending(state) {
  if (!state)
    return null;
  if (state.interaction) {
    const pi = state.interaction;
    const title = pi.title?.trim() || `${pi.type.replace(/_/g, " ")} approval`;
    const rawDetail = pi.target?.trim() || pi.description?.trim() || "";
    const detail = rawDetail && rawDetail !== title ? rawDetail : "";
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
  const context = usePlugin2();
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default());
  const [pending, setPending] = createSignal2(null);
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
  createEffect2(() => {
    const sid = props.sessionID;
    refresh(sid);
  });
  onMount(() => {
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
        if (curSid) {
          context.data.session.form.invalidate(curSid);
          context.data.session.form.sync(curSid).catch(() => {});
        }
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
    onCleanup2(() => {
      unsubPending();
      unsubCleared();
      unsubForm();
    });
  });
  const bannerInfo = createMemo2(() => {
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
  const openApprovalClick = createClickHandlers(() => props.onOpenApproval(props.sessionID));
  return _$createComponent2(Show2, {
    get when() {
      return bannerInfo();
    },
    children: (info) => (() => {
      var _el$ = _$createElement2("box"), _el$2 = _$createElement2("text"), _el$3 = _$createElement2("text");
      _$insertNode2(_el$, _el$2);
      _$insertNode2(_el$, _el$3);
      _$setProp2(_el$, "flexDirection", "row");
      _$setProp2(_el$, "justifyContent", "space-between");
      _$setProp2(_el$, "gap", 1);
      _$setProp2(_el$, "width", "100%");
      _$setProp2(_el$, "paddingLeft", 1);
      _$setProp2(_el$, "paddingRight", 1);
      _$setProp2(_el$, "border", true);
      _$setProp2(_el$2, "wrapMode", "none");
      _$setProp2(_el$2, "selectable", false);
      _$insert2(_el$2, () => truncate(`\u2691 agy waiting: ${info().headline}${info().risk ? ` [${info().risk}]` : ""}${info().detail ? ` \u2014 ${info().detail}` : ""}`, 92));
      _$insertNode2(_el$3, _$createTextNode2(`[click or /agy-approve]`));
      _$setProp2(_el$3, "flexShrink", 0);
      _$setProp2(_el$3, "wrapMode", "none");
      _$setProp2(_el$3, "selectable", false);
      _$effect2((_p$) => {
        var _v$ = context.theme.text.feedback.warning.base, _v$2 = context.theme.background.feedback.warning.base, { onMouseDown: _v$3, onMouseUp: _v$4 } = openApprovalClick, _v$5 = context.theme.text.feedback.warning.base, _v$6 = context.theme.text.action.primary.base;
        _v$ !== _p$.e && (_p$.e = _$setProp2(_el$, "borderColor", _v$, _p$.e));
        _v$2 !== _p$.t && (_p$.t = _$setProp2(_el$, "backgroundColor", _v$2, _p$.t));
        _v$3 !== _p$.a && (_p$.a = _$setProp2(_el$, "onMouseDown", _v$3, _p$.a));
        _v$4 !== _p$.o && (_p$.o = _$setProp2(_el$, "onMouseUp", _v$4, _p$.o));
        _v$5 !== _p$.i && (_p$.i = _$setProp2(_el$2, "fg", _v$5, _p$.i));
        _v$6 !== _p$.n && (_p$.n = _$setProp2(_el$3, "fg", _v$6, _p$.n));
        return _p$;
      }, {
        e: undefined,
        t: undefined,
        a: undefined,
        o: undefined,
        i: undefined,
        n: undefined
      });
      return _el$;
    })()
  });
}

// src/ui/StatusSlots.tsx
import { memo as _$memo2 } from "@opentui/solid";
import { createTextNode as _$createTextNode3 } from "@opentui/solid";
import { createComponent as _$createComponent3 } from "@opentui/solid";
import { effect as _$effect3 } from "@opentui/solid";
import { insertNode as _$insertNode3 } from "@opentui/solid";
import { insert as _$insert3 } from "@opentui/solid";
import { setProp as _$setProp3 } from "@opentui/solid";
import { createElement as _$createElement3 } from "@opentui/solid";
import { usePlugin as usePlugin3 } from "@opencode/plugin/tui";
import { For as For2, Show as Show3, createEffect as createEffect3, createSignal as createSignal3, onCleanup as onCleanup3, onMount as onMount2 } from "solid-js";

// src/ui/usage-format.ts
function shortenUsageGroupName(name) {
  const clean = String(name || "").replace(/\s+/g, " ").trim();
  if (!clean)
    return "Quota";
  const lower = clean.toLowerCase();
  if (lower === "gemini models")
    return "Gemini";
  if (lower === "claude and gpt models" || lower === "claude & gpt models")
    return "Claude/GPT";
  const stripped = clean.replace(/\s+models?$/i, "").trim() || clean;
  return stripped.length > 20 ? `${stripped.slice(0, 19)}\u2026` : stripped;
}
function formatUsageWindow(bucket) {
  const raw = `${bucket.window || ""} ${bucket.id || ""} ${bucket.name || ""}`.toLowerCase();
  if (/\b(5h|5-?hour|five\s+hour)\b/.test(raw) || raw.includes("-5h"))
    return "5h";
  if (/\b(weekly|7d|week)\b/.test(raw) || raw.includes("-weekly"))
    return "7d";
  if (/\b(daily|24h|1d|day)\b/.test(raw) || raw.includes("-daily"))
    return "1d";
  const w = String(bucket.window || "").trim();
  if (w)
    return w.length > 4 ? w.slice(0, 4) : w;
  return "--";
}
function formatUsageResetCountdown(resetTime, nowMs = Date.now()) {
  if (!resetTime)
    return "";
  const targetMs = Date.parse(resetTime);
  if (!Number.isFinite(targetMs))
    return "";
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0)
    return "now";
  const totalMinutes = Math.max(1, Math.round(diffMs / 60000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor(totalMinutes % (60 * 24) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return hours > 0 ? `${days}d${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h${minutes}m` : `${hours}h`;
  }
  return `${minutes}m`;
}
function renderQuotaBar(remainingFraction, width = 10) {
  const safeWidth = Math.max(1, Math.floor(width));
  const clamped = Number.isFinite(remainingFraction) ? Math.max(0, Math.min(1, remainingFraction)) : 0;
  let filled = Math.round(clamped * safeWidth);
  if (clamped > 0 && filled === 0)
    filled = 1;
  if (clamped < 1 && filled === safeWidth && Math.round(clamped * 100) < 100) {
    filled = Math.max(0, safeWidth - 1);
  }
  return `${"\u2588".repeat(filled)}${"\u2591".repeat(safeWidth - filled)}`;
}
function usageHealthLevel(remainingPercent) {
  if (!Number.isFinite(remainingPercent) || remainingPercent <= 15)
    return "error";
  if (remainingPercent <= 40)
    return "warn";
  return "ok";
}
function windowSortRank(bucket) {
  const label = formatUsageWindow(bucket);
  if (label === "5h")
    return 0;
  if (label === "1d")
    return 1;
  if (label === "7d")
    return 2;
  return 3;
}
function orderUsageBuckets(buckets) {
  return [...buckets].sort((a, b) => windowSortRank(a) - windowSortRank(b));
}
function formatUsageBucketRow(bucket, nowMs = Date.now(), barWidth = 10) {
  const pct = Math.max(0, Math.min(100, Math.round(bucket.remainingPercent)));
  const windowLabel = formatUsageWindow(bucket).padEnd(2, " ");
  const bar = renderQuotaBar(bucket.remainingFraction, barWidth);
  const pctText = `${pct}%`.padStart(4, " ");
  const resetText = formatUsageResetCountdown(bucket.resetTime, nowMs);
  const health = usageHealthLevel(pct);
  return {
    windowLabel,
    bar,
    pctText,
    resetText,
    health
  };
}

// src/ui/StatusSlots.tsx
var SLOT_POLL_INTERVAL_MS = 20000;
var USAGE_POLL_INTERVAL_MS = 120000;
var USAGE_TICK_INTERVAL_MS = 30000;
var USAGE_POST_TURN_DEBOUNCE_MS = 2500;
var USAGE_POST_TURN_MIN_INTERVAL_MS = 30000;
var [sharedStatus, setSharedStatus] = createSignal3(null);
var [sharedUsage, setSharedUsage] = createSignal3(null);
var [usageLoading, setUsageLoading] = createSignal3(false);
var [usageError, setUsageError] = createSignal3(null);
var [usageNowMs, setUsageNowMs] = createSignal3(Date.now());
var activeSubscribers = 0;
var pollTimer = null;
var unsubscribeStatusEvent = null;
var inflight = false;
var activeUsageSubscribers = 0;
var usagePollTimer = null;
var usageTickTimer = null;
var usagePostTurnTimer = null;
var unsubscribeUsageEvent = null;
var unsubscribeUsageTurnEvent = null;
var usageInflight = false;
var lastUsageFetchAt = 0;
function getSharedGatewayStatus() {
  return sharedStatus();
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
async function fetchSharedUsage(context, opts = {}) {
  if (usageInflight)
    return;
  usageInflight = true;
  setUsageLoading(true);
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default());
  try {
    const res = await rpc.usageGet(opts.force ? {
      force: true
    } : {});
    setSharedUsage(res);
    setUsageError(null);
    setUsageNowMs(Date.now());
    lastUsageFetchAt = Date.now();
  } catch (err) {
    const msg = formatRpcError(err);
    setUsageError(msg);
    if (opts.notifyOnError) {
      context.ui.toast.show({
        title: "Antigravity usage",
        message: msg,
        variant: "error",
        duration: 3000
      });
    }
  } finally {
    usageInflight = false;
    setUsageLoading(false);
  }
}
function subscribeSharedUsage(context) {
  activeUsageSubscribers += 1;
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default());
  if (activeUsageSubscribers === 1) {
    fetchSharedUsage(context);
    usagePollTimer = setInterval(() => void fetchSharedUsage(context), USAGE_POLL_INTERVAL_MS);
    usagePollTimer.unref?.();
    usageTickTimer = setInterval(() => setUsageNowMs(Date.now()), USAGE_TICK_INTERVAL_MS);
    usageTickTimer.unref?.();
    unsubscribeUsageEvent = rpc.on("usage.updated", (event) => {
      const here = context.location?.directory;
      if (here && event.location?.directory && event.location.directory !== here)
        return;
      setSharedUsage(event.data);
      setUsageError(null);
      setUsageNowMs(Date.now());
      lastUsageFetchAt = Date.now();
    });
    unsubscribeUsageTurnEvent = context.data.listen(({
      details: event
    }) => {
      if (event.type !== "session.execution.succeeded")
        return;
      if (context.ui.model.current()?.providerID !== "agy")
        return;
      if (Date.now() - lastUsageFetchAt < USAGE_POST_TURN_MIN_INTERVAL_MS)
        return;
      if (usagePostTurnTimer)
        clearTimeout(usagePostTurnTimer);
      usagePostTurnTimer = setTimeout(() => {
        usagePostTurnTimer = null;
        fetchSharedUsage(context, {
          force: true
        });
      }, USAGE_POST_TURN_DEBOUNCE_MS);
      usagePostTurnTimer.unref?.();
    });
  }
  let released = false;
  return () => {
    if (released)
      return;
    released = true;
    activeUsageSubscribers = Math.max(0, activeUsageSubscribers - 1);
    if (activeUsageSubscribers === 0) {
      if (usagePollTimer) {
        clearInterval(usagePollTimer);
        usagePollTimer = null;
      }
      if (usageTickTimer) {
        clearInterval(usageTickTimer);
        usageTickTimer = null;
      }
      if (usagePostTurnTimer) {
        clearTimeout(usagePostTurnTimer);
        usagePostTurnTimer = null;
      }
      if (unsubscribeUsageEvent) {
        unsubscribeUsageEvent();
        unsubscribeUsageEvent = null;
      }
      if (unsubscribeUsageTurnEvent) {
        unsubscribeUsageTurnEvent();
        unsubscribeUsageTurnEvent = null;
      }
    }
  };
}
function AgyPromptFooterSlot(props) {
  const context = usePlugin3();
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
  createEffect3(() => {
    const sid = props.sessionID;
    if (!isAgyModel())
      return;
    refreshBinding(sid);
  });
  onMount2(() => {
    const release = subscribeSharedGatewayStatus(context);
    const unsub = rpc.on("session.bound", (event) => {
      const here = context.location?.directory;
      if (here && event.location?.directory && event.location.directory !== here)
        return;
      const payload = event.data;
      if (typeof payload.skipPermissions === "boolean") {
        setBinding((prev) => prev ? {
          ...prev,
          skipPermissions: payload.skipPermissions
        } : prev);
      }
      const sid = props.sessionID;
      if (!payload.sessionID || !sid || payload.sessionID === sid) {
        refreshBinding(sid);
      }
    });
    onCleanup3(() => {
      release();
      unsub();
    });
  });
  const skipPermissions = () => Boolean(binding()?.skipPermissions ?? sharedStatus()?.skipPermissions);
  const isRunning = () => Boolean(props.sessionID && context.data.session.status(props.sessionID) === "running");
  const compact = () => isRunning() || !props.showDetails;
  const label = () => {
    if (compact()) {
      return skipPermissions() ? "!skip" : "agy";
    }
    const cid = binding()?.cascadeId;
    if (skipPermissions()) {
      return cid ? `!skip:${cid.slice(0, 8)}` : "!skip";
    }
    return cid ? `agy:${cid.slice(0, 8)}` : "agy";
  };
  const fg = () => skipPermissions() ? context.theme.text.feedback.warning.base : context.theme.text.muted;
  const trafficClick = createClickHandlers(() => context.keymap.dispatch("agy.traffic"));
  return _$createComponent3(Show3, {
    get when() {
      return isAgyModel();
    },
    get children() {
      var _el$ = _$createElement3("box"), _el$2 = _$createElement3("text");
      _$insertNode3(_el$, _el$2);
      _$setProp3(_el$, "flexShrink", 1);
      _$setProp3(_el$2, "wrapMode", "none");
      _$setProp3(_el$2, "selectable", false);
      _$insert3(_el$2, () => ` \xB7 ${label()}`);
      _$effect3((_p$) => {
        var { onMouseDown: _v$, onMouseUp: _v$2 } = trafficClick, _v$3 = fg();
        _v$ !== _p$.e && (_p$.e = _$setProp3(_el$, "onMouseDown", _v$, _p$.e));
        _v$2 !== _p$.t && (_p$.t = _$setProp3(_el$, "onMouseUp", _v$2, _p$.t));
        _v$3 !== _p$.a && (_p$.a = _$setProp3(_el$2, "fg", _v$3, _p$.a));
        return _p$;
      }, {
        e: undefined,
        t: undefined,
        a: undefined
      });
      return _el$;
    }
  });
}
function AgySidebarSlot(props) {
  const context = usePlugin3();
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
  onMount2(() => {
    const release = subscribeSharedGatewayStatus(context);
    const releaseUsage = subscribeSharedUsage(context);
    const unsubBound = rpc.on("session.bound", (event) => {
      const here = context.location?.directory;
      if (here && event.location?.directory && event.location.directory !== here)
        return;
      const payload = event.data;
      if (typeof payload.skipPermissions === "boolean") {
        setBinding((prev) => prev ? {
          ...prev,
          skipPermissions: payload.skipPermissions
        } : prev);
      }
      const sid = props.sessionID;
      if (!payload.sessionID || !sid || payload.sessionID === sid) {
        refreshBinding(sid);
      }
    });
    onCleanup3(() => {
      release();
      releaseUsage();
      unsubBound();
    });
  });
  createEffect3(() => {
    const sid = props.sessionID;
    context.ui.model.current()?.providerID;
    refreshBinding(sid);
  });
  const isAgyActive = () => context.ui.model.current()?.providerID === "agy" || Boolean(binding()?.cascadeId);
  const skipPermissions = () => Boolean(binding()?.skipPermissions ?? sharedStatus()?.skipPermissions);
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
  const restorePermissions = async () => {
    if (props.onRestorePermissions) {
      props.onRestorePermissions();
      return;
    }
    try {
      const res = await rpc.skipPermissionsSet({
        enabled: false
      });
      context.ui.toast.show({
        title: "Antigravity",
        message: res.restarted ? "Normal agy acp permissions restored" : "Already using normal interactive permissions",
        variant: "info",
        duration: 2800
      });
    } catch (err) {
      context.ui.toast.show({
        title: "Antigravity",
        message: formatRpcError(err),
        variant: "error"
      });
    }
  };
  const copyAttachCmd = async () => {
    const cid = binding()?.cascadeId;
    if (!cid)
      return;
    const cmd = skipPermissions() ? `agy --dangerously-skip-permissions --resume ${cid}` : `agy --resume ${cid}`;
    const ok = await copyToClipboard(cmd);
    context.ui.toast.show({
      title: "Antigravity",
      message: ok ? `Copied: ${cmd}` : cmd,
      variant: ok ? "success" : "info",
      duration: 2500
    });
  };
  const activeMode = () => {
    const cur = context.ui.model.current();
    if (cur?.providerID === "agy") {
      const sid = props.sessionID;
      const agent = sid ? (context.data.session.get(sid)?.agent || "").toLowerCase() : "";
      if (agent === "plan" || agent === "agy-plan")
        return "plan";
      if (cur.variant === "accept-edits" || cur.variant === "auto")
        return cur.variant;
      return "default";
    }
    return binding()?.mode || "default";
  };
  const openClick = createClickHandlers(() => context.keymap.dispatch("agy.open"));
  const attachClick = createClickHandlers(() => context.keymap.dispatch("agy.open"));
  const restoreClick = createClickHandlers(() => void restorePermissions());
  const copyClick = createClickHandlers(() => void copyAttachCmd());
  const modeClick = createClickHandlers(() => context.keymap.dispatch("agy.mode"));
  const effortClick = createClickHandlers(() => context.keymap.dispatch("agy.effort"));
  const trafficClick = createClickHandlers(() => context.keymap.dispatch("agy.traffic"));
  const artifactClick = createClickHandlers(() => context.keymap.dispatch("agy.artifact"));
  const usageRefreshClick = createClickHandlers(() => void fetchSharedUsage(context, {
    force: true,
    notifyOnError: true
  }));
  const usageHealthColor = (health) => {
    if (health === "error")
      return context.theme.text.feedback.error.base;
    if (health === "warn")
      return context.theme.text.feedback.warning.base;
    return context.theme.text.feedback.success.base;
  };
  const usageHeaderLabel = () => {
    const tier = sharedStatus()?.tierName;
    const tierSuffix = tier ? ` \xB7 ${tier}` : "";
    if (usageLoading())
      return `Usage \u2026${tierSuffix}`;
    if (usageError() && sharedUsage())
      return `Usage \u21BB (stale)${tierSuffix}`;
    return `Usage \u21BB${tierSuffix}`;
  };
  return (() => {
    var _el$3 = _$createElement3("box"), _el$4 = _$createElement3("box"), _el$5 = _$createElement3("text"), _el$20 = _$createElement3("box"), _el$21 = _$createElement3("box"), _el$22 = _$createElement3("text");
    _$insertNode3(_el$3, _el$4);
    _$insertNode3(_el$3, _el$20);
    _$setProp3(_el$3, "flexDirection", "column");
    _$setProp3(_el$3, "paddingLeft", 1);
    _$setProp3(_el$3, "paddingRight", 1);
    _$setProp3(_el$3, "marginTop", 1);
    _$insertNode3(_el$4, _el$5);
    _$setProp3(_el$5, "selectable", false);
    _$insert3(_el$5, label);
    _$insert3(_el$3, _$createComponent3(Show3, {
      get when() {
        return skipPermissions();
      },
      get children() {
        var _el$6 = _$createElement3("box"), _el$7 = _$createElement3("text");
        _$insertNode3(_el$6, _el$7);
        _$insertNode3(_el$7, _$createTextNode3(`\u26A0 skip-perms (click to restore)`));
        _$setProp3(_el$7, "selectable", false);
        _$effect3((_p$) => {
          var { onMouseDown: _v$4, onMouseUp: _v$5 } = restoreClick, _v$6 = context.theme.text.feedback.warning.base;
          _v$4 !== _p$.e && (_p$.e = _$setProp3(_el$6, "onMouseDown", _v$4, _p$.e));
          _v$5 !== _p$.t && (_p$.t = _$setProp3(_el$6, "onMouseUp", _v$5, _p$.t));
          _v$6 !== _p$.a && (_p$.a = _$setProp3(_el$7, "fg", _v$6, _p$.a));
          return _p$;
        }, {
          e: undefined,
          t: undefined,
          a: undefined
        });
        return _el$6;
      }
    }), _el$20);
    _$insert3(_el$3, _$createComponent3(Show3, {
      get when() {
        return isAgyActive();
      },
      get fallback() {
        return (() => {
          var _el$23 = _$createElement3("box"), _el$24 = _$createElement3("text");
          _$insertNode3(_el$23, _el$24);
          _$insertNode3(_el$24, _$createTextNode3(`/agy to attach`));
          _$setProp3(_el$24, "selectable", false);
          _$effect3((_p$) => {
            var { onMouseDown: _v$23, onMouseUp: _v$24 } = attachClick, _v$25 = context.theme.text.faint;
            _v$23 !== _p$.e && (_p$.e = _$setProp3(_el$23, "onMouseDown", _v$23, _p$.e));
            _v$24 !== _p$.t && (_p$.t = _$setProp3(_el$23, "onMouseUp", _v$24, _p$.t));
            _v$25 !== _p$.a && (_p$.a = _$setProp3(_el$24, "fg", _v$25, _p$.a));
            return _p$;
          }, {
            e: undefined,
            t: undefined,
            a: undefined
          });
          return _el$23;
        })();
      },
      get children() {
        return [_$createComponent3(Show3, {
          get when() {
            return binding()?.cascadeId;
          },
          children: (cid) => (() => {
            var _el$26 = _$createElement3("box"), _el$27 = _$createElement3("text");
            _$insertNode3(_el$26, _el$27);
            _$setProp3(_el$27, "selectable", false);
            _$insert3(_el$27, () => `session ${cid().slice(0, 8)} (click to copy)`);
            _$effect3((_p$) => {
              var { onMouseDown: _v$26, onMouseUp: _v$27 } = copyClick, _v$28 = context.theme.text.muted;
              _v$26 !== _p$.e && (_p$.e = _$setProp3(_el$26, "onMouseDown", _v$26, _p$.e));
              _v$27 !== _p$.t && (_p$.t = _$setProp3(_el$26, "onMouseUp", _v$27, _p$.t));
              _v$28 !== _p$.a && (_p$.a = _$setProp3(_el$27, "fg", _v$28, _p$.a));
              return _p$;
            }, {
              e: undefined,
              t: undefined,
              a: undefined
            });
            return _el$26;
          })()
        }), (() => {
          var _el$9 = _$createElement3("box"), _el$0 = _$createElement3("text");
          _$insertNode3(_el$9, _el$0);
          _$setProp3(_el$0, "selectable", false);
          _$insert3(_el$0, () => `mode: ${activeMode()} (/agy-mode)`);
          _$effect3((_p$) => {
            var { onMouseDown: _v$7, onMouseUp: _v$8 } = modeClick, _v$9 = activeMode() === "plan" ? context.theme.text.feedback.info.base : context.theme.text.faint;
            _v$7 !== _p$.e && (_p$.e = _$setProp3(_el$9, "onMouseDown", _v$7, _p$.e));
            _v$8 !== _p$.t && (_p$.t = _$setProp3(_el$9, "onMouseUp", _v$8, _p$.t));
            _v$9 !== _p$.a && (_p$.a = _$setProp3(_el$0, "fg", _v$9, _p$.a));
            return _p$;
          }, {
            e: undefined,
            t: undefined,
            a: undefined
          });
          return _el$9;
        })(), (() => {
          var _el$1 = _$createElement3("box"), _el$10 = _$createElement3("text");
          _$insertNode3(_el$1, _el$10);
          _$setProp3(_el$10, "selectable", false);
          _$insert3(_el$10, () => `effort: ${binding()?.thoughtLevel || "default"} (/agy-effort)`);
          _$effect3((_p$) => {
            var { onMouseDown: _v$0, onMouseUp: _v$1 } = effortClick, _v$10 = context.theme.text.faint;
            _v$0 !== _p$.e && (_p$.e = _$setProp3(_el$1, "onMouseDown", _v$0, _p$.e));
            _v$1 !== _p$.t && (_p$.t = _$setProp3(_el$1, "onMouseUp", _v$1, _p$.t));
            _v$10 !== _p$.a && (_p$.a = _$setProp3(_el$10, "fg", _v$10, _p$.a));
            return _p$;
          }, {
            e: undefined,
            t: undefined,
            a: undefined
          });
          return _el$1;
        })(), (() => {
          var _el$11 = _$createElement3("box"), _el$12 = _$createElement3("box"), _el$13 = _$createElement3("text");
          _$insertNode3(_el$11, _el$12);
          _$setProp3(_el$11, "flexDirection", "row");
          _$setProp3(_el$11, "gap", 1);
          _$insertNode3(_el$12, _el$13);
          _$insertNode3(_el$13, _$createTextNode3(`/agy-traffic`));
          _$setProp3(_el$13, "selectable", false);
          _$insert3(_el$11, _$createComponent3(Show3, {
            get when() {
              return binding()?.cascadeId;
            },
            get children() {
              return [(() => {
                var _el$15 = _$createElement3("text");
                _$insertNode3(_el$15, _$createTextNode3(`\xB7`));
                _$setProp3(_el$15, "selectable", false);
                _$effect3((_$p) => _$setProp3(_el$15, "fg", context.theme.text.faint, _$p));
                return _el$15;
              })(), (() => {
                var _el$17 = _$createElement3("box"), _el$18 = _$createElement3("text");
                _$insertNode3(_el$17, _el$18);
                _$insertNode3(_el$18, _$createTextNode3(`/artifact`));
                _$setProp3(_el$18, "selectable", false);
                _$effect3((_p$) => {
                  var { onMouseDown: _v$11, onMouseUp: _v$12 } = artifactClick, _v$13 = context.theme.text.faint;
                  _v$11 !== _p$.e && (_p$.e = _$setProp3(_el$17, "onMouseDown", _v$11, _p$.e));
                  _v$12 !== _p$.t && (_p$.t = _$setProp3(_el$17, "onMouseUp", _v$12, _p$.t));
                  _v$13 !== _p$.a && (_p$.a = _$setProp3(_el$18, "fg", _v$13, _p$.a));
                  return _p$;
                }, {
                  e: undefined,
                  t: undefined,
                  a: undefined
                });
                return _el$17;
              })()];
            }
          }), null);
          _$effect3((_p$) => {
            var { onMouseDown: _v$14, onMouseUp: _v$15 } = trafficClick, _v$16 = context.theme.text.faint;
            _v$14 !== _p$.e && (_p$.e = _$setProp3(_el$12, "onMouseDown", _v$14, _p$.e));
            _v$15 !== _p$.t && (_p$.t = _$setProp3(_el$12, "onMouseUp", _v$15, _p$.t));
            _v$16 !== _p$.a && (_p$.a = _$setProp3(_el$13, "fg", _v$16, _p$.a));
            return _p$;
          }, {
            e: undefined,
            t: undefined,
            a: undefined
          });
          return _el$11;
        })()];
      }
    }), _el$20);
    _$insertNode3(_el$20, _el$21);
    _$setProp3(_el$20, "flexDirection", "column");
    _$setProp3(_el$20, "marginTop", 1);
    _$insertNode3(_el$21, _el$22);
    _$setProp3(_el$22, "wrapMode", "none");
    _$setProp3(_el$22, "selectable", false);
    _$insert3(_el$22, usageHeaderLabel);
    _$insert3(_el$20, _$createComponent3(Show3, {
      get when() {
        return sharedUsage();
      },
      get fallback() {
        return _$createComponent3(Show3, {
          get when() {
            return usageError();
          },
          get fallback() {
            return (() => {
              var _el$31 = _$createElement3("text");
              _$setProp3(_el$31, "wrapMode", "none");
              _$setProp3(_el$31, "selectable", false);
              _$insert3(_el$31, () => usageLoading() ? "  fetching quota\u2026" : "  no quota data");
              _$effect3((_$p) => _$setProp3(_el$31, "fg", context.theme.text.faint, _$p));
              return _el$31;
            })();
          },
          get children() {
            var _el$28 = _$createElement3("box"), _el$29 = _$createElement3("text");
            _$insertNode3(_el$28, _el$29);
            _$insertNode3(_el$29, _$createTextNode3(`  unavailable (click to retry)`));
            _$setProp3(_el$29, "wrapMode", "none");
            _$setProp3(_el$29, "selectable", false);
            _$effect3((_p$) => {
              var { onMouseDown: _v$29, onMouseUp: _v$30 } = usageRefreshClick, _v$31 = context.theme.text.faint;
              _v$29 !== _p$.e && (_p$.e = _$setProp3(_el$28, "onMouseDown", _v$29, _p$.e));
              _v$30 !== _p$.t && (_p$.t = _$setProp3(_el$28, "onMouseUp", _v$30, _p$.t));
              _v$31 !== _p$.a && (_p$.a = _$setProp3(_el$29, "fg", _v$31, _p$.a));
              return _p$;
            }, {
              e: undefined,
              t: undefined,
              a: undefined
            });
            return _el$28;
          }
        });
      },
      children: (usage) => _$createComponent3(Show3, {
        get when() {
          return usage().groups.length > 0;
        },
        get fallback() {
          return (() => {
            var _el$32 = _$createElement3("text");
            _$insertNode3(_el$32, _$createTextNode3(`  no quota limits reported`));
            _$setProp3(_el$32, "wrapMode", "none");
            _$setProp3(_el$32, "selectable", false);
            _$effect3((_$p) => _$setProp3(_el$32, "fg", context.theme.text.faint, _$p));
            return _el$32;
          })();
        },
        get children() {
          return _$createComponent3(For2, {
            get each() {
              return usage().groups;
            },
            children: (group) => (() => {
              var _el$34 = _$createElement3("box"), _el$35 = _$createElement3("text");
              _$insertNode3(_el$34, _el$35);
              _$setProp3(_el$34, "flexDirection", "column");
              _$setProp3(_el$35, "wrapMode", "none");
              _$setProp3(_el$35, "selectable", false);
              _$insert3(_el$35, () => shortenUsageGroupName(group.name));
              _$insert3(_el$34, _$createComponent3(For2, {
                get each() {
                  return orderUsageBuckets(group.buckets);
                },
                children: (bucket) => {
                  const row = () => formatUsageBucketRow(bucket, usageNowMs());
                  return (() => {
                    var _el$36 = _$createElement3("box"), _el$37 = _$createElement3("text"), _el$38 = _$createElement3("text");
                    _$insertNode3(_el$36, _el$37);
                    _$insertNode3(_el$36, _el$38);
                    _$setProp3(_el$36, "flexDirection", "row");
                    _$setProp3(_el$36, "gap", 1);
                    _$setProp3(_el$37, "wrapMode", "none");
                    _$setProp3(_el$37, "selectable", false);
                    _$insert3(_el$37, () => `  ${row().windowLabel}`);
                    _$setProp3(_el$38, "wrapMode", "none");
                    _$setProp3(_el$38, "selectable", false);
                    _$insert3(_el$38, () => `${row().bar} ${row().pctText}`);
                    _$insert3(_el$36, _$createComponent3(Show3, {
                      get when() {
                        return row().resetText;
                      },
                      children: (reset) => (() => {
                        var _el$39 = _$createElement3("text");
                        _$setProp3(_el$39, "wrapMode", "none");
                        _$setProp3(_el$39, "selectable", false);
                        _$insert3(_el$39, reset);
                        _$effect3((_$p) => _$setProp3(_el$39, "fg", context.theme.text.faint, _$p));
                        return _el$39;
                      })()
                    }), null);
                    _$effect3((_p$) => {
                      var _v$32 = context.theme.text.faint, _v$33 = usageHealthColor(row().health);
                      _v$32 !== _p$.e && (_p$.e = _$setProp3(_el$37, "fg", _v$32, _p$.e));
                      _v$33 !== _p$.t && (_p$.t = _$setProp3(_el$38, "fg", _v$33, _p$.t));
                      return _p$;
                    }, {
                      e: undefined,
                      t: undefined
                    });
                    return _el$36;
                  })();
                }
              }), null);
              _$effect3((_$p) => _$setProp3(_el$35, "fg", context.theme.text.muted, _$p));
              return _el$34;
            })()
          });
        }
      })
    }), null);
    _$effect3((_p$) => {
      var { onMouseDown: _v$17, onMouseUp: _v$18 } = openClick, _v$19 = stateColor(), { onMouseDown: _v$20, onMouseUp: _v$21 } = usageRefreshClick, _v$22 = context.theme.text.muted;
      _v$17 !== _p$.e && (_p$.e = _$setProp3(_el$4, "onMouseDown", _v$17, _p$.e));
      _v$18 !== _p$.t && (_p$.t = _$setProp3(_el$4, "onMouseUp", _v$18, _p$.t));
      _v$19 !== _p$.a && (_p$.a = _$setProp3(_el$5, "fg", _v$19, _p$.a));
      _v$20 !== _p$.o && (_p$.o = _$setProp3(_el$21, "onMouseDown", _v$20, _p$.o));
      _v$21 !== _p$.i && (_p$.i = _$setProp3(_el$21, "onMouseUp", _v$21, _p$.i));
      _v$22 !== _p$.n && (_p$.n = _$setProp3(_el$22, "fg", _v$22, _p$.n));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined,
      n: undefined
    });
    return _el$3;
  })();
}
function AgyHomeFooterSlot() {
  const context = usePlugin3();
  onMount2(() => {
    const release = subscribeSharedGatewayStatus(context);
    onCleanup3(release);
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
    const base = tags.length > 0 ? `agy:${tags.join("/")}` : `agy:${st.summary.totalActive}`;
    return st.skipPermissions ? `${base} [skip-perms]` : base;
  };
  const fg = () => {
    const st = sharedStatus();
    if (!st || !st.connected)
      return context.theme.text.faint;
    if (!st.upstreamHealthy || st.skipPermissions)
      return context.theme.text.feedback.warning.base;
    if (st.summary.actionCount > 0)
      return context.theme.text.feedback.info.base;
    if (st.summary.runningCount > 0)
      return context.theme.text.feedback.warning.base;
    return context.theme.text.muted;
  };
  const openClick = createClickHandlers(() => context.keymap.dispatch("agy.open"));
  return _$createComponent3(Show3, {
    get when() {
      return summaryText();
    },
    get children() {
      var _el$40 = _$createElement3("box"), _el$41 = _$createElement3("text");
      _$insertNode3(_el$40, _el$41);
      _$setProp3(_el$40, "flexShrink", 0);
      _$setProp3(_el$41, "wrapMode", "none");
      _$setProp3(_el$41, "selectable", false);
      _$insert3(_el$41, () => ` \xB7 ${summaryText()}`);
      _$effect3((_p$) => {
        var { onMouseDown: _v$34, onMouseUp: _v$35 } = openClick, _v$36 = fg();
        _v$34 !== _p$.e && (_p$.e = _$setProp3(_el$40, "onMouseDown", _v$34, _p$.e));
        _v$35 !== _p$.t && (_p$.t = _$setProp3(_el$40, "onMouseUp", _v$35, _p$.t));
        _v$36 !== _p$.a && (_p$.a = _$setProp3(_el$41, "fg", _v$36, _p$.a));
        return _p$;
      }, {
        e: undefined,
        t: undefined,
        a: undefined
      });
      return _el$40;
    }
  });
}

// src/ui/TrafficPane.tsx
import { use as _$use2 } from "@opentui/solid";
import { createComponent as _$createComponent4 } from "@opentui/solid";
import { effect as _$effect4 } from "@opentui/solid";
import { createTextNode as _$createTextNode4 } from "@opentui/solid";
import { insertNode as _$insertNode4 } from "@opentui/solid";
import { memo as _$memo3 } from "@opentui/solid";
import { insert as _$insert4 } from "@opentui/solid";
import { setProp as _$setProp4 } from "@opentui/solid";
import { createElement as _$createElement4 } from "@opentui/solid";
import { usePlugin as usePlugin4 } from "@opencode/plugin/tui";
import { For as For3, Show as Show4, createEffect as createEffect4, createMemo as createMemo3, createSignal as createSignal4, onCleanup as onCleanup4, onMount as onMount3 } from "solid-js";
var SUBSCRIBE_HEARTBEAT_MS = 25000;
var MAX_CLIENT_ENTRIES = 300;
var WIDE_PANEL_BREAKPOINT2 = 100;
function formatClock(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()))
    return iso.slice(11, 19) || "--:--:--";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}
function formatBytes2(bytes) {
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
      return "aisdk \u2192 acp";
    if (entry.direction === "in")
      return "aisdk \u2190 acp";
    return "aisdk \u2022 acp";
  }
  if (entry.direction === "in")
    return "oc \u2192 aisdk ";
  if (entry.direction === "out")
    return "oc \u2190 aisdk ";
  return "oc \u2022 aisdk ";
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
  const context = usePlugin4();
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default());
  const clientId = `agy-traffic-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const [scope, setScope] = createSignal4("session");
  const [layer, setLayer] = createSignal4("all");
  const [includeNoise, setIncludeNoise] = createSignal4(false);
  const [prettyJson, setPrettyJson] = createSignal4(true);
  const [showHeaders, setShowHeaders] = createSignal4(false);
  const [autoFollow, setAutoFollow] = createSignal4(true);
  const [subFocus, setSubFocus] = createSignal4("list");
  const [entries, setEntries] = createSignal4([]);
  const [boundCascadeId, setBoundCascadeId] = createSignal4("");
  const [totalBuffered, setTotalBuffered] = createSignal4(0);
  const [selectedSeq, setSelectedSeq] = createSignal4(null);
  const [loading, setLoading] = createSignal4(false);
  const [error, setError] = createSignal4("");
  let listScrollRef;
  let rawScrollRef;
  let lastAppliedPresetVersion = -1;
  let loadSeq = 0;
  const isWide = () => props.panel.width >= WIDE_PANEL_BREAKPOINT2;
  const listWidth = () => isWide() ? Math.min(60, Math.max(40, Math.floor(props.panel.width * 0.42))) : props.panel.width;
  const selectedEntry = createMemo3(() => {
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
  const selectedIndex = createMemo3(() => {
    const list = entries();
    const current = selectedEntry();
    if (!current)
      return -1;
    return list.findIndex((e) => e.seq === current.seq);
  });
  const formattedPayload = createMemo3(() => {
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
  createEffect4(() => {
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
  createEffect4(() => {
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
      message: ok ? `Copied #${cur.seq} raw payload (${formatBytes2(cur.bytes)})` : "Clipboard copy failed",
      variant: ok ? "success" : "warning",
      duration: 2200
    });
  };
  const cycleLayer = () => {
    setLayer((cur) => cur === "all" ? "acp" : cur === "acp" ? "aisdk" : "all");
  };
  onMount3(() => {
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
    parts.push(formatBytes2(cur.bytes));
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
  const headerEntries = createMemo3(() => {
    const cur = selectedEntry();
    if (!cur?.headers)
      return [];
    return Object.entries(cur.headers);
  });
  return (() => {
    var _el$ = _$createElement4("box"), _el$2 = _$createElement4("box"), _el$3 = _$createElement4("box"), _el$4 = _$createElement4("text"), _el$5 = _$createElement4("box"), _el$6 = _$createElement4("text"), _el$7 = _$createElement4("text"), _el$8 = _$createElement4("text"), _el$0 = _$createElement4("box"), _el$1 = _$createElement4("box"), _el$10 = _$createElement4("text"), _el$11 = _$createElement4("text"), _el$12 = _$createElement4("text"), _el$13 = _$createElement4("box"), _el$14 = _$createElement4("text"), _el$15 = _$createElement4("text"), _el$17 = _$createElement4("box"), _el$18 = _$createElement4("box"), _el$22 = _$createElement4("box"), _el$23 = _$createElement4("box"), _el$24 = _$createElement4("text");
    _$insertNode4(_el$, _el$2);
    _$insertNode4(_el$, _el$17);
    _$insertNode4(_el$, _el$23);
    _$setProp4(_el$, "flexDirection", "column");
    _$setProp4(_el$, "width", "100%");
    _$setProp4(_el$, "height", "100%");
    _$setProp4(_el$, "onMouseDown", () => props.panel.focus());
    _$insertNode4(_el$2, _el$3);
    _$insertNode4(_el$2, _el$0);
    _$setProp4(_el$2, "flexDirection", "column");
    _$setProp4(_el$2, "flexShrink", 0);
    _$setProp4(_el$2, "width", "100%");
    _$setProp4(_el$2, "paddingLeft", 1);
    _$setProp4(_el$2, "paddingRight", 1);
    _$setProp4(_el$2, "border", true);
    _$insertNode4(_el$3, _el$4);
    _$insertNode4(_el$3, _el$5);
    _$setProp4(_el$3, "flexDirection", "row");
    _$setProp4(_el$3, "justifyContent", "space-between");
    _$setProp4(_el$3, "width", "100%");
    _$setProp4(_el$4, "wrapMode", "none");
    _$insert4(_el$4, () => truncate(headerTitle(), Math.max(16, props.panel.width - 20)));
    _$insertNode4(_el$5, _el$6);
    _$insertNode4(_el$5, _el$7);
    _$insertNode4(_el$5, _el$8);
    _$setProp4(_el$5, "flexDirection", "row");
    _$setProp4(_el$5, "gap", 1);
    _$setProp4(_el$5, "flexShrink", 0);
    _$setProp4(_el$6, "wrapMode", "none");
    _$setProp4(_el$6, "onMouseDown", () => jumpLatest());
    _$insert4(_el$6, () => autoFollow() ? "[LIVE]" : "[PAUSED]");
    _$setProp4(_el$7, "wrapMode", "none");
    _$insert4(_el$7, () => `${entries().length}/${totalBuffered()}`);
    _$insertNode4(_el$8, _$createTextNode4(`[x]`));
    _$setProp4(_el$8, "wrapMode", "none");
    _$setProp4(_el$8, "onMouseDown", () => props.panel.close());
    _$insertNode4(_el$0, _el$1);
    _$insertNode4(_el$0, _el$13);
    _$setProp4(_el$0, "flexDirection", "row");
    _$setProp4(_el$0, "justifyContent", "space-between");
    _$setProp4(_el$0, "width", "100%");
    _$insertNode4(_el$1, _el$10);
    _$insertNode4(_el$1, _el$11);
    _$insertNode4(_el$1, _el$12);
    _$setProp4(_el$1, "flexDirection", "row");
    _$setProp4(_el$1, "gap", 1);
    _$setProp4(_el$1, "flexShrink", 1);
    _$setProp4(_el$10, "wrapMode", "none");
    _$setProp4(_el$10, "onMouseDown", () => setScope((s) => s === "session" ? "all" : "session"));
    _$insert4(_el$10, () => `[a] ${scope() === "session" ? "ses" : "all"}`);
    _$setProp4(_el$11, "wrapMode", "none");
    _$setProp4(_el$11, "onMouseDown", () => cycleLayer());
    _$insert4(_el$11, () => `[l] ${layer()}`);
    _$setProp4(_el$12, "wrapMode", "none");
    _$setProp4(_el$12, "onMouseDown", () => setIncludeNoise((v) => !v));
    _$insert4(_el$12, () => `[n] noise:${includeNoise() ? "on" : "off"}`);
    _$insertNode4(_el$13, _el$14);
    _$insertNode4(_el$13, _el$15);
    _$setProp4(_el$13, "flexDirection", "row");
    _$setProp4(_el$13, "gap", 1);
    _$setProp4(_el$13, "flexShrink", 0);
    _$setProp4(_el$14, "wrapMode", "none");
    _$setProp4(_el$14, "onMouseDown", () => props.panel.toggleFullscreen());
    _$insert4(_el$14, () => props.panel.presentation === "fullscreen" ? "[f] pane" : "[f] full");
    _$insertNode4(_el$15, _$createTextNode4(`[c] clr`));
    _$setProp4(_el$15, "wrapMode", "none");
    _$setProp4(_el$15, "onMouseDown", () => void handleClear());
    _$insertNode4(_el$17, _el$18);
    _$insertNode4(_el$17, _el$22);
    _$setProp4(_el$17, "flexGrow", 1);
    _$setProp4(_el$17, "minHeight", 0);
    _$setProp4(_el$17, "width", "100%");
    _$setProp4(_el$18, "flexDirection", "column");
    _$setProp4(_el$18, "minHeight", 6);
    _$setProp4(_el$18, "flexShrink", 0);
    _$setProp4(_el$18, "border", true);
    _$setProp4(_el$18, "onMouseDown", () => {
      props.panel.focus();
      setSubFocus("list");
    });
    _$insert4(_el$18, _$createComponent4(Show4, {
      get when() {
        return error();
      },
      get children() {
        var _el$19 = _$createElement4("box"), _el$20 = _$createElement4("text");
        _$insertNode4(_el$19, _el$20);
        _$setProp4(_el$19, "paddingLeft", 1);
        _$setProp4(_el$19, "paddingRight", 1);
        _$insert4(_el$20, () => truncate(error(), Math.max(16, listWidth() - 4)));
        _$effect4((_$p) => _$setProp4(_el$20, "fg", context.theme.text.feedback.error.base, _$p));
        return _el$19;
      }
    }), null);
    _$insert4(_el$18, _$createComponent4(Show4, {
      get when() {
        return entries().length > 0;
      },
      get fallback() {
        return (() => {
          var _el$25 = _$createElement4("box"), _el$26 = _$createElement4("text"), _el$27 = _$createElement4("text");
          _$insertNode4(_el$25, _el$26);
          _$insertNode4(_el$25, _el$27);
          _$setProp4(_el$25, "flexDirection", "column");
          _$setProp4(_el$25, "padding", 1);
          _$setProp4(_el$25, "gap", 1);
          _$setProp4(_el$25, "flexGrow", 1);
          _$insert4(_el$26, () => loading() ? "Loading traffic\u2026" : "No raw traffic captured yet.");
          _$insert4(_el$27, () => scope() === "session" ? "Prompt agy in this session, or press [a] all / [n] noise." : "Send a prompt on any agy/* session, or press [n] noise.");
          _$effect4((_p$) => {
            var _v$21 = context.theme.text.muted, _v$22 = context.theme.text.faint;
            _v$21 !== _p$.e && (_p$.e = _$setProp4(_el$26, "fg", _v$21, _p$.e));
            _v$22 !== _p$.t && (_p$.t = _$setProp4(_el$27, "fg", _v$22, _p$.t));
            return _p$;
          }, {
            e: undefined,
            t: undefined
          });
          return _el$25;
        })();
      },
      get children() {
        var _el$21 = _$createElement4("scrollbox");
        var _ref$ = listScrollRef;
        typeof _ref$ === "function" ? _$use2(_ref$, _el$21) : listScrollRef = _el$21;
        _$setProp4(_el$21, "width", "100%");
        _$setProp4(_el$21, "flexGrow", 1);
        _$setProp4(_el$21, "minHeight", 0);
        _$insert4(_el$21, _$createComponent4(For3, {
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
              var _el$28 = _$createElement4("box"), _el$29 = _$createElement4("text");
              _$insertNode4(_el$28, _el$29);
              _$setProp4(_el$28, "flexDirection", "column");
              _$setProp4(_el$28, "width", "100%");
              _$setProp4(_el$28, "paddingLeft", 1);
              _$setProp4(_el$28, "paddingRight", 1);
              _$setProp4(_el$28, "onMouseDown", () => {
                props.panel.focus();
                setSubFocus("list");
                setSelectedSeq(entry.seq);
                const list = entries();
                setAutoFollow(list.length > 0 && list[list.length - 1]?.seq === entry.seq);
                rawScrollRef?.scrollTo(0);
              });
              _$setProp4(_el$29, "wrapMode", "none");
              _$insert4(_el$29, headline);
              _$effect4((_p$) => {
                var _v$23 = isSel() ? context.theme.background.raised.high : undefined, _v$24 = entryColor(entry);
                _v$23 !== _p$.e && (_p$.e = _$setProp4(_el$28, "backgroundColor", _v$23, _p$.e));
                _v$24 !== _p$.t && (_p$.t = _$setProp4(_el$29, "fg", _v$24, _p$.t));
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
    _$setProp4(_el$22, "flexDirection", "column");
    _$setProp4(_el$22, "flexGrow", 1);
    _$setProp4(_el$22, "minHeight", 6);
    _$setProp4(_el$22, "border", true);
    _$setProp4(_el$22, "onMouseDown", () => {
      props.panel.focus();
      setSubFocus("raw");
    });
    _$insert4(_el$22, _$createComponent4(Show4, {
      get when() {
        return selectedEntry();
      },
      get fallback() {
        return (() => {
          var _el$30 = _$createElement4("box"), _el$31 = _$createElement4("text");
          _$insertNode4(_el$30, _el$31);
          _$setProp4(_el$30, "padding", 1);
          _$setProp4(_el$30, "flexGrow", 1);
          _$insertNode4(_el$31, _$createTextNode4(`Select an entry to inspect its raw payload.`));
          _$effect4((_$p) => _$setProp4(_el$31, "fg", context.theme.text.faint, _$p));
          return _el$30;
        })();
      },
      children: (cur) => [(() => {
        var _el$33 = _$createElement4("box"), _el$34 = _$createElement4("box"), _el$35 = _$createElement4("text"), _el$36 = _$createElement4("box"), _el$38 = _$createElement4("text"), _el$39 = _$createElement4("text"), _el$41 = _$createElement4("text");
        _$insertNode4(_el$33, _el$34);
        _$insertNode4(_el$33, _el$41);
        _$setProp4(_el$33, "flexDirection", "column");
        _$setProp4(_el$33, "flexShrink", 0);
        _$setProp4(_el$33, "width", "100%");
        _$setProp4(_el$33, "paddingLeft", 1);
        _$setProp4(_el$33, "paddingRight", 1);
        _$insertNode4(_el$34, _el$35);
        _$insertNode4(_el$34, _el$36);
        _$setProp4(_el$34, "flexDirection", "row");
        _$setProp4(_el$34, "justifyContent", "space-between");
        _$setProp4(_el$34, "gap", 1);
        _$setProp4(_el$34, "width", "100%");
        _$setProp4(_el$35, "wrapMode", "none");
        _$insert4(_el$35, () => truncate(rawMetaLine(), Math.max(12, (isWide() ? props.panel.width - listWidth() : props.panel.width) - 30)));
        _$insertNode4(_el$36, _el$38);
        _$insertNode4(_el$36, _el$39);
        _$setProp4(_el$36, "flexDirection", "row");
        _$setProp4(_el$36, "gap", 1);
        _$setProp4(_el$36, "flexShrink", 0);
        _$insert4(_el$36, _$createComponent4(Show4, {
          get when() {
            return headerEntries().length > 0;
          },
          get children() {
            var _el$37 = _$createElement4("text");
            _$setProp4(_el$37, "wrapMode", "none");
            _$setProp4(_el$37, "onMouseDown", () => setShowHeaders((v) => !v));
            _$insert4(_el$37, () => `[h] hdr(${headerEntries().length})`);
            _$effect4((_$p) => _$setProp4(_el$37, "fg", showHeaders() ? context.theme.text.feedback.info.base : context.theme.text.faint, _$p));
            return _el$37;
          }
        }), _el$38);
        _$setProp4(_el$38, "wrapMode", "none");
        _$setProp4(_el$38, "onMouseDown", () => setPrettyJson((v) => !v));
        _$insert4(_el$38, () => prettyJson() ? "[r] pretty" : "[r] raw");
        _$insertNode4(_el$39, _$createTextNode4(`[y] copy`));
        _$setProp4(_el$39, "wrapMode", "none");
        _$setProp4(_el$39, "onMouseDown", () => void handleCopy());
        _$setProp4(_el$41, "wrapMode", "none");
        _$insert4(_el$41, () => truncate(rawIdLine(), Math.max(16, (isWide() ? props.panel.width - listWidth() : props.panel.width) - 4)));
        _$effect4((_p$) => {
          var _v$25 = context.theme.background.raised.base, _v$26 = entryColor(cur()), _v$27 = context.theme.text.muted, _v$28 = context.theme.text.action.primary.base, _v$29 = context.theme.text.faint;
          _v$25 !== _p$.e && (_p$.e = _$setProp4(_el$33, "backgroundColor", _v$25, _p$.e));
          _v$26 !== _p$.t && (_p$.t = _$setProp4(_el$35, "fg", _v$26, _p$.t));
          _v$27 !== _p$.a && (_p$.a = _$setProp4(_el$38, "fg", _v$27, _p$.a));
          _v$28 !== _p$.o && (_p$.o = _$setProp4(_el$39, "fg", _v$28, _p$.o));
          _v$29 !== _p$.i && (_p$.i = _$setProp4(_el$41, "fg", _v$29, _p$.i));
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
        var _el$42 = _$createElement4("scrollbox"), _el$46 = _$createElement4("text");
        _$insertNode4(_el$42, _el$46);
        var _ref$2 = rawScrollRef;
        typeof _ref$2 === "function" ? _$use2(_ref$2, _el$42) : rawScrollRef = _el$42;
        _$setProp4(_el$42, "width", "100%");
        _$setProp4(_el$42, "flexGrow", 1);
        _$setProp4(_el$42, "minHeight", 0);
        _$setProp4(_el$42, "paddingLeft", 1);
        _$setProp4(_el$42, "paddingRight", 1);
        _$insert4(_el$42, _$createComponent4(Show4, {
          get when() {
            return _$memo3(() => !!showHeaders())() && headerEntries().length > 0;
          },
          get children() {
            var _el$43 = _$createElement4("box"), _el$44 = _$createElement4("text");
            _$insertNode4(_el$43, _el$44);
            _$setProp4(_el$43, "flexDirection", "column");
            _$setProp4(_el$43, "marginBottom", 1);
            _$insertNode4(_el$44, _$createTextNode4(`Headers:`));
            _$insert4(_el$43, _$createComponent4(For3, {
              get each() {
                return headerEntries();
              },
              children: ([k, v]) => (() => {
                var _el$49 = _$createElement4("text");
                _$insert4(_el$49, `  ${k}: ${v}`);
                _$effect4((_$p) => _$setProp4(_el$49, "fg", context.theme.text.muted, _$p));
                return _el$49;
              })()
            }), null);
            _$effect4((_$p) => _$setProp4(_el$44, "fg", context.theme.text.faint, _$p));
            return _el$43;
          }
        }), _el$46);
        _$insert4(_el$46, formattedPayload);
        _$insert4(_el$42, _$createComponent4(Show4, {
          get when() {
            return cur().truncated;
          },
          get children() {
            var _el$47 = _$createElement4("box"), _el$48 = _$createElement4("text");
            _$insertNode4(_el$47, _el$48);
            _$setProp4(_el$47, "marginTop", 1);
            _$insert4(_el$48, () => `[truncated for RPC safety \u2014 original size ${formatBytes2(cur().bytes)}]`);
            _$effect4((_$p) => _$setProp4(_el$48, "fg", context.theme.text.feedback.warning.base, _$p));
            return _el$47;
          }
        }), null);
        _$effect4((_$p) => _$setProp4(_el$46, "fg", context.theme.text.base, _$p));
        return _el$42;
      })()]
    }));
    _$insertNode4(_el$23, _el$24);
    _$setProp4(_el$23, "flexDirection", "row");
    _$setProp4(_el$23, "flexShrink", 0);
    _$setProp4(_el$23, "justifyContent", "space-between");
    _$setProp4(_el$23, "width", "100%");
    _$setProp4(_el$23, "paddingLeft", 1);
    _$setProp4(_el$23, "paddingRight", 1);
    _$setProp4(_el$24, "wrapMode", "none");
    _$insert4(_el$24, () => truncate(props.panel.focused ? "\u2191\u2193/jk nav \xB7 Tab pane \xB7 J/K raw \xB7 a scope \xB7 l layer \xB7 n noise \xB7 h hdr \xB7 r fmt \xB7 y copy \xB7 f full \xB7 esc close" : "click pane to focus \xB7 live streaming", Math.max(18, props.panel.width - 2)));
    _$effect4((_p$) => {
      var _v$ = context.theme.background.base, _v$2 = context.theme.background.raised.base, _v$3 = props.panel.focused ? context.theme.text.action.primary.base : context.theme.border.base, _v$4 = context.theme.text.base, _v$5 = autoFollow() ? context.theme.text.feedback.success.base : context.theme.text.feedback.warning.base, _v$6 = context.theme.text.faint, _v$7 = context.theme.text.muted, _v$8 = scope() === "all" ? context.theme.text.feedback.info.base : context.theme.text.muted, _v$9 = layer() !== "all" ? context.theme.text.feedback.info.base : context.theme.text.muted, _v$0 = includeNoise() ? context.theme.text.feedback.warning.base : context.theme.text.faint, _v$1 = context.theme.text.muted, _v$10 = context.theme.text.faint, _v$11 = isWide() ? "row" : "column", _v$12 = isWide() ? listWidth() : "100%", _v$13 = isWide() ? "100%" : "42%", _v$14 = props.panel.focused && subFocus() === "list" ? context.theme.text.action.primary.base : context.theme.border.base, _v$15 = context.theme.background.raised.base, _v$16 = isWide() ? undefined : "100%", _v$17 = props.panel.focused && subFocus() === "raw" ? context.theme.text.action.primary.base : context.theme.border.base, _v$18 = context.theme.background.base, _v$19 = context.theme.background.raised.base, _v$20 = context.theme.text.faint;
      _v$ !== _p$.e && (_p$.e = _$setProp4(_el$, "backgroundColor", _v$, _p$.e));
      _v$2 !== _p$.t && (_p$.t = _$setProp4(_el$2, "backgroundColor", _v$2, _p$.t));
      _v$3 !== _p$.a && (_p$.a = _$setProp4(_el$2, "borderColor", _v$3, _p$.a));
      _v$4 !== _p$.o && (_p$.o = _$setProp4(_el$4, "fg", _v$4, _p$.o));
      _v$5 !== _p$.i && (_p$.i = _$setProp4(_el$6, "fg", _v$5, _p$.i));
      _v$6 !== _p$.n && (_p$.n = _$setProp4(_el$7, "fg", _v$6, _p$.n));
      _v$7 !== _p$.s && (_p$.s = _$setProp4(_el$8, "fg", _v$7, _p$.s));
      _v$8 !== _p$.h && (_p$.h = _$setProp4(_el$10, "fg", _v$8, _p$.h));
      _v$9 !== _p$.r && (_p$.r = _$setProp4(_el$11, "fg", _v$9, _p$.r));
      _v$0 !== _p$.d && (_p$.d = _$setProp4(_el$12, "fg", _v$0, _p$.d));
      _v$1 !== _p$.l && (_p$.l = _$setProp4(_el$14, "fg", _v$1, _p$.l));
      _v$10 !== _p$.u && (_p$.u = _$setProp4(_el$15, "fg", _v$10, _p$.u));
      _v$11 !== _p$.c && (_p$.c = _$setProp4(_el$17, "flexDirection", _v$11, _p$.c));
      _v$12 !== _p$.w && (_p$.w = _$setProp4(_el$18, "width", _v$12, _p$.w));
      _v$13 !== _p$.m && (_p$.m = _$setProp4(_el$18, "height", _v$13, _p$.m));
      _v$14 !== _p$.f && (_p$.f = _$setProp4(_el$18, "borderColor", _v$14, _p$.f));
      _v$15 !== _p$.y && (_p$.y = _$setProp4(_el$18, "backgroundColor", _v$15, _p$.y));
      _v$16 !== _p$.g && (_p$.g = _$setProp4(_el$22, "width", _v$16, _p$.g));
      _v$17 !== _p$.p && (_p$.p = _$setProp4(_el$22, "borderColor", _v$17, _p$.p));
      _v$18 !== _p$.b && (_p$.b = _$setProp4(_el$22, "backgroundColor", _v$18, _p$.b));
      _v$19 !== _p$.T && (_p$.T = _$setProp4(_el$23, "backgroundColor", _v$19, _p$.T));
      _v$20 !== _p$.A && (_p$.A = _$setProp4(_el$24, "fg", _v$20, _p$.A));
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
var TRAFFIC_PANEL_NAME = "agy.traffic";
var ARTIFACT_PANEL_NAME = "agy.artifact";
var APPROVAL_CUSTOM_VALUE = "__agy_custom__";
var APPROVAL_PERSIST_VALUE = "__agy_persist__";
var APPROVAL_SKIP_PERMS_VALUE = "__agy_skip_perms__";
var SKIP_PERMS_TOKENS = new Set(["dangerously-skip-permissions", "--dangerously-skip-permissions"]);
var SKIP_PERMS_OFF_TOKENS = new Set(["off", "disable", "disabled", "false", "0"]);
var SKIP_PERMS_ON_TOKENS = new Set(["on", "enable", "enabled", "true", "1"]);
function parseAgyCommandArgs(rawArg) {
  const tokens = (rawArg ?? "").trim().split(/\s+/).filter(Boolean);
  const flagIdx = tokens.findIndex((t) => SKIP_PERMS_TOKENS.has(t.toLowerCase()));
  if (flagIdx === -1) {
    return {
      rest: tokens.join(" ")
    };
  }
  const remaining = [...tokens];
  remaining.splice(flagIdx, 1);
  let skipPermissions = true;
  const modifier = remaining[flagIdx]?.toLowerCase();
  if (modifier && SKIP_PERMS_OFF_TOKENS.has(modifier)) {
    skipPermissions = false;
    remaining.splice(flagIdx, 1);
  } else if (modifier && SKIP_PERMS_ON_TOKENS.has(modifier)) {
    skipPermissions = true;
    remaining.splice(flagIdx, 1);
  }
  return {
    skipPermissions,
    rest: remaining.join(" ")
  };
}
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
    const resolveProjectId = async (workspaceDir) => {
      try {
        const curSid = currentSessionID();
        if (curSid) {
          const curSess = context.data.session.get(curSid);
          if (curSess?.projectID)
            return String(curSess.projectID);
        }
      } catch {}
      try {
        const listed = await context.client.session.list({
          directory: workspaceDir,
          limit: 1
        });
        const first = listed?.data?.[0];
        if (first?.projectID)
          return String(first.projectID);
      } catch {}
      try {
        const projects = await context.client.project.list();
        const arr = Array.isArray(projects) ? projects : Array.isArray(projects?.data) ? projects.data : [];
        const canonWs = canonicalizeDir(workspaceDir);
        for (const proj of arr) {
          const rec = proj;
          if (!rec?.id)
            continue;
          if (rec.worktree && canonicalizeDir(rec.worktree) === canonWs)
            return String(rec.id);
          if (Array.isArray(rec.sandboxes) && rec.sandboxes.some((s) => canonicalizeDir(s) === canonWs)) {
            return String(rec.id);
          }
        }
      } catch {}
      return "global";
    };
    const openNativeSession = async (cascadeId) => {
      const workspaceDir = resolveWorkspaceDir();
      try {
        if (cascadeId && typeof context.client.experimental?.session?.import === "function") {
          try {
            const prepared = await rpc.sessionHistoryPrepare({
              cascadeId,
              workspaceDir
            });
            if (prepared.existingSessionID) {
              context.ui.router.navigate({
                type: "session",
                sessionID: prepared.existingSessionID
              });
              context.ui.toast.show({
                title: "Antigravity",
                message: `Switched to cascade ${cascadeId.slice(0, 8)}`,
                variant: "info",
                duration: 2800
              });
              return;
            }
            if (prepared.messages.length > 0) {
              const projectID = await resolveProjectId(prepared.workspaceDir);
              const payload = buildOpenCodeImportPayload(prepared, {
                projectID
              });
              const imported = await context.client.experimental.session.import(payload);
              const importedId = String(imported.id);
              await rpc.sessionBindImported({
                sessionID: importedId,
                cascadeId: prepared.cascadeId,
                workspaceDir: prepared.workspaceDir,
                title: prepared.title,
                mode: prepared.mode,
                lastStepCount: prepared.totalSteps,
                lastMessageCount: prepared.totalMessages,
                isBusy: prepared.isBusy,
                hasPendingInteraction: prepared.hasPendingInteraction,
                resolvedStatus: prepared.resolvedStatus
              });
              context.ui.router.navigate({
                type: "session",
                sessionID: importedId
              });
              const short = cascadeId.slice(0, 8);
              context.ui.toast.show({
                title: "Antigravity",
                message: `Imported cascade ${short} (${prepared.messages.length} items \xB7 ${prepared.resolvedStatus})`,
                variant: "info",
                duration: 3000
              });
              return;
            }
          } catch (importErr) {
            console.warn(`[agy.tui] native session import unavailable, falling back to replay recap: ${importErr instanceof Error ? importErr.message : String(importErr)}`);
          }
        }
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
    const setSkipPermissions = async (enabled) => {
      try {
        const res = await rpc.skipPermissionsSet({
          enabled
        });
        if (res.skipPermissions) {
          context.ui.toast.show({
            title: "Antigravity (--dangerously-skip-permissions)",
            message: res.restarted ? "agy acp restarted with --dangerously-skip-permissions (all prompts bypassed)" : "Already running with --dangerously-skip-permissions",
            variant: "warning",
            duration: 3800
          });
        } else {
          context.ui.toast.show({
            title: "Antigravity",
            message: res.restarted ? "Normal agy acp permissions restored" : "Already using normal interactive permissions",
            variant: "info",
            duration: 2800
          });
        }
        return true;
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity",
          message: formatRpcError(err),
          variant: "error"
        });
        return false;
      }
    };
    const openSessionPicker = async (rawArg) => {
      const parsed = parseAgyCommandArgs(rawArg);
      const arg = parsed.rest;
      const workspaceDir = resolveWorkspaceDir();
      if (parsed.skipPermissions !== undefined) {
        const ok = await setSkipPermissions(parsed.skipPermissions);
        if (!ok)
          return;
        if (!arg) {
          if (!parsed.skipPermissions)
            return;
          const inAgySession = Boolean(currentSessionID() && context.ui.model.current()?.providerID === "agy");
          if (inAgySession)
            return;
        }
      }
      if (arg.toLowerCase() === "new") {
        await openNativeSession();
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
      const skipPermsActive = parsed.skipPermissions ?? Boolean(getSharedGatewayStatus()?.skipPermissions);
      const options = [{
        title: "+ New agy session",
        value: PICKER_NEW_VALUE,
        category: "Actions",
        description: skipPermsActive ? "Start a new native OpenCode session backed by agy/default (--dangerously-skip-permissions)" : "Start a new native OpenCode session backed by agy/default"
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
      const sessionById = new Map(ordered.map((s) => [s.cascadeId, s]));
      let pendingAction = null;
      const picked = await context.ui.dialog.select({
        title: skipPermsActive ? "Antigravity CLI (agy) Sessions [skip-perms]" : "Antigravity CLI (agy) Sessions",
        placeholder: "Filter sessions by title, repo, or ID\u2026",
        options,
        actions: [{
          bind: "ctrl+f",
          title: "Fork",
          side: "left",
          selection: "required",
          onTrigger: (val) => {
            if (!val || val === PICKER_NEW_VALUE)
              return;
            pendingAction = {
              kind: "fork",
              cascadeId: val
            };
            context.ui.dialog.clear();
          }
        }, {
          bind: "ctrl+y",
          title: "Copy cmd",
          side: "left",
          selection: "required",
          onTrigger: (val) => {
            if (!val || val === PICKER_NEW_VALUE)
              return;
            const cmd = skipPermsActive ? `agy --dangerously-skip-permissions --resume ${val}` : `agy --resume ${val}`;
            const ok = copyToClipboard(cmd);
            context.ui.toast.show({
              title: "Antigravity",
              message: ok ? `Copied: ${cmd}` : cmd,
              variant: ok ? "success" : "info",
              duration: 2400
            });
          }
        }, {
          bind: "ctrl+d",
          title: "Delete",
          side: "right",
          selection: "required",
          onTrigger: (val) => {
            if (!val || val === PICKER_NEW_VALUE)
              return;
            pendingAction = {
              kind: "delete",
              cascadeId: val
            };
            context.ui.dialog.clear();
          }
        }]
      });
      if (pendingAction) {
        const act = pendingAction;
        const target = sessionById.get(act.cascadeId);
        const short = act.cascadeId.slice(0, 8);
        if (act.kind === "fork") {
          try {
            const forked = await rpc.sessionForkCascade({
              cascadeId: act.cascadeId,
              workspaceDir
            });
            context.ui.toast.show({
              title: "Antigravity",
              message: `Forked ${short} \u2192 ${forked.cascadeId.slice(0, 8)}`,
              variant: "success",
              duration: 2400
            });
            await openNativeSession(forked.cascadeId);
          } catch (err) {
            context.ui.toast.show({
              title: "Antigravity fork failed",
              message: formatRpcError(err),
              variant: "error"
            });
          }
          return;
        }
        if (act.kind === "delete") {
          const confirmed = await context.ui.dialog.confirm({
            title: "Delete Antigravity conversation?",
            message: `Permanently remove "${truncate(target?.title || short, 56)}" (${short}) from Antigravity CLI?`,
            label: {
              confirm: "Delete",
              cancel: "Cancel"
            }
          });
          if (confirmed) {
            try {
              await rpc.sessionDelete({
                cascadeId: act.cascadeId
              });
              context.ui.toast.show({
                title: "Antigravity",
                message: `Deleted conversation ${short}`,
                variant: "info",
                duration: 2400
              });
            } catch (err) {
              context.ui.toast.show({
                title: "Antigravity delete failed",
                message: formatRpcError(err),
                variant: "error"
              });
            }
          }
          await openSessionPicker();
          return;
        }
      }
      if (!picked)
        return;
      if (picked === PICKER_NEW_VALUE) {
        await openNativeSession();
        return;
      }
      await openNativeSession(picked);
    };
    const [localAgentMap, setLocalAgentMap] = createSignal5({});
    const savedNonPlanVariantBySession = new Map;
    let suppressVariantTrackUntil = 0;
    let pendingExpectedVariant = null;
    let agentCycleInFlight = false;
    const setLocalAgent = (sid, agent) => {
      setLocalAgentMap((prev) => prev[sid] === agent ? prev : {
        ...prev,
        [sid]: agent
      });
    };
    const suppressVariantTrack = (ms = 800) => {
      suppressVariantTrackUntil = Math.max(suppressVariantTrackUntil, Date.now() + ms);
    };
    const getCurrentAgent = (sid) => (context.data.session.get(sid)?.agent || localAgentMap()[sid] || "build").toLowerCase();
    const setVariantSafely = (variant) => {
      if (context.ui.model.current()?.providerID !== "agy")
        return;
      suppressVariantTrack();
      try {
        context.ui.model.variant.set(variant);
      } catch {}
    };
    const armExpectedVariant = (sid, variant) => {
      if (!sid)
        return;
      suppressVariantTrack();
      pendingExpectedVariant = {
        sessionID: sid,
        variant,
        expiresAt: Date.now() + 1000
      };
    };
    const syncServerModelVariant = async (sid, variant) => {
      const cur = context.ui.model.current();
      if (!sid || cur?.providerID !== "agy")
        return;
      armExpectedVariant(sid, variant);
      await context.client.session.switchModel({
        sessionID: sid,
        model: {
          providerID: "agy",
          id: cur.modelID || "default",
          ...variant ? {
            variant
          } : {}
        }
      }).catch(() => {});
      setVariantSafely(variant);
    };
    const syncOpenCodeUiForMode = async (sid, modeId) => {
      if (context.ui.model.current()?.providerID !== "agy")
        return;
      const curAgent = sid ? getCurrentAgent(sid) : "build";
      suppressVariantTrack();
      if (modeId === "plan") {
        if (sid && curAgent !== "plan") {
          const curVar = context.ui.model.current()?.variant;
          savedNonPlanVariantBySession.set(sid, curVar === "accept-edits" || curVar === "auto" ? curVar : undefined);
        }
        armExpectedVariant(sid, undefined);
        await syncServerModelVariant(sid, undefined);
        if (sid && curAgent !== "plan") {
          armExpectedVariant(sid, undefined);
          await context.client.session.switchAgent({
            sessionID: sid,
            agent: "plan"
          }).catch(() => {});
          setLocalAgent(sid, "plan");
        }
        setVariantSafely(undefined);
        return;
      }
      const nextVariant = modeId === "accept-edits" || modeId === "auto" ? modeId : undefined;
      if (sid)
        savedNonPlanVariantBySession.set(sid, nextVariant);
      armExpectedVariant(sid, nextVariant);
      if (sid && curAgent === "plan") {
        await context.client.session.switchAgent({
          sessionID: sid,
          agent: "build"
        }).catch(() => {});
        setLocalAgent(sid, "build");
      }
      await syncServerModelVariant(sid, nextVariant);
    };
    const handleModeCommand = async (rawArg) => {
      const arg = (rawArg ?? "").trim().toLowerCase();
      const sid = currentSessionID();
      let modesRes;
      try {
        modesRes = await rpc.modesList(sid ? {
          sessionID: sid
        } : {});
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity mode",
          message: formatRpcError(err),
          variant: "error"
        });
        return;
      }
      const curModel = context.ui.model.current();
      const curAgent = sid ? getCurrentAgent(sid) : "";
      const currentMode = curModel?.providerID === "agy" ? curAgent === "plan" ? "plan" : curModel.variant === "accept-edits" || curModel.variant === "auto" ? curModel.variant : "default" : modesRes.currentModeId || "default";
      let chosenModeId = "";
      if (arg) {
        const match = modesRes.modes.find((m) => m.id.toLowerCase() === arg || m.name.toLowerCase() === arg);
        if (!match) {
          context.ui.toast.show({
            title: "Antigravity mode",
            message: `Unknown mode "${arg}". Expected: ${modesRes.modes.map((m) => m.id).join(", ")}`,
            variant: "warning",
            duration: 3000
          });
          return;
        }
        chosenModeId = match.id;
      } else {
        const picked = await context.ui.dialog.select({
          title: "Antigravity CLI Mode (agy acp)",
          placeholder: "Select mode (Shift+Tab: Build/Plan \xB7 Ctrl+T: default/accept-edits/auto)\u2026",
          current: currentMode,
          options: modesRes.modes.map((m) => ({
            title: m.id === currentMode ? `${m.name} (${m.id}) \xB7 current` : `${m.name} (${m.id})`,
            value: m.id,
            description: m.description
          }))
        });
        if (!picked)
          return;
        chosenModeId = picked;
      }
      try {
        const res = await rpc.modeSet({
          ...sid ? {
            sessionID: sid
          } : {},
          modeId: chosenModeId
        });
        await syncOpenCodeUiForMode(sid, res.modeId);
        context.ui.toast.show({
          title: "Antigravity mode",
          message: res.applied ? `Mode set to ${res.modeId}` : `Mode queued: ${res.modeId} (applies on first turn)`,
          variant: "success",
          duration: 2400
        });
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity mode",
          message: formatRpcError(err),
          variant: "error"
        });
      }
    };
    const handleEffortCommand = async (rawArg) => {
      const arg = (rawArg ?? "").trim().toLowerCase();
      const sid = currentSessionID();
      let info;
      try {
        info = await rpc.thoughtLevelList(sid ? {
          sessionID: sid
        } : {});
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity thinking level",
          message: formatRpcError(err),
          variant: "error"
        });
        return;
      }
      let chosen = "";
      if (arg) {
        const match = info.options.find((o) => o.value.toLowerCase() === arg || o.name.toLowerCase() === arg);
        chosen = match ? match.value : arg;
      } else {
        const picked = await context.ui.dialog.select({
          title: "Antigravity Thinking Level (thought_level)",
          placeholder: "Select reasoning effort for this agy session\u2026",
          current: info.currentValue || undefined,
          options: info.options.map((o) => ({
            title: o.value === info.currentValue ? `${o.name} (${o.value}) \xB7 current` : `${o.name} (${o.value})`,
            value: o.value,
            ...o.description ? {
              description: o.description
            } : {}
          }))
        });
        if (!picked)
          return;
        chosen = picked;
      }
      try {
        const res = await rpc.thoughtLevelSet({
          ...sid ? {
            sessionID: sid
          } : {},
          value: chosen
        });
        context.ui.toast.show({
          title: "Antigravity thinking level",
          message: res.applied ? `Thinking level set to ${res.value}` : `Thinking level queued: ${res.value} (applies on first turn)`,
          variant: "success",
          duration: 2400
        });
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity thinking level",
          message: formatRpcError(err),
          variant: "error"
        });
      }
    };
    const handlePermissionsCommand = async () => {
      let rules;
      try {
        rules = await rpc.permissionsList();
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity permissions",
          message: formatRpcError(err),
          variant: "error"
        });
        return;
      }
      const options = [];
      for (const r of rules.allow) {
        options.push({
          title: r,
          value: `allow:${r}`,
          category: "Allow",
          description: "Select to remove rule"
        });
      }
      for (const r of rules.deny) {
        options.push({
          title: r,
          value: `deny:${r}`,
          category: "Deny",
          description: "Select to remove rule"
        });
      }
      for (const r of rules.ask) {
        options.push({
          title: r,
          value: `ask:${r}`,
          category: "Ask",
          description: "Select to remove rule"
        });
      }
      if (options.length === 0) {
        context.ui.toast.show({
          title: "Antigravity permissions",
          message: `No saved allow/deny/ask rules in ${rules.path}`,
          variant: "info",
          duration: 3000
        });
        return;
      }
      const picked = await context.ui.dialog.select({
        title: `Antigravity Permissions (${options.length} rules)`,
        placeholder: `Filter rules in ${rules.path} (Enter to remove)\u2026`,
        options
      });
      if (!picked)
        return;
      const sep = picked.indexOf(":");
      const bucket = picked.slice(0, sep);
      const rule = picked.slice(sep + 1);
      const confirmed = await context.ui.dialog.confirm({
        title: "Remove permission rule?",
        message: `Remove "${rule}" from permissions.${bucket} in ${rules.path}?`,
        label: {
          confirm: "Remove",
          cancel: "Cancel"
        }
      });
      if (!confirmed) {
        await handlePermissionsCommand();
        return;
      }
      try {
        const res = await rpc.permissionRemove({
          bucket,
          rule
        });
        context.ui.toast.show({
          title: "Antigravity permissions",
          message: res.removed ? `Removed ${rule} from ${bucket} (agy acp will reload when idle)` : `Rule "${rule}" was not found`,
          variant: res.removed ? "success" : "info",
          duration: 2800
        });
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity permissions",
          message: formatRpcError(err),
          variant: "error"
        });
      }
      await handlePermissionsCommand();
    };
    const handleLoginCommand = async (rawArg) => {
      const arg = (rawArg ?? "").trim().toLowerCase();
      let st;
      try {
        st = await rpc.status();
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity login",
          message: formatRpcError(err),
          variant: "error"
        });
        return;
      }
      const methods = st.authMethods && st.authMethods.length > 0 ? st.authMethods : [{
        id: "oauth-personal",
        name: "Continue with Google",
        description: "Sign in with Google in your browser"
      }, {
        id: "gemini-api-key",
        name: "Gemini API key",
        description: "Authenticate using a Gemini Developer API key"
      }, {
        id: "agent-platform",
        name: "Gemini Enterprise Agent Platform",
        description: "Use Application Default Credentials"
      }];
      let methodId = "";
      if (arg) {
        const match = methods.find((m) => m.id.toLowerCase() === arg || m.name.toLowerCase().includes(arg));
        methodId = match ? match.id : arg;
      } else {
        const picked = await context.ui.dialog.select({
          title: "Antigravity Sign In (agy acp)",
          placeholder: "Choose authentication method (SSH? Run `agy acp --login` in a terminal)\u2026",
          options: methods.map((m) => ({
            title: `${m.name} (${m.id})`,
            value: m.id,
            ...m.description ? {
              description: m.description
            } : {}
          }))
        });
        if (!picked)
          return;
        methodId = picked;
      }
      let apiKey;
      if (methodId === "gemini-api-key") {
        const typed = await context.ui.dialog.prompt({
          title: "Gemini API Key",
          description: "Leave blank to use GEMINI_API_KEY from the environment",
          placeholder: "Paste Gemini API key (optional)\u2026"
        });
        if (typed === undefined)
          return;
        if (typed.trim())
          apiKey = typed.trim();
      }
      context.ui.toast.show({
        title: "Antigravity login",
        message: `Authenticating via ${methodId}\u2026`,
        variant: "info",
        duration: 3000
      });
      try {
        await rpc.authLogin({
          methodId,
          ...apiKey ? {
            apiKey
          } : {}
        });
        context.ui.toast.show({
          title: "Antigravity login",
          message: `Signed in via ${methodId}`,
          variant: "success",
          duration: 2800
        });
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity login failed",
          message: `${formatRpcError(err)} (over SSH, run \`agy acp --login\`)`,
          variant: "error",
          duration: 4500
        });
      }
    };
    const handleLogoutCommand = async () => {
      const confirmed = await context.ui.dialog.confirm({
        title: "Sign out of Antigravity?",
        message: "Clear cached Antigravity CLI credentials via official ACP `logout`?",
        label: {
          confirm: "Sign out",
          cancel: "Cancel"
        }
      });
      if (!confirmed)
        return;
      try {
        await rpc.authLogout();
        context.ui.toast.show({
          title: "Antigravity",
          message: "Signed out of Antigravity CLI (run /agy-login to sign back in)",
          variant: "info",
          duration: 3000
        });
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity logout failed",
          message: formatRpcError(err),
          variant: "error"
        });
      }
    };
    const [trafficPreset, setTrafficPreset] = createSignal5({
      version: 0
    });
    const [artifactPreset, setArtifactPreset] = createSignal5({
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
    const FILE_VIEWER_COMMAND_ID = "fileviewer.view";
    const FILE_VIEWER_CLOSE_COMMAND_ID = "fileviewer.close";
    const hasFileViewer = () => context.keymap.commands().some((c) => c.id === FILE_VIEWER_COMMAND_ID);
    const handleArtifactCommand = async (rawArg) => {
      const tokens = (rawArg ?? "").trim().split(/\s+/).filter(Boolean);
      const lowerTokens = tokens.map((t) => t.toLowerCase());
      if (lowerTokens.includes("close") || lowerTokens.includes("off")) {
        context.ui.panel.close();
        if (context.keymap.commands().some((c) => c.id === FILE_VIEWER_CLOSE_COMMAND_ID)) {
          context.keymap.dispatch(FILE_VIEWER_CLOSE_COMMAND_ID);
        }
        return;
      }
      const sid = currentSessionID();
      if (!sid) {
        context.ui.toast.show({
          title: "Antigravity artifact",
          message: "Open an agy session first (use /agy)",
          variant: "warning",
          duration: 2800
        });
        return;
      }
      let presentation;
      let forceList = false;
      let forceBuiltin = false;
      const queryParts = [];
      for (const tok of tokens) {
        const lower = tok.toLowerCase();
        if (lower === "full" || lower === "fullscreen") {
          presentation = "fullscreen";
          forceBuiltin = true;
        } else if (lower === "builtin" || lower === "pane" || lower === "panel") {
          presentation = "panel";
          forceBuiltin = true;
        } else if (lower === "list" || lower === "pick") {
          forceList = true;
        } else {
          queryParts.push(tok);
        }
      }
      const query = queryParts.join(" ").trim();
      let listRes;
      try {
        listRes = await rpc.artifactsList({
          sessionID: sid
        });
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity artifact",
          message: formatRpcError(err),
          variant: "error"
        });
        return;
      }
      if (!listRes.cascadeId) {
        context.ui.toast.show({
          title: "Antigravity artifact",
          message: "No active agy conversation in this session yet. Send a prompt or attach one via /agy.",
          variant: "info",
          duration: 3000
        });
        return;
      }
      const items = listRes.artifacts;
      if (items.length === 0) {
        context.ui.toast.show({
          title: "Antigravity artifact",
          message: "No artifacts created yet in this agy conversation.",
          variant: "info",
          duration: 2600
        });
        return;
      }
      const fileViewerInstalled = hasFileViewer();
      const openArtifact = (item, opts = {}) => {
        if (fileViewerInstalled && !opts.builtin) {
          if (context.ui.panel.current()?.name === ARTIFACT_PANEL_NAME) {
            context.ui.panel.close();
          }
          context.keymap.dispatch(FILE_VIEWER_COMMAND_ID, item.path);
          return;
        }
        setArtifactPreset((prev) => ({
          name: item.name,
          version: prev.version + 1
        }));
        const opened = context.ui.panel.open(ARTIFACT_PANEL_NAME, opts.pres ? {
          presentation: opts.pres
        } : undefined);
        if (!opened) {
          context.ui.toast.show({
            title: "Antigravity artifact",
            message: "Unable to open artifact panel in this view.",
            variant: "warning",
            duration: 2600
          });
        }
      };
      if (query) {
        const qLower = query.toLowerCase();
        const stripMd = (s) => s.toLowerCase().replace(/\.md$/i, "");
        const match = items.find((a) => a.name.toLowerCase() === qLower) || items.find((a) => stripMd(a.name) === stripMd(qLower)) || items.find((a) => a.name.toLowerCase().startsWith(qLower)) || items.find((a) => a.name.toLowerCase().includes(qLower));
        if (match) {
          openArtifact(match, {
            pres: presentation,
            builtin: forceBuiltin
          });
          return;
        }
        context.ui.toast.show({
          title: "Antigravity artifact",
          message: `No artifact matching "${query}". Showing all artifacts\u2026`,
          variant: "warning",
          duration: 2400
        });
      }
      if (!forceList && items.length === 1) {
        openArtifact(items[0], {
          pres: presentation,
          builtin: forceBuiltin
        });
        return;
      }
      const byName = new Map(items.map((a) => [a.name, a]));
      let pendingAction = null;
      const actions = fileViewerInstalled ? [{
        bind: "ctrl+a",
        title: "Built-in pane",
        side: "left",
        selection: "required",
        onTrigger: (val) => {
          if (!val)
            return;
          pendingAction = {
            kind: "builtin",
            name: val
          };
          context.ui.dialog.clear();
        }
      }, {
        bind: "ctrl+y",
        title: "Copy path",
        side: "left",
        selection: "required",
        onTrigger: (val) => {
          const target = val ? byName.get(val) : undefined;
          if (!target)
            return;
          const ok = copyToClipboard(target.path);
          context.ui.toast.show({
            title: "Antigravity artifact",
            message: ok ? `Copied: ${target.path}` : target.path,
            variant: ok ? "success" : "info",
            duration: 2400
          });
        }
      }] : [{
        bind: "ctrl+f",
        title: "Fullscreen",
        side: "left",
        selection: "required",
        onTrigger: (val) => {
          if (!val)
            return;
          pendingAction = {
            kind: "fullscreen",
            name: val
          };
          context.ui.dialog.clear();
        }
      }, {
        bind: "ctrl+y",
        title: "Copy path",
        side: "left",
        selection: "required",
        onTrigger: (val) => {
          const target = val ? byName.get(val) : undefined;
          if (!target)
            return;
          const ok = copyToClipboard(target.path);
          context.ui.toast.show({
            title: "Antigravity artifact",
            message: ok ? `Copied: ${target.path}` : target.path,
            variant: ok ? "success" : "info",
            duration: 2400
          });
        }
      }];
      const picked = await context.ui.dialog.select({
        title: `Antigravity Artifacts (${listRes.cascadeId.slice(0, 8)})`,
        placeholder: fileViewerInstalled ? "Enter opens in file-viewer \xB7 filter by name or summary\u2026" : "Filter artifacts by name or summary\u2026",
        options: items.map((a) => ({
          title: a.requestFeedback ? `${a.name} [review]` : a.name,
          value: a.name,
          category: a.requestFeedback ? "Plans & Review" : a.kind === "binary" ? "Media & Files" : "Artifacts",
          description: a.summary ? truncate(a.summary, 88) : `${a.kind} \xB7 ${a.sizeBytes >= 1024 ? `${(a.sizeBytes / 1024).toFixed(1)}KB` : `${a.sizeBytes}B`}`,
          footer: formatShortAge(a.updatedAt)
        })),
        actions
      });
      if (pendingAction) {
        const act = pendingAction;
        const target = byName.get(act.name);
        if (target) {
          openArtifact(target, {
            pres: act.kind === "fullscreen" ? "fullscreen" : undefined,
            builtin: true
          });
        }
        return;
      }
      if (!picked)
        return;
      const target = byName.get(picked);
      if (!target)
        return;
      openArtifact(target, {
        pres: presentation,
        builtin: forceBuiltin
      });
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
    const syncFormCleared = (sessionID) => {
      if (!sessionID)
        return;
      const runSync = () => {
        context.data.session.form.invalidate(sessionID);
        context.data.session.form.sync(sessionID).catch(() => {});
      };
      runSync();
      const timer = setTimeout(() => {
        hydrationTimers.delete(timer);
        runSync();
      }, 350);
      timer.unref?.();
      hydrationTimers.add(timer);
    };
    const cancelStaleFormsAndSync = async (sessionID) => {
      if (!sessionID)
        return;
      const forms = context.data.session.form.list(sessionID) ?? [];
      await Promise.allSettled(forms.map((form) => context.data.session.form.cancel({
        sessionID,
        formID: form.id,
        message: "Resolved directly via Antigravity"
      })));
      syncFormCleared(sessionID);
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
      const title = pi.type === "run_command" ? "Run this command?" : pi.title?.trim() || `${pi.type.replace(/_/g, " ")} approval`;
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
      const allowOpts = rawOptions.filter((o) => !o.isDeny);
      const denyOpts = rawOptions.filter((o) => o.isDeny);
      const isStandardTwoChoice = rawOptions.length === 2 && allowOpts.length === 1 && denyOpts.length === 1 && rawOptions.every((o) => (o.scope ?? (o.isDeny ? 0 : 1)) <= 1);
      const options = [];
      const category = summaryLine ? truncate(summaryLine, 72) : undefined;
      const canOfferSkipPerms = allowOpts.length > 0 && !getSharedGatewayStatus()?.skipPermissions;
      if (isStandardTwoChoice) {
        const allowOpt = allowOpts[0];
        const denyOpt = denyOpts[0];
        const allowTitle = pi.type === "run_command" ? "Yes, run command" : pi.type === "edit_file" ? "Yes, allow edit" : pi.type === "read_file" ? "Yes, allow reading" : pi.type === "fetch_url" ? "Yes, allow URL" : "Yes, allow";
        options.push({
          title: allowTitle,
          value: `opt:${allowOpt.id}`,
          description: "Allow once",
          category
        });
        if (pi.persistRule) {
          options.push({
            title: pi.persistRule.label,
            value: APPROVAL_PERSIST_VALUE,
            description: pi.persistRule.description,
            category
          });
        }
        if (canOfferSkipPerms) {
          options.push({
            title: "\u26A0 Dangerously skip permissions",
            value: APPROVAL_SKIP_PERMS_VALUE,
            description: "Restart agy acp with --dangerously-skip-permissions and continue immediately",
            category
          });
        }
        options.push({
          title: "No, cancel",
          value: `opt:${denyOpt.id}`,
          description: "Deny",
          category
        });
      } else {
        let insertedSkipPerms = false;
        for (const opt of rawOptions) {
          if (canOfferSkipPerms && !insertedSkipPerms && opt.isDeny) {
            options.push({
              title: "\u26A0 Dangerously skip permissions",
              value: APPROVAL_SKIP_PERMS_VALUE,
              description: "Restart agy acp with --dangerously-skip-permissions and continue immediately",
              category
            });
            insertedSkipPerms = true;
          }
          const hints = [];
          if (opt.id === pi.defaultOptionId)
            hints.push("Default");
          if (opt.isDeny)
            hints.push("Deny");
          options.push({
            title: opt.text || opt.id,
            value: `opt:${opt.id}`,
            ...hints.length > 0 ? {
              description: hints.join(" \xB7 ")
            } : {},
            category
          });
        }
        if (canOfferSkipPerms && !insertedSkipPerms) {
          options.push({
            title: "\u26A0 Dangerously skip permissions",
            value: APPROVAL_SKIP_PERMS_VALUE,
            description: "Restart agy acp with --dangerously-skip-permissions and continue immediately",
            category
          });
        }
      }
      options.push({
        title: pi.writeInLabel || "Type your own answer",
        value: APPROVAL_CUSTOM_VALUE,
        description: "Deny and tell agy what to do instead",
        category: "Other"
      });
      const picked = await context.ui.dialog.select({
        title,
        placeholder: summaryLine ? truncate(summaryLine, 72) : "Choose an option\u2026",
        options
      });
      if (!picked)
        return false;
      if (picked === APPROVAL_SKIP_PERMS_VALUE) {
        const allowOpt = allowOpts[0] ?? rawOptions[0];
        await rpc.submitInteraction({
          cascadeId,
          trajectoryId: pi.trajectoryId || undefined,
          stepIndex: pi.stepIndex,
          substepIndex: pi.substepIndex,
          type: pi.type,
          optionId: allowOpt.id,
          allow: true,
          scope: allowOpt.scope ?? 1,
          target: pi.target,
          dangerouslySkipPermissions: true
        });
        context.ui.toast.show({
          title: "Antigravity (--dangerously-skip-permissions)",
          message: "Restarted agy acp with --dangerously-skip-permissions and continuing",
          variant: "warning",
          duration: 3500
        });
        return true;
      }
      if (picked === APPROVAL_PERSIST_VALUE && pi.persistRule) {
        const allowOpt = allowOpts[0] ?? rawOptions[0];
        await rpc.submitInteraction({
          cascadeId,
          trajectoryId: pi.trajectoryId || undefined,
          stepIndex: pi.stepIndex,
          substepIndex: pi.substepIndex,
          type: pi.type,
          optionId: allowOpt.id,
          allow: true,
          scope: allowOpt.scope ?? 1,
          target: pi.target,
          persistAllowRule: pi.persistRule.rule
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
            await cancelStaleFormsAndSync(sid);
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
            await cancelStaleFormsAndSync(sid);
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
    const cycleAgentKeepingAgyModel = async () => {
      if (agentCycleInFlight)
        return;
      const sid = currentSessionID();
      if (!sid || context.ui.model.current()?.providerID !== "agy")
        return;
      const loc = context.location ?? context.data.location.default();
      const agents = (context.data.location.agent.list(loc) ?? []).filter((a) => (a.mode === "primary" || a.mode === "all") && !a.hidden);
      if (agents.length < 2)
        return;
      const currentAgent = getCurrentAgent(sid);
      const idx = agents.findIndex((a) => a.id.toLowerCase() === currentAgent);
      const next = agents[(idx >= 0 ? idx + 1 : 1) % agents.length];
      const nextLower = next.id.toLowerCase();
      agentCycleInFlight = true;
      suppressVariantTrack();
      try {
        if (nextLower === "plan" || nextLower === "agy-plan") {
          const curVar = context.ui.model.current()?.variant;
          if (currentAgent !== "plan" && currentAgent !== "agy-plan") {
            savedNonPlanVariantBySession.set(sid, curVar === "accept-edits" || curVar === "auto" ? curVar : undefined);
          }
          await syncServerModelVariant(sid, undefined);
          suppressVariantTrack();
          await context.client.session.switchAgent({
            sessionID: sid,
            agent: next.id
          });
          setLocalAgent(sid, next.id);
          setVariantSafely(undefined);
          rpc.modeSet({
            sessionID: sid,
            modeId: "plan"
          }).catch(() => {});
        } else {
          const targetVariant = nextLower === "accept-edits" || nextLower === "agy-accept-edits" ? "accept-edits" : nextLower === "auto" || nextLower === "agy-auto" ? "auto" : nextLower === "default" || nextLower === "agy-default" ? undefined : savedNonPlanVariantBySession.get(sid);
          armExpectedVariant(sid, targetVariant);
          await context.client.session.switchAgent({
            sessionID: sid,
            agent: next.id
          });
          setLocalAgent(sid, next.id);
          await syncServerModelVariant(sid, targetVariant);
          rpc.modeSet({
            sessionID: sid,
            modeId: targetVariant ?? "default"
          }).catch(() => {});
        }
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity",
          message: formatRpcError(err),
          variant: "error"
        });
      } finally {
        agentCycleInFlight = false;
      }
    };
    createEffect5(() => {
      const sid = currentSessionID();
      const cur = context.ui.model.current();
      if (!sid || cur?.providerID !== "agy")
        return;
      const variant = cur.variant === "accept-edits" || cur.variant === "auto" ? cur.variant : undefined;
      const agent = getCurrentAgent(sid);
      if (agent !== "plan") {
        if (Date.now() > suppressVariantTrackUntil) {
          savedNonPlanVariantBySession.set(sid, variant);
        }
        return;
      }
      if (variant && Date.now() > suppressVariantTrackUntil && !agentCycleInFlight) {
        setVariantSafely(undefined);
      }
    });
    const unsubFormHydration = context.data.listen(({
      details: event
    }) => {
      if (event.type === "session.agent.selected" || event.type === "session.model.selected") {
        if (pendingExpectedVariant && Date.now() <= pendingExpectedVariant.expiresAt && event.data?.sessionID === pendingExpectedVariant.sessionID) {
          const target = pendingExpectedVariant.variant;
          suppressVariantTrack(400);
          queueMicrotask(() => setVariantSafely(target));
        }
        return;
      }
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
    const unsubApprovalCleared = rpc.on("approval.cleared", (event) => {
      const here = context.location?.directory;
      if (here && event.location?.directory && event.location.directory !== here)
        return;
      const sid = event.data.sessionID;
      if (!sid)
        return;
      syncFormCleared(sid);
    });
    const unregisterSessionPanel = context.ui.slot({
      append: "session.panel",
      render: (panel) => _$createComponent5(Switch, {
        get children() {
          return [_$createComponent5(Match, {
            get when() {
              return panel.name === TRAFFIC_PANEL_NAME;
            },
            get children() {
              return _$createComponent5(TrafficPane, {
                panel,
                preset: trafficPreset
              });
            }
          }), _$createComponent5(Match, {
            get when() {
              return panel.name === ARTIFACT_PANEL_NAME;
            },
            get children() {
              return _$createComponent5(ArtifactPane, {
                panel,
                preset: artifactPreset,
                onPickArtifact: () => void handleArtifactCommand("list")
              });
            }
          })];
        }
      })
    });
    const unregisterComposerTop = context.ui.slot({
      append: "session.composer.top",
      render: (input) => _$createComponent5(AgyPendingActionSlot, {
        get sessionID() {
          return input.sessionID;
        },
        onOpenApproval: (sid) => void openApprovalDialog(sid)
      })
    });
    const unregisterPromptFooter = context.ui.slot({
      append: "prompt.footer.status",
      render: (input) => _$createComponent5(AgyPromptFooterSlot, input)
    });
    const unregisterSidebar = context.ui.slot({
      append: "sidebar.content",
      render: (input) => _$createComponent5(AgySidebarSlot, {
        get sessionID() {
          return input.sessionID;
        },
        onRestorePermissions: () => void setSkipPermissions(false)
      })
    });
    const unregisterFooter = context.ui.slot({
      append: "home.footer.status",
      render: () => _$createComponent5(AgyHomeFooterSlot, {})
    });
    context.keymap.layer(() => {
      const candidate = context.keymap.shortcuts("agent.cycle")[0];
      const bindKey = candidate && /^[a-z0-9+_-]+$/i.test(candidate) ? candidate.toLowerCase() : "shift+tab";
      return {
        mode: "base",
        priority: 50,
        enabled: () => Boolean(currentSessionID() && context.ui.model.current()?.providerID === "agy"),
        commands: [{
          id: "agy.agent_cycle",
          title: "Antigravity: cycle primary agent (keep agy model)",
          group: "Antigravity",
          bind: bindKey,
          run: () => void cycleAgentKeepingAgyModel()
        }]
      };
    });
    context.keymap.layer(() => {
      const candidate = context.keymap.shortcuts("variant.cycle")[0];
      const bindKey = candidate && /^[a-z0-9+_-]+$/i.test(candidate) ? candidate.toLowerCase() : "ctrl+t";
      return {
        mode: "base",
        priority: 50,
        enabled: () => {
          const sid = currentSessionID();
          return Boolean(sid && context.ui.model.current()?.providerID === "agy" && getCurrentAgent(sid) === "plan");
        },
        commands: [{
          id: "agy.plan_disable_variant_cycle",
          bind: bindKey,
          run: () => {}
        }]
      };
    });
    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [{
        id: "agy.open",
        title: "Antigravity: open agy session (native)",
        group: "Antigravity",
        description: "Pick or create a live agy acp session (/agy [new|<id>|dangerously-skip-permissions [off]])",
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
        id: "agy.mode",
        title: "Antigravity: set agy mode (default / accept-edits / auto / plan)",
        group: "Antigravity",
        description: "Switch official agy acp mode for the current session (also via Ctrl+T on agy/* models)",
        palette: true,
        slash: {
          name: "agy-mode",
          arguments: true
        },
        run: (input) => void handleModeCommand(input)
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
        id: "agy.artifact",
        title: "Antigravity: view session artifacts (/artifact)",
        group: "Antigravity",
        description: "Browse and read Markdown plans, walkthroughs, and other artifacts for the current agy conversation",
        palette: true,
        suggested: true,
        slash: {
          name: "artifact",
          aliases: ["agy-artifact"],
          arguments: true
        },
        run: (input) => void handleArtifactCommand(input)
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
        id: "agy.effort",
        title: "Antigravity: set thinking level (thought_level)",
        group: "Antigravity",
        description: "Pick or set official ACP reasoning effort (low / medium / high / xhigh)",
        palette: true,
        slash: {
          name: "agy-effort",
          aliases: ["agy-thought"],
          arguments: true
        },
        run: (input) => void handleEffortCommand(input)
      }, {
        id: "agy.permissions",
        title: "Antigravity: manage saved permission rules",
        group: "Antigravity",
        description: "View and remove allow / deny / ask rules from ~/.gemini/antigravity-cli/settings.json",
        palette: true,
        slash: {
          name: "agy-permissions"
        },
        run: () => void handlePermissionsCommand()
      }, {
        id: "agy.login",
        title: "Antigravity: sign in (ACP authenticate)",
        group: "Antigravity",
        description: "Authenticate Antigravity CLI via official ACP authenticate (Google OAuth / API key / Enterprise)",
        palette: true,
        slash: {
          name: "agy-login",
          arguments: true
        },
        run: (input) => void handleLoginCommand(input)
      }, {
        id: "agy.logout",
        title: "Antigravity: sign out (ACP logout)",
        group: "Antigravity",
        description: "Sign out and clear cached Antigravity CLI credentials via official ACP logout",
        palette: true,
        slash: {
          name: "agy-logout"
        },
        run: () => void handleLogoutCommand()
      }]
    }));
    return () => {
      for (const timer of hydrationTimers)
        clearTimeout(timer);
      hydrationTimers.clear();
      unsubFormHydration();
      unsubApprovalPending();
      unsubApprovalCleared();
      unregisterSessionPanel();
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
