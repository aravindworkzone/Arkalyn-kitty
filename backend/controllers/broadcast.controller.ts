import { sendBroadcastService } from '../services/broadcast.service';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/response';
import { AppError } from '../helpers/AppError';

export const sendBroadcast = asyncHandler(async (req, res) => {
    if (!req.user?._id) throw new AppError('Unauthorized', 401);
    if (!req.group?._id) throw new AppError('Group not found', 400);

    const result = await sendBroadcastService({
        groupId: req.group._id,
        groupName: req.group.name,
        senderId: req.user._id,
        title: req.body.title,
        message: req.body.message,
        toAll: req.body.toAll,
        recipients: req.body.recipients,
    });

    sendSuccess(res, result, 'Message sent');
});
