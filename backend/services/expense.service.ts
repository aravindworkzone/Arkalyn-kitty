import mongoose from "mongoose";
import Expense, { IExpense } from "../models/expense.model";
import Group from "../models/group.model";
import GroupTransaction from "../models/group_transaction.model";
import GroupEvent from "../models/group_event.model";
import { AppError } from "../helpers/AppError";
import User from "../models/user.model";
import Category from "../models/category.model";
import GroupMembers from "../models/group_member.model";
import { PAYMENT_TYPES, PaymentType } from "../models/expense.model";
import { debitGroupBalance, refundGroupBalance } from "../helpers/balanceOps";
import { findActiveFunderLink, drawOnCredit, releaseCredit } from "./groupLink.service";
import { getGroupPlan, assertFeature } from "../helpers/planLimits";
import { assertExpenseRole, assertGroupTypeFeature, expensesDeniedMessage, groupFeaturesOf } from "../helpers/groupTypes";
import type { GroupPurpose } from "../models/group.model";

interface ExpenseData {
    user: string;
    group: {
        _id: string;
        balance: number;
        // Required, not optional, and deliberately so. The group's type decides
        // whether it may record expenses at all, and an optional field would let
        // a caller omit it and silently resolve to FAMILY — passing the gate.
        // Required means the compiler names every call site that has to supply it.
        purpose: GroupPurpose;
    };
    category: string;
    // Optional credit category (pool) the expense is drawn from.
    creditCategory?: string;
    // Optional connected group whose money this expense is attributed to.
    fundedByGroup?: string;
    title: string;
    description?: string;
    amount: number;
    paymentType: PaymentType;
    paidBy: string;
    date: Date;
    splitBetween?: {
        userId: string;
        amount: number;
    }[];
}

// Validate an optional credit category: must be a non-deleted CREDIT category
// of this group. Returns the ObjectId to store, or undefined when not supplied.
const resolveCreditCategory = async (
    groupId: string,
    creditCategory: string | undefined,
    session: mongoose.ClientSession
) => {
    const ref = creditCategory?.trim();
    if (!ref) return undefined;
    if (!mongoose.Types.ObjectId.isValid(ref)) throw new AppError("Invalid credit category", 400);
    const found = await Category.findOne({
        _id: ref,
        groupId,
        type: "CREDIT",
        isDeleted: false,
    }).session(session);
    if (!found) throw new AppError("Invalid credit category", 400);
    return found._id;
};

// Validate an optional funding group: must be a Reserve with an ACTIVE credit
// line to THIS group. Returns the link, whose credit the expense is charged to.
const resolveCreditLink = async (
    groupId: string,
    fundedByGroup: string | undefined,
    session: mongoose.ClientSession
) => {
    const ref = fundedByGroup?.trim();
    if (!ref) return undefined;
    const link = await findActiveFunderLink(
        new mongoose.Types.ObjectId(groupId),
        ref,
        session
    );
    if (!link) throw new AppError("That group does not give this group credit", 400);
    return link;
};

// Spending on credit is part of a group connection, which the HOST pays for —
// the same gate requireLinkHostPlan applies on /approve. Checked at draw time
// because a plan can lapse after the link was approved.
const assertCanSpendOnCredit = async (groupId: string, session: mongoose.ClientSession) => {
    const plan = await getGroupPlan(new mongoose.Types.ObjectId(groupId), session);
    assertFeature(
        plan,
        "linkGroups",
        "Paying with Reserve credit needs this group on Pro or Organization."
    );
};

export const createExpenseService = async (data: ExpenseData) => {
    const groupData = data.group;
    const category = data.category.trim();
    const title = data.title.trim();
    const amount = data.amount;
    const splitBetween = Array.isArray(data.splitBetween) ? data.splitBetween : [];
    const paidBy = data.paidBy.trim();
    const paymentType = data.paymentType;
    const date = data.date ?? null;
    const userId = data.user;

    if (!groupData._id || !category || !title || !amount || !paidBy || !paymentType || !date) {
        throw new AppError("All fields are required", 400);
    }

    // A Chit holds money the rotation has already promised to a member, so it
    // records no expenses. Gated here in the service rather than only on the router, because
    // the MCP server's add_expense tool calls this function directly and never
    // passes through Express middleware.
    //
    // Creation only. Editing and deleting stay open, so a group that already
    // carries expenses can still have them corrected or unwound. Freezing them
    // would strand money with no fix.
    assertGroupTypeFeature(
        groupData.purpose,
        "expenses",
        expensesDeniedMessage(groupData.purpose)
    );

    // A Reserve's wallet backs its Family groups' credit, so only its super admin
    // spends from it. Looked up here for the same MCP reason, and only for a type
    // that needs it.
    if (groupFeaturesOf(groupData.purpose).superAdminExpensesOnly) {
        const member = await GroupMembers.findOne({ groupId: groupData._id, userId, isDeleted: false }).select("role");
        assertExpenseRole(groupData.purpose, member?.role);
    }

    // Paid on credit, the money comes from the Reserve, so this group's own
    // balance is irrelevant; the credit limit and the Reserve's wallet are
    // checked atomically in drawOnCredit instead.
    const onCredit = Boolean(data.fundedByGroup?.trim());
    if (!onCredit && groupData.balance < amount) {
        throw new AppError("Amount cannot be greater than group balance", 400);
    }

    const ids = [
        groupData._id,
        category,
        paidBy,
        ...splitBetween.map(s => s.userId)
    ];

    const validObjectIds = ids.every(id => mongoose.Types.ObjectId.isValid(id));
    if (!validObjectIds) {
        throw new AppError("Invalid ID format", 400);
    }

    if(title.length < 3 || title.length > 100) {
        throw new AppError("Title must be between 3 and 100 characters", 400);
    }

    if (amount <= 0) {
        throw new AppError("Valid amount required", 400);
    }

    if (!PAYMENT_TYPES.includes(paymentType)) {
        throw new AppError("Invalid payment type", 400);
    }

    const expenseDate = new Date(date);
    if (isNaN(expenseDate.getTime())) {
        throw new AppError("Invalid date format", 400);
    }

    const paidByUser = await User.findById(paidBy);
    if (!paidByUser) {
        throw new AppError("Paid by user not found", 400);
    }

    const session = await mongoose.startSession();
    try {
        session.startTransaction();
        const creditCategoryId = await resolveCreditCategory(groupData._id, data.creditCategory, session);
        const creditLink = await resolveCreditLink(groupData._id, data.fundedByGroup, session);
        if (creditLink) await assertCanSpendOnCredit(groupData._id, session);

        const expense: {
            groupId: string;
            category: string;
            creditCategory?: mongoose.Types.ObjectId;
            fundedByGroup?: mongoose.Types.ObjectId;
            creditLink?: mongoose.Types.ObjectId;
            title: string;
            description?: string;
            amount: number;
            paidBy: string;
            paymentType: PaymentType;
            date: Date;
            splitBetween: { userId: string; amount: number }[];
        } = {
            groupId: groupData._id,
            category,
            title,
            amount,
            paidBy,
            paymentType,
            date,
            splitBetween: [],
        };
        if (creditCategoryId) expense.creditCategory = creditCategoryId;
        if (creditLink) {
            expense.fundedByGroup = creditLink.sourceGroupId as mongoose.Types.ObjectId;
            expense.creditLink = creditLink._id as mongoose.Types.ObjectId;
        }
        if (data.description?.trim()) expense.description = data.description.trim();

        if (splitBetween.length > 0) {
            expense.splitBetween = splitBetween;
        }

        const expenseSave = new Expense(expense);

        await expenseSave.save({ session });

        if (creditLink) {
            // The Reserve's wallet pays and this group owes it; this group's
            // own balance does not move, so there is no DEBIT row for it here.
            await drawOnCredit({
                linkId: creditLink._id as mongoose.Types.ObjectId,
                amount,
                expenseId: expenseSave._id as mongoose.Types.ObjectId,
                title,
                performedBy: userId,
                session,
            });
            await session.commitTransaction();
            return expenseSave;
        }

        const updated = await debitGroupBalance(groupData._id, amount, { session });

        if (!updated) throw new AppError("Insufficient group balance", 400);

        await GroupTransaction.create([{
            groupId: groupData._id,
            amount: amount,
            action: "DEBIT",
            description: `Expense: ${expense.title} by ${paidByUser.name} for ${amount}`,
            referenceId: expenseSave._id,
            referenceModel: "Expense",
            performedBy: userId
        }], { session });

        await session.commitTransaction();

        return expenseSave;

    } catch (error) {
        await session.abortTransaction();
        throw error;
    } finally {
        session.endSession();
    }
};

export const deleteExpenseService = async (data: { expenseId: string, groupId: string, userId: string, reason?: string }) => {
    if (!mongoose.Types.ObjectId.isValid(data.expenseId)) {
        throw new AppError("Invalid expense ID format", 400);
    }

    const session = await mongoose.startSession();
    try {
        session.startTransaction();

        const expense = await Expense.findByIdAndUpdate(data.expenseId, { isDeleted: true }, { session });
        if (!expense) throw new AppError('Expense not found', 404);

        const payBy = await User.findById(expense.paidBy).session(session);
        if (!payBy) throw new AppError('User not found', 404);

        // expense.amount getter returns rupees.
        const balanceUpdate = expense.amount;

        // Paid on credit: the money goes back to the Reserve and off what this
        // group owes, not into this group's wallet.
        if (expense.creditLink) {
            await releaseCredit({
                linkId: expense.creditLink,
                amount: balanceUpdate,
                title: expense.title,
                performedBy: data.userId,
                session,
            });
            await session.commitTransaction();
            return expense;
        }

        await refundGroupBalance(data.groupId, balanceUpdate, { session });

        await GroupTransaction.create([{
            groupId: data.groupId,
            amount: balanceUpdate,
            action: "REFUND",
            description: `Refund: "${expense.title}" paid by ${payBy.name}${data.reason ? `. Reason: ${data.reason}` : ""}`,
            referenceId: expense._id,
            referenceModel: "Expense",
            performedBy: data.userId,
        }], { session });

        await session.commitTransaction();
        return expense;
    } catch (error: any) {
        await session.abortTransaction();
        throw new AppError(error.message || "Internal server error", error.statusCode || 500);
    } finally {
        session.endSession();
    }
};

interface ExpenseSnapshot {
    title: string;
    description: string;
    amount: number;
    paymentType: string;
    date: Date;
    category: string;
    paidBy: string;
    splitBetween: { userId: string; amount: number }[];
}

// Build a human-readable, field-level diff of only the fields that actually
// changed. Resolves category/user ids to names so the edit log reads naturally.
const buildExpenseDiff = async (
    oldV: ExpenseSnapshot,
    newV: ExpenseSnapshot,
    session: mongoose.ClientSession,
) => {
    const changes: Record<string, { from: unknown; to: unknown }> = {};

    if (oldV.title !== newV.title) changes.title = { from: oldV.title, to: newV.title };
    if (oldV.description !== newV.description)
        changes.description = { from: oldV.description || "—", to: newV.description || "—" };
    if (oldV.amount !== newV.amount) changes.amount = { from: oldV.amount, to: newV.amount };
    if (oldV.paymentType !== newV.paymentType)
        changes.paymentType = { from: oldV.paymentType, to: newV.paymentType };

    const oldDate = new Date(oldV.date).toISOString().slice(0, 10);
    const newDate = new Date(newV.date).toISOString().slice(0, 10);
    if (oldDate !== newDate) changes.date = { from: oldDate, to: newDate };

    if (oldV.category !== newV.category) {
        const [oldCat, newCat] = await Promise.all([
            Category.findById(oldV.category).session(session),
            Category.findById(newV.category).session(session),
        ]);
        changes.category = { from: oldCat?.name ?? oldV.category, to: newCat?.name ?? newV.category };
    }

    const idSet = new Set<string>();
    if (oldV.paidBy !== newV.paidBy) { idSet.add(oldV.paidBy); idSet.add(newV.paidBy); }
    const splitKey = (arr: { userId: string; amount: number }[]) =>
        JSON.stringify(arr.map((s) => [s.userId, s.amount]).sort());
    const splitsChanged = splitKey(oldV.splitBetween) !== splitKey(newV.splitBetween);
    if (splitsChanged) [...oldV.splitBetween, ...newV.splitBetween].forEach((s) => idSet.add(s.userId));

    let nameMap: Record<string, string> = {};
    if (idSet.size > 0) {
        const users = await User.find({ _id: { $in: [...idSet] } }, "name").session(session);
        nameMap = Object.fromEntries(users.map((u) => [u._id.toString(), u.name]));
    }
    if (oldV.paidBy !== newV.paidBy)
        changes.paidBy = { from: nameMap[oldV.paidBy] ?? oldV.paidBy, to: nameMap[newV.paidBy] ?? newV.paidBy };
    if (splitsChanged) {
        const fmt = (arr: { userId: string; amount: number }[]) =>
            arr.length === 0 ? "No split" : arr.map((s) => `${nameMap[s.userId] ?? "?"}: ₹${s.amount}`).join(", ");
        changes.splitBetween = { from: fmt(oldV.splitBetween), to: fmt(newV.splitBetween) };
    }

    return changes;
};

export const updateExpenseService = async (data: ExpenseData & { expenseId: string }) => {
    const groupData = data.group;
    const groupId = groupData._id;
    const category = data.category.trim();
    const title = data.title.trim();
    const amount = data.amount;
    const splitBetween = Array.isArray(data.splitBetween) ? data.splitBetween : [];
    const paidBy = data.paidBy.trim();
    const paymentType = data.paymentType;
    const date = data.date ?? null;
    const userId = data.user;
    const expenseId = data.expenseId;

    if (!mongoose.Types.ObjectId.isValid(expenseId)) {
        throw new AppError("Invalid expense ID format", 400);
    }

    if (!groupId || !category || !title || !amount || !paidBy || !paymentType || !date) {
        throw new AppError("All fields are required", 400);
    }

    const ids = [groupId, category, paidBy, ...splitBetween.map((s) => s.userId)];
    if (!ids.every((id) => mongoose.Types.ObjectId.isValid(id))) {
        throw new AppError("Invalid ID format", 400);
    }

    if (title.length < 3 || title.length > 100) {
        throw new AppError("Title must be between 3 and 100 characters", 400);
    }

    if (amount <= 0) {
        throw new AppError("Valid amount required", 400);
    }

    if (!PAYMENT_TYPES.includes(paymentType)) {
        throw new AppError("Invalid payment type", 400);
    }

    const expenseDate = new Date(date);
    if (isNaN(expenseDate.getTime())) {
        throw new AppError("Invalid date format", 400);
    }

    const paidByUser = await User.findById(paidBy);
    if (!paidByUser) {
        throw new AppError("Paid by user not found", 400);
    }

    const session = await mongoose.startSession();
    try {
        session.startTransaction();

        const expense = await Expense.findOne({ _id: expenseId, groupId, isDeleted: false }).session(session);
        if (!expense) throw new AppError("Expense not found", 404);

        // Authorize: admins (ADMIN/SUPER_ADMIN) or the expense's own payer.
        const member = await GroupMembers.findOne({ groupId, userId, isDeleted: false }).session(session);
        const isAdmin = member?.role === "ADMIN" || member?.role === "SUPER_ADMIN";
        const isPayer = expense.paidBy.equals(userId);
        if (!isAdmin && !isPayer) {
            throw new AppError("You are not allowed to edit this expense", 403);
        }
        // In a Reserve neither is enough: raising an amount spends more.
        assertExpenseRole(groupData.purpose, member?.role);

        // Snapshot the old values (amount getter returns rupees) before mutating.
        const oldAmount = expense.amount;
        const oldValues: ExpenseSnapshot = {
            title: expense.title,
            description: expense.description ?? "",
            amount: oldAmount,
            paymentType: expense.paymentType,
            date: expense.date,
            category: expense.category.toString(),
            paidBy: expense.paidBy.toString(),
            splitBetween: expense.splitBetween.map((s) => ({ userId: s.userId.toString(), amount: s.amount })),
        };

        // How an expense was paid is fixed once it exists. Moving it between this
        // group's wallet and a credit line, or between two credit lines, would
        // have to unwind one ledger and replay another inside an edit; deleting
        // and re-recording does exactly that, visibly.
        const requestedFunder = data.fundedByGroup?.trim() || undefined;
        const currentFunder = expense.fundedByGroup?.toString();
        if (expense.creditLink && requestedFunder !== currentFunder) {
            throw new AppError(
                "This expense was paid with Reserve credit and stays on that credit line. Delete it and record it again to pay another way.",
                400
            );
        }
        if (!expense.creditLink && requestedFunder && requestedFunder !== currentFunder) {
            throw new AppError(
                "An existing expense can't be moved onto Reserve credit. Record a new expense and choose the Reserve there.",
                400
            );
        }

        // Adjust by the amount delta only — on the credit line for a credit
        // expense, otherwise on this group's own wallet.
        const delta = parseFloat((amount - oldAmount).toFixed(2));
        if (expense.creditLink) {
            if (delta > 0) {
                await assertCanSpendOnCredit(groupId, session);
                await drawOnCredit({
                    linkId: expense.creditLink,
                    amount: delta,
                    expenseId: expense._id as mongoose.Types.ObjectId,
                    title,
                    performedBy: userId,
                    session,
                });
            } else if (delta < 0) {
                await releaseCredit({ linkId: expense.creditLink, amount: -delta, title, performedBy: userId, session });
            }
        } else if (delta > 0) {
            const updated = await debitGroupBalance(groupId, delta, { session });
            if (!updated) throw new AppError("Amount cannot be greater than group balance", 400);
        } else if (delta < 0) {
            await refundGroupBalance(groupId, -delta, { session });
        }

        // Mutate + save the document so the model's split-sum/unique validator runs.
        const creditCategoryId = await resolveCreditCategory(groupId, data.creditCategory, session);
        // Unchanged by the rule above, except that a gift-era label may be cleared.
        const fundedByGroupId = requestedFunder ? expense.fundedByGroup : undefined;

        expense.title = title;
        expense.description = data.description?.trim() || undefined;
        expense.amount = amount;
        expense.paidBy = new mongoose.Types.ObjectId(paidBy);
        expense.category = new mongoose.Types.ObjectId(category);
        expense.creditCategory = creditCategoryId;
        expense.fundedByGroup = fundedByGroupId as mongoose.Types.ObjectId | undefined;
        expense.paymentType = paymentType;
        expense.date = expenseDate;
        expense.splitBetween =
            splitBetween.length > 0
                ? splitBetween.map((s) => ({ userId: new mongoose.Types.ObjectId(s.userId), amount: s.amount })) as typeof expense.splitBetween
                : ([] as unknown as typeof expense.splitBetween);
        await expense.save({ session });

        // Audit the balance movement (only when the amount changed). A credit
        // expense's movement is audited on the Reserve by drawOnCredit /
        // releaseCredit; this group's wallet did not move.
        if (delta !== 0 && !expense.creditLink) {
            await GroupTransaction.create([{
                groupId,
                amount: Math.abs(delta),
                action: delta > 0 ? "DEBIT" : "REFUND",
                description: `Edit: "${title}" amount ${delta > 0 ? "increased" : "decreased"} by ${Math.abs(delta)} by ${paidByUser.name}`,
                referenceId: expense._id,
                referenceModel: "Expense",
                performedBy: userId,
            }], { session });
        }

        // Edit log: an EXPENSE_EDITED event with a before→after diff.
        const changes = await buildExpenseDiff(
            oldValues,
            {
                title,
                description: data.description?.trim() || "",
                amount,
                paymentType,
                date: expenseDate,
                category,
                paidBy,
                splitBetween: splitBetween.map((s) => ({ userId: s.userId, amount: s.amount })),
            },
            session,
        );
        const changedFields = Object.keys(changes);
        const note =
            changedFields.length > 0
                ? `Edited "${title}" — changed ${changedFields.join(", ")}`
                : `Edited "${title}"`;

        await GroupEvent.create([{
            groupId,
            performedBy: userId,
            eventType: "EXPENSE_EDITED",
            referenceId: expense._id,
            referenceModel: "Expense",
            metadata: { note, changes },
        }], { session });

        await session.commitTransaction();
        return expense;
    } catch (error: any) {
        await session.abortTransaction();
        throw error instanceof AppError
            ? error
            : new AppError(error.message || "Internal server error", error.statusCode || 500);
    } finally {
        session.endSession();
    }
};

export const getExpenseByIdService = async (groupId: mongoose.Types.ObjectId, expenseId: string) => {
    if (!mongoose.Types.ObjectId.isValid(expenseId)) {
        throw new AppError("Invalid expense ID format", 400);
    }
    const expense = await Expense.findOne({ _id: expenseId, groupId, isDeleted: false })
        .populate("paidBy")
        .populate("category")
        .populate("creditCategory")
        .populate("fundedByGroup", "name displayId")
        .populate("splitBetween.userId", "name email");
    if (!expense) throw new AppError("Expense not found", 404);
    return expense;
};

export const getExpenseAddDetailsService = async (groupId: mongoose.Types.ObjectId, _userId: mongoose.Types.ObjectId) => {
    const [categories, payMethods, members] = await Promise.all([
        Category.find({ groupId, type: { $ne: "CREDIT" }, isDeleted: false }),
        Expense.distinct("paymentType"),
        GroupMembers.find({ groupId, isDeleted: false }),
    ]);
    return { categories, payMethods, members };
}

export const paymentMethodService = async () => {
    try {
        return PAYMENT_TYPES;
    } catch (error : any) {
        if (error.name === "ValidationError") throw new AppError(error.message, 400);
        throw new AppError(error.message || "Internal server error", error.statusCode || 500);
    }
};


export const expenseReportService = async (groupId: mongoose.Types.ObjectId) => {
    const start = new Date().setHours(0, 0, 0, 0);
    const end = new Date().setHours(23, 59, 59, 999);
    if(!groupId) throw new AppError("Group ID is required", 400);
    try {
        const expenses = await Expense.find({ groupId, isDeleted: false, date: { $gte: start, $lte: end } })
            .populate("paidBy")
            .populate("category")
            .populate("splitBetween.userId", "name email");
        return expenses;
    } catch (error : any) {
        throw new AppError(error.message || "Internal server error", error.statusCode || 500);
    }
}

interface ExpenseListFilters {
    categoryId?: string;
    paidBy?: string;
    spender?: string;
    /** A connected group's id, or 'own' for expenses drawn from this group's own wallet. */
    fundedBy?: string;
    startDate?: Date;
    endDate?: Date;
}

export const getAllExpensesService = async (
    groupId: mongoose.Types.ObjectId,
    page: number,
    limit: number,
    filters: ExpenseListFilters = {}
) => {
    if(!groupId) throw new AppError("Group ID is required", 400);
    try {
        // Optional filters let the report page deep-link into a pre-filtered view.
        const query: Record<string, unknown> = { groupId, isDeleted: false };
        if (filters.categoryId) query.category = filters.categoryId;
        if (filters.paidBy) query.paidBy = filters.paidBy;
        // "Spent by" — expenses the member shared in, plus unsplit expenses they
        // paid for. Mirrors the member report's attribution so the drill-through
        // matches the chart.
        if (filters.spender) {
            query.$or = [
                { 'splitBetween.userId': filters.spender },
                { paidBy: filters.spender, 'splitBetween.0': { $exists: false } },
            ];
        }
        // Member drill-downs (by spender/payer) must reconcile with the member
        // breakdown, which excludes special "collective" categories. When no
        // explicit category is requested, drop special categories too.
        if (!filters.categoryId && (filters.spender || filters.paidBy)) {
            const specialIds = await Category
                .find({ groupId, isSpecial: true, isDeleted: false })
                .select('_id')
                .lean();
            if (specialIds.length) query.category = { $nin: specialIds.map((c) => c._id) };
        }
        // Funding attribution. `null` is the whole point of the 'own' branch:
        // in Mongo `{ field: null }` matches documents where the field is null
        // AND where it is missing, so it covers both expenses saved before this
        // field existed and ones deliberately left on the group's own wallet.
        if (filters.fundedBy === 'own') {
            query.fundedByGroup = null;
        } else if (filters.fundedBy) {
            query.fundedByGroup = filters.fundedBy;
        }
        if (filters.startDate || filters.endDate) {
            const dateRange: Record<string, Date> = {};
            if (filters.startDate) dateRange.$gte = filters.startDate;
            if (filters.endDate) dateRange.$lte = filters.endDate;
            query.date = dateRange;
        }

        const [items, total] = await Promise.all([
            Expense.find(query)
                .populate("paidBy")
                .populate("category")
                .populate("fundedByGroup", "name displayId")
                .populate("splitBetween.userId", "name email")
                .sort({ date: -1 })
                .skip((page - 1) * limit)
                .limit(limit),
            Expense.countDocuments(query),
        ]);
        return { items, total };
    } catch (error : any) {
        throw new AppError(error.message || "Internal server error", error.statusCode || 500);
    }
}

export interface TitleSuggestion {
    title: string;
    count: number;
    /** The category this title is usually filed under, when it has one. */
    categoryId: string | null;
}

// Regex-escape: `q` is user input and goes into a $regex.
const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The titles this group actually uses, most-used first.
 *
 * Rent, groceries and the weekly team lunch get retyped verbatim every time.
 * Grouping is case-insensitive so "Team Lunch" and "team lunch" are one
 * suggestion, but the label shown back is the casing from the most recent
 * occurrence rather than a lowercased version — `$sort date: -1` before
 * `$group` is what makes `$first` mean "most recent".
 *
 * `categoryId` rides along so picking a suggestion can also pick the category
 * the user files it under, which is the actual time saved.
 *
 * Covered by the existing { groupId, isDeleted, date } index.
 */
export const getTitleSuggestionsService = async (
    groupId: mongoose.Types.ObjectId,
    q: string | undefined,
    limit: number
): Promise<TitleSuggestion[]> => {
    if (!mongoose.Types.ObjectId.isValid(groupId)) {
        throw new AppError("Invalid group ID format", 400);
    }

    const match: Record<string, unknown> = { groupId, isDeleted: false };
    if (q) match.title = { $regex: escapeRegex(q), $options: "i" };

    const rows = await Expense.aggregate<{ _id: string; title: string; count: number; categoryId: mongoose.Types.ObjectId | null }>([
        { $match: match },
        { $sort: { date: -1 } },
        {
            $group: {
                _id: { $toLower: "$title" },
                title: { $first: "$title" },
                categoryId: { $first: "$category" },
                count: { $sum: 1 },
                lastUsedAt: { $first: "$date" },
            },
        },
        { $sort: { count: -1, lastUsedAt: -1 } },
        { $limit: limit },
        { $project: { _id: 0, title: 1, count: 1, categoryId: 1 } },
    ]);

    return rows.map((r) => ({
        title: r.title,
        count: r.count,
        categoryId: r.categoryId ? r.categoryId.toString() : null,
    }));
};

export interface DuplicateCheckResult {
    tier: 1 | 2 | null;
    match: {
        _id: string;
        title: string;
        amount: number;
        date: Date;
        category: { name: string };
        createdBy: { name: string };
    } | null;
}

export const checkDuplicateExpenseService = async (
    groupId: mongoose.Types.ObjectId,
    amount: number,
    date: Date,
    categoryId?: string,
    excludeExpenseId?: string
): Promise<DuplicateCheckResult> => {
    if (!mongoose.Types.ObjectId.isValid(groupId)) {
        throw new AppError("Invalid group ID format", 400);
    }

    const startOfDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const endOfDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 23, 59, 59, 999));

    const baseQuery: Record<string, unknown> = {
        groupId,
        isDeleted: false,
        amount,
        date: { $gte: startOfDay, $lt: endOfDay },
    };
    if (excludeExpenseId && mongoose.Types.ObjectId.isValid(excludeExpenseId)) {
        baseQuery._id = { $ne: excludeExpenseId };
    }

    const runQuery = async (query: Record<string, unknown>) => {
        type PopulatedExpense = Omit<IExpense, "category" | "paidBy"> & {
            category: {
                name: string;
            };
            paidBy: {
                name: string;
            };
        };
        const expense = await Expense.findOne(query)
            .populate("category", "name")
            .populate("paidBy", "name")
            .lean<PopulatedExpense>();
        if (!expense) return null;
        return {
            _id: expense._id.toString(),
            title: expense.title,
            amount: expense.amount,
            date: expense.date,
            category: { name: (expense.category as { name: string }).name },
            createdBy: { name: (expense.paidBy as { name: string }).name },
        };
    };

    if (categoryId && mongoose.Types.ObjectId.isValid(categoryId)) {
        const tier2Match = await runQuery({ ...baseQuery, category: categoryId });
        if (tier2Match) return { tier: 2, match: tier2Match };
    }

    const tier1Match = await runQuery(baseQuery);
    if (tier1Match) return { tier: 1, match: tier1Match };

    return { tier: null, match: null };
};