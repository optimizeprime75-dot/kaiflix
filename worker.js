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

// Watch links may be pasted as a whole iframe embed code in admin;
// store only its src. Plain links pass through validUrl unchanged.
function validWatchUrl(value) {
  if (typeof value === "string") {
    const iframe = value.match(/<iframe\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    if (iframe) value = (iframe[1] || iframe[2] || iframe[3] || "").replace(/&amp;/gi, "&");
  }
  return validUrl(value);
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
  const watch_url = validWatchUrl(body.watch_url);
  const download_url = validUrl(body.download_url);

  if (poster_url === false || watch_url === false || download_url === false) {
    return { error: "URLs must be valid HTTP or HTTPS links" };
  }

  const quality = body.quality || "WEB-DL";

  if (!["WEB-DL", "Web-Rip", "HALL PRINT", "HallPrint-HDTC"].includes(quality)) {
    return { error: "Quality must be WEB-DL, Web-Rip, HALL PRINT or HallPrint-HDTC" };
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

  const watch_url = validWatchUrl(body.watch_url);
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

// Latest Added follows titles.latest_at: set when a title is added and
// bumped only when a Watch/Download link really changes (title or episode).
// If migration 0014 has not run yet, writes/reads fall back to created_at
// behaviour instead of breaking the site.
function isMissingLatestAt(error) {
  return /latest_at|no such column/i.test(String(error?.message || error || ""));
}

async function bumpTitleLatest(db, titleId) {
  try {
    await db.prepare(
      "UPDATE titles SET latest_at = CURRENT_TIMESTAMP WHERE id = ?"
    ).bind(titleId).run();
  } catch (error) {
    if (!isMissingLatestAt(error)) throw error;
  }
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
    let result;
    try {
      result = await env.DB.prepare(
        `SELECT id, created_at, latest_at FROM titles
         ORDER BY id ASC
         LIMIT ${SITEMAP_MAX_URLS - 1}`
      ).all();
    } catch (error) {
      if (!isMissingLatestAt(error)) throw error;
      result = await env.DB.prepare(
        `SELECT id, created_at FROM titles
         ORDER BY id ASC
         LIMIT ${SITEMAP_MAX_URLS - 1}`
      ).all();
    }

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
    const stamp = row.latest_at || row.created_at;
    const day = typeof stamp === "string" ? stamp.slice(0, 10) : "";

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
    const stamp = row.latest_at || row.created_at;
    const day = typeof stamp === "string" ? stamp.slice(0, 10) : "";
    entries.push(
      `  <url>\n    <loc>${SITE_URL}/title/${id}</loc>` +
        (/^\d{4}-\d{2}-\d{2}$/.test(day) ? `\n    <lastmod>${day}</lastmod>` : "") +
        `\n  </url>`
    );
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
    // The homepage tags in index.html must not survive onto a title, player
    // or not-found page: duplicates would fight the tags injected below.
    .replace(/<meta\s+name=["'](?:description|robots|twitter:[^"']*)["'][^>]*>\s*/gi, "")
    .replace(/<meta\s+property=["']og:[^"']*["'][^>]*>\s*/gi, "")
    .replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, "")
    .replace(/<script\s+type=["']application\/ld\+json["']\s+id=["']seo-jsonld["'][\s\S]*?<\/script>\s*/i, "")
    .replace(/<\/head>/i, () => `${tags}\n</head>`);
}

// Meta description for a title: its own description cut at a word boundary,
// or a short generated line when it has none. Mirrored in index.html
// (seoSummaryFor) so in-app navigation shows the same summary.
function seoSummary(row) {
  const name = plainText(row.title) || "KaiFlix";
  const year = Number.isInteger(row.year) ? row.year : null;
  let summary = plainText(row.description);

  if (summary.length > 155) {
    summary = summary.slice(0, 154);
    const cut = summary.lastIndexOf(" ");
    if (cut > 80) summary = summary.slice(0, cut);
    summary = summary.trimEnd() + "…";
  }

  if (!summary) {
    summary = `${name}${year ? ` (${year})` : ""} — ${plainText(row.category) || "Title"} on KaiFlix.`;
  }

  return summary;
}

function seoPeople(value, limit) {
  return plainText(value)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, limit)
    .map((name) => ({ "@type": "Person", name }));
}

// Movie/TVSeries + breadcrumb structured data, built only from fields the
// detail page already shows. The IMDb rating is deliberately not marked up
// as an aggregateRating: it is IMDb's score, not a KaiFlix rating with a
// review count, and inventing one would be misleading markup.
function titleJsonLdTag(row, genreNames, address, summary, poster) {
  const name = plainText(row.title) || "KaiFlix";
  const isMovie = row.category === "Movie";

  const work = {
    "@type": isMovie ? "Movie" : "TVSeries",
    name,
    url: address,
    description: plainText(row.description).slice(0, 500) || summary,
  };

  if (poster) work.image = poster;
  if (Number.isInteger(row.year)) work.datePublished = String(row.year);
  if (genreNames.length) work.genre = genreNames;

  const directors = seoPeople(row.director, 5);
  if (directors.length) work.director = directors;

  const actors = seoPeople(row.cast, 10);
  if (actors.length) work.actor = actors;

  if (isMovie && Number.isInteger(row.runtime_minutes) && row.runtime_minutes > 0) {
    work.duration = `PT${row.runtime_minutes}M`;
  }

  if (plainText(row.language)) work.inLanguage = plainText(row.language);

  const data = {
    "@context": "https://schema.org",
    "@graph": [
      work,
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
          { "@type": "ListItem", position: 2, name, item: address },
        ],
      },
    ],
  };

  // Escape "<" so a title or description can never close the script tag.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<script type="application/ld+json" id="seo-jsonld">${json}</script>`;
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
        `SELECT id, title, category, year, poster_url, description,
                director, runtime_minutes, language, "cast"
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
  const summary = seoSummary(row);
  const pageTitle = `${name}${year ? ` (${year})` : ""} | KaiFlix`;
  const poster = validUrl(row.poster_url);

  // Genres for the structured data: one small indexed query. A taxonomy
  // problem must never break the page, so this falls back to no genres.
  let genreNames = [];
  try {
    const result = await env.DB.prepare(
      `SELECT x.name FROM title_genres l
       JOIN genres x ON x.id = l.genre_id
       WHERE l.title_id = ?
       ORDER BY x.name COLLATE NOCASE`
    ).bind(row.id).all();
    genreNames = result.results.map((g) => plainText(g.name)).filter(Boolean);
  } catch {
    genreNames = [];
  }

  const tags = [
    `<meta name="description" content="${escapeHtml(summary)}">`,
    `<meta name="robots" content="index, follow, max-image-preview:large">`,
    `<link rel="canonical" href="${address}">`,
    `<meta property="og:site_name" content="KaiFlix">`,
    `<meta property="og:type" content="${category === "Movie" ? "video.movie" : "video.tv_show"}">`,
    `<meta property="og:title" content="${escapeHtml(pageTitle)}">`,
    `<meta property="og:description" content="${escapeHtml(summary)}">`,
    `<meta property="og:url" content="${address}">`,
    poster ? `<meta property="og:image" content="${escapeHtml(poster)}">` : "",
    poster ? `<meta property="og:image:alt" content="${escapeHtml(name)} poster">` : "",
    `<meta name="twitter:card" content="${poster ? "summary_large_image" : "summary"}">`,
    `<meta name="twitter:title" content="${escapeHtml(pageTitle)}">`,
    `<meta name="twitter:description" content="${escapeHtml(summary)}">`,
    poster ? `<meta name="twitter:image" content="${escapeHtml(poster)}">` : "",
    poster ? `<meta name="twitter:image:alt" content="${escapeHtml(name)} poster">` : "",
    titleJsonLdTag(row, genreNames, address, summary, poster),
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
    params.set("append_to_response", "credits,videos,external_ids");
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


/* ---------- ADMIN IMDb RATING (OMDb, server key, admin only) ----------
   TMDB has no IMDb rating; its detail record carries the IMDb id
   (movie: imdb_id, TV: external_ids.imdb_id). This endpoint turns
   that id into a rating through OMDb. The OMDB_API_KEY secret stays
   on the server and is never sent to the browser. Without the secret
   it answers configured:false and the admin panel simply leaves the
   rating for manual entry.
   GET /api/admin/imdb-rating?imdb_id=tt1234567                  */
async function handleAdminImdbRating(request, env, url) {
  if (request.method !== "GET") {
    return privateJson({ error: "Method not allowed" }, 405);
  }
  const imdbId = (url.searchParams.get("imdb_id") || "").trim();
  if (!/^tt\d{7,10}$/.test(imdbId)) {
    return privateJson({ error: "Invalid IMDb id" }, 400);
  }
  const key = env.OMDB_API_KEY;
  if (!key) {
    return privateJson({
      configured: false,
      error: "IMDb rating lookup is not configured on the server. Add the OMDB_API_KEY secret in Cloudflare, then try again.",
    }, 503);
  }
  let response;
  try {
    response = await fetch(
      "https://www.omdbapi.com/?i=" + encodeURIComponent(imdbId) +
      "&apikey=" + encodeURIComponent(key),
      { headers: { Accept: "application/json" } }
    );
  } catch {
    return privateJson({ configured: true, error: "Could not reach OMDb. Try again in a moment." }, 502);
  }
  if (response.status === 429) {
    return privateJson({ configured: true, error: "OMDb rate limit hit. Wait a moment and try again." }, 429);
  }
  if (response.status === 401) {
    return privateJson({
      configured: true,
      error: "OMDb rejected the server API key (401). Check the OMDB_API_KEY secret in Cloudflare.",
    }, 502);
  }
  if (!response.ok) {
    return privateJson({ configured: true, error: "OMDb request failed (" + response.status + "). Try again in a moment." }, 502);
  }
  let data;
  try { data = await response.json(); }
  catch {
    return privateJson({ configured: true, error: "OMDb sent an unreadable response. Try again." }, 502);
  }
  if (!data || typeof data !== "object" || data.Response !== "True") {
    return privateJson({ configured: true, error: "OMDb could not find that IMDb id." }, 404);
  }
  const rating = Number(data.imdbRating);
  return privateJson({
    configured: true,
    imdb_id: imdbId,
    rating: Number.isFinite(rating) && rating >= 0 && rating <= 10
      ? Math.round(rating * 10) / 10 : null,
  });
}

/* ---------- USER ACCOUNTS (email+password and Google) ---------- */

const SESSION_COOKIE = "kaiflix_session";
const SESSION_DAYS = 30;

function bytesToHex(bytes) {
  return [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
}
function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(digest));
}
async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: hexToBytes(saltHex), iterations: 100000, hash: "SHA-256" },
    key, 256);
  return bytesToHex(new Uint8Array(bits));
}
function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function publicUser(row) {
  return { id: row.id, email: row.email, name: row.name || "",
           google: Boolean(row.google_sub), created_at: row.created_at };
}
function sessionCookie(token, maxAgeSeconds) {
  return SESSION_COOKIE + "=" + token + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + maxAgeSeconds;
}
async function createSession(env, userId) {
  const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Hex(token);
  await env.DB.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))"
  ).bind(tokenHash, userId, "+" + SESSION_DAYS + " days").run();
  return token;
}
function readSessionToken(request) {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(new RegExp("(?:^|;\\s*)" + SESSION_COOKIE + "=([a-f0-9]{64})"));
  return match ? match[1] : null;
}
async function currentUser(request, env) {
  const token = readSessionToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.google_sub, u.created_at, u.banned
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND datetime(s.expires_at) > datetime('now')`
  ).bind(tokenHash).first();
  return row || null;
}
async function authRateLimited(request, env, kind, limit) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipHash = await sha256Hex("kaiflix-auth:" + ip);
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM auth_attempts
     WHERE ip_hash = ? AND kind = ? AND created_at >= datetime('now', '-1 hour')`
  ).bind(ipHash, kind).first();
  if (row && row.c >= limit) return true;
  await env.DB.prepare(
    "INSERT INTO auth_attempts (ip_hash, kind) VALUES (?, ?)"
  ).bind(ipHash, kind).run();
  return false;
}
function validEmail(email) {
  return typeof email === "string" && email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
// Reserved display names: only the site owner may use ADMIN / ANAS / KaiFlix.
// Normalisation folds case, accents, spaces and punctuation, maps common
// leetspeak (4dmin, adm1n, k41fl1x) and ignores trailing digits (admin1),
// then requires an exact match. Longer real names that merely contain a
// reserved word (e.g. "Anas Rahman", "Admin Khan") stay allowed.
const RESERVED_NAMES = new Set(["admin", "anas", "kaiflix"]);
function isReservedName(name) {
  const folded = String(name || "")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9@$]/g, "")
    .replace(/\d+$/, "")
    .replace(/[013457@$]/g, (c) =>
      ({ "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s" }[c]));
  return RESERVED_NAMES.has(folded);
}
// Deleted-account email block: when the admin deletes an account, only a
// SHA-256 hash of the normalised email is kept (blocked_emails, migration
// 0009), so that email cannot open a new account again. Existing accounts
// are never checked, so their login is unaffected.
async function blockedEmailHash(email) {
  return sha256Hex("kaiflix-blocked-email:" + String(email || "").trim().toLowerCase());
}
async function isEmailBlocked(env, email) {
  const row = await env.DB.prepare(
    "SELECT email_hash FROM blocked_emails WHERE email_hash = ?"
  ).bind(await blockedEmailHash(email)).first();
  return Boolean(row);
}
const BLOCKED_EMAIL_ERROR = "This email cannot be used to create an account";

// Unique display names: name_key is the normalised name (case, accents,
// punctuation and extra spaces folded) with a UNIQUE index (migration
// 0010), so "Kia", "kia" and "KIA " cannot all register. Empty names
// get a NULL key. Suggestions append numbers in ANAS's style
// (kia22, kia1, kia_7) and only available, non-reserved ones are offered.
function nameKey(name) {
  const key = String(name || "")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .replace(/\s+/g, " ").trim();
  return key || null;
}
async function nameTaken(env, name, excludeId) {
  const key = nameKey(name);
  if (!key) return false;
  const row = await env.DB.prepare("SELECT id FROM users WHERE name_key = ?")
    .bind(key).first();
  return Boolean(row) && Number(row.id) !== Number(excludeId || 0);
}
async function nameSuggestions(env, name) {
  const base = String(name || "").trim().slice(0, 70);
  if (!base) return [];
  const suffixes = ["22", "1", "_7", "7", "_1", "123", "99", "_bd", "007", "_22"];
  const out = [];
  for (const suffix of suffixes) {
    if (out.length >= 4) break;
    const candidate = base + suffix;
    if (isReservedName(candidate)) continue;
    if (!(await nameTaken(env, candidate))) out.push(candidate);
  }
  return out;
}
const NAME_TAKEN_ERROR = "This name is taken";

function authJson(data, status, token) {
  const response = privateJson(data, status || 200);
  if (token !== undefined) {
    response.headers.set("Set-Cookie",
      token ? sessionCookie(token, SESSION_DAYS * 86400) : sessionCookie("", 0));
  }
  return response;
}

async function handleAuth(request, env, path) {
  if (path === "/api/auth/config") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    return privateJson({ googleClientId: env.GOOGLE_CLIENT_ID || null });
  }
  if (path === "/api/auth/me") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    const user = await currentUser(request, env);
    if (user && user.banned) {
      const token = readSessionToken(request);
      if (token) {
        await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
          .bind(await sha256Hex(token)).run();
      }
      return authJson({ user: null, banned: true }, 200, null);
    }
    return privateJson({ user: user ? publicUser(user) : null });
  }
  if (path === "/api/auth/logout") {
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const token = readSessionToken(request);
    if (token) {
      await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
        .bind(await sha256Hex(token)).run();
    }
    return authJson({ success: true }, 200, null);
  }
  if (path === "/api/auth/name-check") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    if (await authRateLimited(request, env, "name-check", 120)) {
      return privateJson({ error: "Too many attempts. Try again later." }, 429);
    }
    const name = String(new URL(request.url).searchParams.get("name") || "")
      .trim().slice(0, 80);
    if (!nameKey(name)) return privateJson({ available: false, suggestions: [] });
    if (isReservedName(name)) {
      return privateJson({ available: false, reserved: true,
        suggestions: await nameSuggestions(env, name) });
    }
    const taken = await nameTaken(env, name);
    return privateJson({ available: !taken,
      suggestions: taken ? await nameSuggestions(env, name) : [] });
  }
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  if (path === "/api/auth/google") {
    if (!env.GOOGLE_CLIENT_ID) {
      return privateJson({ configured: false, error: "Google login is not configured yet" }, 503);
    }
    if (await authRateLimited(request, env, "google", 30)) {
      return privateJson({ error: "Too many attempts. Try again later." }, 429);
    }
    const { body, error } = await readBody(request);
    if (error) return privateJson({ error }, 400);
    const credential = typeof body.credential === "string" ? body.credential : "";
    if (!credential || credential.length > 4096) {
      return privateJson({ error: "Missing Google credential" }, 400);
    }
    // Verify the ID token with Google; audience must be our client ID.
    let info;
    try {
      const verifyUrl = env.GOOGLE_TOKENINFO_URL ||
        "https://oauth2.googleapis.com/tokeninfo";
      const res = await fetch(verifyUrl + "?id_token=" + encodeURIComponent(credential));
      if (!res.ok) return privateJson({ error: "Google sign-in could not be verified" }, 401);
      info = await res.json();
    } catch {
      return privateJson({ error: "Google sign-in could not be verified" }, 502);
    }
    if (!info || info.aud !== env.GOOGLE_CLIENT_ID || !info.sub ||
        !validEmail(String(info.email || "").toLowerCase()) ||
        String(info.email_verified) !== "true") {
      return privateJson({ error: "Google sign-in could not be verified" }, 401);
    }
    const email = String(info.email).toLowerCase();
    const name = String(info.name || "").slice(0, 80);
    let user = await env.DB.prepare(
      "SELECT id, email, name, google_sub, created_at, banned FROM users WHERE google_sub = ? OR email = ?"
    ).bind(info.sub, email).first();
    if (user && user.banned) {
      return privateJson({ error: "This account has been banned. Contact the admin if you think this is a mistake." }, 403);
    }
    if (!user) {
      // New Google signup only; existing accounts (matched by google_sub or
      // email above) log in unaffected, including the owner's ADMIN account.
      if (await isEmailBlocked(env, email)) {
        return privateJson({ error: BLOCKED_EMAIL_ERROR }, 403);
      }
      if (isReservedName(name)) {
        return privateJson({ error: "This name is reserved" }, 400);
      }
      // Google gives us the name, so on collision add a number to the
      // display name (Kia -> Kia2 -> Kia3 ...) instead of failing.
      let displayName = name;
      for (let n = 2; displayName && await nameTaken(env, displayName); n++) {
        displayName = name.slice(0, 76) + n;
      }
      const inserted = await env.DB.prepare(
        "INSERT INTO users (email, name, name_key, google_sub) VALUES (?, ?, ?, ?)"
      ).bind(email, displayName, nameKey(displayName), info.sub).run();
      user = await env.DB.prepare(
        "SELECT id, email, name, google_sub, created_at FROM users WHERE id = ?"
      ).bind(inserted.meta.last_row_id).first();
    } else if (!user.google_sub) {
      await env.DB.prepare("UPDATE users SET google_sub = ? WHERE id = ?")
        .bind(info.sub, user.id).run();
      user.google_sub = info.sub;
    }
    const token = await createSession(env, user.id);
    return authJson({ user: publicUser(user) }, 200, token);
  }

  const kind = path === "/api/auth/register" ? "register" : "login";
  if (await authRateLimited(request, env, kind, kind === "register" ? 10 : 30)) {
    return privateJson({ error: "Too many attempts. Try again later." }, 429);
  }
  const { body, error } = await readBody(request);
  if (error) return privateJson({ error }, 400);
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!validEmail(email)) return privateJson({ error: "Enter a valid email address" }, 400);
  if (password.length < 8 || password.length > 128) {
    return privateJson({ error: "Password must be 8 to 128 characters" }, 400);
  }

  if (kind === "register") {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
    if (isReservedName(name)) {
      return privateJson({ error: "This name is reserved" }, 400);
    }
    const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?")
      .bind(email).first();
    if (existing) {
      return privateJson({ error: "An account with this email already exists. Please log in." }, 409);
    }
    if (await isEmailBlocked(env, email)) {
      return privateJson({ error: BLOCKED_EMAIL_ERROR }, 403);
    }
    if (name && await nameTaken(env, name)) {
      return privateJson({ error: NAME_TAKEN_ERROR,
        suggestions: await nameSuggestions(env, name) }, 409);
    }
    const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    const passwordHash = await hashPassword(password, salt);
    let inserted;
    try {
      inserted = await env.DB.prepare(
        "INSERT INTO users (email, name, name_key, password_hash, salt) VALUES (?, ?, ?, ?, ?)"
      ).bind(email, name, nameKey(name), passwordHash, salt).run();
    } catch (err) {
      // Lost a race for the same name_key (unique index, migration 0010).
      if (String(err && err.message).includes("name_key")) {
        return privateJson({ error: NAME_TAKEN_ERROR,
          suggestions: await nameSuggestions(env, name) }, 409);
      }
      throw err;
    }
    const user = await env.DB.prepare(
      "SELECT id, email, name, google_sub, created_at FROM users WHERE id = ?"
    ).bind(inserted.meta.last_row_id).first();
    const token = await createSession(env, user.id);
    return authJson({ user: publicUser(user) }, 201, token);
  }

  const user = await env.DB.prepare(
    "SELECT id, email, name, password_hash, salt, google_sub, created_at, banned FROM users WHERE email = ?"
  ).bind(email).first();
  if (!user || !user.password_hash || !user.salt) {
    return privateJson({ error: "Email or password is incorrect" }, 401);
  }
  const candidate = await hashPassword(password, user.salt);
  if (!timingSafeEqual(candidate, user.password_hash)) {
    return privateJson({ error: "Email or password is incorrect" }, 401);
  }
  if (user.banned) {
    return privateJson({ error: "This account has been banned. Contact the admin if you think this is a mistake." }, 403);
  }
  const token = await createSession(env, user.id);
  return authJson({ user: publicUser(user) }, 200, token);
}


const KF_THEMES = ["cyan","red","purple","green","gold","pink","orange","teal","indigo","rose","lime","silver"];
async function handleUserTheme(request, env) {
  const user = await currentUser(request, env);
  if (!user || user.banned) return privateJson({ error: "Please log in" }, 401);
  if (request.method === "GET") {
    const row = await env.DB.prepare("SELECT theme FROM users WHERE id = ?").bind(user.id).first();
    const theme = row && KF_THEMES.includes(row.theme) ? row.theme : "cyan";
    return privateJson({ theme });
  }
  if (request.method !== "PUT") return json({ error: "Method not allowed" }, 405);
  const { body, error } = await readBody(request);
  if (error) return privateJson({ error }, 400);
  if (!KF_THEMES.includes(body.theme)) return privateJson({ error: "Unknown theme" }, 400);
  await env.DB.prepare("UPDATE users SET theme = ? WHERE id = ?").bind(body.theme, user.id).run();
  return privateJson({ success: true, theme: body.theme });
}

async function handleUserList(request, env, path) {
  const user = await currentUser(request, env);
  if (!user || user.banned) return privateJson({ error: "Please log in" }, 401);
  const isWatchlist = path === "/api/user/watchlist";
  const table = isWatchlist ? "user_watchlist" : "user_recent";
  const timeCol = isWatchlist ? "added_at" : "viewed_at";
  if (request.method === "GET") {
    const result = await env.DB.prepare(
      "SELECT title_id FROM " + table + " WHERE user_id = ? ORDER BY " + timeCol + " DESC, title_id DESC LIMIT 500"
    ).bind(user.id).all();
    return privateJson({ ids: result.results.map(r => r.title_id) });
  }
  if (request.method !== "PUT") return json({ error: "Method not allowed" }, 405);
  const { body, error } = await readBody(request);
  if (error) return privateJson({ error }, 400);
  if (!Array.isArray(body.ids) || body.ids.length > 500) {
    return privateJson({ error: "ids must be an array of at most 500 title ids" }, 400);
  }
  const ids = [...new Set(body.ids.map(Number)
    .filter(id => Number.isSafeInteger(id) && id > 0))].slice(0, isWatchlist ? 500 : 20);
  const statements = [
    env.DB.prepare("DELETE FROM " + table + " WHERE user_id = ?").bind(user.id),
  ];
  // Preserve client order: first id gets the newest timestamp.
  ids.forEach((id, index) => {
    statements.push(env.DB.prepare(
      "INSERT INTO " + table + " (user_id, title_id, " + timeCol + ") VALUES (?, ?, datetime('now', ?))"
    ).bind(user.id, id, "-" + index + " seconds"));
  });
  await env.DB.batch(statements);
  return privateJson({ success: true, ids });
}


/* ---------- PROFILE MANAGEMENT (own account only) ---------- */

// Shared account-removal cascade. The admin delete additionally blocks the
// email from re-registering (blocked_emails); a user deleting their own
// account does NOT block their email, so they can come back later.
function userDeletionStatements(env, id) {
  return [
    env.DB.prepare("UPDATE reports SET user_id = NULL WHERE user_id = ?").bind(id),
    env.DB.prepare("UPDATE requests SET user_id = NULL WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM user_watchlist WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM user_recent WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM comment_reactions WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM comment_reports WHERE reporter_id = ?").bind(id),
    env.DB.prepare("DELETE FROM comment_reactions WHERE comment_id IN (SELECT id FROM comments WHERE user_id = ?)").bind(id),
    env.DB.prepare("DELETE FROM comment_reports WHERE comment_id IN (SELECT id FROM comments WHERE user_id = ?)").bind(id),
    env.DB.prepare("DELETE FROM comments WHERE parent_id IN (SELECT id FROM comments WHERE user_id = ?)").bind(id),
    env.DB.prepare("DELETE FROM comments WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM notifications WHERE user_id = ? OR actor_id = ?").bind(id, id),
    env.DB.prepare("DELETE FROM group_messages WHERE group_id IN (SELECT id FROM groups WHERE created_by = ?)").bind(id),
    env.DB.prepare("DELETE FROM group_members WHERE group_id IN (SELECT id FROM groups WHERE created_by = ?)").bind(id),
    env.DB.prepare("DELETE FROM groups WHERE created_by = ?").bind(id),
    env.DB.prepare("DELETE FROM group_messages WHERE sender_id = ?").bind(id),
    env.DB.prepare("DELETE FROM group_members WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM message_reports WHERE reporter_id = ? OR reported_user_id = ?").bind(id, id),
    env.DB.prepare("DELETE FROM user_blocks WHERE blocker_id = ? OR blocked_id = ?").bind(id, id),
    env.DB.prepare("DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_a = ? OR user_b = ?)").bind(id, id),
    env.DB.prepare("DELETE FROM conversations WHERE user_a = ? OR user_b = ?").bind(id, id),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id),
  ];
}

async function profileUser(request, env) {
  const user = await currentUser(request, env);
  if (!user) return { error: privateJson({ error: "Please log in" }, 401) };
  if (user.banned) return { error: privateJson({ error: "Your account is banned" }, 403) };
  return { user };
}

async function handleUserProfile(request, env, path) {
  const { user, error } = await profileUser(request, env);
  if (error) return error;

  if (path === "/api/user/profile" && request.method === "GET") {
    const row = await env.DB.prepare(
      `SELECT u.id, u.email, u.name, u.google_sub, u.password_hash, u.theme,
              u.created_at,
              (SELECT COUNT(*) FROM user_watchlist w WHERE w.user_id = u.id) AS watchlist_count,
              (SELECT COUNT(*) FROM user_recent v WHERE v.user_id = u.id) AS recent_count,
              (SELECT COUNT(*) FROM comments c WHERE c.user_id = u.id) AS comment_count,
              (SELECT COUNT(*) FROM comments r JOIN comments p ON p.id = r.parent_id
                WHERE p.user_id = u.id AND r.user_id <> u.id) AS reply_count
       FROM users u WHERE u.id = ?`
    ).bind(user.id).first();
    if (!row) return privateJson({ error: "Please log in" }, 401);
    return privateJson({
      user: publicUser(row),
      provider: row.google_sub ? "Google" : "Email",
      has_password: Boolean(row.password_hash),
      theme: KF_THEMES.includes(row.theme) ? row.theme : "cyan",
      counts: {
        watchlist: row.watchlist_count, recent: row.recent_count,
        comments: row.comment_count, replies: row.reply_count,
      },
    });
  }

  if (path === "/api/user/comments" && request.method === "GET") {
    const result = await env.DB.prepare(
      `SELECT c.id, c.title_id, c.parent_id, c.body, c.is_spoiler, c.created_at,
              t.title AS title_name,
              (SELECT COUNT(*) FROM comments r WHERE r.parent_id = c.id) AS reply_count,
              (SELECT COUNT(*) FROM comment_reactions x WHERE x.comment_id = c.id) AS reaction_count
       FROM comments c LEFT JOIN titles t ON t.id = c.title_id
       WHERE c.user_id = ? ORDER BY c.id DESC LIMIT 200`
    ).bind(user.id).all();
    return privateJson({
      comments: result.results.map(r => ({
        id: r.id, title_id: r.title_id,
        title_name: r.title_name || ("Title #" + r.title_id),
        parent_id: r.parent_id || null, body: r.body,
        is_spoiler: Boolean(r.is_spoiler), created_at: r.created_at,
        reply_count: r.reply_count || 0, reaction_count: r.reaction_count || 0,
      })),
    });
  }

  if (path === "/api/user/replies" && request.method === "GET") {
    const result = await env.DB.prepare(
      `SELECT r.id, r.title_id, r.parent_id, r.body, r.is_spoiler, r.created_at,
              au.name AS author_name, t.title AS title_name,
              p.body AS parent_body,
              (SELECT COUNT(*) FROM comment_reports sr WHERE sr.comment_id = r.id
                 AND sr.status = 'Pending' AND sr.reason_type = 'spoiler')
                AS pending_spoiler_reports
       FROM comments r
       JOIN comments p ON p.id = r.parent_id
       JOIN users au ON au.id = r.user_id
       LEFT JOIN titles t ON t.id = r.title_id
       WHERE p.user_id = ? AND r.user_id <> ?
       ORDER BY r.id DESC LIMIT 200`
    ).bind(user.id, user.id).all();
    return privateJson({
      replies: result.results.map(r => ({
        id: r.id, title_id: r.title_id,
        title_name: r.title_name || ("Title #" + r.title_id),
        parent_id: r.parent_id, body: r.body,
        is_spoiler: Boolean(r.is_spoiler),
        blurred: Boolean(r.is_spoiler) || (r.pending_spoiler_reports || 0) > 0,
        created_at: r.created_at,
        author: { name: r.author_name || "KaiFlix User" },
        parent_body: r.parent_body || "",
      })),
    });
  }

  if (path === "/api/user/profile" && request.method === "PUT") {
    // Rename, with the same unique/reserved rules as signup. Keeping your
    // own current name is always allowed (the owner's ADMIN included).
    if (await authRateLimited(request, env, "profile-rename", 20)) {
      return privateJson({ error: "Too many attempts. Try again later." }, 429);
    }
    const { body, error: bodyError } = await readBody(request);
    if (bodyError) return privateJson({ error: bodyError }, 400);
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
    if (name.length < 2 || !nameKey(name)) {
      return privateJson({ error: "Name must be at least 2 characters" }, 400);
    }
    const sameAsCurrent = nameKey(name) === nameKey(user.name || "");
    if (!sameAsCurrent && isReservedName(name)) {
      return privateJson({ error: "This name is reserved",
        suggestions: await nameSuggestions(env, name) }, 400);
    }
    if (!sameAsCurrent && await nameTaken(env, name, user.id)) {
      return privateJson({ error: NAME_TAKEN_ERROR,
        suggestions: await nameSuggestions(env, name) }, 409);
    }
    try {
      await env.DB.prepare("UPDATE users SET name = ?, name_key = ? WHERE id = ?")
        .bind(name, nameKey(name), user.id).run();
    } catch (err) {
      if (String(err && err.message).includes("name_key")) {
        return privateJson({ error: NAME_TAKEN_ERROR,
          suggestions: await nameSuggestions(env, name) }, 409);
      }
      throw err;
    }
    const row = await env.DB.prepare(
      "SELECT id, email, name, google_sub, created_at FROM users WHERE id = ?"
    ).bind(user.id).first();
    return privateJson({ success: true, user: publicUser(row) });
  }

  if (path === "/api/user/password" && request.method === "POST") {
    // Email accounts change with the current password. A Google account
    // with no password yet may set one (then email login works too);
    // once a password exists, changing it always needs the current one.
    if (await authRateLimited(request, env, "profile-password", 10)) {
      return privateJson({ error: "Too many attempts. Try again later." }, 429);
    }
    const { body, error: bodyError } = await readBody(request);
    if (bodyError) return privateJson({ error: bodyError }, 400);
    const current = typeof body.current_password === "string" ? body.current_password : "";
    const next = typeof body.new_password === "string" ? body.new_password : "";
    if (next.length < 8 || next.length > 128) {
      return privateJson({ error: "Password must be 8 to 128 characters" }, 400);
    }
    const row = await env.DB.prepare(
      "SELECT password_hash, salt FROM users WHERE id = ?").bind(user.id).first();
    const hadPassword = Boolean(row && row.password_hash && row.salt);
    if (hadPassword) {
      const candidate = await hashPassword(current, row.salt);
      if (!timingSafeEqual(candidate, row.password_hash)) {
        return privateJson({ error: "Current password is incorrect" }, 401);
      }
      if (current === next) {
        return privateJson({ error: "New password must be different from the current one" }, 400);
      }
    }
    const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    const passwordHash = await hashPassword(next, salt);
    const token = readSessionToken(request);
    const keepHash = token ? await sha256Hex(token) : "";
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET password_hash = ?, salt = ? WHERE id = ?")
        .bind(passwordHash, salt, user.id),
      // Sign out every other device; this session stays logged in.
      env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?")
        .bind(user.id, keepHash),
    ]);
    return privateJson({ success: true, password_set: !hadPassword });
  }

  if (path === "/api/user/profile" && request.method === "DELETE") {
    // Self-delete: password confirm when the account has a password,
    // otherwise (Google-only) type DELETE. The email is NOT blocked.
    if (await authRateLimited(request, env, "profile-delete", 5)) {
      return privateJson({ error: "Too many attempts. Try again later." }, 429);
    }
    const { body, error: bodyError } = await readBody(request);
    if (bodyError) return privateJson({ error: bodyError }, 400);
    const row = await env.DB.prepare(
      "SELECT password_hash, salt FROM users WHERE id = ?").bind(user.id).first();
    if (row && row.password_hash && row.salt) {
      const password = typeof body.password === "string" ? body.password : "";
      const candidate = await hashPassword(password, row.salt);
      if (!timingSafeEqual(candidate, row.password_hash)) {
        return privateJson({ error: "Password is incorrect" }, 401);
      }
    } else if (body.confirm !== "DELETE") {
      return privateJson({ error: "Type DELETE to confirm" }, 400);
    }
    await env.DB.batch(userDeletionStatements(env, user.id));
    return authJson({ success: true, deleted: true, email_blocked: false }, 200, null);
  }

  return json({ error: "Method not allowed" }, 405);
}

async function handleAdminUsers(env) {
  const countRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM users").first();
  const blocked = await env.DB.prepare(
    "SELECT email_hash, blocked_at, reason FROM blocked_emails ORDER BY blocked_at DESC, email_hash LIMIT 1000"
  ).all();
  const result = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.google_sub, u.created_at, u.banned, u.banned_at,
            (SELECT COUNT(*) FROM user_watchlist w WHERE w.user_id = u.id) AS watchlist_count,
            (SELECT COUNT(*) FROM user_recent v WHERE v.user_id = u.id) AS recent_count
     FROM users u ORDER BY u.id DESC LIMIT 1000`
  ).all();
  return privateJson({
    count: countRow ? countRow.c : 0,
    blocked_count: blocked.results.length,
    blocked_emails: blocked.results.map(r => ({
      email_hash: r.email_hash, blocked_at: r.blocked_at, reason: r.reason || null,
    })),
    users: result.results.map(r => ({
      id: r.id, email: r.email, name: r.name || "",
      google: Boolean(r.google_sub), provider: r.google_sub ? "Google" : "Email",
      created_at: r.created_at, banned: Boolean(r.banned), banned_at: r.banned_at || null,
      watchlist_count: r.watchlist_count, recent_count: r.recent_count,
    })),
  });
}

async function handleAdminUserAction(request, env, path) {
  const banMatch = path.match(/^\/api\/admin\/users\/(\d+)\/ban$/);
  const idMatch = path.match(/^\/api\/admin\/users\/(\d+)$/);
  const id = Number((banMatch || idMatch)[1]);
  const existing = await env.DB.prepare("SELECT id, email FROM users WHERE id = ?").bind(id).first();
  if (!existing) return privateJson({ error: "User not found" }, 404);
  if (banMatch) {
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const { body, error } = await readBody(request);
    if (error) return privateJson({ error }, 400);
    const banned = body.banned === true;
    if (banned) {
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET banned = 1, banned_at = datetime('now') WHERE id = ?").bind(id),
        env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
      ]);
    } else {
      await env.DB.prepare("UPDATE users SET banned = 0, banned_at = NULL WHERE id = ?").bind(id).run();
    }
    return privateJson({ success: true, id, banned });
  }
  if (request.method !== "DELETE") return json({ error: "Method not allowed" }, 405);
  // Block this email from re-registering before the account row is removed.
  const emailHash = await blockedEmailHash(existing.email);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO blocked_emails (email_hash, reason) VALUES (?, 'account deleted by admin')"
    ).bind(emailHash),
    ...userDeletionStatements(env, id),
  ]);
  return privateJson({ success: true, id, deleted: true, email_blocked: true });
}

async function handleAdminBlockedEmail(request, env, path) {
  const match = path.match(/^\/api\/admin\/blocked-emails\/([a-f0-9]{64})$/);
  if (!match) return privateJson({ error: "Blocked email not found" }, 404);
  if (request.method !== "DELETE") return json({ error: "Method not allowed" }, 405);
  const result = await env.DB.prepare(
    "DELETE FROM blocked_emails WHERE email_hash = ?"
  ).bind(match[1]).run();
  if (!result.meta || !result.meta.changes) {
    return privateJson({ error: "Blocked email not found" }, 404);
  }
  return privateJson({ success: true, unblocked: true });
}


/* ---------- NOTIFICATIONS + ONLINE STATUS ---------- */
// Online = heartbeat (or any messenger/notification call) in last 90s.
function presenceFields(lastSeen) {
  if (!lastSeen) return { online: false, last_seen_at: null };
  const t = Date.parse(String(lastSeen).replace(" ", "T") + "Z");
  return {
    online: Number.isFinite(t) && (Date.now() - t) < 90 * 1000,
    last_seen_at: lastSeen,
  };
}
async function touchPresence(env, userId) {
  try {
    await env.DB.prepare(
      "UPDATE users SET last_seen_at = datetime('now') WHERE id = ?"
    ).bind(userId).run();
  } catch (e) { /* presence is best-effort */ }
}
// One notification row per event; chat/reaction notifications collapse
// into the newest unread one from the same actor + place, so a busy
// chat never floods the bell.
async function notifyUser(env, n) {
  if (!n.userId || Number(n.userId) === Number(n.actorId)) return;
  try {
    if (["message", "group_message", "reaction"].includes(n.type)) {
      await env.DB.prepare(
        `DELETE FROM notifications WHERE user_id = ? AND actor_id = ?
           AND type = ? AND read_at IS NULL
           AND IFNULL(conversation_id,0) = IFNULL(?,0)
           AND IFNULL(group_id,0) = IFNULL(?,0)
           AND IFNULL(comment_id,0) = IFNULL(?,0)`
      ).bind(n.userId, n.actorId, n.type, n.conversationId || null,
        n.groupId || null, n.commentId || null).run();
    }
    await env.DB.prepare(
      `INSERT INTO notifications
         (user_id, actor_id, type, title_id, comment_id,
          conversation_id, group_id, text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(n.userId, n.actorId || null, n.type, n.titleId || null,
      n.commentId || null, n.conversationId || null,
      n.groupId || null, String(n.text || "").slice(0, 300)).run();
  } catch (e) { /* notifications never break the main action */ }
}

async function handleNotifications(request, env, path) {
  const { user, error } = await messengerUser(request, env);
  if (error) return error;
  await touchPresence(env, user.id);
  if (path === "/api/user/heartbeat") {
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    return privateJson({ success: true, online: true });
  }
  if (path === "/api/notifications" && request.method === "GET") {
    const result = await env.DB.prepare(
      `SELECT n.*, u.name AS actor_name FROM notifications n
       LEFT JOIN users u ON u.id = n.actor_id
       WHERE n.user_id = ? ORDER BY n.id DESC LIMIT 50`
    ).bind(user.id).all();
    const unread = result.results.filter(r => !r.read_at).length;
    const total = await env.DB.prepare(
      "SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL"
    ).bind(user.id).first();
    return privateJson({
      unread_total: total ? total.c : unread,
      notifications: result.results.map(r => ({
        id: r.id, type: r.type, text: r.text,
        actor: r.actor_id ? { id: r.actor_id, name: r.actor_name || "KaiFlix User" } : null,
        title_id: r.title_id || null, comment_id: r.comment_id || null,
        conversation_id: r.conversation_id || null,
        group_id: r.group_id || null,
        created_at: r.created_at, read: Boolean(r.read_at),
      })),
    });
  }
  if (path === "/api/notifications/read" && request.method === "POST") {
    const { body, error: bodyError } = await readBody(request);
    if (bodyError) return privateJson({ error: bodyError }, 400);
    if (body.all === true) {
      await env.DB.prepare(
        "UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL"
      ).bind(user.id).run();
    } else {
      const id = Number(body.id);
      if (!Number.isSafeInteger(id) || id <= 0) {
        return privateJson({ error: "Invalid notification" }, 400);
      }
      await env.DB.prepare(
        "UPDATE notifications SET read_at = datetime('now') WHERE id = ? AND user_id = ?"
      ).bind(id, user.id).run();
    }
    const total = await env.DB.prepare(
      "SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL"
    ).bind(user.id).first();
    return privateJson({ success: true, unread_total: total ? total.c : 0 });
  }
  return privateJson({ error: "Not found" }, 404);
}

/* ---------- MESSENGER (private 1-to-1 chat, account users only) ---------- */
// Privacy: the admin panel only ever receives a message that was reported
// (message_reports snapshots that single message). There is deliberately
// no admin route that lists conversations or reads a private thread.

const MESSAGE_MAX_LENGTH = 1000;

async function messengerUser(request, env) {
  const user = await currentUser(request, env);
  if (!user) return { error: privateJson({ error: "Please log in" }, 401) };
  if (user.banned) return { error: privateJson({ error: "Your account is banned" }, 403) };
  return { user };
}

function conversationPair(a, b) {
  return Number(a) < Number(b) ? [Number(a), Number(b)] : [Number(b), Number(a)];
}

async function blockState(env, meId, otherId) {
  const rows = await env.DB.prepare(
    `SELECT blocker_id, blocked_id FROM user_blocks
     WHERE (blocker_id = ? AND blocked_id = ?)
        OR (blocker_id = ? AND blocked_id = ?)`
  ).bind(meId, otherId, otherId, meId).all();
  return {
    blocked_by_me: rows.results.some(r => Number(r.blocker_id) === Number(meId)),
    blocked_me: rows.results.some(r => Number(r.blocker_id) === Number(otherId)),
  };
}

async function getOrCreateConversation(env, a, b) {
  const [userA, userB] = conversationPair(a, b);
  await env.DB.prepare(
    "INSERT OR IGNORE INTO conversations (user_a, user_b) VALUES (?, ?)"
  ).bind(userA, userB).run();
  return env.DB.prepare(
    "SELECT id, user_a, user_b FROM conversations WHERE user_a = ? AND user_b = ?"
  ).bind(userA, userB).first();
}

function messageRow(r, meId) {
  return {
    id: r.id, body: r.body, created_at: r.created_at,
    read_at: r.read_at || null,
    mine: Number(r.sender_id) === Number(meId),
    reply_to: r.reply_to_id ? {
      id: r.reply_to_id,
      body: String(r.reply_body || "").slice(0, 160),
      mine: Number(r.reply_sender_id) === Number(meId),
    } : null,
  };
}
const MESSAGE_SELECT =
  `SELECT m.id, m.sender_id, m.body, m.created_at, m.read_at,
          m.reply_to_id, q.body AS reply_body, q.sender_id AS reply_sender_id
   FROM messages m LEFT JOIN messages q ON q.id = m.reply_to_id`;

async function handleMessenger(request, env, path, url) {
  const { user, error } = await messengerUser(request, env);
  if (error) return error;
  const me = user.id;
  await touchPresence(env, me);

  // Search members by exact full display name only (ANAS rule): the
  // whole name must be typed; partial/prefix searches return nobody,
  // so members cannot be browsed or spammed by strangers.
  if (path === "/api/messages/search") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    if (await authRateLimited(request, env, "msg-search", 120)) {
      return privateJson({ error: "Too many searches. Please wait a bit." }, 429);
    }
    const q = nameKey(url.searchParams.get("q") || "");
    if (!q) return privateJson({ users: [] });
    const result = await env.DB.prepare(
      `SELECT id, name, last_seen_at FROM users
       WHERE id <> ? AND banned = 0 AND name_key = ?
       LIMIT 1`
    ).bind(me, q).all();
    return privateJson({
      users: result.results.map(r => ({ id: r.id, name: r.name || "KaiFlix User",
        ...presenceFields(r.last_seen_at) })),
    });
  }

  // Chat list + total unread.
  if (path === "/api/messages/conversations") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    const result = await env.DB.prepare(
      `SELECT c.id, c.last_message_at,
              CASE WHEN c.user_a = ? THEN c.user_b ELSE c.user_a END AS other_id,
              ou.name AS other_name, ou.banned AS other_banned, ou.last_seen_at AS other_last_seen,
              (SELECT m.body FROM messages m WHERE m.conversation_id = c.id
                ORDER BY m.id DESC LIMIT 1) AS last_body,
              (SELECT m.sender_id FROM messages m WHERE m.conversation_id = c.id
                ORDER BY m.id DESC LIMIT 1) AS last_sender,
              (SELECT m.created_at FROM messages m WHERE m.conversation_id = c.id
                ORDER BY m.id DESC LIMIT 1) AS last_at,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id
                AND m.sender_id <> ? AND m.read_at IS NULL) AS unread,
              EXISTS (SELECT 1 FROM user_blocks b
                WHERE b.blocker_id = ? AND b.blocked_id =
                  CASE WHEN c.user_a = ? THEN c.user_b ELSE c.user_a END) AS blocked_by_me
       FROM conversations c
       JOIN users ou ON ou.id =
         CASE WHEN c.user_a = ? THEN c.user_b ELSE c.user_a END
       WHERE (c.user_a = ? OR c.user_b = ?) AND c.last_message_at IS NOT NULL
       ORDER BY c.last_message_at DESC, c.id DESC LIMIT 100`
    ).bind(me, me, me, me, me, me, me).all();
    const conversations = result.results.map(r => ({
      id: r.id,
      other: { id: r.other_id, name: r.other_name || "KaiFlix User",
               banned: Boolean(r.other_banned),
               ...presenceFields(r.other_last_seen) },
      last_body: r.last_body || "",
      last_mine: Number(r.last_sender) === Number(me),
      last_at: r.last_at || r.last_message_at,
      unread: r.unread || 0,
      blocked_by_me: Boolean(r.blocked_by_me),
    }));
    return privateJson({
      conversations,
      unread_total: conversations.reduce((sum, c) => sum + c.unread, 0),
    });
  }

  if (path === "/api/messages/unread") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
       WHERE (c.user_a = ? OR c.user_b = ?)
         AND m.sender_id <> ? AND m.read_at IS NULL`
    ).bind(me, me, me).first();
    const grow = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM group_messages gm
       JOIN group_members gmb ON gmb.group_id = gm.group_id
       WHERE gmb.user_id = ? AND gm.sender_id <> ?
         AND gm.id > gmb.last_read_message_id`
    ).bind(me, me).first();
    return privateJson({ unread_total: (row ? row.c : 0) + (grow ? grow.c : 0) });
  }

  // Open (or create) the thread with one member; returns thread + history.
  const threadMatch = path.match(/^\/api\/messages\/thread\/(\d+)$/);
  if (threadMatch) {
    const otherId = Number(threadMatch[1]);
    if (otherId === Number(me)) {
      return privateJson({ error: "You cannot message yourself" }, 400);
    }
    const other = await env.DB.prepare(
      "SELECT id, name, banned, created_at, last_seen_at FROM users WHERE id = ?").bind(otherId).first();
    if (!other) return privateJson({ error: "User not found" }, 404);

    if (request.method === "GET") {
      const [userA, userB] = conversationPair(me, otherId);
      const conv = await env.DB.prepare(
        "SELECT id FROM conversations WHERE user_a = ? AND user_b = ?"
      ).bind(userA, userB).first();
      let messages = [];
      if (conv) {
        // Opening the thread marks the other side's messages as read.
        await env.DB.prepare(
          `UPDATE messages SET read_at = datetime('now')
           WHERE conversation_id = ? AND sender_id <> ? AND read_at IS NULL`
        ).bind(conv.id, me).run();
        const result = await env.DB.prepare(
          MESSAGE_SELECT +
          ` WHERE m.conversation_id = ? ORDER BY m.id DESC LIMIT 200`
        ).bind(conv.id).all();
        messages = result.results.reverse().map(r => messageRow(r, me));
      }
      const blocks = await blockState(env, me, otherId);
      return privateJson({
        conversation_id: conv ? conv.id : null,
        other: { id: other.id, name: other.name || "KaiFlix User",
                 banned: Boolean(other.banned),
                 joined: other.created_at || null,
                 ...presenceFields(other.last_seen_at) },
        blocked_by_me: blocks.blocked_by_me,
        blocked_me: blocks.blocked_me,
        messages,
      });
    }

    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    if (other.banned) {
      return privateJson({ error: "This account is banned" }, 403);
    }
    const blocks = await blockState(env, me, otherId);
    if (blocks.blocked_by_me) {
      return privateJson({ error: "You blocked this user. Unblock to send a message." }, 403);
    }
    if (blocks.blocked_me) {
      return privateJson({ error: "You cannot message this user" }, 403);
    }
    const { body, error: bodyError } = await readBody(request);
    if (bodyError) return privateJson({ error: bodyError }, 400);
    const text = typeof body.body === "string" ? body.body.trim() : "";
    if (!text) return privateJson({ error: "Message cannot be empty" }, 400);
    if (text.length > MESSAGE_MAX_LENGTH) {
      return privateJson(
        { error: "Message is too long (max " + MESSAGE_MAX_LENGTH + " characters)" }, 400);
    }
    const recent = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM messages
       WHERE sender_id = ? AND created_at >= datetime('now', '-1 minute')`
    ).bind(me).first();
    if (recent && recent.c >= 20) {
      return privateJson({ error: "Too many messages. Please wait a minute." }, 429);
    }
    const conv = await getOrCreateConversation(env, me, otherId);
    let replyToId = null;
    if (body.reply_to_id !== undefined && body.reply_to_id !== null) {
      replyToId = Number(body.reply_to_id);
      if (!Number.isInteger(replyToId) || replyToId <= 0) {
        return privateJson({ error: "Invalid reply" }, 400);
      }
      const target = await env.DB.prepare(
        "SELECT id FROM messages WHERE id = ? AND conversation_id = ?"
      ).bind(replyToId, conv.id).first();
      if (!target) {
        return privateJson(
          { error: "You can only reply to a message in this chat" }, 400);
      }
    }
    const inserted = await env.DB.prepare(
      "INSERT INTO messages (conversation_id, sender_id, body, reply_to_id) VALUES (?, ?, ?, ?)"
    ).bind(conv.id, me, text, replyToId).run();
    await env.DB.prepare(
      "UPDATE conversations SET last_message_at = datetime('now') WHERE id = ?"
    ).bind(conv.id).run();
    const row = await env.DB.prepare(
      MESSAGE_SELECT + " WHERE m.id = ?"
    ).bind(inserted.meta.last_row_id).first();
    await notifyUser(env, { userId: otherId, actorId: me, type: "message",
      conversationId: conv.id,
      text: (user.name || "KaiFlix User") + " sent you a message" });
    return privateJson(
      { conversation_id: conv.id, message: messageRow(row, me) }, 201);
  }


  /* ---------- GROUP CHAT ---------- */
  if (path === "/api/messages/groups" && request.method === "GET") {
    const result = await env.DB.prepare(
      `SELECT g.id, g.name, g.created_by, g.last_message_at,
              (SELECT COUNT(*) FROM group_members x WHERE x.group_id = g.id) AS member_count,
              (SELECT gm.body FROM group_messages gm WHERE gm.group_id = g.id
                ORDER BY gm.id DESC LIMIT 1) AS last_body,
              (SELECT gm.sender_id FROM group_messages gm WHERE gm.group_id = g.id
                ORDER BY gm.id DESC LIMIT 1) AS last_sender,
              (SELECT u.name FROM group_messages gm JOIN users u ON u.id = gm.sender_id
                WHERE gm.group_id = g.id ORDER BY gm.id DESC LIMIT 1) AS last_sender_name,
              (SELECT gm.created_at FROM group_messages gm WHERE gm.group_id = g.id
                ORDER BY gm.id DESC LIMIT 1) AS last_at,
              (SELECT COUNT(*) FROM group_messages gm WHERE gm.group_id = g.id
                AND gm.sender_id <> ? AND gm.id > gmb.last_read_message_id) AS unread
       FROM groups g JOIN group_members gmb ON gmb.group_id = g.id
       WHERE gmb.user_id = ?
       ORDER BY COALESCE(g.last_message_at, g.created_at) DESC, g.id DESC LIMIT 100`
    ).bind(me, me).all();
    return privateJson({ groups: result.results.map(r => ({
      id: r.id, name: r.name, created_by: r.created_by,
      member_count: r.member_count || 0,
      last_body: r.last_body || "",
      last_mine: Number(r.last_sender) === Number(me),
      last_sender_name: r.last_sender_name || "",
      last_at: r.last_at || r.last_message_at,
      unread: r.unread || 0,
    })) });
  }
  if (path === "/api/messages/groups" && request.method === "POST") {
    const { body, error: bodyError } = await readBody(request);
    if (bodyError) return privateJson({ error: bodyError }, 400);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 2 || name.length > 60) {
      return privateJson({ error: "Group name must be 2-60 characters" }, 400);
    }
    const memberIds = [...new Set((Array.isArray(body.member_ids) ? body.member_ids : [])
      .map(Number).filter(id => Number.isSafeInteger(id) && id > 0 && id !== Number(me)))];
    if (!memberIds.length) {
      return privateJson({ error: "Add at least one member" }, 400);
    }
    if (memberIds.length > 49) {
      return privateJson({ error: "A group can have at most 50 members" }, 400);
    }
    const marks = memberIds.map(() => "?").join(",");
    const found = await env.DB.prepare(
      `SELECT id FROM users WHERE banned = 0 AND id IN (${marks})`
    ).bind(...memberIds).all();
    if (found.results.length !== memberIds.length) {
      return privateJson({ error: "A member was not found" }, 404);
    }
    const created = await env.DB.prepare(
      "INSERT INTO groups (name, created_by) VALUES (?, ?)"
    ).bind(name, me).run();
    const groupId = created.meta.last_row_id;
    await env.DB.batch([me, ...memberIds].map(id => env.DB.prepare(
      "INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)"
    ).bind(groupId, id)));
    for (const id of memberIds) {
      await notifyUser(env, { userId: id, actorId: me, type: "group_added",
        groupId, text: (user.name || "KaiFlix User") +
          " added you to the group “" + name + "”" });
    }
    return privateJson({ success: true, group: { id: groupId, name,
      member_count: memberIds.length + 1 } }, 201);
  }
  const groupMatch = path.match(/^\/api\/messages\/groups\/(\d+)(\/(leave|members))?$/);
  if (groupMatch) {
    const groupId = Number(groupMatch[1]);
    const action = groupMatch[3] || "";
    const group = await env.DB.prepare(
      `SELECT g.id, g.name, g.created_by FROM groups g
       JOIN group_members gmb ON gmb.group_id = g.id
       WHERE g.id = ? AND gmb.user_id = ?`
    ).bind(groupId, me).first();
    if (!group) return privateJson({ error: "Group not found" }, 404);
    if (action === "leave") {
      if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
      await env.DB.prepare(
        "DELETE FROM group_members WHERE group_id = ? AND user_id = ?"
      ).bind(groupId, me).run();
      return privateJson({ success: true, left: true, group_id: groupId });
    }
    if (action === "members") {
      if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
      const { body, error: bodyError } = await readBody(request);
      if (bodyError) return privateJson({ error: bodyError }, 400);
      const addId = Number(body.user_id);
      if (!Number.isSafeInteger(addId) || addId <= 0 || addId === Number(me)) {
        return privateJson({ error: "Invalid user" }, 400);
      }
      const addUser = await env.DB.prepare(
        "SELECT id, name, banned FROM users WHERE id = ?").bind(addId).first();
      if (!addUser || addUser.banned) {
        return privateJson({ error: "User not found" }, 404);
      }
      const count = await env.DB.prepare(
        "SELECT COUNT(*) AS c FROM group_members WHERE group_id = ?"
      ).bind(groupId).first();
      if (count && count.c >= 50) {
        return privateJson({ error: "A group can have at most 50 members" }, 400);
      }
      const ins = await env.DB.prepare(
        "INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)"
      ).bind(groupId, addId).run();
      if (ins.meta && ins.meta.changes) {
        await notifyUser(env, { userId: addId, actorId: me, type: "group_added",
          groupId, text: (user.name || "KaiFlix User") +
            " added you to the group “" + group.name + "”" });
      }
      return privateJson({ success: true, group_id: groupId,
        member: { id: addUser.id, name: addUser.name || "KaiFlix User" } });
    }
    if (request.method === "GET") {
      const members = await env.DB.prepare(
        `SELECT u.id, u.name, u.banned, u.last_seen_at,
                (u.id = ?) AS is_creator
         FROM group_members gmb JOIN users u ON u.id = gmb.user_id
         JOIN groups g ON g.id = gmb.group_id
         WHERE gmb.group_id = ? ORDER BY u.name`
      ).bind(group.created_by, groupId).all();
      const result = await env.DB.prepare(
        `SELECT gm.id, gm.sender_id, gm.body, gm.created_at, gm.reply_to_id,
                u.name AS sender_name,
                q.body AS reply_body, q.sender_id AS reply_sender_id,
                qu.name AS reply_sender_name
         FROM group_messages gm
         JOIN users u ON u.id = gm.sender_id
         LEFT JOIN group_messages q ON q.id = gm.reply_to_id
         LEFT JOIN users qu ON qu.id = q.sender_id
         WHERE gm.group_id = ? ORDER BY gm.id DESC LIMIT 200`
      ).bind(groupId).all();
      const messages = result.results.reverse().map(r => ({
        id: r.id, body: r.body, created_at: r.created_at,
        sender: { id: r.sender_id, name: r.sender_name || "KaiFlix User" },
        mine: Number(r.sender_id) === Number(me),
        reply_to: r.reply_to_id ? { id: r.reply_to_id,
          body: String(r.reply_body || "").slice(0, 160),
          sender_name: r.reply_sender_name || "KaiFlix User",
          mine: Number(r.reply_sender_id) === Number(me) } : null,
      }));
      const maxId = messages.length ? messages[messages.length - 1].id : 0;
      await env.DB.prepare(
        "UPDATE group_members SET last_read_message_id = MAX(last_read_message_id, ?) WHERE group_id = ? AND user_id = ?"
      ).bind(maxId, groupId, me).run();
      return privateJson({
        group: { id: group.id, name: group.name, created_by: group.created_by,
          member_count: members.results.length },
        members: members.results.map(r => ({ id: r.id,
          name: r.name || "KaiFlix User", banned: Boolean(r.banned),
          creator: Boolean(r.is_creator), ...presenceFields(r.last_seen_at) })),
        messages,
      });
    }
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const { body, error: bodyError } = await readBody(request);
    if (bodyError) return privateJson({ error: bodyError }, 400);
    const text = typeof body.body === "string" ? body.body.trim() : "";
    if (!text) return privateJson({ error: "Message cannot be empty" }, 400);
    if (text.length > MESSAGE_MAX_LENGTH) {
      return privateJson(
        { error: "Message is too long (max " + MESSAGE_MAX_LENGTH + " characters)" }, 400);
    }
    const recent = await env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM messages WHERE sender_id = ?
                 AND created_at >= datetime('now', '-1 minute')) +
              (SELECT COUNT(*) FROM group_messages WHERE sender_id = ?
                 AND created_at >= datetime('now', '-1 minute')) AS c`
    ).bind(me, me).first();
    if (recent && recent.c >= 20) {
      return privateJson({ error: "Too many messages. Please wait a minute." }, 429);
    }
    let replyToId = null;
    if (body.reply_to_id !== undefined && body.reply_to_id !== null) {
      replyToId = Number(body.reply_to_id);
      if (!Number.isSafeInteger(replyToId) || replyToId <= 0) {
        return privateJson({ error: "Invalid reply" }, 400);
      }
      const target = await env.DB.prepare(
        "SELECT id FROM group_messages WHERE id = ? AND group_id = ?"
      ).bind(replyToId, groupId).first();
      if (!target) {
        return privateJson(
          { error: "You can only reply to a message in this group" }, 400);
      }
    }
    const inserted = await env.DB.prepare(
      "INSERT INTO group_messages (group_id, sender_id, body, reply_to_id) VALUES (?, ?, ?, ?)"
    ).bind(groupId, me, text, replyToId).run();
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE groups SET last_message_at = datetime('now') WHERE id = ?"
      ).bind(groupId),
      env.DB.prepare(
        "UPDATE group_members SET last_read_message_id = ? WHERE group_id = ? AND user_id = ?"
      ).bind(inserted.meta.last_row_id, groupId, me),
    ]);
    const others = await env.DB.prepare(
      "SELECT user_id FROM group_members WHERE group_id = ? AND user_id <> ?"
    ).bind(groupId, me).all();
    for (const r of others.results) {
      await notifyUser(env, { userId: r.user_id, actorId: me,
        type: "group_message", groupId,
        text: (user.name || "KaiFlix User") + " messaged in “" +
          group.name + "”" });
    }
    const row = await env.DB.prepare(
      `SELECT gm.id, gm.body, gm.created_at, gm.reply_to_id,
              q.body AS reply_body, q.sender_id AS reply_sender_id,
              qu.name AS reply_sender_name
       FROM group_messages gm
       LEFT JOIN group_messages q ON q.id = gm.reply_to_id
       LEFT JOIN users qu ON qu.id = q.sender_id
       WHERE gm.id = ?`
    ).bind(inserted.meta.last_row_id).first();
    return privateJson({ group_id: groupId, message: {
      id: row.id, body: row.body, created_at: row.created_at,
      sender: { id: me, name: user.name || "KaiFlix User" }, mine: true,
      reply_to: row.reply_to_id ? { id: row.reply_to_id,
        body: String(row.reply_body || "").slice(0, 160),
        sender_name: row.reply_sender_name || "KaiFlix User",
        mine: Number(row.reply_sender_id) === Number(me) } : null,
    } }, 201);
  }

  // Block / unblock a member.
  const blockMatch = path.match(/^\/api\/messages\/block\/(\d+)$/);
  if (blockMatch) {
    const otherId = Number(blockMatch[1]);
    if (otherId === Number(me)) {
      return privateJson({ error: "You cannot block yourself" }, 400);
    }
    const other = await env.DB.prepare("SELECT id FROM users WHERE id = ?")
      .bind(otherId).first();
    if (!other) return privateJson({ error: "User not found" }, 404);
    if (request.method === "POST") {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)"
      ).bind(me, otherId).run();
      return privateJson({ success: true, blocked_by_me: true });
    }
    if (request.method === "DELETE") {
      await env.DB.prepare(
        "DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?"
      ).bind(me, otherId).run();
      return privateJson({ success: true, blocked_by_me: false });
    }
    return json({ error: "Method not allowed" }, 405);
  }

  // Report a member, optionally about one specific message. Only that one
  // message is snapshotted for the admin; the rest of the thread stays
  // private.
  if (path === "/api/messages/report") {
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const { body, error: bodyError } = await readBody(request);
    if (bodyError) return privateJson({ error: bodyError }, 400);
    const otherId = Number(body.user_id);
    if (!Number.isSafeInteger(otherId) || otherId <= 0) {
      return privateJson({ error: "Invalid user" }, 400);
    }
    if (otherId === Number(me)) {
      return privateJson({ error: "You cannot report yourself" }, 400);
    }
    const other = await env.DB.prepare("SELECT id FROM users WHERE id = ?")
      .bind(otherId).first();
    if (!other) return privateJson({ error: "User not found" }, 404);
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (reason.length > COMMENT_REPORT_REASON_MAX) {
      return privateJson({ error: "Reason is too long" }, 400);
    }
    let messageId = null, messageBody = null;
    let reportGroupId = null, reportGroupName = null;
    if (body.group_id !== undefined && body.group_id !== null) {
      reportGroupId = Number(body.group_id);
      if (!Number.isSafeInteger(reportGroupId) || reportGroupId <= 0) {
        return privateJson({ error: "Invalid group" }, 400);
      }
      const grp = await env.DB.prepare(
        `SELECT g.id, g.name FROM groups g
         JOIN group_members gmb ON gmb.group_id = g.id
         WHERE g.id = ? AND gmb.user_id = ?`
      ).bind(reportGroupId, me).first();
      if (!grp) return privateJson({ error: "Group not found" }, 404);
      reportGroupName = grp.name;
      if (body.message_id !== undefined && body.message_id !== null) {
        messageId = Number(body.message_id);
        if (!Number.isSafeInteger(messageId) || messageId <= 0) {
          return privateJson({ error: "Invalid message" }, 400);
        }
        const gmsg = await env.DB.prepare(
          "SELECT id, body, sender_id FROM group_messages WHERE id = ? AND group_id = ?"
        ).bind(messageId, reportGroupId).first();
        if (!gmsg || Number(gmsg.sender_id) !== otherId) {
          return privateJson({ error: "Message not found" }, 404);
        }
        messageBody = gmsg.body;
      }
    } else if (body.message_id !== undefined && body.message_id !== null) {
      messageId = Number(body.message_id);
      if (!Number.isSafeInteger(messageId) || messageId <= 0) {
        return privateJson({ error: "Invalid message" }, 400);
      }
      const msg = await env.DB.prepare(
        `SELECT m.id, m.body, m.sender_id FROM messages m
         JOIN conversations c ON c.id = m.conversation_id
         WHERE m.id = ? AND (c.user_a = ? OR c.user_b = ?)`
      ).bind(messageId, me, me).first();
      if (!msg || Number(msg.sender_id) !== otherId) {
        return privateJson({ error: "Message not found" }, 404);
      }
      messageBody = msg.body;
    }
    const existing = await env.DB.prepare(
      `SELECT id FROM message_reports
       WHERE reporter_id = ? AND reported_user_id = ? AND status = 'Pending'
         AND IFNULL(message_id, 0) = IFNULL(?, 0)`
    ).bind(me, otherId, messageId).first();
    if (existing) return privateJson({ error: "You already reported this" }, 409);
    const inserted = await env.DB.prepare(
      `INSERT INTO message_reports
         (reporter_id, reported_user_id, message_id, message_body, reason,
          group_id, group_name)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(me, otherId, messageId, messageBody, reason || null,
      reportGroupId, reportGroupName).run();
    return privateJson({ success: true, report_id: inserted.meta.last_row_id }, 201);
  }

  return privateJson({ error: "Not found" }, 404);
}

/* Admin: message reports only. A reported message snapshot is shown;
   whole private threads are never returned here. */
async function handleAdminMessageReports(request, env, path) {
  if (path === "/api/admin/message-reports") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    const result = await env.DB.prepare(
      `SELECT r.id AS report_id, r.reason, r.status, r.created_at AS reported_at,
              r.message_id, r.message_body, r.group_id, r.group_name,
              r.reporter_id, ru.name AS reporter_name, ru.email AS reporter_email,
              r.reported_user_id, au.name AS reported_name,
              au.email AS reported_email, au.banned AS reported_banned
       FROM message_reports r
       JOIN users ru ON ru.id = r.reporter_id
       JOIN users au ON au.id = r.reported_user_id
       WHERE r.status = 'Pending' ORDER BY r.id DESC LIMIT 500`).all();
    return privateJson({
      reports: result.results.map(r => ({
        report_id: r.report_id, reason: r.reason || "",
        reported_at: r.reported_at,
        message_id: r.message_id || null,
        message_body: r.message_body || null,
        group_id: r.group_id || null, group_name: r.group_name || null,
        reporter: { id: r.reporter_id, name: r.reporter_name || "KaiFlix User",
                    email: r.reporter_email },
        reported: { id: r.reported_user_id,
                    name: r.reported_name || "KaiFlix User",
                    email: r.reported_email, banned: Boolean(r.reported_banned) },
      })),
    });
  }
  const dismiss = path.match(/^\/api\/admin\/message-reports\/(\d+)\/dismiss$/);
  if (dismiss) {
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const result = await env.DB.prepare(
      "UPDATE message_reports SET status = 'Dismissed' WHERE id = ? AND status = 'Pending'"
    ).bind(Number(dismiss[1])).run();
    if (!result.meta.changes) return privateJson({ error: "Report not found" }, 404);
    return privateJson({ success: true, report_id: Number(dismiss[1]), dismissed: true });
  }
  const ban = path.match(/^\/api\/admin\/message-reports\/(\d+)\/ban$/);
  if (ban) {
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const report = await env.DB.prepare(
      "SELECT reported_user_id FROM message_reports WHERE id = ? AND status = 'Pending'"
    ).bind(Number(ban[1])).first();
    if (!report) return privateJson({ error: "Report not found" }, 404);
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE users SET banned = 1, banned_at = datetime('now') WHERE id = ?"
      ).bind(report.reported_user_id),
      env.DB.prepare("DELETE FROM sessions WHERE user_id = ?")
        .bind(report.reported_user_id),
      env.DB.prepare(
        "UPDATE message_reports SET status = 'Actioned' WHERE id = ?"
      ).bind(Number(ban[1])),
    ]);
    return privateJson({ success: true, report_id: Number(ban[1]),
      banned_user_id: report.reported_user_id });
  }
  return privateJson({ error: "Not found" }, 404);
}

/* ---------- COMMENTS (account users only write; guests read) ---------- */

const COMMENT_REACTIONS = ["heart", "like", "laugh"];
const COMMENT_MAX_LENGTH = 1000;
const COMMENT_REPORT_REASON_MAX = 300;

async function commentUser(request, env) {
  const user = await currentUser(request, env);
  if (!user) return { error: privateJson({ error: "Please log in to comment" }, 401) };
  if (user.banned) return { error: privateJson({ error: "Your account is banned" }, 403) };
  return { user };
}

function commentRow(r, viewerId) {
  return {
    id: r.id, title_id: r.title_id, parent_id: r.parent_id || null,
    body: r.body, created_at: r.created_at,
    is_spoiler: Boolean(r.is_spoiler),
    blurred: Boolean(r.is_spoiler) || (r.pending_spoiler_reports || 0) > 0,
    author: { id: r.user_id, name: r.author_name || "KaiFlix User" },
    mine: viewerId !== null && Number(r.user_id) === Number(viewerId),
    reactions: { heart: r.heart_count || 0, like: r.like_count || 0, laugh: r.laugh_count || 0 },
    my_reactions: r.my_reactions ? r.my_reactions.split(",") : [],
    reply_count: r.reply_count || 0,
  };
}

const COMMENT_SELECT = `
  SELECT c.id, c.title_id, c.parent_id, c.body, c.created_at, c.user_id, c.is_spoiler,
         (SELECT COUNT(*) FROM comment_reports sr WHERE sr.comment_id = c.id
            AND sr.status = 'Pending' AND sr.reason_type = 'spoiler') AS pending_spoiler_reports,
         u.name AS author_name,
         (SELECT COUNT(*) FROM comment_reactions x WHERE x.comment_id = c.id AND x.reaction = 'heart') AS heart_count,
         (SELECT COUNT(*) FROM comment_reactions x WHERE x.comment_id = c.id AND x.reaction = 'like') AS like_count,
         (SELECT COUNT(*) FROM comment_reactions x WHERE x.comment_id = c.id AND x.reaction = 'laugh') AS laugh_count,
         (SELECT GROUP_CONCAT(x.reaction) FROM comment_reactions x WHERE x.comment_id = c.id AND x.user_id = ?) AS my_reactions,
         (SELECT COUNT(*) FROM comments rp WHERE rp.parent_id = c.id) AS reply_count
  FROM comments c JOIN users u ON u.id = c.user_id`;

async function handleTitleComments(request, env, titleId) {
  if (request.method === "GET") {
    const viewer = await currentUser(request, env);
    const viewerId = viewer && !viewer.banned ? viewer.id : -1;
    const result = await env.DB.prepare(
      COMMENT_SELECT + " WHERE c.title_id = ? ORDER BY c.id ASC LIMIT 500"
    ).bind(viewerId, titleId).all();
    const rows = result.results.map(r => commentRow(r, viewerId === -1 ? null : viewerId));
    const byId = new Map(rows.map(r => [r.id, Object.assign(r, { replies: [] })]));
    const top = [];
    for (const row of rows) {
      if (row.parent_id && byId.has(row.parent_id)) byId.get(row.parent_id).replies.push(row);
      else if (!row.parent_id) top.push(row);
    }
    top.sort((a, b) => b.id - a.id);
    return privateJson({ comments: top, count: rows.length });
  }
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const { user, error } = await commentUser(request, env);
  if (error) return error;
  const title = await env.DB.prepare("SELECT id FROM titles WHERE id = ?").bind(titleId).first();
  if (!title) return privateJson({ error: "Title not found" }, 404);
  const { body, error: bodyError } = await readBody(request);
  if (bodyError) return privateJson({ error: bodyError }, 400);
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!text) return privateJson({ error: "Comment cannot be empty" }, 400);
  if (text.length > COMMENT_MAX_LENGTH) {
    return privateJson({ error: "Comment is too long (max " + COMMENT_MAX_LENGTH + " characters)" }, 400);
  }
  let parentId = null;
  if (body.parent_id !== undefined && body.parent_id !== null) {
    parentId = Number(body.parent_id);
    if (!Number.isSafeInteger(parentId) || parentId <= 0) {
      return privateJson({ error: "Invalid parent comment" }, 400);
    }
    const parent = await env.DB.prepare(
      "SELECT id, title_id, parent_id, user_id FROM comments WHERE id = ?").bind(parentId).first();
    if (!parent || Number(parent.title_id) !== titleId) {
      return privateJson({ error: "Parent comment not found" }, 404);
    }
    if (parent.parent_id) {
      return privateJson({ error: "Replies cannot have replies" }, 400);
    }
  }
  const recent = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM comments
     WHERE user_id = ? AND created_at >= datetime('now', '-1 minute')`
  ).bind(user.id).first();
  if (recent && recent.c >= 5) {
    return privateJson({ error: "Too many comments. Please wait a minute." }, 429);
  }
  const isSpoiler = body.is_spoiler === true ? 1 : 0;
  const inserted = await env.DB.prepare(
    "INSERT INTO comments (title_id, user_id, parent_id, body, is_spoiler) VALUES (?, ?, ?, ?, ?)"
  ).bind(titleId, user.id, parentId, text, isSpoiler).run();
  const row = await env.DB.prepare(COMMENT_SELECT + " WHERE c.id = ?")
    .bind(user.id, inserted.meta.last_row_id).first();
  if (parentId) {
    const parent = await env.DB.prepare(
      "SELECT user_id FROM comments WHERE id = ?").bind(parentId).first();
    if (parent) {
      const t = await env.DB.prepare("SELECT title FROM titles WHERE id = ?")
        .bind(titleId).first();
      await notifyUser(env, { userId: parent.user_id, actorId: user.id,
        type: "comment_reply", titleId, commentId: inserted.meta.last_row_id,
        text: (user.name || "KaiFlix User") + " replied to your comment" +
          (t ? " on " + t.title : "") });
    }
  }
  return privateJson({ comment: Object.assign(commentRow(row, user.id), { replies: [] }) }, 201);
}

async function handleCommentAction(request, env, path) {
  const match = path.match(/^\/api\/comments\/(\d+)(?:\/(react|report))?$/);
  const id = Number(match[1]);
  const action = match[2] || "";
  const { user, error } = await commentUser(request, env);
  if (error) return error;
  const comment = await env.DB.prepare(
    "SELECT id, user_id, parent_id FROM comments WHERE id = ?").bind(id).first();
  if (!comment) return privateJson({ error: "Comment not found" }, 404);

  if (!action) {
    if (request.method !== "DELETE") return json({ error: "Method not allowed" }, 405);
    if (Number(comment.user_id) !== Number(user.id)) {
      return privateJson({ error: "You can only delete your own comment" }, 403);
    }
    await deleteCommentCascade(env, id);
    return privateJson({ success: true, id, deleted: true });
  }
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const { body, error: bodyError } = await readBody(request);
  if (bodyError) return privateJson({ error: bodyError }, 400);

  if (action === "react") {
    if (!COMMENT_REACTIONS.includes(body.reaction)) {
      return privateJson({ error: "Unknown reaction" }, 400);
    }
    const existing = await env.DB.prepare(
      "SELECT reaction FROM comment_reactions WHERE comment_id = ? AND user_id = ? AND reaction = ?"
    ).bind(id, user.id, body.reaction).first();
    if (existing) {
      await env.DB.prepare(
        "DELETE FROM comment_reactions WHERE comment_id = ? AND user_id = ? AND reaction = ?"
      ).bind(id, user.id, body.reaction).run();
    } else {
      await env.DB.prepare(
        "INSERT INTO comment_reactions (comment_id, user_id, reaction) VALUES (?, ?, ?)"
      ).bind(id, user.id, body.reaction).run();
      const full = await env.DB.prepare(
        "SELECT title_id FROM comments WHERE id = ?").bind(id).first();
      const emoji = { heart: "❤️", like: "👍", laugh: "😂" }[body.reaction] || "";
      await notifyUser(env, { userId: comment.user_id, actorId: user.id,
        type: "reaction", titleId: full ? full.title_id : null, commentId: id,
        text: (user.name || "KaiFlix User") + " reacted " + emoji +
          " to your comment" });
    }
    const counts = await env.DB.prepare(
      `SELECT reaction, COUNT(*) AS c FROM comment_reactions
       WHERE comment_id = ? GROUP BY reaction`).bind(id).all();
    const reactions = { heart: 0, like: 0, laugh: 0 };
    counts.results.forEach(r => { reactions[r.reaction] = r.c; });
    const mine = await env.DB.prepare(
      "SELECT reaction FROM comment_reactions WHERE comment_id = ? AND user_id = ?"
    ).bind(id, user.id).all();
    return privateJson({ success: true, id, reactions,
      my_reactions: mine.results.map(r => r.reaction) });
  }

  // report
  if (Number(comment.user_id) === Number(user.id)) {
    return privateJson({ error: "You cannot report your own comment" }, 400);
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  const reasonType = body.reason_type === undefined ? "other" : body.reason_type;
  if (reasonType !== "spoiler" && reasonType !== "other") {
    return privateJson({ error: "Unknown report reason" }, 400);
  }
  if (reason.length > COMMENT_REPORT_REASON_MAX) {
    return privateJson({ error: "Reason is too long" }, 400);
  }
  const existing = await env.DB.prepare(
    "SELECT id FROM comment_reports WHERE comment_id = ? AND reporter_id = ?"
  ).bind(id, user.id).first();
  if (existing) return privateJson({ error: "You already reported this comment" }, 409);
  const inserted = await env.DB.prepare(
    "INSERT INTO comment_reports (comment_id, reporter_id, reason, reason_type) VALUES (?, ?, ?, ?)"
  ).bind(id, user.id, reason || null, reasonType).run();
  return privateJson({ success: true, report_id: inserted.meta.last_row_id,
    blurred: reasonType === "spoiler" }, 201);
}

async function deleteCommentCascade(env, id) {
  const replies = await env.DB.prepare(
    "SELECT id FROM comments WHERE parent_id = ?").bind(id).all();
  const ids = [id, ...replies.results.map(r => r.id)];
  const statements = [];
  for (const cid of ids) {
    statements.push(env.DB.prepare("DELETE FROM comment_reactions WHERE comment_id = ?").bind(cid));
    statements.push(env.DB.prepare("DELETE FROM comment_reports WHERE comment_id = ?").bind(cid));
  }
  statements.push(env.DB.prepare("DELETE FROM comments WHERE parent_id = ?").bind(id));
  statements.push(env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(id));
  await env.DB.batch(statements);
}

/* Admin moderation: reported comments + recent comments. */
async function handleAdminComments(request, env, path) {
  if (path === "/api/admin/comments") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    const reports = await env.DB.prepare(
      `SELECT r.id AS report_id, r.reason, r.reason_type, r.status, r.created_at AS reported_at,
              r.reporter_id, ru.name AS reporter_name, ru.email AS reporter_email,
              c.id AS comment_id, c.body, c.is_spoiler, c.title_id, c.parent_id, c.created_at,
              c.user_id AS author_id, au.name AS author_name, au.email AS author_email,
              au.banned AS author_banned, t.title AS title_name
       FROM comment_reports r
       JOIN comments c ON c.id = r.comment_id
       JOIN users ru ON ru.id = r.reporter_id
       JOIN users au ON au.id = c.user_id
       LEFT JOIN titles t ON t.id = c.title_id
       WHERE r.status = 'Pending' ORDER BY r.id DESC LIMIT 500`).all();
    const recent = await env.DB.prepare(
      `SELECT c.id AS comment_id, c.body, c.is_spoiler, c.title_id, c.parent_id, c.created_at,
              c.user_id AS author_id, au.name AS author_name, au.email AS author_email,
              au.banned AS author_banned, t.title AS title_name,
              (SELECT COUNT(*) FROM comment_reports r WHERE r.comment_id = c.id AND r.status = 'Pending') AS pending_reports
       FROM comments c JOIN users au ON au.id = c.user_id
       LEFT JOIN titles t ON t.id = c.title_id
       ORDER BY c.id DESC LIMIT 100`).all();
    const shape = r => ({
      comment_id: r.comment_id, body: r.body, is_spoiler: Boolean(r.is_spoiler),
      title_id: r.title_id,
      title_name: r.title_name || ("Title #" + r.title_id),
      parent_id: r.parent_id || null, created_at: r.created_at,
      author: { id: r.author_id, name: r.author_name || "KaiFlix User",
                email: r.author_email, banned: Boolean(r.author_banned) },
    });
    return privateJson({
      reports: reports.results.map(r => Object.assign(shape(r), {
        report_id: r.report_id, reason: r.reason || "",
        reason_type: r.reason_type || "other", reported_at: r.reported_at,
        reporter: { id: r.reporter_id, name: r.reporter_name || "KaiFlix User",
                    email: r.reporter_email },
      })),
      comments: recent.results.map(r => Object.assign(shape(r),
        { pending_reports: r.pending_reports || 0 })),
    });
  }
  const dismiss = path.match(/^\/api\/admin\/comment-reports\/(\d+)\/dismiss$/);
  if (dismiss) {
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const result = await env.DB.prepare(
      "UPDATE comment_reports SET status = 'Dismissed' WHERE id = ?"
    ).bind(Number(dismiss[1])).run();
    if (!result.meta.changes) return privateJson({ error: "Report not found" }, 404);
    return privateJson({ success: true, report_id: Number(dismiss[1]), dismissed: true });
  }
  const del = path.match(/^\/api\/admin\/comments\/(\d+)$/);
  if (del) {
    if (request.method !== "DELETE") return json({ error: "Method not allowed" }, 405);
    const id = Number(del[1]);
    const comment = await env.DB.prepare("SELECT id FROM comments WHERE id = ?").bind(id).first();
    if (!comment) return privateJson({ error: "Comment not found" }, 404);
    await deleteCommentCascade(env, id);
    return privateJson({ success: true, id, deleted: true });
  }
  return json({ error: "Not found" }, 404);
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

      // Player addresses (/watch/ID and /watch/episode/ID) serve the app
      // shell; the page itself loads the title and embeds the player.
      // The player is a thin duplicate of the title page, so it carries
      // noindex (robots.txt leaves it crawlable so engines can read that).
      if (/^\/watch\/(\d+|episode\/\d+)\/?$/.test(path)) {
        if (!env.ASSETS) {
          return new Response("Not found", { status: 404 });
        }
        const shell = await env.ASSETS.fetch(new Request(`${SITE_URL}/`, { method: "GET" }));
        if (!shell.ok) return shell;
        const html = addHeadTags(
          await shell.text(),
          "KaiFlix | Movies, Series & Anime",
          `<meta name="robots" content="noindex, follow">`
        );
        return new Response(request.method === "HEAD" ? null : html, {
          status: shell.status,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-cache, must-revalidate",
          },
        });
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
          if (isAdmin) assetHeaders.set("X-Robots-Tag", "noindex, nofollow");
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

      // Admin IMDb rating lookup (OMDb). Protected for every method:
      // it spends the server OMDb key, so the admin password is
      // always required.
      const isAdminImdbRoute = path === "/api/admin/imdb-rating";

      // Visitor accounts: session-cookie routes, never admin-password routes.
      const isAuthRoute = path.startsWith("/api/auth/");
      const isUserRoute = path === "/api/user/watchlist" || path === "/api/user/recent" || path === "/api/user/theme" ||
        path === "/api/user/profile" || path === "/api/user/comments" ||
        path === "/api/user/replies" || path === "/api/user/password";
      const isAdminUsersRoute = path === "/api/admin/users" ||
        /^\/api\/admin\/users\/\d+(?:\/ban)?$/.test(path);
      const isAdminBlockedRoute =
        /^\/api\/admin\/blocked-emails\/[a-f0-9]{64}$/.test(path);
      // Comments: reading is public, writing needs a logged-in account
      // (checked inside the handler), never the admin password.
      const titleCommentsMatch = path.match(/^\/api\/titles\/(\d+)\/comments$/);
      const isCommentRoute = Boolean(titleCommentsMatch) ||
        /^\/api\/comments\/\d+(?:\/(?:react|report))?$/.test(path);
      const isMessengerRoute = path.startsWith("/api/messages/");
      const isNotificationRoute = path === "/api/notifications" ||
        path === "/api/notifications/read" || path === "/api/user/heartbeat";
      const isAdminMessageReportsRoute =
        path === "/api/admin/message-reports" ||
        /^\/api\/admin\/message-reports\/\d+\/(?:dismiss|ban)$/.test(path);
      const isAdminCommentsRoute = path === "/api/admin/comments" ||
        /^\/api\/admin\/comments\/\d+$/.test(path) ||
        /^\/api\/admin\/comment-reports\/\d+\/dismiss$/.test(path);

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
        !isAuthRoute &&
        !isUserRoute &&
        !isCommentRoute &&
        !isMessengerRoute &&
        !isNotificationRoute &&
        (isWrite || isReportsRoute || isRequestsRoute || isAdminAnnouncementRoute || isAdminVerifyRoute || isAdminTmdbRoute || isAdminImdbRoute || isAdminUsersRoute || isAdminBlockedRoute || isAdminCommentsRoute || isAdminMessageReportsRoute)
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

      /* ---------- USER ACCOUNTS ---------- */

      if (isAuthRoute) return handleAuth(request, env, path);
      if (path === "/api/user/theme") return handleUserTheme(request, env);
      if (path === "/api/user/profile" || path === "/api/user/comments" ||
          path === "/api/user/replies" || path === "/api/user/password") {
        return handleUserProfile(request, env, path);
      }
      if (isUserRoute) return handleUserList(request, env, path);
      if (isAdminUsersRoute) {
        if (path === "/api/admin/users") {
          if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
          return handleAdminUsers(env);
        }
        return handleAdminUserAction(request, env, path);
      }
      if (isAdminBlockedRoute) return handleAdminBlockedEmail(request, env, path);
      if (titleCommentsMatch) {
        return handleTitleComments(request, env, Number(titleCommentsMatch[1]));
      }
      if (isCommentRoute) return handleCommentAction(request, env, path);
      if (isAdminCommentsRoute) return handleAdminComments(request, env, path);
      if (isMessengerRoute) return handleMessenger(request, env, path, url);
      if (isNotificationRoute) return handleNotifications(request, env, path);
      if (isAdminMessageReportsRoute) return handleAdminMessageReports(request, env, path);

      /* ---------- ADMIN TMDB PROXY (admin only) ---------- */

      if (isAdminTmdbRoute) {
        return handleAdminTmdb(request, env, url, path);
      }
      if (isAdminImdbRoute) {
        return handleAdminImdbRating(request, env, url);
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
        let result;
        try {
          result = await env.DB.prepare(
            `SELECT id, title, category, year, poster_url,
                    watch_url, download_url, quality, imdb_rating, created_at,
                    latest_at,
                    director, runtime_minutes, language, trailer_url, "cast"
             FROM titles
             ORDER BY COALESCE(latest_at, created_at) DESC, id DESC`
          ).all();
        } catch (error) {
          if (!isMissingLatestAt(error)) throw error;
          result = await env.DB.prepare(
            `SELECT id, title, category, year, poster_url,
                    watch_url, download_url, quality, imdb_rating, created_at,
                    director, runtime_minutes, language, trailer_url, "cast"
             FROM titles
             ORDER BY created_at DESC, id DESC`
          ).all();
        }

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

        const insertTitle = (withLatest) => env.DB.prepare(
          `INSERT INTO titles
           (title, category, year, poster_url, watch_url,
            download_url, quality, imdb_rating, description, backdrop_url,
            director, runtime_minutes, language, trailer_url, "cast"${withLatest ? ", latest_at" : ""})
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${withLatest ? ", CURRENT_TIMESTAMP" : ""})`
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
        let result;
        try {
          result = await insertTitle(true);
        } catch (error) {
          if (!isMissingLatestAt(error)) throw error;
          result = await insertTitle(false);
        }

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

          const updateTitle = (withLatest) => env.DB.prepare(
            `UPDATE titles
             SET title = ?, category = ?, year = ?, poster_url = ?,
                 watch_url = ?, download_url = ?, quality = ?,
                 imdb_rating = ?,
                 ${withLatest ? "latest_at = CASE WHEN watch_url IS NOT ? OR download_url IS NOT ? THEN CURRENT_TIMESTAMP ELSE latest_at END," : ""}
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
            ...(withLatest ? [t.watch_url, t.download_url] : []),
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
          try {
            await updateTitle(true);
          } catch (error) {
            if (!isMissingLatestAt(error)) throw error;
            await updateTitle(false);
          }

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

          if (e.watch_url || e.download_url) {
            const season = await env.DB.prepare(
              "SELECT title_id FROM seasons WHERE id = ?"
            ).bind(seasonId).first();
            if (season) await bumpTitleLatest(env.DB, season.title_id);
          }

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

          const existingEpisode = await env.DB.prepare(
            "SELECT season_id, watch_url, download_url FROM episodes WHERE id = ?"
          ).bind(id).first();
          if (!existingEpisode) {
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

          if (existingEpisode.watch_url !== e.watch_url ||
              existingEpisode.download_url !== e.download_url) {
            const season = await env.DB.prepare(
              "SELECT title_id FROM seasons WHERE id = ?"
            ).bind(existingEpisode.season_id).first();
            if (season) await bumpTitleLatest(env.DB, season.title_id);
          }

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

        const reportUser = await currentUser(request, env);
        await env.DB.prepare(
          `INSERT INTO reports
           (content_type, content_name, problem_type, description, status, ip_hash, user_id)
           VALUES (?, ?, ?, ?, 'Pending', ?, ?)`
        ).bind(
          r.content_type,
          r.content_name,
          r.problem_type,
          r.description,
          visitor,
          reportUser && !reportUser.banned ? reportUser.id : null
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
          where.push("r.status = ?");
          values.push(statusFilter);
        }

        if (typeFilter && REPORT_CONTENT_TYPES.includes(typeFilter)) {
          where.push("r.content_type = ?");
          values.push(typeFilter);
        }

        const result = await env.DB.prepare(
          `SELECT r.id, r.content_type, r.content_name, r.problem_type,
                  r.description, r.status, r.created_at, r.user_id,
                  u.name AS user_name, u.email AS user_email
           FROM reports r LEFT JOIN users u ON u.id = r.user_id
           ${where.length ? "WHERE " + where.join(" AND ") : ""}
           ORDER BY r.created_at DESC, r.id DESC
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

        const requestUser = await currentUser(request, env);
        await env.DB.prepare(
          `INSERT INTO requests
           (title, category, year, note, status, ip_hash, user_id)
           VALUES (?, ?, ?, ?, 'Pending', ?, ?)`
        ).bind(r.title, r.category, r.year, r.note, visitor,
          requestUser && !requestUser.banned ? requestUser.id : null).run();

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
          where.push("r.status = ?");
          values.push(statusFilter);
        }

        const result = await env.DB.prepare(
          `SELECT r.id, r.title, r.category, r.year, r.note, r.status, r.created_at, r.user_id,
                  u.name AS user_name, u.email AS user_email
           FROM requests r LEFT JOIN users u ON u.id = r.user_id
           ${where.length ? "WHERE " + where.join(" AND ") : ""}
           ORDER BY r.created_at DESC, r.id DESC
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

          const reqRow = await env.DB.prepare(
            "SELECT title, user_id, status FROM requests WHERE id = ?"
          ).bind(id).first();
          await env.DB.prepare(
            "UPDATE requests SET status = ? WHERE id = ?"
          ).bind(status, id).run();
          if (status === "Added" && reqRow && reqRow.user_id &&
              reqRow.status !== "Added") {
            const addedTitle = await env.DB.prepare(
              "SELECT id FROM titles WHERE lower(title) = lower(?) ORDER BY id DESC LIMIT 1"
            ).bind(reqRow.title).first();
            await notifyUser(env, { userId: reqRow.user_id, actorId: null,
              type: "request_added",
              titleId: addedTitle ? addedTitle.id : null,
              text: "🎉 Your requested title “" + reqRow.title +
                "” has been added to KaiFlix!" });
          }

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
