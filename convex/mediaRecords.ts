import { v } from 'convex/values';
import { internalMutation, internalQuery } from './_generated/server';
import { internal } from './_generated/api';

const kind = v.union(v.literal('avatar'), v.literal('voice'));
const fields = { owner: v.string(), key: v.string(), kind, contentType: v.string(), size: v.number(), expiresAt: v.number() };
const record = v.object({ ...fields, id: v.id('media'), status: v.union(v.literal('pending'), v.literal('ready')) });
export const create = internalMutation({
  args: fields, returns: v.id('media'),
  handler: async (ctx, args) => {
    const recent = await ctx.db.query('media').withIndex('by_owner_and_createdAt', q => q.eq('owner', args.owner).gte('createdAt', Date.now() - 60000)).take(8);
    if (recent.length >= 8) throw new Error('Please wait a minute before uploading again.');
    const id = await ctx.db.insert('media', { ...args, status: 'pending', createdAt: Date.now() });
    await ctx.scheduler.runAfter(6 * 60000, internal.media.cleanupExpired, { key: args.key });
    return id;
  },
});
export const owned = internalQuery({
  args: { id: v.id('media'), owner: v.string() }, returns: v.union(v.null(), record),
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row || row.owner !== args.owner) return null;
    return { id: row._id, owner: row.owner, key: row.key, kind: row.kind, contentType: row.contentType, size: row.size, expiresAt: row.expiresAt, status: row.status };
  },
});
export const byKey = internalQuery({
  args: { key: v.string() }, returns: v.union(v.null(), v.object({ id: v.id('media'), status: v.union(v.literal('pending'), v.literal('ready')), expiresAt: v.number() })),
  handler: async (ctx, args) => {
    const row = await ctx.db.query('media').withIndex('by_key', q => q.eq('key', args.key)).unique();
    return row ? { id: row._id, status: row.status, expiresAt: row.expiresAt } : null;
  },
});
export const avatarForOwner = internalQuery({
  args: { owner: v.string() }, returns: v.union(v.null(), v.string()),
  handler: async (ctx, args) => {
    const profile = await ctx.db.query('profiles').withIndex('by_owner', q => q.eq('owner', args.owner)).unique();
    if (!profile?.avatarKey) return null;
    const file = await ctx.db.query('media').withIndex('by_key', q => q.eq('key', profile.avatarKey!)).unique();
    return file?.owner === args.owner && file.status === 'ready' ? file.key : null;
  },
});
export const ready = internalMutation({
  args: { id: v.id('media'), owner: v.string() }, returns: v.null(),
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row || row.owner !== args.owner || row.expiresAt < Date.now()) throw new Error('The upload expired. Please try again.');
    await ctx.db.patch(row._id, { status: 'ready' });
    if (row.kind === 'avatar') {
      const profile = await ctx.db.query('profiles').withIndex('by_owner', q => q.eq('owner', args.owner)).unique();
      if (!profile) throw new Error('Complete your profile before uploading an avatar.');
      await ctx.db.patch(profile._id, { avatarKey: row.key, updatedAt: Date.now() });
    }
    return null;
  },
});
export const discard = internalMutation({
  args: { id: v.id('media') }, returns: v.null(),
  handler: async (ctx, args) => { if (await ctx.db.get(args.id)) await ctx.db.delete(args.id); return null; },
});
