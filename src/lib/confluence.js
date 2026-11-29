// Confluence helpers shared by setup, the Rovo actions and the seed script.

/** Escapes text for Confluence storage format (XHTML). */
export const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Plain text (blank-line separated) -> storage-format paragraphs. */
export const paragraphs = (text) =>
  String(text || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br/>')}</p>`)
    .join('');

/** A coloured status lozenge macro. */
export const status = (title, colour) =>
  `<ac:structured-macro ac:name="status"><ac:parameter ac:name="title">${esc(title)}</ac:parameter><ac:parameter ac:name="colour">${colour}</ac:parameter></ac:structured-macro>`;

/** An info / note / warning panel macro. */
export const panel = (kind, html) => `<ac:structured-macro ac:name="${kind}"><ac:rich-text-body>${html}</ac:rich-text-body></ac:structured-macro>`;

export const table = (headers, rows) =>
  `<table><tbody><tr>${headers.map((h) => `<th><p>${esc(h)}</p></th>`).join('')}</tr>${rows
    .map((r) => `<tr>${r.map((c) => `<td><p>${c}</p></td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;

export async function getSpace(client) {
  const { spaceKey } = await client.keys();
  const res = await client.conf('GET', `/wiki/api/v2/spaces?keys=${spaceKey}`);
  return (res.results || [])[0] || null;
}

export async function findPage(client, spaceId, title) {
  const res = await client.conf('GET', `/wiki/api/v2/spaces/${spaceId}/pages?title=${encodeURIComponent(title)}&limit=5`);
  return (res.results || [])[0] || null;
}

export const pageUrl = (page) => `${page._links.base}${page._links.webui}`;

/** Creates a page (or returns the existing one with the same title). */
export async function ensurePage(client, spaceId, { title, parentId, body }) {
  const existing = await findPage(client, spaceId, title);
  if (existing) {
    // The list endpoint omits _links.base, so re-read the page for a full URL.
    const full = await client.conf('GET', `/wiki/api/v2/pages/${existing.id}`);
    return { id: full.id, url: pageUrl(full), created: false };
  }
  const page = await client.conf('POST', '/wiki/api/v2/pages', {
    spaceId,
    status: 'current',
    title,
    parentId,
    body: { representation: 'storage', value: body },
  });
  return { id: page.id, url: pageUrl(page), created: true };
}

/** Pulls the numeric page id out of a Confluence page URL. */
export const pageIdFromUrl = (url) => {
  const m = /\/pages\/(\d+)/.exec(url || '') || /pageId=(\d+)/.exec(url || '');
  return m ? m[1] : null;
};

/** True when the given user may read the Confluence page behind `url` (asked as the app). */
export const canReadPage = (client, url, accountId) => pagePermission(client, pageIdFromUrl(url), accountId, 'read');

/** True when the given user holds `operation` (read / update) on a Confluence page. */
export async function pagePermission(client, id, accountId, operation) {
  if (!id || !accountId) return false;
  try {
    const res = await client.conf('POST', `/wiki/rest/api/content/${id}/permission/check`, { subject: { type: 'user', identifier: accountId }, operation });
    return !!res.hasPermission;
  } catch (e) {
    return false; // unknown page or no way to check: do not disclose
  }
}

/** Reads a page referenced by URL and returns its title, last-modified date and plain text. */
export async function readPageText(client, url, maxChars = 6000) {
  const id = pageIdFromUrl(url);
  if (!id) return null;
  try {
    const page = await client.conf('GET', `/wiki/api/v2/pages/${id}?body-format=storage`);
    const text = String(page.body?.storage?.value || '')
      .replace(/<ac:parameter[^>]*>[^<]*<\/ac:parameter>/g, ' ')
      .replace(/<\/(p|h\d|li|tr|td|th)>/g, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n\s*\n+/g, '\n')
      .trim();
    return {
      id,
      title: page.title,
      url,
      lastModified: page.version?.createdAt || null,
      text: text.slice(0, maxChars),
    };
  } catch (e) {
    return { id, url, error: `Could not read page (${e.status || 'error'})` };
  }
}
