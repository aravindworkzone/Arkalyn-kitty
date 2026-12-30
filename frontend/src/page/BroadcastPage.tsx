import { useState } from "react";
import type { FormEvent } from "react";
import { Navigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import NotFoundPage from "./NotFoundPage";
import {
  useGetGroupByIdQuery,
  useGetGroupMembersQuery,
  useSendBroadcastMutation,
} from "../redux/api/group";
import type { GroupMember } from "../interface/member";
import { useCurrentUser } from "../hooks/useCurrentUser";
import { useFieldError } from "../hooks/useFieldError";
import { getApiErrorMessage } from "../hooks/useApiError";
import { Megaphone } from "../components/sidebar/icons";
import {
  Button,
  Card,
  ErrorMessage,
  FormField,
  Input,
  MemberAvatar,
  PageBackground,
  PageContainer,
  PageHeader,
  Spinner,
  StatusBanner,
  Textarea,
} from "../components/ui";

/**
 * Broadcast — the super admin writes a message and picks who in the group gets
 * it. It reaches them as an ordinary notification.
 */

// ⚠️ Keep in sync with backend/validators/broadcast.validator.ts.
const TITLE_MAX = 80;
const MESSAGE_MAX = 500;

const CHECKBOX_CLASS = "h-4 w-4 shrink-0 accent-brand-500";
const ROW_CLASS = "flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-surface-hover transition-colors";

export default function BroadcastPage() {
  const { groupId } = useParams();
  // Keyed so a half-written message and its recipients never carry over to
  // another group when the user switches between two broadcast pages.
  return <BroadcastForm key={groupId} groupId={groupId!} />;
}

function BroadcastForm({ groupId }: { groupId: string }) {
  const { t } = useTranslation();
  const { userId } = useCurrentUser();
  const { data: group, isLoading: groupLoading, isError: groupError } = useGetGroupByIdQuery(groupId);
  const {
    data: members = [],
    isLoading: membersLoading,
    isError: membersError,
  } = useGetGroupMembersQuery(groupId);
  const [sendBroadcast, { isLoading: isSending }] = useSendBroadcastMutation();

  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const { fieldErrors, setFieldError, clearFieldError, clearAllFieldErrors } =
    useFieldError<"title" | "message" | "members">();

  if (groupError) return <NotFoundPage />;

  if (groupLoading || !group) {
    return (
      <PageContainer width="form" className="flex justify-center">
        <Spinner size={24} />
      </PageContainer>
    );
  }

  // The API enforces this too; here it only avoids showing a form that would fail.
  if (group.role !== "SUPER_ADMIN") return <Navigate to={`/groups/${groupId}`} replace />;

  const isClosed = group.status === "CLOSED";
  // The sender is listed too, first: their own copy confirms the message went out.
  const isMe = (m: GroupMember) => m.userId._id === userId;
  const people = members.filter((m) => m.userId).sort((a, b) => Number(isMe(b)) - Number(isMe(a)));
  // Counted against the current list, so someone who has left is never sent.
  const selected = people.filter((m) => picked.has(m.userId._id)).map((m) => m.userId._id);
  const allSelected = people.length > 0 && selected.length === people.length;

  const toggleAll = () => {
    clearFieldError("members");
    setPicked(allSelected ? new Set() : new Set(people.map((m) => m.userId._id)));
  };

  const toggle = (id: string) => {
    clearFieldError("members");
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSending) return;
    setResult(null);
    clearAllFieldErrors();

    const cleanTitle = title.trim();
    const cleanMessage = message.trim();
    if (!cleanTitle) setFieldError("title", t("broadcast.needTitle"));
    if (!cleanMessage) setFieldError("message", t("broadcast.needMessage"));
    if (selected.length === 0) setFieldError("members", t("broadcast.needMembers"));
    if (!cleanTitle || !cleanMessage || selected.length === 0) return;

    try {
      const { sent, failed } = await sendBroadcast({
        groupId,
        title: cleanTitle,
        message: cleanMessage,
        toAll: allSelected,
        recipients: allSelected ? [] : selected,
      }).unwrap();
      setResult(
        failed > 0
          ? { ok: false, text: t("broadcast.partial", { sent, failed }) }
          : { ok: true, text: t("broadcast.sent", { count: sent }) }
      );
      setTitle("");
      setMessage("");
      setPicked(new Set());
    } catch (err) {
      setResult({ ok: false, text: getApiErrorMessage(err, t("broadcast.failed")) });
    }
  };

  return (
    <div className="min-h-screen bg-surface text-fg">
      <PageBackground />
      <PageContainer width="form">
        <PageHeader
          icon={<Megaphone />}
          label={t("broadcast.label")}
          title={t("broadcast.title")}
          description={t("broadcast.description", { group: group.name })}
        />

        {isClosed ? (
          <StatusBanner status="err" text={t("broadcast.closed")} />
        ) : (
          <Card>
            <form onSubmit={onSubmit} noValidate className="space-y-5">
              <FormField
                label={t("broadcast.titleLabel")}
                required
                error={fieldErrors.title}
                hint={`${title.length}/${TITLE_MAX}`}
              >
                <Input
                  value={title}
                  maxLength={TITLE_MAX}
                  placeholder={t("broadcast.titlePlaceholder")}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    clearFieldError("title");
                  }}
                />
              </FormField>

              <FormField
                label={t("broadcast.messageLabel")}
                required
                error={fieldErrors.message}
                hint={`${message.length}/${MESSAGE_MAX}`}
              >
                <Textarea
                  rows={5}
                  value={message}
                  maxLength={MESSAGE_MAX}
                  placeholder={t("broadcast.messagePlaceholder")}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    clearFieldError("message");
                  }}
                />
              </FormField>

              <fieldset>
                <legend className="mb-1.5 text-theme-sm font-medium text-fg">{t("broadcast.sendTo")}</legend>

                {membersLoading ? (
                  <Spinner size={18} />
                ) : membersError ? (
                  <ErrorMessage error={t("broadcast.membersFailed")} />
                ) : (
                  <div className="rounded-lg border border-line overflow-hidden">
                    <label className={`${ROW_CLASS} border-b border-line bg-surface-hover/50`}>
                      <input
                        type="checkbox"
                        className={CHECKBOX_CLASS}
                        checked={allSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = selected.length > 0 && !allSelected;
                        }}
                        onChange={toggleAll}
                      />
                      <span className="flex-1 text-theme-sm font-medium text-fg">{t("broadcast.allMembers")}</span>
                      <span className="text-theme-xs text-fg-muted" aria-live="polite">
                        {t("broadcast.selected", { selected: selected.length, total: people.length })}
                      </span>
                    </label>

                    <div className="max-h-72 overflow-y-auto divide-y divide-line">
                      {people.map((m) => (
                        <label key={m._id} className={ROW_CLASS}>
                          <input
                            type="checkbox"
                            className={CHECKBOX_CLASS}
                            checked={picked.has(m.userId._id)}
                            onChange={() => toggle(m.userId._id)}
                          />
                          <MemberAvatar name={m.userId.name} size="sm" />
                          <span className="min-w-0 flex-1 truncate text-theme-sm text-fg" translate="no">
                            {m.userId.name}
                          </span>
                          {isMe(m) && (
                            <span className="shrink-0 text-theme-xs text-fg-muted">{t("broadcast.you")}</span>
                          )}
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {fieldErrors.members && (
                  <div className="mt-2">
                    <ErrorMessage error={fieldErrors.members} />
                  </div>
                )}
              </fieldset>

              {result && <StatusBanner status={result.ok ? "ok" : "err"} text={result.text} />}

              <Button
                type="submit"
                fullWidth
                loading={isSending}
                loadingLabel={t("broadcast.sending")}
                disabled={people.length === 0}
              >
                {t("broadcast.send")}
              </Button>
            </form>
          </Card>
        )}
      </PageContainer>
    </div>
  );
}
