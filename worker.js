function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Admin-Password",
    },
  });
}

// Same as json(), but tells browsers and caches never to store the response.
// Used for private admin data such as visitor reports.
function privateJson(data, status = 200) {
  const response = json(data, status);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

function validUrl(value) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") return false;

  try {
    const u = new URL(value);
    return ["http:", "https:"].includes(u.protocol) ? u.href : false;
  } catch {
    return false;
  }
}

// Trailer links must be YouTube. Accepts watch, youtu.be, embed and
// shorts URLs and normalizes them to https://www.youtube.com/watch?v=ID.
// Returns null for empty, false for anything that is not a YouTube video.
function youtubeTrailerUrl(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return false;

  let u;
  try { u = new URL(value.trim()); } catch { return false; }
  if (!["http:", "https:"].includes(u.protocol)) return false;

  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.)/, "");
  let id = "";
  if (host === "youtu.be") {
    id = u.pathname.split("/").filter(Boolean)[0] || "";
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v") || "";
    else {
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/);
      if (m) id = m[1];
    }
  }
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return false;
  return "https://www.youtube.com/watch?v=" + id;
}

function isAdmin(request, env) {
  const saved = env.ADMIN_PASSWORD;
  const entered = request.headers.get("X-Admin-Password");
  return Boolean(saved && entered && saved === entered);
}

async function readBody(request) {
  try {
    const body = await request.json();

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { error: "Invalid JSON body" };
    }

    return { body };
  } catch {
    return { error: "Invalid JSON body" };
  }
}

function validateTitle(body) {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const category =
    typeof body.category === "string" ? body.category.trim() : "";

  if (!title || title.length > 200) {
    return { error: "Title is required and must be at most 200 characters" };
  }

  if (!["Movie", "TV Series", "Anime"].includes(category)) {
    return { error: "Invalid category" };
  }

  let year = null;

  if (body.year !== undefined && body.year !== null && body.year !== "") {
    year = Number(body.year);

    if (!Number.isInteger(year) || year < 1888 || year > 2200) {
      return { error: "Invalid release year" };
    }
  }

  const poster_url = validUrl(body.poster_url);
  const watch_url = validUrl(body.watch_url);
  const download_url = validUrl(body.download_url);

  if (poster_url === false || watch_url === false || download_url === false) {
    return { error: "URLs must be valid HTTP or HTTPS links" };
  }

  const quality = body.quality || "WEB-DL";

  if (!["WEB-DL", "HALL PRINT"].includes(quality)) {
    return { error: "Quality must be WEB-DL or HALL PRINT" };
  }

  // Description and backdrop image are optional (used on the Movie Details page).
  // A key that is missing means "leave the saved value unchanged" when editing;
  // null or an empty text clears it.
  let description;

  if (body.description !== undefined) {
    if (body.description === null || body.description === "") {
      description = null;
    } else if (typeof body.description === "string") {
      description = body.description.trim() || null;

      if (description && description.length > 2000) {
        return { error: "Description must be at most 2000 characters" };
      }
    } else {
      return { error: "Invalid description" };
    }
  }

  let backdrop_url;

  if (body.backdrop_url !== undefined) {
    backdrop_url = validUrl(body.backdrop_url);

    if (backdrop_url === false) {
      return { error: "Backdrop URL must be a valid HTTP or HTTPS link" };
    }
  }

  // Director, runtime and language are optional detail-page metadata.
  // Same rule as description: a missing key means "leave the saved value
  // unchanged" when editing; null or empty clears it.
  let director;

  if (body.director !== undefined) {
    if (body.director === null || body.director === "") {
      director = null;
    } else if (typeof body.director === "string") {
      director = body.director.trim() || null;

      if (director && director.length > 200) {
        return { error: "Director must be at most 200 characters" };
      }
    } else {
      return { error: "Invalid director" };
    }
  }

  let language;

  if (body.language !== undefined) {
    if (body.language === null || body.language === "") {
      language = null;
    } else if (typeof body.language === "string") {
      language = body.language.trim() || null;

      if (language && language.length > 60) {
        return { error: "Language must be at most 60 characters" };
      }
    } else {
      return { error: "Invalid language" };
    }
  }

  let runtime_minutes;

  if (body.runtime_minutes !== undefined) {
    if (body.runtime_minutes === null || body.runtime_minutes === "") {
      runtime_minutes = null;
    } else {
      runtime_minutes = Number(body.runtime_minutes);

      if (
        !Number.isInteger(runtime_minutes) ||
        runtime_minutes < 1 ||
        runtime_minutes > 1000
      ) {
        return { error: "Runtime must be between 1 and 1000 minutes" };
      }
    }
  }

  let trailer_url;

  if (body.trailer_url !== undefined) {
    trailer_url = youtubeTrailerUrl(body.trailer_url);

    if (trailer_url === false) {
      return { error: "Trailer URL must be a valid YouTube link" };
    }
  }

  let cast;

  if (body.cast !== undefined) {
    if (body.cast === null || body.cast === "") {
      cast = null;
    } else if (typeof body.cast === "string") {
      cast = body.cast.trim() || null;

      if (cast && cast.length > 500) {
        return { error: "Cast must be at most 500 characters" };
      }
    } else {
      return { error: "Invalid cast" };
    }
  }

  // Genres and custom categories are optional lists of ids.
  const genres = parseIdList(body.genre_ids, "Genres");
  if (genres.error) return { error: genres.error };

  const categories = parseIdList(body.custom_category_ids, "Custom categories");
  if (categories.error) return { error: categories.error };

  // IMDb rating is optional. Valid range: 0 to 10.
  let imdb_rating = null;

  if (
    body.imdb_rating !== undefined &&
    body.imdb_rating !== null &&
    body.imdb_rating !== ""
  ) {
    imdb_rating = Number(body.imdb_rating);

    if (
      !Number.isFinite(imdb_rating) ||
      imdb_rating < 0 ||
      imdb_rating > 10
    ) {
      return { error: "IMDb rating must be between 0 and 10" };
    }

    // Keep the rating to one decimal place.
    imdb_rating = Math.round(imdb_rating * 10) / 10;
  }

  return {
    value: {
      title,
      category,
      year,
      poster_url,
      watch_url,
      download_url,
      quality,
      imdb_rating,
      description,
      backdrop_url,
      director,
      runtime_minutes,
      language,
      trailer_url,
      cast,
      genre_ids: genres.ids,
      custom_category_ids: categories.ids,
    },
  };
}

function validPositiveInteger(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function validateSeason(body) {
  const season_number = validPositiveInteger(body.season_number);

  if (!season_number || season_number > 1000) {
    return { error: "Season number must be between 1 and 1000" };
  }

  return { value: { season_number } };
}

function validateEpisode(body) {
  const episode_number = validPositiveInteger(body.episode_number);

  if (!episode_number || episode_number > 10000) {
    return { error: "Episode number must be between 1 and 10000" };
  }

  const title =
    body.title == null || body.title === ""
      ? null
      : typeof body.title === "string"
        ? body.title.trim().slice(0, 200)
        : false;

  const watch_url = validUrl(body.watch_url);
  const download_url = validUrl(body.download_url);

  if (
    title === false ||
    watch_url === false ||
    download_url === false
  ) {
    return { error: "Invalid episode title or URL" };
  }

  return {
    value: { episode_number, title, watch_url, download_url },
  };
}

async function exists(db, table, id) {
  const result = await db.prepare(
    `SELECT id FROM ${table} WHERE id = ?`
  ).bind(id).first();

  return Boolean(result);
}

/* ============================================================
   VISITOR REPORT SYSTEM
   - Visitors may only SUBMIT reports (POST /api/reports).
   - Reading, updating and deleting reports needs the Admin Password.
   ============================================================ */

const REPORT_CONTENT_TYPES = ["Movie", "TV Series", "Anime"];

const REPORT_PROBLEM_TYPES = [
  "Video is not playing",
  "Watch link is not working",
  "Download link is not working",
  "Episode is not working",
  "Missing episode",
  "Wrong content information",
  "Other problem",
];

const REPORT_STATUSES = ["Pending", "Reviewing", "Fixed", "Rejected"];

// Spam limits.
const REPORT_MAX_PER_IP_PER_HOUR = 5;
const REPORT_MAX_TOTAL_PER_HOUR = 100;

function validateReport(body) {
  // Hidden "website" field: real visitors never fill it, bots often do.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return { spam: true };
  }

  const content_type =
    typeof body.content_type === "string" ? body.content_type.trim() : "";

  if (!REPORT_CONTENT_TYPES.includes(content_type)) {
    return { error: "Please choose a valid content type" };
  }

  const content_name =
    typeof body.content_name === "string" ? body.content_name.trim() : "";

  if (!content_name || content_name.length > 200) {
    return {
      error: "Content name is required and must be at most 200 characters",
    };
  }

  const problem_type =
    typeof body.problem_type === "string" ? body.problem_type.trim() : "";

  if (!REPORT_PROBLEM_TYPES.includes(problem_type)) {
    return { error: "Please choose a valid problem type" };
  }

  const description =
    typeof body.description === "string" ? body.description.trim() : "";

  if (description.length < 10 || description.length > 2000) {
    return {
      error: "Description must be between 10 and 2000 characters",
    };
  }

  return {
    value: { content_type, content_name, problem_type, description },
  };
}

/* ============================================================
   REQUEST A TITLE SYSTEM
   - Visitors may only SUBMIT requests (POST /api/requests).
   - Reading, updating and deleting requests needs the Admin Password.
   ============================================================ */

const REQUEST_CATEGORIES = ["Movie", "TV Series", "Anime"];

const REQUEST_STATUSES = ["Pending", "Added", "Rejected"];

// Spam limits (same values as visitor reports).
const REQUEST_MAX_PER_IP_PER_HOUR = 5;
const REQUEST_MAX_TOTAL_PER_HOUR = 100;

function validateRequest(body) {
  // Hidden "website" field: real visitors never fill it, bots often do.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return { spam: true };
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";

  if (!title || title.length > 200) {
    return {
      error: "Title is required and must be at most 200 characters",
    };
  }

  const category =
    typeof body.category === "string" ? body.category.trim() : "";

  if (!REQUEST_CATEGORIES.includes(category)) {
    return { error: "Please choose a valid content type" };
  }

  let year = null;

  if (body.year !== undefined && body.year !== null && body.year !== "") {
    year = Number(body.year);

    if (!Number.isInteger(year) || year < 1888 || year > 2200) {
      return { error: "Invalid release year" };
    }
  }

  let note = null;

  if (body.note !== undefined && body.note !== null && body.note !== "") {
    if (typeof body.note !== "string") {
      return { error: "Invalid note" };
    }

    note = body.note.trim() || null;

    if (note && note.length > 500) {
      return { error: "Note must be at most 500 characters" };
    }
  }

  return { value: { title, category, year, note } };
}

// Stores only a one-way hash of the visitor IP, never the IP itself.
async function hashVisitor(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const data = new TextEncoder().encode("kaiflix-report:" + ip);
  const digest = await crypto.subtle.digest("SHA-256", data);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}


/* ============================================================
   ANNOUNCEMENT SYSTEM
   - Visitors may only READ active published announcements.
   - Creating, editing, publishing, unpublishing, deleting and
     listing admin announcement records needs the Admin Password.
   ============================================================ */

const ANNOUNCEMENT_TYPES = ["urgent", "important", "info"];
const ANNOUNCEMENT_STATUSES = ["draft", "published"];
const ANNOUNCEMENT_MAX_BODY_BYTES = 10000;

function parseAnnouncementDate(value, label) {
  if (value === undefined || value === null || value === "") {
    return { value: null, time: null };
  }

  if (typeof value !== "string") {
    return { error: label + " must be a valid date and time" };
  }

  const time = Date.parse(value.trim());

  if (!Number.isFinite(time)) {
    return { error: label + " must be a valid date and time" };
  }

  return {
    value: new Date(time).toISOString().slice(0, 19).replace("T", " "),
    time,
  };
}

function storedAnnouncementDateTime(value) {
  if (!value) return null;

  const text = String(value).trim();
  const normalized = text.includes("T") ? text : text.replace(" ", "T");
  const hasTimezone = /(?:Z|[+-]\d\d:?\d\d)$/i.test(normalized);
  const time = Date.parse(hasTimezone ? normalized : normalized + "Z");

  return Number.isFinite(time) ? time : null;
}

function validateAnnouncement(body) {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const message =
    typeof body.message === "string" ? body.message.trim() : "";
  const type =
    body.type === undefined
      ? "info"
      : typeof body.type === "string"
        ? body.type.trim().toLowerCase()
        : "";
  const status =
    body.status === undefined
      ? "draft"
      : typeof body.status === "string"
        ? body.status.trim().toLowerCase()
        : "";

  if (!title || title.length > 160) {
    return {
      error: "Announcement title is required and must be at most 160 characters",
    };
  }

  if (!message || message.length > 2000) {
    return {
      error:
        "Announcement message is required and must be at most 2000 characters",
    };
  }

  if (!ANNOUNCEMENT_TYPES.includes(type)) {
    return { error: "Announcement type must be urgent, important or info" };
  }

  if (!ANNOUNCEMENT_STATUSES.includes(status)) {
    return { error: "Announcement status must be draft or published" };
  }

  const published = parseAnnouncementDate(
    body.published_at,
    "Publication date"
  );
  if (published.error) return published;

  const expires = parseAnnouncementDate(body.expires_at, "Expiration date");
  if (expires.error) return expires;

  if (
    published.time !== null &&
    expires.time !== null &&
    expires.time <= published.time
  ) {
    return { error: "Expiration date must be after the publication date" };
  }

  if (
    status === "published" &&
    expires.time !== null &&
    expires.time <= Date.now() &&
    (published.time === null || published.time <= Date.now())
  ) {
    return { error: "Expiration date has already passed" };
  }

  return {
    value: {
      title,
      message,
      type,
      status,
      published_at: published.value,
      expires_at: expires.value,
    },
  };
}

async function readAnnouncementBody(request, required = true) {
  const declaredSize = Number(request.headers.get("Content-Length") || 0);

  if (declaredSize > ANNOUNCEMENT_MAX_BODY_BYTES) {
    return { error: "Request is too large", status: 413 };
  }

  let text;

  try {
    text = await request.text();
  } catch {
    return { error: "Invalid JSON body", status: 400 };
  }

  if (new TextEncoder().encode(text).length > ANNOUNCEMENT_MAX_BODY_BYTES) {
    return { error: "Request is too large", status: 413 };
  }

  if (!text.trim()) {
    return required
      ? { error: "Invalid JSON body", status: 400 }
      : { body: {} };
  }

  try {
    const body = JSON.parse(text);

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { error: "Invalid JSON body", status: 400 };
    }

    return { body };
  } catch {
    return { error: "Invalid JSON body", status: 400 };
  }
}

async function getAnnouncement(db, id) {
  return db.prepare(
    `SELECT id, title, message, type, status, version,
            created_at, updated_at, published_at, expires_at
     FROM announcements
     WHERE id = ?`
  ).bind(id).first();
}

function isMissingAnnouncementsTable(error) {
  return Boolean(
    error &&
    error.message &&
    error.message.toLowerCase().includes("no such table: announcements")
  );
}

/* ============================================================
   GENRES AND CUSTOM CATEGORIES (both completely optional)
   The table and column names below are fixed in this file and are
   never taken from the request, so they are safe to put in SQL text.
   ============================================================ */

const GENRE_TAX = {
  table: "genres",
  link: "title_genres",
  column: "genre_id",
  label: "Genre",
  maxLength: 40,
};

const CATEGORY_TAX = {
  table: "custom_categories",
  link: "title_custom_categories",
  column: "category_id",
  label: "Custom category",
  maxLength: 60,
};

const MAX_CHOICES_PER_TITLE = 20;
const MAX_TITLES_PER_REQUEST = 90;

function cleanTaxonomyName(value, tax) {
  if (typeof value !== "string") {
    return { error: `${tax.label} name is required` };
  }

  const name = value.replace(/\s+/g, " ").trim();

  if (!name) return { error: `${tax.label} name is required` };

  if (name.length > tax.maxLength) {
    return {
      error: `${tax.label} name must be at most ${tax.maxLength} characters`,
    };
  }

  if (/[\u0000-\u001f\u007f<>]/.test(name)) {
    return { error: `${tax.label} name contains invalid characters` };
  }

  return { name };
}

// undefined = the key was not sent (leave things unchanged), [] = clear all.
function parseIdList(value, label, max = MAX_CHOICES_PER_TITLE) {
  if (value === undefined) return { ids: undefined };
  if (value === null) return { ids: [] };

  if (!Array.isArray(value)) return { error: `${label} must be a list` };

  const ids = [];

  for (const item of value) {
    const id = validPositiveInteger(item);
    if (!id) return { error: `${label} contains an invalid id` };
    if (!ids.includes(id)) ids.push(id);
  }

  if (ids.length > max) {
    return { error: `${label}: choose at most ${max} items` };
  }

  return { ids };
}

async function allIdsExist(db, table, ids) {
  if (!ids.length) return true;

  const marks = ids.map(() => "?").join(", ");
  const row = await db.prepare(
    `SELECT COUNT(*) AS total FROM ${table} WHERE id IN (${marks})`
  ).bind(...ids).first();

  return Boolean(row) && row.total === ids.length;
}

async function checkTaxonomyChoices(db, choices) {
  if (
    choices.genre_ids &&
    !(await allIdsExist(db, GENRE_TAX.table, choices.genre_ids))
  ) {
    return "One or more selected genres do not exist";
  }

  if (
    choices.custom_category_ids &&
    !(await allIdsExist(db, CATEGORY_TAX.table, choices.custom_category_ids))
  ) {
    return "One or more selected custom categories do not exist";
  }

  return null;
}

async function replaceTitleLinks(db, tax, titleId, ids) {
  const statements = [
    db.prepare(`DELETE FROM ${tax.link} WHERE title_id = ?`).bind(titleId),
  ];

  for (const id of ids) {
    statements.push(
      db.prepare(
        `INSERT OR IGNORE INTO ${tax.link} (title_id, ${tax.column})
         VALUES (?, ?)`
      ).bind(titleId, id)
    );
  }

  await db.batch(statements);
}

// A new title with nothing chosen needs no extra work at all.
async function saveTaxonomyChoices(db, titleId, choices, isNewTitle) {
  const pairs = [
    [GENRE_TAX, choices.genre_ids],
    [CATEGORY_TAX, choices.custom_category_ids],
  ];

  for (const [tax, ids] of pairs) {
    if (ids === undefined) continue;
    if (isNewTitle && ids.length === 0) continue;
    await replaceTitleLinks(db, tax, titleId, ids);
  }
}

// If the new tables do not exist yet, a title page still loads (with empty lists).
async function readTitleTaxonomy(db, titleId) {
  const read = async (tax) => {
    try {
      const result = await db.prepare(
        `SELECT x.id, x.name
         FROM ${tax.link} l
         JOIN ${tax.table} x ON x.id = l.${tax.column}
         WHERE l.title_id = ?
         ORDER BY x.name COLLATE NOCASE`
      ).bind(titleId).all();

      return result.results;
    } catch {
      return [];
    }
  };

  return {
    genres: await read(GENRE_TAX),
    custom_categories: await read(CATEGORY_TAX),
  };
}

/* ============================================================
   SEARCH ENGINES: SITEMAP AND REAL TITLE PAGE ADDRESSES
   - /sitemap.xml lists the homepage and every title as /title/ID
   - /title/ID returns the normal app page, with the title name, description
     and a canonical address added so search engines and link previews
     can read it. The app then opens that title for the visitor.
   ============================================================ */

const SITE_URL = "https://kaiflix.bond";
const SITEMAP_MAX_URLS = 50000; // the limit of one sitemap file

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function plainText(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function handleSitemap(request, env) {
  let rows;

  try {
    const result = await env.DB.prepare(
      `SELECT id, created_at FROM titles
       ORDER BY id ASC
       LIMIT ${SITEMAP_MAX_URLS - 1}`
    ).all();

    rows = result.results;
  } catch (error) {
    console.error("KaiFlix sitemap error:", error);

    return new Response("Sitemap is temporarily unavailable", {
      status: 503,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Retry-After": "600",
      },
    });
  }

  // The homepage changes whenever a title is added, so its date is the newest title date.
  let newest = "";

  for (const row of rows) {
    const day = typeof row.created_at === "string"
      ? row.created_at.slice(0, 10)
      : "";

    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day > newest) newest = day;
  }

  const entries = [
    `  <url>\n    <loc>${SITE_URL}/</loc>` +
      (newest ? `\n    <lastmod>${newest}</lastmod>` : "") +
      `\n  </url>`,
  ];

  for (const row of rows) {
    const id = validPositiveInteger(row.id);
    if (!id) continue;
    entries.push(`  <url>\n    <loc>${SITE_URL}/title/${id}</loc>\n  </url>`);
  }

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${entries.join("\n")}\n` +
    `</urlset>\n`;

  return new Response(request.method === "HEAD" ? null : xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

function addHeadTags(html, pageTitle, tags) {
  if (!/<\/head>/i.test(html)) return html;

  return html
    .replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtml(pageTitle)}</title>`)
    .replace(/<meta\s+name=["']description["'][^>]*>\s*/i, "")
    .replace(/<\/head>/i, () => `${tags}\n</head>`);
}

async function handleTitlePage(request, env, id) {
  if (!env.ASSETS) return new Response("Not found", { status: 404 });

  const shell = await env.ASSETS.fetch(new Request(`${SITE_URL}/`, { method: "GET" }));
  if (!shell.ok) return shell;

  let html = await shell.text();
  let row = null;

  if (id) {
    try {
      row = await env.DB.prepare(
        `SELECT id, title, category, year, poster_url, description
         FROM titles WHERE id = ?`
      ).bind(id).first();
    } catch (error) {
      // Database trouble: still hand over the normal app page, without extra tags.
      console.error("KaiFlix title page error:", error);

      return new Response(request.method === "HEAD" ? null : html, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }
  }

  if (!row) {
    // A title that does not exist is a real 404 for search engines.
    // The app page is still returned so visitors see its normal message.
    html = addHeadTags(
      html,
      "Page not found | KaiFlix",
      `<meta name="robots" content="noindex">`
    );

    return new Response(request.method === "HEAD" ? null : html, {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  const name = plainText(row.title) || "KaiFlix";
  const year = Number.isInteger(row.year) ? row.year : null;
  const category = plainText(row.category);
  const address = `${SITE_URL}/title/${row.id}`;

  let summary = plainText(row.description);

  if (summary.length > 155) summary = `${summary.slice(0, 154).trimEnd()}…`;

  if (!summary) {
    summary = `${name}${year ? ` (${year})` : ""} — ${category || "Title"} on KaiFlix.`;
  }

  const pageTitle = `${name}${year ? ` (${year})` : ""} | KaiFlix`;
  const poster = validUrl(row.poster_url);

  const tags = [
    `<meta name="description" content="${escapeHtml(summary)}">`,
    `<link rel="canonical" href="${address}">`,
    `<meta property="og:site_name" content="KaiFlix">`,
    `<meta property="og:type" content="${category === "Movie" ? "video.movie" : "video.tv_show"}">`,
    `<meta property="og:title" content="${escapeHtml(pageTitle)}">`,
    `<meta property="og:description" content="${escapeHtml(summary)}">`,
    `<meta property="og:url" content="${address}">`,
    poster ? `<meta property="og:image" content="${escapeHtml(poster)}">` : "",
    `<meta name="twitter:card" content="summary">`,
  ].filter(Boolean).join("\n");

  html = addHeadTags(html, pageTitle, tags);

  return new Response(request.method === "HEAD" ? null : html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache, must-revalidate",
    },
  });
}


/* ---------- UPCOMING RELEASES (TMDB, public, read only) ----------
   GET /api/upcoming returns 100+ upcoming movies + TV + anime from
   TMDB using the TMDB_API_KEY secret (set in Cloudflare, never sent
   to visitors). Several popularity-sorted discover pages are fetched
   and quality-filtered so obscure titles do not fill the list, and a
   small curated set of big releases is pinned with verified dates
   (curated date wins over TMDB regional dates). Without the secret
   it returns {configured:false, results:[]} so the homepage falls
   back to its curated list. Real TMDB responses are edge-cached
   for 6 hours (s-maxage=21600). */
function upcomingJson(data, cacheSeconds) {
  const response = json(data);
  response.headers.set(
    "Cache-Control",
    cacheSeconds > 0
      ? "public, no-cache, must-revalidate, s-maxage=" + cacheSeconds
      : "no-store"
  );
  return response;
}

function tmdbImage(path, size) {
  return path ? "https://image.tmdb.org/t/p/" + size + path : "";
}

/* Big releases pinned with verified dates (checked 2026-12-15).
   TMDB regional dates differ (e.g. Doomsday 16 Dec), so these win. */
const CURATED_UPCOMING = [
  { title: "Avengers: Doomsday", category: "Movie", date: "2026-12-18",
    where: "Cinemas",
    poster: "https://image.tmdb.org/t/p/w500/x7HpyoDgnQ69VG9T7X8EPpBFQ8K.jpg" },
  { title: "Dune: Part Three", category: "Movie", date: "2026-12-18",
    where: "Cinemas", poster: "" },
  { title: "King", category: "Movie", date: "2026-12-24", where: "Cinemas",
    poster: "https://images.filmibeat.com/ph-big/2026/10/king1793095958_0.jpg" },
  { title: "Grotesqqque", category: "Anime", date: "2026-12-25",
    where: "Netflix",
    poster: "https://thumb.wikimedia.org/wikipedia/en/thumb/6/6c/Grotesqqque_poster.jpg/250px-Grotesqqque_poster.jpg" },
  { title: "THE ONE PIECE", category: "Anime", date: "2027-02-04",
    where: "Netflix", poster: "" },
  { title: "Vought Rising", category: "TV Series", date: "2027-03-03",
    where: "Prime Video", poster: "" },
  { title: "Sonic the Hedgehog 4", category: "Movie", date: "2027-03-19",
    where: "Cinemas", poster: "" },
  { title: "Godzilla x Kong: Supernova", category: "Movie",
    date: "2027-03-26", where: "Cinemas", poster: "" },
  { title: "How to Train Your Dragon 2", category: "Movie",
    date: "2027-06-11", where: "Cinemas", poster: "" },
  { title: "Spider-Man: Beyond the Spider-Verse", category: "Movie",
    date: "2027-06-18", where: "Cinemas", poster: "" },
];

const UPCOMING_LANGS = new Set(
  ["en", "hi", "ja", "ko", "bn", "ta", "te", "ml", "kn"]);

function upcomingNormTitle(title) {
  return String(title || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function mapTmdbUpcoming(item, kind) {
  const date = kind === "movie" ? item.release_date : item.first_air_date;
  const title = kind === "movie" ? item.title : item.name;
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;
  if (item.adult) return null;
  const isAnime =
    Array.isArray(item.genre_ids) &&
    item.genre_ids.includes(16) &&
    item.original_language === "ja";
  return {
    title,
    category: isAnime ? "Anime" : kind === "movie" ? "Movie" : "TV Series",
    date,
    where: kind === "movie" ? "Cinemas" : "",
    poster: tmdbImage(item.poster_path, "w500"),
    backdrop: tmdbImage(item.backdrop_path, "w1280"),
    overview: typeof item.overview === "string" ? item.overview : "",
    popularity: Number(item.popularity) || 0,
    voteCount: Number(item.vote_count) || 0,
    language: item.original_language || "",
  };
}

async function handleUpcoming(env) {
  const key = env.TMDB_API_KEY;
  if (!key) {
    return upcomingJson({ configured: false, results: [] }, 0);
  }
  const todayDate = new Date();
  const today = todayDate.toISOString().slice(0, 10);
  const horizon = new Date(todayDate.getTime() + 365 * 86400000)
    .toISOString().slice(0, 10);
  const base = "https://api.themoviedb.org/3";
  const common = "api_key=" + encodeURIComponent(key) +
    "&language=en-US&include_adult=false&sort_by=popularity.desc" +
    "&with_original_language=en|hi|ja|ko|bn|ta|te|ml|kn";
  const jobs = [];
  for (let p = 1; p <= 6; p++) {
    jobs.push({ kind: "movie", url: base + "/discover/movie?" + common +
      "&primary_release_date.gte=" + today +
      "&primary_release_date.lte=" + horizon + "&page=" + p });
  }
  for (let p = 1; p <= 4; p++) {
    jobs.push({ kind: "tv", url: base + "/discover/tv?" + common +
      "&first_air_date.gte=" + today +
      "&first_air_date.lte=" + horizon + "&page=" + p });
  }
  for (let p = 1; p <= 3; p++) {
    jobs.push({ kind: "tv", url: base + "/discover/tv?" + common +
      "&with_genres=16&with_original_language=ja" +
      "&first_air_date.gte=" + today +
      "&first_air_date.lte=" + horizon + "&page=" + p });
  }
  const settled = await Promise.allSettled(
    jobs.map(async (job) => {
      const r = await fetch(job.url, { headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error("TMDB " + r.status);
      const data = await r.json();
      return { kind: job.kind,
        results: Array.isArray(data.results) ? data.results : [] };
    })
  );
  const ok = settled.filter((s) => s.status === "fulfilled");
  if (ok.length === 0) {
    return upcomingJson({ configured: true, error: true, results: [] }, 0);
  }

  // Curated pinned titles first: their verified date wins, TMDB only
  // fills a missing poster/backdrop/overview for the same title.
  const byNorm = new Map();
  for (const c of CURATED_UPCOMING) {
    if (c.date < today) continue;
    byNorm.set(upcomingNormTitle(c.title), {
      title: c.title, category: c.category, date: c.date, where: c.where,
      poster: c.poster || "", backdrop: "", overview: "",
      popularity: 999, voteCount: 0, language: "en", curated: true,
    });
  }
  const pool = [];
  for (const s of ok) {
    for (const raw of s.value.results) {
      const item = mapTmdbUpcoming(raw, s.value.kind);
      if (!item || item.date < today || item.date > horizon) continue;
      const norm = upcomingNormTitle(item.title);
      const pinned = byNorm.get(norm);
      if (pinned) {
        if (!pinned.poster && item.poster) pinned.poster = item.poster;
        if (!pinned.backdrop && item.backdrop) pinned.backdrop = item.backdrop;
        if (!pinned.overview && item.overview) pinned.overview = item.overview;
        continue;
      }
      pool.push(item);
    }
  }
  // Dedupe pool by normalized title, keep most popular copy.
  pool.sort((a, b) => b.popularity - a.popularity);
  const deduped = [];
  const seen = new Set();
  for (const item of pool) {
    const norm = upcomingNormTitle(item.title);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    deduped.push(item);
  }
  // Quality tiers: strict first, relax stepwise until 100+ total.
  const latin = (t) => /[A-Za-z]/.test(t) &&
    !/[^\x00-\x7F]/.test(t.replace(/[’‘“”–—·:]/g, ""));
  const baseOk = (it) => it.poster && UPCOMING_LANGS.has(it.language) &&
    latin(it.title);
  const tiers = [
    (it) => baseOk(it) && (it.popularity >= 8 || it.voteCount >= 10),
    (it) => baseOk(it) && (it.popularity >= 3 || it.voteCount >= 3),
    (it) => baseOk(it) && it.popularity >= 1,
    (it) => baseOk(it),
    (it) => it.poster && latin(it.title),
  ];
  const pinnedCount = byNorm.size;
  let chosen = [];
  for (const tier of tiers) {
    chosen = deduped.filter(tier);
    if (pinnedCount + chosen.length >= 110) break;
  }
  // Curated pinned titles always survive the cap; fill the rest by date.
  const fill = chosen
    .sort((a, b) => a.date.localeCompare(b.date) ||
      b.popularity - a.popularity)
    .slice(0, Math.max(0, 120 - pinnedCount));
  const results = [...byNorm.values(), ...fill]
    .sort((a, b) => a.date.localeCompare(b.date) ||
      b.popularity - a.popularity)
    .map(({ voteCount, language, curated, ...rest }) => rest);
  return upcomingJson(
    { configured: true, source: "tmdb", count: results.length, results },
    21600
  );
}


/* ---------- ADMIN TMDB PROXY (server key, admin only) ----------
   The admin panel's Fetch from TMDB and Metadata Backfill call these
   endpoints with the admin password header. The TMDB_API_KEY secret
   stays on the server and is never sent to the browser, so no key
   has to be pasted or stored in any browser any more.
   GET /api/admin/tmdb/search?category=Movie|TV Series|Anime&title=&year=
   GET /api/admin/tmdb/detail?type=movie|tv&id=123               */
async function handleAdminTmdb(request, env, url, path) {
  if (request.method !== "GET") {
    return privateJson({ error: "Method not allowed" }, 405);
  }
  const key = env.TMDB_API_KEY;
  if (!key) {
    return privateJson({
      configured: false,
      error: "TMDB is not configured on the server. Add the TMDB_API_KEY secret in Cloudflare, then try again.",
    }, 503);
  }
  let tmdbPath;
  const params = new URLSearchParams({
    api_key: key,
    language: "en-US",
    include_adult: "false",
  });
  if (path === "/api/admin/tmdb/search") {
    const category = (url.searchParams.get("category") || "").trim();
    const title = (url.searchParams.get("title") || "").trim();
    const yearRaw = (url.searchParams.get("year") || "").trim();
    if (!["Movie", "TV Series", "Anime"].includes(category)) {
      return privateJson({ error: "Invalid category" }, 400);
    }
    if (!title || title.length > 200) {
      return privateJson({ error: "Title is required and must be at most 200 characters" }, 400);
    }
    let year = null;
    if (yearRaw) {
      year = Number(yearRaw);
      if (!Number.isInteger(year) || year < 1888 || year > 2200) {
        return privateJson({ error: "Invalid release year" }, 400);
      }
    }
    const isMovie = category === "Movie";
    tmdbPath = isMovie ? "/search/movie" : "/search/tv";
    params.set("query", title);
    if (year) params.set(isMovie ? "year" : "first_air_date_year", String(year));
  } else if (path === "/api/admin/tmdb/detail") {
    const type = (url.searchParams.get("type") || "").trim();
    const idRaw = (url.searchParams.get("id") || "").trim();
    if (!["movie", "tv"].includes(type)) {
      return privateJson({ error: "Invalid type" }, 400);
    }
    if (!/^\d+$/.test(idRaw) || Number(idRaw) <= 0) {
      return privateJson({ error: "Invalid TMDB id" }, 400);
    }
    tmdbPath = "/" + type + "/" + Number(idRaw);
    params.set("append_to_response", "credits,videos");
  } else {
    return privateJson({ error: "Not found" }, 404);
  }
  let response;
  try {
    response = await fetch("https://api.themoviedb.org/3" + tmdbPath + "?" + params.toString(), {
      headers: { Accept: "application/json" },
    });
  } catch {
    return privateJson({ configured: true, error: "Could not reach TMDB. Try again in a moment." }, 502);
  }
  if (response.status === 429) {
    return privateJson({ configured: true, error: "TMDB rate limit hit. Wait a moment and try again." }, 429);
  }
  if (response.status === 404) {
    return privateJson({ configured: true, error: "TMDB could not find that title (404)." }, 404);
  }
  if (!response.ok) {
    return privateJson({
      configured: true,
      error: response.status === 401
        ? "TMDB rejected the server API key (401). Check the TMDB_API_KEY secret in Cloudflare."
        : "TMDB request failed (" + response.status + "). Try again in a moment.",
    }, 502);
  }
  let data;
  try { data = await response.json(); }
  catch {
    return privateJson({ configured: true, error: "TMDB sent an unreadable response. Try again." }, 502);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return privateJson({ configured: true, error: "TMDB sent an unreadable response. Try again." }, 502);
  }
  /* Sanitized passthrough: TMDB JSON only, never the key. */
  delete data.api_key;
  return privateJson(data);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Admin-Password",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    // Sitemap and real title addresses (read only, nothing here changes any data).
    if (request.method === "GET" || request.method === "HEAD") {
      if (path === "/sitemap.xml") return handleSitemap(request, env);

      const titlePage = path.match(/^\/title\/(\d+)\/?$/);

      if (titlePage) {
        return handleTitlePage(request, env, validPositiveInteger(titlePage[1]));
      }
    }

    if (!path.startsWith("/api/")) {
      if (env.ASSETS) {
        // HTML, service worker and manifest must never be served stale,
        // so deploys reach visitors automatically. The admin panel is
        // no-store. Other static assets keep their normal caching.
        const freshPaths = ["/", "/index.html", "/admin", "/admin.html", "/sw.js", "/manifest.webmanifest"];
        if (freshPaths.includes(path)) {
          const asset = await env.ASSETS.fetch(request);
          const assetHeaders = new Headers(asset.headers);
          const isAdmin = path === "/admin" || path === "/admin.html";
          assetHeaders.set(
            "Cache-Control",
            isAdmin ? "no-store" : "no-cache, must-revalidate"
          );
          if (path === "/sw.js") {
            assetHeaders.set("Content-Type", "text/javascript; charset=utf-8");
            assetHeaders.set("Service-Worker-Allowed", "/");
          } else if (path === "/manifest.webmanifest") {
            assetHeaders.set("Content-Type", "application/manifest+json");
          }
          return new Response(request.method === "HEAD" ? null : asset.body, {
            status: asset.status,
            headers: assetHeaders,
          });
        }
        return env.ASSETS.fetch(request);
      }

      return new Response("KaiFlix server is running.", {
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    try {
      const isWrite = ["POST", "PUT", "DELETE"].includes(request.method);

      // Reports routes. The ONLY public report action is submitting one.
      const isReportsRoute =
        path === "/api/reports" || /^\/api\/reports\/\d+$/.test(path);
      const isPublicReportSubmit =
        path === "/api/reports" && request.method === "POST";

      // Request routes. The ONLY public request action is submitting one.
      const isRequestsRoute =
        path === "/api/requests" || /^\/api\/requests\/\d+$/.test(path);
      const isPublicRequestSubmit =
        path === "/api/requests" && request.method === "POST";

      // Admin login check. Protected for every method, like announcements:
      // the panel gate calls this to verify the entered password.
      const isAdminVerifyRoute = path === "/api/admin/verify";

      // Admin TMDB proxy. Protected for every method: it spends the
      // server TMDB key, so the admin password is always required.
      const isAdminTmdbRoute = path.startsWith("/api/admin/tmdb/");

      // Announcement admin routes are protected for every method, including
      // GET. The only public announcement route is the active list below.
      const isAdminAnnouncementRoute =
        path === "/api/admin/announcements" ||
        /^\/api\/admin\/announcements\/\d+(?:\/(?:publish|unpublish))?$/.test(
          path
        );

      if (
        !isPublicReportSubmit &&
        !isPublicRequestSubmit &&
        (isWrite || isReportsRoute || isRequestsRoute || isAdminAnnouncementRoute || isAdminVerifyRoute || isAdminTmdbRoute)
      ) {
        if (!env.ADMIN_PASSWORD) {
          return json({ error: "Server configuration error" }, 500);
        }

        if (!isAdmin(request, env)) {
          return json({ error: "Incorrect admin password" }, 401);
        }
      }


      /* ---------- ADMIN LOGIN CHECK ---------- */

      // ADMIN ONLY: password already checked above. Reveals nothing else.
      if (isAdminVerifyRoute) {
        if (request.method !== "GET") {
          return json({ error: "Method not allowed" }, 405);
        }
        return privateJson({ success: true });
      }

      /* ---------- ADMIN TMDB PROXY (admin only) ---------- */

      if (isAdminTmdbRoute) {
        return handleAdminTmdb(request, env, url, path);
      }

      /* ---------- UPCOMING RELEASES (public, TMDB) ---------- */

      if (path === "/api/upcoming") {
        if (request.method !== "GET") {
          return json({ error: "Method not allowed" }, 405);
        }
        return handleUpcoming(env);
      }

      /* ---------- ANNOUNCEMENTS ---------- */

      // PUBLIC: active published announcements only. Draft, unpublished,
      // scheduled and expired announcements are never returned here.
      if (path === "/api/announcements/active" && request.method === "GET") {
        try {
          const result = await env.DB.prepare(
            `SELECT id, title, message, type, version,
                    published_at, expires_at, updated_at
             FROM announcements
             WHERE status = 'published'
               AND published_at IS NOT NULL
               AND datetime(published_at) <= datetime('now')
               AND (
                 expires_at IS NULL
                 OR datetime(expires_at) > datetime('now')
               )
             ORDER BY
               CASE type
                 WHEN 'urgent' THEN 0
                 WHEN 'important' THEN 1
                 ELSE 2
               END,
               datetime(published_at) DESC,
               id DESC
             LIMIT 100`
          ).all();

          return privateJson(result.results);
        } catch (error) {
          // Before the additive migration is applied, visitors simply see
          // no announcement modal. The catalog must keep working.
          if (isMissingAnnouncementsTable(error)) return privateJson([]);
          throw error;
        }
      }

      // ADMIN ONLY: the password was checked above for every method.
      if (isAdminAnnouncementRoute) {
        try {
          if (path === "/api/admin/announcements" && request.method === "GET") {
            const where = [];
            const values = [];
            const statusFilter = url.searchParams.get("status");
            const typeFilter = url.searchParams.get("type");

            if (statusFilter && ANNOUNCEMENT_STATUSES.includes(statusFilter)) {
              where.push("status = ?");
              values.push(statusFilter);
            }

            if (typeFilter && ANNOUNCEMENT_TYPES.includes(typeFilter)) {
              where.push("type = ?");
              values.push(typeFilter);
            }

            const result = await env.DB.prepare(
              `SELECT id, title, message, type, status, version,
                      created_at, updated_at, published_at, expires_at
               FROM announcements
               ${where.length ? "WHERE " + where.join(" AND ") : ""}
               ORDER BY datetime(created_at) DESC, id DESC
               LIMIT 500`
            ).bind(...values).all();

            return privateJson(result.results);
          }

          if (path === "/api/admin/announcements" && request.method === "POST") {
            const parsed = await readAnnouncementBody(request);
            if (parsed.error) {
              return privateJson(
                { error: parsed.error },
                parsed.status || 400
              );
            }

            const checked = validateAnnouncement(parsed.body);
            if (checked.error) {
              return privateJson({ error: checked.error }, 400);
            }

            const a = checked.value;
            const result = await env.DB.prepare(
              `INSERT INTO announcements
               (title, message, type, status, version, published_at, expires_at)
               VALUES (
                 ?, ?, ?, ?, 1,
                 CASE
                   WHEN ? = 'published'
                     THEN COALESCE(?, CURRENT_TIMESTAMP)
                   ELSE ?
                 END,
                 ?
               )`
            ).bind(
              a.title,
              a.message,
              a.type,
              a.status,
              a.status,
              a.published_at,
              a.published_at,
              a.expires_at
            ).run();

            const announcement = await getAnnouncement(
              env.DB,
              result.meta.last_row_id
            );

            return privateJson(
              {
                success: true,
                announcement,
                message: "Announcement created successfully",
              },
              201
            );
          }

          const announcementMatch = path.match(
            /^\/api\/admin\/announcements\/(\d+)(?:\/(publish|unpublish))?$/
          );

          if (announcementMatch) {
            const id = validPositiveInteger(announcementMatch[1]);
            const action = announcementMatch[2] || "";

            if (!id) {
              return privateJson({ error: "Invalid announcement ID" }, 400);
            }

            const existing = await getAnnouncement(env.DB, id);

            if (!existing) {
              return privateJson({ error: "Announcement not found" }, 404);
            }

            if (!action && request.method === "PUT") {
              const parsed = await readAnnouncementBody(request);
              if (parsed.error) {
                return privateJson(
                  { error: parsed.error },
                  parsed.status || 400
                );
              }

              const checked = validateAnnouncement(parsed.body);
              if (checked.error) {
                return privateJson({ error: checked.error }, 400);
              }

              const a = checked.value;

              await env.DB.prepare(
                `UPDATE announcements
                 SET title = ?,
                     message = ?,
                     type = ?,
                     status = ?,
                     version = version + 1,
                     updated_at = CURRENT_TIMESTAMP,
                     published_at = CASE
                       WHEN ? = 'published'
                         THEN COALESCE(?, CURRENT_TIMESTAMP)
                       ELSE ?
                     END,
                     expires_at = ?
                 WHERE id = ?`
              ).bind(
                a.title,
                a.message,
                a.type,
                a.status,
                a.status,
                a.published_at,
                a.published_at,
                a.expires_at,
                id
              ).run();

              return privateJson({
                success: true,
                announcement: await getAnnouncement(env.DB, id),
                message: "Announcement updated successfully",
              });
            }

            if (action === "publish" && request.method === "POST") {
              const parsed = await readAnnouncementBody(request, false);
              if (parsed.error) {
                return privateJson(
                  { error: parsed.error },
                  parsed.status || 400
                );
              }

              const hasPublishedOverride = Object.prototype.hasOwnProperty.call(
                parsed.body,
                "published_at"
              );
              const hasExpiresOverride = Object.prototype.hasOwnProperty.call(
                parsed.body,
                "expires_at"
              );
              const publishedOverride = parseAnnouncementDate(
                parsed.body.published_at,
                "Publication date"
              );
              if (publishedOverride.error) {
                return privateJson({ error: publishedOverride.error }, 400);
              }

              const expiresOverride = parseAnnouncementDate(
                parsed.body.expires_at,
                "Expiration date"
              );
              if (expiresOverride.error) {
                return privateJson({ error: expiresOverride.error }, 400);
              }

              const existingPublishedTime = storedAnnouncementDateTime(
                existing.published_at
              );
              const effectivePublishedTime = hasPublishedOverride
                ? publishedOverride.time
                : existingPublishedTime !== null &&
                    existingPublishedTime > Date.now()
                  ? existingPublishedTime
                  : Date.now();
              const effectiveExpiresTime = hasExpiresOverride
                ? expiresOverride.time
                : storedAnnouncementDateTime(existing.expires_at);

              if (
                effectiveExpiresTime !== null &&
                effectivePublishedTime !== null &&
                effectiveExpiresTime <= effectivePublishedTime
              ) {
                return privateJson(
                  {
                    error:
                      "Expiration date must be after the publication date",
                  },
                  400
                );
              }

              if (
                effectiveExpiresTime !== null &&
                effectiveExpiresTime <= Date.now() &&
                effectivePublishedTime <= Date.now()
              ) {
                return privateJson(
                  {
                    error:
                      "Expiration date has already passed. Edit the announcement before publishing it.",
                  },
                  400
                );
              }

              await env.DB.prepare(
                `UPDATE announcements
                 SET status = 'published',
                     published_at = CASE
                       WHEN ? = 1 THEN COALESCE(?, CURRENT_TIMESTAMP)
                       WHEN published_at IS NOT NULL
                         AND datetime(published_at) > datetime('now')
                         THEN published_at
                       ELSE CURRENT_TIMESTAMP
                     END,
                     expires_at = CASE WHEN ? = 1 THEN ? ELSE expires_at END,
                     version = version + 1,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?`
              ).bind(
                hasPublishedOverride ? 1 : 0,
                publishedOverride.value,
                hasExpiresOverride ? 1 : 0,
                expiresOverride.value,
                id
              ).run();

              return privateJson({
                success: true,
                announcement: await getAnnouncement(env.DB, id),
                message: "Announcement published successfully",
              });
            }

            if (action === "unpublish" && request.method === "POST") {
              await env.DB.prepare(
                `UPDATE announcements
                 SET status = 'draft',
                     version = version + 1,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?`
              ).bind(id).run();

              return privateJson({
                success: true,
                announcement: await getAnnouncement(env.DB, id),
                message: "Announcement unpublished successfully",
              });
            }

            if (!action && request.method === "DELETE") {
              await env.DB.prepare(
                "DELETE FROM announcements WHERE id = ?"
              ).bind(id).run();

              return privateJson({
                success: true,
                id,
                message: "Announcement deleted successfully",
              });
            }
          }
        } catch (error) {
          if (isMissingAnnouncementsTable(error)) {
            return privateJson(
              {
                error:
                  "Announcement database migration has not been applied yet",
              },
              503
            );
          }

          throw error;
        }
      }

      // GET all catalog titles, including IMDb ratings.
      if (path === "/api/titles" && request.method === "GET") {
        const result = await env.DB.prepare(
          `SELECT id, title, category, year, poster_url,
                  watch_url, download_url, quality, imdb_rating, created_at,
                  director, runtime_minutes, language, trailer_url, "cast"
           FROM titles
           ORDER BY created_at DESC, id DESC`
        ).all();

        return json(result.results);
      }

      // ADD a catalog title.
      if (path === "/api/titles" && request.method === "POST") {
        const parsed = await readBody(request);
        if (parsed.error) return json({ error: parsed.error }, 400);

        const checked = validateTitle(parsed.body);
        if (checked.error) return json({ error: checked.error }, 400);

        const t = checked.value;

        const badChoice = await checkTaxonomyChoices(env.DB, t);
        if (badChoice) return json({ error: badChoice }, 400);

        const result = await env.DB.prepare(
          `INSERT INTO titles
           (title, category, year, poster_url, watch_url,
            download_url, quality, imdb_rating, description, backdrop_url,
            director, runtime_minutes, language, trailer_url, "cast")
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          t.title,
          t.category,
          t.year,
          t.poster_url,
          t.watch_url,
          t.download_url,
          t.quality,
          t.imdb_rating,
          t.description ?? null,
          t.backdrop_url ?? null,
          t.director ?? null,
          t.runtime_minutes ?? null,
          t.language ?? null,
          t.trailer_url ?? null,
          t.cast ?? null
        ).run();

        await saveTaxonomyChoices(env.DB, result.meta.last_row_id, t, true);

        return json({
          success: true,
          id: result.meta.last_row_id,
          message: "Title added successfully",
        }, 201);
      }

      // GET, EDIT or DELETE one catalog title.
      let match = path.match(/^\/api\/titles\/(\d+)$/);

      if (match) {
        const id = validPositiveInteger(match[1]);
        if (!id) return json({ error: "Invalid title ID" }, 400);

        if (request.method === "GET") {
          const item = await env.DB.prepare(
            "SELECT * FROM titles WHERE id = ?"
          ).bind(id).first();

          if (!item) return json({ error: "Title not found" }, 404);

          return json({ ...item, ...(await readTitleTaxonomy(env.DB, id)) });
        }

        if (request.method === "PUT") {
          const parsed = await readBody(request);
          if (parsed.error) return json({ error: parsed.error }, 400);

          const checked = validateTitle(parsed.body);
          if (checked.error) return json({ error: checked.error }, 400);

          if (!(await exists(env.DB, "titles", id))) {
            return json({ error: "Title not found" }, 404);
          }

          const t = checked.value;

          const badChoice = await checkTaxonomyChoices(env.DB, t);
          if (badChoice) return json({ error: badChoice }, 400);

          await env.DB.prepare(
            `UPDATE titles
             SET title = ?, category = ?, year = ?, poster_url = ?,
                 watch_url = ?, download_url = ?, quality = ?,
                 imdb_rating = ?,
                 description = CASE WHEN ? = 1 THEN ? ELSE description END,
                 backdrop_url = CASE WHEN ? = 1 THEN ? ELSE backdrop_url END,
                 director = CASE WHEN ? = 1 THEN ? ELSE director END,
                 runtime_minutes = CASE WHEN ? = 1 THEN ? ELSE runtime_minutes END,
                 language = CASE WHEN ? = 1 THEN ? ELSE language END,
                 trailer_url = CASE WHEN ? = 1 THEN ? ELSE trailer_url END,
                 "cast" = CASE WHEN ? = 1 THEN ? ELSE "cast" END
             WHERE id = ?`
          ).bind(
            t.title,
            t.category,
            t.year,
            t.poster_url,
            t.watch_url,
            t.download_url,
            t.quality,
            t.imdb_rating,
            t.description !== undefined ? 1 : 0,
            t.description ?? null,
            t.backdrop_url !== undefined ? 1 : 0,
            t.backdrop_url ?? null,
            t.director !== undefined ? 1 : 0,
            t.director ?? null,
            t.runtime_minutes !== undefined ? 1 : 0,
            t.runtime_minutes ?? null,
            t.language !== undefined ? 1 : 0,
            t.language ?? null,
            t.trailer_url !== undefined ? 1 : 0,
            t.trailer_url ?? null,
            t.cast !== undefined ? 1 : 0,
            t.cast ?? null,
            id
          ).run();

          await saveTaxonomyChoices(env.DB, id, t, false);

          return json({
            success: true,
            id,
            message: "Title updated successfully",
          });
        }

        if (request.method === "DELETE") {
          if (!(await exists(env.DB, "titles", id))) {
            return json({ error: "Title not found" }, 404);
          }

          await env.DB.prepare(
            `DELETE FROM episodes
             WHERE season_id IN (
               SELECT id FROM seasons WHERE title_id = ?
             )`
          ).bind(id).run();

          await env.DB.prepare(
            "DELETE FROM seasons WHERE title_id = ?"
          ).bind(id).run();

          for (const tax of [GENRE_TAX, CATEGORY_TAX]) {
            try {
              await env.DB.prepare(
                `DELETE FROM ${tax.link} WHERE title_id = ?`
              ).bind(id).run();
            } catch {
              // table not created yet: nothing to clean up
            }
          }

          await env.DB.prepare(
            "DELETE FROM titles WHERE id = ?"
          ).bind(id).run();

          return json({
            success: true,
            id,
            message: "Title deleted successfully",
          });
        }
      }

      // LIST or ADD seasons belonging to a title.
      match = path.match(/^\/api\/titles\/(\d+)\/seasons$/);

      if (match) {
        const titleId = validPositiveInteger(match[1]);
        if (!titleId) return json({ error: "Invalid title ID" }, 400);

        if (request.method === "GET") {
          const result = await env.DB.prepare(
            `SELECT id, title_id, season_number, created_at
             FROM seasons
             WHERE title_id = ?
             ORDER BY season_number ASC`
          ).bind(titleId).all();

          return json(result.results);
        }

        if (request.method === "POST") {
          const parsed = await readBody(request);
          if (parsed.error) return json({ error: parsed.error }, 400);

          const checked = validateSeason(parsed.body);
          if (checked.error) return json({ error: checked.error }, 400);

          const parent = await env.DB.prepare(
            "SELECT id, category FROM titles WHERE id = ?"
          ).bind(titleId).first();

          if (!parent) return json({ error: "Title not found" }, 404);

          if (!["TV Series", "Anime"].includes(parent.category)) {
            return json({
              error: "Seasons can only be added to TV Series or Anime",
            }, 400);
          }

          const result = await env.DB.prepare(
            `INSERT INTO seasons (title_id, season_number)
             VALUES (?, ?)`
          ).bind(titleId, checked.value.season_number).run();

          return json({
            success: true,
            id: result.meta.last_row_id,
            title_id: titleId,
            season_number: checked.value.season_number,
          }, 201);
        }
      }

      // GET, EDIT or DELETE a season.
      match = path.match(/^\/api\/seasons\/(\d+)$/);

      if (match) {
        const id = validPositiveInteger(match[1]);
        if (!id) return json({ error: "Invalid season ID" }, 400);

        if (request.method === "GET") {
          const item = await env.DB.prepare(
            "SELECT * FROM seasons WHERE id = ?"
          ).bind(id).first();

          return item
            ? json(item)
            : json({ error: "Season not found" }, 404);
        }

        if (request.method === "PUT") {
          const parsed = await readBody(request);
          if (parsed.error) return json({ error: parsed.error }, 400);

          const checked = validateSeason(parsed.body);
          if (checked.error) return json({ error: checked.error }, 400);

          if (!(await exists(env.DB, "seasons", id))) {
            return json({ error: "Season not found" }, 404);
          }

          await env.DB.prepare(
            "UPDATE seasons SET season_number = ? WHERE id = ?"
          ).bind(checked.value.season_number, id).run();

          return json({
            success: true,
            id,
            message: "Season updated successfully",
          });
        }

        if (request.method === "DELETE") {
          if (!(await exists(env.DB, "seasons", id))) {
            return json({ error: "Season not found" }, 404);
          }

          await env.DB.prepare(
            "DELETE FROM episodes WHERE season_id = ?"
          ).bind(id).run();

          await env.DB.prepare(
            "DELETE FROM seasons WHERE id = ?"
          ).bind(id).run();

          return json({
            success: true,
            id,
            message: "Season deleted successfully",
          });
        }
      }

      // LIST or ADD episodes belonging to a season.
      match = path.match(/^\/api\/seasons\/(\d+)\/episodes$/);

      if (match) {
        const seasonId = validPositiveInteger(match[1]);
        if (!seasonId) return json({ error: "Invalid season ID" }, 400);

        if (request.method === "GET") {
          const result = await env.DB.prepare(
            `SELECT id, season_id, episode_number, title,
                    watch_url, download_url, created_at
             FROM episodes
             WHERE season_id = ?
             ORDER BY episode_number ASC`
          ).bind(seasonId).all();

          return json(result.results);
        }

        if (request.method === "POST") {
          const parsed = await readBody(request);
          if (parsed.error) return json({ error: parsed.error }, 400);

          const checked = validateEpisode(parsed.body);
          if (checked.error) return json({ error: checked.error }, 400);

          if (!(await exists(env.DB, "seasons", seasonId))) {
            return json({ error: "Season not found" }, 404);
          }

          const e = checked.value;

          const result = await env.DB.prepare(
            `INSERT INTO episodes
             (season_id, episode_number, title, watch_url, download_url)
             VALUES (?, ?, ?, ?, ?)`
          ).bind(
            seasonId,
            e.episode_number,
            e.title,
            e.watch_url,
            e.download_url
          ).run();

          return json({
            success: true,
            id: result.meta.last_row_id,
            season_id: seasonId,
            episode_number: e.episode_number,
          }, 201);
        }
      }

      // GET, EDIT or DELETE an episode.
      match = path.match(/^\/api\/episodes\/(\d+)$/);

      if (match) {
        const id = validPositiveInteger(match[1]);
        if (!id) return json({ error: "Invalid episode ID" }, 400);

        if (request.method === "GET") {
          const item = await env.DB.prepare(
            "SELECT * FROM episodes WHERE id = ?"
          ).bind(id).first();

          return item
            ? json(item)
            : json({ error: "Episode not found" }, 404);
        }

        if (request.method === "PUT") {
          const parsed = await readBody(request);
          if (parsed.error) return json({ error: parsed.error }, 400);

          const checked = validateEpisode(parsed.body);
          if (checked.error) return json({ error: checked.error }, 400);

          if (!(await exists(env.DB, "episodes", id))) {
            return json({ error: "Episode not found" }, 404);
          }

          const e = checked.value;

          await env.DB.prepare(
            `UPDATE episodes
             SET episode_number = ?, title = ?, watch_url = ?,
                 download_url = ?
             WHERE id = ?`
          ).bind(
            e.episode_number,
            e.title,
            e.watch_url,
            e.download_url,
            id
          ).run();

          return json({
            success: true,
            id,
            message: "Episode updated successfully",
          });
        }

        if (request.method === "DELETE") {
          if (!(await exists(env.DB, "episodes", id))) {
            return json({ error: "Episode not found" }, 404);
          }

          await env.DB.prepare(
            "DELETE FROM episodes WHERE id = ?"
          ).bind(id).run();

          return json({
            success: true,
            id,
            message: "Episode deleted successfully",
          });
        }
      }

      /* ---------- GENRES AND CUSTOM CATEGORIES ---------- */
      // Reading the lists is public (names only). Every change needs the
      // admin password, which is checked at the top for all POST/PUT/DELETE.

      const taxonomyFor = (name) =>
        name === "genres" ? GENRE_TAX : CATEGORY_TAX;

      // List all, or create one.
      match = path.match(/^\/api\/(genres|custom-categories)$/);

      if (match) {
        const tax = taxonomyFor(match[1]);

        if (request.method === "GET") {
          const result = await env.DB.prepare(
            `SELECT x.id, x.name, COUNT(l.title_id) AS title_count
             FROM ${tax.table} x
             LEFT JOIN ${tax.link} l ON l.${tax.column} = x.id
             GROUP BY x.id, x.name
             ORDER BY x.name COLLATE NOCASE`
          ).all();

          return json(result.results);
        }

        if (request.method === "POST") {
          const parsed = await readBody(request);
          if (parsed.error) return json({ error: parsed.error }, 400);

          const cleaned = cleanTaxonomyName(parsed.body.name, tax);
          if (cleaned.error) return json({ error: cleaned.error }, 400);

          const duplicate = await env.DB.prepare(
            `SELECT id FROM ${tax.table} WHERE name = ? COLLATE NOCASE`
          ).bind(cleaned.name).first();

          if (duplicate) {
            return json({ error: `${tax.label} "${cleaned.name}" already exists` }, 409);
          }

          try {
            const result = await env.DB.prepare(
              `INSERT INTO ${tax.table} (name) VALUES (?)`
            ).bind(cleaned.name).run();

            return json({
              success: true,
              id: result.meta.last_row_id,
              name: cleaned.name,
            }, 201);
          } catch (error) {
            if (error && error.message && error.message.includes("UNIQUE")) {
              return json({ error: `${tax.label} "${cleaned.name}" already exists` }, 409);
            }
            throw error;
          }
        }
      }

      // Rename or delete one. Deleting only removes the links, never the titles.
      match = path.match(/^\/api\/(genres|custom-categories)\/(\d+)$/);

      if (match) {
        const tax = taxonomyFor(match[1]);
        const id = validPositiveInteger(match[2]);
        if (!id) return json({ error: `Invalid ${tax.label.toLowerCase()} ID` }, 400);

        if (request.method === "PUT") {
          const parsed = await readBody(request);
          if (parsed.error) return json({ error: parsed.error }, 400);

          const cleaned = cleanTaxonomyName(parsed.body.name, tax);
          if (cleaned.error) return json({ error: cleaned.error }, 400);

          if (!(await exists(env.DB, tax.table, id))) {
            return json({ error: `${tax.label} not found` }, 404);
          }

          const duplicate = await env.DB.prepare(
            `SELECT id FROM ${tax.table} WHERE name = ? COLLATE NOCASE AND id != ?`
          ).bind(cleaned.name, id).first();

          if (duplicate) {
            return json({ error: `${tax.label} "${cleaned.name}" already exists` }, 409);
          }

          try {
            await env.DB.prepare(
              `UPDATE ${tax.table} SET name = ? WHERE id = ?`
            ).bind(cleaned.name, id).run();
          } catch (error) {
            if (error && error.message && error.message.includes("UNIQUE")) {
              return json({ error: `${tax.label} "${cleaned.name}" already exists` }, 409);
            }
            throw error;
          }

          return json({ success: true, id, name: cleaned.name });
        }

        if (request.method === "DELETE") {
          if (!(await exists(env.DB, tax.table, id))) {
            return json({ error: `${tax.label} not found` }, 404);
          }

          await env.DB.batch([
            env.DB.prepare(
              `DELETE FROM ${tax.link} WHERE ${tax.column} = ?`
            ).bind(id),
            env.DB.prepare(
              `DELETE FROM ${tax.table} WHERE id = ?`
            ).bind(id),
          ]);

          return json({
            success: true,
            id,
            message: `${tax.label} deleted. Titles were not changed.`,
          });
        }
      }

      // Titles that belong to a genre or custom category: list or add several.
      match = path.match(/^\/api\/(genres|custom-categories)\/(\d+)\/titles$/);

      if (match) {
        const tax = taxonomyFor(match[1]);
        const id = validPositiveInteger(match[2]);
        if (!id) return json({ error: `Invalid ${tax.label.toLowerCase()} ID` }, 400);

        if (request.method === "GET") {
          if (!(await exists(env.DB, tax.table, id))) {
            return json({ error: `${tax.label} not found` }, 404);
          }

          const result = await env.DB.prepare(
            `SELECT t.id, t.title, t.category, t.year
             FROM ${tax.link} l
             JOIN titles t ON t.id = l.title_id
             WHERE l.${tax.column} = ?
             ORDER BY t.title COLLATE NOCASE`
          ).bind(id).all();

          return json(result.results);
        }

        if (request.method === "POST") {
          const parsed = await readBody(request);
          if (parsed.error) return json({ error: parsed.error }, 400);

          const list = parseIdList(
            parsed.body.title_ids,
            "Titles",
            MAX_TITLES_PER_REQUEST
          );

          if (list.error) return json({ error: list.error }, 400);

          if (!list.ids || list.ids.length === 0) {
            return json({ error: "Choose at least one title" }, 400);
          }

          if (!(await exists(env.DB, tax.table, id))) {
            return json({ error: `${tax.label} not found` }, 404);
          }

          if (!(await allIdsExist(env.DB, "titles", list.ids))) {
            return json({ error: "One or more selected titles do not exist" }, 400);
          }

          await env.DB.batch(
            list.ids.map((titleId) =>
              env.DB.prepare(
                `INSERT OR IGNORE INTO ${tax.link} (title_id, ${tax.column})
                 VALUES (?, ?)`
              ).bind(titleId, id)
            )
          );

          return json({ success: true, id, added: list.ids.length }, 201);
        }
      }

      // Take one title out of a genre or custom category (the title itself stays).
      match = path.match(
        /^\/api\/(genres|custom-categories)\/(\d+)\/titles\/(\d+)$/
      );

      if (match && request.method === "DELETE") {
        const tax = taxonomyFor(match[1]);
        const id = validPositiveInteger(match[2]);
        const titleId = validPositiveInteger(match[3]);

        if (!id || !titleId) return json({ error: "Invalid ID" }, 400);

        if (!(await exists(env.DB, tax.table, id))) {
          return json({ error: `${tax.label} not found` }, 404);
        }

        await env.DB.prepare(
          `DELETE FROM ${tax.link} WHERE ${tax.column} = ? AND title_id = ?`
        ).bind(id, titleId).run();

        return json({ success: true, id, title_id: titleId });
      }

      /* ---------- VISITOR REPORTS ---------- */

      // PUBLIC: a visitor submits a report. This is the only open report route.
      if (path === "/api/reports" && request.method === "POST") {
        const declaredSize = Number(request.headers.get("Content-Length") || 0);

        if (declaredSize > 10000) {
          return json({ error: "Request is too large" }, 413);
        }

        const parsed = await readBody(request);
        if (parsed.error) return json({ error: parsed.error }, 400);

        const checked = validateReport(parsed.body);

        // Bots that fill the hidden field get a normal-looking reply,
        // but nothing is saved.
        if (checked.spam) {
          return json({
            success: true,
            message: "Report submitted successfully",
          }, 201);
        }

        if (checked.error) return json({ error: checked.error }, 400);

        const r = checked.value;
        const visitor = await hashVisitor(request);

        const perVisitor = await env.DB.prepare(
          `SELECT COUNT(*) AS total FROM reports
           WHERE ip_hash = ? AND created_at >= datetime('now', '-1 hour')`
        ).bind(visitor).first();

        if (perVisitor && perVisitor.total >= REPORT_MAX_PER_IP_PER_HOUR) {
          return json({
            error: "Too many reports. Please try again later.",
          }, 429);
        }

        const overall = await env.DB.prepare(
          `SELECT COUNT(*) AS total FROM reports
           WHERE created_at >= datetime('now', '-1 hour')`
        ).first();

        if (overall && overall.total >= REPORT_MAX_TOTAL_PER_HOUR) {
          return json({
            error: "Too many reports right now. Please try again later.",
          }, 429);
        }

        const repeated = await env.DB.prepare(
          `SELECT id FROM reports
           WHERE ip_hash = ?
             AND lower(content_name) = lower(?)
             AND problem_type = ?
             AND created_at >= datetime('now', '-1 day')
           LIMIT 1`
        ).bind(visitor, r.content_name, r.problem_type).first();

        if (repeated) {
          return json({
            error: "You already reported this problem. Thank you!",
          }, 429);
        }

        await env.DB.prepare(
          `INSERT INTO reports
           (content_type, content_name, problem_type, description, status, ip_hash)
           VALUES (?, ?, ?, ?, 'Pending', ?)`
        ).bind(
          r.content_type,
          r.content_name,
          r.problem_type,
          r.description,
          visitor
        ).run();

        return json({
          success: true,
          message: "Report submitted successfully",
        }, 201);
      }

      // ADMIN ONLY (password already checked above): list reports.
      if (path === "/api/reports" && request.method === "GET") {
        const where = [];
        const values = [];

        const statusFilter = url.searchParams.get("status");
        const typeFilter = url.searchParams.get("content_type");

        if (statusFilter && REPORT_STATUSES.includes(statusFilter)) {
          where.push("status = ?");
          values.push(statusFilter);
        }

        if (typeFilter && REPORT_CONTENT_TYPES.includes(typeFilter)) {
          where.push("content_type = ?");
          values.push(typeFilter);
        }

        const result = await env.DB.prepare(
          `SELECT id, content_type, content_name, problem_type,
                  description, status, created_at
           FROM reports
           ${where.length ? "WHERE " + where.join(" AND ") : ""}
           ORDER BY created_at DESC, id DESC
           LIMIT 500`
        ).bind(...values).all();

        return privateJson(result.results);
      }

      // ADMIN ONLY: change status or delete one report.
      match = path.match(/^\/api\/reports\/(\d+)$/);

      if (match) {
        const id = validPositiveInteger(match[1]);
        if (!id) return json({ error: "Invalid report ID" }, 400);

        if (request.method === "PUT") {
          const parsed = await readBody(request);
          if (parsed.error) return json({ error: parsed.error }, 400);

          const status =
            typeof parsed.body.status === "string"
              ? parsed.body.status.trim()
              : "";

          if (!REPORT_STATUSES.includes(status)) {
            return json({
              error: "Status must be Pending, Reviewing, Fixed or Rejected",
            }, 400);
          }

          if (!(await exists(env.DB, "reports", id))) {
            return json({ error: "Report not found" }, 404);
          }

          await env.DB.prepare(
            "UPDATE reports SET status = ? WHERE id = ?"
          ).bind(status, id).run();

          return privateJson({
            success: true,
            id,
            status,
            message: "Report status updated successfully",
          });
        }

        if (request.method === "DELETE") {
          if (!(await exists(env.DB, "reports", id))) {
            return json({ error: "Report not found" }, 404);
          }

          await env.DB.prepare(
            "DELETE FROM reports WHERE id = ?"
          ).bind(id).run();

          return privateJson({
            success: true,
            id,
            message: "Report deleted successfully",
          });
        }
      }

      /* ---------- TITLE REQUESTS ---------- */

      // PUBLIC: visitors may submit a title request.
      if (path === "/api/requests" && request.method === "POST") {
        const declaredSize = Number(request.headers.get("Content-Length") || 0);

        if (declaredSize > 10000) {
          return json({ error: "Request is too large" }, 413);
        }

        const parsed = await readBody(request);
        if (parsed.error) return json({ error: parsed.error }, 400);

        const checked = validateRequest(parsed.body);

        // Bots that fill the hidden field get a normal-looking reply,
        // but nothing is saved.
        if (checked.spam) {
          return json({
            success: true,
            message: "Request submitted successfully",
          }, 201);
        }

        if (checked.error) return json({ error: checked.error }, 400);

        const r = checked.value;
        const visitor = await hashVisitor(request);

        const perVisitor = await env.DB.prepare(
          `SELECT COUNT(*) AS total FROM requests
           WHERE ip_hash = ? AND created_at >= datetime('now', '-1 hour')`
        ).bind(visitor).first();

        if (perVisitor && perVisitor.total >= REQUEST_MAX_PER_IP_PER_HOUR) {
          return json({
            error: "Too many requests. Please try again later.",
          }, 429);
        }

        const overall = await env.DB.prepare(
          `SELECT COUNT(*) AS total FROM requests
           WHERE created_at >= datetime('now', '-1 hour')`
        ).first();

        if (overall && overall.total >= REQUEST_MAX_TOTAL_PER_HOUR) {
          return json({
            error: "Too many requests right now. Please try again later.",
          }, 429);
        }

        const repeated = await env.DB.prepare(
          `SELECT id FROM requests
           WHERE ip_hash = ?
             AND lower(title) = lower(?)
             AND created_at >= datetime('now', '-1 day')
           LIMIT 1`
        ).bind(visitor, r.title).first();

        if (repeated) {
          return json({
            error: "You already requested this title. Thank you!",
          }, 429);
        }

        await env.DB.prepare(
          `INSERT INTO requests
           (title, category, year, note, status, ip_hash)
           VALUES (?, ?, ?, ?, 'Pending', ?)`
        ).bind(r.title, r.category, r.year, r.note, visitor).run();

        return json({
          success: true,
          message: "Request submitted successfully",
        }, 201);
      }

      // ADMIN ONLY (password already checked above): list requests.
      if (path === "/api/requests" && request.method === "GET") {
        const where = [];
        const values = [];

        const statusFilter = url.searchParams.get("status");

        if (statusFilter && REQUEST_STATUSES.includes(statusFilter)) {
          where.push("status = ?");
          values.push(statusFilter);
        }

        const result = await env.DB.prepare(
          `SELECT id, title, category, year, note, status, created_at
           FROM requests
           ${where.length ? "WHERE " + where.join(" AND ") : ""}
           ORDER BY created_at DESC, id DESC
           LIMIT 500`
        ).bind(...values).all();

        return privateJson(result.results);
      }

      // ADMIN ONLY: change status or delete one request.
      match = path.match(/^\/api\/requests\/(\d+)$/);

      if (match) {
        const id = validPositiveInteger(match[1]);
        if (!id) return json({ error: "Invalid request ID" }, 400);

        if (request.method === "PUT") {
          const parsed = await readBody(request);
          if (parsed.error) return json({ error: parsed.error }, 400);

          const status =
            typeof parsed.body.status === "string"
              ? parsed.body.status.trim()
              : "";

          if (!REQUEST_STATUSES.includes(status)) {
            return json({
              error: "Status must be Pending, Added or Rejected",
            }, 400);
          }

          if (!(await exists(env.DB, "requests", id))) {
            return json({ error: "Request not found" }, 404);
          }

          await env.DB.prepare(
            "UPDATE requests SET status = ? WHERE id = ?"
          ).bind(status, id).run();

          return privateJson({
            success: true,
            id,
            status,
            message: "Request status updated successfully",
          });
        }

        if (request.method === "DELETE") {
          if (!(await exists(env.DB, "requests", id))) {
            return json({ error: "Request not found" }, 404);
          }

          await env.DB.prepare(
            "DELETE FROM requests WHERE id = ?"
          ).bind(id).run();

          return privateJson({
            success: true,
            id,
            message: "Request deleted successfully",
          });
        }
      }

      return json({ error: "Route not found or method not allowed" }, 404);
    } catch (error) {
      console.error("KaiFlix API error:", error);

      if (
        error &&
        error.message &&
        error.message.includes("UNIQUE constraint failed")
      ) {
        return json({
          error: "This season or episode number already exists in this parent",
        }, 409);
      }

      return json({
        error: "Server error while processing the request",
      }, 500);
    }
  },
};
