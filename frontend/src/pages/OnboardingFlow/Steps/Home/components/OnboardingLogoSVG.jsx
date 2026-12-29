import AtlasLogo from "@/media/logo/atlas-mountain.svg";
import AtlasLogoLight from "@/media/logo/atlas-mountain-light.svg";

export function OnboardingLogoSVG() {
  return (
    <>
      <img
        src={AtlasLogo}
        alt="Atlas"
        className="h-auto w-full light:hidden"
      />
      <img
        src={AtlasLogoLight}
        alt="Atlas"
        className="hidden h-auto w-full light:block"
      />
    </>
  );
}
