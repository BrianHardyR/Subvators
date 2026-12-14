import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const htmlPath = path.join(root, 'app', 'index.html');
const cssPath = path.join(root, 'app', 'site', 'site.css');
const jsPath = path.join(root, 'app', 'site', 'site.ts');
const vercelPath = path.join(root, 'vercel.json');
const vercelIgnorePath = path.join(root, '.vercelignore');
const contentPath = path.join(root, 'docs', 'WEBSITE_CONTENT.md');
const html = await readFile(htmlPath, 'utf8');
const css = await readFile(cssPath, 'utf8');
const js = await readFile(jsPath, 'utf8');
const contentSource = await readFile(contentPath, 'utf8');
const photosSource = await readFile(path.join(root, 'shared', 'photos.ts'), 'utf8');
const normalizedHtml = html.replace(/\s+/g, ' ');
const normalizedText = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const searchableHtml = normalizedHtml + ' ' + normalizedText;
const searchableSite = searchableHtml + ' ' + css + ' ' + js;

const failures: string[] = [];
const pass: string[] = [];

function requireIncludes(label: string, needle: string) {
  if (searchableHtml.includes(needle)) pass.push(label);
  else failures.push(label + ': missing "' + needle + '"');
}

function requireNotIncludes(label: string, needle: string) {
  if (!searchableHtml.includes(needle)) pass.push(label);
  else failures.push(label + ': forbidden "' + needle + '"');
}

function requireFile(label: string, filePath: string) {
  if (existsSync(path.join(root, filePath))) pass.push(label);
  else failures.push(label + ': missing ' + filePath);
}

function requireSiteIncludes(label: string, needle: string) {
  if (searchableSite.includes(needle)) pass.push(label);
  else failures.push(label + ': missing site token "' + needle + '"');
}

function requireSiteNotIncludes(label: string, needle: string) {
  if (!searchableSite.includes(needle)) pass.push(label);
  else failures.push(label + ': forbidden site token "' + needle + '"');
}

function requireContentIncludes(label: string, needle: string) {
  if (contentSource.includes(needle)) pass.push(label);
  else failures.push(label + ': missing content source token "' + needle + '"');
}

function requireContentNotIncludes(label: string, needle: string) {
  if (!contentSource.includes(needle)) pass.push(label);
  else failures.push(label + ': forbidden content source token "' + needle + '"');
}

function requireCssRuleIncludes(label: string, selector: string, needle: string) {
  const selectorIndex = css.indexOf(selector + ' {');
  const ruleEnd = selectorIndex === -1 ? -1 : css.indexOf('}', selectorIndex);
  const rule = selectorIndex === -1 || ruleEnd === -1 ? '' : css.slice(selectorIndex, ruleEnd + 1);
  if (rule.includes(needle)) pass.push(label);
  else failures.push(label + ': missing "' + needle + '" in ' + selector + ' rule');
}

const heroMarkup = (html.match(/<section class="hero[\s\S]*?<\/section>/)?.[0] || '').replace(/\s+/g, ' ').replace(/<\/?em>/g, '');

function requireHeroIncludes(label: string, needle: string) {
  if (heroMarkup.includes(needle)) pass.push(label);
  else failures.push(label + ': missing hero token "' + needle + '"');
}

function requireHeroNotIncludes(label: string, needle: string) {
  if (!heroMarkup.includes(needle)) pass.push(label);
  else failures.push(label + ': forbidden hero token "' + needle + '"');
}

requireIncludes('first nav label about us', '<a href="#field">About Us</a>');
requireNotIncludes('old first nav field label removed', '<a href="#field">Field</a>');
requireNotIncludes('old first section field mode removed', 'data-section-name="FIELD"');
requireNotIncludes('old initial rail field label removed', '<span class="rail-kicker" data-rail-mode>FIELD</span>');
requireIncludes('hero eyebrow', 'Kenya-based grassroots innovation organisation');
requireHeroIncludes('hero concise headline fixed copy', 'Grassroots innovation made');
requireHeroIncludes('hero headline text', 'Grassroots innovation made visible, credible and fundable.');
requireHeroNotIncludes('old long hero h1 removed', '<h1 id="hero-title">Subvators Hub makes grassroots innovation visible, credible and fundable.</h1>');
requireSiteNotIncludes('hero word fixed ch cursor removed', '--hero-word-ch');
requireSiteNotIncludes('hero word border cursor removed', 'border-right: 0.06em solid currentColor;')
requireNotIncludes('old hero systems headline removed', 'Grassroots systems made fundable.');
requireIncludes('hero lead', 'We strengthen community-rooted organisations so local solutions can become visible, credible, fundable and influential in the systems that shape public health, livelihoods, protection and opportunity.');
requireNotIncludes('old hero lead removed', 'Subvators Hub turns field evidence, local innovators and partner coalitions into fundable health, wealth and Earth systems.');
requireContentIncludes('organisation positioning source', 'Subvators Hub is a Kenya-based catalytic organisation that strengthens community-rooted organisations');
requireIncludes('overview source body', 'Subvators Hub supports locally led organisations that are already close to the challenge.');
requireIncludes('overview to-date body', 'To date, Subvators Hub has supported seven locally led organisations that together reach more than 40 CBO initiatives and growing.');
requireIncludes('core idea', 'visible, credible and fundable');
requireIncludes('proof point orgs', '7 locally led organisations supported');
requireIncludes('proof point cbos', '40+ CBO initiatives reached');
requireIncludes('operating model observe', 'Field evidence and community realities');
requireIncludes('operating model strengthen', 'Institutional development');
requireIncludes('value strategic partnerships', 'Strategic partnership development');
requireIncludes('value institutional strengthening', 'Institutional strengthening');
requireIncludes('value action policy', 'Action-policy research and citizen dialogue');
requireIncludes('value ai secondary', 'AI-enabled systems and advisory');
requireIncludes('hero see partners CTA', 'See partners');
requireIncludes('hero partner with us CTA', 'Partner with us');
requireNotIncludes('old hero partner CTA removed', 'Meet the partners');
requireNotIncludes('old hero concept CTA removed', 'Start a concept');
requireIncludes('systems public label', 'How Subvators works');
requireIncludes('why matters headline', 'Community-rooted actors need stronger routes into influence, funding and reform.');
requireIncludes('why matters bridge sentence', 'Subvators works in this gap by helping local organisations become visible, credible, fundable and influential.');
requireIncludes('value public label', 'How Subvators adds value');
requireIncludes('partner ecosystem label', 'Partner ecosystem');
requireIncludes('partner ecosystem headline', 'Local partners connecting health, livelihoods, protection and Earth-centred resilience.');
requireIncludes('COTRR description', 'works directly with communities and families to strengthen resilience');
requireIncludes('YADEN description', 'equips young people to lead change through civic engagement');
requireIncludes('Spills description', 'distinctive health and wellness dimension');
requireIncludes('My Guardian description', 'digital safety and support platform serving migrant workers');
requireIncludes('Carledorian description', 'BarakaBlend coffee and wider African products');
requireIncludes('COTRR link', 'https://cotrr-africa.org/');
requireIncludes('YADEN link', 'https://www.yadeneastafrica.org/');
requireIncludes('YADEN social link', 'https://www.facebook.com/YADEN-East-Africa-116520675054374/timeline/');
requireNotIncludes('Spills old domain removed (now an unrelated gambling site)', 'href="https://spillsofeden.com');
requireIncludes('Spills Facebook link', 'https://www.facebook.com/stella.njagi.31149');
requireIncludes('INTARCH website link', 'https://marienfaasse.com/intarch/');
requireIncludes('INTARCH LinkedIn link', 'https://www.linkedin.com/in/marien-faasse-60934716/');
requireNotIncludes('pillar tags removed from partner rows', 'class="pillar');
requireIncludes('Spills social link', 'https://www.youtube.com/channel/UC_jd09s57j7VHiOm8cXpUSQ');
requireIncludes('My Guardian link', 'https://services.myguardian.mobi/');
requireIncludes('Carledorian link', 'https://carledorian.com/');
requireIncludes('Swarm Initiative description', 'turns organic waste into wealth while building dignified green livelihoods');
requireIncludes('Swarm Initiative link', 'https://theswarminitiative.com/');
requireIncludes('INTARCH description', 'INTARCH brings architecture, spatial development and education together');
requireIncludes('evidence systems public copy', 'Community dialogue, restorative wellness and food enterprise evidence show how partner work becomes stronger, clearer and more fundable.');
requireIncludes('founder confirmed name', 'Lucy Den Teuling founded Subvators Hub');
requireIncludes('founder role', 'Founder and Lead Visionary, Subvators Hub');
requireIncludes('advisory headline', 'Turn community priorities into fundable partnerships.');
requireNotIncludes('old advisory headline removed', 'Build the concept, prove the case, connect the coalition.');
requireIncludes('contact headline', 'Make grassroots innovation visible, credible and fundable.');
// The parts Studio's web settings fill in on the server (api/_lib/website.ts) keep their markers.
for (const name of ['header-button', 'hero-buttons', 'footer-actions']) {
  requireIncludes('web settings marker ' + name, '<!-- web:' + name + ' -->');
  requireIncludes('web settings end marker ' + name, '<!-- /web:' + name + ' -->');
}
// The homepage's footer is a short call to action again: the form is on its own page, which the buttons lead to.
requireNotIncludes('no contact form on the homepage', '<form');
requireNotIncludes('no contact form block on the homepage', 'web:contact-form');
requireIncludes('header button goes to the contact page', 'class="button button-primary nav-cta" href="/contact?from=header"');
requireIncludes('hero button goes to the contact page', 'class="button button-outline" href="/contact?from=hero-2"');
if (/<footer[^>]*id="contact"[\s\S]*href="\/contact\?from=footer"[\s\S]*<\/footer>/.test(html)) pass.push('footer button goes to the contact page');
else failures.push('footer: expected its button to go to /contact?from=footer');
// The contact page (/contact): part of the website (its look, menu and footer), a real form that posts without
// the script, with its trap field and token, and its own search-engine details.
const contactPath = path.join(root, 'app', 'contact', 'index.html');
const contactHtml = existsSync(contactPath) ? await readFile(contactPath, 'utf8') : '';
function requireContact(label: string, needle: string) {
  if (contactHtml.replace(/\s+/g, ' ').includes(needle)) pass.push(label);
  else failures.push(label + ': missing in app/contact/index.html "' + needle + '"');
}
for (const name of ['header-button', 'contact-intro', 'contact-details', 'contact-form', 'contact-footer']) {
  requireContact('contact page marker ' + name, '<!-- web:' + name + ' -->');
  requireContact('contact page end marker ' + name, '<!-- /web:' + name + ' -->');
}
requireContact('contact form posts to the contact page', '<form class="contact-form" method="post" action="/contact"');
requireContact('contact form trap field', 'name="website" type="text" tabindex="-1"');
requireContact('contact form token field', '<input type="hidden" name="t" value="">');
requireContact('contact form page field', '<input type="hidden" name="page" value="/contact">');
requireContact('contact form consent box', 'name="consent" type="checkbox" value="yes"');
requireContact('contact page canonical', '<link rel="canonical" href="https://subvators.org/contact">');
requireContact('contact page og url', '<meta property="og:url" content="https://subvators.org/contact">');
requireContact('contact page indexable', '<meta name="robots" content="index, follow');
requireContact('contact page site look', '<link rel="stylesheet" href="../site/site.css">');
requireContact('contact page site menu', '<a href="/#field">About Us</a>');
requireContact('contact page site script', '<script type="module" src="../site/site.ts"></script>');
requireContact('contact page form script', '<script type="module" src="../site/contact.ts"></script>');
if (/^[\x00-\x7F]*$/.test(contactHtml)) pass.push('contact html ascii');
else failures.push('contact html ascii: non-ASCII characters found');
const sitemap = existsSync(path.join(root, 'sitemap.xml')) ? await readFile(path.join(root, 'sitemap.xml'), 'utf8') : '';
if (sitemap.includes('<loc>https://subvators.org/contact</loc>')) pass.push('sitemap lists the contact page');
else failures.push('sitemap: missing https://subvators.org/contact');
requireIncludes('site script', '<script type="module" src="./site/site.ts"></script>');
requireNotIncludes('old platform eyebrow', 'Kenya-based grassroots innovation platform');
requireNotIncludes('old platform meta', 'partnership platform for health, wealth and Earth');
requireNotIncludes('old viability headline', 'Building fundable, viable and scalable grassroots innovations');
requireNotIncludes('wireframe partner section label removed', 'Partner ledger');
requireNotIncludes('wireframe partner CTA removed', 'Open partner ledger');
requireNotIncludes('wireframe partner headline removed', 'A numbered ecosystem index, not a card grid.');
requireNotIncludes('wireframe systems label removed', 'Operating layer');
requireNotIncludes('wireframe value label removed', 'What Subvators builds');
requireNotIncludes('workflow platform wording removed', 'workflow tools');
requireNotIncludes('hidden approval placeholder removed', 'Evidence stories pending final approval.');
requireNotIncludes('visual object aria wording removed', 'Subvators ecosystem visual object');

requireNotIncludes('no post assets in live page', 'images/posters/');
requireNotIncludes('hidden draft story title removed', 'Four story objects for the first content pass.');
requireNotIncludes('publishing guardrail copy hidden', 'Publishing guardrails');
requireNotIncludes('draft confirmation copy hidden', 'Confirm event dates, image rights');
requireNotIncludes('royal wording hidden from live page', 'royal-family');
requireNotIncludes('draft story global engagement hidden', 'global engagement');
requireNotIncludes('founder name no longer marked unconfirmed', 'Confirm founder name spelling before publishing');
requireNotIncludes('stories section no longer hidden', '<section class="section stories-section" hidden');
requireNotIncludes('stories section aria hidden removed', 'aria-hidden="true" data-section="04/05" data-section-name="EVIDENCE" aria-labelledby="stories-title"');
requireSiteNotIncludes('old story grid CSS removed', '.story-grid');
requireSiteNotIncludes('old story card CSS removed', '.story-card')
const brandMarkup = html.match(/<a class="brand"[\s\S]*?<\/a>/)?.[0] || '';
if (brandMarkup.includes('src="/img/logo-96.png"')) pass.push('navigation uses full logo');
else failures.push('navigation logo: expected /img/logo-96.png full logo');
const founderMarkup = html.match(/<section class="section founder[\s\S]*?<\/section>/)?.[0] || '';
if (founderMarkup.includes('src="/img/founder-')) pass.push('founder section uses founder image');
else failures.push('founder section image: expected the founder photo');
if (!founderMarkup.includes('logo')) pass.push('founder section no logo placeholder');
else failures.push('founder section image: still uses logo placeholder');


requireIncludes('evidence content headline', 'Evidence. Innovation. Accountability. Real impact.');
requireNotIncludes('evidence stories visible headline removed', 'Proof as field objects.');
requireNotIncludes('evidence stories visible body removed', 'approved event imagery, short labels and movement');
requireNotIncludes('evidence stories left index rows removed', 'Youth dialogue and civic voice');
requireIncludes('evidence stories accessible title', 'Evidence stories image mosaic');
requireIncludes('evidence stories mosaic markup', 'data-story-mosaic');
requireIncludes('evidence content body', 'Subvators uses field evidence, partner activity and practical evidence systems to help local organisations listen, learn and improve.');
requireNotIncludes('wireframe evidence headline removed', 'Proof sits in the layout as objects, not decoration.');
requireNotIncludes('wireframe evidence body removed', "Evidence objects connect the organisation's claims to actual");
requireNotIncludes('internal technology guardrail removed', 'Make technology secondary to mission.');
requireContentIncludes('content source founder confirmed', 'Name confirmed:\nUse Lucy Den Teuling.');
requireContentIncludes('content source current hero lead', 'Lead:\nWe strengthen community-rooted organisations so local solutions can become visible, credible, fundable and influential');
requireContentIncludes('content source current hero CTA primary', 'Primary CTA:\nSee partners');
requireContentIncludes('content source current hero CTA secondary', 'Secondary CTA:\nPartner with us');
requireContentNotIncludes('content source no poster asset paths', 'images/posters/');
requireContentNotIncludes('content source old field nav removed', 'Recommended navigation labels:\n- Field');
requireContentNotIncludes('content source old partner ledger label removed', 'Section label:\nPartner ledger');
requireContentNotIncludes('content source old advisory headline removed', 'Headline:\nBuild the concept, prove the case, connect the coalition.');

if (/images\/posters\//.test(heroMarkup + js)) failures.push('hero partner images: still uses poster assets');
else pass.push('hero partner images use non-poster assets');
if (js.includes('heroPartnerImages') && js.includes('HERO_STEP_MS')) pass.push('hero collage script');
else failures.push('hero collage script: missing partner photo sequence');
for (const caption of ['Royal Spotlight: Yaden&rsquo;s Story', 'Bokoboko Wellness Haven', 'Bokoboko Eco-Healing Resort', 'Nature&rsquo;s Wealth: Herbal Healing', 'Youth Voices Through Performance', "Earth enterprise, wellness - Kenya's 1st Lady", 'Carledorian Coffee: Brewing with a Purpose']) {
  requireIncludes('evidence story caption ' + caption, caption);
}
// Every photo the site names must be in shared/photos.ts, and its original must be in the media library.
const photoIds = new Set([...photosSource.matchAll(/^  "([a-z0-9-]+)": "([^"]+)",$/gm)].map((m) => { requireFile('photo original exists ' + m[1], 'images/' + m[2]); return m[1]; }));
for (const m of [...js.matchAll(/\["([a-z0-9-]+)", "/g)]) {
  if (photoIds.has(m[1] ?? '')) pass.push('hero photo listed ' + m[1]); else failures.push('hero photo not in shared/photos.ts: ' + m[1]);
}
// Images in the page are the build's web copies: /img/<photo id>-<size>.webp or a logo.
for (const src of [...html.matchAll(/(?:src|srcset)="([^"]+)"/g)].flatMap((m) => (m[1] ?? '').split(', ').map((x) => x.split(' ')[0] ?? ''))) {
  if (!src.startsWith('/img/')) continue;
  const id = /^\/img\/(.+)-[sml]\.webp$/.exec(src)?.[1];
  if (id ? photoIds.has(id) : /^\/img\/logo-\d+\.png$/.test(src)) pass.push('image made by the build ' + src);
  else failures.push('image not made by the build: ' + src);
}

if (!existsSync(vercelPath)) {
  failures.push('vercel config: missing vercel.json');
} else {
  const vercel = JSON.parse(await readFile(vercelPath, 'utf8'));
  if (vercel.cleanUrls === true) pass.push('vercel cleanUrls');
  else failures.push('vercel cleanUrls: expected true');
  if (Array.isArray(vercel.headers) && vercel.headers.length >= 2) pass.push('vercel headers');
  else failures.push('vercel headers: expected security and asset cache headers');
}

if (!existsSync(vercelIgnorePath)) {
  failures.push('vercel ignore: missing .vercelignore');
} else {
  const vercelIgnore = await readFile(vercelIgnorePath, 'utf8');
  for (const ignoredPath of ['docs/', 'preview/', 'tools/', 'inspirations/']) {
    if (vercelIgnore.includes(ignoredPath)) pass.push('vercel ignores ' + ignoredPath);
    else failures.push('vercel ignore: missing ' + ignoredPath);
  }
}

const ascii = /^[\x00-\x7F]*$/.test(html);
if (ascii) pass.push('index html ascii');
else failures.push('index html ascii: non-ASCII characters found');

await stat(htmlPath);

if (failures.length > 0) {
  console.error('Site content verification failed:');
  for (const failure of failures) console.error('- ' + failure);
  console.error('Passed checks: ' + pass.length);
  process.exit(1);
}

console.log('Site content verification passed: ' + pass.length + ' checks');
