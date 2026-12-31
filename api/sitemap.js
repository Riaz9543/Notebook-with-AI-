const SITE_URL = "https://notebook-with-ai.vercel.app";
const DB_BASE = "https://note-7e2e9-default-rtdb.asia-southeast1.firebasedatabase.app";
const VALID_ID = /^[A-Za-z0-9_-]{1,128}$/;
const PAGE_SIZE = 45000;
const MAX_SITEMAP_FILES = 50000;

function xmlEsc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toDateStr(ts) {
  const n = Number(ts);
  if (!n || !Number.isFinite(n)) return new Date().toISOString().slice(0, 10);
  try {
    return new Date(n).toISOString().slice(0, 10);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

async function loadPublicNotes() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${DB_BASE}/publicNotes.json`, {
      signal: controller.signal,
      headers: { Accept: "application/json" }
    });
    if (!response.ok) throw new Error(`Firebase returned HTTP ${response.status}`);
    const data = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) return [];
    return Object.entries(data)
      .filter(([id, note]) =>
        VALID_ID.test(id) &&
        note &&
        typeof note === "object" &&
        !Array.isArray(note)
      )
      .map(([id, note]) => ({
        id,
        updatedAt: Number(note.updatedAt || note.createdAt || 0)
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } finally {
    clearTimeout(timer);
  }
}

function sendXml(res, xml, cache = "public, s-maxage=300, stale-while-revalidate=600") {
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", cache);
  return res.status(200).send(xml);
}

module.exports = async function handler(req, res) {
  const rawPage = Array.isArray(req.query?.page) ? req.query.page[0] : req.query?.page;
  const isIndex = rawPage === undefined || rawPage === "";
  const page = isIndex ? 0 : Number(rawPage);

  if (!isIndex && (!Number.isSafeInteger(page) || page < 1 || page > MAX_SITEMAP_FILES)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(400).send("Invalid sitemap page.");
  }

  let notes;
  try {
    notes = await loadPublicNotes();
  } catch (err) {
    console.error("Sitemap generation failed:", err);
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).send("Sitemap temporarily unavailable.");
  }

  const pageCount = Math.max(1, Math.ceil(notes.length / PAGE_SIZE));
  if (pageCount > MAX_SITEMAP_FILES) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).send("Sitemap index exceeds the supported page count.");
  }

  if (isIndex) {
    const latest = notes.find(note => note.updatedAt > 0);
    const lastmod = latest ? toDateStr(latest.updatedAt) : new Date().toISOString().slice(0, 10);
    const entries = Array.from({ length: pageCount }, (_, i) => {
      const loc = i === 0 ? `${SITE_URL}/sitemap-1.xml` : `${SITE_URL}/sitemap-${i + 1}.xml`;
      return `  <sitemap>
    <loc>${xmlEsc(loc)}</loc>
    <lastmod>${lastmod}</lastmod>
  </sitemap>`;
    }).join("\n");
    return sendXml(res, `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</sitemapindex>
`);
  }

  if (page > pageCount) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(404).send("Sitemap page not found.");
  }

  const start = (page - 1) * PAGE_SIZE;
  const entries = notes.slice(start, start + PAGE_SIZE);
  const noteUrls = entries.map(note => {
    const loc = `${SITE_URL}/note/${encodeURIComponent(note.id)}`;
    const lastmod = note.updatedAt > 0 ? `    <lastmod>${toDateStr(note.updatedAt)}</lastmod>\n` : "";
    return `  <url>
    <loc>${xmlEsc(loc)}</loc>
${lastmod}    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
  </url>`;
  }).join("\n");

  const homepage = page === 1 ? `  <url>
    <loc>${xmlEsc(SITE_URL + "/")}</loc>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
` : "";

  return sendXml(res, `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${homepage}${noteUrls}
</urlset>
`);
};
