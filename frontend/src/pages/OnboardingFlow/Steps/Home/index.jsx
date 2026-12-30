import paths from "@/utils/paths";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import useRedirectToHomeOnOnboardingComplete from "@/hooks/useOnboardingComplete";
import { OnboardingLogoSVG } from "./components/OnboardingLogoSVG";

export default function OnboardingHome() {
  const navigate = useNavigate();
  useRedirectToHomeOnOnboardingComplete();
  const { t } = useTranslation();

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-zinc-950 light:bg-slate-50">
      {/* Dark mode background gradient */}
      <div
        className="absolute inset-0 light:hidden"
        style={{
          background:
            "radial-gradient(ellipse 160% 100% at 50% 0%, rgba(130, 152, 178, 0.45) 0%, rgba(60, 87, 105, 0.25) 45%, transparent 90%)",
        }}
      />
      {/* Light mode background gradient */}
      <div
        className="absolute inset-0 hidden light:block"
        style={{
          background:
            "radial-gradient(ellipse 160% 100% at 50% 0%, rgba(176, 200, 224, 0.7) 0%, rgba(195, 213, 230, 0.45) 50%, transparent 90%)",
        }}
      />

      <main className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center gap-7 px-6 py-10 text-center">
        <div className="w-full max-w-[360px]">
          <OnboardingLogoSVG />
        </div>

        <h1 className="font-medium leading-none tracking-[-0.06em] text-white light:text-slate-700 text-[56px] md:text-[88px] lg:text-[112px] select-none">
          {t("onboarding.home.welcome")}
        </h1>

        <button
          type="button"
          onClick={() => navigate(paths.onboarding.llmPreference())}
          className="z-10 mt-3 flex h-[36px] w-[300px] items-center justify-center rounded-lg border-none bg-slate-50 px-5 py-2.5 text-center text-sm font-medium text-zinc-900 transition-colors duration-200 hover:bg-slate-300 light:bg-slate-900 light:text-white light:hover:bg-slate-800"
        >
          {t("onboarding.home.getStarted")}
        </button>
      </main>
    </div>
  );
}
