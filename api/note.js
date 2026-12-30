const SITE_URL = "https://notebook-with-ai.vercel.app";
const DB_BASE = "https://note-7e2e9-default-rtdb.asia-southeast1.firebasedatabase.app";
const OG_IMAGE = `${SITE_URL}/favicon.png`;
const VALID_ID = /^[A-Za-z0-9_-]{1,128}$/;

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function safeJsonLd(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function formatCategory(cat) {
  if (cat === "noticed") return "Noticed";
  return cat || "Uncategorized";
}

function truncateDescription(text, fallback) {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return fallback;
  if (cleaned.length <= 158) return cleaned;
  return cleaned.slice(0, 155).replace(/\s+\S*$/, "") + "…";
}

function formatDisplayDate(ts) {
  if (!ts || Number.isNaN(Number(ts))) return "";
  try {
    return new Date(Number(ts)).toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });
  } catch {
    return "";
  }
}

function renderStatusPage({ status, title, heading, message }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <script>
    (function(){var t;try{t=localStorage.getItem('theme')}catch(e){}
    if(!t)t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
    document.documentElement.setAttribute('data-theme',t)})();
  </script>
  <title>${esc(title)} — Notebook</title>
  <meta name="robots" content="noindex,follow" />
  <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,700;1,400&family=DM+Sans:wght@400;500&display=swap" rel="stylesheet">
  <style>
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
    :root{--ink:#1c1a17;--paper:#f6f3ed;--card:#fffdf9;--accent:#b8352a;--muted:#6b645b;--border:#d9d3c8;--btn:#1c1a17;--btn-text:#f6f3ed;color-scheme:light}
    [data-theme="dark"]{--ink:#ece8e0;--paper:#151412;--card:#1d1b19;--accent:#e0675b;--muted:#a49d91;--border:#36332e;--btn:#ece8e0;--btn-text:#151412;color-scheme:dark}
    body{font-family:'DM Sans',sans-serif;background:var(--paper);color:var(--ink);min-height:100vh;display:flex;align-items:center;justify-content:center;padding:1.5rem}
    .card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:2rem;max-width:460px;width:100%;text-align:center}
    .code{font-size:.82rem;color:var(--accent);font-weight:600;letter-spacing:.08em;text-transform:uppercase;margin-bottom:.5rem}
    h1{font-family:'Playfair Display',serif;font-size:1.75rem;margin-bottom:.65rem}
    p{color:var(--muted);line-height:1.6;margin-bottom:1.4rem;font-size:.94rem}
    .actions{display:flex;gap:.6rem;justify-content:center;flex-wrap:wrap}
    a{display:inline-flex;align-items:center;justify-content:center;padding:.6rem 1.1rem;border-radius:6px;font-size:.9rem;font-weight:500;text-decoration:none;border:1px solid var(--border);color:var(--ink)}
    a.primary{background:var(--btn);color:var(--btn-text);border-color:transparent}
  </style>
</head>
<body>
  <main class="card">
    <div class="code">HTTP ${status}</div>
    <h1>${esc(heading)}</h1>
    <p>${esc(message)}</p>
    <div class="actions">
      <a class="primary" href="/?tab=public">Browse Public Notes</a>
      <a href="/">Go to Notebook</a>
    </div>
  </main>
</body>
</html>`;
}

module.exports = async function handler(req, res) {
  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  const id = String(rawId || "").trim();

  res.setHeader("Content-Type", "text/html; charset=utf-8");

  if (!VALID_ID.test(id)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(400).send(renderStatusPage({
      status: 400,
      title: "Invalid Note Link",
      heading: "Invalid note link",
      message: "This note URL is not valid. Please check the link or browse public notes."
    }));
  }

  let note = null;
  let comments = [];
  let upstreamStatus = 200;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const [noteResp, commentsResp] = await Promise.all([
      fetch(`${DB_BASE}/publicNotes/${encodeURIComponent(id)}.json`, {
        signal: controller.signal,
        headers: { Accept: "application/json" }
      }),
      fetch(`${DB_BASE}/publicComments/${encodeURIComponent(id)}.json`, {
        signal: controller.signal,
        headers: { Accept: "application/json" }
      }).catch(() => null)
    ]);
    upstreamStatus = noteResp.status;

    if (noteResp.status === 401 || noteResp.status === 403) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(503).send(renderStatusPage({
        status: 503,
        title: "Public Notes Unavailable",
        heading: "Public notes aren't accessible yet",
        message: "The database rules for publicNotes need to allow public reads in Firebase Console."
      }));
    }

    if (!noteResp.ok) {
      throw new Error(`Firebase responded with HTTP ${noteResp.status}`);
    }

    note = await noteResp.json();

    if (commentsResp && commentsResp.ok) {
      const rawComments = await commentsResp.json();
      if (rawComments && typeof rawComments === "object") {
        comments = Object.values(rawComments)
          .filter(c => c && typeof c === "object" && typeof c.text === "string" && c.text.trim())
          .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
      }
    }
  } catch (err) {
    console.error("Error fetching public note:", id, upstreamStatus, err);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).send(renderStatusPage({
      status: 502,
      title: "Temporarily Unavailable",
      heading: "Could not load this note",
      message: "We had trouble connecting to the database right now. Please try again in a moment."
    }));
  } finally {
    clearTimeout(timer);
  }

  if (!note || typeof note !== "object") {
    res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
    return res.status(404).send(renderStatusPage({
      status: 404,
      title: "Note Not Found",
      heading: "Note not found",
      message: "This note may have been deleted or set back to private by its author."
    }));
  }

  const title = String(note.title || "Untitled Note").trim() || "Untitled Note";
  const body = String(note.description || "").trim();
  const category = formatCategory(note.category);
  const authorName = String(note.authorName || "Anonymous").trim() || "Anonymous";
  const createdTs = Number(note.createdAt || note.updatedAt || Date.now());
  const updatedTs = Number(note.updatedAt || createdTs);
  const publishedIso = new Date(createdTs).toISOString();
  const modifiedIso = new Date(updatedTs).toISOString();
  const displayDate = formatDisplayDate(updatedTs);
  const pageUrl = `${SITE_URL}/note/${encodeURIComponent(id)}`;
  const metaDesc = truncateDescription(
    body,
    `Read "${title}" — a public ${category.toLowerCase()} note shared by ${authorName} on Notebook.`
  );

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: title.slice(0, 110),
    description: metaDesc,
    articleSection: category,
    datePublished: publishedIso,
    dateModified: modifiedIso,
    author: {
      "@type": "Person",
      name: authorName
    },
    publisher: {
      "@type": "Organization",
      name: "Notebook",
      logo: {
        "@type": "ImageObject",
        url: OG_IMAGE
      }
    },
    image: OG_IMAGE,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": pageUrl
    },
    url: pageUrl,
    commentCount: comments.length,
    ...(comments.length ? {
      comment: comments.slice(-20).map(c => ({
        "@type": "Comment",
        text: String(c.text || "").slice(0, 1000),
        dateCreated: new Date(Number(c.createdAt || updatedTs)).toISOString(),
        author: {
          "@type": "Person",
          name: String(c.authorName || "Anonymous")
        }
      }))
    } : {})
  };

  const commentsHtml = comments.length
    ? comments.map(c => {
        const cAuthor = String(c.authorName || "Anonymous").trim() || "Anonymous";
        const cDate = formatDisplayDate(c.createdAt);
        return `<div class="comment-item">
          <div class="comment-meta">
            <span class="comment-author">${esc(cAuthor)}</span>
            ${cDate ? `<time class="comment-date" datetime="${esc(new Date(Number(c.createdAt)).toISOString())}">${esc(cDate)}</time>` : ""}
          </div>
          <div class="comment-text">${esc(c.text)}</div>
        </div>`;
      }).join("")
    : `<p class="comments-empty">No comments yet. Be the first to join the discussion.</p>`;

  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  return res.status(200).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <script>
    (function(){var t;try{t=localStorage.getItem('theme')}catch(e){}
    if(!t)t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
    document.documentElement.setAttribute('data-theme',t);
    window.toggleTheme=function(){var n=document.documentElement.getAttribute('data-theme')==='dark'?'light':'dark';
    document.documentElement.setAttribute('data-theme',n);try{localStorage.setItem('theme',n)}catch(e){}
    var m=document.querySelector('meta[name=theme-color]');if(m)m.content=n==='dark'?'#151412':'#f6f3ed'}})();
  </script>
  <meta name="theme-color" content="#f6f3ed">
  <title>${esc(title)} — Notebook</title>
  <meta name="description" content="${esc(metaDesc)}" />
  <meta name="author" content="${esc(authorName)}" />
  <meta name="robots" content="index,follow,max-image-preview:large" />
  <link rel="canonical" href="${esc(pageUrl)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Notebook" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(metaDesc)}" />
  <meta property="og:url" content="${esc(pageUrl)}" />
  <meta property="og:image" content="${esc(OG_IMAGE)}" />
  <meta property="article:published_time" content="${esc(publishedIso)}" />
  <meta property="article:modified_time" content="${esc(modifiedIso)}" />
  <meta property="article:section" content="${esc(category)}" />
  <meta property="article:author" content="${esc(authorName)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(metaDesc)}" />
  <meta name="twitter:image" content="${esc(OG_IMAGE)}" />
  <link rel="apple-touch-icon" href="${esc(OG_IMAGE)}" />
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' fill='%23f5f2ec' rx='20'/%3E%3Cpath fill='%23c0392b' d='M30,25 L70,25 L70,75 L30,75 Z M35,35 L65,35 L65,45 L35,45 Z M35,50 L65,50 L65,60 L35,60 Z M35,65 L55,65 L55,70 L35,70 Z'/%3E%3C/svg%3E">
  <script type="application/ld+json">${safeJsonLd(jsonLd)}</script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,700;1,400&family=DM+Mono:wght@400;500&family=DM+Sans:wght@400;500;600&display=swap" rel="stylesheet">
  <style>
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
    :root{
      --ink:#1c1a17;--paper:#f6f3ed;--paper2:#ece7de;--card:#fffdf9;
      --accent:#b8352a;--public:#1d6f52;--public-bg:#e8f5ef;--public-b:#9ed6c0;
      --muted:#6b645b;--border:#d9d3c8;--btn:#1c1a17;--btn-text:#f6f3ed;--btn-h:#38342e;
      --bar:rgba(246,243,237,.9);--shadow:0 1px 2px rgba(28,26,23,.06),0 8px 30px rgba(28,26,23,.07);color-scheme:light}
    [data-theme="dark"]{
      --ink:#ece8e0;--paper:#151412;--paper2:#262320;--card:#1d1b19;
      --accent:#e0675b;--public:#62c8a3;--public-bg:#142821;--public-b:#275947;
      --muted:#a49d91;--border:#36332e;--btn:#ece8e0;--btn-text:#151412;--btn-h:#fff;
      --bar:rgba(21,20,18,.9);--shadow:0 2px 18px rgba(0,0,0,.45);color-scheme:dark}
    body{font-family:'DM Sans',sans-serif;background:var(--paper);color:var(--ink);min-height:100vh;line-height:1.7;transition:background .2s,color .2s}
    .topbar{position:sticky;top:0;z-index:20;background:var(--bar);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid var(--border);padding:env(safe-area-inset-top) 1rem 0;min-height:56px;display:flex;align-items:center;justify-content:space-between}
    .brand{font-family:'Playfair Display',serif;font-size:1.3rem;color:var(--ink);text-decoration:none}
    .brand em{color:var(--accent);font-style:italic}
    .top-actions{display:flex;align-items:center;gap:.55rem}
    .theme-btn{width:34px;height:34px;border-radius:50%;border:1px solid var(--border);background:var(--card);color:var(--ink);display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
    .theme-btn svg{width:17px;height:17px}
    .i-sun{display:none}[data-theme="dark"] .i-sun{display:block}[data-theme="dark"] .i-moon{display:none}
    .nav-link{font-size:.84rem;color:var(--muted);text-decoration:none;border:1px solid var(--border);padding:.35rem .75rem;border-radius:6px;transition:all .15s}
    .nav-link:hover{border-color:var(--ink);color:var(--ink)}
    main{max-width:740px;margin:0 auto;padding:1.5rem 1rem 4rem}
    .back-link{display:inline-flex;align-items:center;gap:.35rem;font-size:.86rem;color:var(--muted);text-decoration:none;margin-bottom:1.1rem}
    .back-link:hover{color:var(--ink)}
    article{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:1.75rem;box-shadow:var(--shadow)}
    .badges{display:flex;flex-wrap:wrap;gap:.4rem;margin-bottom:.9rem;align-items:center}
    .badge{display:inline-flex;align-items:center;background:var(--paper2);border-radius:20px;padding:.18rem .65rem;font-size:.74rem;font-weight:500}
    .badge.public{background:var(--public-bg);color:var(--public);border:1px solid var(--public-b)}
    .badge.author{background:transparent;border:1px solid var(--border);color:var(--muted)}
    .date{font-family:'DM Mono',monospace;font-size:.74rem;color:var(--muted);margin-left:auto}
    h1{font-family:'Playfair Display',serif;font-size:clamp(1.65rem,4vw,2.2rem);line-height:1.25;margin-bottom:1.1rem;word-break:break-word}
    .divider{height:1px;background:var(--border);margin-bottom:1.35rem}
    .content{font-size:1.02rem;line-height:1.82;white-space:pre-wrap;word-break:break-word;min-height:4rem}
    .empty-note{color:var(--muted);font-style:italic}
    .share-bar{display:flex;flex-wrap:wrap;gap:.55rem;margin-top:1.75rem;padding-top:1.25rem;border-top:1px solid var(--border)}
    .comments{margin-top:1.5rem;padding-top:1.35rem;border-top:1px solid var(--border)}
    .comments h2{font-family:'Playfair Display',serif;font-size:1.2rem;margin-bottom:.85rem;display:flex;align-items:center;gap:.45rem}
    .count-pill{font-family:'DM Mono',monospace;font-size:.72rem;background:var(--paper2);border:1px solid var(--border);border-radius:999px;padding:.08rem .5rem;color:var(--muted)}
    .comment-item{background:var(--paper);border:1px solid var(--border);border-radius:10px;padding:.75rem .9rem;margin-bottom:.6rem}
    .comment-meta{display:flex;align-items:center;gap:.45rem;margin-bottom:.25rem;font-size:.78rem;color:var(--muted)}
    .comment-author{font-weight:600;color:var(--ink)}
    .comment-date{font-family:'DM Mono',monospace;font-size:.72rem}
    .comment-text{font-size:.94rem;line-height:1.6;white-space:pre-wrap;word-break:break-word}
    .comments-empty{font-size:.88rem;color:var(--muted);margin-bottom:.85rem}
    .comment-cta{margin-top:.85rem}
    .btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;padding:.58rem 1rem;border-radius:6px;font-family:inherit;font-size:.88rem;font-weight:500;cursor:pointer;border:1px solid var(--border);background:var(--paper);color:var(--ink);text-decoration:none;transition:all .15s}
    .btn:hover{background:var(--paper2)}
    .btn-primary{background:var(--btn);color:var(--btn-text);border-color:transparent;margin-left:auto}
    .btn-primary:hover{background:var(--btn-h)}
    footer{text-align:center;color:var(--muted);font-size:.82rem;margin-top:2rem;line-height:1.6}
    footer a{color:var(--accent);text-decoration:none}
    footer a:hover{text-decoration:underline}
    #toast{position:fixed;bottom:calc(1.25rem + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%) translateY(10px);background:var(--ink);color:var(--paper);padding:.6rem 1rem;border-radius:8px;font-size:.86rem;opacity:0;transition:all .2s;pointer-events:none;z-index:99}
    #toast.show{opacity:1;transform:translateX(-50%)}
    @media(max-width:560px){
      article{padding:1.25rem}
      .btn-primary{margin-left:0;width:100%}
      .share-bar .btn:not(.btn-primary){flex:1}
      .date{margin-left:0;width:100%}
    }
  </style>
</head>
<body>
  <header class="topbar">
    <a class="brand" href="/">Note<em>book</em></a>
    <div class="top-actions">
      <button class="theme-btn" type="button" onclick="toggleTheme()" aria-label="Toggle dark mode" title="Toggle theme">
        <svg class="i-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
        <svg class="i-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
      </button>
      <a class="nav-link" href="/?tab=public">Public Notes</a>
    </div>
  </header>
  <main>
    <a class="back-link" href="/?tab=public">&larr; Back to Public Notes</a>
    <article>
      <div class="badges">
        <span class="badge public">Public</span>
        <span class="badge">${esc(category)}</span>
        <span class="badge author">By ${esc(authorName)}</span>
        ${displayDate ? `<time class="date" datetime="${esc(modifiedIso)}">${esc(displayDate)}</time>` : ""}
      </div>
      <h1>${esc(title)}</h1>
      <div class="divider"></div>
      <div class="content${body ? "" : " empty-note"}">${body ? esc(body) : "No description provided."}</div>
      <div class="share-bar">
        <button class="btn" type="button" id="copy-btn">Copy Link</button>
        <button class="btn" type="button" id="share-btn">Share</button>
        <a class="btn btn-primary" href="/">Write your own note</a>
      </div>
      <section class="comments" aria-label="Comments">
        <h2>Comments <span class="count-pill">${comments.length}</span></h2>
        ${commentsHtml}
        <div class="comment-cta">
          <a class="btn" href="/?tab=public&amp;note=${esc(encodeURIComponent(id))}">Add a comment on Notebook</a>
        </div>
      </section>
    </article>
    <footer>
      Shared on <a href="/">Notebook</a> — a free public notes &amp; thought sharing platform.
    </footer>
  </main>
  <div id="toast" role="status" aria-live="polite"></div>
  <script>
    (function(){
      var url = ${safeJsonLd(pageUrl)};
      var shareTitle = ${safeJsonLd(title)};
      var shareText = ${safeJsonLd(metaDesc)};
      function toast(msg){
        var el=document.getElementById('toast');
        el.textContent=msg;el.classList.add('show');
        clearTimeout(window._t);window._t=setTimeout(function(){el.classList.remove('show')},2600);
      }
      function copyUrl(){
        if(navigator.clipboard && navigator.clipboard.writeText){
          return navigator.clipboard.writeText(url).then(function(){toast('Link copied ✓')}).catch(fallbackCopy);
        }
        fallbackCopy();
      }
      function fallbackCopy(){
        var ta=document.createElement('textarea');
        ta.value=url;ta.style.position='fixed';ta.style.opacity='0';
        document.body.appendChild(ta);ta.select();
        try{document.execCommand('copy');toast('Link copied ✓')}catch(e){toast('Copy failed — copy from address bar')}
        document.body.removeChild(ta);
      }
      document.getElementById('copy-btn').addEventListener('click', copyUrl);
      document.getElementById('share-btn').addEventListener('click', function(){
        if(navigator.share){
          navigator.share({title:shareTitle,text:shareText,url:url}).catch(function(e){if(e&&e.name!=='AbortError')copyUrl()});
        } else {
          copyUrl();
        }
      });
    })();
  </script>
</body>
</html>`);
};
