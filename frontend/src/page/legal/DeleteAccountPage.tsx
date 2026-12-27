import { Link } from "react-router-dom";
import LegalLayout, { List, Section, SupportEmail } from "./LegalLayout";

/** ⚠️ Keep in step with deleteAccountService in backend/services/user.service.ts. */
export default function DeleteAccountPage() {
  return (
    <LegalLayout title="Delete your account" updated="27 December 2026">
      <p>How to delete your Arkalyn Kitty account and the personal data that goes with it.</p>

      <Section title="In the app or on the website">
        <ol className="list-decimal space-y-2 pl-5">
          <li>If you are the super admin of an open group, close it or hand it over first.</li>
          <li>Sign in and open your <strong>Profile</strong>.</li>
          <li>Under <strong>Danger zone</strong>, choose <strong>Delete account</strong>.</li>
          <li>Type <strong translate="no">DELETE</strong> and confirm. It takes effect at once and can't be undone.</li>
        </ol>
        <Link
          to="/profile"
          className="inline-flex h-11 items-center rounded-xl bg-brand-500 px-5 text-sm font-semibold text-on-accent transition-colors hover:bg-brand-600"
        >
          Go to my profile
        </Link>
      </Section>

      <Section title="If you can't sign in">
        <p>
          Write to <SupportEmail subject="Delete my Arkalyn Kitty account" /> from the email address on your account. We
          will confirm it is yours and delete it within 30 days.
        </p>
      </Section>

      <Section title="What is erased">
        <List
          items={[
            "Your name, email address, password and Google account link",
            "Your sign-in sessions and API key",
            "Your notifications and notification address",
            "Pending group invitations sent to you, and your membership of every group",
          ]}
        />
      </Section>

      <Section title="What is kept">
        <List
          items={[
            "Group records such as expenses, splits and contributions, because other members rely on them. They show “Deleted user” in place of your name. Text already written into a group's history, such as an expense title or an activity note, may still mention your name.",
            "Plan payment records, for as long as accounting and tax rules require.",
          ]}
        />
        <p>To ask for a mention of your name to be removed from a group's history, write to <SupportEmail subject="Remove my name from group history" />.</p>
      </Section>
    </LegalLayout>
  );
}
