import { z } from 'zod';
import { groupIdParamSchema, objectIdSchema } from './common';

// ⚠️ Keep the lengths in sync with frontend/src/page/BroadcastPage.tsx.
export const sendBroadcastBodySchema = z
    .object({
        title: z
            .string()
            .trim()
            .min(1, 'Title is required')
            .max(80, 'Title must be at most 80 characters'),
        message: z
            .string()
            .trim()
            .min(1, 'Message is required')
            .max(500, 'Message must be at most 500 characters'),
        // "Everyone" is resolved on the server, so it is right even if the
        // sender's member list is out of date.
        toAll: z.boolean().default(false),
        recipients: z.array(objectIdSchema).max(1000, 'Too many members selected').default([]),
    })
    .refine((body) => body.toAll || body.recipients.length > 0, {
        message: 'Select at least one member',
        path: ['recipients'],
    });

export const broadcastParamsSchema = z.object({ groupId: groupIdParamSchema });
