const SITE_URL = "https://notebook-with-ai.vercel.app";
const DB_BASE = "https://note-7e2e9-default-rtdb.asia-southeast1.firebasedatabase.app";
const OG_IMAGE = `${SITE_URL}/favicon.png`;
const VALID_ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_URLS = 45000;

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
  if (!n || Number.isNaN(n)) return new Date().toISOString().slice(0, 10);
  try {
    return new Date(n).toISOString().slice(0, 10);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

module.exports = async function handler(_req, res) {
  let noteEntries = [];
  let latestTs = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const response = await fetch(`${DB_BASE}/publicNotes.json`, {
      signal: controller.signal,
      headers: { Accept: "application/json" }
    });
    if (response.ok) {
      const data = await response.json();
      if (data && typeof data === "object") {
        noteEntries = Object.entries(data)
          .filter(([id, val]) => VALID_ID.test(id) && val && typeof val === "object")
          .map(([id, val]) => ({
            id,
            updatedAt: Number(val.updatedAt || val.createdAt || 0)
          }))
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, MAX_URLS);

        if (noteEntries.length && noteEntries[0].updatedAt > 0) {
          latestTs = noteEntries[0].updatedAt;
        }
      }
    }
  } catch (err) {
    console.error("Dynamic sitemap fetch failed, serving homepage entry only:", err);
  } finally {
    clearTimeout(timer);
  }

  const noteUrls = noteEntries.map(entry => {
    const loc = `${SITE_URL}/note/${encodeURIComponent(entry.id)}`;
    const lastmod = toDateStr(entry.updatedAt || latestTs);
    return `  <url>
    <loc>${xmlEsc(loc)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`;
  }).join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset
  xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
  xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>${xmlEsc(SITE_URL + "/")}</loc>
    <lastmod>${toDateStr(latestTs)}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
    <image:image>
      <image:loc>${xmlEsc(OG_IMAGE)}</image:loc>
      <image:title>Notebook — Public Notes &amp; Thought Sharing Platform</image:title>
      <image:caption>Write private personal notes and share public thoughts, ideas, and reflections with everyone.</image:caption>
    </image:image>
  </url>
${noteUrls}
</urlset>
`;

  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
  return res.status(200).send(xml);
};
