import mongoose from 'mongoose';
import GroupMember from '../models/group_member.model';
import { AppError } from '../helpers/AppError';
import { logger } from '../utils/logger';
import { createNotification } from './notification.service';

export interface SendBroadcastInput {
    groupId: mongoose.Types.ObjectId;
    groupName: string;
    senderId: mongoose.Types.ObjectId;
    title: string;
    message: string;
    toAll: boolean;
    recipients: string[];
}

/**
 * Sends a message written by the super admin to some or all of the group.
 *
 * Each recipient gets an ordinary notification, so the feed, the live toast,
 * the unread count and push all work as they do for every other type.
 *
 * The sender is a valid recipient, and part of "all": getting their own copy is
 * how they confirm the message went out.
 */
export const sendBroadcastService = async (
    data: SendBroadcastInput
): Promise<{ sent: number; failed: number }> => {
    const members = await GroupMember.find({ groupId: data.groupId, isDeleted: false }).select('userId');
    const memberIds = new Set(members.map((m) => String(m.userId)));

    const targets = data.toAll ? [...memberIds] : [...new Set(data.recipients)];

    // Membership is checked here and not trusted from the client: otherwise any
    // user id could be messaged through a group they are not in.
    if (targets.some((id) => !memberIds.has(id))) {
        throw new AppError('Some selected people are not members of this group', 400);
    }

    const results = await Promise.allSettled(
        targets.map((recipient) =>
            createNotification({
                recipient,
                actor: data.senderId,
                group: data.groupId,
                type: 'GROUP_BROADCAST',
                metadata: { title: data.title, message: data.message, groupName: data.groupName },
                push: { title: `${data.title} · ${data.groupName}`, body: data.message },
            })
        )
    );

    const failures = results.filter((r) => r.status === 'rejected');
    if (failures.length > 0) {
        logger.warn({ err: failures[0].reason, failed: failures.length }, 'Broadcast delivery failed');
    }
    if (failures.length === targets.length) {
        throw new AppError('The message could not be sent. Please try again.', 500);
    }

    return { sent: targets.length - failures.length, failed: failures.length };
};
