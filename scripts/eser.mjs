// kolpo. eser aracı
//   node scripts/eser.mjs ekle <dosya.txt> [--yeni-yazar]   eseri siteye ekler
//   node scripts/eser.mjs kontrol <adres> <slug...>         sayfadaki metni kayıtla karşılaştırır
//   node scripts/eser.mjs yayinla "<commit mesajı>"         test eder, önizler, canlıya alır
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT = join(ROOT, "src/data/content.ts");
const HOME = join(ROOT, "src/data/home-entries.ts");
const SITE = "https://kolpomag.com";
const REPO = "kolpomag/kolpo";
const PROJECT = "kolpo";
const TYPES = ["şiir", "yazı", "çeviri"];

const fail = (message) => {
  console.error(`HATA: ${message}`);
  process.exit(1);
};
const run = (command, args) =>
  execFileSync(command, args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let loads = 0;
async function load(content = CONTENT, home = HOME) {
  const version = `?v=${Date.now()}-${loads++}`;
  const { poems } = await import(`${content}${version}`);
  const { homeEntries } = await import(`${home}${version}`);
  return { poems, homeEntries };
}

// Yayındaki (origin/main) kayıtlar
async function loadPublished() {
  const folder = mkdtempSync(join(tmpdir(), "kolpo-"));
  try {
    const [content, home] = [CONTENT, HOME].map((file, index) => {
      const copy = join(folder, `${index}.ts`);
      writeFileSync(copy, run("git", ["show", `origin/main:${file.slice(ROOT.length).replace(/^\/+/, "")}`]));
      return copy;
    });
    return await load(content, home);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export function slugify(text) {
  const map = { ı: "i", ğ: "g", ü: "u", ş: "s", ö: "o", ç: "c" };
  return text
    .toLocaleLowerCase("tr")
    .replace(/[ığüşöç]/g, (letter) => map[letter])
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’"“”]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parse(path) {
  const raw = readFileSync(path, "utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").normalize("NFC");
  const cut = raw.indexOf("\n---\n");
  if (cut < 0) fail("Künye ile metin arasında tek başına --- satırı olmalı.");

  const meta = {};
  for (const line of raw.slice(0, cut).split("\n").filter((item) => item.trim())) {
    const match = line.match(/^(başlık|yazar|tür|kaynak|slug):\s*(.+?)\s*$/);
    if (!match) fail(`Künyede anlaşılmayan satır: ${line}`);
    meta[match[1]] = match[2];
  }
  for (const key of ["başlık", "yazar", "tür"]) if (!meta[key]) fail(`Künyede "${key}" eksik.`);
  if (!TYPES.includes(meta["tür"])) fail(`Tür şunlardan biri olmalı: ${TYPES.join(", ")}.`);
  if (meta["tür"] === "çeviri" && !meta.kaynak) fail('Çeviri için "kaynak" (asıl yazar) gerekli.');
  if (meta["tür"] !== "çeviri" && meta.kaynak) fail('"kaynak" yalnızca çeviriler içindir.');
  if (meta.yazar.includes("&")) fail("Çok yazarlı eserler elle eklenmeli.");

  // Boş satır yeni bölüm başlatır, satır sonu boşlukları atılır.
  const stanzas = raw
    .slice(cut + 5)
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/^\n+|\n+$/g, "")
    .split(/\n{2,}/);
  if (!stanzas[0]) fail("Metin boş.");
  // Site düz bölümlerde bu boşlukları göstermez; sessizce kaybolmasın.
  const spaced = stanzas.join("\n").split("\n").find((line) => /^\s|\s{2,}|\t/.test(line));
  if (spaced) fail(`Girintili ya da geniş boşluklu satır elle düzenlenmeli (stanza-html): "${spaced}"`);
  return { meta, stanzas };
}

function insert(source, marker, block) {
  if (source.split(marker).length !== 2) fail(`Dosyada beklenen satır bulunamadı: ${marker.trim()}`);
  return source.replace(marker, () => marker + block);
}

async function ekle(path, flags) {
  if (!path) fail("Eser dosyasını ver.");
  const { meta, stanzas } = parse(path);
  const before = await load();
  const slug = meta.slug ?? slugify(meta["başlık"]);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) fail(`Geçersiz adres: "${slug}". Künyeye slug ekle.`);
  if (/^\d+$/.test(slug)) fail("Yalnızca rakamdan oluşan adres sıralamayı bozar. Künyeye slug ekle.");
  if (Object.hasOwn(before.poems, slug)) fail(`Bu adres zaten var: ${slug}`);

  const authors = new Map();
  for (const poem of Object.values(before.poems)) for (const author of poem.authors) authors.set(author.name, author.href);
  const isNew = !authors.has(meta.yazar);
  if (isNew && !flags.includes("--yeni-yazar")) {
    fail(`"${meta.yazar}" kayıtlı değil. Yeni yazarsa --yeni-yazar ekle. Kayıtlılar: ${[...authors.keys()].join(", ")}`);
  }
  const authorHref = authors.get(meta.yazar) ?? `/yazar/${slugify(meta.yazar)}`;
  if (isNew && [...authors.values()].includes(authorHref)) fail(`Yazar adresi başka bir yazarda: ${authorHref}`);

  const type = meta["tür"];
  const poem = {
    title: meta["başlık"],
    label: meta.kaynak ? `çeviri - ${meta.kaynak}` : type,
    authors: [{ name: meta.yazar, href: authorHref }],
    body: stanzas.map((text) => ({ kind: "stanza", text })),
  };
  const entry = {
    title: poem.title,
    href: `/${type === "yazı" ? "yazi" : "siir"}/${slug}`,
    author: meta.yazar,
    authorHref,
    type,
    ...(meta.kaynak ? { sourceAuthor: meta.kaynak } : {}),
    // Ana sayfadaki sağa sola kayan dizilim sürsün.
    className: before.homeEntries[0]?.className === "entry entry-b" ? "entry entry-a" : "entry entry-b",
    multiline: poem.title.length > 28,
  };

  const oldContent = readFileSync(CONTENT, "utf8");
  const oldHome = readFileSync(HOME, "utf8");
  const indent = (value) => JSON.stringify(value, null, 2).replace(/\n/g, "\n  ");
  const newContent = insert(oldContent, "export const poems: Record<string, Poem> = {\n", `  ${JSON.stringify(slug)}: ${indent(poem)},\n`);
  const newHome = insert(oldHome, "export const homeEntries: HomeEntry[] = [\n", `  ${indent(entry)},\n`);

  try {
    writeFileSync(CONTENT, newContent);
    writeFileSync(HOME, newHome);
    const after = await load();
    const { [slug]: saved, ...rest } = after.poems;
    if (JSON.stringify(saved) !== JSON.stringify(poem)) throw new Error("kaydedilen eser girilenle aynı değil");
    if (JSON.stringify(rest) !== JSON.stringify(before.poems)) throw new Error("diğer eserler değişti");
    if (JSON.stringify(after.homeEntries.slice(1)) !== JSON.stringify(before.homeEntries)) throw new Error("ana sayfa sırası değişti");
  } catch (error) {
    writeFileSync(CONTENT, oldContent);
    writeFileSync(HOME, oldHome);
    fail(`${error.message}; değişiklik geri alındı.`);
  }
  console.log(`Eklendi: ${poem.title} (${meta.yazar}, ${poem.label})`);
  console.log(`Adres: ${entry.href}`);
  console.log(`Bölüm: ${stanzas.length}, satır: ${stanzas.join("\n").split("\n").length}${isNew ? ", yeni yazar" : ""}`);
}

function decode(html) {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0" };
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<br\s*\/?>|<\/(?:div|p|h[1-6])>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
      hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : named[name] ?? all
    );
}

async function kontrol(base, slugs) {
  if (!base || !slugs.length) fail("Adres ve en az bir slug ver.");
  const { poems, homeEntries } = await load();
  const get = async (path) => {
    const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(20000) });
    return { status: response.status, type: response.headers.get("content-type") ?? "", text: await response.text() };
  };
  const problems = [];
  for (const slug of slugs) {
    const poem = poems[slug];
    const entry = homeEntries.find((item) => item.href.endsWith(`/${slug}`));
    if (!poem || !entry) {
      problems.push(`${slug}: kayıt yok`);
      continue;
    }
    const [page, card, author, map] = await Promise.all([
      get(entry.href),
      get(`/og/${slug}`),
      get(poem.authors[0].href),
      get("/sitemap.xml"),
    ]);
    const text = decode(page.text.replace(/<(script|style)[\s\S]*?<\/\1>/g, ""));
    if (page.status !== 200) problems.push(`${slug}: sayfa ${page.status}`);
    if (entry.title !== poem.title) problems.push(`${slug}: ana sayfa başlığı farklı`);
    if (!text.includes(poem.title)) problems.push(`${slug}: başlık görünmüyor`);
    poem.body.forEach((block, index) => {
      if (block.kind === "stanza" && !text.includes(block.text)) problems.push(`${slug}: ${index + 1}. bölüm birebir görünmüyor`);
    });
    if (card.status !== 200 || !card.type.startsWith("image/")) problems.push(`${slug}: paylaşım kartı yok`);
    if (!author.text.includes(entry.href)) problems.push(`${slug}: yazar sayfasında yok`);
    if (!map.text.includes(`${entry.href}<`)) problems.push(`${slug}: site haritasında yok`);
  }
  return problems;
}

async function waitFor(label, read) {
  for (let i = 0; i < 50; i++) {
    const state = read();
    if (state === "success") return;
    if (state === "failure" || state === "error") fail(`${label} başarısız. main'e gidip gitmediğini git log ile kontrol et.`);
    await sleep(3000);
  }
  fail(`${label} zamanında bitmedi. Vercel'den kontrol et.`);
}

async function yayinla(message) {
  if (!message) fail("Commit mesajını ver.");
  const branch = run("git", ["branch", "--show-current"]);
  if (!branch || branch === "main") fail("Önce ayrı bir dala geç.");
  const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8" })
    .split("\n").filter(Boolean).map((line) => line.slice(3));
  const allowed = ["src/data/content.ts", "src/data/home-entries.ts"];
  const extra = dirty.filter((file) => !allowed.includes(file) && !file.startsWith("public/images/"));
  if (extra.length) fail(`Eser dışında değişiklik var, önce onları ayır: ${extra.join(", ")}`);

  run("git", ["fetch", "-q", "origin"]);
  try {
    run("git", ["merge-base", "--is-ancestor", "origin/main", "HEAD"]);
  } catch {
    fail("GitHub'daki main ilerlemiş. Önce bu dala al.");
  }
  const { poems, homeEntries } = await load();
  const published = await loadPublished();
  const removed = Object.keys(published.poems).filter((slug) => !Object.hasOwn(poems, slug));
  if (removed.length) fail(`Bu araç eser silmez. Eksik olan: ${removed.join(", ")}`);
  const snapshot = (data, slug) =>
    JSON.stringify([data.poems[slug], data.homeEntries.find((item) => item.href.endsWith(`/${slug}`))]);
  const slugs = Object.keys(poems).filter(
    (slug) => !Object.hasOwn(published.poems, slug) || snapshot({ poems, homeEntries }, slug) !== snapshot(published, slug)
  );
  if (!slugs.length) fail("Yayınlanacak yeni ya da değişen eser yok.");
  for (const slug of slugs) console.log(`${Object.hasOwn(published.poems, slug) ? "Düzeltilecek" : "Yayınlanacak"}: ${slug}`);

  try {
    run("npm", ["run", "lint"]);
    run("npm", ["run", "build"]);
  } catch (error) {
    fail(`Test başarısız:\n${error.stdout ?? ""}${error.stderr ?? ""}`);
  }
  console.log("Kod ve derleme tamam.");

  if (dirty.length) {
    run("git", ["add", "--", ...dirty]);
    run("git", ["commit", "-m", message, "-m", "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"]);
  }
  const sha = run("git", ["rev-parse", "HEAD"]);
  run("git", ["push", "-u", "origin", branch]);
  await waitFor("Önizleme", () =>
    run("gh", ["api", `repos/${REPO}/commits/${sha}/status`, "--jq", `[.statuses[]|select(.context=="Vercel – ${PROJECT}")][0].state // "pending"`])
  );
  console.log("Vercel önizlemesi tamam.");

  run("git", ["push", "origin", "HEAD:main"]); // yalnızca ileri sarma; aksi halde reddedilir
  const environment = encodeURIComponent(`Production – ${PROJECT}`);
  await waitFor("Canlı yayın", () => {
    const id = run("gh", ["api", `repos/${REPO}/deployments?sha=${sha}&environment=${environment}`, "--jq", ".[0].id // empty"]);
    return id ? run("gh", ["api", `repos/${REPO}/deployments/${id}/statuses`, "--jq", ".[0].state // empty"]) : "";
  });
  run("git", ["fetch", "-q", "origin", "main:main"]);
  run("git", ["switch", "-q", "main"]);

  let problems = [];
  for (let i = 0; i < 5; i++) {
    problems = await kontrol(SITE, slugs);
    if (!problems.length) break;
    await sleep(4000);
  }
  if (problems.length) fail(`Yayında ama kontrol takıldı:\n${problems.join("\n")}`);
  for (const slug of slugs) console.log(`Canlıda: ${SITE}/${poems[slug].label === "yazı" ? "yazi" : "siir"}/${slug}`);
}

const [command, ...args] = process.argv.slice(2);
const flags = args.filter((arg) => arg.startsWith("--"));
const values = args.filter((arg) => !arg.startsWith("--"));
if (command === "ekle") await ekle(values[0], flags);
else if (command === "yayinla") await yayinla(values[0]);
else if (command === "kontrol") {
  const problems = await kontrol(values[0], values.slice(1));
  if (problems.length) fail(problems.join("\n"));
  console.log("Metin, yazar sayfası, paylaşım kartı ve site haritası tamam.");
} else fail("Komut: ekle, kontrol ya da yayinla.");
