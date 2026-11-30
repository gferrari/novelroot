import logo from "../assets/novelroot.png";
import { useI18n } from "../i18n/useI18n";

export function BootScreen() {
  const { t } = useI18n();
  return (
    <div className="boot boot--splash">
      <div className="boot__splash">
        <img className="boot__logo" src={logo} alt="" />
        <strong>{t.app.name}</strong>
        <span>{t.app.loading}</span>
        <i className="boot__progress" aria-hidden="true" />
      </div>
    </div>
  );
}
