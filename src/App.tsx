import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Bot, CalendarClock, ChevronDown, CircleHelp, Command, LayoutDashboard,
  MessageCircle, Moon, MoreHorizontal, Plus, Search, Send, Settings, ShieldCheck,
  Sun, Users, Zap, RefreshCw, Trash2, Power, X, LoaderCircle, UserCog, ListChecks, RadioTower
} from 'lucide-react'

type WorkspaceInfo = { id: string; name: string; status: string; profile_types: string[]; subscription_status: string | null; current_period_ends_at: string | null }
let activeWorkspaceId = ''
let activeBotId = ''
type BotInfo = { id: string; username: string | null; display_name: string | null; status: string; last_error?: string | null; connected_at?: string | null }
type CentralBotIntegration = { platform: 'telegram' | 'bale' | 'rubika'; configured: boolean; bot: { id: string | null; username: string | null; firstName: string | null } | null; status: string; webhookConfigured: boolean; lastError: string | null; connectedAt: string | null; source: string | null }
type WebhookStatus = { bot: { id: string; username: string | null; status: string }; webhook: { configured: boolean; host: string | null; path: string | null; pending_update_count: number; last_error_date: number | null; last_error_message: string | null; allowed_updates: string[] | null } }
type Dashboard = { bot: BotInfo | null; visitors: number; openConversations: number; unreadMessages: number; activeAutoReplies: number; subscription: { active: boolean; expiresAt: string | null } }
type Conversation = { id: string; status: string; unread_count: number; last_message_at: string | null; username: string | null; first_name?: string | null; last_name?: string | null; telegram_user_id?: string; last_message: string | null; channel?: 'telegram' | 'instagram' | 'bale'; source?: 'legacy' | 'canonical'; external_conversation_id?: string; contact_name?: string | null; avatar_url?: string | null; ai_paused?: boolean; assigned_to_user_id?: string | null; handoff_requested_at?: string | null; handoff_reason?: string | null }
type Message = { id: string; direction: string; sender_type: string; text_body: string | null; delivery_status: string; created_at: string }
type Visitor = { id: string; telegram_user_id: string; username: string | null; first_name: string | null; last_name: string | null; language_code: string | null; first_seen_at: string; last_seen_at: string; conversations: number }
type Rule = { id: string; trigger_text: string; reply_text: string; match_type: string; is_enabled: boolean; created_at: string }
type AdminUser = { id: string; name: string; email: string; role: string; expires_at: string | null; subscription_active: boolean }
type LicensePlan = { id: string; code: string; name: string; description: string | null; duration_days: number; max_bots: number; max_menus: number; max_visitors: number | null; features: Record<string, boolean>; is_active: boolean; issued_count: number }
type LicenseItem = { id: string; user_id: string; plan_id: string; status: string; starts_at: string; expires_at: string; user_name: string | null; user_email: string | null; plan_name: string; plan_code: string }
type AiSettings = { enabled:boolean; provider:string; model:string; system_prompt:string; fallback_behavior:string; confidence_threshold:number; allowed_profile_types:string[]; allowed_topics:string[]; catalog_answers_enabled:boolean; price_comparison_enabled:boolean; out_of_scope_behavior:string }
type KnowledgeDocument = { id:string; document_type:string; title:string; content:string; status:string; updated_at:string }
type CatalogItem = { id:string; item_type:'product'|'service'; sku:string|null; name:string; description:string; price_minor:number|string|null; currency:string; stock_quantity:number|string|null; availability_status:string; public_url:string|null; is_active:boolean }
type CompetitorSource = {id:string;source_name:string;domain:string;base_url:string;status:string;access_method:string}
type CompetitorObservation = {id:string;catalog_item_id:string;catalog_item_name:string;source_id:string;source_name:string;domain:string;external_product_name:string;external_product_url:string;variant_label:string;price_minor:number|string;currency:string;match_confidence:number;observed_at:string;expires_at:string;status:string}
type MenuAppearance = { theme: 'luxury_modern' | 'minimal' | 'vibrant'; button_columns: number; emoji_mode: 'off' | 'subtle' | 'expressive'; welcome_title: string; welcome_text: string; banner_file_id: string; visitor_messages_enabled: boolean }
type BotMenu = { id: string; title: string; description: string | null; parent_id: string | null; response_type: 'text' | 'photo' | 'document' | 'url' | 'submenu'; response_content: string | null; target_url: string | null; sort_order: number; is_active: boolean }
type Page = 'نمای کلی' | 'گفتگوها' | 'بازدیدکنندگان' | 'پاسخ‌های خودکار' | 'مدیریت ربات' | 'مدیریت کاربران' | 'مدیریت پلن‌ها' | 'مدیریت لایسنس' | 'ربات مرکزی' | 'منوساز' | 'اشتراک و اعتبار' | 'تنظیمات'
type NavItem = { label: Page; icon: typeof LayoutDashboard }
const nav: NavItem[] = [
  { label: 'نمای کلی', icon: LayoutDashboard }, { label: 'گفتگوها', icon: MessageCircle },
  { label: 'بازدیدکنندگان', icon: Users }, { label: 'پاسخ‌های خودکار', icon: Zap },
]
const tools: NavItem[] = [
  { label: 'مدیریت ربات', icon: Bot }, { label: 'منوساز', icon: Bot }, { label: 'مدیریت کاربران', icon: UserCog }, { label: 'مدیریت لایسنس', icon: ShieldCheck }, { label: 'اشتراک و اعتبار', icon: CalendarClock },
  { label: 'تنظیمات', icon: Settings },
]
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, headers: { 'content-type': 'application/json', ...(activeWorkspaceId ? { 'x-workspace-id': activeWorkspaceId } : {}), ...(activeBotId ? { 'x-bot-id': activeBotId } : {}), ...(init?.headers || {}) } })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || 'درخواست انجام نشد.')
  return data as T
}
const date = (value?: string | null) => value ? new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year:'numeric', month:'long', day:'numeric', hour:'2-digit', minute:'2-digit' }).format(new Date(value)) : '—'
function jalaliToGregorian(input: string): string | null {
  const match = input.trim().match(/^(\d{4})[\\/-](\d{1,2})[\\/-](\d{1,2})$/)
  if (!match) return null
  const jy=Number(match[1]), jm=Number(match[2]), jd=Number(match[3])
  if (jy<1300 || jm<1 || jm>12 || jd<1 || jd>31) return null
  const jy2=jy-(jy>=0?979:0), days=365*jy2+Math.floor(jy2/33)*8+Math.floor(((jy2%33)+3)/4)+78+jd+(jm<7?(jm-1)*31:(jm-7)*30+186)
  let gy=400*Math.floor(days/146097); let rem=days%146097
  if(rem>36524){gy+=100*Math.floor(--rem/36524);rem%=36524;if(rem>=365)rem++}
  gy+=4*Math.floor(rem/1461);rem%=1461
  if(rem>365){gy+=Math.floor((rem-1)/365);rem=(rem-1)%365}
  let gd=rem+1
  const leap=(gy%4===0&&gy%100!==0)||gy%400===0
  const monthDays=[0,31,leap?29:28,31,30,31,30,31,31,30,31,30,31]
  let gm=1;while(gm<=12&&gd>monthDays[gm]){gd-=monthDays[gm];gm++}
  const out=`${String(gy).padStart(4,'0')}-${String(gm).padStart(2,'0')}-${String(gd).padStart(2,'0')}`
  const check=new Date(out+'T12:00:00Z')
  if(!Number.isFinite(check.getTime()) || check.toISOString().slice(0,10)!==out) return null
  const shown=new Intl.DateTimeFormat('en-u-ca-persian',{year:'numeric',month:'numeric',day:'numeric',timeZone:'UTC'}).format(check)
  const parts=shown.match(/(\d+)/g)?.map(Number)
  return parts && parts[0]===jy && parts[1]===jm && parts[2]===jd ? out : null
}
const gregorianToJalali = (value?: string | null) => value ? new Intl.DateTimeFormat('en-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'}).format(new Date(value)).replace(/\u200e/g,'') : ''
const fullName = (item: { first_name?: string | null; last_name?: string | null; username?: string | null; contact_name?: string | null; channel?: string }) => item.contact_name || [item.first_name, item.last_name].filter(Boolean).join(' ') || (item.username ? '@' + item.username : item.channel === 'instagram' ? 'کاربر اینستاگرام' : 'کاربر تلگرام')

type CatalogTemplate = { id:string; profile:string; title:string; subtitle:string; emoji:string; items:{item_type:'product'|'service';name:string;description:string;availability_status:'available'|'on_request'}[] };
const catalogTemplates: CatalogTemplate[] = [
  {id:'insurance-agency',profile:'insurance',title:'نمایندگی بیمه',subtitle:'رشته‌های پرتقاضای بیمه',emoji:'🛡️',items:[
    {item_type:'service',name:'بیمه شخص ثالث',description:'نمونه خدمت؛ حق بیمه بر اساس مشخصات خودرو و استعلام محاسبه می‌شود.',availability_status:'on_request'},
    {item_type:'service',name:'بیمه بدنه خودرو',description:'نمونه خدمت؛ پوشش‌ها و حق بیمه نیازمند بررسی و استعلام است.',availability_status:'on_request'},
    {item_type:'service',name:'بیمه آتش‌سوزی',description:'نمونه خدمت؛ سرمایه و پوشش‌ها پس از نیازسنجی تعیین می‌شود.',availability_status:'on_request'},
    {item_type:'service',name:'بیمه درمان تکمیلی',description:'نمونه خدمت؛ شرایط و نرخ بر اساس طرح و گروه بیمه‌شده است.',availability_status:'on_request'},
    {item_type:'service',name:'بیمه مسافرتی',description:'نمونه خدمت؛ مقصد و مدت سفر برای استعلام لازم است.',availability_status:'on_request'}
  ]},
  {id:'clothing-store',profile:'products',title:'بوتیک پوشاک',subtitle:'مدل، رنگ و سایزبندی',emoji:'👕',items:[
    {item_type:'product',name:'تیشرت روزمره',description:'رنگ و سایز را در توضیحات تکمیل کنید.',availability_status:'available'},
    {item_type:'product',name:'شلوار جین',description:'مدل، رنگ و سایزبندی را تکمیل کنید.',availability_status:'available'},
    {item_type:'product',name:'مانتو',description:'جنس پارچه، رنگ و سایز را تکمیل کنید.',availability_status:'available'},
    {item_type:'product',name:'هودی',description:'رنگ و سایزهای موجود را تکمیل کنید.',availability_status:'available'}
  ]},
  {id:'mobile-store',profile:'products',title:'فروشگاه موبایل',subtitle:'گوشی و لوازم جانبی',emoji:'📱',items:[
    {item_type:'product',name:'گوشی هوشمند',description:'برند، مدل، حافظه و رنگ دقیق را وارد کنید.',availability_status:'available'},
    {item_type:'product',name:'شارژر و آداپتور',description:'توان، نوع درگاه و سازگاری را مشخص کنید.',availability_status:'available'},
    {item_type:'product',name:'قاب و محافظ صفحه',description:'مدل دستگاه و نوع محافظ را مشخص کنید.',availability_status:'available'},
    {item_type:'product',name:'هندزفری و هدفون',description:'مدل، نوع اتصال و رنگ را تکمیل کنید.',availability_status:'available'}
  ]},
  {id:'beauty-store',profile:'products',title:'فروشگاه آرایشی و بهداشتی',subtitle:'مراقبت پوست و مو',emoji:'🧴',items:[
    {item_type:'product',name:'شوینده صورت',description:'برند، حجم و نوع پوست مناسب را تکمیل کنید.',availability_status:'available'},
    {item_type:'product',name:'مرطوب‌کننده',description:'برند، حجم و نوع محصول را تکمیل کنید.',availability_status:'available'},
    {item_type:'product',name:'ضدآفتاب',description:'برند، SPF، رنگی یا بی‌رنگ و حجم را مشخص کنید.',availability_status:'available'},
    {item_type:'product',name:'شامپو و مراقبت مو',description:'برند، حجم و نوع مو را تکمیل کنید.',availability_status:'available'}
  ]},
  {id:'beauty-salon',profile:'services',title:'سالن زیبایی',subtitle:'خدمات و نوبت‌دهی',emoji:'✂️',items:[
    {item_type:'service',name:'کوتاهی و براشینگ',description:'مدت و قیمت را بر اساس نوع خدمت تکمیل کنید.',availability_status:'on_request'},
    {item_type:'service',name:'رنگ و لایت مو',description:'قیمت پس از بررسی قد و حجم مو اعلام می‌شود.',availability_status:'on_request'},
    {item_type:'service',name:'مانیکور و پدیکور',description:'نوع خدمت و زمان موردنیاز را تکمیل کنید.',availability_status:'on_request'},
    {item_type:'service',name:'پاکسازی پوست',description:'شرح مراحل و شرایط ارائه خدمت را تکمیل کنید.',availability_status:'on_request'}
  ]},
  {id:'home-services',profile:'services',title:'خدمات فنی و منزل',subtitle:'تعمیر، نصب و سرویس',emoji:'🧰',items:[
    {item_type:'service',name:'تعمیر لوازم خانگی',description:'برند دستگاه، شرح ایراد و محدوده خدمت را تکمیل کنید.',availability_status:'on_request'},
    {item_type:'service',name:'خدمات برق‌کاری',description:'نوع کار و محدوده پوشش را تکمیل کنید.',availability_status:'on_request'},
    {item_type:'service',name:'لوله‌کشی و تأسیسات',description:'شرح مشکل و محدوده ارائه خدمت را تکمیل کنید.',availability_status:'on_request'},
    {item_type:'service',name:'سرویس کولر و تهویه',description:'نوع دستگاه و خدمات موردنیاز را تکمیل کنید.',availability_status:'on_request'}
  ]},
  {id:'professional-services',profile:'services',title:'مشاوره و خدمات تخصصی',subtitle:'جلسه، پروژه و پشتیبانی',emoji:'💼',items:[
    {item_type:'service',name:'جلسه مشاوره',description:'موضوع، مدت جلسه و شیوه برگزاری را تکمیل کنید.',availability_status:'on_request'},
    {item_type:'service',name:'خدمات طراحی',description:'نوع خروجی، زمان تحویل و محدوده پروژه را تکمیل کنید.',availability_status:'on_request'},
    {item_type:'service',name:'خدمات حسابداری',description:'دامنه خدمات و دوره زمانی را تکمیل کنید.',availability_status:'on_request'},
    {item_type:'service',name:'پشتیبانی و آموزش',description:'موضوع، سطح و شیوه ارائه را تکمیل کنید.',availability_status:'on_request'}
  ]}
];

export default function App({ isSuperAdmin = false, onCreateUser }: { isSuperAdmin?: boolean; onCreateUser?: () => void }) {
  const [dark, setDark] = useState(true)
  const [active, setActive] = useState<Page>(isSuperAdmin ? 'مدیریت کاربران' : 'نمای کلی')
  const [mobileNav, setMobileNav] = useState(false)
  const [loading, setLoading] = useState(true)
  const [needsWorkspace, setNeedsWorkspace] = useState(false)
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>([])
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState('')
  const [bots, setBots] = useState<BotInfo[]>([])
  const [selectedBotId, setSelectedBotId] = useState('')
  const [legacyBots, setLegacyBots] = useState<{id:string;username:string|null;display_name:string|null;status:string;created_at:string}[]>([])
  const [workspaceName, setWorkspaceName] = useState('')
  const [workspaceProfiles, setWorkspaceProfiles] = useState<string[]>(['insurance'])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dashboard, setDashboard] = useState<Dashboard | null>(null)
  const [bot, setBot] = useState<BotInfo | null>(null)
  const [centralBots, setCentralBots] = useState<CentralBotIntegration[]>([])
  const [centralBotTokens, setCentralBotTokens] = useState<Record<string,string>>({})
  const [managementLinkCodes, setManagementLinkCodes] = useState<Record<string,{command:string;url:string|null;botUsername:string|null;expiresInSeconds:number}|undefined>>({})
  const [showConnect, setShowConnect] = useState(false)
  const [token, setToken] = useState('')
  const [qrImageUrl, setQrImageUrl] = useState('')
  const [qrDeepLink, setQrDeepLink] = useState('')
  const [qrBusy, setQrBusy] = useState(false)
  const [webhookStatus, setWebhookStatus] = useState<WebhookStatus | null>(null)
  const [webhookStatusBusy, setWebhookStatusBusy] = useState(false)
  const [instagramAccounts, setInstagramAccounts] = useState<{id:string;external_account_id:string;display_name:string|null;status:string;connected_at:string|null}[]>([])
  const [instagramDraft, setInstagramDraft] = useState({ instagramAccountId:'', displayName:'', pageAccessToken:'', appSecret:'' })
  const [instagramWebhookSetup, setInstagramWebhookSetup] = useState<{url:string;verifyToken:string;note:string}|null>(null)
  const [aiSettings, setAiSettings] = useState<AiSettings>({enabled:false,provider:'workers_ai',model:'@cf/meta/llama-3.3-70b-instruct-fp8-fast',system_prompt:'',fallback_behavior:'handoff',confidence_threshold:0.75,allowed_profile_types:[],allowed_topics:[],catalog_answers_enabled:true,price_comparison_enabled:false,out_of_scope_behavior:'handoff'})
  const [aiPlan, setAiPlan] = useState<{aiEnabled:boolean;priceComparisonEnabled:boolean;allowedProfiles:string[];monthlyAiLimit:number|null;dailyAiLimit:number|null;requestsPerMinute:number|null;maxInputCharacters:number|null;maxOutputCharacters:number|null}>({aiEnabled:false,priceComparisonEnabled:false,allowedProfiles:[],monthlyAiLimit:0,dailyAiLimit:null,requestsPerMinute:3,maxInputCharacters:2000,maxOutputCharacters:1200})
  const [knowledgeDocs, setKnowledgeDocs] = useState<KnowledgeDocument[]>([])
  const [knowledgeDraft, setKnowledgeDraft] = useState({title:'',document_type:'insurance_product',content:''})
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([])
  const [catalogTemplateBusy, setCatalogTemplateBusy] = useState(false)
  const [catalogDraft, setCatalogDraft] = useState({item_type:'product' as 'product'|'service',sku:'',name:'',description:'',price_minor:'',currency:'IRR',stock_quantity:'',availability_status:'available',public_url:''})
  const [competitorSources, setCompetitorSources] = useState<CompetitorSource[]>([])
  const [competitorObservations, setCompetitorObservations] = useState<CompetitorObservation[]>([])
  const [competitorSourceDraft, setCompetitorSourceDraft] = useState({source_name:'',domain:'',base_url:''})
  const [competitorObservationDraft, setCompetitorObservationDraft] = useState({catalog_item_id:'',source_id:'',external_product_name:'',external_product_url:'',variant_label:'',price_minor:'',currency:'IRR',match_confidence:'0.9'})
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [selectedConversation, setSelectedConversation] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [reply, setReply] = useState('')
  const [visitors, setVisitors] = useState<Visitor[]>([])
  const [rules, setRules] = useState<Rule[]>([])
  const [trigger, setTrigger] = useState('')
  const [replyText, setReplyText] = useState('')
  const [matchType, setMatchType] = useState('contains')
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([])
  const [adminExpiry, setAdminExpiry] = useState<Record<string, string>>({})
  const [licensePlans, setLicensePlans] = useState<LicensePlan[]>([])
  const [licenseItems, setLicenseItems] = useState<LicenseItem[]>([])
  const [planDraft, setPlanDraft] = useState({ code: '', name: '', description: '', durationDays: '30', maxBots: '1', maxMenus: '20', maxVisitors: '', features: { conversations: true, autoReplies: true, menuBuilder: true } })
  const [licenseDraft, setLicenseDraft] = useState({ userId: '', planId: '', notes: '' })
  const [menus, setMenus] = useState<BotMenu[]>([])
  const [menuAppearance, setMenuAppearance] = useState<MenuAppearance>({ theme:'luxury_modern', button_columns:1, emoji_mode:'subtle', welcome_title:'به فضای اختصاصی ما خوش آمدید', welcome_text:'برای مشاهده خدمات و اطلاعات، یکی از گزینه‌های زیر را انتخاب کنید.', banner_file_id:'', visitor_messages_enabled:true })
  const [menuDraft, setMenuDraft] = useState({ id: '', title: '', description: '', parentId: '', responseType: 'text' as BotMenu['response_type'], responseContent: '', targetUrl: '' })

  const refreshLegacyBots = useCallback(async () => {
    if (isSuperAdmin || !activeWorkspaceId) { setLegacyBots([]); return }
    const data = await api<{ bots: {id:string;username:string|null;display_name:string|null;status:string;created_at:string}[] }>('/api/bots/legacy')
    setLegacyBots(data.bots)
  }, [isSuperAdmin])

  const refreshDashboard = useCallback(async () => {
    const botData = await api<{ bots: BotInfo[] }>('/api/bots')
    const selected = botData.bots.find(item => item.id === activeBotId)?.id ?? botData.bots[0]?.id ?? ''
    activeBotId = selected
    setSelectedBotId(selected)
    setBots(botData.bots)
    const dash = await api<Dashboard>('/api/dashboard')
    setDashboard(dash)
    setBot(dash.bot)
  }, [])

  const refreshPage = useCallback(async () => {
    setError('')
    try {
      if (active === 'نمای کلی' || active === 'مدیریت ربات' || active === 'اشتراک و اعتبار' || active === 'تنظیمات') await refreshDashboard()
      if (active === 'تنظیمات' && !isSuperAdmin) {
        const [appearanceData, instagramData, aiData, knowledgeData, catalogData] = await Promise.all([
          api<{ appearance: MenuAppearance }>('/api/bots?resource=menu-appearance'),
          api<{ accounts: typeof instagramAccounts }>('/api/channels/instagram'),
          api<{ settings: AiSettings; plan: {aiEnabled:boolean;priceComparisonEnabled:boolean;allowedProfiles:string[];monthlyAiLimit:number|null;dailyAiLimit:number|null;requestsPerMinute:number|null;maxInputCharacters:number|null;maxOutputCharacters:number|null} }>('/api/workspace-ai'),
          api<{ documents: KnowledgeDocument[] }>('/api/workspace-ai/knowledge'),
          api<{ items: CatalogItem[] }>('/api/workspace-catalog'),
        ])
        setMenuAppearance(appearanceData.appearance)
        setInstagramAccounts(instagramData.accounts)
        setAiSettings(aiData.settings)
        setAiPlan(aiData.plan)
        setKnowledgeDocs(knowledgeData.documents)
        setCatalogItems(catalogData.items)
        if (aiData.plan.priceComparisonEnabled && aiData.settings.price_comparison_enabled) {
          const comparisonData = await api<{sources:CompetitorSource[];observations:CompetitorObservation[]}>('/api/workspace-price-comparisons')
          setCompetitorSources(comparisonData.sources)
          setCompetitorObservations(comparisonData.observations)
        } else { setCompetitorSources([]); setCompetitorObservations([]) }
      }
      if (active === 'ربات مرکزی' && isSuperAdmin) { const status = await api<{integrations:CentralBotIntegration[]}>('/api/admin/management-bots'); setCentralBots(status.integrations) }
      if (active === 'مدیریت پلن‌ها' && isSuperAdmin) { const data = await api<{plans:LicensePlan[]}>('/api/admin/license-plans'); setLicensePlans(data.plans) }
      if (active === 'گفتگوها') {
        const [canonicalResult, legacyResult] = await Promise.allSettled([
          api<{ conversations: Omit<Conversation, 'source'>[] }>('/api/channel-conversations'),
          api<{ conversations: Conversation[] }>('/api/conversations'),
        ])
        const canonical = canonicalResult.status === 'fulfilled'
          ? canonicalResult.value.conversations.map(item => ({ ...item, source: 'canonical' as const }))
          : []
        const canonicalTelegramIds = new Set(canonical.filter(item => item.channel === 'telegram').map(item => item.external_conversation_id))
        const legacy = legacyResult.status === 'fulfilled'
          ? legacyResult.value.conversations
              .filter(item => !canonicalTelegramIds.has(item.telegram_user_id))
              .map(item => ({ ...item, channel: 'telegram' as const, source: 'legacy' as const }))
          : []
        if (canonicalResult.status === 'rejected' && legacyResult.status === 'rejected') {
          throw canonicalResult.reason
        }
        setConversations([...canonical, ...legacy])
      }
      if (active === 'بازدیدکنندگان') {
        const data = await api<{ visitors: Visitor[] }>('/api/visitors')
        setVisitors(data.visitors)
      }
      if (active === 'پاسخ‌های خودکار') {
        const data = await api<{ rules: Rule[] }>('/api/auto-replies')
        setRules(data.rules)
      }
      if (active === 'منوساز') {
        const [data, appearanceData] = await Promise.all([
          api<{ menus: BotMenu[] }>('/api/bot-menus'),
          api<{ appearance: MenuAppearance }>('/api/bots?resource=menu-appearance'),
        ])
        setMenus(data.menus)
        setMenuAppearance(appearanceData.appearance)
      }
      if (active === 'مدیریت کاربران' && isSuperAdmin) {
        const data = await api<{ users: AdminUser[] }>('/api/admin/users')
        setAdminUsers(data.users)
        setAdminExpiry(current => {
          const next = { ...current }
          for (const user of data.users) if (user.expires_at && !next[user.id]) next[user.id] = gregorianToJalali(user.expires_at)
          return next
        })
      }
      if (active === 'مدیریت لایسنس' && isSuperAdmin) {
        const [plansData, licensesData, usersData] = await Promise.all([
          api<{ plans: LicensePlan[] }>('/api/admin/license-plans'),
          api<{ licenses: LicenseItem[] }>('/api/admin/licenses'),
          api<{ users: AdminUser[] }>('/api/admin/users'),
        ])
        setLicensePlans(plansData.plans)
        setLicenseItems(licensesData.licenses)
        const customers = usersData.users.filter(user => user.role !== 'super_admin')
        setAdminUsers(customers)
        setLicenseDraft(current => ({
          ...current,
          userId: current.userId || customers[0]?.id || '',
          planId: current.planId || plansData.plans.find(plan => plan.is_active)?.id || '',
        }))
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'خطا در دریافت اطلاعات')
    }
  }, [active, refreshDashboard, isSuperAdmin])

  useEffect(() => {
    if (!isSuperAdmin) return
    const refreshUsers = async () => {
      try {
        const data = await api<{ users: AdminUser[] }>('/api/admin/users')
        setAdminUsers(data.users)
        setAdminExpiry(current => {
          const next = { ...current }
          for (const user of data.users) if (user.expires_at && !next[user.id]) next[user.id] = gregorianToJalali(user.expires_at)
          return next
        })
      } catch (cause) { setError(cause instanceof Error ? cause.message : 'به‌روزرسانی فهرست کاربران ناموفق بود.') }
    }
    window.addEventListener('admin-users-refresh', refreshUsers)
    return () => window.removeEventListener('admin-users-refresh', refreshUsers)
  }, [isSuperAdmin])

  useEffect(() => {
    let alive = true
    setLoading(true)
    const initialize = async () => {
      if (!isSuperAdmin) {
        const data = await api<{ workspaces: WorkspaceInfo[] }>('/api/workspaces')
        if (alive) {
          setWorkspaces(data.workspaces)
          const initialWorkspace = data.workspaces.find(w => w.id === activeWorkspaceId)?.id ?? data.workspaces[0]?.id ?? ''
          activeWorkspaceId = initialWorkspace
          setSelectedWorkspaceId(initialWorkspace)
          if (initialWorkspace) {
            const legacy = await api<{ bots: {id:string;username:string|null;display_name:string|null;status:string;created_at:string}[] }>('/api/bots/legacy')
            if (alive) setLegacyBots(legacy.bots)
          }
        }
        if (alive && data.workspaces.length === 0) {
          setNeedsWorkspace(true)
          setLoading(false)
          return
        }
      }
      await refreshPage()
      if (alive) setLoading(false)
    }
    initialize().catch(cause => {
      if (alive) setError(cause instanceof Error ? cause.message : 'آماده‌سازی پنل ناموفق بود.')
      if (alive) setLoading(false)
    })
    return () => { alive = false }
  }, [refreshPage, isSuperAdmin])

  async function createWorkspace(event: FormEvent) {
    event.preventDefault()
    if (!workspaceName.trim() || workspaceProfiles.length === 0) return
    setBusy(true); setError(''); setNotice('')
    try {
      await api('/api/workspaces', { method: 'POST', body: JSON.stringify({ name: workspaceName.trim(), profileTypes: workspaceProfiles }) })
      const workspaceData = await api<{ workspaces: WorkspaceInfo[] }>('/api/workspaces')
      setWorkspaces(workspaceData.workspaces)
      const newWorkspaceId = workspaceData.workspaces[0]?.id ?? ''
      activeWorkspaceId = newWorkspaceId
      activeBotId = ''
      setSelectedBotId('')
      setBots([])
      setBot(null)
      setSelectedWorkspaceId(newWorkspaceId)
      const legacy = await api<{ bots: {id:string;username:string|null;display_name:string|null;status:string;created_at:string}[] }>('/api/bots/legacy')
      setLegacyBots(legacy.bots)
      setNeedsWorkspace(false)
      setNotice('فضای کاری ساخته شد و دوره آزمایشی سه‌روزه فعال شد.')
      await refreshPage()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ساخت فضای کاری ناموفق بود.')
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (!selectedConversation) { setMessages([]); return }
    const selected = conversations.find(item => item.id === selectedConversation)
    if (!selected) return
    let alive = true
    const path = selected.source === 'canonical'
      ? `/api/channel-conversations/${selectedConversation}/messages`
      : `/api/conversations/${selectedConversation}/messages`
    api<{ messages: Message[] }>(path)
      .then(data => { if (alive) setMessages(data.messages) })
      .catch(cause => { if (alive) setError(cause instanceof Error ? cause.message : 'خطا در دریافت پیام‌ها') })
    return () => { alive = false }
  }, [selectedConversation, conversations])

  async function assignLegacyBot(botId: string) {
    setBusy(true); setError(''); setNotice('')
    try {
      await api('/api/bots/legacy', { method: 'POST', body: JSON.stringify({ botId }) })
      await refreshLegacyBots()
      await refreshPage()
      setNotice('ربات قدیمی با موفقیت به این فضای کاری متصل شد؛ داده‌های قبلی حفظ شدند.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'اتصال ربات قدیمی ناموفق بود.')
    } finally { setBusy(false) }
  }

  async function connectBot(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api<{ bot: BotInfo }>('/api/bots', { method: 'POST', body: JSON.stringify({ token }) })
      activeBotId = result.bot.id; setSelectedBotId(result.bot.id); setBot(result.bot); setToken(''); setShowConnect(false)
      setNotice(`ربات @${result.bot.username || result.bot.display_name || 'شما'} با موفقیت متصل شد.`)
      await refreshDashboard()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'اتصال ربات ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function createBotQr() {
    if (!bot) return
    setQrBusy(true); setError(''); setNotice('')
    try {
      const result = await api<{ deepLink: string; qrImageUrl: string }>('/api/bots?resource=start-link', {
        method: 'POST',
        body: JSON.stringify({ botId: bot.id, sourceLabel: 'پنل مدیریت' }),
      })
      setQrDeepLink(result.deepLink)
      setQrImageUrl(result.qrImageUrl)
      setNotice('لینک و QR اختصاصی ربات ساخته شد.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ساخت QR ناموفق بود.') }
    finally { setQrBusy(false) }
  }

  async function saveAiSettings(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api<{settings:AiSettings}>('/api/workspace-ai', {method:'PUT',body:JSON.stringify(aiSettings)})
      setAiSettings(result.settings)
      if (result.settings.price_comparison_enabled && aiPlan.priceComparisonEnabled) { const comparisonData = await api<{sources:CompetitorSource[];observations:CompetitorObservation[]}>('/api/workspace-price-comparisons'); setCompetitorSources(comparisonData.sources); setCompetitorObservations(comparisonData.observations) }
      else { setCompetitorSources([]); setCompetitorObservations([]) }
      setNotice('تنظیمات دستیار هوشمند ذخیره شد. پاسخ‌گویی فقط بر پایه اسناد فعال انجام می‌شود و موارد نامطمئن به اپراتور ارجاع می‌شوند.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ذخیره تنظیمات هوش مصنوعی ناموفق بود.') }
    finally { setBusy(false) }
  }
  async function addKnowledgeDocument(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api<{document:KnowledgeDocument}>('/api/workspace-ai/knowledge', {method:'POST',body:JSON.stringify(knowledgeDraft)})
      setKnowledgeDocs(current => [result.document, ...current])
      setKnowledgeDraft({title:'',document_type:'insurance_product',content:''})
      setNotice('سند دانش ذخیره شد؛ برای استفاده در پاسخ‌ها ابتدا آن را فعال کن.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ثبت سند دانش ناموفق بود.') }
    finally { setBusy(false) }
  }
  async function toggleKnowledgeDocument(doc: KnowledgeDocument) {
    setBusy(true); setError('')
    try {
      const result = await api<{document:KnowledgeDocument}>(`/api/workspace-ai/knowledge?id=${encodeURIComponent(doc.id)}`, {method:'PATCH',body:JSON.stringify({status:doc.status==='active'?'draft':'active'})})
      setKnowledgeDocs(current => current.map(item => item.id===doc.id ? result.document : item))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'تغییر وضعیت سند ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function addCatalogItem(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      const payload = {...catalogDraft,price_minor:catalogDraft.price_minor===''?null:Number(catalogDraft.price_minor),stock_quantity:catalogDraft.stock_quantity===''?null:Number(catalogDraft.stock_quantity)}
      const result = await api<{item:CatalogItem}>('/api/workspace-catalog',{method:'POST',body:JSON.stringify(payload)})
      setCatalogItems(current=>[result.item,...current])
      setCatalogDraft({item_type:'product',sku:'',name:'',description:'',price_minor:'',currency:'IRR',stock_quantity:'',availability_status:'available',public_url:''})
      setNotice('محصول یا خدمت به کاتالوگ فضای کاری اضافه شد.')
    } catch (cause) { setError(cause instanceof Error?cause.message:'ثبت کاتالوگ ناموفق بود.') }
    finally { setBusy(false) }
  }
  async function addCatalogTemplate(template: CatalogTemplate) {
    setCatalogTemplateBusy(true); setBusy(true); setError(''); setNotice('')
    try {
      const existing = new Set(catalogItems.filter(item=>item.is_active).map(item=>item.name.trim().toLocaleLowerCase('fa-IR')))
      const fresh = template.items.filter(item=>!existing.has(item.name.trim().toLocaleLowerCase('fa-IR')))
      if (!fresh.length) { setNotice('این قالب قبلاً به کاتالوگ اضافه شده است.'); return }
      const created: CatalogItem[] = []
      for (const item of fresh) {
        const result = await api<{item:CatalogItem}>('/api/workspace-catalog',{method:'POST',body:JSON.stringify({...item,sku:null,price_minor:null,currency:'IRR',stock_quantity:null,public_url:null})})
        created.push(result.item)
      }
      setCatalogItems(current=>[...created,...current])
      setNotice(`قالب «${template.title}» اضافه شد؛ ${created.length.toLocaleString('fa-IR')} مورد آماده و بدون قیمت ساختگی ثبت شد. حالا قیمت‌ها و جزئیات واقعی را تکمیل کن.`)
    } catch(cause) { setError(cause instanceof Error?cause.message:'افزودن قالب ناموفق بود.') }
    finally { setCatalogTemplateBusy(false); setBusy(false) }
  }

  async function archiveCatalogItem(item: CatalogItem) {
    setBusy(true); setError('')
    try {
      await api('/api/workspace-catalog?id='+encodeURIComponent(item.id),{method:'DELETE'})
      setCatalogItems(current=>current.map(row=>row.id===item.id?{...row,is_active:false}:row))
    } catch (cause) { setError(cause instanceof Error?cause.message:'غیرفعال‌سازی ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function addCompetitorSource(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try {
      const result=await api<{source:CompetitorSource}>('/api/workspace-price-comparisons?resource=source',{method:'POST',body:JSON.stringify({...competitorSourceDraft,terms_confirmed:true})})
      setCompetitorSources(current=>[result.source,...current.filter(item=>item.id!==result.source.id)])
      setCompetitorSourceDraft({source_name:'',domain:'',base_url:''})
      setNotice('منبع قیمت ثبت شد؛ فقط داده‌های مجاز و بررسی‌شده را وارد کن.')
    } catch(cause) { setError(cause instanceof Error?cause.message:'ثبت منبع ناموفق بود.') }
    finally { setBusy(false) }
  }
  async function addCompetitorObservation(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try {
      await api<{observation:CompetitorObservation}>('/api/workspace-price-comparisons?resource=observation',{method:'POST',body:JSON.stringify({...competitorObservationDraft,price_minor:Number(competitorObservationDraft.price_minor),match_confidence:Number(competitorObservationDraft.match_confidence)})})
      const refresh=await api<{sources:CompetitorSource[];observations:CompetitorObservation[]}>('/api/workspace-price-comparisons')
      setCompetitorSources(refresh.sources); setCompetitorObservations(refresh.observations)
      setCompetitorObservationDraft({catalog_item_id:'',source_id:'',external_product_name:'',external_product_url:'',variant_label:'',price_minor:'',currency:'IRR',match_confidence:'0.9'})
      setNotice('قیمت مشاهده‌شده با منبع و زمان اعتبار ثبت شد.')
    } catch(cause) { setError(cause instanceof Error?cause.message:'ثبت مشاهده قیمت ناموفق بود.') }
    finally { setBusy(false) }
  }
  async function archiveCompetitorObservation(item: CompetitorObservation) {
    setBusy(true); setError('')
    try {
      await api('/api/workspace-price-comparisons?resource=observation&id='+encodeURIComponent(item.id),{method:'PATCH',body:JSON.stringify({status:'archived'})})
      setCompetitorObservations(current=>current.map(row=>row.id===item.id?{...row,status:'archived'}:row))
    } catch(cause) { setError(cause instanceof Error?cause.message:'بایگانی قیمت ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function connectInstagram(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice(''); setInstagramWebhookSetup(null)
    try {
      const result = await api<{
        account: {id:string;external_account_id:string;display_name:string|null;status:string;connected_at:string|null}
        webhook: {url:string;verifyToken:string;note:string}
      }>('/api/channels/instagram', {
        method: 'POST',
        body: JSON.stringify(instagramDraft),
      })
      setInstagramAccounts(current => [result.account, ...current.filter(item => item.id !== result.account.id)])
      setInstagramWebhookSetup(result.webhook)
      setInstagramDraft({ instagramAccountId:'', displayName:'', pageAccessToken:'', appSecret:'' })
      setNotice('حساب اینستاگرام متصل شد. اطلاعات Webhook را در پنل Meta ثبت کن.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'اتصال اینستاگرام ناموفق بود.')
    } finally { setBusy(false) }
  }

  async function reconnectBot() {
    if (!bot || !window.confirm('وبهوک همین ربات در محیط آزمایشی دوباره ثبت شود؟ این کار فقط وبهوک همین ربات را تغییر می‌دهد؛ اطلاعات و گفتگوها حفظ می‌شوند.')) return
    setBusy(true); setError(''); setNotice('')
    try {
      await api('/api/bots?resource=webhook-reconnect', { method: 'POST', body: JSON.stringify({ botId: bot.id }) })
      setNotice('وبهوک ربات در نسخه آزمایشی دوباره ثبت شد.')
      await refreshDashboard()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ثبت دوباره وبهوک ناموفق بود.') }
    finally { setBusy(false) }
  }
  async function loadWebhookStatus() {
    if (!bot) return
    setWebhookStatusBusy(true); setError('')
    try {
      const result = await api<WebhookStatus>(`/api/bots?resource=webhook-status&botId=${encodeURIComponent(bot.id)}`)
      setWebhookStatus(result)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'دریافت وضعیت وبهوک ناموفق بود.') }
    finally { setWebhookStatusBusy(false) }
  }
  async function disableBot() {
    if (!bot || !window.confirm('ربات غیرفعال شود؟ اطلاعات و گفتگوهای ذخیره‌شده حذف نمی‌شوند.')) return
    setBusy(true); setError('')
    try {
      await api(`/api/bots/${bot.id}`, { method: 'DELETE' })
      setNotice('ربات غیرفعال شد؛ اطلاعات آن حفظ شده است.')
      await refreshDashboard()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'غیرفعال‌سازی ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function updateConversationState(action: 'take' | 'release' | 'handoff' | 'resume_ai' | 'close' | 'reopen') {
    if (!selectedConversation) return
    setBusy(true); setError(''); setNotice('')
    try {
      await api('/api/channel-conversations?resource=control', {
        method: 'POST',
        body: JSON.stringify({ conversationId: selectedConversation, action }),
      })
      const labels = { take:'گفتگو به شما واگذار شد و پاسخ خودکار متوقف شد.', release:'گفتگو از مسئولیت شما خارج شد؛ پاسخ خودکار همچنان متوقف است.', handoff:'گفتگو به صف اپراتور ارجاع شد.', resume_ai:'پاسخ خودکار دوباره فعال شد.', close:'گفتگو بسته شد.', reopen:'گفتگو باز شد؛ پاسخ خودکار تا تصمیم اپراتور متوقف می‌ماند.' }
      setNotice(labels[action])
      await refreshPage()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تغییر وضعیت گفتگو ناموفق بود.')
    } finally { setBusy(false) }
  }

  async function sendReply(event: FormEvent) {
    event.preventDefault()
    if (!selectedConversation || !reply.trim()) return
    const selected = conversations.find(item => item.id === selectedConversation)
    if (!selected) return
    const canonical = selected.source === 'canonical'
    const path = canonical
      ? `/api/channel-conversations/${selectedConversation}/messages`
      : `/api/conversations/${selectedConversation}/messages`
    setBusy(true); setError('')
    try {
      await api(path, { method: 'POST', body: JSON.stringify({
        text: reply.trim(),
        ...(canonical ? { clientMessageId: crypto.randomUUID() } : {}),
      }) })
      setReply('')
      const data = await api<{ messages: Message[] }>(path)
      setMessages(data.messages)
      await refreshPage()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ارسال پیام ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function addRule(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await api('/api/auto-replies', { method: 'POST', body: JSON.stringify({ trigger_text: trigger, reply_text: replyText, match_type: matchType }) })
      setTrigger(''); setReplyText('')
      const data = await api<{ rules: Rule[] }>('/api/auto-replies'); setRules(data.rules)
      setNotice('پاسخ خودکار اضافه شد.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ثبت پاسخ خودکار ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function saveExpiry(userId: string) {
    const jalaliDate = adminExpiry[userId]
    const expiresAt = jalaliDate ? jalaliToGregorian(jalaliDate) : null
    if (!expiresAt) { setError('تاریخ شمسی معتبر وارد کن؛ نمونه: ۱۴۰۵/۱۲/۲۹'); return }
    setBusy(true); setError('')
    try {
      await api('/api/admin/users?id=' + encodeURIComponent(userId), { method: 'PATCH', body: JSON.stringify({ expiresAt }) })
      setNotice('تاریخ انقضای اشتراک ذخیره شد.')
      setAdminExpiry(current => ({ ...current, [userId]: gregorianToJalali(expiresAt) }))
      const data = await api<{ users: AdminUser[] }>('/api/admin/users')
      setAdminUsers(data.users)
      setAdminExpiry(current => ({...current, [userId]: gregorianToJalali(data.users.find(user=>user.id===userId)?.expires_at)}))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ذخیره اشتراک ناموفق بود.') }
    finally { setBusy(false) }
  }


  async function saveMenu(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try {
      const { id, ...draft } = menuDraft
      await api('/api/bot-menus' + (id ? '?id=' + encodeURIComponent(id) : ''), {
        method: id ? 'PATCH' : 'POST',
        body: JSON.stringify(draft),
      })
      const data = await api<{ menus: BotMenu[] }>('/api/bot-menus')
      setMenus(data.menus)
      setMenuDraft({ id:'', title:'', description:'', parentId:'', responseType:'text', responseContent:'', targetUrl:'' })
      setNotice(id ? 'منو ویرایش شد.' : 'منو ایجاد شد.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ذخیره منو ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function toggleVisitorMessages(enabled: boolean) {
    const previous = menuAppearance
    const next = { ...previous, visitor_messages_enabled: enabled }
    setMenuAppearance(next)
    setBusy(true); setError(''); setNotice('')
    try {
      const data = await api<{ appearance: MenuAppearance }>('/api/bots?resource=menu-appearance', {
        method:'PATCH', body:JSON.stringify(next),
      })
      setMenuAppearance(data.appearance)
      setNotice(enabled ? 'دریافت پیام بازدیدکنندگان فعال شد.' : 'دریافت پیام بازدیدکنندگان غیرفعال شد.')
    } catch (cause) {
      setMenuAppearance(previous)
      setError(cause instanceof Error ? cause.message : 'تغییر تنظیم دریافت پیام ناموفق بود.')
    } finally { setBusy(false) }
  }

  async function uploadMenuImage(file: File, kind: 'banner' | 'menu', menuId?: string) {
    if (file.size > 300 * 1024) { setError('حجم تصویر نباید بیشتر از ۳۰۰ کیلوبایت باشد.'); return }
    setBusy(true); setError(''); setNotice('')
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      let binary = ''
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
      const result = await api<{ imageKey: string }>('/api/image-upload', { method: 'POST', body: JSON.stringify({ kind, menuId, imageBase64: btoa(binary) }) })
      if (kind === 'banner') {
        // Read back the persisted appearance rather than trusting only local state.
        // This keeps the panel synchronized with Production after replacing a banner.
        const persisted = await api<{ appearance: MenuAppearance }>('/api/bots?resource=menu-appearance')
        setMenuAppearance(persisted.appearance)
      } else {
        setMenuDraft(current => ({ ...current, responseType: 'photo', responseContent: result.imageKey }))
        const data = await api<{ menus: BotMenu[] }>('/api/bot-menus')
        setMenus(data.menus)
      }
      setNotice('تصویر با موفقیت در فضای ذخیره‌سازی خصوصی ثبت شد.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'بارگذاری تصویر ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function deleteMenuImage(kind: 'banner' | 'menu', menuId?: string) {
    if (!window.confirm('تصویر حذف شود؟')) return
    setBusy(true); setError(''); setNotice('')
    try {
      await api('/api/image-upload', { method: 'DELETE', body: JSON.stringify({ kind, menuId }) })
      if (kind === 'banner') setMenuAppearance(current => ({ ...current, banner_file_id: '' }))
      else {
        setMenuDraft(current => ({ ...current, responseType: 'text', responseContent: '' }))
        const data = await api<{ menus: BotMenu[] }>('/api/bot-menus')
        setMenus(data.menus)
      }
      setNotice('تصویر حذف شد.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'حذف تصویر ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function saveMenuAppearance(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try {
      const data = await api<{ appearance: MenuAppearance }>('/api/bots?resource=menu-appearance', {
        method:'PATCH', body:JSON.stringify(menuAppearance),
      })
      setMenuAppearance(data.appearance)
      setNotice('ظاهر منوی ربات ذخیره شد.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ذخیره ظاهر منو ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function removeMenu(menu: BotMenu) {
    if (!window.confirm('منو و تمام زیرمنوهای آن حذف شوند؟')) return
    setBusy(true); setError('')
    try {
      await api('/api/bot-menus?id=' + encodeURIComponent(menu.id), { method:'DELETE' })
      setMenus(current => current.filter(item => item.id !== menu.id && item.parent_id !== menu.id))
      if (menuDraft.id === menu.id) setMenuDraft({ id:'', title:'', description:'', parentId:'', responseType:'text', responseContent:'', targetUrl:'' })
      setNotice('منو حذف شد.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'حذف منو ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function createLicensePlan(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try {
      await api('/api/admin/license-plans', { method: 'POST', body: JSON.stringify({
        code: planDraft.code, name: planDraft.name, description: planDraft.description,
        durationDays: Number(planDraft.durationDays), maxBots: Number(planDraft.maxBots),
        maxMenus: Number(planDraft.maxMenus), maxVisitors: planDraft.maxVisitors || null, features: planDraft.features,
      }) })
      setPlanDraft({ code:'', name:'', description:'', durationDays:'30', maxBots:'1', maxMenus:'20', maxVisitors:'', features:{ conversations:true, autoReplies:true, menuBuilder:true } })
      const data = await api<{ plans: LicensePlan[] }>('/api/admin/license-plans'); setLicensePlans(data.plans)
      setNotice('پلن لایسنس ایجاد شد.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ساخت پلن ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function issueLicense(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try {
      await api('/api/admin/licenses', { method:'POST', body:JSON.stringify(licenseDraft) })
      const data = await api<{ licenses: LicenseItem[] }>('/api/admin/licenses'); setLicenseItems(data.licenses)
      setNotice('لایسنس با موفقیت به مشتری تخصیص یافت.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'صدور لایسنس ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function setLicenseStatus(item: LicenseItem, status: 'active' | 'suspended' | 'revoked') {
    const label = status === 'active' ? 'فعال' : status === 'suspended' ? 'تعلیق' : 'لغو'
    if (!window.confirm('وضعیت این لایسنس ' + label + ' شود؟')) return
    setBusy(true); setError('')
    try {
      await api('/api/admin/licenses?id=' + encodeURIComponent(item.id), { method:'PATCH', body:JSON.stringify({ status }) })
      const data = await api<{ licenses: LicenseItem[] }>('/api/admin/licenses'); setLicenseItems(data.licenses)
      setNotice('وضعیت لایسنس تغییر کرد.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'تغییر وضعیت ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function toggleRule(rule: Rule) {
    try {
      await api(`/api/auto-replies?id=${rule.id}`, { method: 'PATCH', body: JSON.stringify({ is_enabled: !rule.is_enabled }) })
      setRules(current => current.map(item => item.id === rule.id ? { ...item, is_enabled: !item.is_enabled } : item))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'به‌روزرسانی ناموفق بود.') }
  }
  async function deleteRule(id: string) {
    if (!window.confirm('این پاسخ خودکار حذف شود؟')) return
    try { await api(`/api/auto-replies?id=${id}`, { method: 'DELETE' }); setRules(current => current.filter(item => item.id !== id)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'حذف ناموفق بود.') }
  }

  const changePage = (page: Page) => { setActive(page); setMobileNav(false); setError(''); setNotice('') }
  const title = active === 'نمای کلی' ? 'سلام، خوش اومدی 👋' : active
  const pageDescription: Record<Page, string> = {
    'نمای کلی': 'وضعیت ربات‌ها و گفتگوهای خودت رو از اینجا مدیریت کن.',
    'گفتگوها': 'پیام‌های دریافتی کاربران را ببین و مستقیم پاسخ بده.',
    'بازدیدکنندگان': 'افرادی که به رباتت پیام داده‌اند و /start زده‌اند.',
    'پاسخ‌های خودکار': 'برای پیام‌های ورودی، پاسخ خودکار تعریف کن.',
    'مدیریت ربات': 'وضعیت اتصال و تنظیمات ربات تلگرام.',
    'مدیریت کاربران': 'ساخت و مدیریت حساب‌های مشتریان سامانه.',
    'مدیریت پلن‌ها': 'تعریف و مدیریت پلن‌های اشتراک و محدودیت امکانات.',
    'مدیریت لایسنس': 'صدور، تخصیص و کنترل اعتبار لایسنس مشتریان.',
    'ربات مرکزی': 'اتصال و راه‌اندازی ربات مدیریتی تلگرام برای کل سامانه.',
    'منوساز': 'ساخت منو و زیرمنو و تعیین پاسخ هر دکمه برای ربات تلگرام.',
    'اشتراک و اعتبار': 'وضعیت اشتراک و زمان اعتبار حساب.',
    'تنظیمات': 'تنظیمات پایه پنل و حساب کاربری.',
  }

  return (
    <div className={dark ? 'app dark' : 'app light'}>
      {!isSuperAdmin && needsWorkspace && <div className="onboarding-backdrop">
        <form onSubmit={createWorkspace} className="onboarding-card">
          <div className="onboarding-brand"><div className="brand-mark"><Bot size={22}/></div><span>راه‌اندازی ساده، بدون نیاز به دانش فنی</span></div>
          <div className="onboarding-progress"><i/><i/><i/></div>
          <span className="onboarding-kicker">قدم اول از سه قدم</span>
          <h2>اول کسب‌وکارت را معرفی کن</h2>
          <p className="onboarding-intro">فضای کاری، تنظیمات و کاتالوگ مخصوص شغل تو را آماده می‌کنیم. هر زمان خواستی می‌توانی تغییرش بدهی.</p>
          <label className="onboarding-name">نام کسب‌وکار<input value={workspaceName} onChange={e=>setWorkspaceName(e.target.value)} maxLength={160} required placeholder="مثلاً بیمه آفتاب یا فروشگاه ماهور"/></label>
          <div className="onboarding-choice-title">چه کاری انجام می‌دهی؟ <small>می‌توانی بیش از یک مورد را انتخاب کنی.</small></div>
          <div className="onboarding-profile-grid">
            {[{id:'insurance',emoji:'🛡️',label:'بیمه',desc:'نمایندگی و مشاوره بیمه'},{id:'products',emoji:'🛍️',label:'فروش محصول',desc:'فروشگاه و خرده‌فروشی'},{id:'services',emoji:'✨',label:'ارائه خدمات',desc:'سالن، تعمیرات و مشاوره'}].map(item=><button type="button" key={item.id} className={'onboarding-profile'+(workspaceProfiles.includes(item.id)?' selected':'')} aria-pressed={workspaceProfiles.includes(item.id)} onClick={()=>setWorkspaceProfiles(v=>v.includes(item.id)?v.filter(x=>x!==item.id):[...v,item.id])}><span>{item.emoji}</span><b>{item.label}</b><small>{item.desc}</small>{workspaceProfiles.includes(item.id)&&<i>✓</i>}</button>)}
          </div>
          {error && <p role="alert" className="onboarding-error">{error}</p>}
          <button className="primary-btn onboarding-submit" type="submit" disabled={busy || !workspaceName.trim() || workspaceProfiles.length===0}>{busy?'در حال آماده‌سازی…':'ساخت فضای کاری و شروع آزمایشی سه‌روزه'} <span>←</span></button>
          <small className="onboarding-foot">بدون نیاز به کارت بانکی · اطلاعاتت محفوظ می‌ماند</small>
        </form>
      </div>}
      <aside className={mobileNav ? 'sidebar open' : 'sidebar'}>
        <div className="brand"><div className="brand-mark"><Bot size={22} /></div><div><b>تلگرام‌یار</b><small>پنل مدیریت ربات</small></div></div>
        <div className="workspace"><div className="workspace-avatar">{isSuperAdmin ? 'S' : 'T'}</div><div><b>{isSuperAdmin ? 'مدیریت کل سامانه' : (workspaces.find(w=>w.id===selectedWorkspaceId)?.name || 'فضای کاری من')}</b><small>{isSuperAdmin ? 'دسترسی مدیر کل' : 'حساب مشتری'}</small></div>{!isSuperAdmin && <ChevronDown size={16} />}</div>
        {!isSuperAdmin && workspaces.length > 1 && <div style={{padding:'8px 14px 12px'}}><label style={{display:'grid',gap:6,fontSize:11,color:'var(--muted)'}}>انتخاب فضای کاری<select aria-label="انتخاب فضای کاری" value={selectedWorkspaceId} onChange={e=>{const id=e.target.value;activeWorkspaceId=id;activeBotId='';setSelectedBotId('');setBots([]);setBot(null);setSelectedWorkspaceId(id);setSelectedConversation(null);setLoading(true);Promise.all([refreshPage(),refreshLegacyBots(),refreshDashboard()]).finally(()=>setLoading(false))}} style={{width:'100%',minWidth:0}}>{workspaces.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label></div>}
        {!isSuperAdmin && bots.length > 1 && <div style={{padding:'0 14px 12px'}}><label style={{display:'grid',gap:6,fontSize:11,color:'var(--muted)'}}>انتخاب ربات<select aria-label="انتخاب ربات" value={selectedBotId} onChange={e=>{const id=e.target.value;activeBotId=id;setSelectedBotId(id);setSelectedConversation(null);setLoading(true);refreshPage().finally(()=>setLoading(false))}} style={{width:'100%',minWidth:0}}>{bots.map(item=><option key={item.id} value={item.id}>{item.username ? '@'+item.username : item.display_name || 'ربات تلگرام'}</option>)}</select></label></div>}
        {isSuperAdmin ? <><div className="nav-label">مدیریت سامانه</div><nav>{([{label:'مدیریت کاربران',icon:UserCog},{label:'مدیریت پلن‌ها',icon:ListChecks},{label:'مدیریت لایسنس',icon:ShieldCheck},{label:'ربات مرکزی',icon:RadioTower},{label:'تنظیمات',icon:Settings}] as {label:Page;icon:typeof LayoutDashboard}[]).map(({label,icon:Icon}) => <button key={label} className={active === label ? 'nav-item active' : 'nav-item'} onClick={() => changePage(label)}><Icon size={18}/><span>{label}</span></button>)}</nav></> : <><div className="nav-label">منوی اصلی</div><nav>{nav.map(({label, icon: Icon}) => <button key={label} className={active === label ? 'nav-item active' : 'nav-item'} onClick={() => changePage(label)}><Icon size={18}/><span>{label}</span>{label === 'گفتگوها' && dashboard?.unreadMessages ? <i className="nav-count">{dashboard.unreadMessages}</i> : null}</button>)}</nav><div className="nav-label second">مدیریت</div><nav>{tools.filter(item => item.label !== 'مدیریت کاربران' && item.label !== 'مدیریت لایسنس').map(({label, icon: Icon}) => <button key={label} className={active === label ? 'nav-item active' : 'nav-item'} onClick={() => changePage(label)}><Icon size={18}/><span>{label}</span></button>)}</nav></>}
        <div className="sidebar-bottom">{!isSuperAdmin && <div className="help-card"><div className="help-icon"><CircleHelp size={18}/></div><b>راهنمای شروع</b><p>برای اتصال ربات، از BotFather توکن بگیر و در بخش مدیریت ربات وارد کن.</p><button onClick={() => changePage('مدیریت ربات')}>مدیریت ربات <span>←</span></button></div>}<div className="profile"><div className="profile-avatar">{isSuperAdmin ? 'S' : 'U'}</div><div><b>{isSuperAdmin ? 'مدیر کل سامانه' : 'حساب کاربری'}</b><small>{isSuperAdmin ? 'پنل مدیریت پلتفرم' : 'پنل اختصاصی مشتری'}</small></div><MoreHorizontal size={19}/></div></div>
      </aside>

      <main className="main">
        <header className="topbar"><div className="top-left"><button className="mobile-menu icon-btn" onClick={() => setMobileNav(!mobileNav)}><Command size={19}/></button><div className="breadcrumb">فضای کاری <span>/</span> <b>{active}</b></div></div><div className="top-actions"><div className="searchbox"><Search size={16}/><input placeholder="جستجو..." /></div><button className="icon-btn theme-btn" aria-label="تغییر پوسته" onClick={() => setDark(!dark)}>{dark ? <Sun size={18}/> : <Moon size={18}/>}</button><button className="icon-btn" aria-label="بارگذاری مجدد" onClick={() => { setLoading(true); refreshPage().finally(() => setLoading(false)) }}><RefreshCw size={16}/></button><div className="top-avatar">A</div></div></header>

        <div className="content">
          <div className="page-heading"><div><div className="eyebrow"><span className="pulse"/> {isSuperAdmin ? 'پنل مدیر کل سامانه' : 'پنل مدیریت مشتری'}</div><h1>{title}</h1><p>{pageDescription[active]}</p></div>{active === 'مدیریت کاربران' && isSuperAdmin ? <button className="primary-btn" onClick={onCreateUser}><Plus size={18}/>ایجاد کاربر</button> : active === 'مدیریت پلن‌ها' && isSuperAdmin ? <button className="primary-btn" onClick={() => document.getElementById('new-license-plan')?.scrollIntoView({behavior:'smooth',block:'start'})}><Plus size={18}/>ایجاد پلن</button> : active === 'پاسخ‌های خودکار' ? <button className="primary-btn" onClick={() => document.getElementById('new-rule-trigger')?.focus()}><Plus size={18}/>افزودن پاسخ</button> : !isSuperAdmin && !bot && active !== 'اشتراک و اعتبار' && active !== 'تنظیمات' && active !== 'منوساز' ? <button className="primary-btn" onClick={() => setShowConnect(true)}><Plus size={18}/>اتصال ربات جدید</button> : null}</div>
          {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice('')}><X size={15}/></button></div>}
          {error && <div className="notice error-notice" role="alert">{error}<button onClick={() => setError('')}><X size={15}/></button></div>}
          {loading ? <div className="loading-state"><LoaderCircle className="spin" size={25}/> در حال دریافت اطلاعات...</div> : null}

          {!loading && !isSuperAdmin && legacyBots.length > 0 && <section className="panel page-panel" style={{marginBottom:20}}><div className="panel-heading"><div><h2>ربات‌های قدیمی بدون فضای کاری</h2><p>در صورت تمایل، هر ربات را جداگانه به فضای کاری فعلی متصل کن. این کار داده‌های قبلی را حذف یا جابه‌جا نمی‌کند.</p></div><Bot className="muted-icon"/></div><div style={{display:'grid',gap:10}}>{legacyBots.map(item=><div key={item.id} className="detail-card"><div className="detail-icon"><Bot size={22}/></div><div className="detail-main"><b>{item.display_name || 'ربات تلگرام'}</b><span dir="ltr">@{item.username || '—'}</span><small>{item.status === 'active' ? 'فعال' : item.status}</small></div><button className="outline-btn" disabled={busy} onClick={()=>assignLegacyBot(item.id)}>اتصال به این فضای کاری</button></div>)}</div></section>}

          {!loading && active === 'نمای کلی' && <>
            <section className="stats-grid">
              <div className="stat-card"><div className="stat-top"><span>ربات من</span><span className="stat-icon purple"><Bot size={18}/></span></div><div className="stat-value">{bot?.status === 'active' ? '۱' : '۰'} <small>ربات</small></div><div className="stat-foot">{bot?.username ? '@' + bot.username : 'هنوز رباتی متصل نشده'}</div></div>
              <div className="stat-card"><div className="stat-top"><span>کل بازدیدکنندگان</span><span className="stat-icon blue"><Users size={18}/></span></div><div className="stat-value">{(dashboard?.visitors ?? 0).toLocaleString('fa-IR')} <small>نفر</small></div><div className="stat-foot">کاربران ثبت‌شده در ربات</div></div>
              <div className="stat-card"><div className="stat-top"><span>گفتگوهای باز</span><span className="stat-icon green"><MessageCircle size={18}/></span></div><div className="stat-value">{(dashboard?.openConversations ?? 0).toLocaleString('fa-IR')} <small>گفتگو</small></div><div className="stat-foot">{(dashboard?.unreadMessages ?? 0).toLocaleString('fa-IR')} پیام خوانده‌نشده</div></div>
              <div className="stat-card"><div className="stat-top"><span>وضعیت اشتراک</span><span className="stat-icon amber"><ShieldCheck size={18}/></span></div><div className="stat-value status-value">{dashboard?.subscription.active ? 'فعال' : 'غیرفعال'}</div><div className="stat-foot">{dashboard?.subscription.expiresAt ? 'انقضا: ' + date(dashboard.subscription.expiresAt) : 'برای فعال‌سازی با مدیر تماس بگیر'}</div></div>
            </section>
            <section className="section-grid">
              <div className="panel bot-panel"><div className="panel-heading"><div><h2>ربات من</h2><p>مدیریت اتصال و وضعیت ربات تلگرام</p></div><button className="more-btn" onClick={() => changePage('مدیریت ربات')}><MoreHorizontal size={20}/></button></div>
                {bot ? <div className="bot-summary"><div className="bot-illustration"><Bot size={34}/></div><h3>{bot.display_name || 'ربات تلگرام'}</h3><p dir="ltr">@{bot.username || 'بدون نام کاربری'}</p><span className={bot.status === 'active' ? 'status-pill good' : 'status-pill'}>{bot.status === 'active' ? 'متصل و فعال' : bot.status}</span><button className="outline-btn" onClick={() => changePage('مدیریت ربات')}>مشاهده جزئیات</button></div> :
                <div className="empty-state"><div className="empty-illustration"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="bot-illustration"><Bot size={34}/></div><span className="spark spark-a">✦</span><span className="spark spark-b">✧</span></div><h3>هنوز رباتی متصل نکردی</h3><p>توکن BotFather را وارد کن تا ربات به پنل متصل شود و پیام‌ها ثبت شوند.</p><button className="outline-btn" onClick={() => setShowConnect(true)}><Plus size={17}/> اتصال اولین ربات</button></div>}</div>
              <div className="panel activity-panel"><div className="panel-heading"><div><h2>پاسخ‌های خودکار</h2><p>قوانین فعال پاسخ‌گویی</p></div><Zap size={19} className="muted-icon"/></div><div className="activity-empty"><div className="activity-icon"><Zap size={21}/></div><b>{(dashboard?.activeAutoReplies ?? 0).toLocaleString('fa-IR')} قانون فعال</b><span>برای مدیریت قانون‌ها وارد بخش پاسخ‌های خودکار شو.</span><button className="outline-btn" onClick={() => changePage('پاسخ‌های خودکار')}>مدیریت پاسخ‌ها</button></div><div className="activity-footer"><span className="live-dot"/> اطلاعات از پایگاه داده خوانده می‌شود</div></div>
            </section>
          </>}

          {!loading && active === 'مدیریت ربات' && <section className="panel page-panel"><div className="panel-heading"><div><h2>مدیریت اتصال ربات</h2><p>توکن ربات به‌صورت رمزنگاری‌شده نگهداری می‌شود.</p></div><Bot className="muted-icon"/></div>{bot ? <><div className="detail-card"><div className="detail-icon"><Bot size={27}/></div><div className="detail-main"><b>{bot.display_name || 'ربات تلگرام'}</b><span dir="ltr">@{bot.username || '—'}</span><small>شناسه: {bot.id}</small></div><span className={bot.status === 'active' ? 'status-pill good' : 'status-pill'}>{bot.status === 'active' ? 'فعال' : bot.status}</span><button className="outline-btn" disabled={busy || bot.status !== 'active'} onClick={reconnectBot}><RefreshCw size={15}/> ثبت دوباره وبهوک در Cloudflare Preview</button><button className="danger-btn" disabled={busy || bot.status === 'disabled'} onClick={disableBot}><Power size={15}/> غیرفعال‌سازی</button></div><div className="qr-panel"><div><b>وضعیت اتصال وبهوک تلگرام</b><p>برای تشخیص اینکه پیام‌های /start به کدام نسخه از برنامه می‌رسند، نشانی امن وبهوک را بدون نمایش توکن بررسی کن.</p><button className="outline-btn" disabled={webhookStatusBusy} onClick={loadWebhookStatus}>{webhookStatusBusy ? <LoaderCircle size={15} className="spin"/> : <RadioTower size={15}/>} بررسی وضعیت وبهوک</button></div>{webhookStatus && <div className="qr-result"><b>{webhookStatus.webhook.configured ? 'وبهوک ثبت شده' : 'وبهوک ثبت نشده'}</b><span dir="ltr">{webhookStatus.webhook.host || '—'}</span><span dir="ltr">{webhookStatus.webhook.path || '—'}</span><span>پیام‌های در انتظار: {webhookStatus.webhook.pending_update_count}</span>{webhookStatus.webhook.last_error_message && <small>آخرین خطا: {webhookStatus.webhook.last_error_message}</small>}</div>}</div><div className="qr-panel"><div><b>QR اختصاصی ورود به ربات</b><p>کاربر QR را اسکن می‌کند و پس از باز شدن چت، باید دکمه Start را بزند.</p><button className="outline-btn" disabled={qrBusy || bot.status !== 'active'} onClick={createBotQr}>{qrBusy ? <LoaderCircle size={15} className="spin"/> : <Bot size={15}/>} ساخت QR و لینک دعوت</button></div>{qrImageUrl && <div className="qr-result"><img src={qrImageUrl} alt="QR اختصاصی ربات تلگرام"/><a href={qrDeepLink} target="_blank" rel="noreferrer">باز کردن لینک دعوت</a></div>}</div></> : <div className="empty-inline"><Bot size={30}/><b>هنوز رباتی متصل نیست</b><p>توکن ربات را از BotFather دریافت کن و اتصال را انجام بده.</p><button className="primary-btn" onClick={() => setShowConnect(true)}><Plus size={17}/> اتصال ربات</button></div>}</section>}

          {!loading && active === 'گفتگوها' && <section className="panel page-panel"><div className="panel-heading"><div><h2>صندوق گفتگوها</h2><p>{conversations.length.toLocaleString('fa-IR')} گفتگو</p></div><MessageCircle className="muted-icon"/></div><div className="conversation-layout"><div className="conversation-list">{conversations.length ? conversations.map(item => <button key={item.id} className={selectedConversation === item.id ? 'conversation-item selected' : 'conversation-item'} onClick={() => setSelectedConversation(item.id)}><span className="visitor-avatar">{(item.first_name || item.username || item.contact_name || '؟').slice(0,1)}</span><span className="conversation-meta"><b>{fullName(item)}</b><small><span className="channel-tag">{item.channel === 'instagram' ? 'Instagram' : item.channel === 'bale' ? 'Bale' : 'Telegram'}</span> · {item.last_message || 'بدون متن'}</small><time>{date(item.last_message_at)}</time></span>{item.unread_count > 0 && <i className="unread-pill">{item.unread_count}</i>}</button>) : <div className="empty-inline">هنوز گفتگویی ثبت نشده است.</div>}</div><div className="message-pane">{selectedConversation ? <><div className="conversation-controls"><div className="conversation-control-state"><b>{conversations.find(item => item.id === selectedConversation)?.status === 'closed' ? 'بسته‌شده' : conversations.find(item => item.id === selectedConversation)?.status === 'pending' ? 'در صف اپراتور' : 'گفتگوی باز'}</b><small>{conversations.find(item => item.id === selectedConversation)?.ai_paused ? 'پاسخ خودکار متوقف است' : 'پاسخ خودکار مجاز است'}</small></div>{conversations.find(item => item.id === selectedConversation)?.source === 'canonical' && <div className="conversation-control-actions">{conversations.find(item => item.id === selectedConversation)?.status !== 'closed' && <button type="button" className="outline-btn" disabled={busy} onClick={() => updateConversationState('handoff')}>ارجاع به صف اپراتور</button>}{conversations.find(item => item.id === selectedConversation)?.status === 'pending' && !conversations.find(item => item.id === selectedConversation)?.assigned_to_user_id ? <button type="button" className="outline-btn" disabled={busy} onClick={() => updateConversationState('take')}>دست گرفتن از صف</button> : conversations.find(item => item.id === selectedConversation)?.ai_paused ? <button type="button" className="outline-btn" disabled={busy} onClick={() => updateConversationState('resume_ai')}>فعال‌سازی پاسخ خودکار</button> : <button type="button" className="outline-btn" disabled={busy} onClick={() => updateConversationState('take')}>دست گرفتن گفتگو</button>}{conversations.find(item => item.id === selectedConversation)?.status === 'closed' ? <button type="button" className="outline-btn" disabled={busy} onClick={() => updateConversationState('reopen')}>بازگشایی</button> : <button type="button" className="outline-btn" disabled={busy} onClick={() => updateConversationState('close')}>بستن گفتگو</button>}</div>}</div><div className="message-list">{messages.map(message => <div key={message.id} className={message.direction === 'outbound' ? 'message-bubble outgoing' : 'message-bubble'}><p>{message.text_body || 'پیام غیرمتنی'}</p><time>{date(message.created_at)}</time></div>)}</div><form className="reply-form" onSubmit={sendReply}><input value={reply} onChange={e => setReply(e.target.value)} placeholder="پیامت را بنویس..." maxLength={4096}/><button className="primary-btn" disabled={busy || !reply.trim()}><Send size={16}/> ارسال</button></form></> : <div className="empty-inline"><MessageCircle size={30}/><span>برای مشاهده پیام‌ها یک گفتگو را انتخاب کن.</span></div>}</div></div></section>}

          {!loading && active === 'بازدیدکنندگان' && <section className="panel page-panel"><div className="panel-heading"><div><h2>بازدیدکنندگان</h2><p>{visitors.length.toLocaleString('fa-IR')} نفر اخیر</p></div><Users className="muted-icon"/></div><div className="table-wrap"><table className="data-table"><thead><tr><th>کاربر</th><th>شناسه تلگرام</th><th>زبان</th><th>گفتگوها</th><th>آخرین بازدید</th></tr></thead><tbody>{visitors.map(v => <tr key={v.id}><td>{fullName(v)}</td><td dir="ltr">{v.telegram_user_id}</td><td>{v.language_code || '—'}</td><td>{v.conversations.toLocaleString('fa-IR')}</td><td>{date(v.last_seen_at)}</td></tr>)}</tbody></table>{!visitors.length && <div className="empty-inline">هنوز بازدیدکننده‌ای ثبت نشده است. با ارسال /start به ربات، کاربران اینجا نمایش داده می‌شوند.</div>}</div></section>}

          {!loading && active === 'پاسخ‌های خودکار' && <section className="page-panel"><div className="panel rule-form-panel"><div className="panel-heading"><div><h2>افزودن پاسخ خودکار</h2><p>با تطبیق متن پیام کاربر، پاسخ تعیین‌شده ارسال می‌شود.</p></div><Zap className="muted-icon"/></div><form className="rule-form" onSubmit={addRule}><label>عبارت محرک<input id="new-rule-trigger" value={trigger} onChange={e => setTrigger(e.target.value)} placeholder="مثلاً قیمت" maxLength={200} required/></label><label>نوع تطبیق<select value={matchType} onChange={e => setMatchType(e.target.value)}><option value="contains">شامل عبارت باشد</option><option value="exact">دقیقاً برابر باشد</option><option value="starts_with">با عبارت شروع شود</option></select></label><label className="wide-field">متن پاسخ<textarea value={replyText} onChange={e => setReplyText(e.target.value)} placeholder="متن پاسخی که ربات ارسال می‌کند..." maxLength={4000} rows={3} required/></label><button className="primary-btn" disabled={busy || !trigger.trim() || !replyText.trim()}><Plus size={16}/> ثبت پاسخ</button></form></div><div className="panel rules-list"><div className="panel-heading"><div><h2>قوانین ثبت‌شده</h2><p>{rules.length.toLocaleString('fa-IR')} پاسخ خودکار</p></div></div>{rules.length ? rules.map(rule => <div className="rule-row" key={rule.id}><div className="rule-copy"><b>{rule.trigger_text}</b><p>{rule.reply_text}</p><small>{rule.match_type === 'exact' ? 'تطبیق دقیق' : rule.match_type === 'starts_with' ? 'شروع با عبارت' : 'شامل عبارت'}</small></div><label className="switch-label"><input type="checkbox" checked={rule.is_enabled} onChange={() => toggleRule(rule)}/><span>{rule.is_enabled ? 'فعال' : 'غیرفعال'}</span></label><button className="icon-btn delete-btn" aria-label="حذف قانون" onClick={() => deleteRule(rule.id)}><Trash2 size={16}/></button></div>) : <div className="empty-inline">هنوز پاسخی تعریف نشده است.</div>}</div></section>}

          {!loading && active === 'منوساز' && <section className="page-panel menu-builder">
            <div className="panel rule-form-panel">
              <div className="panel-heading"><div><h2>{menuDraft.id ? 'ویرایش منو' : 'ساخت منو یا زیرمنو'}</h2><p>برای هر دکمه عنوان و نوع محتوای پاسخ را مشخص کن.</p></div><Bot className="muted-icon"/></div>
              <form className="rule-form" onSubmit={saveMenu}>
                <label>عنوان دکمه<input value={menuDraft.title} onChange={e=>setMenuDraft(v=>({...v,title:e.target.value}))} maxLength={120} required placeholder="مثلاً خدمات ما"/></label>
                <label>منوی والد<select value={menuDraft.parentId} onChange={e=>setMenuDraft(v=>({...v,parentId:e.target.value}))}><option value="">منوی اصلی (بدون والد)</option>{menus.filter(m=>m.id!==menuDraft.id).map(m=><option key={m.id} value={m.id}>{m.title}</option>)}</select></label>
                <label>نوع عملکرد دکمه<select value={menuDraft.responseType} onChange={e=>setMenuDraft(v=>({...v,responseType:e.target.value as BotMenu['response_type']}))}><option value="text">ارسال متن</option><option value="photo">ارسال عکس (با آدرس فایل تلگرام)</option><option value="document">ارسال فایل (با آدرس فایل تلگرام)</option><option value="url">بازکردن لینک</option><option value="submenu">نمایش زیرمنو</option></select></label>
                {menuDraft.responseType==='url' ? <label>آدرس لینک امن<input type="url" value={menuDraft.targetUrl} onChange={e=>setMenuDraft(v=>({...v,targetUrl:e.target.value}))} placeholder="https://example.com" required/></label> : null}
                {menuDraft.responseType!=='submenu' && menuDraft.responseType!=='url' && (menuDraft.responseType==='photo' ? <div className="wide-field"><label>تصویر گزینه منو (JPEG، PNG یا WebP؛ حداکثر ۳۰۰ کیلوبایت)<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || !menuDraft.id} onChange={e=>{const file=e.target.files?.[0];if(file && menuDraft.id)void uploadMenuImage(file,'menu',menuDraft.id);e.currentTarget.value=''}}/></label>{!menuDraft.id && <small>ابتدا منو را با نوع متن بساز؛ سپس ویرایش کن، نوع عکس را انتخاب و تصویر را بارگذاری کن.</small>}{menuDraft.responseContent.startsWith('bots/') && <button type="button" className="danger-btn" disabled={busy || !menuDraft.id} onClick={()=>void deleteMenuImage('menu',menuDraft.id)}>حذف تصویر این گزینه</button>}</div> : <label className="wide-field">{menuDraft.responseType==='text'?'متن پاسخ':'آدرس file_id یا URL فایل'}<textarea rows={3} maxLength={4000} value={menuDraft.responseContent} onChange={e=>setMenuDraft(v=>({...v,responseContent:e.target.value}))} required placeholder="محتوای ارسالی به کاربر تلگرام"/></label>)}
                <label className="wide-field">توضیحات اختیاری<input value={menuDraft.description} onChange={e=>setMenuDraft(v=>({...v,description:e.target.value}))} maxLength={1000} placeholder={menuDraft.responseType==='photo'?'متن زیر عکس برای کاربر (کپشن)':'توضیح برای مدیریت داخلی'}/></label>
                <div className="wide-field" style={{display:'flex',gap:10,flexWrap:'wrap'}}><button className="primary-btn" disabled={busy}>{menuDraft.id?'ذخیره تغییرات':'ایجاد منو'}</button>{menuDraft.id?<button type="button" className="outline-btn" onClick={()=>setMenuDraft({id:'',title:'',description:'',parentId:'',responseType:'text',responseContent:'',targetUrl:''})}>انصراف از ویرایش</button>:null}</div>
              </form>
            </div>
            <div className="panel rule-form-panel">
              <div className="panel-heading"><div><h2>شخصی‌سازی ظاهر منو</h2><p>تنظیمات فقط روی همین ربات اعمال می‌شود؛ قالب لوکس و مدرن، پیش‌فرض همه ربات‌هاست.</p></div><Settings className="muted-icon"/></div>
              <form className="rule-form" onSubmit={saveMenuAppearance}>
                <label>قالب ظاهری<select value={menuAppearance.theme} onChange={e=>setMenuAppearance(v=>({...v,theme:e.target.value as MenuAppearance['theme']}))}>
                  <option value="luxury_modern">لوکس و مدرن (پیشنهادی)</option><option value="minimal">مینیمال و ساده</option><option value="vibrant">رنگارنگ و پرانرژی</option>
                </select></label>
                <label>تعداد ستون دکمه‌ها<select value={String(menuAppearance.button_columns)} onChange={e=>setMenuAppearance(v=>({...v,button_columns:Number(e.target.value)}))}>
                  <option value="1">تک‌ستونه</option><option value="2">دوستونه</option><option value="3">سه‌ستونه</option>
                </select></label>
                <label>میزان استفاده از ایموجی<select value={menuAppearance.emoji_mode} onChange={e=>setMenuAppearance(v=>({...v,emoji_mode:e.target.value as MenuAppearance['emoji_mode']}))}>
                  <option value="off">بدون ایموجی</option><option value="subtle">ظریف و محدود</option><option value="expressive">متنوع و پررنگ</option>
                </select></label>
                <label>عنوان خوشامدگویی<input value={menuAppearance.welcome_title} onChange={e=>setMenuAppearance(v=>({...v,welcome_title:e.target.value}))} maxLength={120} required/></label>
                <label className="wide-field">متن خوشامدگویی<textarea rows={3} maxLength={700} value={menuAppearance.welcome_text} onChange={e=>setMenuAppearance(v=>({...v,welcome_text:e.target.value}))} required/></label>
                <div className="wide-field"><label>تصویر بنر (JPEG، PNG یا WebP؛ حداکثر ۳۰۰ کیلوبایت)<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>{const file=e.target.files?.[0];if(file)void uploadMenuImage(file,'banner');e.currentTarget.value=''}}/></label>{menuAppearance.banner_file_id && <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}><small>تصویر بنر ثبت شده است.</small><button type="button" className="danger-btn" disabled={busy} onClick={()=>void deleteMenuImage('banner')}>حذف تصویر بنر</button></div>}</div>
                <div className="wide-field" style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap'}}>
                  <button className="primary-btn" disabled={busy}><ShieldCheck size={16}/> ذخیره ظاهر منو</button>
                  <span style={{fontSize:11,color:'var(--muted)'}}>پیش‌نمایش تلگرام: {menuAppearance.button_columns} ستون · {menuAppearance.emoji_mode==='off'?'بدون ایموجی':menuAppearance.emoji_mode==='subtle'?'ایموجی ظریف':'ایموجی متنوع'}</span>
                </div>
              </form>
            </div>
            <div className="panel page-panel">
              <div className="panel-heading"><div><h2>منوهای ساخته‌شده</h2><p>{menus.length.toLocaleString('fa-IR')} منو و زیرمنو</p></div></div>
              <div className="table-wrap menu-table-desktop"><table className="data-table"><thead><tr><th>عنوان</th><th>والد</th><th>عملکرد</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>
                {menus.map(m=><tr key={m.id}><td>{m.parent_id?'↳ ':''}{m.title}</td><td>{menus.find(p=>p.id===m.parent_id)?.title || 'منوی اصلی'}</td><td>{({text:'متن',photo:'عکس',document:'فایل',url:'لینک',submenu:'زیرمنو'} as Record<string,string>)[m.response_type]}</td><td>{m.is_active?'فعال':'غیرفعال'}</td><td><button className="outline-btn" onClick={()=>setMenuDraft({id:m.id,title:m.title,description:m.description||'',parentId:m.parent_id||'',responseType:m.response_type,responseContent:m.response_content||'',targetUrl:m.target_url||''})}>ویرایش</button> <button className="danger-btn" disabled={busy} onClick={()=>removeMenu(m)}>حذف</button></td></tr>)}
              </tbody></table></div>
              <div className="menu-cards-mobile">{menus.map(m=><article className="menu-mobile-card" key={m.id}>
                <div className="menu-mobile-card-head"><b>{m.parent_id?'↳ ':''}{m.title}</b><span className={m.is_active?'status-pill good':'status-pill'}>{m.is_active?'فعال':'غیرفعال'}</span></div>
                <div className="menu-mobile-meta"><span>والد: {menus.find(p=>p.id===m.parent_id)?.title || 'منوی اصلی'}</span><span>نوع: {({text:'متن',photo:'عکس',document:'فایل',url:'لینک',submenu:'زیرمنو'} as Record<string,string>)[m.response_type]}</span></div>
                <div className="menu-mobile-actions"><button className="outline-btn" onClick={()=>setMenuDraft({id:m.id,title:m.title,description:m.description||'',parentId:m.parent_id||'',responseType:m.response_type,responseContent:m.response_content||'',targetUrl:m.target_url||''})}>ویرایش</button><button className="danger-btn" disabled={busy} onClick={()=>removeMenu(m)}>حذف</button></div>
              </article>)}</div>
              {!menus.length?<div className="empty-inline">هنوز منویی نساخته‌ای. از فرم بالا اولین منو را ایجاد کن.</div>:null}
            </div>
          </section>}

          {!loading && active === 'مدیریت کاربران' && isSuperAdmin && <section className="panel page-panel"><div className="panel-heading"><div><h2>مدیریت اشتراک کاربران</h2><p>برای هر حساب کاربری تاریخ پایان اشتراک را تعیین کن.</p></div><UserCog className="muted-icon"/></div><div className="table-wrap"><table className="data-table"><thead><tr><th>نام</th><th>ایمیل</th><th>نقش</th><th>وضعیت اشتراک</th><th>تاریخ انقضا</th><th>عملیات</th></tr></thead><tbody>{adminUsers.map(user => <tr key={user.id}><td>{user.name}</td><td dir="ltr">{user.email}</td><td>{user.role === 'super_admin' ? 'مدیر کل' : 'کاربر'}</td><td><span className={user.subscription_active ? 'status-pill good' : 'status-pill'}>{user.subscription_active ? 'فعال' : 'غیرفعال'}</span></td><td>{user.role === 'super_admin' ? '—' : <div style={{display:'grid',gap:5,minWidth:145}}><strong style={{fontSize:12}}>{date(user.expires_at)}</strong><input aria-label={'تاریخ انقضای شمسی ' + user.name} type="text" inputMode="numeric" dir="ltr" placeholder="۱۴۰۵/۱۲/۲۹" value={adminExpiry[user.id] || ''} onChange={e => setAdminExpiry(current => ({ ...current, [user.id]: e.target.value.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))) }))}/></div>}</td><td>{user.role !== 'super_admin' && <button className="outline-btn" disabled={busy || !adminExpiry[user.id]} onClick={() => saveExpiry(user.id)}>ذخیره</button>}</td></tr>)}</tbody></table>{!adminUsers.length && <div className="empty-inline">کاربری برای نمایش وجود ندارد.</div>}</div></section>}


          {!loading && active === 'مدیریت پلن‌ها' && isSuperAdmin && <section className="page-panel">
            <div id="new-license-plan" className="panel rule-form-panel">
              <div className="panel-heading"><div><h2>تعریف پلن جدید</h2><p>مدت اعتبار و سقف امکانات هر پلن را تعیین کن.</p></div><ShieldCheck className="muted-icon"/></div>
              <form className="rule-form" onSubmit={createLicensePlan}>
                <label>شناسه پلن انگلیسی<input value={planDraft.code} onChange={e=>setPlanDraft(v=>({...v,code:e.target.value}))} placeholder="starter-1m" pattern="[A-Za-z0-9_-]+" required/></label>
                <label>نام پلن<input value={planDraft.name} onChange={e=>setPlanDraft(v=>({...v,name:e.target.value}))} placeholder="پلن یک‌ماهه" required/></label>
                <label>مدت اعتبار (روز)<input type="number" min="1" max="3650" value={planDraft.durationDays} onChange={e=>setPlanDraft(v=>({...v,durationDays:e.target.value}))} required/></label>
                <label>حداکثر ربات<input type="number" min="1" max="100" value={planDraft.maxBots} onChange={e=>setPlanDraft(v=>({...v,maxBots:e.target.value}))} required/></label>
                <label>حداکثر منو<input type="number" min="0" max="10000" value={planDraft.maxMenus} onChange={e=>setPlanDraft(v=>({...v,maxMenus:e.target.value}))} required/></label>
                <label>سقف بازدیدکننده (خالی = نامحدود)<input type="number" min="0" value={planDraft.maxVisitors} onChange={e=>setPlanDraft(v=>({...v,maxVisitors:e.target.value}))}/></label>
                <label className="wide-field">توضیحات<input value={planDraft.description} onChange={e=>setPlanDraft(v=>({...v,description:e.target.value}))} placeholder="توضیح کوتاه پلن"/></label>
                <div className="wide-field" style={{display:'flex',gap:18,flexWrap:'wrap',alignItems:'center'}}>
                  <b style={{fontSize:11}}>امکانات فعال پلن:</b>
                  <label style={{display:'flex',gap:6,alignItems:'center'}}><input type="checkbox" checked={planDraft.features.conversations} onChange={e=>setPlanDraft(v=>({...v,features:{...v.features,conversations:e.target.checked}}))}/> مدیریت گفتگوها</label>
                  <label style={{display:'flex',gap:6,alignItems:'center'}}><input type="checkbox" checked={planDraft.features.autoReplies} onChange={e=>setPlanDraft(v=>({...v,features:{...v.features,autoReplies:e.target.checked}}))}/> پاسخ خودکار</label>
                  <label style={{display:'flex',gap:6,alignItems:'center'}}><input type="checkbox" checked={planDraft.features.menuBuilder} onChange={e=>setPlanDraft(v=>({...v,features:{...v.features,menuBuilder:e.target.checked}}))}/> منوساز</label>
                </div>
                <button className="primary-btn" disabled={busy}><Plus size={16}/> ایجاد پلن</button>
              </form>
            </div>
            <div className="panel page-panel">
              <div className="panel-heading"><div><h2>پلن‌های تعریف‌شده</h2><p>{licensePlans.length.toLocaleString('fa-IR')} پلن</p></div></div>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>نام پلن</th><th>شناسه</th><th>مدت</th><th>ربات</th><th>منو</th><th>بازدیدکننده</th><th>لایسنس صادرشده</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>
                {licensePlans.map(plan=><tr key={plan.id}><td>{plan.name}</td><td dir="ltr">{plan.code}</td><td>{plan.duration_days} روز</td><td>{plan.max_bots}</td><td>{plan.max_menus}</td><td>{plan.max_visitors ?? 'نامحدود'}</td><td>{plan.issued_count}</td><td><span className={plan.is_active?'status-pill good':'status-pill'}>{plan.is_active?'فعال':'غیرفعال'}</span></td><td><button className="outline-btn" disabled={busy} onClick={async()=>{try{await api('/api/admin/license-plans?id='+plan.id,{method:'PATCH',body:JSON.stringify({isActive:!plan.is_active})});const d=await api<{plans:LicensePlan[]}>('/api/admin/license-plans');setLicensePlans(d.plans)}catch(e){setError(e instanceof Error?e.message:'تغییر وضعیت پلن ناموفق بود.')}}}>{plan.is_active?'غیرفعال‌سازی':'فعال‌سازی'}</button></td></tr>)}
              </tbody></table>{!licensePlans.length && <div className="empty-inline">هنوز پلنی ساخته نشده است.</div>}</div>
            </div>
          </section>}

          {!loading && active === 'ربات مرکزی' && isSuperAdmin && <section className="panel page-panel">
            <div className="panel-heading"><div><h2>ربات مرکزی سامانه</h2><p>توکن ربات‌های تلگرام، بله و روبیکا را از همین‌جا مدیریت کن. توکن‌ها در Neon رمزنگاری می‌شوند و پس از ذخیره قابل مشاهده نیستند.</p></div><RadioTower className="muted-icon"/></div>
            <div className="settings-row"><div><b>نحوه اتصال</b><p>ابتدا توکن را ذخیره و اعتبارسنجی کن؛ سپس وبهوک همان پیام‌رسان را ثبت کن. تغییر توکن، وبهوک قبلی را غیرفعال می‌کند تا دوباره ثبتش کنی.</p></div><ShieldCheck color="#43c99a"/></div>
            {(['telegram','bale','rubika'] as const).map(platform => {
              const integration = centralBots.find(item => item.platform === platform)
              const title = platform === 'telegram' ? 'تلگرام' : platform === 'bale' ? 'بله' : 'روبیکا'
              const isBusy = busy
              return <div key={platform} className="panel page-panel" style={{marginTop:16}}>
                <div className="panel-heading"><div><h2>{title}</h2><p>{integration?.bot?.username ? '@'+integration.bot.username : integration?.configured ? 'توکن ثبت شده' : 'هنوز متصل نشده'}</p></div><span className={integration?.webhookConfigured ? 'status-pill good' : 'status-pill'}>{integration?.webhookConfigured ? 'وبهوک فعال' : integration?.configured ? 'توکن معتبر؛ وبهوک نیازمند ثبت' : 'قطع'}</span></div>
                {integration?.bot && <div className="detail-card"><div className="detail-icon"><Bot size={24}/></div><div className="detail-main"><b>{integration.bot.firstName || title}</b><span dir="ltr">{integration.bot.username ? '@'+integration.bot.username : 'نام کاربری در دسترس نیست'}</span><small>شناسه: {integration.bot.id || '—'}</small></div></div>}
                <label className="wide-field">توکن ربات
                  <input type="password" autoComplete="new-password" value={centralBotTokens[platform] || ''} onChange={event => setCentralBotTokens(current => ({...current,[platform]:event.target.value}))} placeholder={integration?.configured ? 'برای تغییر، توکن جدید را وارد کن' : 'توکن دریافتی از BotFather را وارد کن'} />
                </label>
                <div className="settings-row"><div><b>وضعیت اتصال</b><p>{integration?.status === 'active' ? 'ربات متصل است و وبهوک فعال شده.' : integration?.status === 'connected' ? 'توکن اعتبارسنجی شده؛ وبهوک هنوز ثبت نشده.' : integration?.lastError || 'توکنی برای این پیام‌رسان ثبت نشده است.'}</p></div></div>
                {integration?.lastError && <p className="error-text">{integration.lastError}</p>}
                <div className="form-actions">
                  <button className="primary-btn" disabled={isBusy || !(centralBotTokens[platform] || '').trim()} onClick={async()=>{setBusy(true);setError('');setNotice('');try{await api('/api/admin/management-bots',{method:'PUT',body:JSON.stringify({platform,token:centralBotTokens[platform]})});setCentralBotTokens(current=>({...current,[platform]:''}));const status=await api<{integrations:CentralBotIntegration[]}>('/api/admin/management-bots');setCentralBots(status.integrations);setNotice('توکن '+title+' با موفقیت اعتبارسنجی و ذخیره شد. حالا وبهوک را ثبت کن.')}catch(e){setError(e instanceof Error?e.message:'ذخیره توکن ناموفق بود.')}finally{setBusy(false)}}}><ShieldCheck size={16}/> ذخیره و اعتبارسنجی توکن</button>
                  <button className="outline-btn" disabled={isBusy || !integration?.configured} onClick={async()=>{setBusy(true);setError('');setNotice('');try{await api('/api/admin/management-bots',{method:'POST',body:JSON.stringify({platform})});const status=await api<{integrations:CentralBotIntegration[]}>('/api/admin/management-bots');setCentralBots(status.integrations);setNotice('وبهوک '+title+' با موفقیت ثبت شد.')}catch(e){setError(e instanceof Error?e.message:'ثبت وبهوک ناموفق بود.')}finally{setBusy(false)}}}><RadioTower size={16}/> ثبت وبهوک</button>
                </div>
              </div>
            })}
          </section>}

          {!loading && active === 'مدیریت لایسنس' && isSuperAdmin && <section className="page-panel">
            <div className="panel rule-form-panel">
              <div className="panel-heading"><div><h2>تخصیص لایسنس به مشتری</h2><p>با صدور لایسنس جدید، لایسنس فعال قبلی مشتری خاتمه می‌یابد.</p></div><UserCog className="muted-icon"/></div>
              <form className="rule-form" onSubmit={issueLicense}>
                <label>مشتری<select value={licenseDraft.userId} onChange={e=>setLicenseDraft(v=>({...v,userId:e.target.value}))} required><option value="">انتخاب مشتری</option>{adminUsers.map(user=><option key={user.id} value={user.id}>{user.name} — {user.email}</option>)}</select></label>
                <label>پلن فعال<select value={licenseDraft.planId} onChange={e=>setLicenseDraft(v=>({...v,planId:e.target.value}))} required><option value="">انتخاب پلن</option>{licensePlans.filter(plan=>plan.is_active).map(plan=><option key={plan.id} value={plan.id}>{plan.name} — {plan.duration_days} روز</option>)}</select></label>
                <label className="wide-field">یادداشت (اختیاری)<input value={licenseDraft.notes} onChange={e=>setLicenseDraft(v=>({...v,notes:e.target.value}))} maxLength={1000}/></label>
                <button className="primary-btn" disabled={busy || !licenseDraft.userId || !licenseDraft.planId}><ShieldCheck size={16}/> صدور و تخصیص لایسنس</button>
              </form>
            </div>
            <div className="panel page-panel">
              <div className="panel-heading"><div><h2>لایسنس‌های مشتریان</h2><p>{licenseItems.length.toLocaleString('fa-IR')} لایسنس ثبت‌شده</p></div></div>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>مشتری</th><th>پلن</th><th>وضعیت</th><th>شروع</th><th>انقضا</th><th>عملیات</th></tr></thead><tbody>
                {licenseItems.map(item=><tr key={item.id}><td>{item.user_name || item.user_email || 'مشتری حذف‌شده'}</td><td>{item.plan_name}</td><td><span className={item.status==='active'?'status-pill good':'status-pill'}>{item.status==='active'?'فعال':item.status==='suspended'?'معلق':item.status==='revoked'?'لغوشده':item.status}</span></td><td>{date(item.starts_at)}</td><td>{date(item.expires_at)}</td><td>{item.status==='active'?<><button className="outline-btn" disabled={busy} onClick={()=>setLicenseStatus(item,'suspended')}>تعلیق</button> <button className="danger-btn" disabled={busy} onClick={()=>setLicenseStatus(item,'revoked')}>لغو</button></>:item.status==='suspended'?<button className="outline-btn" disabled={busy} onClick={()=>setLicenseStatus(item,'active')}>فعال‌سازی</button>:null}</td></tr>)}
              </tbody></table>{!licenseItems.length && <div className="empty-inline">هنوز لایسنسی صادر نشده است.</div>}</div>
            </div>
          </section>}

          {!loading && active === 'اشتراک و اعتبار' && <section className="panel page-panel"><div className="panel-heading"><div><h2>اشتراک حساب</h2><p>وضعیت فعلی دسترسی به امکانات ربات</p></div><CalendarClock className="muted-icon"/></div><div className="subscription-card"><div className={dashboard?.subscription.active ? 'subscription-status active' : 'subscription-status'}><ShieldCheck size={26}/><b>{dashboard?.subscription.active ? 'اشتراک فعال است' : 'اشتراک فعال ندارید'}</b></div><p>{dashboard?.subscription.expiresAt ? `تاریخ انقضا: ${date(dashboard.subscription.expiresAt)}` : 'برای فعال‌سازی یا تمدید اشتراک با مدیر سامانه تماس بگیر.'}</p><small>پس از انقضای اشتراک، ربات به پیام‌ها پاسخ نمی‌دهد؛ اطلاعات و گفتگوهای ذخیره‌شده حذف نخواهند شد.</small></div></section>}

          {!loading && active === 'تنظیمات' && <section className="panel page-panel"><div className="panel-heading"><div><h2>تنظیمات پنل و ربات</h2><p>ترجیحات پنل و نحوه دریافت پیام‌های بازدیدکنندگان</p></div><Settings className="muted-icon"/></div><div className="settings-row"><div><b>دریافت پیام بازدیدکنندگان</b><p>با روشن بودن این گزینه، پیام‌های بازدیدکنندگان رباتت به ربات مرکزی ارسال می‌شود و می‌توانی با Reply به آن‌ها پاسخ بدهی.</p></div><button type="button" role="switch" aria-checked={menuAppearance.visitor_messages_enabled} aria-label="دریافت پیام بازدیدکنندگان" className={'visitor-toggle' + (menuAppearance.visitor_messages_enabled ? ' is-on' : '')} disabled={busy || !bot} onClick={() => toggleVisitorMessages(!menuAppearance.visitor_messages_enabled)}><span className="visitor-toggle-thumb"/><span className="visitor-toggle-state">{menuAppearance.visitor_messages_enabled ? 'روشن' : 'خاموش'}</span></button></div><div className="settings-row"><div><b>پوسته پنل</b><p>حالت روشن یا تاریک رابط کاربری</p></div><button className="outline-btn" onClick={() => setDark(!dark)}>{dark ? <Sun size={16}/> : <Moon size={16}/>} تغییر به حالت {dark ? 'روشن' : 'تاریک'}</button></div><div className="settings-row"><div><b>امنیت توکن</b><p>توکن ربات در سمت سرور با AES-256-GCM رمزنگاری می‌شود.</p></div><ShieldCheck color="#43c99a"/></div>
          <div className="settings-row"><div><b>اتصال به ربات مرکزی</b><p>با اتصال حساب پیام‌رسانت، می‌توانی سفارش‌ها و نوبت‌های فضای کاری را از داخل ربات مدیریت کنی.</p></div></div>
          <div className="management-link-grid">
            {(['telegram','bale','rubika'] as const).map(platform => <div className="detail-card" key={platform}>
              <div className="detail-main"><b>{platform==='telegram'?'تلگرام':platform==='bale'?'بله':'روبیکا'}</b><small>کد اتصال یک‌بارمصرف و ۱۰ دقیقه معتبر است.</small></div>
              <button className="outline-btn" type="button" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{const result=await api<{command:string;url:string|null;botUsername:string|null;expiresInSeconds:number}>('/api/management/link-challenge',{method:'POST',body:JSON.stringify({platform})});setManagementLinkCodes(current=>({...current,[platform]:result}))}catch(e){setError(e instanceof Error?e.message:'ساخت کد اتصال ناموفق بود.')}finally{setBusy(false)}}}>ساخت کد اتصال</button>
              {managementLinkCodes[platform] && <div className="link-code-result"><code dir="ltr">{managementLinkCodes[platform]?.command}</code>{managementLinkCodes[platform]?.url && <a href={managementLinkCodes[platform]?.url || undefined} target="_blank" rel="noreferrer">باز کردن ربات تلگرام</a>}<small>{managementLinkCodes[platform]?.botUsername ? 'ربات مقصد: @'+managementLinkCodes[platform]?.botUsername+' — ' : ''}این دستور را فقط در گفتگوی خصوصی ربات همان پیام‌رسان بفرست.</small></div>}
            </div>)}
          </div>
          <div className="instagram-settings">
  <div className="settings-row"><div><b>دستیار هوشمند پاسخ‌گو</b><p>شخصیت و سیاست پاسخ‌گویی را تنظیم کن. پاسخ‌گویی فقط با اسناد فعال فضای کاری انجام می‌شود؛ در نبود منبع کافی، گفتگو به اپراتور ارجاع می‌شود.</p></div><ShieldCheck className="muted-icon"/></div>
  <form className="instagram-connect-form" onSubmit={saveAiSettings}>
    <label className="settings-row">فعال‌سازی دستیار <input type="checkbox" checked={aiSettings.enabled} disabled={!aiPlan.aiEnabled} onChange={e=>setAiSettings(v=>({...v,enabled:e.target.checked}))}/></label>
    {!aiPlan.aiEnabled && <p className="empty-inline">قابلیت پاسخ هوشمند در پلن فعلی فعال نیست.</p>}
    <div className="settings-row"><div><b>محدوده کسب‌وکار مجاز</b><p>دستیار فقط در حوزه‌های انتخاب‌شده اجازه پاسخ دارد.</p></div></div>
    {aiPlan.allowedProfiles.map(profile=><label className="settings-row" key={profile}>{profile==='insurance'?'بیمه':profile==='services'?'خدمات':'فروش محصول'} <input type="checkbox" checked={aiSettings.allowed_profile_types.includes(profile)} onChange={e=>setAiSettings(v=>({...v,allowed_profile_types:e.target.checked?[...v.allowed_profile_types,profile]:v.allowed_profile_types.filter(x=>x!==profile)}))}/></label>)}
    <div className="settings-row"><div><b>موضوعات مجاز برای پاسخ</b><p>فقط اسناد فعال از موضوعات انتخاب‌شده در اختیار مدل قرار می‌گیرند.</p></div></div>
    {[{id:'insurance_product',label:'محصول و پوشش بیمه‌ای'},{id:'service',label:'خدمات'},{id:'faq',label:'پرسش‌های پرتکرار'},{id:'policy',label:'شرایط و ضوابط'},{id:'general',label:'اطلاعات عمومی کسب‌وکار'}].map(topic=><label className="settings-row" key={topic.id}>{topic.label}<input type="checkbox" checked={aiSettings.allowed_topics.includes(topic.id)} onChange={e=>setAiSettings(v=>({...v,allowed_topics:e.target.checked?[...v.allowed_topics,topic.id]:v.allowed_topics.filter(x=>x!==topic.id)}))}/></label>)}
    <label className="settings-row">پاسخ به پرسش قیمت/اطلاعات کاتالوگ فروشگاه <input type="checkbox" checked={aiSettings.catalog_answers_enabled} onChange={e=>setAiSettings(v=>({...v,catalog_answers_enabled:e.target.checked}))}/></label>
    <label className="settings-row">مقایسه قیمت با سایت‌های دیگر <input type="checkbox" checked={aiSettings.price_comparison_enabled} disabled={!aiPlan.priceComparisonEnabled} onChange={e=>setAiSettings(v=>({...v,price_comparison_enabled:e.target.checked}))}/></label>
    {!aiPlan.priceComparisonEnabled && <p className="empty-inline">این قابلیت به پلن یا افزونهٔ مقایسه قیمت نیاز دارد.</p>}
    <div className="settings-row"><div><b>محدودیت مصرف هوش مصنوعی در پلن</b><p>ماهانه: {aiPlan.monthlyAiLimit===null?'بدون سقف عددی':String(aiPlan.monthlyAiLimit)} · روزانه: {aiPlan.dailyAiLimit===null?'پیش‌فرض امن':String(aiPlan.dailyAiLimit)} · در دقیقه: {aiPlan.requestsPerMinute??3}</p><p>حداکثر ورودی: {aiPlan.maxInputCharacters??2000} نویسه · حداکثر پاسخ: {aiPlan.maxOutputCharacters??1200} نویسه</p></div></div>
    <label>رفتار در سؤال خارج از محدوده<select value={aiSettings.out_of_scope_behavior} onChange={e=>setAiSettings(v=>({...v,out_of_scope_behavior:e.target.value}))}><option value="handoff">ارجاع به اپراتور</option><option value="no_reply">عدم پاسخ</option></select></label>
    <label>سرویس مدل<select value={aiSettings.provider} onChange={e=>setAiSettings(v=>({...v,provider:e.target.value}))}><option value="workers_ai">Cloudflare Workers AI</option><option value="openai_compatible">سرویس سازگار با OpenAI (بعداً)</option></select></label>
    <label>شناسه مدل<input value={aiSettings.model} maxLength={160} onChange={e=>setAiSettings(v=>({...v,model:e.target.value}))}/></label>
    <label>دستورالعمل و شخصیت دستیار<textarea rows={5} maxLength={12000} value={aiSettings.system_prompt} onChange={e=>setAiSettings(v=>({...v,system_prompt:e.target.value}))} placeholder="مثلاً: فارسی، محترمانه و شفاف پاسخ بده؛ درباره پوشش بیمه فقط بر اساس اسناد تأییدشده توضیح بده."/></label>
    <label>رفتار در نبود پاسخ مطمئن<select value={aiSettings.fallback_behavior} onChange={e=>setAiSettings(v=>({...v,fallback_behavior:e.target.value}))}><option value="handoff">ارجاع به اپراتور</option><option value="rules_only">فقط پاسخ‌های قانون‌محور</option><option value="no_reply">عدم پاسخ خودکار</option></select></label>
    <label>حداقل اطمینان <input type="number" min="0" max="1" step="0.05" value={aiSettings.confidence_threshold} onChange={e=>setAiSettings(v=>({...v,confidence_threshold:Number(e.target.value)}))}/></label>
    <button className="primary-btn" disabled={busy}>ذخیره تنظیمات دستیار</button>
  </form>
  <div className="settings-row"><div><b>پایگاه دانش فضای کاری</b><p>شرایط بیمه‌نامه، خدمات، محصولات و پرسش‌های پرتکرار را ثبت کن. اسناد جدید ابتدا پیش‌نویس هستند.</p></div></div>
  <form className="instagram-connect-form" onSubmit={addKnowledgeDocument}>
    <label>عنوان سند<input required maxLength={180} value={knowledgeDraft.title} onChange={e=>setKnowledgeDraft(v=>({...v,title:e.target.value}))}/></label>
    <label>نوع سند<select value={knowledgeDraft.document_type} onChange={e=>setKnowledgeDraft(v=>({...v,document_type:e.target.value}))}><option value="insurance_product">محصول/پوشش بیمه‌ای</option><option value="faq">پرسش پرتکرار</option><option value="policy">شرایط و ضوابط</option><option value="service">خدمات</option><option value="general">عمومی</option></select></label>
    <label>متن سند<textarea required rows={6} maxLength={30000} value={knowledgeDraft.content} onChange={e=>setKnowledgeDraft(v=>({...v,content:e.target.value}))}/></label>
    <button className="primary-btn" disabled={busy || !knowledgeDraft.title.trim() || !knowledgeDraft.content.trim()}>ثبت سند دانش</button>
  </form>
  {knowledgeDocs.map(doc=><div className="settings-row" key={doc.id}><div><b>{doc.title}</b><p>{doc.document_type} · {doc.status==='active'?'فعال':'پیش‌نویس'}</p></div><button className="outline-btn" disabled={busy} onClick={()=>toggleKnowledgeDocument(doc)}>{doc.status==='active'?'غیرفعال‌سازی':'فعال‌سازی'}</button></div>)}
  <section className="catalog-studio">
    <div className="catalog-studio-head"><div><span className="catalog-kicker">شروع سریع · کاتالوگ هوشمند</span><h2>کاتالوگ محصولات و خدمات کسب‌وکارت را در چند ثانیه بساز</h2><p>یک الگوی نزدیک به شغلت انتخاب کن؛ نمونه‌ها اضافه می‌شوند و فقط کافی است قیمت و جزئیات واقعی خودت را وارد کنی.</p></div><div className="catalog-studio-orb">✦</div></div>
    <div className="catalog-template-grid">
      {catalogTemplates.filter(template=>workspaces.find(item=>item.id===activeWorkspaceId)?.profile_types?.includes(template.profile)).map(template=><article className="catalog-template-card" key={template.id}>
        <div className="catalog-template-top"><span className="catalog-template-emoji">{template.emoji}</span><span className="catalog-template-count">{template.items.length.toLocaleString('fa-IR')} نمونه</span></div>
        <h3>{template.title}</h3><p>{template.subtitle}</p>
        <button type="button" className="catalog-template-action" disabled={busy} onClick={()=>addCatalogTemplate(template)}>{catalogTemplateBusy?'در حال آماده‌سازی…':'استفاده از قالب'} <span>←</span></button>
      </article>)}
    </div>
    <div className="catalog-hint"><span>✦</span><div><b>بدون قیمت‌سازی خودکار</b><p>قالب‌ها فقط نام و توضیح اولیه دارند؛ قیمت و موجودی ساختگی وارد نمی‌شود. اطلاعات واقعی را خودت تکمیل می‌کنی.</p></div></div>
  </section>
  <div className="catalog-manual-head"><div><h3>افزودن مورد دلخواه</h3><p>اگر قالب آماده مناسب نیست، یک محصول یا خدمت را دستی ثبت کن.</p></div></div>
  <form className="instagram-connect-form catalog-form" onSubmit={addCatalogItem}>
    <div className="catalog-form-main">
      <label>نوع<select value={catalogDraft.item_type} onChange={e=>setCatalogDraft(v=>({...v,item_type:e.target.value as 'product'|'service'}))}><option value="product">محصول</option><option value="service">خدمت</option></select></label>
      <label className="catalog-name-field">نام محصول یا خدمت<input required maxLength={180} value={catalogDraft.name} onChange={e=>setCatalogDraft(v=>({...v,name:e.target.value}))} placeholder="مثلاً بیمه بدنه، تیشرت یا تعمیر کولر"/></label>
      <label>قیمت (واحد خرد ارز)<input type="number" min="0" step="1" value={catalogDraft.price_minor} onChange={e=>setCatalogDraft(v=>({...v,price_minor:e.target.value}))} placeholder="اختیاری"/></label>
      <label>ارز<select value={catalogDraft.currency} onChange={e=>setCatalogDraft(v=>({...v,currency:e.target.value}))}><option value="IRR">ریال (IRR)</option><option value="USD">دلار (USD)</option><option value="EUR">یورو (EUR)</option><option value="TRY">لیر (TRY)</option></select></label>
    </div>
    <details className="catalog-advanced"><summary>جزئیات بیشتر (کد کالا، موجودی، توضیحات و لینک)</summary>
      <div className="catalog-form-advanced">
        <label>کد کالا / SKU<input maxLength={80} value={catalogDraft.sku} onChange={e=>setCatalogDraft(v=>({...v,sku:e.target.value}))}/></label>
        <label>تعداد موجودی<input type="number" min="0" step="1" value={catalogDraft.stock_quantity} onChange={e=>setCatalogDraft(v=>({...v,stock_quantity:e.target.value}))}/></label>
        <label>وضعیت عرضه<select value={catalogDraft.availability_status} onChange={e=>setCatalogDraft(v=>({...v,availability_status:e.target.value}))}><option value="available">موجود / قابل ارائه</option><option value="unavailable">ناموجود</option><option value="preorder">پیش‌سفارش</option><option value="on_request">نیازمند استعلام</option></select></label>
        <label className="catalog-name-field">توضیحات<textarea rows={2} maxLength={8000} value={catalogDraft.description} onChange={e=>setCatalogDraft(v=>({...v,description:e.target.value}))}/></label>
        <label className="catalog-name-field">لینک اطلاعات محصول (اختیاری)<input type="url" value={catalogDraft.public_url} onChange={e=>setCatalogDraft(v=>({...v,public_url:e.target.value}))}/></label>
      </div>
    </details>
    <button className="primary-btn catalog-submit" disabled={busy || !catalogDraft.name.trim()}>افزودن به کاتالوگ</button>
  </form>
  <div className="catalog-list-heading"><div><h3>موارد کاتالوگ</h3><p>{catalogItems.filter(item=>item.is_active).length.toLocaleString('fa-IR')} مورد فعال</p></div></div>
  {aiPlan.priceComparisonEnabled && aiSettings.price_comparison_enabled && <details className="catalog-comparison-advanced"><summary>مقایسه قیمت با منابع بیرونی</summary>
    <p>قیمت‌ها را فقط از منابع مجاز و با لینک مستقیم ثبت کن. مقایسه با محصول هم‌مدل انجام می‌شود و قیمت فروشگاه تو تغییر نمی‌کند.</p>
    <form className="instagram-connect-form" onSubmit={addCompetitorSource}>
      <label>نام منبع<input required maxLength={120} value={competitorSourceDraft.source_name} onChange={e=>setCompetitorSourceDraft(v=>({...v,source_name:e.target.value}))}/></label>
      <label>دامنه منبع<input required placeholder="example.com" value={competitorSourceDraft.domain} onChange={e=>setCompetitorSourceDraft(v=>({...v,domain:e.target.value.toLowerCase()}))}/></label>
      <label>نشانی HTTPS منبع<input required type="url" placeholder="https://example.com" value={competitorSourceDraft.base_url} onChange={e=>setCompetitorSourceDraft(v=>({...v,base_url:e.target.value}))}/></label>
      <button className="primary-btn" disabled={busy || !competitorSourceDraft.source_name.trim()}>ثبت منبع مجاز</button>
    </form>
    {competitorSources.map(source=><div className="settings-row" key={source.id}><div><b>{source.source_name}</b><p>{source.domain} · {source.status==='active'?'فعال':'متوقف'}</p></div></div>)}
    <form className="instagram-connect-form" onSubmit={addCompetitorObservation}>
      <label>محصول کاتالوگ<select required value={competitorObservationDraft.catalog_item_id} onChange={e=>setCompetitorObservationDraft(v=>({...v,catalog_item_id:e.target.value}))}><option value="">انتخاب محصول</option>{catalogItems.filter(item=>item.is_active).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>منبع<select required value={competitorObservationDraft.source_id} onChange={e=>setCompetitorObservationDraft(v=>({...v,source_id:e.target.value}))}><option value="">انتخاب منبع</option>{competitorSources.filter(source=>source.status==='active').map(source=><option key={source.id} value={source.id}>{source.source_name}</option>)}</select></label>
      <label>نام محصول در منبع<input required maxLength={180} value={competitorObservationDraft.external_product_name} onChange={e=>setCompetitorObservationDraft(v=>({...v,external_product_name:e.target.value}))}/></label>
      <label>لینک مستقیم محصول<input required type="url" value={competitorObservationDraft.external_product_url} onChange={e=>setCompetitorObservationDraft(v=>({...v,external_product_url:e.target.value}))}/></label>
      <label>مدل / نسخه / مشخصات تطبیق<input maxLength={180} value={competitorObservationDraft.variant_label} onChange={e=>setCompetitorObservationDraft(v=>({...v,variant_label:e.target.value}))}/></label>
      <label>قیمت مشاهده‌شده (واحد خرد)<input required type="number" min="0" step="1" value={competitorObservationDraft.price_minor} onChange={e=>setCompetitorObservationDraft(v=>({...v,price_minor:e.target.value}))}/></label>
      <label>ارز سه‌حرفی<input required minLength={3} maxLength={3} value={competitorObservationDraft.currency} onChange={e=>setCompetitorObservationDraft(v=>({...v,currency:e.target.value.toUpperCase()}))}/></label>
      <label>اطمینان تطبیق (۰ تا ۱)<input required type="number" min="0" max="1" step="0.05" value={competitorObservationDraft.match_confidence} onChange={e=>setCompetitorObservationDraft(v=>({...v,match_confidence:e.target.value}))}/></label>
      <button className="primary-btn" disabled={busy || !competitorObservationDraft.catalog_item_id || !competitorObservationDraft.source_id}>ثبت قیمت بیرونی</button>
    </form>
    {competitorObservations.map(item=><div className="settings-row" key={item.id}><div><b>{item.catalog_item_name} ← {item.external_product_name}</b><p>{item.source_name} · {Number(item.price_minor).toLocaleString('fa-IR')} {item.currency} · مشاهده: {date(item.observed_at)} · {item.status!=='active'?'بایگانی':new Date(item.expires_at).getTime()<=Date.now()?'منقضی':'فعال'}</p><a href={item.external_product_url} target="_blank" rel="noreferrer">مشاهده منبع</a></div>{item.status==='active'&&<button className="outline-btn" disabled={busy} onClick={()=>archiveCompetitorObservation(item)}>بایگانی</button>}</div>)}
  </details>}
  <div className="catalog-item-grid">{catalogItems.map(item=><article className={'catalog-item-card'+(!item.is_active?' archived':'')} key={item.id}><div className="catalog-item-card-top"><span className="catalog-item-type">{item.item_type==='product'?'محصول':'خدمت'}</span><span className={'catalog-item-status'+(item.is_active?' active':'')}>{item.is_active?'فعال':'بایگانی'}</span></div><b>{item.name}</b><p>{item.description || 'برای این مورد هنوز توضیحی ثبت نشده است.'}</p><div className="catalog-item-price">{item.price_minor===null?<span className="price-missing">قیمت وارد نشده</span>:<strong>{Number(item.price_minor).toLocaleString('fa-IR')} <small>{item.currency}</small></strong>}</div>{item.is_active && <button className="catalog-item-archive" disabled={busy} onClick={()=>archiveCatalogItem(item)}>بایگانی این مورد</button>}</article>)}</div>
  <div className="settings-row"><div><b>اتصال اینستاگرام</b><p>حساب حرفه‌ای اینستاگرام متصل به Facebook Page را با Page Access Token و Meta App Secret وصل کن. دسترسی‌های پیام‌رسانی Meta باید فعال باشند؛ کلیدها در سرور رمزنگاری می‌شوند.</p></div><RadioTower className="muted-icon"/></div>
  <form className="instagram-connect-form" onSubmit={connectInstagram}>
    <label>شناسه حساب Instagram<input value={instagramDraft.instagramAccountId} onChange={e=>setInstagramDraft(v=>({...v,instagramAccountId:e.target.value}))} inputMode="numeric" required placeholder="Instagram account ID"/></label>
    <label>نام نمایشی (اختیاری)<input value={instagramDraft.displayName} onChange={e=>setInstagramDraft(v=>({...v,displayName:e.target.value}))} maxLength={120} placeholder="نام حساب"/></label>
    <label>Page Access Token<input type="password" autoComplete="new-password" value={instagramDraft.pageAccessToken} onChange={e=>setInstagramDraft(v=>({...v,pageAccessToken:e.target.value}))} required placeholder="Meta access token"/></label>
    <label>Meta App Secret<input type="password" autoComplete="new-password" value={instagramDraft.appSecret} onChange={e=>setInstagramDraft(v=>({...v,appSecret:e.target.value}))} required placeholder="Meta app secret"/></label>
    <button className="primary-btn" disabled={busy || !instagramDraft.instagramAccountId.trim() || !instagramDraft.pageAccessToken.trim() || !instagramDraft.appSecret.trim()}><RadioTower size={16}/> اتصال حساب</button>
  </form>
  {instagramAccounts.length > 0 && <div className="instagram-account-list"><b>حساب‌های متصل</b>{instagramAccounts.map(account=><div key={account.id}><span>{account.display_name || account.external_account_id}</span><small dir="ltr">{account.external_account_id} · {account.status}</small></div>)}</div>}
  {instagramWebhookSetup && <div className="instagram-webhook-setup"><b>تنظیم Webhook در Meta Developer Dashboard</b><label>Callback URL<input readOnly value={instagramWebhookSetup.url}/></label><label>Verify Token<input readOnly value={instagramWebhookSetup.verifyToken}/></label><p>{instagramWebhookSetup.note}</p></div>}
</div>{!bot && <div className="empty-inline">برای تنظیم دریافت پیام، ابتدا ربات تلگرامت را متصل کن.</div>}</section>}

          <div className="bottom-note"><ShieldCheck size={17}/><span>اطلاعات ربات‌ها به‌صورت رمزنگاری‌شده نگهداری می‌شوند.</span><span className="note-link">امنیت و حریم خصوصی</span></div>
        </div>
      </main>

      {showConnect && <div className="modal-backdrop" onClick={() => setShowConnect(false)}><div className="modal" onClick={e => e.stopPropagation()}><button className="modal-close" onClick={() => setShowConnect(false)}>×</button><div className="modal-icon"><Bot size={24}/></div><h2>اتصال ربات تلگرام</h2><p>توکن دریافتی از BotFather را وارد کن. ابتدا توکن توسط تلگرام بررسی و سپس webhook امن ثبت می‌شود.</p><form onSubmit={connectBot}><label htmlFor="bot-token">توکن ربات</label><input id="bot-token" type="password" value={token} onChange={e => setToken(e.target.value)} placeholder="توکن ربات تلگرام" autoComplete="off" required/><div className="security-hint"><ShieldCheck size={16}/> توکن فقط روی سرور رمزنگاری و ذخیره می‌شود.</div><button className="primary-btn full" type="submit" disabled={busy || !token.trim()}>{busy ? <LoaderCircle className="spin" size={16}/> : <Send size={16}/>} {busy ? 'در حال اتصال...' : 'اعتبارسنجی و اتصال ربات'}</button></form></div></div>}
    </div>
  )
}
