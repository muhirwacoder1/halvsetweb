import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export const replyState = v.object({
  messageId: v.string(),
  attempt: v.number(),
  status: v.union(v.literal('queued'), v.literal('generating'), v.literal('failed'), v.literal('limited')),
});

export default defineSchema({
  profiles: defineTable({
    owner: v.string(), name: v.string(), vibes: v.array(v.string()),
    rememberChats: v.boolean(), pushNotifications: v.boolean(), newMessages: v.boolean(),
    checkIns: v.boolean(), avatarKey: v.optional(v.string()), updatedAt: v.number(),
  }).index('by_owner', ['owner']),
  threads: defineTable({
    owner: v.string(), agentThreadId: v.string(), title: v.string(), updatedAt: v.number(),
    reply: v.optional(replyState), aiFirstOrder: v.optional(v.number()),
  })
    .index('by_owner_and_updatedAt', ['owner', 'updatedAt']),
  replyLimits: defineTable({ owner: v.string(), attempts: v.array(v.number()) })
    .index('by_owner', ['owner']),
  messageRequests: defineTable({ owner: v.string(), requestId: v.string(), threadId: v.id('threads'), messageId: v.string(), createdAt: v.number() })
    .index('by_owner_and_requestId', ['owner', 'requestId']),
  media: defineTable({
    owner: v.string(), key: v.string(), kind: v.union(v.literal('avatar'), v.literal('voice')),
    contentType: v.string(), size: v.number(), status: v.union(v.literal('pending'), v.literal('ready')),
    expiresAt: v.number(), createdAt: v.number(),
  }).index('by_owner_and_createdAt', ['owner', 'createdAt']).index('by_key', ['key']),
});
