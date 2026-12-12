import { useState } from "react";
import { Copy, MessageCircle, RefreshCw, ShieldCheck } from "lucide-react";

type Platform = "telegram" | "bale" | "rubika";
const choices: { id: Platform; label: string }[] = [
  { id: "telegram", label: "تلگرام" },
  { id: "bale", label: "بله" },
  { id: "rubika", label: "روبیکا" },
];
export default function ManagementBotLinkPanel() {
  const [platform, setPlatform] = useState<Platform>("telegram");
  const [challenge, setChallenge] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState("");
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
    <header className="portal-panel-head"><div><h3><ShieldCheck size={18}/> اتصال ربات مدیریت مرکزی</h3><p>حساب پیام‌رسانت را یک‌بار به ربات مرکزی وصل کن تا سفارش‌ها و نوبت‌های فضای کاری را همان‌جا مدیریت کنی.</p></div></header>
    <div className="management-link-controls">
      <label>پیام‌رسان
        <select value={platform} onChange={event => { setPlatform(event.target.value as Platform); setChallenge(null); setNotice(""); setCopied(""); }}>
          {choices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      <button type="button" disabled={busy} onClick={() => void createChallenge()}><RefreshCw size={15}/>{busy ? "در حال ساخت کد…" : "ساخت کد اتصال"}</button>
    </div>
    {notice && <p className="management-link-error">{notice}</p>}
    {challenge && <div className="management-link-result">
      <b><MessageCircle size={16}/> کد اتصال یک‌بارمصرف</b>
      {challenge.url && <div className="management-link-copy-row">
        <a href={challenge.url} target="_blank" rel="noopener noreferrer">بازکردن ربات {platformLabel}</a>
        <button type="button" onClick={() => void copyValue(challenge.url, "link")}><Copy size={14}/>{copied === "link" ? "لینک کپی شد" : "کپی لینک"}</button>
      </div>}
      <div className="management-link-copy-row">
        <code dir="ltr">{challenge.command}</code>
        <button type="button" onClick={() => void copyValue(challenge.command, "command")}><Copy size={14}/>{copied === "command" ? "دستور کپی شد" : "کپی دستور"}</button>
      </div>
      <p>{challenge.instructions} این کد فقط ۱۰ دقیقه اعتبار دارد و یک‌بار قابل استفاده است.</p>
    </div>}
  </section>;
}
