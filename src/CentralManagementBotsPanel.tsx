import { useEffect, useState } from "react";
import { Bot, CheckCircle2, CircleAlert, RefreshCw, ShieldCheck, Webhook } from "lucide-react";

type Platform = "telegram" | "bale" | "rubika";
type Integration = {
  platform: Platform;
  configured: boolean;
  bot?: { id: string | null; username: string | null; firstName: string | null } | null;
  status: string;
  webhookConfigured: boolean;
  webhookUrl?: string | null;
  lastError?: string | null;
  connectedAt?: string | null;
};
const platforms: { id: Platform; title: string; description: string }[] = [
  { id: "telegram", title: "تلگرام", description: "ربات مرکزی برای مدیریت فضای کاری در تلگرام" },
  { id: "bale", title: "بله", description: "ربات مرکزی برای مدیریت از پیام‌رسان بله" },
  { id: "rubika", title: "روبیکا", description: "ربات مرکزی برای مدیریت از پیام‌رسان روبیکا" },
];
const statusText: Record<string, string> = {
  not_configured: "پیکربندی نشده",
  connected: "توکن تأیید شده؛ وب‌هوک در انتظار ثبت",
  active: "فعال",
  error: "نیازمند بررسی",
};
async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "درخواست انجام نشد.");
  return data;
}
export default function CentralManagementBotsPanel({ onMessage, onError }: { onMessage: (value: string) => void; onError: (value: string) => void }) {
  const [items, setItems] = useState<Integration[]>([]);
  const [tokens, setTokens] = useState<Record<Platform, string>>({ telegram: "", bale: "", rubika: "" });
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);
  async function load() {
    setLoading(true);
    onError("");
    try {
      const data = await readJson(await fetch("/api/admin/management-bots", { credentials: "same-origin", cache: "no-store" }));
      setItems(Array.isArray(data.integrations) ? data.integrations : []);
    } catch (error) {
      onError(error instanceof Error ? error.message : "دریافت وضعیت ربات‌ها انجام نشد.");
    } finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  async function run(platform: Platform, action: "connect" | "webhook") {
    setBusy(platform + action);
    onError("");
    onMessage("");
    try {
      const response = await fetch("/api/admin/management-bots", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, action, ...(action === "connect" ? { token: tokens[platform] } : {}) }),
      });
      await readJson(response);
      if (action === "connect") setTokens(old => ({ ...old, [platform]: "" }));
      onMessage(action === "connect" ? "توکن ربات با موفقیت اعتبارسنجی و به‌صورت رمزنگاری‌شده ذخیره شد." : "وب‌هوک ربات با موفقیت ثبت شد.");
      await load();
    } catch (error) {
      onError(error instanceof Error ? error.message : "عملیات ربات مرکزی انجام نشد.");
    } finally { setBusy(""); }
  }
  return <div className="root-central-bots">
    <section className="root-card root-central-intro">
      <div><ShieldCheck size={25}/><h3>ربات مدیریتی مرکزی</h3></div>
      <p>توکن هر سه پیام‌رسان را اینجا ثبت کن. توکن‌ها فقط برای اعتبارسنجی و ارسال پیام استفاده می‌شوند، رمزنگاری‌شده در دیتابیس نگهداری می‌شوند و دوباره در پنل نمایش داده نمی‌شوند.</p>
      <small>این بخش مخصوص مدیر کل است؛ کاربران کسب‌وکار پس از فعال‌شدن ربات، حساب پیام‌رسان خود را از پنلشان به آن متصل می‌کنند.</small>
    </section>
    <div className="root-central-grid">
      {platforms.map(platform => {
        const item = items.find(x => x.platform === platform.id);
        const configured = item?.configured === true;
        const active = item?.status === "active" && item.webhookConfigured;
        return <section className="root-card root-central-card" key={platform.id}>
          <header><div><span className="root-central-icon"><Bot size={21}/></span><div><h3>ربات {platform.title}</h3><p>{platform.description}</p></div></div><span className={active ? "root-status-badge" : "root-status-badge is-banned"}>{statusText[item?.status || "not_configured"] || item?.status}</span></header>
          {configured && <div className="root-central-identity"><b>{item?.bot?.firstName || item?.bot?.username || "ربات متصل"}</b>{item?.bot?.username && <span dir="ltr">@{item.bot.username.replace(/^@/, "")}</span>}</div>}
          <label className="root-central-token">توکن ربات
            <input type="password" dir="ltr" autoComplete="new-password" value={tokens[platform.id]} onChange={event => setTokens(old => ({ ...old, [platform.id]: event.target.value }))} placeholder={configured ? "برای جایگزینی، توکن جدید را وارد کن" : "توکن دریافتی از سازنده ربات"} />
          </label>
          <div className="root-central-actions">
            <button className="root-submit" disabled={!!busy || !tokens[platform.id].trim()} onClick={() => void run(platform.id, "connect")}>{busy === platform.id + "connect" ? "در حال بررسی…" : configured ? "جایگزینی و اعتبارسنجی توکن" : "اعتبارسنجی و ذخیره توکن"}</button>
            <button className="root-central-webhook" disabled={!!busy || !configured} onClick={() => void run(platform.id, "webhook")}><Webhook size={15}/>{busy === platform.id + "webhook" ? "در حال ثبت…" : active ? "ثبت دوباره وب‌هوک" : "ثبت وب‌هوک"}</button>
          </div>
          {item?.lastError && <p className="root-central-error"><CircleAlert size={15}/>{item.lastError}</p>}
          {active && <p className="root-central-success"><CheckCircle2 size={15}/> وب‌هوک فعال است و ربات آماده دریافت پیام است.</p>}
        </section>;
      })}
    </div>
    <div className="root-central-refresh"><button onClick={() => void load()} disabled={loading}><RefreshCw size={15}/> {loading ? "در حال دریافت…" : "تازه‌سازی وضعیت"}</button></div>
  </div>;
}
