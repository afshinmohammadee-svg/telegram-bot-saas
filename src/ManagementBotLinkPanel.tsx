import { useEffect, useState } from "react";
import { CheckCircle2, Copy, ExternalLink, MessageCircle, RefreshCw, ShieldCheck } from "lucide-react";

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
      } catch { /* keep the one-time code visible; user can retry manually */ }
    };
    const timer = window.setInterval(() => { void check(); }, 2500);
    void check();
    return () => { alive = false; window.clearInterval(timer); };
  }, [challenge, linked?.platform]);
  async function copyValue(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setNotice("");
    } catch {
      setNotice("کپی خودکار انجام نشد؛ متن را انتخاب و دستی کپی کن.");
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
    <header className="portal-panel-head"><div><h3><ShieldCheck size={18}/> اتصال ربات مدیریت مرکزی</h3><p>پس از اتصال، بعد از اتصال، در ربات /start را بفرست. اگر فضای کاری نداری، دستور «ساخت فضای کاری نام کسب‌وکار» را ارسال کن. سپس می‌توانی نوع کسب‌وکار، کالاها و خدمات، دانش پاسخ‌گویی، سفارش‌ها و نوبت‌ها را از همین ربات مدیریت کنی؛ نیازی به ساخت ربات اختصاصی کسب‌وکار نیست.</p></div><button type="button" className="management-link-refresh" onClick={() => void refreshStatus()} disabled={checking}><RefreshCw size={15}/>{checking ? "در حال بررسی…" : "بررسی وضعیت"}</button></header>
    <div className="management-link-controls">
      <label>پیام‌رسان
        <select value={platform} onChange={event => { setPlatform(event.target.value as Platform); setChallenge(null); setNotice(""); setCopied(""); }}>
          {choices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      {linked
        ? <span className="management-link-connected"><CheckCircle2 size={16}/> متصل است</span>
        : <button type="button" disabled={busy} onClick={() => void createChallenge()}><RefreshCw size={15}/>{busy ? "در حال ساخت کد…" : "ساخت کد اتصال"}</button>}
    </div>
    {linked && <div className="management-link-result management-link-success">
      <b><CheckCircle2 size={17}/> حساب {platformLabel} متصل است</b>
      <p>{linked.displayName || (linked.username ? "@"+linked.username : "حساب پیام‌رسان")} · برای شروع، در ربات /start را بفرست؛ اگر فضای کاری نداری، دستور «ساخت فضای کاری نام کسب‌وکار» را ارسال کن. برای انتخاب فضای دیگر «فضاهای کاری» را بفرست. همه این کارها بدون ثبت ربات اختصاصی کسب‌وکار انجام می‌شود.</p>
    </div>}
    {publicBotLinks.length > 0 && <div className="management-link-result">
      <b><MessageCircle size={16}/> لینک ربات عمومی کسب‌وکار</b>
      <p>برای هر کسب‌وکار، لینک جداگانه هر سه پیام‌رسان ساخته می‌شود. در تلگرام و بله با بازکردن لینک، کسب‌وکار خودکار انتخاب می‌شود؛ در روبیکا پس از بازکردن ربات، دستور شروع همان کسب‌وکار را هم ارسال کن. مشتری نیازی به حساب یا ربات اختصاصی ندارد.</p>
      {publicBotLinks.map(item => {
        const key = item.workspaceId + "-" + item.platform;
        return <div className="management-link-copy-row" key={key}>
          <span>{item.workspaceName} · {item.platformLabel}</span>
          <a href={item.url} target="_blank" rel="noopener noreferrer">بازکردن <ExternalLink size={13}/></a>
          <button type="button" onClick={() => void copyValue(item.url, key)}><Copy size={14}/>{copied === key ? "کپی شد" : "کپی لینک"}</button>
          {item.requiresCommand && <button type="button" onClick={() => void copyValue(item.command, key + "-command")}><Copy size={14}/>{copied === key + "-command" ? "کپی شد" : "کپی دستور شروع"}</button>}
        </div>;
      })}
    </div>}
    {notice && <p className="management-link-error" role="alert">{notice}</p>}
    {challenge && !linked && <div className="management-link-result">
      <b><MessageCircle size={16}/> فقط یک قدم تا اتصال باقی مانده</b>
      {challenge.url && <div className="management-link-copy-row">
        <a href={challenge.url} target="_blank" rel="noopener noreferrer">بازکردن ربات {platformLabel} <ExternalLink size={13}/></a>
        <button type="button" onClick={() => void copyValue(challenge.url, "link")}><Copy size={14}/>{copied === "link" ? "لینک کپی شد" : "کپی لینک"}</button>
      </div>}
      <div className="management-link-copy-row">
        <code dir="ltr">{challenge.command}</code>
        <button type="button" onClick={() => void copyValue(challenge.command, "command")}><Copy size={14}/>{copied === "command" ? "دستور کپی شد" : "کپی دستور"}</button>
      </div>
      <p>{challenge.instructions} این کد فقط ۱۰ دقیقه اعتبار دارد و یک‌بار قابل استفاده است. پس از ارسال دستور، همین‌جا وضعیت اتصال خودکار به‌روزرسانی می‌شود.</p>
    </div>}
  </section>;
}
