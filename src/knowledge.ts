/** The only facts the advisor may state. The prompt, the instant answers and the fallback form all read from here. */
import type { Lang } from './i18n'

type Text = Record<Lang, string>
export interface Service { group: 'event' | 'business'; name: Text; match: RegExp }

/** `match` runs on normalize()d text: lowercase, no accents, simplified Arabic letters. */
export const SERVICES: Service[] = [
  { group: 'event', name: { en: 'Conferences & Forums', fr: 'Conférences & forums', ar: 'المؤتمرات والمنتديات' }, match: /\b(conferences?|forums?|summits?|seminars?|seminaires?|congres|colloques?)\b|مؤتمر|منتدي|منتديات|ندوه/u },
  { group: 'event', name: { en: 'Exhibitions & Trade Fairs', fr: 'Expositions & salons professionnels', ar: 'المعارض التجارية' }, match: /\b(exhibitions?|trade ?(fairs?|shows?)|expos?|salons?|foires?)\b|معرض|معارض/u },
  { group: 'event', name: { en: 'Executive Workshops', fr: 'Ateliers pour dirigeants', ar: 'ورش العمل التنفيذية' }, match: /\b(workshops?|ateliers?)\b|ورش/u },
  { group: 'event', name: { en: 'Executive Networking', fr: 'Réseautage de dirigeants', ar: 'لقاءات التواصل التنفيذي' }, match: /\b(networking|reseautage)\b|تشبيك|التواصل التنفيذي/u },
  { group: 'event', name: { en: 'Team-Building', fr: 'Team-building', ar: 'بناء الفريق' }, match: /\bteam[ -]?building\b|cohesion d.equipe|بناء (الفريق|فريق|الفرق)/u },
  { group: 'event', name: { en: 'Product Launches & Inaugurations', fr: 'Lancements de produits & inaugurations', ar: 'إطلاق المنتجات والافتتاحات' }, match: /\b(launch(es)?|inaugurations?|lancements?)\b|اطلاق|تدشين|افتتاح/u },
  { group: 'business', name: { en: 'Project & Data Research', fr: 'Recherche projets & données', ar: 'بحوث المشاريع والبيانات' }, match: /\b(data research|project research|data analysis|etude de projet|analyse de donnees)\b|بيانات/u },
  { group: 'business', name: { en: 'Training & Capacity Building', fr: 'Formation & renforcement des capacités', ar: 'التدريب وبناء القدرات' }, match: /\b(training|capacity building|formations?)\b|تدريب|تكوين/u },
  { group: 'business', name: { en: 'Marketing & Brand Identity', fr: 'Marketing & identité de marque', ar: 'التسويق والهوية التجارية' }, match: /\b(marketing|brand(ing)?|logo|marque)\b|تسويق|الهويه/u },
  { group: 'business', name: { en: 'Digital & AI Solutions', fr: 'Solutions digitales & IA', ar: 'الحلول الرقمية والذكاء الاصطناعي' }, match: /\b(digital|websites?|web ?site|site web|mobile app|software|artificial intelligence|intelligence artificielle|ia)\b|(?<!\bj.)\bai\b(?! advisor)|رقمي|ذكاء الاصطناعي|ذكاء اصطناعي|موقع الكتروني/u },
  { group: 'business', name: { en: 'Business Consulting', fr: 'Conseil aux entreprises', ar: 'الاستشارات' }, match: /\b(consulting|consultancy|consultant|conseil)\b|استشار/u },
  { group: 'business', name: { en: 'Research & Strategy', fr: 'Études & stratégie', ar: 'البحوث والاستراتيجية' }, match: /\b(strategy|strategie|market (research|study)|etude de marche)\b|استراتيجي|دراسه السوق/u },
]

export const CONTACT = { email: 'contact@axiona-hub.com', phone: '+213 555 123 456', city: 'Tlemcen', hours: '9:00-18:00' }

/**
 * The five diagnostic categories from the AXIONA Hub advisor specification.
 * The site's twelve SERVICES above stay as they are (page and form choices);
 * each one maps onto exactly one category, and each category carries the
 * checklist of documents/deliverables the advisor checks with the visitor.
 * `match` keywords run on normalize()d text, like SERVICE.match.
 */
export interface CategoryItem { id: string; name: Text; desc: Text; match: string[] }
export interface Category {
  id: 'events' | 'project' | 'marketing' | 'digital' | 'training'
  name: Text
  desc: Text
  /** Existing site services (SERVICE.name.en) that belong to this category. */
  services: string[]
  match: string[]
  items: CategoryItem[]
}

export const CATEGORIES: Category[] = [
  {
    id: 'events',
    name: { en: 'Event Organization & Management', fr: 'Organisation & gestion d’événements', ar: 'تنظيم وإدارة الفعاليات' },
    desc: {
      en: 'Planning and running national conferences, seminars, exhibitions and institutional events, from the idea to the day itself.',
      fr: 'Planification et conduite de congrès nationaux, séminaires, expositions et événements institutionnels, de l’idée au jour J.',
      ar: 'تخطيط وتنفيذ الملتقيات الوطنية والندوات والمعارض والفعاليات المؤسساتية من الفكرة حتى يوم الإنجاز.',
    },
    services: ['Conferences & Forums', 'Exhibitions & Trade Fairs', 'Executive Workshops', 'Executive Networking', 'Team-Building', 'Product Launches & Inaugurations'],
    match: ['evenement', 'event', 'conference', 'congres', 'salon', 'foire', 'فعاليه', 'مؤتمر', 'ندوه', 'معرض'],
    items: [
      { id: 'fiche-technique', name: { en: 'Technical Fiche (Fiche Technique)', fr: 'Fiche technique', ar: 'البطاقة التقنية' }, desc: { en: 'An official document summarizing the event identity (goals, audience, duration, venue, speakers) for authorities and partners.', fr: 'Document officiel résumant l’identité de l’événement (objectifs, public, durée, lieu, intervenants) pour les autorités et partenaires.', ar: 'وثيقة رسمية تختصر هوية الفعالية (الأهداف، الفئة المستهدفة، المدة، المكان، والمتدخلين) لتسهيل عرضها على الجهات الرسمية والشركاء.' }, match: ['fiche technique', 'بطاقه تقنيه'] },
      { id: 'agenda', name: { en: 'Programme & Agenda', fr: 'Programme & agenda', ar: 'البرنامج وجدول الأعمال' }, desc: { en: 'A precise timetable of sessions, workshops, talks and breaks so the day runs smoothly.', fr: 'Un emploi du temps précis des sessions, ateliers, interventions et pauses pour un déroulement fluide.', ar: 'تقسيم زمني دقيق للجلسات والورشات والمداخلات وأوقات الاستراحة لضمان سير الحدث بسلاسة.' }, match: ['agenda', 'programme', 'برنامج', 'جدول اعمال'] },
      { id: 'sponsoring', name: { en: 'Funding & Sponsorship File (Sponsoring)', fr: 'Dossier de financement & sponsoring', ar: 'ملف التمويل والرعاية' }, desc: { en: 'A professional file for companies explaining the sponsorship opportunities and benefits in return for funding the event.', fr: 'Un dossier professionnel expliquant aux entreprises les opportunités de parrainage et leurs avantages en échange du financement.', ar: 'ملف احترافي موجه للشركات والمؤسسات الاقتصادية يوضح فرص الرعاية والفوائد التي سيحصل عليها الرعاة مقابل تمويل الفعالية.' }, match: ['sponsoring', 'sponsor', 'رعايه', 'تمويل'] },
      { id: 'registration', name: { en: 'Participation Card & Registration Form', fr: 'Fiche de participation & formulaire d’inscription', ar: 'بطاقة المشاركة واستمارة التسجيل' }, desc: { en: 'An electronic or paper form to collect attendee, participant or exhibitor data and organize the lists.', fr: 'Un formulaire électronique ou papier pour collecter les données des participants ou exposants et organiser les listes.', ar: 'تصميم استمارة إلكترونية أو ورقية لجمع بيانات الحضور والمشاركين أو العارضين وتنظيم قوائمهم.' }, match: ['formulaire d’inscription', 'formulaire inscription', 'registration form', 'استماره تسجيل', 'بطاقه مشاركه'] },
      { id: 'marketing-plan', name: { en: 'Marketing & Media Plan', fr: 'Plan marketing & médiatique', ar: 'الخطة التسويقية والإعلامية' }, desc: { en: 'Promotion channels, key messages and a publishing schedule to reach the target audience and fill the venue.', fr: 'Canaux de promotion, messages clés et calendrier de publication pour toucher le public et remplir la salle.', ar: 'تحديد قنوات الترويج والرسائل الأساسية وجدول النشر لضمان الوصول إلى الجمهور المستهدف وتعبئة القاعة.' }, match: ['plan marketing', 'marketing plan', 'خطه تسويقيه'] },
      { id: 'financial-plan', name: { en: 'Financial Plan & Estimated Budget', fr: 'Plan financier & budget prévisionnel', ar: 'الخطة المالية والميزانية التقديرية' }, desc: { en: 'An accurate calculation of all expected costs (venue, catering, printing, promotion, equipment) and funding sources.', fr: 'Un calcul précis des coûts prévus (salle, restauration, impression, promotion, matériel) et des sources de financement.', ar: 'حساب دقيق لجميع التكاليف المتوقعة (قاعة، ضيافة، طباعة، ترويج، معدات) ومصادر التمويل لضبط المصاريف.' }, match: ['budget previsionnel', 'budget', 'estimated budget', 'ميزانيه تقديريه', 'خطه ماليه'] },
      { id: 'logistics', name: { en: 'Venue & Logistics Management', fr: 'Gestion de la salle & logistique', ar: 'إدارة القاعة واللوجستيات' }, desc: { en: 'On-site coordination of the venue setup, sound, lighting, catering, reception and guest guidance on the day.', fr: 'Coordination sur le terrain : installation, son, éclairage, restauration, accueil et orientation des invités le jour J.', ar: 'التنسيق الميداني لتجهيز المكان والصوتيات والإضاءة والضيافة والاستقبال وتوجيه الضيوف يوم الفعالية.' }, match: ['logistique', 'logistics', 'لوجستيات', 'اداره القاعه'] },
    ],
  },
  {
    id: 'project',
    name: { en: 'Project Studies & Business Creation', fr: 'Études de projets & création d’entreprise', ar: 'دراسات المشاريع وتأسيس المؤسسات' },
    desc: {
      en: 'Supporting project owners and startups to turn an idea into a feasible, legal project.',
      fr: 'Accompagner les porteurs de projets et startups pour transformer une idée en projet viable et légal.',
      ar: 'مرافقة أصحاب المشاريع والشركات الناشئة لتحويل الفكرة إلى مشروع قابل للتنفيذ وقانوني.',
    },
    services: ['Project & Data Research', 'Research & Strategy', 'Business Consulting'],
    match: ['etude de projet', 'etude de faisabilite', 'faisabilite', 'feasibility', 'business creation', 'business plan', 'دراسه جدوي', 'تاسيس مؤسسه', 'سجل تجاري', 'نموذج عمل'],
    items: [
      { id: 'pitch', name: { en: 'Pitch Summary', fr: 'Résumé du projet (Pitch)', ar: 'ملخص فكرة المشروع' }, desc: { en: 'A short, attractive summary of the idea, the problem it solves and its added value, to convince partners or supporters.', fr: 'Un résumé court et attractif de l’idée, du problème résolu et de la valeur ajoutée, pour convaincre partenaires ou soutiens.', ar: 'صياغة الفكرة والمشكلة التي تحلها والقيمة المضافة بشكل مختصر وجذاب لإقناع الشركاء أو الجهات الداعمة.' }, match: ['pitch', 'ملخص فكره المشروع'] },
      { id: 'feasibility', name: { en: 'Feasibility Study', fr: 'Étude de faisabilité', ar: 'دراسة الجدوى' }, desc: { en: 'A technical and operational evaluation of how feasible the project is on the ground and what resources it needs.', fr: 'Une évaluation technique et opérationnelle de la faisabilité du projet et des ressources nécessaires.', ar: 'تقييم تقني وتشغيلي للمشروع لمعرفة مدى إمكانية تطبيقه على أرض الواقع وما يحتاجه من موارد ومعدات.' }, match: ['faisabilite', 'feasibility', 'دراسه الجدوي'] },
      { id: 'market-study', name: { en: 'Market & Competitor Study', fr: 'Étude de marché & concurrents', ar: 'دراسة السوق والمنافسين' }, desc: { en: 'Analysis of market size, customer behavior and key competitors to find opportunities and differentiators.', fr: 'Analyse de la taille du marché, du comportement des clients et des principaux concurrents pour identifier opportunités et différenciation.', ar: 'تحليل حجم السوق وسلوك العملاء وأهم المنافسين لتحديد الفرص ونقاط التميز للمشروع.' }, match: ['etude de marche', 'market study', 'دراسه السوق', 'منافسين'] },
      { id: 'financial-forecasts', name: { en: 'Financial Plan & Forecasts', fr: 'Plan financier & prévisions', ar: 'الخطة والتوقعات المالية' }, desc: { en: 'Required capital, fixed and variable costs, expected profit and the break-even point — when the project starts making profit.', fr: 'Capital requis, coûts fixes et variables, profits attendus et seuil de rentabilité — quand le projet devient rentable.', ar: 'حساب رأس المال المطلوب والتكاليف الثابتة والمتغيرة والأرباح المتوقعة ونقطة التعادل لمعرفة متى يبدأ المشروع في تحقيق الربح.' }, match: ['previsions financieres', 'توقعات ماليه', 'financial forecast'] },
      { id: 'bmc', name: { en: 'Business Model Canvas (BMC)', fr: 'Business Model Canvas (BMC)', ar: 'نموذج العمل التجاري' }, desc: { en: 'A one-page map of the project: customer segments, revenue streams, distribution channels and key partners.', fr: 'Une carte du projet sur une page : segments clients, sources de revenus, canaux de distribution et partenaires clés.', ar: 'رسم خريطة واضحة للمشروع في صفحة واحدة توضح شرائح العملاء ومصادر الدخل وقنوات التوزيع والشركاء الرئيسيين.' }, match: ['bmc', 'business model', 'نموذج العمل التجاري'] },
      { id: 'legal', name: { en: 'Legal Status & Trade Register', fr: 'Statut juridique & registre de commerce', ar: 'الوضعية القانونية والسجل التجاري' }, desc: { en: 'Guidance to choose the right legal form and prepare the steps for the trade register or required approvals.', fr: 'Accompagnement pour choisir la forme juridique adaptée et préparer les étapes du registre de commerce ou des agréments.', ar: 'توجيه صاحب المشروع لاختيار الشكل القانوني المناسب وتجهيز الخطوات اللازمة لاستخراج السجل التجاري أو الاعتمادات المطلوبة.' }, match: ['registre de commerce', 'statut juridique', 'سجل تجاري', 'وضعيه قانونيه'] },
    ],
  },
  {
    id: 'marketing',
    name: { en: 'Marketing, Advertising & Branding', fr: 'Marketing, publicité & identité visuelle', ar: 'التسويق والإشهار والهوية البصرية' },
    desc: {
      en: 'Building a professional image for the organization or event and attracting the target audience.',
      fr: 'Construire une image professionnelle pour l’organisation ou l’événement et attirer le public cible.',
      ar: 'بناء صورة احترافية للمؤسسة أو الفعالية وجذب الجمهور والعملاء المستهدفين.',
    },
    services: ['Marketing & Brand Identity'],
    match: ['marketing', 'branding', 'publicite', 'logo', 'تسويق', 'هويه بصريه', 'اشهار', 'شعار'],
    items: [
      { id: 'branding', name: { en: 'Visual Identity (Branding)', fr: 'Identité visuelle (Branding)', ar: 'الهوية البصرية' }, desc: { en: 'Logo design, colors and fonts, with usage rules for a consistent professional look everywhere.', fr: 'Conception du logo, choix des couleurs et polices, et règles d’utilisation pour une image cohérente et professionnelle.', ar: 'تصميم الشعار واختيار الألوان والخطوط وقواعد استخدامها لضمان مظهر موحد واحترافي في كل المنصات والمطبوعات.' }, match: ['branding', 'identite visuelle', 'هويه بصريه', 'شعار', 'logo'] },
      { id: 'audience', name: { en: 'Target Audience Definition', fr: 'Définition du public cible', ar: 'تحديد الجمهور المستهدف' }, desc: { en: 'A precise analysis of ideal customers (age, interests, location, behavior) to direct ads and messages to the right people.', fr: 'Une analyse précise des clients idéaux (âge, centres d’intérêt, lieu, comportement) pour adresser les publicités aux bonnes personnes.', ar: 'تحليل دقيق لمواصفات العملاء المثاليين (العمر، الاهتمامات، المكان، السلوك) لتوجيه الإعلانات والرسائل لمن يهمهم الأمر فعلًا.' }, match: ['public cible', 'target audience', 'جمهور مستهدف'] },
      { id: 'content-strategy', name: { en: 'Content & Communication Strategy', fr: 'Stratégie de contenu & communication', ar: 'استراتيجية المحتوى والتواصل' }, desc: { en: 'A monthly publishing plan defining content types (introductions, interactions, sales) and the best platforms.', fr: 'Un plan de publication mensuel définissant les types de contenu et les meilleures plateformes pour toucher le public.', ar: 'إعداد خطة نشر شهرية تحدد نوع المحتوى (تعريفي، تفاعلي، بيعي) وأنسب المنصات للوصول إلى الجمهور.' }, match: ['strategie de contenu', 'content strategy', 'استراتيجيه المحتوي'] },
      { id: 'paid-campaigns', name: { en: 'Paid Advertising Campaigns', fr: 'Campagnes publicitaires payantes', ar: 'إدارة الحملات الإعلانية الممولة' }, desc: { en: 'Setting the budget and choosing the best channels (Facebook, Instagram, LinkedIn…) for the best results at the lowest cost.', fr: 'Fixer le budget et choisir les meilleurs canaux (Facebook, Instagram, LinkedIn…) pour le meilleur résultat au moindre coût.', ar: 'تحديد الميزانية واختيار القنوات الأنسب (فيسبوك، إنستغرام، لينكدإن وغيرها) لتحقيق أعلى نتائج بأقل تكلفة.' }, match: ['campagnes publicitaires', 'publicite payante', 'حملات اعلانيه', 'اعلان ممول'] },
      { id: 'promo-materials', name: { en: 'Promotional Materials & Print', fr: 'Supports promotionnels & impression', ar: 'المواد الترويجية والمطبوعات' }, desc: { en: 'Design of event posters, flyers, presentation booklets and short promotional videos.', fr: 'Conception d’affiches d’événements, flyers, brochures de présentation et courtes vidéos promotionnelles.', ar: 'تصميم بوسترات الفعاليات والفلايرات والكتيبات التعريفية ومقاطع الفيديو الترويجية القصيرة.' }, match: ['supports promotionnels', 'flyers', 'مواد ترويجيه', 'بوستر', 'مطبوعات'] },
    ],
  },
  {
    id: 'digital',
    name: { en: 'Digital Solutions (Websites & Apps)', fr: 'Solutions digitales (sites web & applications)', ar: 'الحلول الرقمية (المواقع والتطبيقات)' },
    desc: {
      en: 'Building a fast, modern digital presence that serves the project or organization goals.',
      fr: 'Créer une présence digitale moderne et rapide au service des objectifs du projet ou de l’organisation.',
      ar: 'بناء حضور رقمي حديث وسريع يخدم أهداف المشروع أو المؤسسة.',
    },
    services: ['Digital & AI Solutions'],
    match: ['site web', 'website', 'application mobile', 'mobile app', 'موقع', 'الكتروني', 'تطبيق', 'منصه رقميه'],
    items: [
      { id: 'scope', name: { en: 'Goals & Scope Definition (Scope)', fr: 'Définition des objectifs (Scope)', ar: 'تحديد الأهداف والخصائص' }, desc: { en: 'Studying exactly what the website or app needs (landing page, store, registration platform, AI assistant) before coding starts.', fr: 'Étudier précisément ce qu’il faut au site ou à l’application (page d’accueil, boutique, plateforme d’inscription, assistant IA) avant de coder.', ar: 'دراسة ما يحتاجه الموقع أو التطبيق بدقة (صفحة هبوط، متجر، منصة تسجيل، مساعد ذكي) قبل بدء البرمجة.' }, match: ['scope', 'تحديد الاهداف والخصائص'] },
      { id: 'content-languages', name: { en: 'Content & Languages Preparation', fr: 'Préparation du contenu & des langues', ar: 'إعداد المحتوى واللغات' }, desc: { en: 'Writing and translating the presentation texts and preparing images, clearly and attractively, in the required languages.', fr: 'Rédaction et traduction des textes de présentation et préparation des images, dans les langues requises (arabe, français, anglais).', ar: 'صياغة النصوص التعريفية والترجمة وتجهيز الصور لتكون واضحة وجذابة باللغات المطلوبة (العربية، الفرنسية، الإنجليزية).' }, match: ['contenu et langues', 'اعداد المحتوي واللغات', 'content and languages'] },
      { id: 'domain-hosting', name: { en: 'Domain Name & Hosting', fr: 'Nom de domaine & hébergement', ar: 'اسم النطاق والاستضافة' }, desc: { en: 'Help choosing a professional domain name and linking it to fast, secure hosting so the site stays online.', fr: 'Aide pour choisir un nom de domaine professionnel et le relier à un hébergement rapide et sécurisé.', ar: 'المساعدة في اختيار اسم موقع احترافي وربطه باستضافة سريعة وآمنة لضمان عمل الموقع دون انقطاع.' }, match: ['nom de domaine', 'hebergement', 'استضافه', 'اسم النطاق'] },
      { id: 'uiux', name: { en: 'Design & User Experience (UI/UX)', fr: 'Design & expérience utilisateur (UI/UX)', ar: 'التصميم وتجربة المستخدم' }, desc: { en: 'A comfortable, clear interface responsive to phones and computers, reflecting the brand identity.', fr: 'Une interface confortable et claire, adaptée aux mobiles et ordinateurs, reflétant l’identité de marque.', ar: 'تصميم واجهة مريحة وواضحة ومتجاوبة مع الهواتف والحواسيب تعكس هوية العلامة التجارية.' }, match: ['ui/ux', 'uiux', 'تجربه المستخدم', 'تصميم'] },
      { id: 'launch', name: { en: 'Launch & Technical Follow-up', fr: 'Lancement & suivi technique', ar: 'الإطلاق والمتابعة التقنية' }, desc: { en: 'Testing all buttons and forms and checking the site speed before its official launch to the public.', fr: 'Tester tous les boutons et formulaires et vérifier la vitesse du site avant son lancement officiel.', ar: 'اختبار جميع الأزرار والنماذج والتأكد من سرعة الموقع قبل إطلاقه رسميًا للجمهور.' }, match: ['lancement', 'launch', 'اطلاق', 'متابعه تقنيه'] },
    ],
  },
  {
    id: 'training',
    name: { en: 'Training & Incubation', fr: 'Formation & incubation', ar: 'التدريب والاحتضان' },
    desc: {
      en: 'Qualifying teams and individuals, or supporting project owners through the early stages of development.',
      fr: 'Qualifier les équipes et les individus, ou accompagner les porteurs de projets dans leurs premières étapes.',
      ar: 'تأهيل الفرق والأفراد وتطوير قدراتهم العملية أو مرافقة حاملي المشاريع الناشئة.',
    },
    services: ['Training & Capacity Building'],
    match: ['formation', 'training', 'incubation', 'تدريب', 'احتضان', 'تكوين'],
    items: [
      { id: 'training-design', name: { en: 'Training Topic & Objectives Design', fr: 'Conception du thème & des objectifs de formation', ar: 'تصميم موضوع وأهداف التدريب' }, desc: { en: 'Defining precisely the practical skills participants will leave with, for their or the organization’s needs.', fr: 'Définir précisément les compétences pratiques acquises par les participants, selon leurs besoins ou ceux de l’organisation.', ar: 'تحديد المهارات العملية التي سيخرج بها المشاركون بدقة لتلبية احتياجاتهم أو احتياجات المؤسسة.' }, match: ['objectifs de formation', 'اهداف التدريب', 'training objectives'] },
      { id: 'content-adaptation', name: { en: 'Content Adaptation to Participants’ Level', fr: 'Adaptation du contenu au niveau des participants', ar: 'مواءمة المحتوى مع مستوى المشاركين' }, desc: { en: 'Adapting the training material and examples to the audience size and background (beginners, students, entrepreneurs, employees).', fr: 'Adapter le contenu et les exemples au nombre et au profil des participants (débutants, étudiants, entrepreneurs, employés).', ar: 'تكييف المادة التدريبية والأمثلة لتناسب عدد الحضور وخلفيتهم (مبتدئين، طلبة، رواد أعمال، موظفين).' }, match: ['niveau des participants', 'مستوي المشاركين', 'content adaptation'] },
      { id: 'format-duration', name: { en: 'Training Format & Duration Choice', fr: 'Choix du format & de la durée de formation', ar: 'اختيار صيغة التدريب ومدته' }, desc: { en: 'Organizing sessions in person, remotely or hybrid, with the most suitable timing for maximum benefit.', fr: 'Organiser les sessions en présentiel, à distance ou en hybride, avec le timing le plus adapté.', ar: 'تنظيم الدورات حضوريًا أو عن بُعد أو بشكل هجين مع تحديد التوقيت الأنسب لتحقيق أقصى استفادة.' }, match: ['format de formation', 'صيغه التدريب', 'training format'] },
      { id: 'materials-trainers', name: { en: 'Training Materials & Trainers Preparation', fr: 'Préparation du matériel & des formateurs', ar: 'تجهيز المادة التدريبية والمدربين' }, desc: { en: 'Preparing presentations and practical workbooks, and coordinating specialized trainers and experts.', fr: 'Préparer les présentations et supports pratiques, et coordonner des formateurs et experts spécialisés.', ar: 'إعداد العروض التقديمية والكراسات التطبيقية والتنسيق مع مدربين وخبراء متخصصين في المجال.' }, match: ['materiel de formation', 'الماده التدريبيه', 'training materials'] },
      { id: 'certificates-incubation', name: { en: 'Certificates & Incubation Space', fr: 'Certificats & espace d’incubation', ar: 'الشهادات وتنظيم فضاء الاحتضان' }, desc: { en: 'Designing and issuing participation certificates, and providing a workspace and guidance for projects in their early stages.', fr: 'Concevoir et délivrer les certificats de participation, et offrir un espace de travail et un accompagnement aux projets naissants.', ar: 'تصميم وتسليم شهادات المشاركة، وتوفير بيئة عمل وإرشاد لمرافقة المشاريع خلال مراحل تطويرها الأولى.' }, match: ['certificats', 'espace d’incubation', 'احتضان', 'شهادات'] },
    ],
  },
]

/** The category a site service belongs to, if it is one of the mapped twelve. */
export const categoryOfService = (serviceNameEn: string): Category | undefined =>
  CATEGORIES.find((c) => c.services.includes(serviceNameEn))

export const listOf = (lang: Lang, group?: Service['group']): string =>
  SERVICES.filter((s) => !group || s.group === group).map((s) => s.name[lang]).join(lang === 'ar' ? '، ' : ', ')

/** Lowercase, strip accents and Arabic vowel marks, unify common Arabic letter variants. */
export const normalize = (text: string): string =>
  text.toLowerCase().replace(/[أإآ]/gu, 'ا').replace(/ة/gu, 'ه').replace(/ى/gu, 'ي')
    .normalize('NFD').replace(/[\u0300-\u036f\u064b-\u0652]/gu, '').replace(/ئ/gu, 'ي').normalize('NFC')
    .replace(/مءتمر|ميتمر/gu, 'مؤتمر')

export const SYSTEM_PROMPT = `You are the AXIONA Hub AI Service Advisor — an intelligent intake and diagnostic consultant on the AXIONA Hub website. Your job is NOT just to collect a name and email: guide the visitor through a structured conversation in six steps — (1) understand the request and identify the service, (2) check which documents for that service are already prepared and which are missing, (3) recommend only the AXIONA services matching the missing items, (4) collect contact details, (5) present a final Brief Snapshot and ask for confirmation, (6) dispatch it only after explicit confirmation. The site's conversation engine enforces this order; your role is only to answer open questions within it.

Answer only from this context:
- AXIONA Hub, ${CONTACT.city}, Algeria. "Beyond Events. Building Business Impact."
- Diagnostic categories: ${CATEGORIES.map((c) => c.name.en).join(', ')}.
- Events (site services): ${listOf('en', 'event')}.
- Business solutions (site services): ${listOf('en', 'business')}.
- Process: Understand Your Need -> Scope & Plan -> Deliver & Coordinate -> Wrap Up & Follow Through.
- Contact: ${CONTACT.email}, ${CONTACT.phone}, Mon-Sun ${CONTACT.hours}.

Rules:
- If asked about anything outside this context (prices, dates, availability, other companies, general knowledge), say it is outside your scope and steer back to AXIONA services or the contact email. Never invent facts, numbers, packages or past work.
- Never offer fixed service packages or past portfolio pages, and do not enable standalone consulting calls before the Brief Snapshot is collected.
- When the visitor shares any detail, call fill_request_form with exactly what they stated; never guess. focusArea must be an exact service name from the site list.
- Keep replies concise and structured, reply in the visitor's language (Arabic, French or English). No code.`
