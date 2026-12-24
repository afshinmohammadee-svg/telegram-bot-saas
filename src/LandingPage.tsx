import {useEffect,useRef,useState} from "react";
import * as THREE from "three";
import {ArrowLeft,ArrowUpLeft,Bot,Check,ChevronLeft,Clock3,MessageCircle,ShieldCheck,Sparkles,Users,Menu,X,Workflow,BarChart3,CalendarDays,Store} from "lucide-react";
import "./LandingPage.css";

function ThreeHeroScene(){
 const host=useRef<HTMLDivElement|null>(null);
 useEffect(()=>{
  const element=host.current;if(!element)return;
  let renderer:THREE.WebGLRenderer;
  try{renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:"low-power"});}catch{return;}
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.65));
  renderer.setSize(element.clientWidth,element.clientHeight);
  renderer.setClearColor(0x000000,0);
  element.appendChild(renderer.domElement);
  const scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(34,element.clientWidth/element.clientHeight,.1,100);
  camera.position.set(0,0,8.5);
  const group=new THREE.Group();scene.add(group);
  const core=new THREE.Mesh(new THREE.IcosahedronGeometry(1.48,5),new THREE.MeshPhysicalMaterial({color:0x42d9ff,metalness:.28,roughness:.19,transmission:.22,thickness:1.2,clearcoat:1,clearcoatRoughness:.1,emissive:0x073a65,emissiveIntensity:.42}));
  group.add(core);
  const wire=new THREE.Mesh(new THREE.IcosahedronGeometry(1.58,2),new THREE.MeshBasicMaterial({color:0x8cecff,wireframe:true,transparent:true,opacity:.18}));group.add(wire);
  const ringMat=new THREE.MeshBasicMaterial({color:0x65dfff,transparent:true,opacity:.7});
  const ring=new THREE.Mesh(new THREE.TorusGeometry(2.12,.012,8,180),ringMat);ring.rotation.set(.95,.28,.18);group.add(ring);
  const ring2=new THREE.Mesh(new THREE.TorusGeometry(2.38,.008,8,180),new THREE.MeshBasicMaterial({color:0x9878ff,transparent:true,opacity:.48}));ring2.rotation.set(1.35,-.52,.62);group.add(ring2);
  const glow=new THREE.PointLight(0x54dfff,26,12);glow.position.set(2.5,2.4,3);scene.add(glow);
  const violet=new THREE.PointLight(0x765bff,19,10);violet.position.set(-3,-1,2);scene.add(violet);
  scene.add(new THREE.AmbientLight(0x9ecfff,1.5));
  const count=750,positions=new Float32Array(count*3);
  for(let i=0;i<count;i++){const radius=2.8+Math.random()*3.8,theta=Math.random()*Math.PI*2,phi=Math.acos(2*Math.random()-1);positions[i*3]=radius*Math.sin(phi)*Math.cos(theta);positions[i*3+1]=radius*Math.sin(phi)*Math.sin(theta);positions[i*3+2]=radius*Math.cos(phi);}
  const particleGeo=new THREE.BufferGeometry();particleGeo.setAttribute("position",new THREE.BufferAttribute(positions,3));
  const particles=new THREE.Points(particleGeo,new THREE.PointsMaterial({color:0x91e8ff,size:.018,transparent:true,opacity:.72,sizeAttenuation:true}));scene.add(particles);
  let pointerX=0,pointerY=0,frame=0,disposed=false,scrollProgress=0;
  const onPointer=(event:PointerEvent)=>{const rect=element.getBoundingClientRect();pointerX=((event.clientX-rect.left)/rect.width-.5)*2;pointerY=((event.clientY-rect.top)/rect.height-.5)*2;};
  const onScroll=()=>{const max=Math.max(1,document.documentElement.scrollHeight-window.innerHeight);scrollProgress=Math.max(0,Math.min(1,window.scrollY/max));};
  onScroll();window.addEventListener("scroll",onScroll,{passive:true});
  element.addEventListener("pointermove",onPointer);
  const resize=()=>{if(!element.clientWidth||!element.clientHeight)return;camera.aspect=element.clientWidth/element.clientHeight;camera.updateProjectionMatrix();renderer.setSize(element.clientWidth,element.clientHeight);};
  const observer=new ResizeObserver(resize);observer.observe(element);
  const reduce=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const animate=()=>{if(disposed)return;frame=requestAnimationFrame(animate);if(!reduce){const p=scrollProgress;group.rotation.y+=(.0028+(p*Math.PI*1.35)-group.rotation.y)*.018;group.rotation.x+=(.0012+(p*.72)-group.rotation.x)*.018;group.rotation.z+=(Math.sin(p*Math.PI*2)*.22-group.rotation.z)*.018;group.scale.setScalar(1+p*.34);ring.rotation.z+=.0015+p*.003;ring2.rotation.y-=.0011+p*.002;particles.rotation.y-=.00025+p*.0008;camera.position.z+=(8.5-p*1.5-camera.position.z)*.018;camera.position.x+=(pointerX*.3+Math.sin(p*Math.PI*2)*.42-camera.position.x)*.018;camera.position.y+=(-pointerY*.22+Math.sin(p*Math.PI)*.34-camera.position.y)*.018;core.material.color.lerp(new THREE.Color(p<.34?0x42d9ff:p<.68?0x8c83ff:0x50e0c0),.035);ringMat.opacity=.7-p*.22;}renderer.render(scene,camera);};
  animate();
  return()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener("scroll",onScroll);element.removeEventListener("pointermove",onPointer);scene.traverse(object=>{if(object instanceof THREE.Mesh||object instanceof THREE.Points){object.geometry.dispose();const material=object.material;if(Array.isArray(material))material.forEach(m=>m.dispose());else material.dispose();}});renderer.dispose();renderer.domElement.remove();};
 },[]);
 return <div className="hira-three-scene" ref={host} aria-hidden="true"><div className="hira-scene-fallback"/></div>;
}

const features=[
 {icon:MessageCircle,title:"صندوق ورودی یکپارچه",text:"گفتگوهای کانال‌های مختلف را یک‌جا ببین، پاسخ بده و پیگیری کن."},
 {icon:Sparkles,title:"دستیار هوشمند کسب‌وکار",text:"پاسخ‌گویی بر پایه اطلاعات واقعی مجموعه؛ با ارجاع امن به اپراتور."},
 {icon:Users,title:"مدیریت مشتریان",text:"تاریخچه ارتباط، یادداشت‌ها و درخواست‌های هر مشتری در یک پرونده."},
 {icon:CalendarDays,title:"رزرو و زمان‌بندی",text:"خدمات، ساعات کاری، ظرفیت و درخواست‌های رزرو را مدیریت کن."},
 {icon:Workflow,title:"اتوماسیون کارها",text:"پیگیری‌ها و کارهای تکراری را منظم کن تا هیچ درخواستی جا نماند."},
 {icon:BarChart3,title:"نمای مدیریتی",text:"وضعیت گفتگوها، مشتریان و عملکرد کسب‌وکار را شفاف ببین."}
];
const industries=[{icon:ShieldCheck,name:"نمایندگی بیمه",desc:"استعلام، تمدید و پیگیری"},{icon:Store,name:"فروشگاه",desc:"محصول، سفارش و پشتیبانی"},{icon:CalendarDays,name:"سالن و کلینیک",desc:"خدمات و نوبت‌دهی"},{icon:Users,name:"خدمات و آموزش",desc:"مشاوره و ثبت درخواست"}];

export default function LandingPage(){
 const [menuOpen,setMenuOpen]=useState(false);
 const [scrolled,setScrolled]=useState(false);
 useEffect(()=>{const onScroll=()=>setScrolled(window.scrollY>24);onScroll();window.addEventListener("scroll",onScroll,{passive:true});return()=>window.removeEventListener("scroll",onScroll)},[]);
 useEffect(()=>{
  const root=document.querySelector(".hira-landing");if(!root)return;
  const selectors=[
   ".hira-hero-copy > *",".hira-hero-visual .hira-float-card",".hira-hero-bottom > *",
   ".hira-section-heading > *",".hira-feature-card",".hira-industry",
   ".hira-how-copy > *",".hira-steps > div",".hira-final-cta > *"
  ];
  const targets=Array.from(root.querySelectorAll<HTMLElement>(selectors.join(",")));
  targets.forEach((node,index)=>{
   node.classList.add("hira-motion-item");
   node.style.setProperty("--hira-motion-delay",`${Math.min(index%6,5)*85}ms`);
  });
  const observer=new IntersectionObserver(entries=>{
   entries.forEach(entry=>{
    if(entry.isIntersecting){
     entry.target.classList.add("is-in-view");
     observer.unobserve(entry.target);
    }
   });
  },{threshold:.14,rootMargin:"0px 0px -7% 0px"});
  targets.forEach(node=>observer.observe(node));
  const heroTargets=root.querySelectorAll<HTMLElement>(".hira-hero-copy > *, .hira-hero-visual .hira-float-card, .hira-hero-bottom > *");
  heroTargets.forEach(node=>node.classList.add("is-in-view"));
  return()=>observer.disconnect();
 },[]);
 const progressRef=useRef<HTMLDivElement|null>(null);
 useEffect(()=>{
  const bar=progressRef.current;if(!bar)return;
  let frame=0;
  const update=()=>{
   cancelAnimationFrame(frame);
   frame=requestAnimationFrame(()=>{
    const max=document.documentElement.scrollHeight-window.innerHeight;
    const progress=max>0?Math.min(1,Math.max(0,window.scrollY/max)):0;
    bar.style.transform=`scaleX(${progress})`;
   });
  };
  update();window.addEventListener("scroll",update,{passive:true});window.addEventListener("resize",update);
  return()=>{cancelAnimationFrame(frame);window.removeEventListener("scroll",update);window.removeEventListener("resize",update)};
 },[]);
 const go=(mode:"login"|"signup"="signup")=>{window.location.href=mode==="signup"?"/login?mode=signup":"/login"};
 return <main className="hira-landing" dir="rtl">\n  <div className="hira-scroll-progress" ref={progressRef} aria-hidden="true"/>
  <header className={"hira-nav"+(scrolled?" is-scrolled":"")}><a className="hira-brand" href="/" aria-label="هیرا همراه"><span className="hira-brand-mark"><Bot size={23}/></span><span><b>هیرا همراه</b><small>مدیریت هوشمند کسب‌وکار</small></span></a>
   <nav className={menuOpen?"is-open":""}><a href="#platform" onClick={()=>setMenuOpen(false)}>امکانات</a><a href="#industries" onClick={()=>setMenuOpen(false)}>برای کسب‌وکارها</a><a href="#how" onClick={()=>setMenuOpen(false)}>نحوه کار</a></nav>
   <div className="hira-nav-actions"><button className="hira-login" onClick={()=>go("login")}>ورود</button><button className="hira-nav-cta" onClick={()=>go("signup")}>شروع رایگان <ArrowUpLeft size={16}/></button></div>
   <button className="hira-menu-toggle" onClick={()=>setMenuOpen(v=>!v)} aria-label={menuOpen?"بستن منو":"باز کردن منو"}>{menuOpen?<X/>:<Menu/>}</button>
  </header>
  <section className="hira-hero">
   <div className="hira-hero-grid"><div className="hira-hero-copy">
    <div className="hira-eyebrow"><span className="hira-live-dot"/> مرکز فرماندهی هوشمند کسب‌وکار شما</div>
    <h1>همه ارتباطات کسب‌وکارت،<br/><em>یک‌جا و هوشمند.</em></h1>
    <p className="hira-hero-lead">از اولین پیام مشتری تا فروش، رزرو و پیگیری؛ هیرا همراه کمک می‌کند ارتباط با مشتری‌ها را ساده‌تر، سریع‌تر و حرفه‌ای‌تر مدیریت کنی.</p>
    <div className="hira-hero-actions"><button className="hira-primary-cta" onClick={()=>go("signup")}>رایگان شروع کن <ArrowLeft size={18}/></button><a className="hira-secondary-cta" href="#platform">امکانات را ببین <ChevronLeft size={17}/></a></div>
    <div className="hira-trust-row"><span><Check size={15}/> راه‌اندازی بدون کدنویسی</span><span><Check size={15}/> مناسب تیم‌های کوچک و بزرگ</span></div>
   </div>
   <div className="hira-hero-visual"><div className="hira-orbit orbit-a"/><div className="hira-orbit orbit-b"/><ThreeHeroScene/>
    <div className="hira-float-card card-inbox"><span className="float-icon cyan"><MessageCircle size={17}/></span><div><b>گفتگوهای مشتریان</b><small>همه کانال‌ها، یک‌جا</small></div><i className="float-live"/></div>
    <div className="hira-float-card card-ai"><span className="float-icon violet"><Sparkles size={17}/></span><div><b>دستیار هوشمند</b><small>پاسخ‌گویی ۲۴ ساعته</small></div><span className="float-check"><Check size={13}/></span></div>
    <div className="hira-float-card card-booking"><span className="float-icon amber"><Clock3 size={17}/></span><div><b>درخواست جدید</b><small>رزرو و پیگیری منظم</small></div><span className="float-number">+۳</span></div>
   </div></div>
   <div className="hira-hero-bottom"><span>یک تجربه یکپارچه برای رشد پایدار</span><div><i/><i/><i/><i/></div><span>از گفتگو تا وفاداری مشتری</span></div>
  </section>
  <section className="hira-platform" id="platform"><div className="hira-section-heading"><span className="hira-section-kicker">یک ابزار، چندین امکان</span><h2>مدیریت کسب‌وکار، <em>بدون پراکندگی</em></h2><p>به‌جای چند ابزار جداگانه، کارهای مهم روزانه را در یک فضای منظم انجام بده.</p></div>
   <div className="hira-feature-grid">{features.map((item,index)=><article className="hira-feature-card" key={item.title}><span className="hira-feature-icon"><item.icon size={21}/></span><small>۰{index+1}</small><h3>{item.title}</h3><p>{item.text}</p><span className="hira-feature-arrow"><ArrowLeft size={16}/></span></article>)}</div>
  </section>
  <section className="hira-industries" id="industries"><div className="hira-industries-inner"><div className="hira-section-heading align-right"><span className="hira-section-kicker">برای مدل‌های مختلف کسب‌وکار</span><h2>با روش کار <em>شما هماهنگ می‌شود</em></h2><p>از ابتدا بر اساس نوع فعالیت، تجربه و راهنمای متناسب دریافت کن.</p></div><div className="hira-industry-grid">{industries.map(item=><div className="hira-industry" key={item.name}><span><item.icon size={20}/></span><div><b>{item.name}</b><small>{item.desc}</small></div><ArrowLeft size={16}/></div>)}</div></div></section>
  <section className="hira-how" id="how"><div className="hira-how-copy"><span className="hira-section-kicker">شروعی ساده و سریع</span><h2>از راه‌اندازی تا<br/><em>مدیریت هوشمند</em></h2><p>بدون درگیری با تنظیمات پیچیده، فضای کاری خودت را بساز و قدم‌به‌قدم امکانات موردنیاز را فعال کن.</p><button className="hira-primary-cta" onClick={()=>go("signup")}>ساخت فضای کاری <ArrowLeft size={18}/></button></div><div className="hira-steps"><div><b>۰۱</b><span><strong>نوع کسب‌وکار را انتخاب کن</strong><small>قالب و امکانات متناسب با فعالیتت</small></span></div><div><b>۰۲</b><span><strong>اطلاعات و خدمات را وارد کن</strong><small>مشخصات، ساعات کاری و فهرست خدمات</small></span></div><div><b>۰۳</b><span><strong>کانال ارتباطی را متصل کن</strong><small>گفتگوها را از یک نقطه مدیریت کن</small></span></div></div></section>
  <section className="hira-final-cta"><div className="hira-cta-glow"/><span className="hira-section-kicker">قدم بعدی، ساده‌تر از چیزی است که فکر می‌کنی</span><h2>برای ارتباط بهتر با مشتری‌ها<br/><em>آماده‌ای؟</em></h2><p>فضای کاری خودت را بساز و مدیریت هوشمند را شروع کن.</p><button className="hira-primary-cta" onClick={()=>go("signup")}>شروع رایگان <ArrowLeft size={18}/></button><small>بدون نیاز به کارت بانکی برای شروع آزمایشی</small></section>
  <footer className="hira-footer"><a className="hira-brand" href="#"><span className="hira-brand-mark"><Bot size={21}/></span><span><b>هیرا همراه</b><small>همراه هوشمند کسب‌وکار شما</small></span></a><span>© هیرا همراه · همه حقوق محفوظ است</span><a href="/login">ورود به پنل <ArrowUpLeft size={14}/></a></footer>
 </main>;
}
