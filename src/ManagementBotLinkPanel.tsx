import { useEffect, useState } from "react";
import { CheckCircle2, Copy, ExternalLink, MessageCircle, RefreshCw, ShieldCheck, Store, UserRound } from "lucide-react";

type Platform = "telegram" | "bale" | "rubika";
type Account = { platform: Platform; username?: string | null; displayName?: string | null; linkedAt?: string | null; lastSeenAt?: string | null };
type PublicBotLink = { workspaceId: string; workspaceName: string; platform: Platform; platformLabel: string; username: string; url: string; command: string; requiresCommand: boolean };
const choices: { id: Platform; label: string }[] = [
  { id: "telegram", label: "تلگرام" },
  { id: "bale", label: "بله" },
  { id: "rubika", label: "روبیکا" },
];
export default function ManagementBotLinkPanel() {
  const [platform, setPlatform] = useState<Platform>("telegram");
  const [challenge, setChallenge] = useState<any>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [publicBotLinks, setPublicBotLinks] = useState<PublicBotLink[]>([]);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState("");
  const linked = accounts.find(account => account.platform === platform);
  async function refreshStatus() {
    setChecking(true);
    try {
      const response = await fetch("/api/management/link-status", { credentials: "same-origin", cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "دریافت وضعیت اتصال انجام نشد.");
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      setPublicBotLinks(Array.isArray(data.publicBot?.links) ? data.publicBot.links : []);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "دریافت وضعیت اتصال انجام نشد.");
    } finally { setChecking(false); }
  }
  useEffect(() => { void refreshStatus(); }, []);
  useEffect(() => {
    if (!challenge || linked) return;
    let alive = true;
    const check = async () => {
      try {
        const response = await fetch("/api/management/link-status", { credentials: "same-origin", cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return;
        if (alive) {
          setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
          setPublicBotLinks(Array.isArray(data.publicBot?.links) ? data.publicBot.links : []);
        }
      } catch { /* the one-time code remains visible; manual refresh is available */ }
    };
    const timer = window.setInterval(() => { void check(); }, 2500);
    void check();
    return () => { alive = false; window.clearInterval(timer); };
  }, [challenge, linked?.platform]);
  async function copyValue(value: string, label: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        throw new Error("clipboard unavailable");
      }
      setCopied(label);
      setNotice("");
    } catch {
      const field = document.createElement("textarea");
      field.value = value;
      field.setAttribute("readonly", "");
      field.dir = "ltr";
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      const copiedSuccessfully = document.execCommand("copy");
      document.body.removeChild(field);
      if (copiedSuccessfully) {
        setCopied(label);
        setNotice("");
      } else {
        setNotice("کپی خودکار در این مرورگر در دسترس نیست؛ متن را از کادر انتخاب و کپی کن.");
      }
    }
  }
  async function createChallenge() {
    setBusy(true); setNotice(""); setChallenge(null); setCopied("");
    try {
      const response = await fetch("/api/management/link-challenge", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "ساخت کد اتصال انجام نشد.");
      setChallenge(data);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "ساخت کد اتصال انجام نشد.");
    } finally { setBusy(false); }
  }
  const platformLabel = choices.find(item => item.id === platform)?.label || "پیام‌رسان";
  return <section className="portal-panel management-link-panel">
    <header className="portal-panel-head">
      <div>
        <h3><ShieldCheck size={18}/> اتصال حساب مدیر به ربات مدیریت مرکزی</h3>
        <p>این ربات مرکزی دو کاربرد جدا دارد: مشتری با لینک اختصاصی هر کسب‌وکار وارد ویترین عمومی می‌شود؛ اما صاحب یا مدیر کسب‌وکار باید حساب پیام‌رسان خودش را از بخش اول با کد یک‌بارمصرف به پنل وصل کند. صرفِ بازکردن لینک عمومی، دسترسی مدیریت ایجاد نمی‌کند.</p>
      </div>
      <button type="button" className="management-link-refresh" onClick={() => void refreshStatus()} disabled={checking}><RefreshCw size={15}/>{checking ? "در حال بررسی…" : "بررسی وضعیت"}</button>
    </header>

    <div className="management-link-section management-link-admin">
      <div className="management-link-section-title"><UserRound size={18}/><div><b>۱. اتصال برای مدیریت کسب‌وکار</b><small>فقط حساب مدیر یا مالک پنل را متصل کن؛ این لینک را برای مشتریان نفرست.</small></div></div>
      <div className="management-link-controls">
        <label>پیام‌رسان
          <select value={platform} onChange={event => { setPlatform(event.target.value as Platform); setChallenge(null); setNotice(""); setCopied(""); }}>
            {choices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        {linked
          ? <span className="management-link-connected"><CheckCircle2 size={17}/> حساب {platformLabel} متصل است</span>
          : <button type="button" disabled={busy} onClick={() => void createChallenge()}><ShieldCheck size={16}/>{busy ? "در حال ساخت کد اتصال…" : "ساخت کد اتصال مدیر"}</button>}
      </div>
      {linked && <div className="management-link-result management-link-success">
        <b><CheckCircle2 size={17}/> اتصال مدیریت فعال است</b>
        <p>حساب متصل‌شده: {linked.displayName || (linked.username ? "@"+linked.username : "حساب پیام‌رسان")}</p>
        <p>اتصال مدیر انجام شده است. در گفتگوی خصوصی همین ربات «/start» را بفرست؛ برای شروع یا جابه‌جایی، نام کسب‌وکار را از فهرست فضاهای کاری انتخاب کن. مشتریان باید از لینک‌های بخش دوم وارد شوند.</p>
      </div>}
      {challenge && !linked && <div className="management-link-result management-link-challenge">
        <b><MessageCircle size={17}/> مرحله دوم اتصال مدیر: کد را از حساب خودت بفرست</b>
        {challenge.url && <div className="management-link-copy-row management-link-action-row">
          <div className="management-link-value"><small>۱) آدرس ربات مرکزی — آن را باز کن</small><code dir="ltr">{challenge.url}</code></div>
          <a className="management-link-open" href={challenge.url} target="_blank" rel="noopener noreferrer">بازکردن ربات <ExternalLink size={14}/></a>
          <button type="button" className="management-link-copy" onClick={() => void copyValue(challenge.url, "challenge-link")}><Copy size={15}/>{copied === "challenge-link" ? "لینک کپی شد" : "کپی آدرس ربات مدیریت"}</button>
        </div>}
        <div className="management-link-copy-row management-link-action-row">
          <div className="management-link-value"><small>۲) کد اتصال مدیر — داخل گفتگوی ربات ارسال کن</small><code dir="ltr">{challenge.command}</code></div>
          <button type="button" className="management-link-copy is-primary" onClick={() => void copyValue(challenge.command, "challenge-command")}><Copy size={15}/>{copied === "challenge-command" ? "دستور کپی شد" : "کپی کد اتصال مدیر"}</button>
        </div>
        <p>{challenge.instructions} ربات را باز کن، کد اتصال مدیر را از همان حساب پیام‌رسانی که می‌خواهی به پنل وصل شود ارسال کن. این کد ۱۰ دقیقه اعتبار دارد و فقط یک‌بار استفاده می‌شود. بعد از اتصال، منوی مدیریت کسب‌وکار برایت نمایش داده می‌شود.</p>
      </div>}
    </div>

    <div className="management-link-section management-link-public">
      <div className="management-link-section-title"><Store size={18}/><div><b>۲. لینک ورود مشتریان به ربات عمومی</b><small>این لینک‌ها فقط برای مشتریان و بازدیدکنندگان‌اند؛ مدیر نباید از این لینک برای اتصال حساب مدیریتی استفاده کند.</small></div></div>
      <p className="management-link-explainer">ربات عمومی، ویترین هر کسب‌وکار را به مشتری نشان می‌دهد: محصولات، خدمات، ساعات کاری و راه‌های تماس. مشتری از لینک اختصاصی همان کسب‌وکار وارد می‌شود و به پنل مدیریت دسترسی ندارد. برای خرید یا رزرو، لینک صفحه رسمی همان کسب‌وکار در پیام ربات نمایش داده می‌شود.</p>
      {publicBotLinks.length > 0 ? <div className="management-link-public-list">
        {publicBotLinks.map(item => {
          const key = item.workspaceId + "-" + item.platform;
          return <div className="management-link-public-card" key={key}>
            <div className="management-link-public-card-head"><b>{item.workspaceName}</b><span>{item.platformLabel}</span></div>
            <div className="management-link-value"><small>لینک عمومی مشتریان — برای ارسال به بازدیدکنندگان</small><code dir="ltr">{item.url}</code></div>
            <div className="management-link-actions">
              <a className="management-link-open" href={item.url} target="_blank" rel="noopener noreferrer">بازکردن ربات <ExternalLink size={14}/></a>
              <button type="button" className="management-link-copy is-primary" onClick={() => void copyValue(item.url, key)}><Copy size={15}/>{copied === key ? "لینک کپی شد" : "کپی لینک عمومی مشتریان"}</button>
              {item.requiresCommand && <button type="button" className="management-link-copy" onClick={() => void copyValue(item.command, key + "-command")}><Copy size={15}/>{copied === key + "-command" ? "دستور کپی شد" : "کپی دستور شروع"}</button>}
            </div>
            {item.requiresCommand && <p className="management-link-command-note">در روبیکا پس از بازکردن ربات، این دستور را هم بفرست: <code dir="ltr">{item.command}</code></p>}
          </div>;
        })}
      </div> : <div className="management-link-empty">پس از ساخت فضای کاری و فعال‌شدن ربات عمومی، لینک اختصاصی مشتریان هر کسب‌وکار در همین قسمت نمایش داده می‌شود.</div>}
    </div>
    {notice && <p className="management-link-error" role="alert">{notice}</p>}
  </section>;
}
