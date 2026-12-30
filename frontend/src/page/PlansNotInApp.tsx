import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, PageBackground, PageContainer } from "../components/ui";

/** Stands in for the plan pages inside the Google Play app. See helpers/androidApp. */
export default function PlansNotInApp() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-surface text-fg">
      <PageBackground />
      <PageContainer width="form">
        <h1 className="text-title-sm font-semibold">
          {t("plansNotInApp.title", "Plans can't be bought in this app")}
        </h1>
        <p className="text-theme-sm text-fg-muted">
          {t("plansNotInApp.body", "Your groups keep the plan they already have, and everything it includes works here.")}
        </p>
        <Button variant="secondary" onClick={() => navigate("/groups")}>
          {t("notFound.goHome")}
        </Button>
      </PageContainer>
    </div>
  );
}
