import { Link } from "react-router-dom";
import LegalLayout, { List, Section, SupportEmail } from "./LegalLayout";

/**
 * ⚠️ Keep this true. It describes what the backend stores (backend/models), what
 * deleteAccountService erases, and the services data is sent to. Change it in the
 * same commit as any of those, and keep the Google Play data safety form in step.
 */
export default function PrivacyPolicyPage() {
  return (
    <LegalLayout title="Privacy Policy" updated="27 December 2026">
      <p>
        This policy explains what Arkalyn Kitty (the website and the Android app) collects, why, and what you can do
        about it. Arkalyn Kitty is run by Aravind A. For any question, write to <SupportEmail />.
      </p>
      <p>
        Arkalyn Kitty is a record-keeping app. Balances, contributions, credit limits and chit entries are records your
        group types in. The app does not hold your group's money, connect to your bank, or read your SMS messages.
      </p>

      <Section title="What we collect">
        <List
          items={[
            <><strong>Account details:</strong> your name, email address and password (stored only as a one-way hash). If you use Google sign-in, we receive your name, email address and Google account ID, not your Google password.</>,
            <><strong>What you and your group enter:</strong> groups, members and roles, expenses, splits, contributions, categories, chit records and notes.</>,
            <><strong>Plan payments:</strong> the plan, amount, status and payment reference. Card, UPI and bank details go to Razorpay; we never see or store them.</>,
            <><strong>Sign-in sessions:</strong> the browser or device description and the time last used.</>,
            <><strong>Notifications:</strong> if you turn them on, the address your browser provides for delivering them.</>,
            <><strong>Technical data:</strong> your IP address, used to limit abuse, and server logs used to fix problems.</>,
            <><strong>Messages you send us</strong> through the contact form.</>,
            <><strong>Usage statistics,</strong> only if you accept analytics cookies.</>,
          ]}
        />
      </Section>

      <Section title="How we use it">
        <p>
          To sign you in, run your groups, send the emails and notifications you expect, process plan payments, answer
          your messages, keep the service secure and, with your permission, understand which screens are used. We do not
          sell your data or show ads.
        </p>
      </Section>

      <Section title="Who can see it">
        <List
          items={[
            <><strong>Your group members</strong> see your name, email address, role, and the group's records.</>,
            <><strong>Other signed-in users</strong> can find your name and email address by searching for you, so they can invite you to a group.</>,
            <><strong>Companies that run the service for us:</strong> Vercel (website), Render (server), MongoDB Atlas (database), Resend (email), Razorpay (plan payments), Google (Google sign-in), and your browser's notification service.</>,
            <><strong>Analytics providers,</strong> only if you accept: Vercel Web Analytics and Google Analytics.</>,
            <><strong>Apps you connect yourself:</strong> if you create an API key, any tool you give it to can use your account's data and act in your groups until you revoke the key.</>,
            <><strong>Authorities,</strong> where the law requires it.</>,
          ]}
        />
        <p>These companies may process data outside your country.</p>
      </Section>

      <Section title="How long we keep it">
        <p>
          We keep your data while your account is open. When you delete your account we erase your personal details, as
          described on the <Link to="/delete-account" className="font-medium text-brand-600 dark:text-brand-400 hover:underline">account deletion page</Link>.
          Shared group records and payment records remain without your name and email attached to your account. Records
          removed inside a group are hidden from the app but may be kept in the group's history.
        </p>
      </Section>

      <Section title="Security">
        <p>
          Data travels over encrypted connections, passwords are hashed, and access to a group is checked on every
          request. No service is perfectly secure, so please use a password you don't use elsewhere.
        </p>
      </Section>

      <Section title="Your choices">
        <List
          items={[
            "Change your password, or revoke an API key, from your profile.",
            "Turn notifications off in your browser or phone settings.",
            "Change cookie choices from Cookie settings at the bottom of the home page.",
            <>Delete your account from your profile, or by <Link to="/delete-account" className="font-medium text-brand-600 dark:text-brand-400 hover:underline">request</Link>.</>,
            <>Ask for a copy or correction of your data by writing to <SupportEmail subject="Privacy request" />.</>,
          ]}
        />
      </Section>

      <Section title="Children">
        <p>Arkalyn Kitty is meant for adults. If you believe a child has created an account, tell us and we will delete it.</p>
      </Section>

      <Section title="Changes">
        <p>If this policy changes, we will update this page and the date at the top.</p>
      </Section>
    </LegalLayout>
  );
}
