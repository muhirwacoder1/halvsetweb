import { v } from 'convex/values';
import { query, mutation } from './_generated/server';
import { VIBES } from '../src/model';

const fields = {
  name: v.string(), vibes: v.array(v.string()), rememberChats: v.boolean(),
  pushNotifications: v.boolean(), newMessages: v.boolean(), checkIns: v.boolean(),
};
export const me = query({
  args: {}, returns: v.union(v.null(), v.object({ ...fields, avatarKey: v.union(v.string(), v.null()) })),
  handler: async ctx => {
    const user = await ctx.auth.getUserIdentity();
    if (!user) return null;
    const profile = await ctx.db.query('profiles').withIndex('by_owner', q => q.eq('owner', user.tokenIdentifier)).unique();
    if (!profile) return null;
    const { name, vibes, rememberChats, pushNotifications, newMessages, checkIns, avatarKey } = profile;
    return { name, vibes, rememberChats, pushNotifications, newMessages, checkIns, avatarKey: avatarKey ?? null };
  },
});
export const save = mutation({
  args: fields, returns: v.null(),
  handler: async (ctx, args) => {
    const user = await ctx.auth.getUserIdentity();
    if (!user) throw new Error('Sign in to save your preferences.');
    if (args.name.trim().length > 60 || args.vibes.length === 0 || args.vibes.length > 8 ||
      !args.vibes.every(v => VIBES.includes(v as typeof VIBES[number])) || new Set(args.vibes).size !== args.vibes.length) throw new Error('Check your name and selected vibes.');
    const profile = await ctx.db.query('profiles').withIndex('by_owner', q => q.eq('owner', user.tokenIdentifier)).unique();
    const values = { ...args, name: args.name.trim(), updatedAt: Date.now() };
    if (profile) await ctx.db.patch(profile._id, values);
    else await ctx.db.insert('profiles', { owner: user.tokenIdentifier, ...values });
    return null;
  },
});
