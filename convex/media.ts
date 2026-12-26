'use node';
import { v } from 'convex/values';
import { R2 } from '@convex-dev/r2';
import { HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { action, internalAction } from './_generated/server';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { componentRefs } from './componentRefs';
import { validateMedia } from '../src/mediaPolicy';

export const requestUpload = action({
  args: { kind: v.union(v.literal('avatar'), v.literal('voice')), contentType: v.string(), size: v.number() },
  returns: v.object({ id: v.id('media'), url: v.string(), contentType: v.string() }),
  handler: async (ctx, args): Promise<{ id: Id<'media'>; url: string; contentType: string }> => {
    const user = await ctx.auth.getUserIdentity();
    if (!user) throw new Error('Sign in to upload files.');
    const policy = validateMedia(args.kind, args.contentType, args.size);
    const key = `${encodeURIComponent(user.subject)}/${args.kind}/${crypto.randomUUID()}`;
    const id = await ctx.runMutation(internal.mediaRecords.create, { owner: user.tokenIdentifier, key, kind: args.kind, ...policy, expiresAt: Date.now() + 5 * 60000 });
    const r2 = new R2(componentRefs.r2);
    const url = await getSignedUrl(r2.client, new PutObjectCommand({ Bucket: r2.config.bucket, Key: key, ContentType: policy.contentType }), { expiresIn: 300 });
    return { id, url, contentType: policy.contentType };
  },
});
export const finishUpload = action({
  args: { id: v.id('media') }, returns: v.object({ url: v.string() }),
  handler: async (ctx, args): Promise<{ url: string }> => {
    const user = await ctx.auth.getUserIdentity();
    if (!user) throw new Error('Sign in to finish uploading.');
    const row = await ctx.runQuery(internal.mediaRecords.owned, { id: args.id, owner: user.tokenIdentifier });
    if (!row) throw new Error('Upload unavailable.');
    const r2 = new R2(componentRefs.r2);
    if (row.status === 'ready') return { url: await r2.getUrl(row.key, { expiresIn: 300 }) };
    if (row.expiresAt < Date.now()) throw new Error('The upload expired. Try again.');
    const actual = await r2.client.send(new HeadObjectCommand({ Bucket: r2.config.bucket, Key: row.key }));
    const type = actual.ContentType?.split(';')[0].toLowerCase();
    if (typeof actual.ContentLength !== 'number' || actual.ContentLength !== row.size || type !== row.contentType) {
      await r2.deleteObject(ctx, row.key);
      await ctx.runMutation(internal.mediaRecords.discard, { id: row.id });
      throw new Error('Uploaded file size or type did not match. Please choose the file again.');
    }
    validateMedia(row.kind, row.contentType, actual.ContentLength);
    await r2.syncMetadata(ctx, row.key);
    await ctx.runMutation(internal.mediaRecords.ready, { id: row.id, owner: user.tokenIdentifier });
    return { url: await r2.getUrl(row.key, { expiresIn: 300 }) };
  },
});
export const readUrl = action({
  args: { id: v.id('media') }, returns: v.string(),
  handler: async (ctx, args): Promise<string> => {
    const user = await ctx.auth.getUserIdentity();
    if (!user) throw new Error('Sign in to open files.');
    const row = await ctx.runQuery(internal.mediaRecords.owned, { id: args.id, owner: user.tokenIdentifier });
    if (!row || row.status !== 'ready') throw new Error('File unavailable.');
    return new R2(componentRefs.r2).getUrl(row.key, { expiresIn: 300 });
  },
});
export const avatarUrl = action({
  args: {}, returns: v.union(v.null(), v.string()),
  handler: async (ctx): Promise<string | null> => {
    const user = await ctx.auth.getUserIdentity();
    if (!user) throw new Error('Sign in to open your avatar.');
    const profile = await ctx.runQuery(internal.mediaRecords.avatarForOwner, { owner: user.tokenIdentifier });
    if (!profile) return null;
    return new R2(componentRefs.r2).getUrl(profile, { expiresIn: 300 });
  },
});
export const cancelUpload = action({
  args: { id: v.id('media') }, returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const user = await ctx.auth.getUserIdentity();
    if (!user) throw new Error('Sign in to cancel uploads.');
    const row = await ctx.runQuery(internal.mediaRecords.owned, { id: args.id, owner: user.tokenIdentifier });
    if (!row || row.status === 'ready') return null;
    await new R2(componentRefs.r2).deleteObject(ctx, row.key);
    await ctx.runMutation(internal.mediaRecords.discard, { id: row.id });
    // The scheduled cleanup also runs after the signed PUT URL has expired.
    return null;
  },
});
export const cleanupExpired = internalAction({
  args: { key: v.string() }, returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const row = await ctx.runQuery(internal.mediaRecords.byKey, { key: args.key });
    if (row?.status === 'ready') return null;
    if (row && row.expiresAt > Date.now()) return null;
    await new R2(componentRefs.r2).deleteObject(ctx, args.key);
    if (row) await ctx.runMutation(internal.mediaRecords.discard, { id: row.id });
    return null;
  },
});
