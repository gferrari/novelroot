import { useEffect, useState } from "react";
import { Check, Download, Loader2, RefreshCw } from "lucide-react";
import { useI18n } from "../i18n/useI18n";
import { checkForUpdate, downloadUpdate, installUpdate, type UpdateCheck } from "../lib/update";

/** Update check + one-click install, shown in the About dialog. */
export function UpdateSection() {
  const { t } = useI18n();
  const [check, setCheck] = useState<UpdateCheck | null>(null);
  const [checking, setChecking] = useState(true);
  const [percent, setPercent] = useState<number | null>(null);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runCheck() {
    setChecking(true);
    setError(null);
    try {
      setCheck(await checkForUpdate());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    void runCheck();
  }, []);

  async function apply() {
    if (!check?.latest) return;
    setInstalling(true);
    setError(null);
    setPercent(null);
    try {
      const base64 = await downloadUpdate(check.latest, ({ received, total }) => {
        setPercent(total ? Math.min(100, Math.round((received / total) * 100)) : null);
      });
      await installUpdate(base64);
      // The app exits while restarting; reaching this line means it did not.
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setInstalling(false);
    }
  }

  return (
    <div className="update-box">
      {checking ? (
        <span className="update-box__state">
          <Loader2 size={13} className="spin" />
          {t.menu.updateChecking}
        </span>
      ) : error ? (
        <div className="update-box__row">
          <span className="update-box__error">{t.menu.updateError}</span>
          <button type="button" className="btn btn--ghost" onClick={() => void runCheck()}>
            <RefreshCw size={13} />
            {t.menu.updateRetry}
          </button>
        </div>
      ) : check?.available && check.latest ? (
        <div className="update-box__row">
          <div className="update-box__copy">
            <strong>{t.menu.updateAvailable(check.latest.version)}</strong>
            {check.latest.notes ? <p>{check.latest.notes}</p> : null}
          </div>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void apply()}
            disabled={installing}
          >
            {installing ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
            {installing
              ? percent !== null
                ? t.menu.updateDownloading(percent)
                : t.menu.updateInstalling
              : t.menu.updateDownload}
          </button>
        </div>
      ) : check ? (
        <span className="update-box__state">
          <Check size={13} />
          {t.menu.updateCurrent}
        </span>
      ) : null}
      {error && !checking ? <small className="update-box__detail">{error}</small> : null}
    </div>
  );
}
